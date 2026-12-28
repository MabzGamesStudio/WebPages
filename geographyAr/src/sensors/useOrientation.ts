import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { DEG, wrap180 } from '../geo/wgs84';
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
export function useOrientation(): {
  poseRef: RefObject<Pose | null>;
  source: CompassSource;
  accuracy: number | null;
  start: () => Promise<void>;
} {
  const poseRef = useRef<Pose | null>(null);
  const [source, setSource] = useState<CompassSource>('none');
  const [accuracy, setAccuracy] = useState<number | null>(null);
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
    let iosOffset: number | null = null;
    let hasAbsolute = false;

    const handle = (event: Event) => {
      const e = event as CompassEvent;
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
      let alpha = e.alpha;

      if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
        // iOS alpha has an arbitrary zero. Learn its offset from the compass while
        // the phone is flat enough for the heading to be trustworthy.
        const measured = e.webkitCompassHeading + e.alpha;
        if (iosOffset === null) iosOffset = measured;
        else if (Math.cos(e.beta * DEG) > 0.4) iosOffset += wrap180(measured - iosOffset) * 0.05;
        alpha = e.alpha - iosOffset;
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
  }, [enabled]);

  return { poseRef, source, accuracy, start };
}
