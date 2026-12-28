import { useCallback, useEffect, useState } from 'react';

/**
 * A counter that goes up each time the app comes back to the foreground (or on
 * request). Camera, compass and GPS restart from scratch when it changes: phone
 * browsers do not reliably restore any of them.
 */
export function useResume(): [number, () => void] {
  const [epoch, setEpoch] = useState(0);
  const restart = useCallback(() => setEpoch((n) => n + 1), []);

  useEffect(() => {
    let away = false;
    const back = () => {
      if (!away) return;
      away = false;
      // iOS can return with the page scrolled or offset.
      window.scrollTo(0, 0);
      restart();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') away = true;
      else back();
    };
    const onHide = () => {
      away = true;
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', back);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', back);
    };
  }, [restart]);

  return [epoch, restart];
}
