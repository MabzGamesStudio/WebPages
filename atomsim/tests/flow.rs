//! Charge-flow behaviour: conserved carriers, gate charging, gradual channel formation, history window.
use atomsim::circuit::*;
use atomsim::lower::MosKind;
use atomsim::sim::Sim;

fn c(id: u32, kind: Kind, x: f32, y: f32, p: f32) -> Component { Component { id, kind, x, y, param: p } }
fn w(a: u32, ap: u8, b: u32, bp: u8) -> Wire { Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } } }

/// battery, button(1) -> NOT -> LED
fn inverter() -> Sim {
    Sim::new(Circuit {
        components: vec![c(0, Kind::Battery, 0., 0., 1.), c(1, Kind::Button, 0., 4., 0.), c(2, Kind::Not, 6., 4., 0.), c(3, Kind::Led, 12., 4., 0.)],
        wires: vec![w(1, 0, 2, 0), w(2, 1, 3, 0)],
    })
    .unwrap()
}

fn gate_tokens(s: &Sim) -> usize {
    s.world.devices.iter().map(|d| s.carriers.parked_at(&s.cs, d.t_g)).sum()
}

fn in_box(p: &[f32; 4], r: &([f32; 3], [f32; 3])) -> bool {
    (0..3).all(|k| p[k] >= r.0[k] && p[k] <= r.1[k])
}

#[test]
fn carriers_are_conserved_and_always_visible() {
    let mut s = inverter();
    let n = s.carriers.len();
    s.step_forward(50);
    s.set_input(1, 1.0);
    s.step_forward(300);
    s.set_input(1, 0.0);
    s.step_forward(300);
    assert_eq!(s.cs.loc.len(), n, "tokens are never created or destroyed");
    // electrons are drawn at full strength, so none can fade in or out of existence
    let buf = s.carrier_buffer().to_vec();
    let electrons = buf.iter().filter(|p| p[3] > 0.0).count();
    assert!(buf.iter().filter(|p| p[3] > 0.0).all(|p| p[3] == 1.0));
    assert!(electrons > 100);
}

#[test]
fn pressing_the_button_drains_the_gate_and_releasing_refills_it() {
    let mut s = inverter();
    s.step_forward(400); // settle from power-up
    let before = gate_tokens(&s);
    s.set_input(1, 1.0);
    s.step_forward(400);
    let pressed = gate_tokens(&s);
    assert!(pressed + 10 <= before, "gate positive: electrons must leave it ({before} -> {pressed})");
    s.set_input(1, 0.0);
    s.step_forward(400);
    let released = gate_tokens(&s);
    assert!(released >= pressed + 10, "gate back to 0 V: electrons flow back in ({pressed} -> {released})");
    assert!(released.abs_diff(before) <= 10, "and the gate returns to about its starting charge ({before} vs {released})");
}

#[test]
fn nmos_channel_fills_gradually_not_in_one_step() {
    let mut s = inverter();
    s.step_forward(400);
    let di = s.world.devices.iter().position(|d| d.kind == MosKind::N).unwrap();
    let ch = s.world.devices[di].channel_region;
    let count = |s: &mut Sim| s.carrier_buffer().iter().filter(|p| in_box(p, &ch)).count();
    let off = count(&mut s);
    s.set_input(1, 1.0);
    let mut series = vec![off];
    for _ in 0..120 {
        s.step_forward(1);
        series.push(count(&mut s));
    }
    let on = *series.last().unwrap();
    assert!(on >= off + 12, "channel should gain electrons when the gate rises ({off} -> {on})");
    let biggest_jump = series.windows(2).map(|p| p[1] as i64 - p[0] as i64).max().unwrap();
    assert!(
        biggest_jump * 3 <= (on - off) as i64 + 3,
        "channel population must change gradually: biggest 1-tick jump {biggest_jump}, total change {}",
        on - off
    );
}

#[test]
fn history_window_is_bounded_and_replay_is_exact() {
    let mut s = inverter();
    s.history.set_window(2_000);
    s.step_forward(1_000);
    s.set_input(1, 1.0);
    s.step_forward(29_000);
    let max_keys = 2_000 / 64 + 3;
    assert!(s.history.keys.len() <= max_keys, "{} keyframes kept", s.history.keys.len());
    assert!(s.history.earliest() + 2_000 + 2 * 64 >= s.tick, "window start {} vs tick {}", s.history.earliest(), s.tick);
    assert!(s.history.events.iter().all(|e| e.tick >= s.history.earliest()), "old input events dropped");

    let (v, cs, t) = (s.st.v.clone(), s.cs.clone(), s.tick);
    s.seek(t - 1_500);
    assert_eq!(s.tick, t - 1_500);
    s.seek(t);
    assert_eq!(s.st.v, v, "replay inside the window is bit-exact");
    assert_eq!(s.cs, cs);
    s.seek(0); // older than the window: clamps to the start of it
    assert_eq!(s.tick, s.history.earliest());
}
