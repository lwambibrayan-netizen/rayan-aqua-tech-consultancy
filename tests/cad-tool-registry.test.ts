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
