// Orbit / pan / zoom / fly camera for the 3D atom view. Units: angstroms.

export type Mat4 = Float32Array;

export function perspective(fovY: number, aspect: number, near: number, far: number, out?: Mat4): Mat4 {
  // WebGPU clip space: z in [0, 1]
  const f = 1 / Math.tan(fovY / 2);
  const m = out ?? new Float32Array(16);
  m.fill(0);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (far * near) / (near - far);
  return m;
}

export function mul(a: Mat4, b: Mat4, out?: Mat4): Mat4 {
  const o = out ?? new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function lookAt(eye: V3, target: V3, up: V3, out?: Mat4): Mat4 {
  const f = norm(sub(target, eye));
  const s = norm(cross(f, up));
  const u = cross(s, f);
  const m = out ?? new Float32Array(16);
  m.fill(0);
  m[0] = s[0]; m[4] = s[1]; m[8] = s[2];
  m[1] = u[0]; m[5] = u[1]; m[9] = u[2];
  m[2] = -f[0]; m[6] = -f[1]; m[10] = -f[2];
  m[12] = -dot(s, eye); m[13] = -dot(u, eye); m[14] = dot(f, eye);
  m[15] = 1;
  return m;
}

export class OrbitCamera {
  target: V3 = [0, 0, 0];
  yaw = 0.6;
  pitch = 0.5;
  dist = 400;
  fov = (50 * Math.PI) / 180;
  right: V3 = [1, 0, 0];
  up: V3 = [0, 1, 0];
  private keys = new Set<string>();
  private mView = new Float32Array(16);
  private mProj = new Float32Array(16);
  private mVP = new Float32Array(16);
  /** Smooth fly-to animation (focus on a component). */
  private anim: { t: number; dur: number; t0: V3; d0: number; t1: V3; d1: number } | null = null;

  constructor(private el: HTMLElement) {
    let drag: { x: number; y: number; pan: boolean } | null = null;
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => {
      this.anim = null;
      drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.pan) this.pan(-dx, dy);
      else {
        this.yaw -= dx * 0.005;
        this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.005));
      }
    });
    el.addEventListener("pointerup", () => (drag = null));
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.anim = null;
        this.zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
  }

  /**
   * Zoom by `factor` (< 1 zooms in) keeping the point under the cursor fixed on screen: the orbit
   * target slides toward (or away from) the cursor so zooming homes in on what you point at.
   */
  zoomAt(clientX: number, clientY: number, factor: number) {
    const r = this.el.getBoundingClientRect();
    const H = Math.max(1, r.height);
    const ox = clientX - r.left - r.width / 2;
    const oy = clientY - r.top - H / 2;
    const newDist = Math.max(4, Math.min(1e6, this.dist * factor));
    const t = Math.tan(this.fov / 2) * 2;
    const k0 = (this.dist * t) / H;
    const k1 = (newDist * t) / H;
    for (let i = 0; i < 3; i++) this.target[i] += (k0 - k1) * (this.right[i] * ox - this.up[i] * oy);
    this.dist = newDist;
  }

  /** Smoothly centre the view on a box (e.g. one component) and zoom to fit it. */
  focusBox(min: V3, max: V3, seconds = 0.5) {
    const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
    const d = Math.max(40, (r / Math.tan(this.fov / 2)) * 1.6);
    this.anim = { t: 0, dur: seconds, t0: [...this.target] as V3, d0: this.dist, t1: c, d1: d };
  }

  /** Move the orbit target in the screen plane. `px` are screen pixels. */
  pan(px: number, py: number) {
    const k = (this.dist * Math.tan(this.fov / 2) * 2) / Math.max(1, this.el.clientHeight);
    for (let i = 0; i < 3; i++) this.target[i] += (this.right[i] * px + this.up[i] * py) * k;
  }

  frame(min: V3, max: V3) {
    this.target = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
    this.dist = Math.max(60, r / Math.tan(this.fov / 2) * 1.2);
  }

  /** WASD to fly the target, Q/E down/up, R/F zoom. Call once per frame. */
  update(dt: number) {
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(a.dur, a.t + dt);
      const x = a.t / a.dur;
      const k = x * x * (3 - 2 * x);
      for (let i = 0; i < 3; i++) this.target[i] = a.t0[i] + (a.t1[i] - a.t0[i]) * k;
      // interpolate distance in log space so the zoom feels even
      this.dist = Math.exp(Math.log(a.d0) + (Math.log(a.d1) - Math.log(a.d0)) * k);
      if (a.t >= a.dur) this.anim = null;
    }
    const sp = this.dist * 0.8 * dt;
    const fwd: V3 = [-Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
    const side: V3 = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    const mv = (v: V3, s: number) => { for (let i = 0; i < 3; i++) this.target[i] += v[i] * s; };
    if (this.keys.has("w")) mv(fwd, sp);
    if (this.keys.has("s")) mv(fwd, -sp);
    if (this.keys.has("d")) mv(side, sp);
    if (this.keys.has("a")) mv(side, -sp);
    if (this.keys.has("e")) mv([0, 1, 0], sp);
    if (this.keys.has("q")) mv([0, 1, 0], -sp);
  }

  matrices(aspect: number): { viewProj: Mat4 } {
    const cp = Math.cos(this.pitch);
    const eye: V3 = [
      this.target[0] + this.dist * cp * Math.sin(this.yaw),
      this.target[1] + this.dist * Math.sin(this.pitch),
      this.target[2] + this.dist * cp * Math.cos(this.yaw),
    ];
    const view = lookAt(eye, this.target, [0, 1, 0], this.mView);
    this.right[0] = view[0]; this.right[1] = view[4]; this.right[2] = view[8];
    this.up[0] = view[1]; this.up[1] = view[5]; this.up[2] = view[9];
    const proj = perspective(this.fov, aspect, Math.max(0.5, this.dist * 0.01), this.dist * 50 + 1e5, this.mProj);
    return { viewProj: mul(proj, view, this.mVP) };
  }
}
