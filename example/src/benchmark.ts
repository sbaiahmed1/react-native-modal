import { useEffect, useState } from 'react';

/** Keeps the JS thread busy for a while, without a pause. */
export const block = (ms: number) => {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Busy on purpose.
  }
};

/**
 * Keeps the JS thread occupied 60% of the time, like an app that is
 * rendering or parsing while a modal animates.
 */
export const useBusyThread = (busy: boolean) => {
  useEffect(() => {
    if (!busy) {
      return;
    }
    const interval = setInterval(() => {
      const end = performance.now() + 60;
      while (performance.now() < end) {
        // Busy on purpose.
      }
    }, 100);
    return () => clearInterval(interval);
  }, [busy]);
};

const CYCLES = 10;
const PERIOD = 2000;
/** Each benchmark runs for 20 seconds, in a slot of 24 seconds. */
const SLOT = 24000;

/**
 * Opens and closes a demo ten times, and counts the frames of the JS thread
 * meanwhile. Measure the UI thread from outside the app.
 */
export const useBenchmark = <Id extends string>(
  setOpen: (id: Id | null) => void
) => {
  const [result, setResult] = useState('');

  const run = (id: Id) => {
    const gaps: number[] = [];
    let last = performance.now();
    let running = true;
    const tick = () => {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
      if (running) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
    setResult((previous) => previous || 'Running');
    for (let cycle = 0; cycle < CYCLES; cycle++) {
      setTimeout(() => setOpen(id), cycle * PERIOD);
      setTimeout(() => setOpen(null), cycle * PERIOD + PERIOD / 2);
    }
    setTimeout(() => {
      running = false;
      const total = gaps.reduce((sum, gap) => sum + gap, 0);
      const sorted = [...gaps].sort((a, b) => a - b);
      const frame = sorted[Math.floor(sorted.length / 2)] ?? 0;
      const slow = gaps.filter((gap) => gap > frame * 1.5).length;
      const line =
        `${id}: JS ${((gaps.length * 1000) / total).toFixed(1)} fps, ` +
        `frame ${frame.toFixed(1)} ms, ` +
        `worst ${sorted[sorted.length - 1]?.toFixed(0)} ms, ` +
        `${slow} slow of ${gaps.length}`;
      setResult((previous) =>
        previous === 'Running' ? line : `${previous}\n${line}`
      );
    }, CYCLES * PERIOD);
  };

  const runAll = (ids: readonly Id[]) => {
    setResult('');
    ids.forEach((id, index) => setTimeout(() => run(id), index * SLOT));
  };

  return { result, run, runAll };
};
