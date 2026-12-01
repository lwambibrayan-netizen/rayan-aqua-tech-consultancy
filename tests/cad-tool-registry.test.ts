import { describe, expect, it } from 'vitest';
import { CAD_TOOL_REGISTRY, findCadTool, searchCadTools } from '../cad-tool-registry';

describe('AquaCAD command registry', () => {
  it('has unique command ids and non-empty action metadata', () => {
    const ids = CAD_TOOL_REGISTRY.map(tool => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
    const aliases = CAD_TOOL_REGISTRY.flatMap(tool => tool.aliases.map(alias => alias.trim().toUpperCase()));
    expect(new Set(aliases).size).toBe(aliases.length);
    for (const tool of CAD_TOOL_REGISTRY) {
      expect(tool.id).toMatch(/^aq\./);
      expect(tool.label.trim().length).toBeGreaterThan(0);
      expect(tool.aliases.length).toBeGreaterThan(0);
      expect(tool.action.trim().length).toBeGreaterThan(0);
    }
  });

  it('resolves canonical command names and aliases without case sensitivity', () => {
    expect(findCadTool('line')?.id).toBe('aq.draw.line');
    expect(findCadTool(' l ')?.id).toBe('aq.draw.line');
    expect(findCadTool('ZOOM EXTENTS')?.action).toBe('zoom-extents');
    expect(findCadTool('run epanet')?.action).toBe('run-epanet');
    expect(findCadTool('not-a-command')).toBeUndefined();
  });

  it('searches command labels, aliases, tabs and engineering keywords', () => {
    expect(searchCadTools('pipeline').some(tool => tool.action === 'water-pipe')).toBe(true);
    expect(searchCadTools('MOVE')[0]?.label).toBe('Move');
    expect(searchCadTools('LINE')[0]?.label).toBe('Line');
    expect(searchCadTools('hydraulic simulation').some(tool => tool.action === 'run-epanet')).toBe(true);
    expect(searchCadTools('view').some(tool => tool.action === 'open-view')).toBe(true);
    expect(searchCadTools('')).toEqual([]);
  });
});

 
describe('AquaCAD Workspace Shell V3 command integration', () => {
  it('registers every V3 shell command and construction variant with an engine action route', async () => {
    const { V3_SHELL_COMMANDS, ALL_CAD_TOOL_REGISTRY } = await import('../cad-tool-registry');
    expect(V3_SHELL_COMMANDS).toHaveLength(687);
    expect(new Set(V3_SHELL_COMMANDS.map(tool => tool.id)).size).toBe(V3_SHELL_COMMANDS.length);
    expect(ALL_CAD_TOOL_REGISTRY.length).toBeGreaterThanOrEqual(V3_SHELL_COMMANDS.length);
    for (const tool of V3_SHELL_COMMANDS) {
      expect(tool.id).toMatch(/^aq\\./);
      expect(tool.label.trim()).not.toBe('');
      expect(tool.action.trim()).not.toBe('');
    }
  });
  it('resolves V3 commands and variants by name or canonical ID', async () => {
    const { findCadTool, searchCadTools } = await import('../cad-tool-registry');
    expect(findCadTool('Polygon')?.action).toBe('draw-polyline');
    expect(findCadTool('aq.draw.circle.center.radius')?.action).toBe('draw-circle');
    expect(searchCadTools('Hatch').length).toBeGreaterThan(0);
    expect(searchCadTools('3D Modeling').length).toBeGreaterThan(0);
  });
});
