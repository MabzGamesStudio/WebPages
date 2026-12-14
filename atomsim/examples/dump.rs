//! cargo run --release --example dump -- out.js   — dumps the demo circuit's atoms/carriers for a browser test.
use atomsim::circuit::*;
use atomsim::sim::Sim;
fn b64(b: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::new();
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        o.push(T[(n >> 18) as usize & 63] as char); o.push(T[(n >> 12) as usize & 63] as char);
        o.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        o.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    o
}
fn bytes<T>(v: &[T]) -> &[u8] { unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(v)) } }
fn main() {
    let c = |id, kind, x, y, p| Component { id, kind, x, y, param: p };
    let w = |a, ap, b, bp| Wire { a: PinRef { comp: a, pin: ap }, b: PinRef { comp: b, pin: bp } };
    let circuit = Circuit {
        components: vec![c(1, Kind::Battery, 2., 2., 1.), c(2, Kind::Button, 2., 8., 0.), c(3, Kind::Not, 8., 8., 0.), c(4, Kind::Led, 14., 8., 0.)],
        wires: vec![w(2, 0, 3, 0), w(3, 1, 4, 0)],
    };
    let mut s = Sim::new(circuit).unwrap();
    s.set_input(1, 1.0);
    s.step_forward(400);
    let atoms = bytes(s.atoms()).to_vec();
    let n = s.atoms().len();
    let car: Vec<[f32; 4]> = s.carrier_buffer().to_vec();
    let boxes = s.component_boxes();
    let (b0, b1) = (s.world.bounds_min, s.world.bounds_max);
    let out = format!("window.DATA={{atoms:'{}',n:{},car:'{}',nc:{},elems:'{}',boxes:'{}',bounds:[{},{},{},{},{},{}]}};",
        b64(&atoms), n, b64(bytes(&car)), car.len(), b64(bytes(&s.element_table())), b64(bytes(&boxes)), b0[0], b0[1], b0[2], b1[0], b1[1], b1[2]);
    std::fs::write(std::env::args().nth(1).unwrap(), out).unwrap();
    println!("{} atoms, {} carriers, {} wires, bounds {:?}..{:?}", n, car.len(), s.world.wires.len(), b0, b1);
}
