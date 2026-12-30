# Third-party notices

## OpenCascade WebAssembly kernel

- Package: `occt-wasm` 5.18.6
- TypeScript tooling and wrapper: MIT OR Apache-2.0 (licenses included in this directory).
- Compiled OpenCascade WebAssembly binary: LGPL-2.1-only (full text included as `licenses/LGPL-2.1.txt`).
- Upstream: https://github.com/andymai/occt-wasm
- OCCT upstream: https://github.com/Open-Cascade-SAS/OCCT

The CAD kernel is loaded as a separate WebAssembly resource. The application uses the pinned package asset by default and supports overriding it with `VITE_OCCT_WASM_URL`. Keep the WASM binary replaceable; do not inline or embed it into a non-replaceable executable bundle. If the WASM binary is modified or redistributed, provide the corresponding source and comply with LGPL-2.1 requirements, including notices and relinking/replacement rights.

This notice is not legal advice. Before commercial distribution, review the exact deployment, modifications, source-availability and relinking obligations for the LGPL component.
