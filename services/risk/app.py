"""FYNZA risk sidecar.

POST /score  -> {score, threshold, held, reasons, model}
GET  /health -> {status, model, threshold}

The model is the saved artifact (tabular features + 32 PCA dims of LedgerFM
embeddings). Central sends the pending transfer plus the sender's recent
history, so the service is stateless. If anything here fails, central falls
back to its own rules and the transfer goes through as before: this service
can hold money, never release it.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Any

import joblib
import numpy as np
import pandas as pd
import polars as pl
from fastapi import FastAPI
from pydantic import BaseModel, Field

ARTIFACT = os.environ.get("RISK_ARTIFACT", "/app/artifacts/model.joblib")
BANK_NAMES = {  # the five banks the model was trained on
    "bank-a": "Nile Bank",
    "bank-b": "Horizon Bank",
    "bank-c": "Delta Bank",
    "bank-d": "Suez Bank",
    "bank-e": "Atlas Bank",
}
CEILING = 20_000.0
HISTORY_LIMIT = 128

art = joblib.load(ARTIFACT)
# Two thresholds by size. A small transfer is ordinary life and must not be held
# on a marginal score; a large one keeps the strict line. The hard rules in
# central still run first and still own the cases they already block.
THRESHOLD_LARGE = float(art.get("threshold", 0.0411))
THRESHOLD_SMALL = 0.5
SMALL_TRANSFER_MAX = 2_000.0  # EGP, strictly under
VOCAB: dict[str, dict[str, int]] = art["vocab"]
MODEL = art["model"]
PCA = art.get("pca")
FEATURES = art["features"]

_fm = None


def fm():
    """LedgerFM is loaded on first use: a sidecar that never scores stays cheap."""
    global _fm
    if _fm is None:
        from ledgerfm import load
        _fm = load()
    return _fm


class Txn(BaseModel):
    ts: str
    counterparty: str
    amount: float


class ScoreRequest(BaseModel):
    account: str
    counterparty: str
    amount: float = Field(gt=0)
    currency: str = "EGP"
    ts: str | None = None
    src_bank: str = "bank-a"
    dst_bank: str = "bank-a"
    history: list[Txn] = Field(default_factory=list)


from contextlib import asynccontextmanager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Load LedgerFM before the first request: a cold model load is slower than
    # central's timeout, and the first customer's transfer must not be the one
    # that pays for it.
    try:
        fm()
    except Exception:  # noqa: BLE001 - the service still answers /health and scores tabular-only
        pass
    yield


app = FastAPI(title="FYNZA risk sidecar", lifespan=lifespan)


def _code(field: str, value: str) -> int:
    table = VOCAB.get(field, {})
    return int(table.get(str(value), -1))


def _local(ts: str | None) -> pd.Timestamp:
    """Timestamps arrive as ISO strings in UTC; the model was trained on Cairo wall time."""
    if not ts:
        return pd.Timestamp.now(tz="Africa/Cairo").tz_localize(None)
    value = pd.Timestamp(ts)
    if value.tzinfo is None:
        value = value.tz_localize("UTC")
    return value.tz_convert("Africa/Cairo").tz_localize(None)


def _frame(req: ScoreRequest) -> pd.DataFrame:
    hist = req.history[-HISTORY_LIMIT:]
    rows = []
    for h in hist:
        rows.append({
            "ts": _local(h.ts), "account": req.account, "counterparty": h.counterparty,
            "amount": float(h.amount), "currency": req.currency,
            "category": "transfer", "channel": "app",
            "src_bank": BANK_NAMES.get(req.src_bank, "Nile Bank"),
            "dst_bank": BANK_NAMES.get(req.dst_bank, "Nile Bank"),
        })
    rows.append({
        "ts": _local(req.ts), "account": req.account, "counterparty": req.counterparty,
        "amount": float(req.amount), "currency": req.currency,
        "category": "transfer", "channel": "app",
        "src_bank": BANK_NAMES.get(req.src_bank, "Nile Bank"),
        "dst_bank": BANK_NAMES.get(req.dst_bank, "Nile Bank"),
    })
    return pd.DataFrame(rows)


def _features(frame: pd.DataFrame, stats: dict[str, float]) -> pd.DataFrame:
    amount = float(frame["amount"].iloc[-1])
    mean = float(stats.get("mean") or 0.0)
    std = float(stats.get("std") or 0.0)
    count = int(stats.get("count") or 0)
    ts = frame["ts"].iloc[-1]
    window10 = frame[(frame.ts >= ts - pd.Timedelta(minutes=10)) & (frame.ts < ts)]
    window60 = frame[(frame.ts >= ts - pd.Timedelta(minutes=60)) & (frame.ts < ts)]
    row = {
        "log_amount": np.log1p(amount),
        "amount_vs_mean": amount / max(mean, 1.0),
        "prev_count": count,
        "acct_mean_prev": mean,
        "acct_std_prev": std,
        "hour": int(ts.hour),
        "dow": int(ts.dayofweek),
        "near_limit": int(amount > CEILING * 0.9),
        "round_amount": int(amount % 100 == 0),
        "burst_10min": int(len(window10)),
        "distinct_cp_60min": int(window60.counterparty.nunique()),
    }
    for field in ("category", "channel"):
        row[field + "_code"] = _code(field, str(frame[field].iloc[-1]))
    return pd.DataFrame([row])[FEATURES]


def _reasons(frame: pd.DataFrame, feats: pd.DataFrame) -> list[str]:
    f = feats.iloc[0]
    out = []
    amount = float(frame["amount"].iloc[-1])
    if f["near_limit"] == 1:
        out.append(f"amount {amount:,.0f} EGP sits just under the {CEILING:,.0f} EGP per-transfer ceiling")
    if f["burst_10min"] >= 3:
        out.append(f"{int(f['burst_10min'])} transfers from this account in the last 10 minutes")
    if f["distinct_cp_60min"] >= 4:
        out.append(f"{int(f['distinct_cp_60min'])} different recipients in the last hour")
    if f["amount_vs_mean"] >= 5 and f["acct_mean_prev"] > 0:
        out.append(f"amount is {f['amount_vs_mean']:.1f} times this account's average transfer")
    if f["prev_count"] <= 3:
        out.append(f"the account has only {int(f['prev_count'])} earlier transfers")
    if f["hour"] <= 5:
        out.append(f"sent at {int(f['hour']):02d}:00 local time")
    return out


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "model": art.get("kind"),
        "threshold": THRESHOLD_LARGE,
        "thresholdSmall": THRESHOLD_SMALL,
        "smallTransferMax": SMALL_TRANSFER_MAX,
        "warm": _fm is not None,
    }


@app.post("/score")
def score(req: ScoreRequest) -> dict[str, Any]:
    started = time.time()
    frame = _frame(req)
    stats = {"count": len(frame) - 1}
    if len(frame) > 1:
        prior = frame["amount"].iloc[:-1]
        stats["mean"] = float(prior.mean())
        stats["std"] = float(prior.std() or 0.0)
    feats = _features(frame, stats)
    X = feats.copy()
    if PCA is not None:
        seq = frame.assign(txn_id=range(len(frame)))[
            ["txn_id", "ts", "account", "counterparty", "amount", "currency",
             "category", "channel", "src_bank", "dst_bank"]]
        from ledgerfm import embed
        E = embed(fm(), pl.from_pandas(seq)).sort("txn_id").drop("txn_id").to_numpy()
        Z = PCA.transform(E)
        X = pd.concat([X.reset_index(drop=True),
                       pd.DataFrame(Z[-1:], columns=[f"e{i}" for i in range(Z.shape[1])])], axis=1)
    probability = float(MODEL.predict_proba(X)[0, 1])
    small = req.amount < SMALL_TRANSFER_MAX
    threshold = THRESHOLD_SMALL if small else THRESHOLD_LARGE
    return {
        "score": round(probability, 6),
        "threshold": threshold,
        "band": "small" if small else "large",
        "held": probability >= threshold,
        "reasons": _reasons(frame, feats),
        "model": art.get("kind"),
        "latencyMs": int((time.time() - started) * 1000),
        "at": datetime.now(timezone.utc).isoformat(),
    }
