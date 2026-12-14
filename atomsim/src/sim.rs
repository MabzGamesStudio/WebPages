//! The simulation facade: owns every layer (netlist, solver, atoms, carriers,
//! history, playback, visibility) and is what the WASM bindings wrap.

use crate::atoms::{layer, Atom, ELEMENTS, ELEMENT_COUNT};
use crate::carriers::{CarrierState, Carriers};
use crate::circuit::{Circuit, NetMap};
use crate::device::{build_world, World};
use crate::electrical::{Electrical, ElectricalState, TICK_PS};
use crate::history::{History, InputEvent, Keyframe, KEY_INTERVAL};
use crate::lower::{lower, VDD};

/// Refuse circuits whose atomic model would exceed this (GPU/memory guard).
pub const MAX_ATOMS: usize = 6_000_000;

pub struct Sim {
    pub circuit: Circuit,
    pub elec: Electrical,
    pub st: ElectricalState,
    pub world: World,
    pub carriers: Carriers,
    pub cs: CarrierState,
    pub history: History,
    pub tick: u64,
    nets: NetMap,

    // playback
    pub playing: bool,
    /// Signed ticks (ps) per real second. Negative plays in reverse.
    pub speed: f32,
    pub max_ticks_per_frame: u32,
    accum: f64,

    // visibility (applied on the GPU; stored here so UI state is one source of truth)
    pub layer_mask: u32,
    pub element_mask: u32,
    pub temperature_k: f32,

    carrier_out: Vec<[f32; 4]>,
}

impl Sim {
    pub fn new(circuit: Circuit) -> Result<Sim, String> {
        circuit.validate().map_err(|e| format!("{e:?}"))?;
        let nets = circuit.extract_nets();
        let nl = lower(&circuit);
        let world = build_world(&circuit, &nl);
        if world.atoms.len() > MAX_ATOMS {
            return Err(format!(
                "atomic model needs {} atoms (limit {}). Simplify the circuit.",
                world.atoms.len(),
                MAX_ATOMS
            ));
        }
        let (carriers, cs) = Carriers::build(&world);
        let (elec, st) = Electrical::new(nl, circuit.components.len());
        let mut history = History::default();
        history.record_key(Keyframe { tick: 0, elec: st.clone(), car: cs.clone(), inputs: elec.inputs.clone() });
        Ok(Sim {
            circuit,
            elec,
            st,
            world,
            carriers,
            cs,
            history,
            tick: 0,
            nets,
            playing: false,
            speed: 50.0,
            max_ticks_per_frame: 200,
            accum: 0.0,
            layer_mask: layer::ALL,
            element_mask: u32::MAX,
            temperature_k: 300.0,
            carrier_out: Vec::new(),
        })
    }

    // ------------------------------------------------------------ stepping

    fn step_one(&mut self) {
        let t = self.tick;
        // apply logged input events for this tick (no allocation)
        let mut k = self.history.events.partition_point(|e| e.tick < t);
        while k < self.history.events.len() && self.history.events[k].tick == t {
            let e = self.history.events[k];
            self.elec.inputs[e.comp_index] = e.value;
            k += 1;
        }
        self.elec.tick(&mut self.st);
        self.carriers.advance(&mut self.cs, &self.elec, &self.world, t);
        self.tick += 1;
        self.history.max_tick = self.history.max_tick.max(self.tick);
        if self.tick % KEY_INTERVAL == 0 {
            self.history.record_key(Keyframe {
                tick: self.tick,
                elec: self.st.clone(),
                car: self.cs.clone(),
                inputs: self.elec.inputs.clone(),
            });
        }
    }

    pub fn step_forward(&mut self, n: u64) {
        for _ in 0..n {
            self.step_one();
        }
    }

    /// Jump to an absolute tick (works both directions, clamped to the history window).
    pub fn seek(&mut self, target: u64) {
        let target = target.max(self.history.earliest());
        if target >= self.tick {
            self.step_forward(target - self.tick);
            return;
        }
        // restore the nearest earlier keyframe in place (no allocation), then replay forward
        let k = self.history.key_at_or_before(target);
        self.st.v.clone_from(&k.elec.v);
        self.st.t_ps = k.elec.t_ps;
        self.cs.loc.clone_from(&k.car.loc);
        self.cs.u.clone_from(&k.car.u);
        self.cs.leaving.clone_from(&k.car.leaving);
        self.elec.inputs.clone_from(&k.inputs);
        self.tick = k.tick;
        self.step_forward(target - self.tick);
    }

    pub fn step_back(&mut self, n: u64) {
        self.seek(self.tick.saturating_sub(n));
    }

    /// Call once per rendered frame with the elapsed real time.
    pub fn frame(&mut self, dt_seconds: f64) {
        if !self.playing {
            return;
        }
        self.accum += self.speed as f64 * dt_seconds;
        let whole = self.accum.trunc();
        self.accum -= whole;
        let n = (whole.abs() as u64).min(self.max_ticks_per_frame as u64);
        if whole >= 0.0 {
            self.step_forward(n);
        } else {
            self.step_back(n);
            if self.tick <= self.history.earliest() {
                self.playing = false;
            }
        }
    }

    // --------------------------------------------------------------- input

    /// Press/release a button (or set any input). Rewriting the past branches the timeline.
    pub fn set_input(&mut self, comp_index: usize, value: f32) {
        if comp_index >= self.elec.inputs.len() {
            return;
        }
        self.history.truncate_future(self.tick);
        self.history.events.push(InputEvent { tick: self.tick, comp_index, value });
        self.elec.inputs[comp_index] = value;
    }

    // ------------------------------------------------------------ outputs

    pub fn atoms(&self) -> &[Atom] {
        &self.world.atoms
    }

    /// Recomputes the carrier buffer for the current tick and returns it.
    pub fn carrier_buffer(&mut self) -> &[[f32; 4]] {
        let mut out = std::mem::take(&mut self.carrier_out);
        self.carriers.positions(&self.cs, &self.world, &self.elec, &self.st, self.tick, &mut out);
        self.carrier_out = out;
        &self.carrier_out
    }

    /// Ghost boxes, 8 floats each: [component_index, min xyz, max xyz, has_atoms (1/0)].
    pub fn component_boxes(&self) -> Vec<f32> {
        let mut v = Vec::with_capacity(self.world.comp_boxes.len() * 8);
        for b in &self.world.comp_boxes {
            v.extend_from_slice(&[b.comp as f32, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2], if b.has_atoms { 1.0 } else { 0.0 }]);
        }
        v
    }

    /// Pointer to the carrier buffer filled by the last `carrier_buffer()` call.
    pub fn carrier_ptr(&self) -> *const f32 {
        self.carrier_out.as_ptr() as *const f32
    }

    /// Voltage of a schematic net, for colouring wires in the 2D editor.
    pub fn schematic_net_voltage(&self, schematic_net: usize) -> f32 {
        self.elec
            .nl
            .schematic_net_to_net
            .get(schematic_net)
            .map_or(0.0, |&n| self.st.v[n])
    }

    /// Voltage at a component pin (component = index into `circuit.components`).
    pub fn pin_voltage(&self, comp_index: usize, pin: usize) -> f32 {
        if comp_index >= self.circuit.components.len() || pin >= self.circuit.components[comp_index].kind.pin_count() {
            return 0.0;
        }
        self.schematic_net_voltage(self.nets.net_of(comp_index, pin))
    }

    /// Voltage of the net carrying wire `i` (for colouring wires in the editor).
    pub fn wire_voltage(&self, i: usize) -> f32 {
        let Some(w) = self.circuit.wires.get(i) else { return 0.0 };
        match self.circuit.components.iter().position(|c| c.id == w.a.comp) {
            Some(ci) => self.pin_voltage(ci, w.a.pin as usize),
            None => 0.0,
        }
    }

    pub fn time_ps(&self) -> f64 {
        self.tick as f64 * TICK_PS
    }

    /// Flat per-element table for the shader: stride 8 floats
    /// [r, g, b, draw_radius, thermal_sigma_A, mass_amu, Z, 0].
    pub fn element_table(&self) -> Vec<f32> {
        let mut v = Vec::with_capacity(ELEMENT_COUNT * 8);
        for e in ELEMENTS.iter() {
            v.extend_from_slice(&[
                e.rgb[0],
                e.rgb[1],
                e.rgb[2],
                e.draw_radius,
                crate::atoms::thermal_sigma_for_mass(e.mass_amu, self.temperature_k),
                e.mass_amu,
                e.z as f32,
                0.0,
            ]);
        }
        v
    }

    pub fn stats_json(&self) -> String {
        format!(
            "{{\"tick\":{},\"time_ps\":{:.1},\"min_tick\":{},\"max_tick\":{},\"atoms\":{},\"carriers\":{},\"transistors\":{},\"nets\":{},\"vdd\":{:.2},\"v_vdd_net\":{:.3},\"playing\":{},\"speed\":{}}}",
            self.tick,
            self.time_ps(),
            self.history.earliest(),
            self.history.max_tick,
            self.world.atoms.len(),
            self.carriers.len(),
            self.elec.nl.mos.len(),
            self.elec.nl.net_count,
            self.elec.nl.vdd_volts,
            self.st.v[VDD],
            self.playing,
            self.speed
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::circuit::*;

    fn inverter_circuit() -> Circuit {
        let comp = |id, kind, x| Component { id, kind, x, y: 0.0, param: if kind == Kind::Battery { 1.0 } else { 0.0 } };
        let w = |a, ap, b, bp| Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } };
        Circuit {
            components: vec![comp(0, Kind::Battery, 0.0), comp(1, Kind::Button, 1.0), comp(2, Kind::Not, 2.0), comp(3, Kind::Led, 4.0)],
            wires: vec![w(1, 0, 2, 0), w(2, 1, 3, 0)],
        }
    }

    #[test]
    fn rewind_is_bit_exact() {
        let mut s = Sim::new(inverter_circuit()).unwrap();
        s.step_forward(100);
        s.set_input(1, 1.0);
        s.step_forward(300);
        let v_fwd = s.st.v.clone();
        let cs_fwd = s.cs.clone();
        let t_fwd = s.tick;

        s.seek(130); // rewind across keyframes, past the button press
        assert_eq!(s.tick, 130);
        s.seek(t_fwd); // replay forward through the logged event
        assert_eq!(s.st.v, v_fwd, "electrical state must replay bit-exactly");
        assert_eq!(s.cs, cs_fwd, "carrier state must replay bit-exactly");
    }

    #[test]
    fn branching_discards_old_future() {
        let mut s = Sim::new(inverter_circuit()).unwrap();
        s.step_forward(200);
        s.seek(50);
        s.set_input(1, 1.0);
        assert_eq!(s.history.max_tick, 50);
        assert!(s.history.keys.iter().all(|k| k.tick <= 50));
    }

    #[test]
    fn carrier_buffer_matches_count() {
        let mut s = Sim::new(inverter_circuit()).unwrap();
        s.step_forward(10);
        let n = s.carriers.len();
        assert_eq!(s.carrier_buffer().len(), n);
        assert!(n > 100);
    }
}
