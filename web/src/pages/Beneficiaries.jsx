import { Icon } from '../components/Icon';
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
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = () =>
    api
      .beneficiaries()
      .then((rows) => {
        setItems(rows);
        setLoadError(null);
      })
      .catch((err) => {
        // a failed read left the skeleton pulsing for ever, with no words
        setItems(null);
        setLoadError(
          err?.status === 401 || err?.status === 403
            ? 'Your session ended before the list could be read. Sign in again.'
            : 'Your saved beneficiaries could not be loaded just now. Nothing has changed.',
        );
      });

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
      if (editing) await api.updateBeneficiary(editing, { accountNumber: preview.phone ?? preview.accountNumber });
      else await api.addBeneficiary({ accountNumber: preview.phone ?? preview.accountNumber });
      setPreview(null);
      setQuery('');
      setEditing(null);
      await load();
    } catch (err) {
      setError(
        err?.code === 'RECIPIENT_NOT_FOUND'
          ? REASON_TEXT.RECIPIENT_NOT_FOUND
          : err?.code === 'SELF_TRANSFER'
            ? 'You cannot add your own account.'
            : err?.message || 'The number could not be saved. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    setError(null);
    try {
      await api.removeBeneficiary(id);
      await load();
    } catch (err) {
      setError(
        err?.status === 401 || err?.status === 403
          ? 'Your session ended. Sign in again to remove a beneficiary.'
          : 'That beneficiary could not be removed. Try again.',
      );
    }
  };

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="page-head">
        <div className="page-head-main">
          <span className="eyebrow">Beneficiaries</span>
          <h1 className="chic-page-title">Beneficiaries</h1>
          <p className="page-line">Numbers saved for instant transfers inside the network.</p>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">Saved numbers</div>
            <ul className="rail-list">
              <li>Add a number once, by account number, and it is here next time.</li>
              <li>A saved number can be picked as the recipient when you transfer.</li>
              <li>Delete removes the number from this list.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-5 lg:order-1">
          {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}

          <form onSubmit={lookup} className="card space-y-3 p-5">
            <label className="label" htmlFor="beneficiary">{editing ? 'Change this beneficiary to another number' : 'Add a beneficiary by account number'}</label>
            <div className="flex gap-2">
              <input id="beneficiary" className="input num flex-1" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="01xxxxxxxxx" inputMode="numeric" />
              <button className="btn btn-ghost" disabled={busy || query.trim().length < 4}>{busy ? <Spinner className="border-brand/30 border-t-brand" /> : 'Check'}</button>
            </div>
            {preview && (
              <div className="flex items-center gap-3 rounded-2xl border border-brand/40 bg-brand-soft/50 p-3">
                <div className="flex-1">
                  <div className="text-[14px] font-semibold">{preview.name}</div>
                  <div className="num text-[13px] text-muted">{preview.bank} · {phone(preview.accountNumber)}</div>
                </div>
                <button type="button" className="btn btn-primary h-9 px-4 text-[13px]" onClick={save} disabled={busy}>{editing ? 'Save the change' : 'Save'}</button>
                {editing ? <button type="button" className="btn btn-ghost h-9 px-3 text-[13px]" onClick={() => { setEditing(null); setPreview(null); setQuery(''); }}>Cancel</button> : null}
              </div>
            )}
          </form>

          <div className="card divide-y divide-line dark:divide-white/10">
            {loadError ? (
              <div className="p-5 text-[13px]">
                <p className="text-danger">{loadError}</p>
                <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => load()}>
                  Try again
                </button>
              </div>
            ) : items === null ? (
              <div className="h-16 animate-pulse rounded-2xl bg-canvas dark:bg-white/5" />
            ) : null}
            {items?.length === 0 && (
              <div className="p-10 text-center">
                <div className="text-[24px] opacity-40"><Icon name="menu" size={22} /></div>
                <strong className="mt-2 block text-[13px]">No beneficiaries</strong>
                <p className="mt-1 text-[13px] text-muted">Add a number once and it will be here next time.</p>
              </div>
            )}
            {items?.map((item) => (
              <div key={item.id} className="flex items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold">{item.name}</div>
                  <div className="num mt-0.5 text-[13px] text-muted">{item.bank} · <span className="whitespace-nowrap">{phone(item.accountNumber)}</span></div>
                </div>
                <button className="rounded-xl border border-line px-3 py-1.5 text-[13px] text-muted dark:border-white/10" onClick={() => { setEditing(item.id); setQuery(item.accountNumber); setPreview(null); setError(null); }}>
                  Edit
                </button>
                <button className="rounded-xl border border-line px-3 py-1.5 text-[13px] text-muted hover:text-danger dark:border-white/10" onClick={() => remove(item.id)}>
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
