import { describe, expect, it } from 'vitest';
import {
  AQUACAD_COMMANDS, advanceAquaCadCommand, beginAquaCadCommand,
  listAquaCadCommands, resolveAquaCadCommand,
} from '../occt-cad-command-system';

describe('AquaCAD staged command interpreter', () => {
  it('exposes drawing, editing, annotation, layer, block, view and query workflows', () => {
    expect(AQUACAD_COMMANDS.length).toBeGreaterThanOrEqual(40);
    for (const category of ['draw','modify','annotate','select','view','document','layer','block','query'] as const) {
      expect(listAquaCadCommands(category).length).toBeGreaterThan(0);
    }
  });

  it('resolves canonical names, labels and command aliases', () => {
    expect(resolveAquaCadCommand('L')).toMatchObject({id:'line'});
    expect(resolveAquaCadCommand('RECTANG')).toMatchObject({id:'rectangle'});
    expect(resolveAquaCadCommand('DIMLINEAR')).toMatchObject({id:'dimlinear'});
    expect(resolveAquaCadCommand('QSAVE')).toMatchObject({id:'save'});
    expect(resolveAquaCadCommand('ARRAYPOLAR')).toMatchObject({id:'polararray'});
    expect(resolveAquaCadCommand('ARRAYPATH')).toMatchObject({id:'patharray'});
    expect(resolveAquaCadCommand('not-a-command')).toBeNull();
  });

  it('advances a line prompt through multiple vertices and finishes on Enter', () => {
    let session=beginAquaCadCommand('LINE');
    let result=advanceAquaCadCommand(session,'0,0');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected next-point prompt');
    session=result.session;
    result=advanceAquaCadCommand(session,'10,0');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected repeatable line prompt');
    session=result.session;
    result=advanceAquaCadCommand(session,'10,10');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected repeatable line prompt');
    result=advanceAquaCadCommand(result.session,'ENTER');
    expect(result).toMatchObject({status:'complete',commandId:'line',values:{start:{x:0,y:0},next:[{x:10,y:0},{x:10,y:10}]}});
  });

  it('supports relative point notation as explicitly relative input', () => {
    const result=advanceAquaCadCommand(beginAquaCadCommand('LINE'),'@5,2');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected next-point prompt');
    expect(result.session.values.start).toEqual({x:5,y:2,relative:true});
  });

  it('accepts command keywords at prompts that also accept numeric input', () => {
    const circle = beginAquaCadCommand('CIRCLE');
    const center = advanceAquaCadCommand(circle, '0,0');
    if (center.status !== 'prompt') throw new Error('Expected radius prompt');
    const diameterPrompt = advanceAquaCadCommand(center.session, 'D');
    expect(diameterPrompt).toMatchObject({ status: 'prompt', session: { prompt: 'Specify circle diameter' } });
    if (diameterPrompt.status !== 'prompt') throw new Error('Expected diameter prompt');
    expect(advanceAquaCadCommand(diameterPrompt.session, '10')).toMatchObject({
      status: 'complete', commandId: 'circle', values: { center: { x: 0, y: 0 }, radius: 5 },
    });
  });

  it('parses relative polar coordinates in degrees', () => {
    const first = advanceAquaCadCommand(beginAquaCadCommand('LINE'), '0,0');
    if (first.status !== 'prompt') throw new Error('Expected next-point prompt');
    const next = advanceAquaCadCommand(first.session, '@10<90');
    if (next.status !== 'prompt') throw new Error('Expected repeatable line prompt');
    expect(next.session.values.next).toEqual([{ x: expect.closeTo(0), y: expect.closeTo(10) }]);
  });

  it('validates positive dimensions and integer counts', () => {
    const circle=beginAquaCadCommand('CIRCLE');
    const center=advanceAquaCadCommand(circle,'0,0');
    if(center.status!=='prompt') throw new Error('Expected radius prompt');
    expect(advanceAquaCadCommand(center.session,'0')).toMatchObject({status:'error'});
    const array=beginAquaCadCommand('ARRAY');
    const selection=advanceAquaCadCommand(array,'entity-1');
    if(selection.status!=='prompt') throw new Error('Expected rows prompt');
    expect(advanceAquaCadCommand(selection.session,'2.5')).toMatchObject({status:'error'});
  });

  it('cancels the active command without producing a drawing operation', () => {
    expect(advanceAquaCadCommand(beginAquaCadCommand('MOVE'),'ESC')).toEqual({status:'cancelled'});
  });
});
