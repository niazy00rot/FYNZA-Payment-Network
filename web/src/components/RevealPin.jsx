import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import CodeSlots from './CodeSlots';

/**
 * The gate in front of money on screen. It sets the 4-digit PIN the first time,
 * checks it every time after, and replaces it only through an emailed code.
 * Four digit slots, one opaque card, and a backdrop that dims the page behind.
 */
export function pinErrorText(err) {
  // the server's own sentence is the one to show: it carries the attempts left
  // and the lock time, which a generic line cannot
  const serverMessage = err?.body?.message;
  if (serverMessage) {
    // a locked line once carried a leftover "N attempts left" fragment
    return /locked/i.test(serverMessage)
      ? serverMessage.replace(/\s*\d+\s+attempts? left before it locks\.?/i, '').trim()
      : serverMessage;
  }
  const message = err?.message ?? '';
  if (message && message !== 'Request failed') return message;
  const code = String(err?.code ?? '');
  const status = err?.status;
  if (code.includes('OTP') || code.includes('CODE')) return 'That code is not right. Check it and try again.';
  if (code.includes('PIN') || status === 401 || status === 403) return 'That PIN is not right. Try again.';
  if (status === 429) return 'Too many tries. Wait a minute, then try again.';
  if (status === 400) return 'That did not go through. Check the digits and try again.';
  if (!status) return 'We could not reach the bank just now. Try again in a moment.';
  return 'The check did not finish. Try again in a moment.';
}

export default function RevealPin({ open, onClose, onRevealed, title = 'Show your balance' }) {
  const [state, setState] = useState(null);
  const [digits, setDigits] = useState(['', '', '', '']);
  const [confirmDigits, setConfirmDigits] = useState(['', '', '', '']);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('enter'); // enter | set | reset
  const [focusToken, setFocusToken] = useState(0);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDigits(['', '', '', '']);
    setConfirmDigits(['', '', '', '']);
    setCode('');
    setError(null);
    setNotice(null);
    setBusy(false);
    api.pinState()
      .then((next) => { setState(next); setMode(next.set ? 'enter' : 'set'); })
      .catch(() => { setState(null); setMode('enter'); });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const pin = digits.join('');
  const confirmPin = confirmDigits.join('');
  const complete = (value) => value.length === 4;


  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(pinErrorText(err));
      // a locked PIN is not a wrong digit: stop asking for digits nobody can use
      if (String(err?.code ?? '') === 'PIN_LOCKED') setLocked(true);
      setDigits(['', '', '', '']);
      setFocusToken((token) => token + 1);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => run(async () => {
    if (mode === 'set') {
      if (!complete(pin)) throw new Error('Enter all four digits.');
      if (pin !== confirmPin) throw new Error('The two PINs are not the same.');
      await api.setPin(pin);
    }
    const result = mode === 'reset'
      ? await api.resetPin(code.trim(), pin)
      : await api.verifyPin(pin);
    onRevealed(result?.revealSeconds ?? 30, pin);
  });

  const requestCode = () => run(async () => {
    const sent = await api.requestPinCode();
    setNotice(sent);
    setMode('reset');
    setDigits(['', '', '', '']);
  });

  return createPortal(
    <div className="chic-scrim" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="chic-sheet w-full max-w-[420px] rounded-3xl border border-line bg-white p-6"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 className="chic-sheet-title text-[16px] font-bold text-ink dark:text-white">
          {mode === 'reset' ? 'Set a new PIN' : mode === 'set' ? 'Choose your PIN' : title}
        </h2>
        <p className="chic-sheet-line mt-1.5 text-[13px] leading-5 text-muted">
          {mode === 'set'
            ? 'Four digits, asked every time you show your balance or your savings.'
            : mode === 'reset'
              ? `Enter the 6-digit code we sent to ${notice?.to ?? 'your email'}, then choose a new PIN.`
              : 'Enter your 4-digit PIN to show the amount.'}
        </p>

        {mode === 'reset' ? (
          <div className="mt-5">
            <label className="eyebrow" htmlFor="pin-code">Email code</label>
            <input
              id="pin-code"
              className="input num mt-1.5 w-full text-center text-[16px] tracking-[0.4em]"
              inputMode="numeric"
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
        ) : null}

        <div className="mt-5">
          <span className="eyebrow">{mode === 'reset' ? 'New PIN' : 'PIN'}</span>
          <div className="mt-2">
            <CodeSlots
              value={digits}
              onChange={(next) => { if (!locked) setDigits(next); }}
              label="PIN digits"
              autoFocus={!locked}
              focusToken={focusToken}
            />
          </div>
        </div>

        {mode === 'set' ? (
          <div className="mt-4">
            <span className="eyebrow">Repeat the PIN</span>
            <div className="mt-2">
              <CodeSlots value={confirmDigits} onChange={setConfirmDigits} label="Repeat PIN digits" />
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            {error}
            {state && state.set && !locked && typeof state.attemptsLeft === 'number' && state.attemptsLeft > 0 && state.attemptsLeft <= 3
              ? ` ${state.attemptsLeft} attempt${state.attemptsLeft === 1 ? '' : 's'} left before it locks.`
              : ''}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button className="btn btn-ghost w-full sm:w-auto" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            className="btn btn-primary w-full sm:w-auto sm:min-w-[132px]"
            onClick={submit}
            disabled={busy || locked || !complete(pin) || (mode === 'set' && !complete(confirmPin)) || (mode === 'reset' && code.length !== 6)}
          >
            {busy ? 'Checking…' : mode === 'set' ? 'Set PIN' : 'Show'}
          </button>
        </div>

        {mode !== 'set' ? (
          <button className={`mt-4 w-full text-center text-[13px] font-medium underline underline-offset-4 ${locked ? 'text-danger decoration-danger' : 'text-brand decoration-brand/40 hover:decoration-brand'}`} onClick={requestCode} disabled={busy}>
            Forgot the PIN? Email me a code
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
