// WebGL2 fallback renderer. Same interface and look as renderer.ts (WebGPU), for browsers
// without WebGPU (Safari < 26, Firefox on Intel Macs / Linux, older GPUs).

import type { OrbitCamera } from "./camera";
import type { Gfx } from "./gfx";

const QUAD = `const vec2 Q[6] = vec2[6](vec2(-1.,-1.), vec2(1.,-1.), vec2(-1.,1.), vec2(-1.,1.), vec2(1.,-1.), vec2(1.,1.));`;

const ATOM_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 a_pos;
layout(location=1) in uint a_packed;
uniform mat4 u_vp; uniform vec3 u_right; uniform vec3 u_up;
uniform vec4 u_params;   // x tick, y atom scale, w pixel scale
uniform uvec2 u_masks;   // layer, element
uniform vec4 u_elems[18];
out vec2 v_uv; out vec3 v_col;
${QUAD}
uint hash(uint u){ uint x = u*747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
float rnd(uint u){ return float(hash(u)) / 4294967295.0; }
void main(){
  uint el = a_packed & 0xFFu;
  uint ly = (a_packed >> 8u) & 0xFFu;
  bool vis = (((u_masks.x >> ly) & 1u) == 1u) && (((u_masks.y >> el) & 1u) == 1u);
  if(!vis){ gl_Position = vec4(2.,2.,2.,1.); return; }
  vec4 e0 = u_elems[int(el)*2];
  vec4 e1 = u_elems[int(el)*2+1];
  uint id = uint(gl_InstanceID) * 3u;
  float ph = u_params.x * 0.35;
  vec3 wob = vec3(sin(ph + rnd(id)*6.283), sin(ph*1.13 + rnd(id+1u)*6.283), sin(ph*0.93 + rnd(id+2u)*6.283)) * e1.x;
  vec2 q = Q[gl_VertexID];
  vec3 c = a_pos + wob;
  float cw = (u_vp * vec4(c, 1.)).w;
  float r = max(e0.w * u_params.y, cw * u_params.w * 0.9);   // never below ~1.8 px
  gl_Position = u_vp * vec4(c + (u_right*q.x + u_up*q.y) * r, 1.);
  v_uv = q; v_col = e0.xyz;
}`;

const ATOM_FS = `#version 300 es
precision highp float;
in vec2 v_uv; in vec3 v_col; out vec4 o;
void main(){
  float d2 = dot(v_uv, v_uv);
  if(d2 > 1.) discard;
  vec3 n = vec3(v_uv, sqrt(1. - d2));
  vec3 l = normalize(vec3(-0.4, 0.7, 0.6));
  float diff = max(dot(n, l), 0.);
  float rim = pow(1. - n.z, 3.) * 0.25;
  o = vec4(v_col * (0.25 + 0.85*diff) + rim, 1.);
}`;

const CAR_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec4 a_car;   // xyz, signed strength (negative = hole)
uniform mat4 u_vp; uniform vec3 u_right; uniform vec3 u_up;
uniform vec4 u_params;   // z carrier size
uniform uvec2 u_masks;
out vec2 v_uv; out vec4 v_col;
${QUAD}
void main(){
  float s = abs(a_car.w);
  bool hole = a_car.w < 0.;
  bool showE = ((u_masks.x >> 5u) & 1u) == 1u;
  bool showH = ((u_masks.x >> 6u) & 1u) == 1u;
  if(s < 0.02 || (hole && !showH) || (!hole && !showE)){ gl_Position = vec4(2.,2.,2.,1.); return; }
  vec2 q = Q[gl_VertexID];
  float cw = (u_vp * vec4(a_car.xyz, 1.)).w;
  float r = max(u_params.z * (0.6 + 0.6*s), cw * u_params.w);
  gl_Position = u_vp * vec4(a_car.xyz + (u_right*q.x + u_up*q.y)*r, 1.);
  v_uv = q;
  v_col = hole ? vec4(1., .45, .2, s) : vec4(.25, .75, 1., s);
}`;

const CAR_FS = `#version 300 es
precision highp float;
in vec2 v_uv; in vec4 v_col; out vec4 o;
void main(){
  float d2 = dot(v_uv, v_uv);
  if(d2 > 1.) discard;
  float glow = pow(1. - d2, 2.);
  o = vec4(v_col.rgb * (0.6 + glow), glow * v_col.a);
}`;

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

export class GLRenderer implements Gfx {
  readonly backend = "WebGL2 (fallback)";
  atomScale = 0.45;
  carrierSize = 1.6;

  private gl!: WebGL2RenderingContext;
  private atomProg!: Prog;
  private carProg!: Prog;
  private atomVao!: WebGLVertexArrayObject;
  private carVao!: WebGLVertexArrayObject;
  private atomBuf!: WebGLBuffer;
  private carBuf!: WebGLBuffer;
  private atomCount = 0;
  private carCount = 0;
  private carCap = 0;
  private elems = new Float32Array(72);

  constructor(private canvas: HTMLCanvasElement) {}

  async init(): Promise<void> {
    const gl = this.canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("Neither WebGPU nor WebGL2 is available in this browser.");
    this.gl = gl;
    this.atomProg = this.link(ATOM_VS, ATOM_FS, ["u_vp", "u_right", "u_up", "u_params", "u_masks", "u_elems"]);
    this.carProg = this.link(CAR_VS, CAR_FS, ["u_vp", "u_right", "u_up", "u_params", "u_masks"]);

    this.atomBuf = gl.createBuffer()!;
    this.atomVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.atomVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.atomBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 16, 12);
    gl.vertexAttribDivisor(1, 1);

    this.carBuf = gl.createBuffer()!;
    this.carVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.carVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.carBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
  }

  private link(vs: string, fs: string, names: string[]): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader error: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link error: " + gl.getProgramInfoLog(p));
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const n of names) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  }

  setAtoms(atoms: Uint8Array, count: number, elementTable: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.atomBuf);
    gl.bufferData(gl.ARRAY_BUFFER, atoms, gl.STATIC_DRAW); // copies out of WASM memory
    this.atomCount = count;
    this.setElements(elementTable);
  }

  setElements(table: Float32Array) {
    this.elems.fill(0);
    this.elems.set(table.subarray(0, Math.min(table.length, 72)));
  }

  setCarriers(data: Float32Array, count: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.carBuf);
    const bytes = count * 16;
    if (bytes > this.carCap) {
      this.carCap = Math.max(bytes, this.carCap * 2);
      gl.bufferData(gl.ARRAY_BUFFER, this.carCap, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * 4);
    this.carCount = count;
  }

  render(cam: OrbitCamera, tick: number, layerMask: number, elementMask: number, _timeS: number) {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.04, 0.05, 0.07, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { viewProj } = cam.matrices(w / h);

    const setCommon = (p: Prog) => {
      gl.useProgram(p.p);
      gl.uniformMatrix4fv(p.u.u_vp, false, viewProj);
      gl.uniform3f(p.u.u_right, cam.right[0], cam.right[1], cam.right[2]);
      gl.uniform3f(p.u.u_up, cam.up[0], cam.up[1], cam.up[2]);
      gl.uniform4f(p.u.u_params, tick, this.atomScale, this.carrierSize, (2 * Math.tan(cam.fov / 2)) / h);
      gl.uniform2ui(p.u.u_masks, layerMask >>> 0, elementMask >>> 0);
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    if (this.atomCount > 0) {
      gl.disable(gl.BLEND);
      setCommon(this.atomProg);
      gl.uniform4fv(this.atomProg.u.u_elems, this.elems);
      gl.bindVertexArray(this.atomVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.atomCount);
    }
    if (this.carCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
      gl.depthMask(false);
      setCommon(this.carProg);
      gl.bindVertexArray(this.carVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.carCount);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }
}
