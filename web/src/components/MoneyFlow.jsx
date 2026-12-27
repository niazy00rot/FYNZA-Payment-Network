/** The signature element: money travelling from the sending bank to the IPN to the receiving bank. */
export default function MoneyFlow({ status = 'idle', compact = false, once = false, latencyMs = null, sender = 'Nile Bank', receiver = 'Horizon Bank' }) {
  const blocked = status === 'blocked';
  const done = status === 'done';
  const speed = status === 'sending' ? '1s' : '2.6s';
  const lineColor = blocked ? '#E5484D' : done ? '#19C29A' : '#5B3DF5';

  return (
    <svg viewBox="0 0 560 150" className={compact ? 'h-[110px] w-full' : 'h-[150px] w-full'} role="img" aria-label="Money path بين البنكين">
      <path d="M470 75 H 340" stroke="#E4E9F2" strokeWidth="2" />
      <path d="M220 75 H 90" stroke="#E4E9F2" strokeWidth="2" />
      <path d="M470 75 H 340" stroke={lineColor} strokeWidth="2" className={status === 'idle' ? '' : 'flow-line'} opacity="0.9" />
      <path d="M220 75 H 90" stroke={lineColor} strokeWidth="2" className={status === 'idle' ? '' : 'flow-line'} opacity="0.9" />

      <g>
        <rect x="440" y="48" width="110" height="54" rx="14" fill="#0E1B3D" />
        <text x="495" y="72" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">{sender}</text>
        <text x="495" y="88" textAnchor="middle" fill="#9aa6c2" fontSize="9">Bank A</text>
      </g>

      <g>
        <circle cx="280" cy="75" r="46" fill={blocked ? '#FDEceC' : '#EFECFF'} />
        <circle cx="280" cy="75" r="46" fill="none" stroke={blocked ? '#E5484D' : '#5B3DF5'} strokeWidth="1.5" opacity="0.5" />
        <text x="280" y="71" textAnchor="middle" fontSize="11" fontWeight="700" fill={blocked ? '#E5484D' : '#5B3DF5'}>FYNZA</text>
        <text x="280" y="86" textAnchor="middle" fontSize="9" fill={blocked ? '#E5484D' : '#5B3DF5'} opacity="0.8">IPN</text>
        {blocked && <circle cx="280" cy="75" r="58" fill="none" stroke="#E5484D" strokeWidth="2" strokeDasharray="4 5" />}
      </g>

      <g>
        <rect x="10" y="48" width="110" height="54" rx="14" fill="#0E1B3D" />
        <text x="65" y="72" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">{receiver}</text>
        <text x="65" y="88" textAnchor="middle" fill="#9aa6c2" fontSize="9">Bank B</text>
      </g>

      {!blocked &&
        [0, 0.5, 1].map((delay, index) => (
          <g key={index}>
            <circle r="6" fill={done ? '#19C29A' : '#5B3DF5'}>
              <animateMotion dur={speed} repeatCount={once ? '1' : 'indefinite'} fill="freeze" begin={`${delay * 0.25}s`} path="M470 75 H 90" />
            </circle>
            <circle r="3" fill="#fff" opacity="0.85">
              <animateMotion dur={speed} repeatCount={once ? '1' : 'indefinite'} fill="freeze" begin={`${delay * 0.25}s`} path="M470 75 H 90" />
            </circle>
          </g>
        ))}

      {blocked && (
        <text x="395" y="40" textAnchor="middle" fontSize="10" fill="#E5484D" fontWeight="600">Stopped before the network</text>
      )}

      {done && (
        <g>
          <circle cx="65" cy="75" r="34" fill="none" stroke="#19C29A" strokeWidth="1.6" opacity="0.55" />
          {latencyMs !== null && latencyMs !== undefined ? (
            <text x="280" y="142" textAnchor="middle" fontSize="10" fill="#19C29A" fontWeight="600">
              settled in {latencyMs} ms
            </text>
          ) : null}
        </g>
      )}
    </svg>
  );
}
