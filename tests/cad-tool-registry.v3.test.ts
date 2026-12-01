import { describe, expect, it } from 'vitest';
import { ALL_CAD_TOOL_REGISTRY, V3_SHELL_COMMANDS, findCadTool, searchCadTools } from '../cad-tool-registry';

describe('AquaCAD Workspace Shell V3 command bridge', () => {
  it('retains every V3 primary command and variant exactly once', () => {
    const ids = V3_SHELL_COMMANDS.map(tool => tool.id);
    expect(ids).toHaveLength(687);
    expect(new Set(ids).size).toBe(687);
    expect(ids).toContain('aq.draw.circle.center.diameter');
    expect(ids).toContain('aq.draw.circle.3.point');
  });

  it('resolves every V3 primary command and variant to its exact engine action', () => {
    for (const tool of V3_SHELL_COMMANDS) {
      expect(findCadTool(tool.id)).toMatchObject({ id: tool.id, action: tool.action, tab: tool.tab, group: tool.group });
    }
  });

  it('exposes V3 commands through command lookup and search', () => {
    expect(findCadTool('aq.draw.circle.center.diameter')?.label).toBe('Circle: Center Diameter');
    expect(searchCadTools('Circle: Center Diameter', 3).some(tool => tool.id === 'aq.draw.circle.center.diameter')).toBe(true);
    expect(ALL_CAD_TOOL_REGISTRY.length).toBeGreaterThanOrEqual(V3_SHELL_COMMANDS.length);
  });

  it('assigns every shell command a non-empty engine action and destination tab', () => {
    for (const tool of V3_SHELL_COMMANDS) {
      expect(tool.action).toBeTruthy();
      expect(tool.tab).toBeTruthy();
      expect(tool.group).toBeTruthy();
    }
  });

  it('routes New Drawing to the real engine reset workflow', () => {
    expect(findCadTool('aq.file.new')?.action).toBe('new-drawing');
  });
});
