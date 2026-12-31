/**
 * The plum ground, alive: four drifting light blobs, two wide wave layers and
 * a fine grain. Fixed behind everything, decorative, transform/opacity only,
 * and still when the visitor asks for reduced motion.
 */
const WAVE = 'M0,200 C100,140 300,260 400,200 S700,140 800,200 S1100,260 1200,200 S1500,140 1600,200 L1600,400 L0,400 Z';

export default function CyberBackground() {
  return (
    <div className="fynza-bg" aria-hidden="true">
      <div className="fynza-bg__blob fynza-bg__blob--1" />
      <div className="fynza-bg__blob fynza-bg__blob--2" />
      <div className="fynza-bg__blob fynza-bg__blob--3" />
      <div className="fynza-bg__blob fynza-bg__blob--4" />
      <div className="fynza-bg__waves">
        <svg viewBox="0 0 1600 400" preserveAspectRatio="none">
          <path d={WAVE} fill="#ffffff" opacity="0.06" />
        </svg>
        <svg viewBox="0 0 1600 400" preserveAspectRatio="none" className="is-slow">
          <path d={WAVE} fill="var(--color-brand)" opacity="0.08" />
        </svg>
      </div>
      <div className="fynza-bg__grain" />
    </div>
  );
}
