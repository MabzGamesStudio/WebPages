import { DEG, direction, dot, type Vec3 } from '../geo/wgs84';
import type { Pose } from '../sensors/orientationMath';

export interface View {
  pose: Pose;
  width: number;
  height: number;
  /** Focal length in CSS pixels. */
  focal: number;
  /** Half-angle of a cone enclosing the whole screen, radians. */
  cone: number;
}

/**
 * `fov` is the angle across the long side of the camera frame. The video is
 * drawn "cover", so the frame's scaled size (not the screen's) sets the focal length.
 */
export function makeView(
  pose: Pose,
  width: number,
  height: number,
  fov: number,
  videoWidth = 0,
  videoHeight = 0,
): View {
  let long = Math.max(width, height);
  if (videoWidth && videoHeight) {
    long = Math.max(videoWidth, videoHeight) * Math.max(width / videoWidth, height / videoHeight);
  }
  const focal = long / 2 / Math.tan((fov * DEG) / 2);
  return { pose, width, height, focal, cone: Math.atan(Math.hypot(width, height) / 2 / focal) };
}

export interface Point {
  x: number;
  y: number;
}

/** Screen position of an ENU vector, or null when it is behind the camera. */
export function project(view: View, v: Vec3): Point | null {
  const z = dot(v, view.pose.forward);
  if (z <= Math.hypot(...v) * 0.05) return null;
  return {
    x: view.width / 2 + (view.focal * dot(v, view.pose.right)) / z,
    y: view.height / 2 - (view.focal * dot(v, view.pose.up)) / z,
  };
}

export const projectAzEl = (view: View, az: number, el: number) => project(view, direction(az, el));

export const onScreen = (view: View, p: Point, margin = 0) =>
  p.x >= -margin && p.x <= view.width + margin && p.y >= -margin && p.y <= view.height + margin;
