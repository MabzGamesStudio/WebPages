//! Lowers the schematic (gates, latches, flip-flops...) into a flat CMOS
//! transistor netlist. Everything downstream (electrical solver, atom
//! builder) only ever sees transistors, sources and nets.

use crate::circuit::{Circuit, Kind};

pub const GND: usize = 0;
pub const VDD: usize = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MosKind {
    N,
    P,
}

#[derive(Clone, Copy, Debug)]
pub struct Mos {
    pub kind: MosKind,
    pub g: usize,
    pub d: usize,
    pub s: usize,
    /// Index into `Circuit::components` that this transistor belongs to.
    pub owner: usize,
}

#[derive(Clone, Copy, Debug)]
pub enum SourceKind {
    Dc(f32),
    Clock { hz: f32 },
    /// Reads `inputs[comp_index]` (0.0 / 1.0) at run time.
    Button { comp_index: usize },
}

#[derive(Clone, Copy, Debug)]
pub struct Source {
    pub net: usize,
    pub kind: SourceKind,
    pub owner: usize,
}

#[derive(Clone, Debug, Default)]
pub struct Netlist {
    pub net_count: usize,
    pub vdd_volts: f32,
    pub mos: Vec<Mos>,
    pub sources: Vec<Source>,
    pub leds: Vec<(usize, usize)>, // (net, owner)
    /// Map from schematic net (0..n) to netlist net, for the UI to colour wires.
    pub schematic_net_to_net: Vec<usize>,
}

struct Lower {
    nl: Netlist,
    alias: Vec<usize>,
}

impl Lower {
    fn new_net(&mut self) -> usize {
        let n = self.nl.net_count;
        self.nl.net_count += 1;
        self.alias.push(n);
        n
    }
    fn find(&mut self, mut x: usize) -> usize {
        while self.alias[x] != x {
            self.alias[x] = self.alias[self.alias[x]];
            x = self.alias[x];
        }
        x
    }
    fn merge(&mut self, a: usize, b: usize) {
        let (ra, rb) = (self.find(a), self.find(b));
        if ra != rb {
            // keep the rail as root so GND/VDD identities survive
            let (keep, drop) = if ra <= 1 { (ra, rb) } else { (rb, ra) };
            self.alias[drop] = keep;
        }
    }
    fn mos(&mut self, kind: MosKind, g: usize, d: usize, s: usize, owner: usize) {
        self.nl.mos.push(Mos { kind, g, d, s, owner });
    }
    fn inv(&mut self, a: usize, out: usize, o: usize) {
        self.mos(MosKind::P, a, out, VDD, o);
        self.mos(MosKind::N, a, out, GND, o);
    }
    fn nand(&mut self, a: usize, b: usize, out: usize, o: usize) {
        let mid = self.new_net();
        self.mos(MosKind::P, a, out, VDD, o);
        self.mos(MosKind::P, b, out, VDD, o);
        self.mos(MosKind::N, a, out, mid, o);
        self.mos(MosKind::N, b, mid, GND, o);
    }
    fn nor(&mut self, a: usize, b: usize, out: usize, o: usize) {
        let mid = self.new_net();
        self.mos(MosKind::P, a, mid, VDD, o);
        self.mos(MosKind::P, b, out, mid, o);
        self.mos(MosKind::N, a, out, GND, o);
        self.mos(MosKind::N, b, out, GND, o);
    }
    fn xor(&mut self, a: usize, b: usize, out: usize, o: usize) {
        let (n1, n2, n3) = (self.new_net(), self.new_net(), self.new_net());
        self.nand(a, b, n1, o);
        self.nand(a, n1, n2, o);
        self.nand(b, n1, n3, o);
        self.nand(n2, n3, out, o);
    }
    /// Gated D latch from NANDs. Returns nothing; q / qb are caller supplied nets.
    fn d_latch(&mut self, d: usize, en: usize, q: usize, qb: usize, o: usize) {
        let (nd, ns, nr) = (self.new_net(), self.new_net(), self.new_net());
        self.inv(d, nd, o);
        self.nand(d, en, ns, o);
        self.nand(nd, en, nr, o);
        self.nand(ns, qb, q, o);
        self.nand(nr, q, qb, o);
    }
}

pub fn lower(c: &Circuit) -> Netlist {
    let nets = c.extract_nets();
    let mut lw = Lower { nl: Netlist::default(), alias: vec![] };
    lw.new_net(); // GND
    lw.new_net(); // VDD
    lw.nl.vdd_volts = 1.0;
    // schematic nets -> netlist nets
    let base: Vec<usize> = (0..nets.net_count).map(|_| lw.new_net()).collect();
    let pin = |i: usize, p: usize| base[nets.net_of(i, p)];

    for (i, comp) in c.components.iter().enumerate() {
        match comp.kind {
            Kind::Battery => {
                lw.nl.vdd_volts = if comp.param > 0.0 { comp.param } else { 1.0 };
                let (p, n) = (pin(i, 0), pin(i, 1));
                lw.merge(p, VDD);
                lw.merge(n, GND);
            }
            Kind::Ground => lw.merge(pin(i, 0), GND),
            Kind::Clock => {
                let hz = if comp.param > 0.0 { comp.param } else { 1.0e9 };
                lw.nl.sources.push(Source { net: pin(i, 0), kind: SourceKind::Clock { hz }, owner: i });
            }
            Kind::Button => {
                lw.nl.sources.push(Source { net: pin(i, 0), kind: SourceKind::Button { comp_index: i }, owner: i });
            }
            Kind::Led => lw.nl.leds.push((pin(i, 0), i)),
            Kind::Not => lw.inv(pin(i, 0), pin(i, 1), i),
            Kind::Nand => lw.nand(pin(i, 0), pin(i, 1), pin(i, 2), i),
            Kind::Nor => lw.nor(pin(i, 0), pin(i, 1), pin(i, 2), i),
            Kind::And => {
                let m = lw.new_net();
                lw.nand(pin(i, 0), pin(i, 1), m, i);
                lw.inv(m, pin(i, 2), i);
            }
            Kind::Or => {
                let m = lw.new_net();
                lw.nor(pin(i, 0), pin(i, 1), m, i);
                lw.inv(m, pin(i, 2), i);
            }
            Kind::Xor => lw.xor(pin(i, 0), pin(i, 1), pin(i, 2), i),
            Kind::Xnor => {
                let m = lw.new_net();
                lw.xor(pin(i, 0), pin(i, 1), m, i);
                lw.inv(m, pin(i, 2), i);
            }
            Kind::SrLatch => {
                // cross-coupled NOR: Q = NOR(R, Q'), Q' = NOR(S, Q)
                lw.nor(pin(i, 1), pin(i, 3), pin(i, 2), i);
                lw.nor(pin(i, 0), pin(i, 2), pin(i, 3), i);
            }
            Kind::DLatch => lw.d_latch(pin(i, 0), pin(i, 1), pin(i, 2), pin(i, 3), i),
            Kind::DFlipFlop => {
                // master (transparent when CLK low) -> slave (transparent when CLK high)
                let (nclk, mq, mqb) = (lw.new_net(), lw.new_net(), lw.new_net());
                lw.inv(pin(i, 1), nclk, i);
                lw.d_latch(pin(i, 0), nclk, mq, mqb, i);
                lw.d_latch(mq, pin(i, 1), pin(i, 2), pin(i, 3), i);
            }
            Kind::Nmos => lw.mos(MosKind::N, pin(i, 0), pin(i, 1), pin(i, 2), i),
            Kind::Pmos => lw.mos(MosKind::P, pin(i, 0), pin(i, 1), pin(i, 2), i),
        }
    }

    // resolve aliases, then compact net ids (GND=0, VDD=1 preserved)
    let total = lw.nl.net_count;
    let mut remap = vec![usize::MAX; total];
    let mut n = 0usize;
    for i in 0..total {
        let r = lw.find(i);
        if remap[r] == usize::MAX {
            remap[r] = n;
            n += 1;
        }
    }
    let map = |lw: &mut Lower, x: usize| {
        let r = lw.find(x);
        remap[r]
    };
    let mut out = std::mem::take(&mut lw.nl);
    for m in out.mos.iter_mut() {
        m.g = map(&mut lw, m.g);
        m.d = map(&mut lw, m.d);
        m.s = map(&mut lw, m.s);
    }
    for s in out.sources.iter_mut() {
        s.net = map(&mut lw, s.net);
    }
    for l in out.leds.iter_mut() {
        l.0 = map(&mut lw, l.0);
    }
    out.schematic_net_to_net = base.iter().map(|&b| map(&mut lw, b)).collect();
    out.net_count = n;
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::circuit::*;

    fn comp(id: u32, kind: Kind) -> Component {
        Component { id, kind, x: id as f32 * 4.0, y: 0.0, param: 0.0 }
    }

    #[test]
    fn inverter_is_two_transistors() {
        let c = Circuit {
            components: vec![comp(0, Kind::Not)],
            wires: vec![],
        };
        let nl = lower(&c);
        assert_eq!(nl.mos.len(), 2);
    }

    #[test]
    fn dff_transistor_budget() {
        let c = Circuit { components: vec![comp(0, Kind::DFlipFlop)], wires: vec![] };
        // inv(2) + 2 * (inv(2) + 4 nand(4)) = 2 + 2*(2+16) = 38
        assert_eq!(lower(&c).mos.len(), 38);
    }

    #[test]
    fn battery_merges_rails() {
        let c = Circuit {
            components: vec![comp(0, Kind::Battery), comp(1, Kind::Not)],
            wires: vec![Wire {
                a: PinRef { comp: 0, pin: 0 },
                b: PinRef { comp: 1, pin: 1 },
            }],
        };
        let nl = lower(&c);
        // inverter output is now wired to VDD
        assert!(nl.mos.iter().any(|m| m.d == VDD));
    }
}
