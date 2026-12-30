// WebGPU renderer: atoms (static storage buffer, uploaded once per build) +
// carriers (re-uploaded every frame, a few thousand * 16 B).

import { ATOM_WGSL, CARRIER_WGSL } from "./shaders";
import type { OrbitCamera } from "./camera";
import type { Gfx } from "./gfx";

export class Renderer implements Gfx {
  readonly backend = "WebGPU";
  private device!: GPUDevice;
  private ctx!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private depth?: GPUTexture;
  private globals!: GPUBuffer;
  private atomPipe!: GPURenderPipeline;
  private carPipe!: GPURenderPipeline;
  private atomBind?: GPUBindGroup;
  private carBind?: GPUBindGroup;
  private atomBuf?: GPUBuffer;
  private carBuf?: GPUBuffer;
  private elemBuf?: GPUBuffer;
  private atomCount = 0;
  private carCount = 0;
  atomScale = 0.45;
  carrierSize = 1.6;

  constructor(private canvas: HTMLCanvasElement) {}

  async init(): Promise<void> {
    if (!navigator.gpu) throw new Error("WebGPU is not available in this browser.");
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw new Error("No GPU adapter found.");
    this.device = await adapter.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 30),
        maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 30),
      },
    });
    this.ctx = this.canvas.getContext("webgpu")!;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: "opaque" });
    this.globals = this.device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const mk = (code: string, additive: boolean) => {
      const module = this.device.createShaderModule({ code });
      return this.device.createRenderPipeline({
        layout: "auto",
        vertex: { module, entryPoint: "vs" },
        fragment: {
          module,
          entryPoint: "fs",
          targets: [
            {
              format: this.format,
              blend: additive
                ? {
                    color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
                    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
                  }
                : undefined,
            },
          ],
        },
        primitive: { topology: "triangle-list" },
        depthStencil: { format: "depth24plus", depthWriteEnabled: !additive, depthCompare: "less" },
      });
    };
    this.atomPipe = mk(ATOM_WGSL, false);
    this.carPipe = mk(CARRIER_WGSL, true);
  }

  /** Upload a freshly-built atom set. `atoms` is the raw 16 B/atom WASM view. */
  setAtoms(atoms: Uint8Array, count: number, elementTable: Float32Array) {
    this.atomBuf?.destroy();
    this.elemBuf?.destroy();
    this.atomCount = count;
    this.atomBuf = this.device.createBuffer({
      size: Math.max(16, atoms.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.atomBuf, 0, atoms as BufferSource);
    this.setElements(elementTable);
  }

  setElements(table: Float32Array) {
    this.elemBuf?.destroy();
    this.elemBuf = this.device.createBuffer({ size: table.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.elemBuf, 0, table as BufferSource);
    if (this.atomBuf) {
      this.atomBind = this.device.createBindGroup({
        layout: this.atomPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.globals } },
          { binding: 1, resource: { buffer: this.atomBuf } },
          { binding: 2, resource: { buffer: this.elemBuf } },
        ],
      });
    }
  }

  setCarriers(data: Float32Array, count: number) {
    if (!this.carBuf || this.carBuf.size < data.byteLength) {
      this.carBuf?.destroy();
      this.carBuf = this.device.createBuffer({
        size: Math.max(16, data.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.carBind = this.device.createBindGroup({
        layout: this.carPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.globals } },
          { binding: 1, resource: { buffer: this.carBuf } },
        ],
      });
    }
    this.device.queue.writeBuffer(this.carBuf, 0, data as BufferSource, 0, count * 4);
    this.carCount = count;
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h || !this.depth) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.depth?.destroy();
      this.depth = this.device.createTexture({
        size: [w, h],
        format: "depth24plus",
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
  }

  private uBuf = new ArrayBuffer(128);
  private uF32 = new Float32Array(this.uBuf);
  private uU32 = new Uint32Array(this.uBuf);

  render(cam: OrbitCamera, tick: number, layerMask: number, elementMask: number, _timeS: number) {
    this.resize();
    const { viewProj } = cam.matrices(this.canvas.width / this.canvas.height);
    const u = this.uBuf, f = this.uF32, w = this.uU32;   // reused every frame: no GC churn
    f.set(viewProj, 0);
    f.set([cam.right[0], cam.right[1], cam.right[2], 0], 16);
    f.set([cam.up[0], cam.up[1], cam.up[2], 0], 20);
    // world size of one pixel per unit of clip-space w: 2*tan(fov/2) / canvas height
    f.set([tick, this.atomScale, this.carrierSize, (2 * Math.tan(cam.fov / 2)) / this.canvas.height], 24);
    w.set([layerMask >>> 0, elementMask >>> 0, 0, 0], 28);
    this.device.queue.writeBuffer(this.globals, 0, u);

    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [
        { view: this.ctx.getCurrentTexture().createView(), clearValue: { r: 0.04, g: 0.05, b: 0.07, a: 1 }, loadOp: "clear", storeOp: "store" },
      ],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store" },
    });
    if (this.atomBind && this.atomCount > 0) {
      pass.setPipeline(this.atomPipe);
      pass.setBindGroup(0, this.atomBind);
      pass.draw(6, this.atomCount);
    }
    if (this.carBind && this.carCount > 0) {
      pass.setPipeline(this.carPipe);
      pass.setBindGroup(0, this.carBind);
      pass.draw(6, this.carCount);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
