//! atomsim: schematic -> CMOS netlist -> electrical solve -> atom-scale 3D model,
//! with deterministic time travel. Compiles to WASM for the browser front end
//! (see `web/`) and runs natively for tests / headless use.

pub mod atoms;
pub mod carriers;
pub mod circuit;
pub mod device;
pub mod electrical;
pub mod history;
pub mod lower;
pub mod sim;

#[cfg(feature = "wasm")]
mod wasm {
    use crate::circuit::Circuit;
    use crate::sim::Sim;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen(start)]
    pub fn start() {
        console_error_panic_hook::set_once();
    }

    /// JS-facing handle. Big arrays are exposed as (pointer, length) into WASM
    /// memory so the renderer can upload them without copying through JS.
    #[wasm_bindgen]
    pub struct AtomSim {
        inner: Sim,
    }

    #[wasm_bindgen]
    impl AtomSim {
        #[wasm_bindgen(constructor)]
        pub fn new(circuit_json: &str) -> Result<AtomSim, JsError> {
            let c = Circuit::from_json(circuit_json).map_err(|e| JsError::new(&e))?;
            Ok(AtomSim { inner: Sim::new(c).map_err(|e| JsError::new(&e))? })
        }

        // ---- playback / time travel
        pub fn play(&mut self) { self.inner.playing = true; }
        pub fn pause(&mut self) { self.inner.playing = false; }
        pub fn set_speed(&mut self, ticks_per_second: f32) { self.inner.speed = ticks_per_second; }
        pub fn set_max_ticks_per_frame(&mut self, n: u32) { self.inner.max_ticks_per_frame = n; }
        pub fn frame(&mut self, dt_seconds: f64) { self.inner.frame(dt_seconds); }
        pub fn step_forward(&mut self, n: u32) { self.inner.step_forward(n as u64); }
        pub fn step_back(&mut self, n: u32) { self.inner.step_back(n as u64); }
        pub fn seek(&mut self, tick: f64) { self.inner.seek(tick as u64); }
        pub fn tick(&self) -> f64 { self.inner.tick as f64 }
        pub fn playing(&self) -> bool { self.inner.playing }
        pub fn time_ps(&self) -> f64 { self.inner.time_ps() as f64 }
        pub fn max_tick(&self) -> f64 { self.inner.history.max_tick as f64 }
        /// Oldest tick that can still be scrubbed back to (start of the sliding history window).
        pub fn min_tick(&self) -> f64 { self.inner.history.earliest() as f64 }
        pub fn set_history_window(&mut self, ticks: f64) { self.inner.history.set_window(ticks as u64); }

        // ---- inputs
        pub fn set_input(&mut self, component_index: u32, value: f32) {
            self.inner.set_input(component_index as usize, value);
        }
        pub fn pin_voltage(&self, component_index: u32, pin: u32) -> f32 { self.inner.pin_voltage(component_index as usize, pin as usize) }
        pub fn wire_voltage(&self, wire_index: u32) -> f32 { self.inner.wire_voltage(wire_index as usize) }

        // ---- visibility
        pub fn set_layer_mask(&mut self, m: u32) { self.inner.layer_mask = m; }
        pub fn layer_mask(&self) -> u32 { self.inner.layer_mask }
        pub fn set_element_mask(&mut self, m: u32) { self.inner.element_mask = m; }
        pub fn element_mask(&self) -> u32 { self.inner.element_mask }
        pub fn set_temperature(&mut self, kelvin: f32) { self.inner.temperature_k = kelvin; }

        // ---- GPU data (zero-copy views)
        pub fn atom_count(&self) -> usize { self.inner.atoms().len() }
        /// 16 B / atom: f32 x,y,z + u32 packed (element | layer<<8 | owner<<16).
        pub fn atoms_ptr(&self) -> *const u8 { self.inner.atoms().as_ptr() as *const u8 }
        /// Recompute carriers for the current tick; returns the count.
        pub fn refresh_carriers(&mut self) -> usize { self.inner.carrier_buffer().len() }
        /// 16 B / carrier: f32 x,y,z + signed strength (negative = hole). Valid until next refresh.
        pub fn carriers_ptr(&self) -> *const f32 { self.inner.carrier_ptr() }
        pub fn device_carrier_count(&self) -> usize { self.inner.carriers.device_carrier_count }
        pub fn element_table(&self) -> Vec<f32> { self.inner.element_table() }
        pub fn bounds(&self) -> Vec<f32> {
            let w = &self.inner.world;
            vec![w.bounds_min[0], w.bounds_min[1], w.bounds_min[2], w.bounds_max[0], w.bounds_max[1], w.bounds_max[2]]
        }
        pub fn component_boxes(&self) -> Vec<f32> { self.inner.component_boxes() }
        pub fn stats(&self) -> String { self.inner.stats_json() }
    }
}
