//! Mobile charge carriers drawn on top of the static atom lattice.
//!
//! Charge-flow model (nothing appears or disappears):
//!  * Electrons are *conserved tokens* that live on a graph. Nodes are terminals (transistor
//!    gate / source / drain, and the pads of ideal parts). Edges are the wire links between
//!    terminals plus one source->drain channel per transistor.
//!  * Every tick the solved currents give each edge a current (Kirchhoff: the wire chain of a net
//!    carries the running sum of what the devices inject, minus what charges each terminal's own
//!    capacitance). A token moves along an edge at a speed proportional to that current, in the
//!    electron direction (opposite to conventional current).
//!  * At a node a token hops onto one of the edges whose current leaves the node, chosen in
//!    proportion to the current. If none leaves (a transistor gate that is charging) the token
//!    *parks* in that terminal's region. Parked tokens leave again when current flows out.
//!    So a charging gate visibly fills with electrons and a discharging gate empties.
//!  * An idle MOSFET keeps its source/drain electrons in the diffusions. As the gate voltage rises
//!    they are recruited (glide) into the channel, one by one in a fixed rank order.
//!  * PMOS devices also carry a persistent population of holes that is recruited the same way and
//!    drifts along the conventional current, fading out/in at the contacts.
//!
//! Everything is a pure function of (previous state, tick, solver state), so history replay is exact.

use crate::atoms::{hash64, unit, Vec3};
use crate::device::{TermRole, World};
use crate::electrical::{Electrical, ElectricalState, C_BASE, C_DIFF, C_GATE, TICK_PS, VT};
use crate::lower::MosKind;

/// Visual flux: tokens that cross a point per (mA * ps).
pub const FLUX_GAIN: f32 = 8.0;
/// Settling speed of a token moving between a terminal and its parking spot (fraction per tick).
const SETTLE: f32 = 0.125;
const JITTER_A: f32 = 0.6;
const WIRE_SPACING: f32 = 25.0;
const CH_TOKENS: f32 = 8.0; // virtual token count of a channel edge (sets its drift speed)
const GATE_PARK: u32 = 24;
const DIFF_PARK: u32 = 12;
const PAD_PARK: u32 = 12;
const HOLES_PER_PMOS: usize = 30;
const FLOW_EPS: f32 = 1e-5;

enum EdgeKind {
    Wire,
    Channel,
}

struct Edge {
    a: usize, // terminal ids
    b: usize,
    path: Vec<Vec3>,
    cum: Vec<f32>,
    length: f32,
    kind: EdgeKind,
    n0: f32, // nominal token count, sets du = FLUX_GAIN * I / n0
}

/// Dynamic state of every carrier (this is what history snapshots).
#[derive(Clone, Debug, PartialEq)]
pub struct CarrierState {
    /// < n_edges: on that edge. then n_terminals parking slots. then one holes slot per device.
    pub loc: Vec<u32>,
    /// Edge: fraction 0..1 from `a` to `b`. Parked: settle progress (0 at the terminal, 1 in place).
    /// Hole: phase 0..1 along the source->drain path.
    pub u: Vec<f32>,
    pub leaving: Vec<bool>,
}

pub struct Carriers {
    edges: Vec<Edge>,
    adj: Vec<Vec<(usize, bool)>>, // per terminal: (edge, terminal is edge.a)
    lane: Vec<Vec3>,              // static random lane of each carrier in [0,1)^3
    n_wire_edges: usize,
    // scratch
    edge_cur: Vec<f32>, // conventional current a -> b (mA)
    node_out: Vec<f32>, // total electron outflow (mA) of each terminal
    node_in: Vec<f32>,  // total electron inflow (mA) of each terminal
    node_count: Vec<u32>,
    inj: Vec<f32>,
    pref: Vec<f32>,
    pub device_carrier_count: usize,
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn ease(s: f32) -> f32 {
    let s = s.clamp(0.0, 1.0);
    s * s * (3.0 - 2.0 * s)
}
fn mid(r: &(Vec3, Vec3), k: usize) -> f32 {
    0.5 * (r.0[k] + r.1[k])
}

fn cumulative(path: &[Vec3]) -> (Vec<f32>, f32) {
    let mut cum = vec![0.0f32];
    for w in path.windows(2) {
        let l = ((w[1][0] - w[0][0]).powi(2) + (w[1][1] - w[0][1]).powi(2) + (w[1][2] - w[0][2]).powi(2)).sqrt();
        cum.push(cum.last().unwrap() + l);
    }
    let total = *cum.last().unwrap();
    (cum, total)
}

fn point_at(path: &[Vec3], cum: &[f32], s: f32) -> Vec3 {
    let s = s.clamp(0.0, *cum.last().unwrap());
    for i in 0..path.len() - 1 {
        if s <= cum[i + 1] || i == path.len() - 2 {
            let l = (cum[i + 1] - cum[i]).max(1e-6);
            let t = ((s - cum[i]) / l).clamp(0.0, 1.0);
            return [lerp(path[i][0], path[i + 1][0], t), lerp(path[i][1], path[i + 1][1], t), lerp(path[i][2], path[i + 1][2], t)];
        }
    }
    path[path.len() - 1]
}

/// Inversion fraction 0..1 of a device from its terminal voltages (continuous in time).
pub fn inversion(kind: MosKind, vg: f32, vd: f32, vs: f32) -> f32 {
    let vov = match kind {
        MosKind::N => vg - vd.min(vs) - VT,
        MosKind::P => vd.max(vs) - vg - VT,
    };
    (vov / 0.3).clamp(0.0, 1.0)
}

impl Carriers {
    pub fn build(world: &World) -> (Carriers, CarrierState) {
        let nt = world.terminals.len();
        let mut edges: Vec<Edge> = Vec::new();
        for w in &world.wires {
            let (cum, length) = cumulative(&w.path);
            let n0 = ((length / WIRE_SPACING).ceil()).max(2.0);
            edges.push(Edge { a: w.a, b: w.b, path: w.path.clone(), cum, length, kind: EdgeKind::Wire, n0 });
        }
        let n_wire_edges = edges.len();
        for d in world.devices.iter() {
            let y_ch = d.channel_region.1[1] - 1.5;
            let zc = mid(&d.channel_region, 2);
            let path = vec![
                d.term_s,
                [mid(&d.source_region, 0), mid(&d.source_region, 1), zc],
                [d.channel_region.0[0], y_ch, zc],
                [d.channel_region.1[0], y_ch, zc],
                [mid(&d.drain_region, 0), mid(&d.drain_region, 1), zc],
                d.term_d,
            ];
            let (cum, length) = cumulative(&path);
            edges.push(Edge { a: d.t_s, b: d.t_d, path, cum, length, kind: EdgeKind::Channel, n0: CH_TOKENS });
        }
        let ne = edges.len();
        let mut adj = vec![Vec::new(); nt];
        for (ei, e) in edges.iter().enumerate() {
            adj[e.a].push((ei, true));
            adj[e.b].push((ei, false));
        }

        // ---- carriers: tokens on wires, parked tokens, holes
        let mut loc = Vec::new();
        let mut u = Vec::new();
        let mut lane = Vec::new();
        let push = |l: u32, uu: f32, loc: &mut Vec<u32>, u: &mut Vec<f32>, lane: &mut Vec<Vec3>| {
            let id = loc.len() as u64;
            let k = id.wrapping_mul(7919);
            lane.push([unit(k), unit(k + 1), unit(k + 2)]);
            loc.push(l);
            u.push(uu);
        };
        for (ei, e) in edges.iter().enumerate().take(n_wire_edges) {
            let n = e.n0 as usize;
            for j in 0..n {
                // evenly spread with a deterministic offset
                let uu = (j as f32 + 0.5) / n as f32;
                push(ei as u32, uu, &mut loc, &mut u, &mut lane);
            }
        }
        for (t, term) in world.terminals.iter().enumerate() {
            let n = match term.role {
                TermRole::Gate => GATE_PARK,
                TermRole::Source | TermRole::Drain => DIFF_PARK,
                TermRole::Pad => PAD_PARK,
            };
            for _ in 0..n {
                push((ne + t) as u32, 1.0, &mut loc, &mut u, &mut lane);
            }
        }
        let device_carrier_count = loc.len();
        for (di, d) in world.devices.iter().enumerate() {
            if d.kind == MosKind::P {
                for j in 0..HOLES_PER_PMOS {
                    push((ne + nt + di) as u32, (j as f32 + 0.5) / HOLES_PER_PMOS as f32, &mut loc, &mut u, &mut lane);
                }
            }
        }
        let n = loc.len();
        let cs = CarrierState { loc, u, leaving: vec![false; n] };
        (
            Carriers {
                edges,
                adj,
                lane,
                n_wire_edges,
                edge_cur: vec![0.0; ne],
                node_out: vec![0.0; nt],
                node_in: vec![0.0; nt],
                node_count: vec![0; nt],
                inj: vec![0.0; nt],
                pref: vec![0.0; nt],
                device_carrier_count,
            },
            cs,
        )
    }

    pub fn len(&self) -> usize {
        self.lane.len()
    }

    /// Number of electron tokens parked at terminal `t` (for tests / UI).
    pub fn parked_at(&self, cs: &CarrierState, t: usize) -> usize {
        let ne = self.edges.len();
        cs.loc.iter().filter(|&&l| l as usize == ne + t).count()
    }

    // ------------------------------------------------------------------ flows

    /// Edge currents from the solver state of the last sub-step (conventional, a -> b, mA).
    fn update_flows(&mut self, e: &Electrical, world: &World) {
        self.inj.iter_mut().for_each(|x| *x = 0.0);
        for d in &world.devices {
            let i = e.mos_i_avg[d.mos_index]; // current d -> s, averaged over the tick
            self.inj[d.t_d] -= i;
            self.inj[d.t_s] += i;
        }
        for (net, ids) in world.net_terms.iter().enumerate() {
            if ids.is_empty() {
                continue;
            }
            // charge stored on the net's capacitance per ps (mA); ideal sources supply it
            let dq = e.cap[net] * e.tick_dv[net] / TICK_PS as f32;
            let sum_dev: f32 = ids.iter().map(|&t| self.inj[t]).sum();
            if let Some(&pad) = ids.iter().find(|&&t| world.terminals[t].role == TermRole::Pad) {
                self.inj[pad] += dq - sum_dev;
            }
            // each terminal absorbs its share of dq (its own capacitance + a share of the wire's)
            let n = ids.len() as f32;
            let w = |t: usize| {
                C_BASE / n
                    + match world.terminals[t].role {
                        TermRole::Gate => C_GATE,
                        TermRole::Source | TermRole::Drain => C_DIFF,
                        TermRole::Pad => 0.0,
                    }
            };
            let total: f32 = ids.iter().map(|&t| w(t)).sum();
            let mut run = 0.0;
            for &t in ids {
                run += self.inj[t] - w(t) / total * dq;
                self.pref[t] = run; // current flowing on to the next terminal in the chain
            }
        }
        for (wi, wl) in world.wires.iter().enumerate() {
            self.edge_cur[wi] = self.pref[wl.a];
        }
        for (di, d) in world.devices.iter().enumerate() {
            // conventional current S -> D is minus the solver's d -> s current
            self.edge_cur[self.n_wire_edges + di] = -e.mos_i_avg[d.mos_index];
        }
        self.node_out.iter_mut().for_each(|x| *x = 0.0);
        self.node_in.iter_mut().for_each(|x| *x = 0.0);
        for (ei, edge) in self.edges.iter().enumerate() {
            let c = self.edge_cur[ei];
            if c.abs() > FLOW_EPS {
                // electrons move toward b when conventional current runs b -> a (c < 0)
                if c < 0.0 {
                    self.node_out[edge.a] += -c;
                    self.node_in[edge.b] += -c;
                } else {
                    self.node_out[edge.b] += c;
                    self.node_in[edge.a] += c;
                }
            }
        }
    }

    /// Pick an edge whose electron flow leaves `node`; returns (edge, starts_at_a).
    fn pick_exit(&self, node: usize, r: f32) -> Option<(usize, bool)> {
        let total = self.node_out[node];
        if total <= FLOW_EPS {
            return None;
        }
        let mut acc = 0.0;
        let mut last = None;
        for &(ei, at_a) in &self.adj[node] {
            let c = self.edge_cur[ei];
            let leaves = if at_a { c < 0.0 } else { c > 0.0 };
            if leaves && c.abs() > FLOW_EPS {
                acc += c.abs();
                last = Some((ei, at_a));
                if r * total <= acc {
                    return last;
                }
            }
        }
        last
    }

    /// Advance every carrier by one tick (1 ps).
    pub fn advance(&mut self, cs: &mut CarrierState, e: &Electrical, world: &World, tick: u64) {
        self.update_flows(e, world);
        let ne = self.edges.len();
        let nt = world.terminals.len();
        self.node_count.iter_mut().for_each(|x| *x = 0);
        for &l in &cs.loc {
            let l = l as usize;
            if l >= ne && l < ne + nt {
                self.node_count[l - ne] += 1;
            }
        }
        for i in 0..cs.loc.len() {
            let l = cs.loc[i] as usize;
            let rk = |salt: u64| unit(hash64(((i as u64) << 24) ^ tick.wrapping_mul(0x9E37) ^ salt));
            if l < ne {
                // ---- travelling on an edge
                let cur = self.edge_cur[l];
                let edge = &self.edges[l];
                if cur.abs() <= FLOW_EPS {
                    // no current: tokens stranded in a channel relax back to the nearer end
                    if let EdgeKind::Channel = edge.kind {
                        let target = if cs.u[i] < 0.5 { 0.0 } else { 1.0 };
                        cs.u[i] += (target - cs.u[i]).signum() * 0.06;
                    }
                } else {
                    let dir = if cur < 0.0 { 1.0 } else { -1.0 };
                    cs.u[i] += dir * FLUX_GAIN * cur.abs() / edge.n0;
                }
                let (end_node, at_a) = if cs.u[i] >= 1.0 {
                    (edge.b, false)
                } else if cs.u[i] <= 0.0 {
                    (edge.a, true)
                } else {
                    continue;
                };
                let _ = at_a;
                // A terminal that takes in more current than it passes on is charging: the surplus
                // tokens park there. The rest pass straight through.
                let (inn, outt) = (self.node_in[end_node], self.node_out[end_node]);
                let absorb = if inn > FLOW_EPS { ((inn - outt) / inn).clamp(0.0, 1.0) } else { 1.0 };
                let exit = if rk(4) < absorb { None } else { self.pick_exit(end_node, rk(1)) };
                match exit {
                    Some((ei, start_a)) => {
                        cs.loc[i] = ei as u32;
                        cs.u[i] = if start_a { 0.0 } else { 1.0 };
                    }
                    None => {
                        cs.loc[i] = (ne + end_node) as u32;
                        cs.u[i] = 0.0;
                        cs.leaving[i] = false;
                    }
                }
            } else if l < ne + nt {
                // ---- parked at a terminal
                let node = l - ne;
                if !cs.leaving[i] {
                    cs.u[i] = (cs.u[i] + SETTLE).min(1.0);
                    let net = self.node_out[node] - self.node_in[node]; // net electron release (mA)
                    if net > FLOW_EPS {
                        let p = FLUX_GAIN * net / self.node_count[node].max(1) as f32;
                        if rk(2) < p {
                            cs.leaving[i] = true;
                        }
                    }
                } else {
                    cs.u[i] -= SETTLE;
                    if cs.u[i] <= 0.0 {
                        cs.u[i] = 0.0;
                        match self.pick_exit(node, rk(3)) {
                            Some((ei, start_a)) => {
                                cs.loc[i] = ei as u32;
                                cs.u[i] = if start_a { 0.0 } else { 1.0 };
                                cs.leaving[i] = false;
                            }
                            None => cs.leaving[i] = false,
                        }
                    }
                }
            } else {
                // ---- hole in a PMOS: drifts along the conventional current S -> D
                let di = l - ne - nt;
                let cur = self.edge_cur[self.n_wire_edges + di];
                cs.u[i] = (cs.u[i] + FLUX_GAIN * cur / HOLES_PER_PMOS as f32).rem_euclid(1.0);
            }
        }
    }

    // --------------------------------------------------------------- rendering

    /// Fill `out` with [x, y, z, s] per carrier. |s| in 0..1 = visual strength; s < 0 means hole.
    pub fn positions(&self, cs: &CarrierState, world: &World, e: &Electrical, st: &ElectricalState, tick: u64, out: &mut Vec<[f32; 4]>) {
        out.clear();
        let ne = self.edges.len();
        let nt = world.terminals.len();
        // inversion fraction of every device this tick
        let f: Vec<f32> = world
            .devices
            .iter()
            .map(|d| {
                let m = &e.nl.mos[d.mos_index];
                inversion(d.kind, st.v[m.g], st.v[m.d], st.v[m.s])
            })
            .collect();

        for i in 0..cs.loc.len() {
            let l = cs.loc[i] as usize;
            let lane = self.lane[i];
            let jk = (i as u64) << 32 | (tick & 0xFFFF_FFFF);
            let j = [
                (unit(jk) - 0.5) * 2.0 * JITTER_A,
                (unit(jk ^ 0xA5A5) - 0.5) * 2.0 * JITTER_A,
                (unit(jk ^ 0x5A5A) - 0.5) * 2.0 * JITTER_A,
            ];
            let (pos, s): (Vec3, f32) = if l < ne {
                let edge = &self.edges[l];
                let p = point_at(&edge.path, &edge.cum, cs.u[i] * edge.length);
                match edge.kind {
                    EdgeKind::Wire => ([p[0], p[1] + lane[1] * 3.0, p[2] + lane[2] * 3.0], 1.0),
                    EdgeKind::Channel => ([p[0], p[1] + (lane[1] - 0.5) * 3.0, p[2] + (lane[2] - 0.5) * 16.0], 1.0),
                }
            } else if l < ne + nt {
                let t = l - ne;
                let term = &world.terminals[t];
                let r = &term.region;
                let mut spot = [
                    lerp(r.0[0], r.1[0], 0.1 + 0.8 * lane[0]),
                    lerp(r.0[1], r.1[1], 0.15 + 0.7 * lane[1]),
                    lerp(r.0[2], r.1[2], 0.1 + 0.8 * lane[2]),
                ];
                // electrons idling in an NMOS diffusion are recruited into the channel as the gate rises
                if let (Some(di), TermRole::Source | TermRole::Drain) = (term.dev, term.role) {
                    let d = &world.devices[di];
                    if d.kind == MosKind::N {
                        let rank = lane[0];
                        let g = ease((f[di] - rank * 0.85) / 0.15);
                        let ch = &d.channel_region;
                        let half = 0.5 * (ch.1[0] - ch.0[0]);
                        let x0 = if term.role == TermRole::Source { ch.0[0] } else { ch.0[0] + half };
                        let target = [x0 + lane[1] * half, ch.1[1] - 1.5 + (lane[2] - 0.5) * 2.0, lerp(ch.0[2], ch.1[2], 0.1 + 0.8 * lane[2])];
                        spot = [lerp(spot[0], target[0], g), lerp(spot[1], target[1], g), lerp(spot[2], target[2], g)];
                    }
                }
                let k = ease(cs.u[i]);
                ([lerp(term.pos[0], spot[0], k), lerp(term.pos[1], spot[1], k), lerp(term.pos[2], spot[2], k)], 1.0)
            } else {
                // PMOS hole
                let di = l - ne - nt;
                let edge = &self.edges[self.n_wire_edges + di];
                let (ca, cb) = (edge.cum[2] / edge.length, edge.cum[3] / edge.length);
                let u = cs.u[i];
                let g = ease((f[di] - lane[0] * 0.85) / 0.15); // recruited into the channel?
                // not recruited: squeezed into the source / drain halves
                let off = if u < 0.5 { u * 2.0 * ca } else { cb + (u - 0.5) * 2.0 * (1.0 - cb) };
                let x = lerp(off, u, g);
                let p = point_at(&edge.path, &edge.cum, x * edge.length);
                // fade at the contacts, and hide the unavoidable gap of the squeezed mapping
                let ends = (u.min(1.0 - u) / 0.12).clamp(0.0, 1.0);
                let gap = 1.0 - (1.0 - g) * (1.0 - ((u - 0.5).abs() / 0.12).clamp(0.0, 1.0));
                ([p[0], p[1] + (lane[1] - 0.5) * 3.0, p[2] + (lane[2] - 0.5) * 16.0], -(ends * gap).max(0.03))
            };
            out.push([pos[0] + j[0], pos[1] + j[1], pos[2] + j[2], s]);
        }
    }
}
