import { useEffect, useState } from 'react';
import { api, REASON_TEXT } from '../api';
import { Avatar, Spinner } from '../components/ui';
import { phone } from '../lib/format';

export default function Beneficiaries() {
  const [items, setItems] = useState(null);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.beneficiaries().then(setItems);

  useEffect(() => {
    load();
  }, []);

  const lookup = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const found = await api.lookup(query);
      if (!found.length) setError(REASON_TEXT.RECIPIENT_NOT_FOUND);
      else setPreview(found[0]);
    } catch {
      setError(REASON_TEXT.BANK_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await api.addBeneficiary({ accountNumber: preview.accountNumber });
      setPreview(null);
      setQuery('');
      await load();
    } catch (err) {
      setError(err.code === 'RECIPIENT_NOT_FOUND' ? REASON_TEXT.RECIPIENT_NOT_FOUND : err.code === 'SELF_TRANSFER' ? 'You cannot add your own account.' : REASON_TEXT.BANK_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    await api.removeBeneficiary(id);
    await load();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-[21px] font-bold">Beneficiaries</h1>
        <p className="mt-1 text-[12.5px] text-muted">Numbers saved for instant transfers inside the network.</p>
      </div>

      <form onSubmit={lookup} className="card space-y-3 p-4">
        <label className="label" htmlFor="beneficiary">Add a beneficiary by account number</label>
        <div className="flex gap-2">
          <input id="beneficiary" className="input num flex-1" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="01xxxxxxxxx" inputMode="numeric" />
          <button className="btn btn-ghost" disabled={busy || query.trim().length < 4}>{busy ? <Spinner className="border-brand/30 border-t-brand" /> : 'Check'}</button>
        </div>
        {error && <p className="text-[12px] text-danger">{error}</p>}
        {preview && (
          <div className="flex items-center gap-3 rounded-2xl border border-brand/40 bg-brand-soft/50 p-3">
            <Avatar name={preview.name} size={34} />
            <div className="flex-1">
              <div className="text-[13px] font-semibold">{preview.name}</div>
              <div className="num text-[11.5px] text-muted">{preview.bank} · {phone(preview.accountNumber)}</div>
            </div>
            <button type="button" className="btn btn-primary h-9 px-4 text-[12.5px]" onClick={save} disabled={busy}>Save</button>
          </div>
        )}
      </form>

      <div className="card divide-y divide-line dark:divide-white/10">
        {items === null && <div className="h-16 animate-pulse rounded-2xl bg-canvas dark:bg-white/5" />}
        {items?.length === 0 && (
          <div className="p-10 text-center">
            <div className="text-[26px] opacity-40">☰</div>
            <strong className="mt-2 block text-[13.5px]">No beneficiaries</strong>
            <p className="mt-1 text-[12px] text-muted">Add a number once and it will be here next time.</p>
          </div>
        )}
        {items?.map((item) => (
          <div key={item.id} className="flex items-center gap-3 p-3.5">
            <Avatar name={item.name} size={38} />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold">{item.name}</div>
              <div className="num text-[11.5px] text-muted">{item.bank} · {phone(item.accountNumber)}</div>
            </div>
            <button className="rounded-xl border border-line px-3 py-1.5 text-[11.5px] text-muted hover:text-danger dark:border-white/10" onClick={() => remove(item.id)}>
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
