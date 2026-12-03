import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createKJDrawProjectDocument } from '../kjdraw-engine-adapter';
import { executeAquaCadNativeCommandInput, isAquaCadNativeCommandInput } from '../kjdraw-native-extensions';
import type { KJDrawEditor } from '@kanjieteam/kjdraw';

describe('AquaCAD KJDraw native extension integration',()=>{
  it('registers the extension command family with the same project SDK used by the editor',()=>{
    const project=createKJDrawProjectDocument('native-extension-registration');
    const registered=project.sdk.capabilities().commands.map(command=>command.id);
    for(const id of ['AQUA_CIRCLE','AQUA_RECTANGLE','AQUA_POLARARRAY','AQUA_REVISIONCLOUD','AQUA_WIPEOUT','AQUA_DONUT','AQUA_DIVIDE','AQUA_OVERKILL','AQUA_PATHARRAY','AQUA_BLEND','AQUA_GRADIENT']) {
      expect(registered).toContain(id);
    }
  });
  it('recognizes every specialist command-bar entry and rejects unrelated commands',()=>{
    for(const command of ['CIRCLE','RECTANGLE','ARRAYPOLAR','REVISIONCLOUD 0,0 40,20','WIPEOUT 0,0 10,0 10,10','DONUT 0,0 10 5','DIVIDE 5','OVERKILL','ARRAYPATH path-id 5','BLEND 0,0 5,5 10,0','GRADIENT 0,0 10,10']) {
      expect(isAquaCadNativeCommandInput(command)).toBe(true);
    }
    expect(isAquaCadNativeCommandInput('LINE')).toBe(false);
  });

  it('creates exact centre-radius circles and length-width rectangles in the native KJDraw document',async()=>{
    const project=createKJDrawProjectDocument('numeric-drafting-commands','meter');
    await project.sdk.executeCommand('AQUA_CIRCLE',{center:[10,20,0],radius:5},{document:project.document});
    await project.sdk.executeCommand('AQUA_RECTANGLE',{firstCorner:[0,0,0],length:20,width:8},{document:project.document});
    const entities=project.document.listEntities();
    expect(entities).toHaveLength(2);
    expect(entities.find(entity=>entity.type==='CIRCLE')?.payload).toMatchObject({center:[10,20,0],radius:5});
    const rectangle=entities.find(entity=>entity.type==='LWPOLYLINE')?.payload as {vertices:Array<{point:number[]}>;closed:boolean};
    expect(rectangle.closed).toBe(true);
    expect(rectangle.vertices.map(vertex=>vertex.point)).toEqual([[0,0,0],[20,0,0],[20,8,0],[0,8,0]]);
    expect(project.document.validate().valid).toBe(true);
  });
  it('creates a polar array from selected native entities around a specified centre',async()=>{
    const project=createKJDrawProjectDocument('polar-array-command','meter');
    await project.sdk.executeCommand('CREATE',{type:'LINE',payload:{start:[10,0,0],end:[12,0,0]},options:{id:'array-source'}},{document:project.document});
    await project.sdk.executeCommand('AQUA_POLARARRAY',{ids:['array-source'],center:[0,0,0],count:4,sweepDegrees:360},{document:project.document});
    const lines=project.document.listEntities().filter(entity=>entity.type==='LINE');
    expect(lines).toHaveLength(4);
    const starts=lines.map(entity=>(entity.payload as {start:number[]}).start);
    const expected=[[10,0,0],[0,10,0],[-10,0,0],[0,-10,0]];
    for(const target of expected) expect(starts.some(actual=>actual.every((value,index)=>Math.abs(value-target[index])<1e-9))).toBe(true);
    expect(project.document.validate().valid).toBe(true);
  });
  it('advances circle, rectangle and polar array command-bar prompts in order',async()=>{
    const calls:Array<{id:string;args:Record<string,unknown>}>=[];
    const editor={
      getSelection:()=>['source-1'],
      execute:async(id:string,args:Record<string,unknown>)=>{calls.push({id,args});return {id:'created'};},
    } as unknown as KJDrawEditor;
    await executeAquaCadNativeCommandInput(editor,'CIRCLE');
    await executeAquaCadNativeCommandInput(editor,'CIRCLE 10,20');
    await executeAquaCadNativeCommandInput(editor,'CIRCLE 5');
    await executeAquaCadNativeCommandInput(editor,'RECTANGLE');
    await executeAquaCadNativeCommandInput(editor,'RECTANGLE 1,2');
    await executeAquaCadNativeCommandInput(editor,'RECTANGLE 20');
    await executeAquaCadNativeCommandInput(editor,'RECTANGLE 8');
    await executeAquaCadNativeCommandInput(editor,'ARRAYPOLAR');
    await executeAquaCadNativeCommandInput(editor,'ARRAYPOLAR 0,0');
    await executeAquaCadNativeCommandInput(editor,'ARRAYPOLAR 6');
    expect(calls).toEqual([
      {id:'AQUA_CIRCLE',args:{center:[10,20,0],radius:5}},
      {id:'AQUA_RECTANGLE',args:{firstCorner:[1,2,0],length:20,width:8}},
      {id:'AQUA_POLARARRAY',args:{ids:['source-1'],center:[0,0,0],count:6,sweepDegrees:360}},
    ]);
  });
  it('shares the extension-enabled project SDK with the mounted KJDraw editor and dispatches typed commands from both command bars',()=>{
    const panel=readFileSync(new URL('../Cad3DEnginePanel.tsx',import.meta.url),'utf8');
    expect(panel).toContain('sdk={kjdrawProject.sdk}');
    expect(panel).toContain('isAquaCadNativeCommandInput(value)');
    expect(panel).toContain('isAquaCadNativeCommandInput(command)');
    expect(panel).toContain('executeAquaCadNativeCommandInput');
  });
});
