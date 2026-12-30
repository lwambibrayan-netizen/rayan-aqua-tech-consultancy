/** Canonical command boundary for the OCCT B-rep and parametric workbench. */
export const OCCT_3D_COMMANDS = Object.freeze([
  'box','cylinder','sphere','cone','torus','pyramid','wedge','ellipsoid',
  'extrude','revolve','fuse','cut','common',
  'fillet','chamfer','shell','offset','thicken','draft','loft','sweep','section',
  'linear-pattern','circular-pattern','planar-surface','convert-solid','align','copy',
  'sew','hole','defeature','reverse','simplify','heal','remove-degenerate-edges',
  'variable-fillet','chamfer-angle','copy-faces','insert-component','bom','helix','thread','mate',
  'zoom-extents','smooth-mesh','refine-mesh','crease','convert-mesh','explode-view','motion-study',
  'base-flange','edge-flange','sheet-metal-bend','unfold','flat-pattern','export-step','import-step',
  'export-stl','import-stl','interfere','repair','flatshot','translate','rotate','scale','mirror','patch',
] as const);

const aliases: Readonly<Record<string,string>> = Object.freeze({
  union:'fuse', subtract:'cut', intersect:'common', '3d-print':'export-stl',
});

export function resolveOcct3DCommand(input: string): string | null {
  const normalized=input.trim().toLowerCase().replace(/[_\s]+/g,'-');
  const canonical=aliases[normalized]??normalized;
  return (OCCT_3D_COMMANDS as readonly string[]).includes(canonical)?canonical:null;
}

