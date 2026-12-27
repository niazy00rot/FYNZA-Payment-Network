import { useEffect, useRef, useState } from 'react';

/**
 * Counts a number to its new value. It never delays a request: the request is
 * already answered, this only animates the last frame of it. Reduced motion
 * jumps straight to the value.
 */
export default function CountUp({ value = 0, format = (shown) => shown.toFixed(2), duration = 700, className = '' }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    const from = fromRef.current;
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || from === target || Math.abs(target - from) < 0.005) {
      fromRef.current = target;
      setShown(target);
      return undefined;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setShown(from + (target - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return <span className={className}>{format(shown)}</span>;
}
