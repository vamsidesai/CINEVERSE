import { useEffect, useRef } from 'react';

export default function AmbientStage() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);

    function onResize() {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }
    window.addEventListener('resize', onResize);

    const motes = Array.from({ length: 34 }, (_, i) => ({
      x: (i * 197) % Math.max(400, w),
      y: (i * 131) % Math.max(400, h),
      r: 1 + (i % 3) * 0.85,
      vx: (i % 2 === 0 ? 1 : -1) * (0.08 + (i % 4) * 0.04),
      vy: -0.14 - (i % 5) * 0.05,
      alpha: 0.08 + (i % 4) * 0.045,
      gold: i % 3 !== 0,
    }));

    let rafId = null;
    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        m.x += m.vx;
        m.y += m.vy;
        if (m.y < -10) m.y = h + 10;
        if (m.x < -10) m.x = w + 10;
        if (m.x > w + 10) m.x = -10;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = m.gold ? `rgba(245, 196, 81, ${m.alpha})` : `rgba(0, 229, 196, ${m.alpha * 0.85})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}
