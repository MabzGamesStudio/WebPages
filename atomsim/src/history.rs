//! Time travel over a *sliding window*. The simulation is deterministic, so we do not snapshot
//! every tick: a keyframe every `KEY_INTERVAL` ticks plus a log of input events (button presses)
//! is enough. Seeking backwards = restore the nearest earlier keyframe, then replay forward.
//!
//! Only the most recent `window` ticks are kept. Older keyframes and events are dropped as the
//! simulation advances, so memory and rewind cost stay bounded no matter how long it runs.

use crate::carriers::CarrierState;
use crate::electrical::ElectricalState;

pub const KEY_INTERVAL: u64 = 64;
/// Default window: how many ticks (ps) of the past can be scrubbed back to.
pub const DEFAULT_WINDOW: u64 = 10_000;
pub const MIN_WINDOW: u64 = 256;
pub const MAX_WINDOW: u64 = 200_000;

#[derive(Clone, Debug)]
pub struct Keyframe {
    pub tick: u64,
    pub elec: ElectricalState,
    pub car: CarrierState,
    pub inputs: Vec<f32>,
}

#[derive(Clone, Copy, Debug)]
pub struct InputEvent {
    pub tick: u64,
    pub comp_index: usize,
    pub value: f32,
}

pub struct History {
    pub keys: Vec<Keyframe>,
    pub events: Vec<InputEvent>,
    /// Highest tick ever simulated on the current timeline.
    pub max_tick: u64,
    pub window: u64,
}

impl Default for History {
    fn default() -> Self {
        History { keys: Vec::new(), events: Vec::new(), max_tick: 0, window: DEFAULT_WINDOW }
    }
}

impl History {
    /// Earliest tick that can be seeked to exactly (the oldest kept keyframe).
    pub fn earliest(&self) -> u64 {
        self.keys.first().map_or(0, |k| k.tick)
    }

    pub fn set_window(&mut self, w: u64) {
        self.window = w.clamp(MIN_WINDOW, MAX_WINDOW);
        self.trim();
    }

    pub fn record_key(&mut self, k: Keyframe) {
        if self.keys.last().map_or(true, |l| l.tick < k.tick) {
            self.keys.push(k);
        }
        self.trim();
    }

    /// Drop everything older than the window, but keep the newest keyframe at or before the
    /// window start (it is what lets us seek to the start of the window).
    fn trim(&mut self) {
        let start = self.max_tick.saturating_sub(self.window);
        let keep_from = self.keys.partition_point(|k| k.tick <= start).saturating_sub(1);
        if keep_from > 0 {
            self.keys.drain(..keep_from);
            let base = self.keys[0].tick;
            let drop = self.events.partition_point(|e| e.tick < base);
            self.events.drain(..drop);
        }
    }

    /// Latest keyframe with tick <= `t` (or the earliest one if `t` is older than the window).
    pub fn key_at_or_before(&self, t: u64) -> &Keyframe {
        let idx = self.keys.partition_point(|k| k.tick <= t).saturating_sub(1);
        &self.keys[idx]
    }

    /// The user changed history at `tick`: forget the old future ("branch").
    pub fn truncate_future(&mut self, tick: u64) {
        self.keys.retain(|k| k.tick <= tick);
        self.events.retain(|e| e.tick <= tick);
        self.max_tick = tick;
    }
}
