import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ALL_CAD_TOOL_REGISTRY, V3_SHELL_COMMANDS, findCadTool, resolveCadTool, searchCadTools } from '../cad-tool-registry';

describe('AquaCAD Workspace Shell V3 command bridge', () => {
  it('retains every V3 primary command and variant exactly once', () => {
    const ids = V3_SHELL_COMMANDS.map(tool => tool.id);
    expect(ids).toHaveLength(687);
    expect(new Set(ids).size).toBe(687);
    expect(ids).toContain('aq.draw.circle.center.diameter');
    expect(ids).toContain('aq.draw.circle.3.point');
  });

  it('resolves every command emitted by the active V3 HTML shell', () => {
    const html = readFileSync(new URL('../public/aquacad-workspace-shell-v3.html', import.meta.url), 'utf8');
    const start = html.indexOf('const SPEC={');
    const marker = 'const TOOLS=Object.values(REG).filter(r=>!r.parent);';
    const end = html.indexOf(marker, start) + marker.length;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(marker.length);
    const source = "const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');\n" +
      html.slice(start, end) +
      "\nJSON.stringify({tools:TOOLS.map(({id,label})=>({id,label})),variants:Object.values(REG).filter(r=>r.parent).map(({id,label})=>({id,label}))})";
    const inventory = JSON.parse(runInNewContext(source) as string) as {tools:Array<{id:string;label:string}>;variants:Array<{id:string;label:string}>};
    const unresolvedTools = inventory.tools.filter(command => !resolveCadTool(command.id, command.label));
    const unresolvedVariants = inventory.variants.filter(command => !resolveCadTool(command.id, command.label));
    const unmatchedTools = inventory.tools.filter(command => !findCadTool(command.id) && !findCadTool(command.label));
    const unmatchedVariants = inventory.variants.filter(command => !findCadTool(command.id) && !findCadTool(command.label));
    expect(inventory.tools).toHaveLength(604);
    expect(inventory.variants).toHaveLength(83);
    expect(unresolvedTools).toEqual([]);
    expect(unresolvedVariants).toEqual([]);
    expect(unmatchedTools).toEqual([]);
    expect(unmatchedVariants).toEqual([]);
  });

  it('resolves every V3 primary command and variant to its exact engine action', () => {
    for (const tool of V3_SHELL_COMMANDS) {
      expect(findCadTool(tool.id)).toMatchObject({ id: tool.id, action: tool.action });
    }
  });

  it('routes Layers Delete to layer management instead of deleting drawing entities', () => {
    expect(findCadTool('aq.lay.delete')?.action).toBe('open-manage');
  });

  it('resolves shell command aliases when the shell label differs from the engine label', () => {
    expect(resolveCadTool('aq.mod.array', 'Array')?.action).toBe('open-modify');
    expect(resolveCadTool('aq.draw.revision-cloud', 'Revision Cloud')?.action).toBe('draw-revision-cloud');
  });

  it('never fuzzy-routes an unknown shell label to an unrelated CAD operation', () => {
    expect(resolveCadTool('aq.unknown.tool', 'Circle-ish Unknown Tool')).toBeUndefined();
    expect(resolveCadTool('aq.unknown.tool', 'Array Layout View')).toBeUndefined();
  });

  it('exposes V3 commands through command lookup and search', () => {
    expect(findCadTool('aq.draw.circle.center.diameter')?.label).toBe('Circle: Center Diameter');
    expect(searchCadTools('Circle: Center Diameter', 3).some(tool => tool.id === 'aq.draw.circle.center.diameter')).toBe(true);
    expect(ALL_CAD_TOOL_REGISTRY.length).toBeGreaterThanOrEqual(V3_SHELL_COMMANDS.length);
  });

  it('has an engine dispatcher case for every declared CAD action category', () => {
    const panel = readFileSync(new URL('../Cad3DEnginePanel.tsx', import.meta.url), 'utf8');
    const registry = readFileSync(new URL('../cad-tool-registry.ts', import.meta.url), 'utf8');
    const actionType = registry.match(/export type CadToolAction =([\s\S]*?);/)?.[1] || '';
    const actions = [...actionType.matchAll(/'([^']+)'/g)].map(match => match[1]);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(panel).toContain("case '" + action + "':");
  });

  it('assigns every shell command a non-empty engine action and destination tab', () => {
    for (const tool of V3_SHELL_COMMANDS) {
      expect(tool.action).toBeTruthy();
      expect(tool.tab).toBeTruthy();
      expect(tool.group).toBeTruthy();
    }
  });

  it('routes 3D extrusion, revolution and transform tools to persistent OCCT features', () => {
    const panel = readFileSync(new URL('../Cad3DEnginePanel.tsx', import.meta.url), 'utf8');
    const workbench = readFileSync(new URL('../OcctKernelWorkbench.tsx', import.meta.url), 'utf8');
    const kernel = readFileSync(new URL('../occt-kernel.ts', import.meta.url), 'utf8');
    for (const operation of ["'extrude'","'revolve'","'translate'","'rotate'","'scale'","'mirror'"]) {
      expect(workbench).toContain(operation);
    }
    expect(workbench).toContain('appendDerivedFeature');
    expect(workbench).toContain("name==='section'");
    expect(workbench).toContain('checkInterference');
    expect(workbench).toContain('repairActiveShape');
    expect(workbench).toContain('exportAssemblyBom');
    expect(kernel).toContain('holeOcctShape');
    expect(workbench).toContain("name==='hole'");
    expect(panel).toContain("operation.includes('hole')?'hole'");
    expect(panel).toContain('waterCad={waterCad}');
    expect(panel).toContain('onCommandHandled={token=>');
    expect(panel).toContain("['QSAVE','SAVE'].includes(typed)");
    expect(panel).toContain('cadEngineMode, view, occtStepModels, shapes');
    expect(panel).toContain("operation.includes('copy faces')?'copy-faces'");
    expect(workbench).toContain("name==='copy-faces'");
    expect(kernel).toContain('copyOcctFaces');
    expect(kernel).toContain('patchOcctSurface');
    expect(kernel).toContain('makeHelixWireHanded');
    expect(kernel).toContain('threadGroove');
    expect(workbench).toContain("name==='helix'");
    expect(workbench).toContain("name==='thread'");
    expect(workbench).toContain("addSelectedFeatureToAssembly(true)");
    expect(panel).toContain("operation.includes('mate')?'mate'");
    expect(panel).toContain('resolveOcct3DCommand(typed)');
    expect(panel).toContain("operation.includes('helix')?'helix'");
    expect(workbench).toContain('name=resolveOcct3DCommand(name)??name');
    expect(kernel).toContain('fillSurface(selected');
    expect(workbench).toContain("name==='patch'");
    expect(panel).toContain("operation.includes('patch')?'patch'");
    expect(workbench).toContain('createOcctWaterNetworkShape');
    expect(workbench).toContain('occt-water-network-status');
    expect(kernel).toContain('createOcctWaterNetworkShape');
    expect(panel).toContain("operation.includes('variable fillet')?'variable-fillet'");
    expect(panel).toContain("operation.includes('chamfer')&&operation.includes('angle')?'chamfer-angle'");
    expect(panel).toContain("operation.includes('defeature')||operation.includes('delete faces')?'defeature'");
    expect(workbench).toContain("name==='variable-fillet'");
    expect(workbench).toContain("name==='chamfer-angle'");
    for (const operation of ['createOcctPlanarSurface','convertOcctShellToSolid','sewOcctShapes','alignOcctShapeToOrigin','copyOcctShape']) {
      expect(kernel).toContain(operation);
    }
    expect(panel).toContain("operation.includes('planar surface')?'planar-surface'");
    expect(panel).toContain("operation.includes('convert to solid')?'convert-solid'");
    for (const operation of ['filletOcctShape','chamferOcctShape','shellOcctShape','offsetOcctShape','thickenOcctShape','draftOcctShape','linearPatternOcctShape','circularPatternOcctShape','loftOcctShapes','sweepOcctShapes','holeOcctShape','defeatureOcctShape','reverseOcctShape','simplifyOcctShape','healOcctSolid','removeOcctDegenerateEdges','variableFilletOcctShape','chamferAngleOcctShape','createOcctPlanarSurface','convertOcctShellToSolid','sewOcctShapes','alignOcctShapeToOrigin','copyOcctShape']) {
      expect(kernel).toContain(operation);
    }
    expect(panel).toContain("operation.includes('linear pattern')?'linear-pattern'");
    expect(workbench).toContain("name==='insert-component'");
    expect(workbench).toContain("name==='bom'");
    expect(panel).toContain("name:'interfere'");
    expect(panel).toContain("operation==='bom'?'bom'");
    expect(workbench).toContain('rebuildOcctFeatureGraph');
    expect(panel).toContain("setOcctCommandRequest({name:command");
  });

  it('routes STL import and export through the OpenCascade 3D workbench', () => {
    const workbench = readFileSync(new URL('../OcctKernelWorkbench.tsx', import.meta.url), 'utf8');
    const kernel = readFileSync(new URL('../occt-kernel.ts', import.meta.url), 'utf8');
    const panel = readFileSync(new URL('../Cad3DEnginePanel.tsx', import.meta.url), 'utf8');
    expect(workbench).toContain('createOcctPyramid');
    expect(workbench).toContain('createOcctWedge');
    expect(panel).toContain('pyramid|wedge');
    expect(workbench).toContain('importOcctStl');
    expect(workbench).toContain('exportOcctStl');
    expect(workbench).toContain("name==='import-stl'");
    expect(workbench).toContain("name==='export-stl'");
    expect(kernel).toContain("case 'import-stl':");
    expect(workbench).not.toContain('STL mesh exchange is not implemented');
  });

  it('routes New Drawing to the real engine reset workflow', () => {
    expect(findCadTool('aq.file.new')?.action).toBe('new-drawing');
  });
});
