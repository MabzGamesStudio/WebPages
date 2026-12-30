import init, { AtomSim } from "./pkg/atomsim.js";
import "../../../shared/safeScreenSpace.js";
import "../../../shared/faviconFallback.js";
import { OrbitCamera } from "./camera";
import { Editor, SPECS, componentColor } from "./editor";
import { drawBoxes, pickBox } from "./overlay";
import { createGfx, type Gfx } from "./gfx";

// Layer bits: must match atoms.rs `layer`.
const LAYERS: [string, number][] = [
  ["Silicon", 1 << 0], ["Dopants", 1 << 1], ["Oxide", 1 << 2], ["Gate", 1 << 3],
  ["Metal", 1 << 4], ["Electrons", 1 << 5], ["Holes", 1 << 6],
];
// Element indices: must match atoms.rs `Element`.
const ELEMENTS = ["Si", "O", "B", "P", "As", "Al", "Cu", "W", "N"];
const PRESETS: Record<string, number> = {
  all: 0x7f,
  flow: (1 << 5) | (1 << 6),
  devices: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 5) | (1 << 6),
  lattice: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function main() {
  const wasm = await init();
  const editor = new Editor($("editor") as HTMLCanvasElement, $("toolbar"));
  // Safe space trigger lives in the editor toolbar; the shared module wires the click.
  const safeSpaceBtn = document.createElement("button");
  safeSpaceBtn.type = "button";
  safeSpaceBtn.className = "safe-space-trigger";
  safeSpaceBtn.setAttribute("data-safe-space-open", "");
  safeSpaceBtn.title = "Safe screen space";
  safeSpaceBtn.textContent = "Safe space";
  $("toolbar").appendChild(safeSpaceBtn);
  const cam = new OrbitCamera($("view"));
  const msg = $("msg");
  const showMsg = (t: string) => { msg.textContent = t; msg.style.display = t ? "flex" : "none"; };

  let renderer!: Gfx;
  let gpuOk = false;
  try {
    renderer = await createGfx($("view") as HTMLCanvasElement);
    gpuOk = true;
    showMsg("Design a circuit on the left, then press “Build atoms & simulate”.");
  } catch (e) {
    showMsg(`${(e as Error).message}\nThe 2D editor and simulator still work, but the 3D view needs WebGL2 or WebGPU.`);
  }

  let sim: AtomSim | null = null;
  let boxes = new Float32Array(0);
  let showBoxes = false;
  const boxToggle = $<HTMLInputElement>("boxes");
  boxToggle.onchange = () => { showBoxes = boxToggle.checked; editor.boxColors = showBoxes; };
  const overlay = $("overlay") as HTMLCanvasElement;
  const viewCv = $("view") as HTMLCanvasElement;
  let layerMask = PRESETS.all;
  let elementMask = 0xffffffff;
  let lastT = performance.now();
  let scrubbing = false;
  let overlayDirty = false;

  // ------------------------------------------------------------ visibility UI
  const layersEl = $("layers");
  const elemsEl = $("elements");
  const layerBoxes: HTMLInputElement[] = [];
  for (const [name, bit] of LAYERS) {
    const l = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = true; cb.dataset.bit = String(bit);
    cb.onchange = () => { layerMask = cb.checked ? layerMask | bit : layerMask & ~bit; };
    layerBoxes.push(cb);
    l.append(cb, name);
    layersEl.appendChild(l);
  }
  ELEMENTS.forEach((name, i) => {
    const l = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = true;
    cb.onchange = () => { elementMask = cb.checked ? elementMask | (1 << i) : elementMask & ~(1 << i); };
    l.append(cb, name);
    elemsEl.appendChild(l);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((b) => {
    b.onclick = () => {
      layerMask = PRESETS[b.dataset.preset!];
      layerBoxes.forEach((cb) => (cb.checked = (layerMask & Number(cb.dataset.bit)) !== 0));
    };
  });

  // --------------------------------------------------------------- playback UI
  const playBtn = $<HTMLButtonElement>("play");
  const timeline = $<HTMLInputElement>("timeline");
  const speed = $<HTMLInputElement>("speed");
  const reverse = $<HTMLInputElement>("reverse");
  const applySpeed = () => {
    const v = Math.pow(10, Number(speed.value)) * (reverse.checked ? -1 : 1);
    $("sread").textContent = `${v.toFixed(v > 99 ? 0 : 1)} ps/s`;
    sim?.set_speed(v);
  };
  speed.oninput = applySpeed;
  const win = $<HTMLSelectElement>("win");
  win.onchange = () => sim?.set_history_window(Number(win.value));
  reverse.onchange = applySpeed;
  applySpeed();

  playBtn.onclick = () => {
    if (!sim) return;
    if (sim.playing()) sim.pause(); else sim.play();
  };
  $("stepFwd").onclick = () => { sim?.pause(); sim?.step_forward(1); };
  $("stepBack").onclick = () => { sim?.pause(); sim?.step_back(1); };
  timeline.onpointerdown = () => { scrubbing = true; sim?.pause(); };
  timeline.onpointerup = () => { scrubbing = false; };
  timeline.oninput = () => sim?.seek(Number(timeline.value));

  // Click (without dragging) on a ghost box -> fly the camera to centre on that component.
  let down: { x: number; y: number } | null = null;
  viewCv.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  viewCv.addEventListener("pointerup", (e) => {
    if (!down || !showBoxes || boxes.length === 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 4 || e.button !== 0) return;
    const r = viewCv.getBoundingClientRect();
    const hit = pickBox(viewCv, cam, boxes, e.clientX - r.left, e.clientY - r.top);
    if (hit) cam.focusBox(hit.min, hit.max);
  });

  // Temperature scales the thermal vibration amplitude of every element.
  const temp = $<HTMLInputElement>("temp");
  temp.oninput = () => {
    $("tempRead").textContent = `${temp.value} K`;
    if (!sim) return;
    sim.set_temperature(Number(temp.value));
    if (gpuOk) renderer.setElements(new Float32Array(sim.element_table()));
  };

  // -------------------------------------------------------------- build / edit
  const buildBtn = $<HTMLButtonElement>("build");
  const editBtn = $<HTMLButtonElement>("edit");

  buildBtn.onclick = () => {
    try {
      sim?.free();
      sim = new AtomSim(editor.toJSON());
      sim.set_history_window(Number(win.value));
      const stats0 = JSON.parse(sim.stats());
      budget = 2000; lastHud = 0; lastEd = 0;
      // apply any buttons the user left pressed in the schematic
      editor.circuit.components.forEach((c, i) => { if (c.kind === "button" && c.param > 0.5) sim!.set_input(i, 1); });
      boxes = new Float32Array(sim.component_boxes());
      const n = sim.atom_count();
      const atoms = new Uint8Array(wasm.memory.buffer, sim.atoms_ptr(), n * 16);
      if (gpuOk) renderer.setAtoms(atoms, n, new Float32Array(sim.element_table()));
      const b = sim.bounds();
      cam.frame([b[0], b[1], b[2]], [b[3], b[4], b[5]]);
      sim.set_temperature(Number(temp.value));
      if (gpuOk) renderer.setElements(new Float32Array(sim.element_table()));
      applySpeed();
      sim.play();
      showMsg("");
      staticInfo = `${stats0.atoms.toLocaleString()} atoms · ${stats0.transistors} transistors · ${stats0.nets} nets`;
      editor.live = {
        wireVoltage: (i) => sim!.wire_voltage(i),
        pinVoltage: (c, p) => sim!.pin_voltage(c, p),
        vdd: stats0.vdd,
      };
      editor.onButton = (i, v) => sim?.set_input(i, v);
      buildBtn.disabled = true;
      editBtn.disabled = false;
    } catch (e) {
      showMsg(String((e as Error).message ?? e));
    }
  };
  editBtn.onclick = () => {
    sim?.pause();
    editor.live = null;
    editor.onButton = null;
    buildBtn.disabled = false;
    editBtn.disabled = true;
  };

  // ---------------------------------------------------------------- main loop
  const hud = $("hud");
  // Adaptive per-frame tick budget: never spend more than ~9 ms of a frame stepping the simulation,
  // so heavy circuits / high speeds degrade the *playback rate* instead of the frame rate.
  const STEP_MS = 9;
  let budget = 2000;
  let staticInfo = "";
  let lastHud = 0, lastEd = 0;
  let achieved = 0;
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    // Editor: redraw every frame while editing, only ~12 Hz while the live simulation colours it.
    if (!editor.live || now - lastEd > 80) { editor.draw(); lastEd = now; }
    cam.update(dt);
    if (sim) {
      const t0 = performance.now(), k0 = sim.tick();
      sim.frame(dt);
      const spent = performance.now() - t0, stepped = Math.abs(sim.tick() - k0);
      if (stepped >= 8 && spent > 0.05) {
        const target = Math.floor((STEP_MS / spent) * stepped);   // ticks that fit the budget
        budget = Math.max(16, Math.min(200000, Math.round(budget * 0.7 + target * 0.3)));
        sim.set_max_ticks_per_frame(budget);
        achieved = achieved * 0.9 + (stepped / Math.max(dt, 1e-3)) * 0.1;
      }
      const nc = sim.refresh_carriers();
      if (gpuOk) {
        renderer.setCarriers(new Float32Array(wasm.memory.buffer, sim.carriers_ptr(), nc * 4), nc);
        renderer.render(cam, sim.tick(), layerMask, elementMask, now / 1000);
      }
      if (showBoxes) {
        const comps = editor.circuit.components;
        drawBoxes(overlay, viewCv, cam, boxes,
          (i) => { const c = comps[i]; return c ? `${SPECS[c.kind].label} #${c.id}` : `#${i}`; },
          componentColor);
      } else if (overlayDirty) {
        overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);
        overlayDirty = false;
      }
      if (showBoxes) overlayDirty = true;

      // DOM updates at ~6 Hz (writing text / slider layout every frame is surprisingly costly).
      if (now - lastHud > 160) {
        lastHud = now;
        const tk = sim.tick();
        if (!scrubbing) { timeline.min = String(sim.min_tick()); timeline.max = String(Math.max(sim.max_tick(), sim.min_tick() + 1)); timeline.value = String(tk); }
        $("tread").textContent = `${sim.time_ps().toFixed(0)} ps`;
        playBtn.textContent = sim.playing() ? "⏸" : "▶";
        const want = Math.abs(Math.pow(10, Number(speed.value)));
        const throttled = sim.playing() && achieved > 0 && achieved < want * 0.8
          ? ` · throttled to ~${achieved.toFixed(0)} ticks/s (requested ${want.toFixed(0)})` : "";
        hud.textContent =
          `[${renderer.backend}] ${staticInfo} · ${nc.toLocaleString()} carriers${throttled}\n` +
          `drag: orbit · right-drag/shift: pan · wheel: zoom to cursor · WASD/QE: fly` +
          (showBoxes ? " · click a box: focus" : "");
      }
    } else if (gpuOk) {
      renderer.render(cam, 0, 0, 0, now / 1000);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

main().catch((e) => {
  console.error(e);
  const m = document.getElementById("msg");
  if (m) { m.textContent = String(e); m.style.display = "flex"; }
});
