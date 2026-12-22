import React, { useEffect, useRef, useState } from 'react';

interface CountUpProps {
  value: number;
  /** Number to start from. Default 0. */
  from?: number;
  delayMs?: number;
  durationMs?: number;
}

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A score that counts up to its value. Screen readers get the final number. */
export const CountUp: React.FC<CountUpProps> = ({
  value,
  from = 0,
  delayMs = 0,
  durationMs = 700,
}) => {
  const [shown, setShown] = useState(() =>
    prefersReducedMotion() ? value : from
  );
  const shownRef = useRef(shown);

  useEffect(() => {
    const show = (n: number) => {
      shownRef.current = n;
      setShown(n);
    };
    const start = shownRef.current;
    if (start === value) return;
    if (prefersReducedMotion()) {
      show(value);
      return;
    }
    const startedAt = performance.now() + delayMs;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
      const eased = 1 - (1 - t) ** 3;
      show(Math.round(start + (value - start) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, delayMs, durationMs]);

  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {shown}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
};
