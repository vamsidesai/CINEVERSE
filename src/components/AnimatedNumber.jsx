import { useEffect, useRef, useState } from 'react';

export default function AnimatedNumber({ value, duration = 700, format = (n) => Math.round(n).toLocaleString('en-IN') }) {
  const target = Number(value || 0);
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(0);

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }

    const from = prevRef.current;
    const start = performance.now();
    let rafId = null;

    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (target - from) * eased;
      setDisplay(current);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
        setDisplay(target);
      }
    }

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      prevRef.current = target;
    };
  }, [target, duration]);

  return <>{format(display)}</>;
}
