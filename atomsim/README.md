# AtomSim (skeleton)

Draw a circuit (gates, latches, flip-flops, battery, clock, buttons, raw MOSFETs), then
"build" it into a 3D atom-scale model you can fly around, pause, scrub backwards and filter.

**Stack:** Rust core compiled to WebAssembly + TypeScript UI + WebGPU renderer with an automatic WebGL2 fallback. No server.

## Layout
```
src/circuit.rs     schematic document (serde JSON) + net extraction (union-find)
src/lower.rs       gates/latches/FFs -> flat CMOS transistor netlist (NAND/NOR/INV based)
src/electrical.rs  net-capacitance + square-law MOSFET solver (fixed step, deterministic)
src/atoms.rs       element table, 16-byte GPU atom record, Si / SiO2 / Cu / W lattices
src/device.rs      builds a doped-Si MOSFET cutaway per transistor + Cu interconnect atoms
src/carriers.rs    electrons / holes drifting along channel + wires, driven by solved currents
src/history.rs     keyframes + input-event log  => rewind by restore + deterministic replay
src/sim.rs         facade: playback, speed, seek, visibility masks
src/lib.rs         wasm-bindgen API (feature "wasm"): zero-copy atom/carrier buffers
web/src/editor.ts  2D schematic editor (canvas)
web/src/renderer.ts, shaders.ts   WebGPU instanced sphere impostors; show/hide done in the shader
web/src/renderGL.ts, gfx.ts        WebGL2 fallback with identical look; gfx.ts picks the backend
web/src/camera.ts  orbit / pan / zoom / WASD fly
web/src/route2d.ts obstacle-avoiding wire router for the 2D diagram (A*, bend + overlap penalties)
web/src/overlay.ts ghost component boxes + labels over the 3D view
web/src/main.ts    wiring, playback + layer/element filter UI
examples/stats.rs  atom counts and ticks/s per circuit
```

## Run
```
cargo test --release                 # 18 tests: gates, latches, flip-flops, oscillators, lattices, routing, bit-exact rewind
cargo run --release --example stats
cargo install wasm-pack              # once; also: rustup target add wasm32-unknown-unknown
cd web && npm install && npm run build    # wasm-pack + tsc + vite
npm run dev                          # after `npm run wasm` once
```
(The wasm32 target could not be installed in the sandbox this was written in, so the WASM
build and the browser UI have been type-checked but never run in a browser. Expect small
first-run fixes.)

## What is real and what is a stand-in
* Real: logic -> CMOS transistor topology; voltages/currents from a transient solve; lattice
  geometry (diamond Si, fcc Cu, bcc W) at correct lattice constants; deterministic rewind.
* Stand-in: each transistor is a ~7k-atom cutaway (a real one has 10^8+), doping is exaggerated
  10x, SiO2 is idealised cristobalite, carrier speed is visually scaled, thermal vibration is
  a shader wobble. Nothing here solves Schrodinger/DFT/MD.

## Editor controls
Pick a part and click to place it; Wire tool (or click a pin) then click a second pin; Select to
drag parts, click a wire to select it, Delete removes parts or wires. Double-click a battery or
clock to set voltage / frequency. Save / Load use a JSON file (validated on load). In simulation
mode, click a button part to press it; wires and LEDs are coloured by live voltage.

## 3D layout
Components are placed at their diagram positions, scaled so each component's transistor footprint
just fits inside its own schematic block (`layout_scale` in device.rs), so nothing overlaps and the
whole circuit stays compact. Buttons, batteries, clocks, LEDs and grounds get a small copper pad that
their wires attach to. Atoms and carriers are never drawn smaller than ~1.8 px, so they stay visible
when zoomed far out.

## Diagram and view toggles
* Wires are routed around component blocks (never through or behind them).
* "Wire colors" (diagram toolbar): every wire gets its own colour.
* "Boxes & labels" (bottom bar): ghost outline + label around each component in the 3D view; the same
  colour outlines the component in the diagram. Dashed boxes mark ideal parts that have no atoms
  (battery, button, clock, LED, ground).

## Verified behaviour (see tests/sequential.rs)
SR latch set / reset / hold, D latch transparent / opaque, D flip-flop edge capture, a clocked
toggle flip-flop dividing by two, and a 3-inverter ring oscillator. The modelled transistors keep
up with a clock to about 3 GHz; faster clocks drop edges, so the editor caps the clock at 3 GHz.
Interconnect: no two different nets come closer than 6 A (tested).

## Where to take it next
1. Replace `electrical.rs` internals with MNA + Newton for accuracy (keep the same API).
2. Multi-layer metal and via atoms in `device.rs` (routing currently uses one lane height per wire).
3. Move carrier positions to a WebGPU compute shader if you go past ~100k carriers.
4. Optional real physics: tight-binding / Monte-Carlo transport on ONE device cutaway,
   fed by the circuit's terminal voltages (this is the part that could justify a server).

## Browser support
The 3D view uses WebGPU when the browser really has it and otherwise falls back to WebGL2
(the HUD shows which one is active). As of Dec 2026: Chrome / Edge 113+ have WebGPU on macOS;
Safari has it only on macOS 26 (Tahoe) and later; Firefox has it on Windows, and on Apple Silicon
Macs running macOS 26, but not on Intel Macs. Everywhere else you get WebGL2, which every
current browser has. Expect lower frame rates on WebGL2 / integrated GPUs with 300k+ atoms
(use the layer toggles to hide lattice layers).

## Navigation & time (latest changes)

- **Zoom goes toward the mouse cursor** (the point under the cursor stays put while you scroll).
- **Click a ghost box** (with "Boxes & labels" on) to fly the camera to that component and fit it in view. Dragging does not trigger it.
- **Sliding history window**: only the last N ticks (2k / 10k / 50k / 200k, selector next to the timeline) are rewindable. Older keyframes and input events are discarded, so memory and replay cost are bounded. The timeline slider spans exactly the window.

## Performance notes

A soak test (`cargo run --release --example soak`) shows the Rust core stays flat (~15 µs/tick on a D flip-flop over 800k ticks). The slowdown came from around it, now mitigated:
- unbounded keyframes/history growth -> bounded window;
- per-tick allocations in the step loop -> removed;
- per-frame `JSON.parse` + DOM writes + full 2D editor redraw -> scalar getters, HUD/timeline updated ~6 Hz, editor redrawn ~12 Hz while live;
- a fixed ticks-per-frame cap that overloaded big circuits (and made speed changes hitch) -> adaptive budget (~9 ms of stepping per frame). If the machine can't keep up, playback rate degrades and the HUD says "throttled to ~N ticks/s";
- per-frame GPU uniform / matrix allocations -> reused buffers.

## Charge flow model

Electrons are conserved tokens moving on a graph (wires + one channel edge per transistor). Edge currents come from Kirchhoff's law on each net plus each net's capacitance charging; sources drive nets through ~5 kΩ so nets charge over picoseconds rather than jumping. Pressing a button now makes electrons drain from / refill the gate and flow through wires and channels continuously; none appear or vanish. PMOS conduction is shown as holes drifting along the conventional current.
