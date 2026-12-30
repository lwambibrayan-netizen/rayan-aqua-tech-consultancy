import { describe, expect, it } from 'vitest';
import { OCCT_3D_COMMANDS, resolveOcct3DCommand } from '../occt-3d-command-routing';

describe('OCCT 3D command routing', () => {
  it('registers the complete OCCT B-rep and parametric workbench command set', () => {
    expect(OCCT_3D_COMMANDS.length).toBeGreaterThanOrEqual(60);
    for (const command of OCCT_3D_COMMANDS) expect(resolveOcct3DCommand(command)).toBe(command);
  });
  it.each([['UNION','fuse'],['SUBTRACT','cut'],['INTERSECT','common'],['3D Print','export-stl']])(
    'normalizes %s to the native OCCT operation %s', (input,expected) => {
      expect(resolveOcct3DCommand(input)).toBe(expected);
    },
  );
  it('rejects unknown 3D commands instead of silently treating them as primitives', () => {
    expect(resolveOcct3DCommand('made-up-solid')).toBeNull();
  });
});
