// WGSL. One instanced quad per atom, shaded as a ray-traced-looking sphere
// impostor. Visibility is decided on the GPU, so toggling layers is free.

export const COMMON = /* wgsl */ `
struct Globals {
  viewProj : mat4x4<f32>,
  right    : vec4<f32>,   // camera right (xyz)
  up       : vec4<f32>,   // camera up (xyz)
  params   : vec4<f32>,   // x = tick (for thermal wobble), y = atom scale, z = carrier size, w = pixel scale
  masks    : vec4<u32>,   // x = layer mask, y = element mask, z = unused, w = unused
};
@group(0) @binding(0) var<uniform> g : Globals;

fn hash(u : u32) -> u32 {
  var x = u * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}
fn rnd(u : u32) -> f32 { return f32(hash(u)) / 4294967295.0; }

const QUAD = array<vec2<f32>, 6>(
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
  vec2(-1.0, 1.0),  vec2(1.0, -1.0), vec2(1.0, 1.0));
`;

export const ATOM_WGSL = /* wgsl */ `
${COMMON}
struct Atom { pos : vec3<f32>, packed : u32 };
@group(0) @binding(1) var<storage, read> atoms : array<Atom>;
// per element: rgb, draw_radius | sigma, mass, Z, pad
@group(0) @binding(2) var<storage, read> elems : array<vec4<f32>>;

struct VOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
  @location(1) color : vec3<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32, @builtin(instance_index) ii : u32) -> VOut {
  let a = atoms[ii];
  let el = a.packed & 0xFFu;
  let ly = (a.packed >> 8u) & 0xFFu;
  var o : VOut;
  let visible = (((g.masks.x >> ly) & 1u) == 1u) && (((g.masks.y >> el) & 1u) == 1u);
  if (!visible) { o.pos = vec4(2.0, 2.0, 2.0, 1.0); return o; }   // clipped

  let e0 = elems[el * 2u];
  let e1 = elems[el * 2u + 1u];
  // thermal vibration: a different pseudo-random phase per atom, slow in time
  let id = ii * 3u;
  let ph = g.params.x * 0.35;
  let wob = vec3(
    sin(ph + rnd(id) * 6.283), sin(ph * 1.13 + rnd(id + 1u) * 6.283), sin(ph * 0.93 + rnd(id + 2u) * 6.283)) * e1.x;
  let c = a.pos + wob;
  let q = QUAD[vi];
  // never draw an atom smaller than ~1.8 px, so far-away atoms stay visible instead of vanishing
  let cw = (g.viewProj * vec4(c, 1.0)).w;
  let r = max(e0.w * g.params.y, cw * g.params.w * 0.9);
  let w = c + (g.right.xyz * q.x + g.up.xyz * q.y) * r;
  o.pos = g.viewProj * vec4(w, 1.0);
  o.uv = q;
  o.color = e0.xyz;
  return o;
}

@fragment
fn fs(i : VOut) -> @location(0) vec4<f32> {
  let d2 = dot(i.uv, i.uv);
  if (d2 > 1.0) { discard; }
  let n = vec3(i.uv, sqrt(1.0 - d2));
  let l = normalize(vec3(-0.4, 0.7, 0.6));
  let diff = max(dot(n, l), 0.0);
  let rim = pow(1.0 - n.z, 3.0) * 0.25;
  return vec4(i.color * (0.25 + 0.85 * diff) + rim, 1.0);
}
`;

export const CARRIER_WGSL = /* wgsl */ `
${COMMON}
// xyz position, w = signed strength (negative = hole)
@group(0) @binding(1) var<storage, read> car : array<vec4<f32>>;

struct VOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
  @location(1) color : vec4<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32, @builtin(instance_index) ii : u32) -> VOut {
  let c = car[ii];
  let s = abs(c.w);
  var o : VOut;
  let isHole = c.w < 0.0;
  let showE = ((g.masks.x >> 5u) & 1u) == 1u;
  let showH = ((g.masks.x >> 6u) & 1u) == 1u;
  if (s < 0.02 || (isHole && !showH) || (!isHole && !showE)) { o.pos = vec4(2.0, 2.0, 2.0, 1.0); return o; }
  let q = QUAD[vi];
  let cw = (g.viewProj * vec4(c.xyz, 1.0)).w;
  let r = max(g.params.z * (0.6 + 0.6 * s), cw * g.params.w * 1.0);
  o.pos = g.viewProj * vec4(c.xyz + (g.right.xyz * q.x + g.up.xyz * q.y) * r, 1.0);
  o.uv = q;
  o.color = select(vec4(0.25, 0.75, 1.0, s), vec4(1.0, 0.45, 0.2, s), isHole);
  return o;
}

@fragment
fn fs(i : VOut) -> @location(0) vec4<f32> {
  let d2 = dot(i.uv, i.uv);
  if (d2 > 1.0) { discard; }
  let glow = pow(1.0 - d2, 2.0);
  return vec4(i.color.rgb * (0.6 + glow), glow * i.color.a);   // additive blend
}
`;
