//! Behavioural tests for sequential circuits through the full lower -> solve path.
use atomsim::circuit::*;
use atomsim::electrical::Electrical;
use atomsim::lower::lower;

fn comp(id: u32, kind: Kind, param: f32) -> Component {
    Component { id, kind, x: id as f32 * 4.0, y: 0.0, param }
}
fn w(a: u32, ap: u8, b: u32, bp: u8) -> Wire {
    Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } }
}

struct Rig {
    e: Electrical,
    st: atomsim::electrical::ElectricalState,
    nets: Vec<usize>, // netlist net for each LED
}

fn rig(c: &Circuit) -> Rig {
    let nl = lower(c);
    let nets = nl.leds.iter().map(|l| l.0).collect();
    let (e, st) = Electrical::new(nl, c.components.len());
    Rig { e, st, nets }
}
fn run(r: &mut Rig, ticks: usize) {
    for _ in 0..ticks {
        r.e.tick(&mut r.st);
    }
}
fn level(r: &Rig, led: usize) -> bool {
    let v = r.st.v[r.nets[led]];
    assert!(v < 0.2 || v > 0.8, "output not at a rail: {v}");
    v > 0.5
}

#[test]
fn sr_latch_sets_resets_and_holds() {
    // comps: 0 bat, 1 S btn, 2 R btn, 3 SR, 4 led Q, 5 led Q'
    let c = Circuit {
        components: vec![
            comp(0, Kind::Battery, 1.0), comp(1, Kind::Button, 0.0), comp(2, Kind::Button, 0.0),
            comp(3, Kind::SrLatch, 0.0), comp(4, Kind::Led, 0.0), comp(5, Kind::Led, 0.0),
        ],
        wires: vec![w(1, 0, 3, 0), w(2, 0, 3, 1), w(3, 2, 4, 0), w(3, 3, 5, 0)],
    };
    let mut r = rig(&c);
    r.e.inputs[1] = 1.0; run(&mut r, 400);          // set
    assert!(level(&r, 0) && !level(&r, 1));
    r.e.inputs[1] = 0.0; run(&mut r, 400);          // hold
    assert!(level(&r, 0) && !level(&r, 1), "must hold Q=1");
    r.e.inputs[2] = 1.0; run(&mut r, 400);          // reset
    assert!(!level(&r, 0) && level(&r, 1));
    r.e.inputs[2] = 0.0; run(&mut r, 400);          // hold
    assert!(!level(&r, 0) && level(&r, 1), "must hold Q=0");
}

#[test]
fn d_latch_is_transparent_then_holds() {
    // comps: 0 bat, 1 D btn, 2 EN btn, 3 DLatch, 4 led Q
    let c = Circuit {
        components: vec![
            comp(0, Kind::Battery, 1.0), comp(1, Kind::Button, 0.0), comp(2, Kind::Button, 0.0),
            comp(3, Kind::DLatch, 0.0), comp(4, Kind::Led, 0.0),
        ],
        wires: vec![w(1, 0, 3, 0), w(2, 0, 3, 1), w(3, 2, 4, 0)],
    };
    let mut r = rig(&c);
    r.e.inputs[2] = 1.0; r.e.inputs[1] = 1.0; run(&mut r, 600);
    assert!(level(&r, 0), "transparent: Q follows D=1");
    r.e.inputs[2] = 0.0; run(&mut r, 300);
    r.e.inputs[1] = 0.0; run(&mut r, 600);
    assert!(level(&r, 0), "opaque: Q must hold 1 while D=0");
    r.e.inputs[2] = 1.0; run(&mut r, 600);
    assert!(!level(&r, 0), "transparent again: Q follows D=0");
}

#[test]
fn d_flip_flop_captures_on_rising_edge() {
    // comps: 0 bat, 1 D btn, 2 CLK btn (manual clock), 3 DFF, 4 led Q
    let c = Circuit {
        components: vec![
            comp(0, Kind::Battery, 1.0), comp(1, Kind::Button, 0.0), comp(2, Kind::Button, 0.0),
            comp(3, Kind::DFlipFlop, 0.0), comp(4, Kind::Led, 0.0),
        ],
        wires: vec![w(1, 0, 3, 0), w(2, 0, 3, 1), w(3, 2, 4, 0)],
    };
    let mut r = rig(&c);
    r.e.inputs[1] = 1.0; run(&mut r, 600);          // D=1 while CLK low: Q must NOT change yet
    r.e.inputs[2] = 1.0; run(&mut r, 600);          // rising edge captures D=1
    assert!(level(&r, 0), "Q=1 after rising edge");
    r.e.inputs[1] = 0.0; run(&mut r, 600);          // D changes while CLK high: ignored
    assert!(level(&r, 0), "Q must ignore D while CLK high");
    r.e.inputs[2] = 0.0; run(&mut r, 600);          // falling edge: still no capture
    assert!(level(&r, 0), "Q must hold on falling edge");
    r.e.inputs[2] = 1.0; run(&mut r, 600);          // next rising edge captures D=0
    assert!(!level(&r, 0), "Q=0 after second rising edge");
}

#[test]
fn clocked_toggle_flip_flop_divides_by_two() {
    // DFF with Q' fed back to D, driven by a clock source => Q toggles once per clock period.
    // 2 GHz is comfortably inside this device model's speed limit (it keeps up to ~3 GHz;
    // at 5 GHz the flip-flop physically cannot switch fast enough and drops edges).
    // comps: 0 bat, 1 clock 2 GHz (500 ps period), 2 DFF, 3 led Q
    let c = Circuit {
        components: vec![
            comp(0, Kind::Battery, 1.0), comp(1, Kind::Clock, 2.0e9),
            comp(2, Kind::DFlipFlop, 0.0), comp(3, Kind::Led, 0.0),
        ],
        wires: vec![w(1, 0, 2, 1), w(2, 3, 2, 0), w(2, 2, 3, 0)],
    };
    let mut r = rig(&c);
    run(&mut r, 100);
    let mut edges = 0;
    let mut last = r.st.v[r.nets[0]] > 0.5;
    for _ in 0..4000 {
        r.e.tick(&mut r.st);
        let now = r.st.v[r.nets[0]] > 0.5;
        if now != last { edges += 1; last = now; }
    }
    // 4000 ps = 8 clock periods => 8 Q transitions
    assert!((7..=9).contains(&edges), "expected ~8 Q transitions, got {edges}");
}

#[test]
fn ring_oscillator_oscillates() {
    // three inverters in a ring: 0 bat, 1..3 NOT, 4 led
    let c = Circuit {
        components: vec![
            comp(0, Kind::Battery, 1.0), comp(1, Kind::Not, 0.0), comp(2, Kind::Not, 0.0),
            comp(3, Kind::Not, 0.0), comp(4, Kind::Led, 0.0),
        ],
        wires: vec![w(1, 1, 2, 0), w(2, 1, 3, 0), w(3, 1, 1, 0), w(3, 1, 4, 0)],
    };
    let mut r = rig(&c);
    run(&mut r, 50);
    let mut edges = 0;
    let mut last = r.st.v[r.nets[0]] > 0.5;
    for _ in 0..2000 {
        r.e.tick(&mut r.st);
        let now = r.st.v[r.nets[0]] > 0.5;
        if now != last { edges += 1; last = now; }
    }
    assert!(edges >= 4, "ring oscillator should toggle repeatedly, got {edges} edges");
}
