import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Rear camera stream. `epoch` must also be the <video> element's key: each
 * restart gets a fresh element, because a reused one can come back from the
 * background drawn at the wrong size.
 */
export function useCamera(epoch: number) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [wanted, setWanted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = useCallback(() => setWanted(true), []);

  useEffect(() => {
    if (!wanted) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('Camera needs HTTPS (or localhost).');
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        const video = videoRef.current;
        if (cancelled || !video) return stop();
        video.srcObject = stream;
        await video.play();
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Camera unavailable.');
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [wanted, epoch]);

  return { videoRef, error, start };
}
