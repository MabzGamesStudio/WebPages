// 2D schematic editor. The document model mirrors circuit.rs (serde snake_case).

import { routeWire, outward, cellsOf, type Pt, type Rect } from "./route2d";

export type Kind =
  | "battery" | "ground" | "clock" | "button" | "led"
  | "not" | "and" | "or" | "nand" | "nor" | "xor" | "xnor"
  | "sr_latch" | "d_latch" | "d_flip_flop" | "nmos" | "pmos";

export interface Component { id: number; kind: Kind; x: number; y: number; param: number }
export interface PinRef { comp: number; pin: number }
export interface Wire { a: PinRef; b: PinRef }
export interface Circuit { components: Component[]; wires: Wire[] }

interface Spec { label: string; w: number; h: number; pins: { x: number; y: number; name: string }[] }

// Sizes in grid units. Pin order MUST match the comments in circuit.rs.
const gate = (label: string): Spec => ({
  label, w: 3, h: 2,
  pins: [{ x: 0, y: 0.5, name: "A" }, { x: 0, y: 1.5, name: "B" }, { x: 3, y: 1, name: "Y" }],
});
const seq = (label: string, a: string, b: string): Spec => ({
  label, w: 3, h: 3,
  pins: [{ x: 0, y: 0.75, name: a }, { x: 0, y: 2.25, name: b }, { x: 3, y: 0.75, name: "Q" }, { x: 3, y: 2.25, name: "Q'" }],
});

export const SPECS: Record<Kind, Spec> = {
  battery: { label: "BAT", w: 2, h: 2, pins: [{ x: 1, y: 0, name: "+" }, { x: 1, y: 2, name: "-" }] },
  ground: { label: "GND", w: 2, h: 1, pins: [{ x: 1, y: 0, name: "" }] },
  clock: { label: "CLK", w: 2, h: 2, pins: [{ x: 2, y: 1, name: "" }] },
  button: { label: "BTN", w: 2, h: 2, pins: [{ x: 2, y: 1, name: "" }] },
  led: { label: "LED", w: 2, h: 2, pins: [{ x: 0, y: 1, name: "" }] },
  not: { label: "NOT", w: 3, h: 2, pins: [{ x: 0, y: 1, name: "A" }, { x: 3, y: 1, name: "Y" }] },
  and: gate("AND"), or: gate("OR"), nand: gate("NAND"), nor: gate("NOR"), xor: gate("XOR"), xnor: gate("XNOR"),
  sr_latch: seq("SR", "S", "R"),
  d_latch: seq("D-LATCH", "D", "EN"),
  d_flip_flop: seq("D-FF", "D", "CLK"),
  nmos: { label: "NMOS", w: 2, h: 3, pins: [{ x: 0, y: 1.5, name: "G" }, { x: 2, y: 0, name: "D" }, { x: 2, y: 3, name: "S" }] },
  pmos: { label: "PMOS", w: 2, h: 3, pins: [{ x: 0, y: 1.5, name: "G" }, { x: 2, y: 0, name: "D" }, { x: 2, y: 3, name: "S" }] },
};

export const PALETTE: Kind[] = [
  "battery", "ground", "clock", "button", "led",
  "not", "and", "or", "nand", "nor", "xor", "xnor",
  "sr_latch", "d_latch", "d_flip_flop", "nmos", "pmos",
];

const GRID = 24; // px per grid unit at zoom 1

export interface LiveView {
  wireVoltage(i: number): number;
  pinVoltage(compIndex: number, pin: number): number;
  vdd: number;
}

export class Editor {
  circuit: Circuit = { components: [], wires: [] };
  live: LiveView | null = null;
  /** Called when a Button is clicked in live mode (compIndex, 0|1). */
  onButton: ((compIndex: number, value: number) => void) | null = null;

  private ctx: CanvasRenderingContext2D;
  private tool: Kind | "wire" | "select" = "select";
  private nextId = 1;
  private sel: number | null = null;
  private selWire: number | null = null;
  private wireFrom: PinRef | null = null;
  private mouse = { x: 0, y: 0 };
  private drag: { id: number; dx: number; dy: number } | null = null;
  private pan = { x: 40, y: 40 };
  private panning: { x: number; y: number } | null = null;
  private zoom = 1;
  /** Give every wire its own colour so they can be told apart. */
  wireColors = false;
  /** Outline each component in its own colour (same colours as the 3D ghost boxes). */
  boxColors = false;
  private routes: Pt[][] = [];
  private routeKey = "";

  constructor(private canvas: HTMLCanvasElement, toolbar: HTMLElement) {
    this.ctx = canvas.getContext("2d")!;
    this.buildToolbar(toolbar);
    canvas.addEventListener("pointerdown", (e) => this.down(e));
    canvas.addEventListener("pointermove", (e) => this.move(e));
    canvas.addEventListener("pointerup", () => { this.drag = null; this.panning = null; });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("dblclick", (e) => this.editParam(e));
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoom = Math.max(0.3, Math.min(3, this.zoom * Math.exp(-e.deltaY * 0.001)));
    }, { passive: false });
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (this.live) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (this.sel !== null) this.remove(this.sel);
        else if (this.selWire !== null) { this.circuit.wires.splice(this.selWire, 1); this.selWire = null; }
      }
      if (e.key === "Escape") { this.wireFrom = null; this.setTool("select"); }
    });
    this.load(demoCircuit());
  }

  setTool(t: Kind | "wire" | "select") {
    this.tool = t;
    this.wireFrom = null;
    this.toolbar?.querySelectorAll("button[data-tool]").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.tool === t));
  }
  private toolbar?: HTMLElement;
  private buildToolbar(el: HTMLElement) {
    this.toolbar = el;
    const add = (label: string, tool: string) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.dataset.tool = tool;
      b.onclick = () => this.setTool(tool as Kind);
      el.appendChild(b);
    };
    add("Select", "select");
    add("Wire", "wire");
    for (const k of PALETTE) add(SPECS[k].label, k);
    const btn = (label: string, fn: () => void, title = "") => {
      const b = document.createElement("button");
      b.textContent = label; b.title = title; b.onclick = fn;
      el.appendChild(b);
    };
    const wc = document.createElement("button");
    wc.textContent = "Wire colors";
    wc.title = "give every wire a different colour";
    wc.onclick = () => { this.wireColors = !this.wireColors; wc.classList.toggle("on", this.wireColors); };
    el.appendChild(wc);
    btn("Clear", () => this.load({ components: [], wires: [] }));
    btn("Save", () => this.save(), "download the circuit as JSON");
    btn("Load", () => this.pickFile(), "load a circuit JSON file");
    this.setTool("select");
  }

  load(c: Circuit) {
    this.circuit = c;
    this.nextId = Math.max(0, ...c.components.map((x) => x.id)) + 1;
    this.sel = null;
  }

  toJSON(): string { return JSON.stringify(this.circuit); }

  private save() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.circuit, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "circuit.json"; a.click();
    URL.revokeObjectURL(url);
  }

  private pickFile() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "application/json,.json";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try { this.load(sanitize(JSON.parse(await f.text()))); }
      catch (err) { alert(`Could not load circuit: ${(err as Error).message}`); }
    };
    inp.click();
  }

  /** Double-click a battery or clock to change its voltage / frequency. */
  private editParam(e: MouseEvent) {
    if (this.live) return;
    const r = this.canvas.getBoundingClientRect();
    const w = this.toWorld(e.clientX - r.left, e.clientY - r.top);
    const c = this.hitComp(w.x, w.y);
    if (!c) return;
    if (c.kind === "battery") {
      const v = parseFloat(prompt("Battery voltage (V), 0.5 - 1.8:", String(c.param)) ?? "");
      if (isFinite(v)) c.param = Math.max(0.5, Math.min(1.8, v));
    } else if (c.kind === "clock") {
      const v = parseFloat(prompt("Clock frequency (GHz), 0.1 - 3 (this transistor model tops out near 3 GHz):", String(c.param / 1e9)) ?? "");
      if (isFinite(v)) c.param = Math.max(0.1, Math.min(3, v)) * 1e9;
    }
  }

  /** Distance (screen px) from a point to the routed polyline of wire `i`. */
  private wireDist(i: number, px: number, py: number): number {
    const pts = (this.routes[i] ?? []).map((q) => this.toScreen(q.x, q.y));
    let best = Infinity;
    for (let k = 0; k + 1 < pts.length; k++) {
      const { x: x1, y: y1 } = pts[k], { x: x2, y: y2 } = pts[k + 1];
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
      best = Math.min(best, Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)));
    }
    return best;
  }

  /** Re-route every wire when parts move or wires change (cached otherwise). */
  private ensureRoutes() {
    const cs = this.circuit.components;
    const key = cs.map((c) => `${c.id}:${c.kind}:${c.x}:${c.y}`).join(",") + "|" +
      this.circuit.wires.map((w) => `${w.a.comp}.${w.a.pin}-${w.b.comp}.${w.b.pin}`).join(",");
    if (key === this.routeKey) return;
    this.routeKey = key;
    const rects: Rect[] = cs.map((c) => ({ x: c.x, y: c.y, w: SPECS[c.kind].w, h: SPECS[c.kind].h }));
    const end = (r: PinRef) => {
      const c = cs.find((q) => q.id === r.comp)!;
      const s = SPECS[c.kind], p = s.pins[r.pin];
      const [dx, dy] = outward(p.x, p.y, s.w, s.h);
      return { x: c.x + p.x, y: c.y + p.y, dx, dy };
    };
    const used = new Set<number>();
    this.routes = this.circuit.wires.map((w) => {
      const path = routeWire(end(w.a), end(w.b), rects, used);
      for (const c of cellsOf(path)) used.add(c);
      return path;
    });
  }

  private remove(id: number) {
    this.circuit.components = this.circuit.components.filter((c) => c.id !== id);
    this.circuit.wires = this.circuit.wires.filter((w) => w.a.comp !== id && w.b.comp !== id);
    this.sel = null;
  }

  // ---------------------------------------------------------------- geometry
  private toWorld(px: number, py: number) {
    return { x: (px - this.pan.x) / (GRID * this.zoom), y: (py - this.pan.y) / (GRID * this.zoom) };
  }
  private toScreen(x: number, y: number) {
    return { x: x * GRID * this.zoom + this.pan.x, y: y * GRID * this.zoom + this.pan.y };
  }
  private pinPos(r: PinRef) {
    const c = this.circuit.components.find((q) => q.id === r.comp)!;
    const p = SPECS[c.kind].pins[r.pin];
    return { x: c.x + p.x, y: c.y + p.y };
  }
  private hitPin(wx: number, wy: number): PinRef | null {
    for (const c of this.circuit.components)
      for (let i = 0; i < SPECS[c.kind].pins.length; i++) {
        const p = SPECS[c.kind].pins[i];
        if (Math.hypot(c.x + p.x - wx, c.y + p.y - wy) < 0.4) return { comp: c.id, pin: i };
      }
    return null;
  }
  private hitComp(wx: number, wy: number): Component | null {
    for (let i = this.circuit.components.length - 1; i >= 0; i--) {
      const c = this.circuit.components[i];
      const s = SPECS[c.kind];
      if (wx >= c.x && wx <= c.x + s.w && wy >= c.y && wy <= c.y + s.h) return c;
    }
    return null;
  }

  // ------------------------------------------------------------------ input
  private rel(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private down(e: PointerEvent) {
    const m = this.rel(e);
    if (e.button === 2 || e.button === 1) { this.panning = m; return; }
    const w = this.toWorld(m.x, m.y);

    if (this.live) {
      // live mode: only buttons are interactive
      const c = this.hitComp(w.x, w.y);
      if (c?.kind === "button") {
        const idx = this.circuit.components.indexOf(c);
        c.param = c.param > 0.5 ? 0 : 1;
        this.onButton?.(idx, c.param);
      }
      return;
    }

    const pin = this.hitPin(w.x, w.y);
    if (this.tool === "wire" || (this.tool === "select" && pin)) {
      if (pin) {
        if (!this.wireFrom) this.wireFrom = pin;
        else {
          if (this.wireFrom.comp !== pin.comp || this.wireFrom.pin !== pin.pin)
            this.circuit.wires.push({ a: this.wireFrom, b: pin });
          this.wireFrom = null;
        }
      } else this.wireFrom = null;
      return;
    }
    if (this.tool === "select") {
      const c = this.hitComp(w.x, w.y);
      this.sel = c?.id ?? null;
      this.selWire = null;
      if (c) this.drag = { id: c.id, dx: w.x - c.x, dy: w.y - c.y };
      else {
        let bi = -1, bd = 6;
        this.ensureRoutes();
        this.circuit.wires.forEach((_wr, i) => { const d = this.wireDist(i, m.x, m.y); if (d < bd) { bd = d; bi = i; } });
        this.selWire = bi >= 0 ? bi : null;
      }
      return;
    }
    // placing a part
    const kind = this.tool as Kind;
    const s = SPECS[kind];
    this.circuit.components.push({
      id: this.nextId++, kind,
      x: Math.round(w.x - s.w / 2), y: Math.round(w.y - s.h / 2),
      param: kind === "battery" ? 1.0 : kind === "clock" ? 1.0e9 : 0,
    });
  }
  private move(e: PointerEvent) {
    const m = this.rel(e);
    this.mouse = m;
    if (this.panning) {
      this.pan.x += m.x - this.panning.x;
      this.pan.y += m.y - this.panning.y;
      this.panning = m;
      return;
    }
    if (this.drag) {
      const w = this.toWorld(m.x, m.y);
      const c = this.circuit.components.find((q) => q.id === this.drag!.id)!;
      c.x = Math.round(w.x - this.drag.dx);
      c.y = Math.round(w.y - this.drag.dy);
    }
  }

  // ------------------------------------------------------------------- draw
  private volt(v: number): string {
    const t = Math.max(0, Math.min(1, v / Math.max(0.1, this.live?.vdd ?? 1)));
    const r = Math.round(40 + 215 * t), g = Math.round(110 + 100 * t), b = Math.round(255 - 205 * t);
    return `rgb(${r},${g},${b})`;
  }

  draw() {
    const cv = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0e1116";
    ctx.fillRect(0, 0, W, H);

    // grid
    const step = GRID * this.zoom;
    ctx.fillStyle = "#1b222c";
    for (let x = this.pan.x % step; x < W; x += step)
      for (let y = this.pan.y % step; y < H; y += step) ctx.fillRect(x - 0.5, y - 0.5, 1.5, 1.5);

    // wires: obstacle-avoiding routes, drawn under the blocks (they never cross them)
    this.ensureRoutes();
    this.circuit.wires.forEach((_w, i) => {
      const pts = this.routes[i].map((q) => this.toScreen(q.x, q.y));
      let col = this.live ? this.volt(this.live.wireVoltage(i)) : "#5b6675";
      if (this.wireColors) col = wireColor(i);
      ctx.lineJoin = "round";
      if (i === this.selWire) {
        ctx.strokeStyle = "#ffffff55"; ctx.lineWidth = 7;
        ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      }
      ctx.strokeStyle = i === this.selWire && !this.wireColors ? "#4cc2ff" : col;
      ctx.lineWidth = i === this.selWire ? 3 : 2;
      ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    });
    if (this.wireFrom) {
      const a = this.toScreen(this.pinPos(this.wireFrom).x, this.pinPos(this.wireFrom).y);
      ctx.strokeStyle = "#4cc2ff"; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(this.mouse.x, this.mouse.y); ctx.stroke();
      ctx.setLineDash([]);
    }

    // components
    ctx.font = `${Math.round(11 * this.zoom)}px system-ui`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    this.circuit.components.forEach((c, ci) => {
      const s = SPECS[c.kind];
      const p = this.toScreen(c.x, c.y);
      const w = s.w * step, h = s.h * step;
      let fill = "#1a212b";
      if (this.live && c.kind === "led") fill = this.volt(this.live.pinVoltage(ci, 0));
      if (this.live && c.kind === "button" && c.param > 0.5) fill = "#2b6a3f";
      ctx.fillStyle = fill;
      ctx.strokeStyle = c.id === this.sel ? "#4cc2ff" : this.boxColors ? componentColor(ci) : "#3a4452";
      ctx.lineWidth = this.boxColors ? 2.5 : 1.5;
      ctx.beginPath(); ctx.roundRect(p.x, p.y, w, h, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#d7dde5";
      ctx.fillText(s.label, p.x + w / 2, p.y + h / 2);
      s.pins.forEach((pin, pi) => {
        const q = this.toScreen(c.x + pin.x, c.y + pin.y);
        ctx.fillStyle = this.live ? this.volt(this.live.pinVoltage(ci, pi)) : "#8b95a3";
        ctx.beginPath(); ctx.arc(q.x, q.y, 3.5 * this.zoom, 0, 7); ctx.fill();
        if (pin.name) {
          ctx.fillStyle = "#6f7a89";
          ctx.font = `${Math.round(9 * this.zoom)}px system-ui`;
          const inside = pin.x === 0 ? 8 : pin.x === s.w ? -8 : 0;
          ctx.fillText(pin.name, q.x + inside * this.zoom, q.y + (pin.y === 0 ? 8 : pin.y === s.h ? -8 : 0) * this.zoom);
          ctx.font = `${Math.round(11 * this.zoom)}px system-ui`;
        }
      });
    });
  }
}

/** Starter circuit: button -> NOT -> LED, powered by a battery. */
export function demoCircuit(): Circuit {
  const c = (id: number, kind: Kind, x: number, y: number, param = 0): Component => ({ id, kind, x, y, param });
  return {
    components: [
      c(1, "battery", 2, 2, 1.0),
      c(2, "button", 2, 8),
      c(3, "not", 8, 8),
      c(4, "led", 14, 8),
    ],
    wires: [
      { a: { comp: 2, pin: 0 }, b: { comp: 3, pin: 0 } },
      { a: { comp: 3, pin: 1 }, b: { comp: 4, pin: 0 } },
    ],
  };
}

/** Validate a loaded circuit so a bad file cannot crash the editor or the WASM side. */
export function sanitize(raw: any): Circuit {
  if (!raw || !Array.isArray(raw.components) || !Array.isArray(raw.wires)) throw new Error("not a circuit file");
  const comps: Component[] = raw.components.map((c: any) => {
    if (!(c.kind in SPECS)) throw new Error(`unknown component kind "${c.kind}"`);
    return { id: Number(c.id), kind: c.kind as Kind, x: Number(c.x) || 0, y: Number(c.y) || 0, param: Number(c.param) || 0 };
  });
  const ids = new Set(comps.map((c) => c.id));
  if (ids.size !== comps.length) throw new Error("duplicate component ids");
  const wires: Wire[] = raw.wires
    .filter((w: any) => ids.has(w?.a?.comp) && ids.has(w?.b?.comp))
    .map((w: any) => ({ a: { comp: Number(w.a.comp), pin: Number(w.a.pin) }, b: { comp: Number(w.b.comp), pin: Number(w.b.pin) } }));
  for (const w of wires)
    for (const p of [w.a, w.b]) {
      const c = comps.find((q) => q.id === p.comp)!;
      if (!(p.pin >= 0 && p.pin < SPECS[c.kind].pins.length)) throw new Error(`bad pin ${p.pin} on ${c.kind}`);
    }
  return { components: comps, wires };
}

/** Distinct colour per wire (golden-angle hue steps stay far apart for neighbouring indices). */
export function wireColor(i: number): string {
  return `hsl(${Math.round((i * 137.508) % 360)}, 75%, 62%)`;
}

/** Colour of component number `i` (index in circuit.components), shared by the 2D and 3D views. */
export function componentColor(i: number): string {
  return `hsl(${Math.round((i * 137.508 + 40) % 360)}, 85%, 60%)`;
}
