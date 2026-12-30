//! Circuit-level electrical solver. Units: V, mA, fF, mS, ps  (fF / mS = ps).
//!
//! Each net is a capacitor; each MOSFET is a smooth square-law current
//! source between drain and source. Explicit Euler with a small fixed step.
//! Everything is deterministic so the history module can rewind by replay.

use crate::lower::{MosKind, Netlist, SourceKind, GND, VDD};

/// Euler sub-steps per public "tick".
pub const SUBSTEPS: usize = 10;
/// Sub-step length in ps. One tick = SUBSTEPS * DT_PS = 1 ps.
pub const DT_PS: f32 = 0.1;
pub const TICK_PS: f64 = SUBSTEPS as f64 * DT_PS as f64;

const K_N: f32 = 1.0; // mS/V transconductance parameter
const K_P: f32 = 0.5; // PMOS is weaker (lower hole mobility)
pub const VT: f32 = 0.25; // threshold voltage magnitude
/// Output conductance of buttons / clocks (mS): they drive their net through ~5 kOhm, so a net
/// charges over picoseconds instead of jumping instantly.
pub const G_SRC: f32 = 0.2;
pub const C_BASE: f32 = 0.5; // fF wire capacitance per net
pub const C_GATE: f32 = 1.0; // fF per gate terminal
pub const C_DIFF: f32 = 0.5; // fF per drain/source terminal
const G_LEAK: f32 = 1e-6; // mS leak to ground

#[derive(Clone, Debug)]
pub struct ElectricalState {
    pub v: Vec<f32>,
    pub t_ps: f64,
}

pub struct Electrical {
    pub nl: Netlist,
    /// Capacitance of each net (fF).
    pub cap: Vec<f32>,
    /// Voltage change of each net over the last sub-step (V), including ideal sources jumping.
    pub dv: Vec<f32>,
    prev: Vec<f32>,
    /// Voltage change of each net over the last whole tick (V).
    pub tick_dv: Vec<f32>,
    /// Device currents (d -> s, mA) averaged over the last whole tick.
    pub mos_i_avg: Vec<f32>,
    tick_start: Vec<f32>,
    /// Per-transistor drain->source current (mA) from the last sub-step.
    pub mos_i: Vec<f32>,
    /// 0.0 / 1.0 per schematic component index (button states).
    pub inputs: Vec<f32>,
    /// Net current injected into each net (mA) in the last sub-step. For pinned
    /// nets (rails, sources) this is the current the source supplies/absorbs.
    pub net_i: Vec<f32>,
    scratch: Vec<f32>,
}

fn softplus(x: f32, s: f32) -> f32 {
    // smooth max(x, 0) with knee width s
    if x > 20.0 * s {
        x
    } else {
        s * (1.0 + (x / s).exp()).ln()
    }
}

impl Electrical {
    pub fn new(nl: Netlist, component_count: usize) -> (Self, ElectricalState) {
        let n = nl.net_count;
        let mut cap = vec![C_BASE; n];
        for m in &nl.mos {
            cap[m.g] += C_GATE;
            cap[m.d] += C_DIFF;
            cap[m.s] += C_DIFF;
        }
        let mut v = vec![0.0f32; n];
        // tiny deterministic asymmetry so symmetric latches resolve
        for (i, x) in v.iter_mut().enumerate() {
            *x = 1e-3 * (((i as u32).wrapping_mul(2654435761) >> 20) as f32 / 4096.0);
        }
        v[GND] = 0.0;
        v[VDD] = nl.vdd_volts;
        let nm = nl.mos.len();
        let e = Electrical {
            nl,
            cap,
            dv: vec![0.0; n],
            prev: vec![0.0; n],
            tick_dv: vec![0.0; n],
            mos_i_avg: vec![0.0; nm],
            tick_start: vec![0.0; n],
            mos_i: vec![0.0; nm],
            inputs: vec![0.0; component_count],
            net_i: vec![0.0; n],
            scratch: vec![0.0; n],
        };
        (e, ElectricalState { v, t_ps: 0.0 })
    }

    fn source_voltage(&self, idx: usize, t_ps: f64) -> f32 {
        let vdd = self.nl.vdd_volts;
        match self.nl.sources[idx].kind {
            SourceKind::Dc(x) => x,
            SourceKind::Clock { hz } => {
                let phase = (t_ps * 1e-12 * hz as f64).fract();
                if phase < 0.5 { 0.0 } else { vdd }
            }
            SourceKind::Button { comp_index } => self.inputs[comp_index] * vdd,
        }
    }

    /// Drain->source current of one device given terminal voltages.
    fn mos_current(kind: MosKind, vg: f32, va: f32, vb: f32) -> (f32, bool) {
        // `a` is nominally drain, `b` nominally source. Returns (current a->b, swapped?)
        match kind {
            MosKind::N => {
                let (vd, vs, sw) = if va >= vb { (va, vb, false) } else { (vb, va, true) };
                let vov = softplus(vg - vs - VT, 0.02);
                let vds = vd - vs;
                let i = if vds < vov {
                    K_N * (vov * vds - 0.5 * vds * vds)
                } else {
                    0.5 * K_N * vov * vov
                };
                (if sw { -i } else { i }, sw)
            }
            MosKind::P => {
                let (vs, vd, sw) = if va >= vb { (va, vb, false) } else { (vb, va, true) };
                // source is the higher terminal for PMOS
                let vov = softplus(vs - vg - VT, 0.02);
                let vsd = vs - vd;
                let i = if vsd < vov {
                    K_P * (vov * vsd - 0.5 * vsd * vsd)
                } else {
                    0.5 * K_P * vov * vov
                };
                // current flows source->drain, i.e. from the higher terminal to the lower
                (if sw { -i } else { i }, sw)
            }
        }
    }

    pub fn substep(&mut self, st: &mut ElectricalState) {
        let n = st.v.len();
        self.prev.copy_from_slice(&st.v);
        self.scratch.iter_mut().for_each(|x| *x = 0.0); // net injection currents (mA)
        for (k, m) in self.nl.mos.iter().enumerate() {
            let (i, _) = Self::mos_current(m.kind, st.v[m.g], st.v[m.d], st.v[m.s]);
            // i is the current from `d` to `s` for both kinds (sign handled above)
            self.mos_i[k] = i;
            self.scratch[m.d] -= i;
            self.scratch[m.s] += i;
        }
        for j in 0..n {
            self.scratch[j] -= G_LEAK * st.v[j];
        }
        // buttons / clocks drive their net through a finite conductance
        for si in 0..self.nl.sources.len() {
            let net = self.nl.sources[si].net;
            let vs = self.source_voltage(si, st.t_ps);
            self.scratch[net] += G_SRC * (vs - st.v[net]);
        }
        self.net_i.copy_from_slice(&self.scratch);
        for j in 0..n {
            st.v[j] += DT_PS * self.scratch[j] / self.cap[j];
        }
        st.t_ps += DT_PS as f64;
        // re-impose ideal sources and rails
        st.v[GND] = 0.0;
        st.v[VDD] = self.nl.vdd_volts;
        for j in 0..n {
            self.dv[j] = st.v[j] - self.prev[j];
        }
    }

    /// Advance exactly one tick (1 ps).
    pub fn tick(&mut self, st: &mut ElectricalState) {
        self.tick_start.copy_from_slice(&st.v);
        self.mos_i_avg.iter_mut().for_each(|x| *x = 0.0);
        for _ in 0..SUBSTEPS {
            self.substep(st);
            for (a, i) in self.mos_i_avg.iter_mut().zip(&self.mos_i) {
                *a += *i / SUBSTEPS as f32;
            }
        }
        for j in 0..st.v.len() {
            self.tick_dv[j] = st.v[j] - self.tick_start[j];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::circuit::*;
    use crate::lower::lower;

    fn comp(id: u32, kind: Kind, param: f32) -> Component {
        Component { id, kind, x: id as f32 * 4.0, y: 0.0, param }
    }
    fn w(a: u32, ap: u8, b: u32, bp: u8) -> Wire {
        Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } }
    }

    #[test]
    fn inverter_inverts() {
        let c = Circuit {
            components: vec![
                comp(0, Kind::Battery, 1.0),
                comp(1, Kind::Button, 0.0),
                comp(2, Kind::Not, 0.0),
                comp(3, Kind::Led, 0.0),
            ],
            wires: vec![w(1, 0, 2, 0), w(2, 1, 3, 0)],
        };
        let nl = lower(&c);
        let out_net = nl.leds[0].0;
        let (mut e, mut st) = Electrical::new(nl, c.components.len());
        e.inputs[1] = 0.0;
        for _ in 0..300 {
            e.tick(&mut st);
        }
        assert!(st.v[out_net] > 0.9, "out should be high, got {}", st.v[out_net]);
        e.inputs[1] = 1.0;
        for _ in 0..300 {
            e.tick(&mut st);
        }
        assert!(st.v[out_net] < 0.1, "out should be low, got {}", st.v[out_net]);
    }

    #[test]
    fn nand_truth_table() {
        for (a, b, want_high) in [(0.0, 0.0, true), (1.0, 0.0, true), (0.0, 1.0, true), (1.0, 1.0, false)] {
            let c = Circuit {
                components: vec![
                    comp(0, Kind::Battery, 1.0),
                    comp(1, Kind::Button, 0.0),
                    comp(2, Kind::Button, 0.0),
                    comp(3, Kind::Nand, 0.0),
                    comp(4, Kind::Led, 0.0),
                ],
                wires: vec![w(1, 0, 3, 0), w(2, 0, 3, 1), w(3, 2, 4, 0)],
            };
            let nl = lower(&c);
            let out = nl.leds[0].0;
            let (mut e, mut st) = Electrical::new(nl, c.components.len());
            e.inputs[1] = a;
            e.inputs[2] = b;
            for _ in 0..400 {
                e.tick(&mut st);
            }
            assert_eq!(st.v[out] > 0.5, want_high, "a={a} b={b} v={}", st.v[out]);
        }
    }
}
