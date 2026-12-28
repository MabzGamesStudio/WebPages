import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { drawHorizon } from '../ar/drawHorizon';
import { drawLines } from '../ar/drawLines';
import { drawPlaces, drawTarget, type Placed, type Target, type TargetInfo } from '../ar/drawPlaces';
import { drawRegionWalls, drawTownWalls } from '../ar/drawWalls';
import { LabelSpace } from '../ar/labels';
import { makeView } from '../ar/projection';
import type { LineSet } from '../geo/lines';
import type { RingTown, Span } from '../geo/ring';
import { azEl, wrap180, wrap360 } from '../geo/wgs84';
import { poseFromYawPitch, rotateHeading, smoothPose, type Pose } from '../sensors/orientationMath';
import type { Settings, Update } from '../settings';

export interface Scene {
  mode: 'explore' | 'ring';
  borders?: LineSet;
  grid?: LineSet;
  highlight?: LineSet;
  states?: LineSet;
  townLines?: LineSet;
  /** Straight-line distance window in which each layer is shown, or null if off. */
  windows: Record<'town' | 'state' | 'country', [number, number] | null>;
  places: Placed[];
  spans: Span[];
  ringTowns: RingTown[];
  target?: Target;
  targetInfo?: TargetInfo;
  height: number;
  ready: boolean;
}

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  poseRef: RefObject<Pose | null>;
  scene: Scene;
  settings: Settings;
  update: Update;
  declination: number;
  epoch: number;
  aligning: boolean;
  onLook: (look: { az: number; el: number; crowded: number; sensor: boolean }) => void;
}

export default function ARView(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const manual = useRef({ yaw: 0, pitch: -4 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let frame = 0;
    let smoothed: Pose | null = null;
    let reported = 0;

    const render = (time: number) => {
      frame = requestAnimationFrame(render);
      const { scene, settings, poseRef, videoRef, declination, onLook } = latest.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const sensor = poseRef.current;
      let pose: Pose;
      if (sensor) {
        smoothed = smoothed ? smoothPose(smoothed, sensor, 0.25) : sensor;
        pose = rotateHeading(smoothed, (settings.declination ? declination : 0) + settings.trim);
      } else {
        smoothed = null;
        pose = poseFromYawPitch(manual.current.yaw, manual.current.pitch);
      }
      const video = videoRef.current;
      const view = makeView(pose, width, height, settings.fov, video?.videoWidth, video?.videoHeight);

      let crowded = 0;
      if (scene.ready) {
        const space = new LabelSpace();
        const explore = scene.mode === 'explore';
        if (settings.grid && scene.grid) {
          drawLines(ctx, view, scene.grid, { color: '#6f8cff', width: 0.7, seen: 0.5, hidden: 0.25 });
        }
        if (settings.borders) {
          const dim = explore ? 1 : 0.4;
          const lines = [
            { set: scene.borders, window: scene.windows.country, color: '#35e0ff', width: 1.2 },
            { set: scene.states, window: scene.windows.state, color: '#9dff70', width: 1 },
            { set: scene.townLines, window: scene.windows.town, color: '#ffb347', width: 0.9 },
          ];
          for (const { set, window, color, width } of lines) {
            if (!set || !window) continue;
            const [min, max] = window;
            drawLines(ctx, view, set, { color, width, min, max, seen: dim, hidden: 0.65 * dim });
          }
        }
        if (scene.highlight) {
          drawLines(ctx, view, scene.highlight, { color: '#ffd60a', width: 2.5, seen: 1, hidden: 0.9 });
        }
        drawHorizon(ctx, view, scene.height);
        if (!explore) {
          const options = { rise: settings.wallRise, opacity: settings.wallOpacity, height: scene.height };
          drawRegionWalls(ctx, view, scene.spans, options);
          // Point towns stand in when town outlines are not available.
          crowded = drawTownWalls(ctx, view, scene.ringTowns, options);
        }
        if (scene.target && scene.targetInfo) {
          drawTarget(ctx, view, scene.target, scene.targetInfo, scene.height, space);
        }
        if (explore && settings.names) {
          drawPlaces(ctx, view, scene.places, space, ({ kind, distance }) => {
            if (kind === 'water' && !settings.water) return false;
            // Lakes and seas follow the state span, so far-off ones don't clutter.
            const window = kind === 'water' ? (scene.windows.state ?? scene.windows.country) : scene.windows[kind];
            return window !== null && distance >= window[0] && distance <= window[1];
          });
        }
      }

      // Crosshair
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(width / 2 - 10, height / 2);
      ctx.lineTo(width / 2 + 10, height / 2);
      ctx.moveTo(width / 2, height / 2 - 10);
      ctx.lineTo(width / 2, height / 2 + 10);
      ctx.stroke();

      if (time - reported > 200) {
        reported = time;
        onLook({ ...azEl(pose.forward), crowded, sensor: Boolean(sensor) });
      }
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, []);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onPointerDown = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerMove = (e: PointerEvent) => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const { settings, update, poseRef, aligning } = latest.current;
    const before = pointers.current.size === 2 ? spread() : 0;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const clampFov = (v: number) => Math.min(110, Math.max(20, v));

    if (pointers.current.size === 2) {
      // Pinch: spreading the fingers narrows the field of view (zooms in).
      if (before > 0) update({ fov: clampFov(settings.fov * (before / Math.max(1, spread()))) });
      return;
    }
    const perPixel = settings.fov / Math.max(window.innerWidth, window.innerHeight);
    const dx = (e.clientX - last.x) * perPixel;
    const dy = (e.clientY - last.y) * perPixel;
    if (!poseRef.current) {
      manual.current.yaw = wrap360(manual.current.yaw - dx);
      manual.current.pitch = Math.min(89, Math.max(-89, manual.current.pitch + dy));
    } else if (aligning) {
      // Drag the drawing until it lines up with the real world.
      update({ trim: wrap180(settings.trim - dx) });
    }
  };

  // A finger that was down when the app closed never sends "up".
  useEffect(() => pointers.current.clear(), [props.epoch]);

  const release = (e: PointerEvent) => pointers.current.delete(e.pointerId);

  return (
    <canvas
      ref={canvasRef}
      className="ar-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onWheel={(e) => props.update({ fov: Math.min(110, Math.max(20, props.settings.fov + Math.sign(e.deltaY) * 2)) })}
    />
  );
}
