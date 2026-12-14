//! Builds the 3D atomic structure: a MOSFET cutaway per transistor plus Cu
//! interconnect for every net. The schematic position of each component
//! sets where its transistors sit in the world.
//!
//! Honest scale note: a real transistor has 10^8+ atoms. Here every device
//! is a ~7k-atom *cutaway* (a few nm across) driven by the real circuit
//! voltages/currents. Doping is exaggerated ~10x so dopants are visible.

use crate::atoms::*;
use crate::circuit::Circuit;
use crate::lower::{MosKind, Netlist};

/// Pitch between transistors tiled inside one component (a device is ~76 x 33 Å).
pub const PITCH_X: f32 = 90.0;
pub const PITCH_Z: f32 = 45.0;
/// Smallest world scale (Å per editor grid unit); also leaves room for source pads.
pub const MIN_SCALE: f32 = 80.0;

/// Å per editor grid unit, chosen so that every component's transistor footprint fits inside
/// its own schematic block. Neighbouring blocks therefore never overlap in 3D, and the whole
/// layout stays as compact as the circuit allows.
pub fn layout_scale(c: &Circuit, nl: &Netlist) -> f32 {
    let mut counts = vec![0usize; c.components.len()];
    for m in &nl.mos {
        counts[m.owner] += 1;
    }
    let mut s = MIN_SCALE;
    for (i, comp) in c.components.iter().enumerate() {
        if counts[i] == 0 {
            continue;
        }
        let (gw, gh) = comp.kind.grid_size();
        let cols = (counts[i] as f32).sqrt().ceil();
        let rows = (counts[i] as f32 / cols).ceil();
        s = s.max((cols * PITCH_X + 20.0) / gw).max((rows * PITCH_Z + 20.0) / gh);
    }
    s * 1.1
}

pub const DOPING_VISUAL_BOOST: f32 = 10.0;
pub const N_PLUS_FRACTION: f32 = 0.002 * DOPING_VISUAL_BOOST;
pub const SUBSTRATE_FRACTION: f32 = 0.0002 * DOPING_VISUAL_BOOST;

// device-local dimensions, in Si unit cells
const SRC_CELLS: u32 = 4;
const CH_CELLS: u32 = 6;
const DRN_CELLS: u32 = 4;
const DEPTH_CELLS: u32 = 6;
const WIDTH_CELLS: u32 = 6;
const JUNCTION_DEPTH_CELLS: u32 = 2; // top n+/p+ layers

/// Where one transistor lives and what its terminals / regions are, in world Å.
#[derive(Clone, Debug)]
pub struct DeviceLayout {
    pub mos_index: usize,
    pub kind: MosKind,
    pub origin: Vec3,
    pub source_region: (Vec3, Vec3), // min, max (AABB) of the S diffusion
    pub drain_region: (Vec3, Vec3),
    pub channel_region: (Vec3, Vec3),
    pub gate_region: (Vec3, Vec3),
    pub term_g: Vec3,
    pub term_d: Vec3,
    pub term_s: Vec3,
    /// Indices into `World::terminals` (filled in by `build_world`).
    pub t_g: usize,
    pub t_d: usize,
    pub t_s: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TermRole {
    Gate,
    Source,
    Drain,
    Pad,
}

/// An electrical connection point: a transistor terminal or the pad of an ideal part.
#[derive(Clone, Debug)]
pub struct Terminal {
    pub net: usize,
    pub pos: Vec3,
    pub role: TermRole,
    pub dev: Option<usize>,
    /// Box (min, max) where charge parked at this terminal is drawn (gate electrode, diffusion, pad).
    pub region: (Vec3, Vec3),
}

pub struct WireLayout {
    pub net: usize,
    /// Polyline in world Å from terminal `a` to terminal `b`; carriers flow along it.
    pub path: Vec<Vec3>,
    pub length: f32,
    pub a: usize,
    pub b: usize,
    /// Position of this link in its net's chain of terminals (0 = first pair).
    pub chain: usize,
}

/// Ghost box around one schematic component, in world Å.
#[derive(Clone, Debug)]
pub struct CompBox {
    pub comp: usize, // index into Circuit::components
    pub min: Vec3,
    pub max: Vec3,
    /// false for ideal sources / LEDs / buttons, which have no atoms (the box only marks where they are)
    pub has_atoms: bool,
}

#[derive(Default)]
pub struct World {
    pub comp_boxes: Vec<CompBox>,
    pub atoms: Vec<Atom>,
    pub devices: Vec<DeviceLayout>,
    pub wires: Vec<WireLayout>,
    pub terminals: Vec<Terminal>,
    /// Per net: terminal ids ordered along the wire chain.
    pub net_terms: Vec<Vec<usize>>,
    pub bounds_min: Vec3,
    pub bounds_max: Vec3,
}

fn add(v: Vec3, o: Vec3) -> Vec3 {
    [v[0] + o[0], v[1] + o[1], v[2] + o[2]]
}

fn contains(r: &(Vec3, Vec3), p: Vec3) -> bool {
    (0..3).all(|i| p[i] >= r.0[i] && p[i] < r.1[i])
}

/// Place one MOSFET cutaway with its S diffusion at low x and D at high x.
fn build_mosfet(
    atoms: &mut Vec<Atom>,
    mos_index: usize,
    kind: MosKind,
    origin: Vec3,
    owner: u32,
) -> DeviceLayout {
    let (sub_dopant, diff_dopant) = match kind {
        MosKind::N => (Element::B, Element::P), // p-substrate, n+ S/D
        MosKind::P => (Element::P, Element::B), // n-well, p+ S/D
    };
    let nx = SRC_CELLS + CH_CELLS + DRN_CELLS;
    let (sx, cx, dx) = (SRC_CELLS as f32 * A_SI, CH_CELLS as f32 * A_SI, DRN_CELLS as f32 * A_SI);
    let (w, h) = (WIDTH_CELLS as f32 * A_SI, DEPTH_CELLS as f32 * A_SI);
    let jd = JUNCTION_DEPTH_CELLS as f32 * A_SI;

    let source_region = (add(origin, [0., h - jd, 0.]), add(origin, [sx, h, w]));
    let channel_region = (add(origin, [sx, h - 0.5 * jd, 0.]), add(origin, [sx + cx, h, w]));
    let drain_region = (add(origin, [sx + cx, h - jd, 0.]), add(origin, [sx + cx + dx, h, w]));

    // -- bulk silicon with doping
    let si = diamond(origin, A_SI, nx, DEPTH_CELLS, WIDTH_CELLS);
    for (n, p) in si.iter().enumerate() {
        let key = ((owner as u64) << 32) ^ n as u64;
        let in_diff = contains(&source_region, *p) || contains(&drain_region, *p);
        let (frac, dop) = if in_diff { (N_PLUS_FRACTION, diff_dopant) } else { (SUBSTRATE_FRACTION, sub_dopant) };
        if unit(key) < frac {
            atoms.push(Atom::new(*p, dop, layer::DOPANT, owner));
        } else {
            atoms.push(Atom::new(*p, Element::Si, layer::SUBSTRATE, owner));
        }
    }

    // -- gate oxide on top of the channel (idealised cristobalite)
    let ox_o = add(origin, [sx, h + 1.0, 0.]);
    let ox_nx = ((cx / A_SIO2).ceil()) as u32;
    let ox_nz = ((w / A_SIO2).ceil()) as u32;
    let (osi, oo) = cristobalite(ox_o, A_SIO2, ox_nx, 1, ox_nz);
    atoms.extend(osi.iter().map(|&p| Atom::new(p, Element::Si, layer::OXIDE, owner)));
    atoms.extend(oo.iter().map(|&p| Atom::new(p, Element::O, layer::OXIDE, owner)));
    let ox_top = ox_o[1] + A_SIO2;

    // -- metal gate (bcc tungsten)
    let g_o = [ox_o[0], ox_top + 0.5, 0.0 + origin[2]];
    let g_nx = ((ox_nx as f32 * A_SIO2) / A_W).ceil() as u32;
    let g_nz = ((ox_nz as f32 * A_SIO2) / A_W).ceil() as u32;
    let g_ny = 4;
    atoms.extend(bcc(g_o, A_W, g_nx, g_ny, g_nz).into_iter().map(|p| Atom::new(p, Element::W, layer::GATE, owner)));
    let gate_top = g_o[1] + g_ny as f32 * A_W;
    let gate_region = (g_o, [g_o[0] + g_nx as f32 * A_W, gate_top, g_o[2] + g_nz as f32 * A_W]);

    // -- Cu contacts on source and drain
    let c_ny = 5;
    let mut contact_top = 0.0f32;
    for (x0, span) in [(0.0, sx), (sx + cx, dx)] {
        let c_o = add(origin, [x0, h + 1.0, 0.0]);
        let nxc = (span / A_CU).floor() as u32;
        let nzc = (w / A_CU).floor() as u32;
        atoms.extend(fcc(c_o, A_CU, nxc, c_ny, nzc).into_iter().map(|p| Atom::new(p, Element::Cu, layer::METAL, owner)));
        contact_top = c_o[1] + c_ny as f32 * A_CU;
    }

    DeviceLayout {
        mos_index,
        kind,
        origin,
        source_region,
        drain_region,
        channel_region,
        gate_region,
        term_g: [(gate_region.0[0] + gate_region.1[0]) * 0.5, gate_top, (gate_region.0[2] + gate_region.1[2]) * 0.5],
        term_s: [origin[0] + sx * 0.5, contact_top, origin[2] + w * 0.5],
        t_g: 0,
        t_d: 0,
        t_s: 0,
        term_d: [origin[0] + sx + cx + dx * 0.5, contact_top, origin[2] + w * 0.5],
    }
}

/// Manhattan route at a net-specific height so different nets don't fuse visually.
pub fn route(a: Vec3, b: Vec3, y_level: f32) -> Vec<Vec3> {
    vec![a, [a[0], y_level, a[2]], [b[0], y_level, a[2]], [b[0], y_level, b[2]], b]
}

pub fn path_length(p: &[Vec3]) -> f32 {
    p.windows(2)
        .map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][1] - w[0][1]).powi(2) + (w[1][2] - w[0][2]).powi(2)).sqrt())
        .sum()
}

/// Minimum clearance between different nets' wire centrelines (Å). Also the lane pitch.
pub const WIRE_CLEARANCE: f32 = 6.0;
const MAX_LANES: usize = 60;

/// Route whose long x-run is shifted sideways to `z_jog`, so it travels beside the
/// transistor rows instead of directly above other devices' vertical risers.
pub fn route_jog(a: Vec3, b: Vec3, y_level: f32, z_jog: f32) -> Vec<Vec3> {
    vec![
        a,
        [a[0], y_level, a[2]],
        [a[0], y_level, z_jog],
        [b[0], y_level, z_jog],
        [b[0], y_level, b[2]],
        b,
    ]
}

/// Z-then-X variant of `route` (the other bend order).
pub fn route_zx(a: Vec3, b: Vec3, y_level: f32) -> Vec<Vec3> {
    vec![a, [a[0], y_level, a[2]], [a[0], y_level, b[2]], [b[0], y_level, b[2]], b]
}

/// Spatial hash of wire centrelines so different nets keep `WIRE_CLEARANCE` apart.
#[derive(Default)]
pub struct Occupancy {
    cells: std::collections::HashMap<(i32, i32, i32), usize>,
    /// x positions at least WIRE_CLEARANCE away from every terminal column (vertical corridors).
    gap_x: Vec<f32>,
}

impl Occupancy {
    fn key(p: Vec3) -> (i32, i32, i32) {
        let c = WIRE_CLEARANCE;
        ((p[0] / c).floor() as i32, (p[1] / c).floor() as i32, (p[2] / c).floor() as i32)
    }

    fn sample(path: &[Vec3], mut f: impl FnMut(Vec3)) {
        for seg in path.windows(2) {
            let len = path_length(&[seg[0], seg[1]]);
            let n = ((len / (WIRE_CLEARANCE * 0.4)).ceil() as usize).max(1);
            for i in 0..=n {
                let t = i as f32 / n as f32;
                f([0, 1, 2].map(|k| seg[0][k] + (seg[1][k] - seg[0][k]) * t));
            }
        }
    }

    /// Register terminal x positions and derive free vertical corridors between them.
    pub fn set_columns(&mut self, terminals: &[Vec<Vec3>]) {
        let mut xs: Vec<f32> = terminals.iter().flatten().map(|p| p[0].round()).collect();
        xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
        xs.dedup();
        self.gap_x.clear();
        if let (Some(&lo), Some(&hi)) = (xs.first(), xs.last()) {
            self.gap_x.push(lo - 4.0 * WIRE_CLEARANCE);
            self.gap_x.push(hi + 4.0 * WIRE_CLEARANCE);
        }
        for w in xs.windows(2) {
            if w[1] - w[0] >= 2.0 * WIRE_CLEARANCE + 2.0 {
                self.gap_x.push((w[0] + w[1]) * 0.5);
            }
        }
    }

    /// Samples of `path` within clearance of a *different* net, stopping once above `limit`.
    fn conflicts(&self, path: &[Vec3], net: usize, limit: usize) -> usize {
        let mut bad = 0;
        for seg in path.windows(2) {
            let len = path_length(&[seg[0], seg[1]]);
            let n = ((len / (WIRE_CLEARANCE * 0.4)).ceil() as usize).max(1);
            for i in 0..=n {
                let t = i as f32 / n as f32;
                let p = [0, 1, 2].map(|k| seg[0][k] + (seg[1][k] - seg[0][k]) * t);
                let (kx, ky, kz) = Self::key(p);
                let mut hit = false;
                'n: for dx in -1..=1 {
                    for dy in -1..=1 {
                        for dz in -1..=1 {
                            if let Some(&o) = self.cells.get(&(kx + dx, ky + dy, kz + dz)) {
                                if o != net {
                                    hit = true;
                                    break 'n;
                                }
                            }
                        }
                    }
                }
                if hit {
                    bad += 1;
                    if bad > limit {
                        return bad;
                    }
                }
            }
        }
        bad
    }

    pub fn claim(&mut self, path: &[Vec3], net: usize) {
        let mut keys = Vec::new();
        Self::sample(path, |p| keys.push(Self::key(p)));
        for k in keys {
            self.cells.entry(k).or_insert(net);
        }
    }

    /// First conflict-free candidate (lane height x corridor x jogs); least-bad as a fallback.
    pub fn route_free(&self, a: Vec3, b: Vec3, base_y: f32, net: usize) -> Vec<Vec3> {
        // vertical corridors nearest to the span between the two terminals
        let mid = (a[0] + b[0]) * 0.5;
        let mut corridors: Vec<f32> = self.gap_x.clone();
        corridors.sort_by(|p, q| (p - mid).abs().partial_cmp(&(q - mid).abs()).unwrap());
        corridors.truncate(6);
        // x-runs travel in the gaps between transistor rows
        let offs: [f32; 4] = [0.5 * PITCH_Z, -0.5 * PITCH_Z, 1.5 * PITCH_Z, -1.5 * PITCH_Z];

        let mut fallback: Option<Vec<Vec3>> = None;
        for lane in 0..MAX_LANES {
            let y = base_y + WIRE_CLEARANCE * 1.2 * lane as f32;
            let mut cands: Vec<Vec<Vec3>> = vec![route(a, b, y), route_zx(a, b, y)];
            for &o in &offs {
                cands.push(route_jog(a, b, y, a[2] + o));
            }
            for &xc in &corridors {
                for &oa in &offs {
                    for &ob in &offs {
                        cands.push(vec![
                            a,
                            [a[0], y, a[2]],
                            [a[0], y, a[2] + oa],
                            [xc, y, a[2] + oa],
                            [xc, y, b[2] + ob],
                            [b[0], y, b[2] + ob],
                            [b[0], y, b[2]],
                            b,
                        ]);
                    }
                }
            }
            for path in cands {
                if self.conflicts(&path, net, 0) == 0 {
                    return path;
                }
                if fallback.is_none() {
                    fallback = Some(path);
                }
            }
        }
        fallback.unwrap()
    }
}

/// Copper wire along a polyline: fcc cells, `cross` x `cross` unit cells thick.
fn build_wire_atoms(atoms: &mut Vec<Atom>, path: &[Vec3], cross: u32, owner: u32) {
    let step = A_CU;
    for w in path.windows(2) {
        let (p, q) = (w[0], w[1]);
        let len = path_length(&[p, q]);
        if len < 1e-3 {
            continue;
        }
        let n = (len / step).ceil() as u32;
        let dir = [(q[0] - p[0]) / len, (q[1] - p[1]) / len, (q[2] - p[2]) / len];
        for i in 0..=n {
            let t = (i as f32 * step).min(len);
            let c = [p[0] + dir[0] * t, p[1] + dir[1] * t, p[2] + dir[2] * t];
            for a in 0..cross {
                for b in 0..cross {
                    // offset in the two axes perpendicular to the segment's dominant axis
                    let off = [a as f32 * step * 0.5, b as f32 * step * 0.5];
                    let pos = if dir[0].abs() > 0.5 {
                        [c[0], c[1] + off[0], c[2] + off[1]]
                    } else if dir[1].abs() > 0.5 {
                        [c[0] + off[0], c[1], c[2] + off[1]]
                    } else {
                        [c[0] + off[0], c[1] + off[1], c[2]]
                    };
                    atoms.push(Atom::new(pos, Element::Cu, layer::METAL, owner));
                }
            }
        }
    }
}

pub fn build_world(c: &Circuit, nl: &Netlist) -> World {
    let mut w = World::default();
    let scale = layout_scale(c, nl);

    // 1. tile each component's transistors on a grid anchored at its schematic position
    let mut per_comp_count = vec![0usize; c.components.len()];
    for (k, m) in nl.mos.iter().enumerate() {
        let slot = per_comp_count[m.owner];
        per_comp_count[m.owner] += 1;
        let total = nl.mos.iter().filter(|x| x.owner == m.owner).count();
        let cols = (total as f32).sqrt().ceil() as usize;
        let (row, col) = (slot / cols, slot % cols);
        let comp = &c.components[m.owner];
        let origin = [
            comp.x * scale + col as f32 * PITCH_X,
            0.0,
            comp.y * scale + row as f32 * PITCH_Z,
        ];
        let lay = build_mosfet(&mut w.atoms, k, m.kind, origin, k as u32);
        w.devices.push(lay);
    }

    // 1a. terminals of every transistor
    for (di, d) in w.devices.iter_mut().enumerate() {
        let m = &nl.mos[d.mos_index];
        let base = w.terminals.len();
        // Parked electrons live in the n+ diffusion of an NMOS, but in the copper contact above the
        // diffusion of a PMOS (its diffusion is p-type: the carriers there are holes).
        let contact = |r: &(Vec3, Vec3), top: f32| ([r.0[0], r.1[1] + 1.0, r.0[2]], [r.1[0], top, r.1[2]]);
        let (sreg, dreg) = if d.kind == MosKind::P {
            (contact(&d.source_region, d.term_s[1]), contact(&d.drain_region, d.term_d[1]))
        } else {
            (d.source_region, d.drain_region)
        };
        w.terminals.push(Terminal { net: m.g, pos: d.term_g, role: TermRole::Gate, dev: Some(di), region: d.gate_region });
        w.terminals.push(Terminal { net: m.s, pos: d.term_s, role: TermRole::Source, dev: Some(di), region: sreg });
        w.terminals.push(Terminal { net: m.d, pos: d.term_d, role: TermRole::Drain, dev: Some(di), region: dreg });
        d.t_g = base;
        d.t_s = base + 1;
        d.t_d = base + 2;
    }

    // 1b. one ghost box per schematic component (union of its transistors, padded)
    let mut ext: Vec<Option<(Vec3, Vec3)>> = vec![None; c.components.len()];
    for d in &w.devices {
        let owner = nl.mos[d.mos_index].owner;
        let lo = [d.origin[0], 0.0, d.origin[2]];
        let hi = [
            d.drain_region.1[0].max(d.gate_region.1[0]),
            d.term_g[1].max(d.term_s[1]),
            d.gate_region.1[2].max(d.drain_region.1[2]),
        ];
        ext[owner] = Some(match ext[owner] {
            None => (lo, hi),
            Some((l, h)) => ([l[0].min(lo[0]), l[1].min(lo[1]), l[2].min(lo[2])], [h[0].max(hi[0]), h[1].max(hi[1]), h[2].max(hi[2])]),
        });
    }
    const PAD: f32 = 8.0;
    // Ideal parts (battery, button, clock, LED, ground) get a small copper pad so the wires that
    // reach them in the schematic have something to connect to in 3D. Net of each pin:
    let nm = c.extract_nets();
    let mut pad_terms: Vec<(usize, Vec3)> = Vec::new();
    for (i, comp) in c.components.iter().enumerate() {
        let (min, max, has_atoms) = match ext[i] {
            Some((l, h)) => ([l[0] - PAD, l[1] - PAD, l[2] - PAD], [h[0] + PAD, h[1] + PAD, h[2] + PAD], true),
            None => {
                let o = [comp.x * scale, 0.0, comp.y * scale];
                let pad_o = [o[0] + 19.0, o[1], o[2] + 16.0];
                let (nx, ny, nz) = (6u32, 3u32, 5u32);
                w.atoms.extend(
                    fcc(pad_o, A_CU, nx, ny, nz)
                        .into_iter()
                        .map(|p| Atom::new(p, Element::Cu, layer::METAL, 0xFFE0 | (i as u32 & 0xF))),
                );
                let top = ny as f32 * A_CU + 1.5;
                let (cx, cz) = (pad_o[0] + nx as f32 * A_CU * 0.5, pad_o[2] + nz as f32 * A_CU * 0.5);
                let np = comp.kind.pin_count();
                for pin in 0..np {
                    let net = nl.schematic_net_to_net[nm.net_of(i, pin)];
                    pad_terms.push((net, [cx + (pin as f32 - 0.5 * (np as f32 - 1.0)) * 12.0, top, cz]));
                }
                (o, [o[0] + 60.0, o[1] + 30.0, o[2] + 50.0], false)
            }
        };
        w.comp_boxes.push(CompBox { comp: i, min, max, has_atoms });
    }

    // 2. interconnect: chain together every terminal on each net, ordered by x
    for (net, p) in pad_terms {
        let region = ([p[0] - 9.0, 0.0, p[2] - 8.0], [p[0] + 9.0, 10.0, p[2] + 8.0]);
        w.terminals.push(Terminal { net, pos: p, role: TermRole::Pad, dev: None, region });
    }
    let mut net_terms: Vec<Vec<usize>> = vec![vec![]; nl.net_count];
    for (id, t) in w.terminals.iter().enumerate() {
        net_terms[t.net].push(id);
    }
    for ids in net_terms.iter_mut() {
        ids.sort_by(|&a, &b| {
            let (pa, pb) = (w.terminals[a].pos, w.terminals[b].pos);
            pa[0].partial_cmp(&pb[0]).unwrap().then(pa[2].partial_cmp(&pb[2]).unwrap())
        });
    }
    let positions: Vec<Vec<Vec3>> = net_terms.iter().map(|ids| ids.iter().map(|&i| w.terminals[i].pos).collect()).collect();
    let base_y = w.devices.iter().map(|d| d.term_s[1]).fold(0.0f32, f32::max) + 20.0;
    let mut occ = Occupancy::default();
    occ.set_columns(&positions);
    // Reserve every terminal's vertical riser column up front, so a wire routed early can
    // never run straight over a terminal that another net still has to reach.
    let top = base_y + WIRE_CLEARANCE * 1.2 * MAX_LANES as f32;
    for (net, t) in positions.iter().enumerate() {
        for p in t {
            occ.claim(&[*p, [p[0], top, p[2]]], net);
        }
    }
    for (net, ids) in net_terms.iter().enumerate() {
        let cross = if net <= 1 { 1 } else { 2 }; // thin rails, thicker signal wires
        for (k, pair) in ids.windows(2).enumerate() {
            let (pa, pb) = (w.terminals[pair[0]].pos, w.terminals[pair[1]].pos);
            if path_length(&[pa, pb]) < 1e-3 {
                // coincident terminals: keep the link (so currents still chain) but draw nothing
                w.wires.push(WireLayout { net, path: vec![pa, pb], length: 0.0, a: pair[0], b: pair[1], chain: k });
                continue;
            }
            let path = occ.route_free(pa, pb, base_y, net);
            occ.claim(&path, net);
            build_wire_atoms(&mut w.atoms, &path, cross, 0xFFF0 + (net as u32 & 0xF));
            w.wires.push(WireLayout { net, length: path_length(&path), path, a: pair[0], b: pair[1], chain: k });
        }
    }
    w.net_terms = net_terms;

    // 3. bounds for camera framing
    let mut lo = [f32::MAX; 3];
    let mut hi = [f32::MIN; 3];
    for a in &w.atoms {
        for i in 0..3 {
            lo[i] = lo[i].min(a.pos[i]);
            hi[i] = hi[i].max(a.pos[i]);
        }
    }
    if w.atoms.is_empty() {
        lo = [0.; 3];
        hi = [1.; 3];
    }
    w.bounds_min = lo;
    w.bounds_max = hi;
    w
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::circuit::*;
    use crate::lower::lower;

    #[test]
    fn inverter_world_has_atoms_and_wires() {
        let c = Circuit {
            components: vec![Component { id: 0, kind: Kind::Not, x: 0.0, y: 0.0, param: 0.0 }],
            wires: vec![],
        };
        let nl = lower(&c);
        let w = build_world(&c, &nl);
        assert_eq!(w.devices.len(), 2);
        assert!(w.atoms.len() > 10_000, "{}", w.atoms.len());
        assert!(!w.wires.is_empty());
    }
}

#[cfg(test)]
mod routing_tests {
    use super::*;
    use crate::circuit::*;
    use crate::lower::lower;
    use std::collections::HashMap;

    /// Count 3D cells (2.5 Å) occupied by wire paths of two or more different nets.
    pub fn shorted_cells(w: &World) -> usize {
        let mut cells: HashMap<(i32, i32, i32), usize> = HashMap::new();
        let mut bad = std::collections::HashSet::new();
        for wl in &w.wires {
            for seg in wl.path.windows(2) {
                let len = path_length(&[seg[0], seg[1]]).max(1e-3);
                let n = (len / 1.0).ceil() as usize;
                for i in 0..=n {
                    let t = i as f32 / n as f32;
                    let p = [0, 1, 2].map(|k| seg[0][k] + (seg[1][k] - seg[0][k]) * t);
                    let key = ((p[0] / 2.5).floor() as i32, (p[1] / 2.5).floor() as i32, (p[2] / 2.5).floor() as i32);
                    match cells.get(&key) {
                        Some(&net) if net != wl.net => { bad.insert(key); }
                        None => { cells.insert(key, wl.net); }
                        _ => {}
                    }
                }
            }
        }
        bad.len()
    }

    fn comp(id: u32, kind: Kind, x: f32, y: f32) -> Component {
        Component { id, kind, x, y, param: if kind == Kind::Battery { 1.0 } else { 0.0 } }
    }

    #[test]
    fn different_nets_never_share_space() {
        // a counter-like cluster: DFF + XOR + NAND, all connected to each other
        let c = Circuit {
            components: vec![
                comp(0, Kind::Battery, 0.0, 0.0), comp(1, Kind::DFlipFlop, 4.0, 0.0),
                comp(2, Kind::Xor, 8.0, 0.0), comp(3, Kind::Nand, 12.0, 2.0), comp(4, Kind::Not, 4.0, 5.0),
            ],
            wires: vec![
                Wire { a: PinRef { comp: 1, pin: 2 }, b: PinRef { comp: 2, pin: 0 } },
                Wire { a: PinRef { comp: 2, pin: 2 }, b: PinRef { comp: 3, pin: 0 } },
                Wire { a: PinRef { comp: 3, pin: 2 }, b: PinRef { comp: 4, pin: 0 } },
                Wire { a: PinRef { comp: 4, pin: 1 }, b: PinRef { comp: 1, pin: 0 } },
            ],
        };
        let nl = lower(&c);
        let w = build_world(&c, &nl);
        let bad = shorted_cells(&w);
        assert_eq!(bad, 0, "{bad} cells are shared by different nets ({} wires)", w.wires.len());
    }
}

#[cfg(test)]
mod box_tests {
    use super::*;
    use crate::circuit::*;
    use crate::lower::lower;

    #[test]
    fn every_transistor_atom_is_inside_its_component_box() {
        let comp = |id, kind, x: f32, y: f32| Component { id, kind, x, y, param: 0.0 };
        let c = Circuit {
            components: vec![comp(0, Kind::Battery, 0.0, 0.0), comp(1, Kind::Nand, 3.0, 0.0), comp(2, Kind::DFlipFlop, 6.0, 2.0), comp(3, Kind::Led, 9.0, 0.0)],
            wires: vec![],
        };
        let nl = lower(&c);
        let w = build_world(&c, &nl);
        assert_eq!(w.comp_boxes.len(), c.components.len());
        assert!(!w.comp_boxes[0].has_atoms && w.comp_boxes[1].has_atoms && w.comp_boxes[2].has_atoms && !w.comp_boxes[3].has_atoms);
        let mut checked = 0;
        for a in &w.atoms {
            let owner = a.packed >> 16;
            if owner >= 0xFFE0 { continue; } // source pads + interconnect
            let b = &w.comp_boxes[nl.mos[owner as usize].owner];
            assert!((0..3).all(|k| a.pos[k] >= b.min[k] && a.pos[k] <= b.max[k]), "atom {:?} outside box of comp {}", a.pos, b.comp);
            checked += 1;
        }
        assert!(checked > 100_000);
    }
}

#[cfg(test)]
mod layout_tests {
    use super::*;
    use crate::circuit::*;
    use crate::lower::lower;

    fn comp(id: u32, kind: Kind, x: f32, y: f32) -> Component {
        Component { id, kind, x, y, param: if kind == Kind::Battery { 1.0 } else { 0.0 } }
    }
    fn wire(a: u32, ap: u8, b: u32, bp: u8) -> Wire {
        Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } }
    }
    fn inside(b: &CompBox, p: Vec3) -> bool {
        (0..3).all(|k| p[k] >= b.min[k] - 1.0 && p[k] <= b.max[k] + 1.0)
    }

    /// The demo circuit from the editor: battery, button -> NOT -> LED.
    fn demo() -> Circuit {
        Circuit {
            components: vec![comp(1, Kind::Battery, 2.0, 2.0), comp(2, Kind::Button, 2.0, 8.0), comp(3, Kind::Not, 8.0, 8.0), comp(4, Kind::Led, 14.0, 8.0)],
            wires: vec![wire(2, 0, 3, 0), wire(3, 1, 4, 0)],
        }
    }

    #[test]
    fn layout_is_compact() {
        let c = demo();
        let nl = lower(&c);
        let w = build_world(&c, &nl);
        let span = (0..3).map(|k| w.bounds_max[k] - w.bounds_min[k]).fold(0.0f32, f32::max);
        // the old layout put these parts ~14,000 A apart
        assert!(span < 2500.0, "layout spans {span} A");
    }

    #[test]
    fn component_boxes_never_overlap() {
        let c = Circuit {
            components: vec![
                comp(0, Kind::Battery, 0.0, 0.0), comp(1, Kind::Nand, 4.0, 0.0), comp(2, Kind::DFlipFlop, 8.0, 0.0),
                comp(3, Kind::Xor, 4.0, 4.0), comp(4, Kind::Led, 12.0, 0.0), comp(5, Kind::DFlipFlop, 8.0, 5.0),
            ],
            wires: vec![],
        };
        let w = build_world(&c, &lower(&c));
        for i in 0..w.comp_boxes.len() {
            for j in i + 1..w.comp_boxes.len() {
                let (a, b) = (&w.comp_boxes[i], &w.comp_boxes[j]);
                let overlap = a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[2] < b.max[2] && b.min[2] < a.max[2];
                assert!(!overlap, "boxes of components {i} and {j} overlap");
            }
        }
    }

    #[test]
    fn wires_reach_button_and_led_pads() {
        let c = demo();
        let nl = lower(&c);
        let nm = c.extract_nets();
        let w = build_world(&c, &nl);
        let (btn, not, led) = (&w.comp_boxes[1], &w.comp_boxes[2], &w.comp_boxes[3]);
        assert!(!btn.has_atoms && not.has_atoms && !led.has_atoms);

        let touches = |net: usize, a: &CompBox, b: &CompBox| {
            w.wires.iter().filter(|wl| wl.net == net).any(|wl| {
                let (p, q) = (wl.path[0], *wl.path.last().unwrap());
                (inside(a, p) && inside(b, q)) || (inside(b, p) && inside(a, q))
            })
        };
        let net_btn = nl.schematic_net_to_net[nm.net_of(1, 0)];
        let net_led = nl.schematic_net_to_net[nm.net_of(3, 0)];
        assert!(touches(net_btn, btn, not), "no wire runs from the button pad to the NOT gate");
        assert!(touches(net_led, not, led), "no wire runs from the NOT gate to the LED pad");
        // the battery pad is wired to the supply rails
        let bat = &w.comp_boxes[0];
        assert!(w.wires.iter().any(|wl| (wl.net == VDD_NET || wl.net == GND_NET) && (inside(bat, wl.path[0]) || inside(bat, *wl.path.last().unwrap()))),
            "battery pad is not wired to a rail");
        // and the pads themselves exist as atoms
        assert!(w.atoms.iter().any(|a| (a.packed >> 16) >= 0xFFE0 && (a.packed >> 16) < 0xFFF0 && inside(btn, a.pos)));
    }

    const GND_NET: usize = 0;
    const VDD_NET: usize = 1;
}
