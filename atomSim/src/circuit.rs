//! Schematic-level model: what the user draws in the editor.
//! This is the serialisable document that crosses the JS <-> WASM boundary.

use serde::{Deserialize, Serialize};

pub type CompId = u32;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    // sources / IO
    Battery,   // ideal DC source, pin 0 = +, pin 1 = -
    Ground,    // 0 V reference, pin 0
    Clock,     // square wave source, pin 0 = out
    Button,    // momentary/toggle switch to VDD, pin 0 = out (pulled low)
    Led,       // sink indicator, pin 0 = in
    // combinational gates
    Not,       // pins: 0 = in, 1 = out
    And,       // pins: 0,1 = in, 2 = out
    Or,
    Nand,
    Nor,
    Xor,
    Xnor,
    // sequential
    SrLatch,   // pins: 0 = S, 1 = R, 2 = Q, 3 = Q'
    DLatch,    // pins: 0 = D, 1 = EN, 2 = Q, 3 = Q'
    DFlipFlop, // pins: 0 = D, 1 = CLK, 2 = Q, 3 = Q'
    // primitives (also what everything above lowers to)
    Nmos,      // pins: 0 = gate, 1 = drain, 2 = source (bulk tied to GND)
    Pmos,      // pins: 0 = gate, 1 = drain, 2 = source (bulk tied to VDD)
}

impl Kind {
    /// Schematic block size in editor grid units (mirrors `SPECS` in web/src/editor.ts).
    pub fn grid_size(self) -> (f32, f32) {
        use Kind::*;
        match self {
            Battery | Clock | Button | Led => (2.0, 2.0),
            Ground => (2.0, 1.0),
            Not | And | Or | Nand | Nor | Xor | Xnor => (3.0, 2.0),
            SrLatch | DLatch | DFlipFlop => (3.0, 3.0),
            Nmos | Pmos => (2.0, 3.0),
        }
    }

    pub fn pin_count(self) -> usize {
        use Kind::*;
        match self {
            Ground | Clock | Button | Led => 1,
            Battery | Not => 2,
            And | Or | Nand | Nor | Xor | Xnor | Nmos | Pmos => 3,
            SrLatch | DLatch | DFlipFlop => 4,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Component {
    pub id: CompId,
    pub kind: Kind,
    /// Schematic grid position (editor units). Also seeds the 3D placement.
    pub x: f32,
    pub y: f32,
    /// Free parameter: volts (Battery), Hz (Clock), 0/1 (Button state).
    #[serde(default)]
    pub param: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PinRef {
    pub comp: CompId,
    pub pin: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Wire {
    pub a: PinRef,
    pub b: PinRef,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Circuit {
    pub components: Vec<Component>,
    pub wires: Vec<Wire>,
}

#[derive(Debug)]
pub enum CircuitError {
    BadPin(PinRef),
    UnknownComponent(CompId),
    Floating(String),
}

impl Circuit {
    pub fn from_json(s: &str) -> Result<Self, String> {
        serde_json::from_str(s).map_err(|e| e.to_string())
    }

    pub fn validate(&self) -> Result<(), CircuitError> {
        for w in &self.wires {
            for p in [w.a, w.b] {
                let c = self
                    .components
                    .iter()
                    .find(|c| c.id == p.comp)
                    .ok_or(CircuitError::UnknownComponent(p.comp))?;
                if p.pin as usize >= c.kind.pin_count() {
                    return Err(CircuitError::BadPin(p));
                }
            }
        }
        Ok(())
    }

    /// Union-find over pins -> electrical nets. Returns, per (component, pin),
    /// the net index, plus the number of nets.
    pub fn extract_nets(&self) -> NetMap {
        let mut base = Vec::with_capacity(self.components.len());
        let mut total = 0usize;
        for c in &self.components {
            base.push(total);
            total += c.kind.pin_count();
        }
        let idx = |p: PinRef, comps: &[Component], base: &[usize]| -> usize {
            let i = comps.iter().position(|c| c.id == p.comp).unwrap_or(0);
            base[i] + p.pin as usize
        };
        let mut parent: Vec<usize> = (0..total).collect();
        fn find(parent: &mut Vec<usize>, mut x: usize) -> usize {
            while parent[x] != x {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            x
        }
        for w in &self.wires {
            let a = idx(w.a, &self.components, &base);
            let b = idx(w.b, &self.components, &base);
            let (ra, rb) = (find(&mut parent, a), find(&mut parent, b));
            if ra != rb {
                parent[ra] = rb;
            }
        }
        // compact root ids into 0..n
        let mut remap = vec![usize::MAX; total];
        let mut n = 0usize;
        let mut pin_net = vec![0usize; total];
        for i in 0..total {
            let r = find(&mut parent, i);
            if remap[r] == usize::MAX {
                remap[r] = n;
                n += 1;
            }
            pin_net[i] = remap[r];
        }
        NetMap { base, pin_net, net_count: n }
    }
}

pub struct NetMap {
    base: Vec<usize>,
    pin_net: Vec<usize>,
    pub net_count: usize,
}

impl NetMap {
    /// Net of pin `pin` of the component at *index* `comp_index` in `Circuit::components`.
    pub fn net_of(&self, comp_index: usize, pin: usize) -> usize {
        self.pin_net[self.base[comp_index] + pin]
    }
}
