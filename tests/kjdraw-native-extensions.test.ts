import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createKJDrawProjectDocument } from '../kjdraw-engine-adapter';
import { isAquaCadNativeCommandInput } from '../kjdraw-native-extensions';

describe('AquaCAD KJDraw native extension integration',()=>{
  it('registers the extension command family with the same project SDK used by the editor',()=>{
    const project=createKJDrawProjectDocument('native-extension-registration');
    const registered=project.sdk.capabilities().commands.map(command=>command.id);
    for(const id of ['AQUA_REVISIONCLOUD','AQUA_WIPEOUT','AQUA_DONUT','AQUA_DIVIDE','AQUA_OVERKILL','AQUA_PATHARRAY','AQUA_BLEND','AQUA_GRADIENT']) {
      expect(registered).toContain(id);
    }
  });
  it('recognizes every specialist command-bar entry and rejects unrelated commands',()=>{
    for(const command of ['REVISIONCLOUD 0,0 40,20','WIPEOUT 0,0 10,0 10,10','DONUT 0,0 10 5','DIVIDE 5','OVERKILL','ARRAYPATH path-id 5','BLEND 0,0 5,5 10,0','GRADIENT 0,0 10,10']) {
      expect(isAquaCadNativeCommandInput(command)).toBe(true);
    }
    expect(isAquaCadNativeCommandInput('LINE')).toBe(false);
  });
  it('shares the extension-enabled project SDK with the mounted KJDraw editor and dispatches typed commands from both command bars',()=>{
    const panel=readFileSync(new URL('../Cad3DEnginePanel.tsx',import.meta.url),'utf8');
    expect(panel).toContain('sdk={kjdrawProject.sdk}');
    expect(panel).toContain('isAquaCadNativeCommandInput(value)');
    expect(panel).toContain('isAquaCadNativeCommandInput(command)');
    expect(panel).toContain('executeAquaCadNativeCommandInput');
  });
});
