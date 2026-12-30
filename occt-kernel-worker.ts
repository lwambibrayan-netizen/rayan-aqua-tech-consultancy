/**
 * AquaCAD's OCCT worker entry.
 * Kept in the host app so Vite bundles the worker entry explicitly and
 * worker startup errors can be observed by the host.
 */
import * as Comlink from 'comlink';
import { OcctKernel, type InitOptions, type OcctModuleFactory } from 'occt-wasm';
import wasmGlueUrl from 'occt-wasm/dist/occt-wasm.js?url';
import wasmBinaryUrl from 'occt-wasm/dist/occt-wasm.wasm?url';

let kernel: OcctKernel | null = null;
const diagnostic = (stage: string, error?: unknown) => self.postMessage({ __occtDiagnostic: true, stage, error: error instanceof Error ? error.message : error ? String(error) : undefined });
diagnostic('worker-script-ready');

const api = {
  async init(options?: InitOptions) {
    diagnostic('kernel-init-started', 'wasm=' + String(options?.wasm) + '; wasmType=' + typeof options?.wasm);
    try {
      if (kernel) await kernel.releaseAll();
      // Bundled workers cannot reliably resolve OcctKernel's relative ./occt-wasm.js import.
      // Load the emitted Emscripten glue explicitly and pass its factory to init().
      diagnostic('wasm-glue-loading');
      const { default: createModule } = await import(/* @vite-ignore */ wasmGlueUrl);
      diagnostic('wasm-glue-loaded');
      let wasmSource = options?.wasm ?? wasmBinaryUrl;
      if (typeof wasmSource === 'string' || wasmSource instanceof URL) {
        diagnostic('wasm-binary-loading', String(wasmSource));
        const response = await fetch(wasmSource);
        if (!response.ok) throw new Error('OCCT WASM download failed: HTTP ' + response.status);
        wasmSource = await response.arrayBuffer();
        diagnostic('wasm-binary-loaded', 'bytes=' + wasmSource.byteLength);
      }
      kernel = await OcctKernel.init({ ...(options ?? {}), wasm: wasmSource, createModule: createModule as OcctModuleFactory });
      diagnostic('kernel-init-complete');
    } catch (error) {
      diagnostic('kernel-init-failed', error);
      throw error;
    }
  },
  get kernel() {
    if (!kernel) throw new Error('OCCT kernel is not initialized; call init() first.');
    return Comlink.proxy(kernel);
  },
};

Comlink.expose(api);
