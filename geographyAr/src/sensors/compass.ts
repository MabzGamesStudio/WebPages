import { DEG, wrap180 } from '../geo/wgs84';

/**
 * iOS reports `alpha` from an arbitrary zero that changes every time the sensors
 * restart. This learns the offset to north from webkitCompassHeading, which is
 * only trustworthy while the phone is tipped well away from upright.
 */
export function createIosCompass() {
  let offset: number | null = null;
  let trusted = false;
  let disagreeing = 0;
  return (alpha: number, beta: number, heading: number) => {
    const measured = heading + alpha;
    const flat = Math.cos(beta * DEG) > 0.4;
    if (offset === null || (flat && !trusted)) {
      // First reading, or the first one worth believing: take it outright.
      offset = measured;
      trusted = flat;
    } else if (flat) {
      const error = wrap180(measured - offset);
      if (Math.abs(error) <= 45) {
        disagreeing = 0;
        offset += error * 0.05;
      } else if (++disagreeing > 30) {
        // A large, lasting disagreement means the zero point moved: jump to it.
        offset = measured;
        disagreeing = 0;
      }
    }
    return { alpha: alpha - offset, trusted };
  };
}
