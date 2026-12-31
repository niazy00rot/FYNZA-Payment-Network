/** The signature element: money travelling from the sending bank, through the IPN, to the receiving bank. */
export default function MoneyFlow({ status = 'idle', compact = false, once = false, latencyMs = null, sender = 'Nile Bank', receiver = 'Horizon Bank' }) {
  const blocked = status === 'blocked';
  const done = status === 'done';
  const moving = status === 'sending';
  const speed = '1s';
  const ink = 'var(--color-brand)';

  return (
    <>
    <svg
      viewBox="0 0 560 150"
      className={`flow-svg w-full ${compact ? 'aspect-[56/15]' : 'aspect-[8/3]'}`}
      role="img"
      aria-label={`Money path from ${sender} through the FYNZA network to ${receiver}`}
    >
      <path d="M120 75 H 234" stroke="#E4E9F2" strokeWidth="2" />
      <path d="M326 75 H 440" stroke="#E4E9F2" strokeWidth="2" />
      <path d="M120 75 H 234" stroke={ink} strokeWidth="2" className={status === 'idle' ? '' : 'flow-line'} opacity="0.9" />
      <path d="M326 75 H 440" stroke={ink} strokeWidth="2" className={status === 'idle' ? '' : 'flow-line'} opacity="0.9" />

      {/* the arrival halo sits behind the receiving chip, so it reads as one piece with it */}
      {done && <rect x="431" y="39" width="128" height="72" rx="22" fill="none" stroke={ink} strokeWidth="1.6" opacity="0.45" />}

      <g>
        <rect x="10" y="48" width="110" height="54" rx="14" fill="#0E1B3D" />
        <text x="65" y="72" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">{sender}</text>
        <text x="65" y="88" textAnchor="middle" fill="#9aa6c2" fontSize="9">From</text>
      </g>

      <g>
        <circle cx="280" cy="75" r="46" fill={blocked ? '#FDECEC' : '#EFECFF'} />
        <circle cx="280" cy="75" r="46" fill="none" stroke={ink} strokeWidth="1.5" opacity="0.5" />
        <text x="280" y="71" textAnchor="middle" fontSize="11" fontWeight="700" fill={ink}>FYNZA</text>
        <text x="280" y="86" textAnchor="middle" fontSize="9" fill={ink} opacity="0.8">IPN</text>
        {blocked && <circle cx="280" cy="75" r="58" fill="none" stroke={ink} strokeWidth="2" strokeDasharray="4 5" />}
      </g>

      <g>
        <rect x="440" y="48" width="110" height="54" rx="14" fill="#0E1B3D" />
        <text x="495" y="72" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">{receiver}</text>
        <text x="495" y="88" textAnchor="middle" fill="#9aa6c2" fontSize="9">To</text>
      </g>

      {/* the dots run only while the money is actually moving */}
      {moving &&
        [0, 0.5, 1].map((delay, index) => (
          <g key={index}>
            <circle r="6" fill={ink}>
              <animateMotion dur={speed} repeatCount={once ? '1' : 'indefinite'} fill="freeze" begin={`${delay * 0.25}s`} path="M120 75 H 440" />
            </circle>
            <circle r="3" fill="#fff" opacity="0.85">
              <animateMotion dur={speed} repeatCount={once ? '1' : 'indefinite'} fill="freeze" begin={`${delay * 0.25}s`} path="M120 75 H 440" />
            </circle>
          </g>
        ))}

      {blocked && (
        <text x="280" y="28" textAnchor="middle" fontSize="10" fill={ink} fontWeight="600">Stopped before the network</text>
      )}

      {done && latencyMs !== null && latencyMs !== undefined ? (
        <text x="280" y="142" textAnchor="middle" fontSize="10" fill={ink} fontWeight="600">
          settled in {latencyMs} ms
        </text>
      ) : null}
    </svg>
      {/* On a phone the wide diagram shrinks to specks. Same route, stacked, at
          reading size: sender on top, the FYNZA hop in the middle, receiver below. */}
      <div className="flow-narrow" aria-hidden="true">
        <div className="flow-stop">
          <span className="flow-bank">{sender}</span>
          <span className="flow-role">From</span>
        </div>
        <div className="flow-hop">
          <span className="flow-hop-chip">FYNZA<em>IPN</em></span>
          {done && latencyMs !== null && latencyMs !== undefined ? (
            <span className="flow-hop-ms">settled in {latencyMs} ms</span>
          ) : blocked ? (
            <span className="flow-hop-ms">stopped before the network</span>
          ) : null}
        </div>
        <div className="flow-stop">
          <span className="flow-bank">{receiver}</span>
          <span className="flow-role">To</span>
        </div>
      </div>
    </>
  );
}
