//! Element table, GPU-friendly atom records and crystal lattice generators.
//! All lengths are in angstroms (Å).

pub type Vec3 = [f32; 3];

// ---------------------------------------------------------------- elements

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Element {
    Si = 0,
    O = 1,
    B = 2,
    P = 3,
    As = 4,
    Al = 5,
    Cu = 6,
    W = 7,
    N = 8,
}

pub const ELEMENT_COUNT: usize = 9;

pub struct ElementInfo {
    pub symbol: &'static str,
    pub z: u8,
    pub mass_amu: f32,
    /// Radius used when drawing (scaled down from van der Waals so lattices stay readable).
    pub draw_radius: f32,
    /// CPK-ish colour.
    pub rgb: [f32; 3],
}

pub const ELEMENTS: [ElementInfo; ELEMENT_COUNT] = [
    ElementInfo { symbol: "Si", z: 14, mass_amu: 28.086, draw_radius: 1.10, rgb: [0.55, 0.60, 0.72] },
    ElementInfo { symbol: "O",  z: 8,  mass_amu: 15.999, draw_radius: 0.65, rgb: [0.90, 0.20, 0.18] },
    ElementInfo { symbol: "B",  z: 5,  mass_amu: 10.81,  draw_radius: 0.90, rgb: [1.00, 0.71, 0.71] },
    ElementInfo { symbol: "P",  z: 15, mass_amu: 30.974, draw_radius: 1.15, rgb: [1.00, 0.50, 0.00] },
    ElementInfo { symbol: "As", z: 33, mass_amu: 74.922, draw_radius: 1.20, rgb: [0.74, 0.50, 0.89] },
    ElementInfo { symbol: "Al", z: 13, mass_amu: 26.982, draw_radius: 1.30, rgb: [0.75, 0.65, 0.65] },
    ElementInfo { symbol: "Cu", z: 29, mass_amu: 63.546, draw_radius: 1.15, rgb: [0.78, 0.50, 0.20] },
    ElementInfo { symbol: "W",  z: 74, mass_amu: 183.84, draw_radius: 1.25, rgb: [0.13, 0.58, 0.85] },
    ElementInfo { symbol: "N",  z: 7,  mass_amu: 14.007, draw_radius: 0.70, rgb: [0.19, 0.31, 0.97] },
];

impl Element {
    pub fn info(self) -> &'static ElementInfo {
        &ELEMENTS[self as usize]
    }
    /// RMS thermal displacement (Å) at temperature `t_kelvin` — crude
    /// Debye-like scaling: sigma ~ sqrt(T / m). Calibrated so Si at 300 K ~ 0.075 Å.
    pub fn thermal_sigma(self, t_kelvin: f32) -> f32 {
        thermal_sigma_for_mass(self.info().mass_amu, t_kelvin)
    }
}

pub fn thermal_sigma_for_mass(mass_amu: f32, t_kelvin: f32) -> f32 {
    0.075 * ((t_kelvin / 300.0) * (28.086 / mass_amu)).sqrt()
}

// ------------------------------------------------------------- layer flags

/// Bit flags used for show/hide. Stored per atom and per carrier.
pub mod layer {
    pub const SUBSTRATE: u32 = 1 << 0; // undoped / lightly doped silicon
    pub const DOPANT: u32 = 1 << 1; // B, P, As substitutionals
    pub const OXIDE: u32 = 1 << 2; // SiO2 (+ nitride)
    pub const GATE: u32 = 1 << 3; // gate electrode metal
    pub const METAL: u32 = 1 << 4; // contacts + interconnect
    pub const ELECTRON: u32 = 1 << 5;
    pub const HOLE: u32 = 1 << 6;
    pub const ALL: u32 = 0x7F;
}

// ------------------------------------------------------------- atom record

/// 16 bytes, uploaded as-is to a GPU storage buffer.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Atom {
    pub pos: Vec3,
    /// bits 0..8 element index | 8..16 layer bit index | 16..32 owner (transistor / wire id)
    pub packed: u32,
}

impl Atom {
    pub fn new(pos: Vec3, el: Element, layer_flag: u32, owner: u32) -> Self {
        let layer_idx = layer_flag.trailing_zeros();
        Atom { pos, packed: (el as u32) | (layer_idx << 8) | ((owner & 0xFFFF) << 16) }
    }
}

// ---------------------------------------------------------- deterministic rng

/// Counter-based hash (SplitMix64 finaliser). Stateless => perfect for rewind.
pub fn hash64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^ (x >> 31)
}

/// Uniform [0,1) from a key.
pub fn unit(key: u64) -> f32 {
    (hash64(key) >> 40) as f32 / (1u64 << 24) as f32
}

// -------------------------------------------------------- lattice generators

pub const A_SI: f32 = 5.431; // diamond cubic
pub const A_CU: f32 = 3.615; // fcc
pub const A_W: f32 = 3.165; // bcc
pub const A_SIO2: f32 = 7.16; // beta-cristobalite (idealised stand-in for amorphous oxide)

const FCC: [Vec3; 4] = [[0., 0., 0.], [0., 0.5, 0.5], [0.5, 0., 0.5], [0.5, 0.5, 0.]];

fn cells(nx: u32, ny: u32, nz: u32) -> impl Iterator<Item = (u32, u32, u32)> {
    (0..nx).flat_map(move |i| (0..ny).flat_map(move |j| (0..nz).map(move |k| (i, j, k))))
}

fn at(o: Vec3, a: f32, c: (u32, u32, u32), f: Vec3) -> Vec3 {
    [o[0] + a * (c.0 as f32 + f[0]), o[1] + a * (c.1 as f32 + f[1]), o[2] + a * (c.2 as f32 + f[2])]
}

/// Diamond cubic: fcc + fcc shifted by (1/4,1/4,1/4). 8 atoms / cell. Returns (pos, on_sublattice_B).
pub fn diamond(o: Vec3, a: f32, nx: u32, ny: u32, nz: u32) -> Vec<Vec3> {
    let mut v = Vec::with_capacity((nx * ny * nz * 8) as usize);
    for c in cells(nx, ny, nz) {
        for f in FCC {
            v.push(at(o, a, c, f));
            v.push(at(o, a, c, [f[0] + 0.25, f[1] + 0.25, f[2] + 0.25]));
        }
    }
    v
}

pub fn fcc(o: Vec3, a: f32, nx: u32, ny: u32, nz: u32) -> Vec<Vec3> {
    let mut v = Vec::with_capacity((nx * ny * nz * 4) as usize);
    for c in cells(nx, ny, nz) {
        for f in FCC {
            v.push(at(o, a, c, f));
        }
    }
    v
}

pub fn bcc(o: Vec3, a: f32, nx: u32, ny: u32, nz: u32) -> Vec<Vec3> {
    let mut v = Vec::with_capacity((nx * ny * nz * 2) as usize);
    for c in cells(nx, ny, nz) {
        v.push(at(o, a, c, [0., 0., 0.]));
        v.push(at(o, a, c, [0.5, 0.5, 0.5]));
    }
    v
}

/// Beta-cristobalite SiO2: Si on a diamond lattice, O at the midpoint of every Si-Si bond.
/// Returns (silicon positions, oxygen positions).
pub fn cristobalite(o: Vec3, a: f32, nx: u32, ny: u32, nz: u32) -> (Vec<Vec3>, Vec<Vec3>) {
    const BONDS: [Vec3; 4] = [[1., 1., 1.], [1., -1., -1.], [-1., 1., -1.], [-1., -1., 1.]];
    let mut si = Vec::new();
    let mut ox = Vec::new();
    for c in cells(nx, ny, nz) {
        for f in FCC {
            si.push(at(o, a, c, f));
            si.push(at(o, a, c, [f[0] + 0.25, f[1] + 0.25, f[2] + 0.25]));
            for b in BONDS {
                // midpoint of the A-site atom and its B neighbour = A + b/8
                ox.push(at(o, a, c, [f[0] + b[0] * 0.125, f[1] + b[1] * 0.125, f[2] + b[2] * 0.125]));
            }
        }
    }
    (si, ox)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atom_is_16_bytes() {
        assert_eq!(std::mem::size_of::<Atom>(), 16);
    }

    #[test]
    fn lattice_counts() {
        assert_eq!(diamond([0.; 3], A_SI, 2, 2, 2).len(), 64);
        assert_eq!(fcc([0.; 3], A_CU, 3, 3, 3).len(), 108);
        assert_eq!(bcc([0.; 3], A_W, 2, 2, 2).len(), 16);
        let (si, o) = cristobalite([0.; 3], A_SIO2, 1, 1, 1);
        assert_eq!((si.len(), o.len()), (8, 16)); // SiO2 stoichiometry: 1 Si : 2 O
    }

    #[test]
    fn si_nearest_neighbour_distance() {
        // Si-Si bond = a*sqrt(3)/4 = 2.352 Å
        let v = diamond([0.; 3], A_SI, 1, 1, 1);
        let d = |p: Vec3, q: Vec3| ((p[0] - q[0]).powi(2) + (p[1] - q[1]).powi(2) + (p[2] - q[2]).powi(2)).sqrt();
        let best = v.iter().skip(1).map(|&q| d(v[0], q)).fold(f32::MAX, f32::min);
        assert!((best - 2.352).abs() < 0.01, "{best}");
    }
}
