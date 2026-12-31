import { useEffect, useRef } from 'react';

/**
 * One row of code slots, shared by every surface that asks for digits in the
 * app: the balance PIN, the history PIN, setting a PIN, repeating it, and the
 * emailed code. Typing runs straight through the row, so a person never has to
 * click box by box. Backspace steps back and clears, arrows move, paste fills.
 *
 * This lives at module scope on purpose. A component declared inside another
 * component is a new component type on every render, so React unmounts and
 * remounts the inputs and the caret is thrown away after each digit. That is
 * what made every slot need its own click.
 */
export default function CodeSlots({
  length = 4,
  value = [],
  onChange,
  label = 'Code digits',
  mask = true,
  autoFocus = false,
  focusToken = 0,
  className = '',
}) {
  const refs = useRef([]);
  const values = Array.from({ length }, (_, index) => value[index] ?? '');

  const focusAt = (index) => {
    const node = refs.current[Math.max(0, Math.min(length - 1, index))];
    if (!node) return;
    node.focus();
    try { node.select(); } catch { /* select is best effort */ }
  };

  // Opening a dialog puts the caret in the first empty slot; an error that
  // clears the row does the same through focusToken.
  useEffect(() => {
    if (!autoFocus) return;
    const firstEmpty = values.findIndex((digit) => !digit);
    focusAt(firstEmpty === -1 ? 0 : firstEmpty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, focusToken]);

  const write = (index, raw) => {
    const clean = String(raw ?? '').replace(/\D/g, '');
    if (!clean) {
      const next = [...values];
      next[index] = '';
      onChange(next);
      return;
    }
    // A paste or a fast keyboard hands us several digits at once: fill forward
    // from this slot instead of dropping everything into one box.
    const next = [...values];
    let cursor = index;
    for (const char of clean) {
      if (cursor >= length) break;
      next[cursor] = char;
      cursor += 1;
    }
    onChange(next);
    focusAt(cursor >= length ? length - 1 : cursor);
  };

  const onKeyDown = (index, event) => {
    const { key } = event;
    if (key === 'Backspace') {
      event.preventDefault();
      const next = [...values];
      if (next[index]) {
        next[index] = '';
        onChange(next);
        return;
      }
      if (index > 0) {
        next[index - 1] = '';
        onChange(next);
        focusAt(index - 1);
      }
      return;
    }
    if (key === 'Delete') {
      event.preventDefault();
      const next = [...values];
      next[index] = '';
      onChange(next);
      return;
    }
    if (key === 'ArrowLeft') { event.preventDefault(); focusAt(index - 1); return; }
    if (key === 'ArrowRight') { event.preventDefault(); focusAt(index + 1); return; }
    if (key === 'Home') { event.preventDefault(); focusAt(0); return; }
    if (key === 'End') { event.preventDefault(); focusAt(length - 1); return; }
    if (/^[0-9]$/.test(key)) {
      event.preventDefault();
      const next = [...values];
      next[index] = key;
      onChange(next);
      focusAt(index + 1);
    }
  };

  return (
    <div className={`flex items-center gap-3 ${className}`} role="group" aria-label={label}>
      {values.map((digit, index) => (
        <input
          key={index}
          ref={(node) => { refs.current[index] = node; }}
          value={digit}
          onChange={(event) => write(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={(event) => { event.preventDefault(); write(index, event.clipboardData.getData('text')); }}
          onFocus={(event) => event.target.select()}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          aria-label={`Digit ${index + 1}`}
          style={mask ? { WebkitTextSecurity: 'disc', textSecurity: 'disc' } : undefined}
          className="chic-slot num h-14 w-12 rounded-xl border border-line bg-canvas text-center text-[19px] font-bold text-ink outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/40 dark:border-white/15 dark:bg-white/5 dark:text-white"
        />
      ))}
    </div>
  );
}
