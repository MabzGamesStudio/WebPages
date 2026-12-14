//! cargo run --release --example stats   — atom counts and sim speed per circuit.
use atomsim::circuit::*;
use atomsim::sim::Sim;
use std::time::Instant;

fn comp(id: u32, kind: Kind, x: f32) -> Component {
    Component { id, kind, x, y: 0.0, param: if kind == Kind::Battery { 1.0 } else { 0.0 } }
}

fn main() {
    for (name, kind) in [("inverter", Kind::Not), ("nand", Kind::Nand), ("xor", Kind::Xor), ("d-latch", Kind::DLatch), ("d-flip-flop", Kind::DFlipFlop)] {
        let c = Circuit { components: vec![comp(0, Kind::Battery, -4.0), comp(1, kind, 0.0)], wires: vec![] };
        let t = Instant::now();
        let mut s = Sim::new(c).unwrap();
        let build = t.elapsed();
        let t = Instant::now();
        s.step_forward(20_000);
        let per = t.elapsed().as_secs_f64() / 20_000.0;
        let t = Instant::now();
        s.seek(10_000);
        let seek = t.elapsed();
        println!(
            "{name:12} {:>3} transistors {:>9} atoms {:>6} carriers | build {:>6.1?} | {:>6.2} us/tick ({:>8.0} ticks/s) | rewind 10k ticks {:?}",
            s.elec.nl.mos.len(), s.world.atoms.len(), s.carriers.len(), build, per * 1e6, 1.0 / per, seek
        );
    }
}
