import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createIosCompass } from './compass';
import { poseFromEuler, type Pose } from './orientationMath';

export type CompassSource = 'none' | 'absolute' | 'ios' | 'relative';

interface CompassEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

/**
 * Latest sensor pose, referenced to magnetic north, kept in a ref so the
 * render loop can read it without re-rendering React.
 */
export function useOrientation(epoch: number): {
  poseRef: RefObject<Pose | null>;
  source: CompassSource;
  accuracy: number | null;
  /** iOS only: false until the phone has been tipped down once. */
  settled: boolean;
  start: () => Promise<void>;
} {
  const poseRef = useRef<Pose | null>(null);
  const [source, setSource] = useState<CompassSource>('none');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [settled, setSettled] = useState(true);
  const [enabled, setEnabled] = useState(false);

  /** Must be called directly from a tap: iOS only prompts then. */
  const start = useCallback(async () => {
    const ctor = window.DeviceOrientationEvent as unknown as
      { requestPermission?: () => Promise<PermissionState> } | undefined;
    if (!ctor) return;
    try {
      await ctor.requestPermission?.();
    } catch {
      // Listen anyway: browsers that refuse simply send no events.
    }
    setEnabled(true);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    // Forget everything learned before the app was last in the background.
    poseRef.current = null;
    setSource('none');
    setAccuracy(null);
    setSettled(true);
    const iosCompass = createIosCompass();
    let hasAbsolute = false;

    const handle = (event: Event) => {
      const e = event as CompassEvent;
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
      let alpha = e.alpha;

      if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
        const fixed = iosCompass(e.alpha, e.beta, e.webkitCompassHeading);
        alpha = fixed.alpha;
        setSettled(fixed.trusted);
        setSource('ios');
        setAccuracy(e.webkitCompassAccuracy ?? null);
      } else if (event.type === 'deviceorientationabsolute' || e.absolute) {
        hasAbsolute = true;
        setSource('absolute');
      } else {
        if (hasAbsolute) return; // prefer the north-referenced stream
        setSource('relative');
      }
      poseRef.current = poseFromEuler(alpha, e.beta, e.gamma, angle);
    };

    window.addEventListener('deviceorientationabsolute', handle);
    window.addEventListener('deviceorientation', handle);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handle);
      window.removeEventListener('deviceorientation', handle);
    };
  }, [enabled, epoch]);

  return { poseRef, source, accuracy, settled, start };
}
