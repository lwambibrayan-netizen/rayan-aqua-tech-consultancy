/**
 * AquaCAD's OCCT worker entry.
 * Kept in the host app so Vite bundles the worker entry explicitly and
 * worker startup errors can be observed by the host.
 */
import * as Comlink from 'comlink';
import { OcctKernel, type InitOptions } from 'occt-wasm';

let kernel: OcctKernel | null = null;

const api = {
  async init(options?: InitOptions) {
    if (kernel) await kernel.releaseAll();
    kernel = await OcctKernel.init(options);
  },
  get kernel() {
    if (!kernel) throw new Error('OCCT kernel is not initialized; call init() first.');
    return Comlink.proxy(kernel);
  },
};

Comlink.expose(api);
