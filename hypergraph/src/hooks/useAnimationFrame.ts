import { useEffect, useRef } from 'react';

/** Calls `callback(nowMs)` on every animation frame while mounted. */
export function useAnimationFrame(callback: (nowMs: number) => void): void {
  const saved = useRef(callback);
  saved.current = callback;

  useEffect(() => {
    let handle = 0;
    const loop = (now: number) => {
      saved.current(now);
      handle = requestAnimationFrame(loop);
    };
    handle = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(handle);
  }, []);
}
