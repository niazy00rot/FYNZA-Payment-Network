import { Icon } from './Icon';
import { useEffect, useRef, useState } from 'react';

/**
 * A listbox that belongs to the design. The native popup is drawn by the
 * operating system, which is why it stayed white on a dark page; this one is
 * ours, so it opens on the same surface, border and text as the field.
 */
export default function Select({ id, value, onChange, options, label }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    const close = (event) => { if (box.current && !box.current.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const current = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className="relative" ref={box}>
      <button
        id={id}
        type="button"
        onClick={() => setOpen((state) => !state)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className="on-dark-field flex w-full items-center justify-between text-start"
      >
        <span>{current?.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <ul role="listbox" className="on-dark-list absolute z-30 mt-2 w-full overflow-hidden rounded-xl py-1">
          {options.map((option) => (
            <li key={option.value} role="option" aria-selected={option.value === value}>
              <button
                type="button"
                onClick={() => { onChange({ target: { value: option.value } }); setOpen(false); }}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-start text-[14px] ${option.value === value ? 'font-semibold' : ''}`}
              >
                {option.label}
                {option.value === value ? <span className="text-success"><Icon name="check" size={14} /></span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
