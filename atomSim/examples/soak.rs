//! cargo run --release --example soak — does simulation speed degrade over a long run?
use atomsim::circuit::*;
use atomsim::sim::Sim;
use std::time::Instant;
fn c(id: u32, kind: Kind, x: f32, y: f32, p: f32) -> Component { Component { id, kind, x, y, param: p } }
fn w(a: u32, ap: u8, b: u32, bp: u8) -> Wire { Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } } }
fn main() {
    // toggle flip-flop on a 1 GHz clock (active) and an idle inverter (button never pressed)
    let active = Circuit {
        components: vec![c(0, Kind::Battery, 0., 0., 1.), c(1, Kind::Clock, 0., 4., 1e9), c(2, Kind::DFlipFlop, 6., 2., 0.), c(3, Kind::Led, 12., 2., 0.)],
        wires: vec![w(1, 0, 2, 1), w(2, 3, 2, 0), w(2, 2, 3, 0)],
    };
    let idle = Circuit {
        components: vec![c(0, Kind::Battery, 0., 0., 1.), c(1, Kind::Button, 0., 4., 0.), c(2, Kind::Not, 6., 4., 0.), c(3, Kind::Led, 12., 4., 0.)],
        wires: vec![w(1, 0, 2, 0), w(2, 1, 3, 0)],
    };
    for (name, circ) in [("active DFF", active), ("idle inverter", idle)] {
        let mut s = Sim::new(circ).unwrap();
        print!("{name:14} us/tick per 100k-tick block:");
        for _ in 0..8 {
            let t = Instant::now();
            s.step_forward(100_000);
            print!(" {:.2}", t.elapsed().as_secs_f64() * 1e6 / 100_000.0);
        }
        let keys = s.history.keys.len();
        println!(" | keyframes kept: {keys} (window {} ticks)", s.history.window);
    }
    // reverse playback cost as history gets thinned: frame() at -200 ticks/frame
    let circ = Circuit { components: vec![c(0, Kind::Battery, 0., 0., 1.), c(1, Kind::Clock, 0., 4., 1e9), c(2, Kind::DFlipFlop, 6., 2., 0.)], wires: vec![w(1, 0, 2, 1)] };
    let mut s = Sim::new(circ).unwrap();
    for &total in &[20_000u64, 400_000, 1_200_000] {
        let more = total - s.tick;
        s.step_forward(more);
        s.speed = -12_000.0; s.playing = true; s.max_ticks_per_frame = 200;
        let t = Instant::now();
        for _ in 0..30 { s.frame(1.0 / 60.0); }
        let per_frame = t.elapsed().as_secs_f64() * 1e3 / 30.0;
        println!("history {:>9} ticks, {:>4} keyframes: reverse play {:.2} ms/frame", total, s.history.keys.len(), per_frame);
        s.seek(total); s.playing = false;
    }
}
