import { useEffect, useState } from 'react';
import { api } from '../api';

/**
 * The card screen. One card per account is the rule, and this is the page that
 * shows it: the card on the account as brand and last four, the form that adds
 * one when there is none, and the refusal in plain words when there already is
 * one, together with the alert it raises and the review it puts the account in.
 */

const BRANDS = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  mada: 'mada',
};

// what a customer reads instead of the internal review code
const REVIEW_PLAIN = {
  CARD_SECOND_ADDED: 'A second card was requested on this account.',
  CARD_REPLACED: 'A replacement card was requested on this account.',
  CARD_CHANGE_BLOCKED: 'A card change was blocked on this account.',
  CARD_NAME_MISMATCH: 'The name on the card did not match the name on the account.',
};
const RULE_PLAIN = {
  CARD_SECOND_ADDED: 'one card per account',
  CARD_REPLACED: 'one card per account',
};

const brandName = (brand) => BRANDS[String(brand ?? '').toLowerCase()] ?? String(brand ?? 'Card');
const monthName = (month) => (month ? String(month).padStart(2, '0') : '••');

export default function Cards() {
  const [state, setState] = useState(null);
  const [form, setForm] = useState({ holderName: '', number: '', expMonth: '', expYear: '' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [refusal, setRefusal] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = () =>
    api
      .cards()
      .then((data) => {
        setState(data);
        setLoadError(null);
        if (!data.card) setOpen(true);
        if (data.card?.holderName) setForm((current) => ({ ...current, holderName: current.holderName || data.card.holderName }));
      })
      .catch((err) => {
        // A failed read is not "this account has no card". Say what happened,
        // keep the form shut, and let the customer try again.
        setState(null);
        setOpen(false);
        setLoadError(
          err?.status === 401 || err?.status === 403
            ? 'Your session ended before the card could be read. Sign in again.'
            : 'The card on this account could not be read just now. Nothing on the account has changed.',
        );
      });

  useEffect(() => {
    load();
  }, []);

  const card = state?.card ?? null;
  const review = state?.review ?? null;
  const underReview = review && review.state && review.state !== 'clear';

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNote(null);
    setRefusal(null);
    try {
      const result = await api.addCard({
        holderName: form.holderName.trim(),
        number: form.number.replace(/\s/g, ''),
        expMonth: Number(form.expMonth) || null,
        expYear: Number(form.expYear) || null,
      });
      setState((current) => ({ ...(current ?? {}), card: result.card, review: result.review ?? current?.review }));
      setForm({ holderName: '', number: '', expMonth: '', expYear: '' });
      setOpen(false);
      setNote('Card added. It is the only card this account can hold.');
    } catch (err) {
      const code = err?.code ?? `HTTP_${err?.status ?? 'ERROR'}`;
      if (code === 'CARD_CHANGE_BLOCKED') {
        setRefusal({
          code,
          message: 'This account already has a card, so another one cannot be added.',
          alertId: err.body?.alertId ?? null,
          reason: err.body?.review?.reason ?? null,
          reviewState: err.body?.review?.state ?? null,
        });
        load();
      } else if (code === 'CARD_NAME_MISMATCH') {
        setRefusal({ code, message: 'The name on the card does not match the name on this account.' });
      } else if (code === 'ACCOUNT_UNDER_REVIEW') {
        setRefusal({ code, message: 'This account is under security review, so the card cannot be changed until an operator clears it.' });
        load();
      } else if (code === 'CARD_NUMBER_INVALID') {
        setRefusal({ code, message: 'That card number was not accepted. Check the digits and try again.' });
      } else {
        setRefusal({ code, message: 'The card could not be added. Check the details and try again.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="page-head">
        <div className="page-head-main">
          <div className="eyebrow">Cards</div>
          <h1 className="chic-page-title">The card on this account</h1>
          <p className="page-line">The card this account holds, and the form that adds one when it holds none.</p>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">One card per account</div>
            <ul className="rail-list">
              <li>A second card, or a replacement, is refused by the rule.</li>
              <li>The refusal raises a security alert and puts the account under review.</li>
              <li>The card already on the account does not change until an operator clears it.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-5 lg:order-1">
      {loadError ? (
        <div className="card border border-danger/40 p-4">
          <div className="text-[13px] uppercase tracking-wide text-danger">Card not loaded</div>
          <p className="mt-1 text-[13px]">{loadError}</p>
          <button className="btn btn-ghost mt-3" onClick={() => load()}>Try again</button>
        </div>
      ) : null}

      {underReview ? (
        <div className="card border border-danger/40 p-4">
          <div className="text-[13px] uppercase tracking-wide text-danger">Account under review</div>
          <p className="mt-1 text-[13px]">
            {REVIEW_PLAIN[review.reason] ?? 'A card change was blocked on this account.'} Nothing about the card can change until an operator releases the review.
          </p>
        </div>
      ) : null}

      {card ? (
        <div className="card p-5">
          <div className="text-[13px] text-muted">Card on the account</div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[19px] font-bold">{brandName(card.brand)}</div>
              <div className="num mt-1 text-[16px] tracking-[0.14em]">{card.masked ?? `•••• •••• •••• ${card.last4}`}</div>
            </div>
            <div className="text-end">
              <div className="text-[13px] text-muted">Holder</div>
              <div className="text-[13px]">{card.holderName}</div>
              <div className="num mt-1 text-[13px] text-muted">{monthName(card.expMonth)}/{card.expYear ?? '••'}</div>
            </div>
          </div>
          <p className="mt-4 text-[13px] text-muted">This is the only card the account holds. Adding another is refused by the rule, not by the screen.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className={`chip ${card.frozen ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
              {card.frozen ? 'Frozen' : 'Active'}
            </span>
            <span className="text-[13px] text-muted">
              {card.frozen
                ? 'A frozen card stays on the account but cannot be used to pay. Unfreeze it whenever you want.'
                : 'Freezing stops the card without closing it. Nothing else about the account changes.'}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setNote(null);
                try {
                  if (card.frozen) await api.unfreezeCard(card.id);
                  else await api.freezeCard(card.id);
                  await load();
                } catch (err) {
                  setNote(err?.body?.message ?? 'The card could not be changed just now.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {card.frozen ? 'Unfreeze the card' : 'Freeze the card'}
            </button>
            {!open ? (
              <button className="btn btn-ghost" onClick={() => { setOpen(true); setNote(null); setRefusal(null); }}>
                Try to add a second card
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {state && !card ? (
        <div className="card p-4">
          <div className="text-[13px] text-muted">No card on this account</div>
          <p className="mt-1 text-[14px]">Add the card you hold. The name on it has to match the name on the account.</p>
        </div>
      ) : null}

      {open && !underReview ? (
        <form className="card space-y-3 p-5" onSubmit={submit}>
          <div className="text-[13px] font-semibold">{card ? 'Add a second card' : 'Add a card'}</div>
          <label className="label" htmlFor="holder">Name on the card</label>
          <input id="holder" className="input" value={form.holderName} onChange={(event) => setForm({ ...form, holderName: event.target.value })} placeholder="As printed on the card" />
          <label className="label" htmlFor="number">Card number</label>
          <input id="number" className="input num" inputMode="numeric" value={form.number} onChange={(event) => setForm({ ...form, number: event.target.value })} placeholder="4242 4242 4242 4242" />
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="label" htmlFor="month">Expiry month</label>
              <input id="month" className="input num" inputMode="numeric" maxLength={2} value={form.expMonth} onChange={(event) => setForm({ ...form, expMonth: event.target.value.replace(/\D/g, '') })} placeholder="09" />
            </div>
            <div className="flex-1">
              <label className="label" htmlFor="year">Expiry year</label>
              <input id="year" className="input num" inputMode="numeric" maxLength={4} value={form.expYear} onChange={(event) => setForm({ ...form, expYear: event.target.value.replace(/\D/g, '') })} placeholder="2029" />
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn btn-primary" type="submit" disabled={busy || !form.holderName.trim() || form.number.replace(/\s/g, '').length < 12}>
              {busy ? 'Checking…' : card ? 'Add second card' : 'Add card'}
            </button>
            {card ? <button className="btn btn-ghost" type="button" onClick={() => { setOpen(false); setRefusal(null); }}>Cancel</button> : null}
          </div>
        </form>
      ) : null}

      {refusal ? (
        <div className="card border border-danger/40 p-4">
          <div className="text-[13px] uppercase tracking-wide text-danger">
            {refusal.code === 'CARD_CHANGE_BLOCKED' ? 'Blocked by the one-card rule' : refusal.code === 'CARD_NAME_MISMATCH' ? 'Name does not match' : 'Not added'}
          </div>
          <p className="mt-1 text-[13px]">{refusal.message}</p>
          {refusal.code === 'CARD_CHANGE_BLOCKED' ? (
            <div className="mt-3 space-y-1 text-[13px] text-muted">
              <div>Rule: {RULE_PLAIN[refusal.reason] ?? 'one card per account'}</div>
              {refusal.alertId ? <div>Security alert: <span className="num">{refusal.alertId}</span></div> : null}
              <div>Account review: <span className="num">{refusal.reviewState ?? 'card_change'}</span></div>
              <div>The alert is in the operator queue, and the card on the account is unchanged.</div>
            </div>
          ) : null}
        </div>
      ) : null}

      {note ? <p className="rounded-xl bg-canvas px-3 py-2 text-[13px] dark:bg-white/5">{note}</p> : null}
        </div>
      </div>
    </div>
  );
}
