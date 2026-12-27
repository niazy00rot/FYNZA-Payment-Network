import { useCallback, useEffect, useState } from 'react';
import { api, cardApi } from '../api';

const empty = { holderName: '', number: '', expMonth: '', expYear: '' };

/**
 * One card per account. The screen shows the card on file and, when there is
 * none, the form that adds it. A second card or a replacement is refused by the
 * server and puts the account into review, so the page says that plainly
 * instead of pretending the change worked.
 */
export default function Cards() {
  const [state, setState] = useState({ card: null, history: [], review: { state: 'clear' } });
  const [me, setMe] = useState(null);
  const [form, setForm] = useState(empty);
  const [mode, setMode] = useState('add');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [cards, account] = await Promise.all([cardApi.get(), api.meAccount()]);
      setState(cards);
      setMe(account);
      if (!form.holderName) setForm((current) => ({ ...current, holderName: account.name ?? '' }));
    } catch {
      setError('Could not load the card on this account.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const inReview = state.review?.state && state.review.state !== 'clear';

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload = {
        holderName: form.holderName,
        number: form.number,
        expMonth: Number(form.expMonth) || undefined,
        expYear: Number(form.expYear) || undefined,
      };
      const result = mode === 'replace' ? await cardApi.replace(payload) : await cardApi.add(payload);
      setNotice(`Card ending ${result.card.last4} is now linked to this account.`);
      setForm(empty);
      setMode('add');
      await load();
    } catch (err) {
      const known = {
        CARD_CHANGE_BLOCKED: 'This account already has a card. The change was refused and the account is now under security review.',
        ACCOUNT_UNDER_REVIEW: 'This account is under security review, so the card cannot be changed. An operator will be in touch.',
        CARD_NAME_MISMATCH: err.body?.message ?? 'The card holder name does not match the account name.',
        INVALID_CARD_NUMBER: 'That card number is not valid. Check the digits and try again.',
        NO_CARD_TO_REPLACE: 'There is no card on this account to replace. Add one instead.',
      };
      setError(known[err.code] ?? err.body?.message ?? 'Could not save the card.');
      if (err.code === 'CARD_CHANGE_BLOCKED' || err.code === 'ACCOUNT_UNDER_REVIEW') await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[24px] font-bold tracking-tight">Cards</h1>
        <p className="text-[13px] text-muted">One card per account. The card holder name has to match the account name.</p>
      </header>

      {inReview && (
        <section className="rounded-2xl border border-danger/30 bg-danger-soft p-4">
          <h2 className="text-[14px] font-semibold text-danger">This account is under review</h2>
          <p className="mt-1 text-[12.5px] text-muted">
            A card change was attempted on an account that already had a card, so the change was refused and the account is paused for an
            operator. Transfers stay paused until the review is released.
          </p>
        </section>
      )}

      {state.card ? (
        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-[.14em] text-muted">{state.card.brand}</div>
              <div className="num mt-1 text-[18px] font-semibold">{state.card.masked}</div>
              <div className="mt-1 text-[12.5px] text-muted">
                {state.card.holderName}
                {state.card.expMonth ? ` · expires ${String(state.card.expMonth).padStart(2, '0')}/${String(state.card.expYear).slice(-2)}` : ''}
              </div>
            </div>
            <span className="chip bg-success-soft text-success">linked</span>
          </div>
          <p className="mt-3 text-[12px] text-muted">
            This account holds one card. Replacing it is treated as a security event: the request is refused and the account goes to review.
          </p>
          {!inReview && (
            <button type="button" className="mt-3 text-[12.5px] font-medium text-brand" onClick={() => setMode(mode === 'replace' ? 'add' : 'replace')}>
              {mode === 'replace' ? 'Cancel' : 'Request a replacement'}
            </button>
          )}
        </section>
      ) : (
        <p className="card p-5 text-[13px] text-muted">No card is linked to this account yet.</p>
      )}

      {(mode === 'replace' || !state.card) && !inReview && (
        <form onSubmit={submit} className="card space-y-4 p-5">
          <h2 className="text-[14px] font-semibold">{mode === 'replace' ? 'Replacement card' : 'Link a card'}</h2>
          <div>
            <label className="label" htmlFor="holderName">Card holder name</label>
            <input id="holderName" className="input" value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} placeholder={me?.name ?? 'Name as printed on the card'} required />
            <p className="mt-1 text-[11.5px] text-muted">At least two name tokens must match the account name.</p>
          </div>
          <div>
            <label className="label" htmlFor="number">Card number</label>
            <input id="number" className="input num" inputMode="numeric" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="4242 4242 4242 4242" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="expMonth">Expiry month</label>
              <input id="expMonth" className="input num" inputMode="numeric" value={form.expMonth} onChange={(e) => setForm({ ...form, expMonth: e.target.value })} placeholder="12" />
            </div>
            <div>
              <label className="label" htmlFor="expYear">Expiry year</label>
              <input id="expYear" className="input num" inputMode="numeric" value={form.expYear} onChange={(e) => setForm({ ...form, expYear: e.target.value })} placeholder="2030" />
            </div>
          </div>
          {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy ? 'Saving…' : mode === 'replace' ? 'Replace card' : 'Link card'}
          </button>
        </form>
      )}

      {!inReview && error && state.card ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}
      {notice ? <p className="rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">{notice}</p> : null}
    </div>
  );
}
