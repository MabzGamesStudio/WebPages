import { DEG, type Vec3 } from '../geo/wgs84';

/** Camera axes expressed in East/North/Up. */
export interface Pose {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/**
 * W3C DeviceOrientation angles (Z-X'-Y'') to camera axes. The rear camera looks
 * along the device's -Z. `screenAngle` is screen.orientation.angle.
 */
export function poseFromEuler(alpha: number, beta: number, gamma: number, screenAngle: number): Pose {
  const cA = Math.cos(alpha * DEG);
  const sA = Math.sin(alpha * DEG);
  const cB = Math.cos(beta * DEG);
  const sB = Math.sin(beta * DEG);
  const cG = Math.cos(gamma * DEG);
  const sG = Math.sin(gamma * DEG);
  // Columns of the device -> world matrix.
  const x: Vec3 = [cA * cG - sA * sB * sG, sA * cG + cA * sB * sG, -cB * sG];
  const y: Vec3 = [-sA * cB, cA * cB, sB];
  const z: Vec3 = [cA * sG + sA * sB * cG, sA * sG - cA * sB * cG, cB * cG];
  const c = Math.cos(screenAngle * DEG);
  const s = Math.sin(screenAngle * DEG);
  return {
    right: [c * x[0] - s * y[0], c * x[1] - s * y[1], c * x[2] - s * y[2]],
    up: [s * x[0] + c * y[0], s * x[1] + c * y[1], s * x[2] + c * y[2]],
    forward: [-z[0], -z[1], -z[2]],
  };
}

/** Level camera looking at a compass yaw and pitch (used for drag-to-look). */
export function poseFromYawPitch(yaw: number, pitch: number): Pose {
  return poseFromEuler(-yaw, 90 + pitch, 0, 0);
}

/** Turns the whole pose clockwise (towards east) by `deg` of compass heading. */
export function rotateHeading(pose: Pose, deg: number): Pose {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  const turn = (v: Vec3): Vec3 => [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
  return { right: turn(pose.right), up: turn(pose.up), forward: turn(pose.forward) };
}

const normalise = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Low-pass filter that keeps the three axes square to each other. */
export function smoothPose(prev: Pose, next: Pose, t: number): Pose {
  const mix = (a: Vec3, b: Vec3): Vec3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const forward = normalise(mix(prev.forward, next.forward));
  const u = mix(prev.up, next.up);
  const d = u[0] * forward[0] + u[1] * forward[1] + u[2] * forward[2];
  const up = normalise([u[0] - d * forward[0], u[1] - d * forward[1], u[2] - d * forward[2]]);
  const right: Vec3 = [
    forward[1] * up[2] - forward[2] * up[1],
    forward[2] * up[0] - forward[0] * up[2],
    forward[0] * up[1] - forward[1] * up[0],
  ];
  return { right, up, forward };
}
