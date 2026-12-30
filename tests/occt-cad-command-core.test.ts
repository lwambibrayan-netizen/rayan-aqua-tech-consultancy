import { describe, expect, it } from 'vitest';
import {
  acceptOcctCommandPoint, beginOcctCommand, finishOcctPolylineCommand, resolveOcctCommand,
} from '../occt-cad-command-core';

describe('OCCT drafting command registry and prompt state machine', () => {
  it('resolves canonical command names and aliases through one registry', () => {
    expect(resolveOcctCommand('L')).toMatchObject({ id: 'line' });
    expect(resolveOcctCommand('CIRCLE')).toMatchObject({ id: 'circle' });
    expect(resolveOcctCommand('RECTANG')).toMatchObject({ id: 'rectangle' });
    expect(resolveOcctCommand('RECTANG 10,10')).toMatchObject({ id: 'rectangle' });
    expect(resolveOcctCommand('ARC')).toMatchObject({ id: 'arc' });
    expect(resolveOcctCommand('PLINE')).toMatchObject({ id: 'polyline' });
    expect(resolveOcctCommand('not-a-command')).toBeNull();
  });

  it('prompts for line points and commits a world-coordinate entity', () => {
    const first = acceptOcctCommandPoint(beginOcctCommand('line'), { x: 1, y: 2 }, () => 'line-1');
    expect(first).toMatchObject({ status: 'prompt', session: { step: 1, prompt: 'Specify next point' } });
    if (first.status !== 'prompt') throw new Error('Expected second-point prompt');
    const done = acceptOcctCommandPoint(first.session, { x: 4, y: 6 }, () => 'line-1');
    expect(done).toEqual({ status: 'complete', entity: {
      id: 'line-1', type: 'line', points: [{ x: 1, y: 2 }, { x: 4, y: 6 }], layer: '0',
    } });
  });

  it('creates rectangles from opposite corners and circles from center plus radius point', () => {
    const rectFirst = acceptOcctCommandPoint(beginOcctCommand('rectangle'), { x: 1, y: 2 }, () => 'r');
    if (rectFirst.status !== 'prompt') throw new Error('Expected rectangle prompt');
    expect(acceptOcctCommandPoint(rectFirst.session, { x: 5, y: 7 }, () => 'r')).toMatchObject({
      status: 'complete', entity: { type: 'rect', closed: true },
    });
    const circleFirst = acceptOcctCommandPoint(beginOcctCommand('circle'), { x: 2, y: 3 }, () => 'c');
    if (circleFirst.status !== 'prompt') throw new Error('Expected radius prompt');
    expect(acceptOcctCommandPoint(circleFirst.session, { x: 5, y: 7 }, () => 'c')).toMatchObject({
      status: 'complete', entity: { type: 'circle', radius: 5 },
    });
  });

  it('creates a three-point analytic arc whose sweep passes through the middle point', () => {
    let result = acceptOcctCommandPoint(beginOcctCommand('arc'), { x: 1, y: 0 }, () => 'arc-1');
    if (result.status !== 'prompt') throw new Error('Expected middle-point prompt');
    result = acceptOcctCommandPoint(result.session, { x: 0, y: 1 }, () => 'arc-1');
    if (result.status !== 'prompt') throw new Error('Expected end-point prompt');
    result = acceptOcctCommandPoint(result.session, { x: -1, y: 0 }, () => 'arc-1');
    expect(result).toMatchObject({ status: 'complete', entity: { type: 'arc', radius: 1, points: [{ x: 0, y: 0 }] } });
    if (result.status !== 'complete') throw new Error('Expected arc entity');
    expect(result.entity.endAngle! - result.entity.startAngle!).toBeCloseTo(Math.PI);
  });

  it('collects repeatable polyline vertices and finishes as one document entity', () => {
    let result=acceptOcctCommandPoint(beginOcctCommand('polyline'),{x:0,y:0},()=> 'pl');
    if(result.status!=='prompt')throw new Error('Expected polyline vertex prompt');
    result=acceptOcctCommandPoint(result.session,{x:5,y:0},()=> 'pl');
    if(result.status!=='prompt')throw new Error('Expected another polyline vertex prompt');
    result=acceptOcctCommandPoint(result.session,{x:5,y:5},()=> 'pl');
    if(result.status!=='prompt')throw new Error('Expected another polyline vertex prompt');
    expect(finishOcctPolylineCommand(result.session,()=> 'pl','0',true)).toMatchObject({
      status:'complete',entity:{type:'polyline',closed:true,points:[{x:0,y:0},{x:5,y:0},{x:5,y:5}]}
    });
  });

  it('rejects zero-length line, zero-area rectangle, zero-radius circle and non-finite input', () => {
    const first = acceptOcctCommandPoint(beginOcctCommand('line'), { x: 1, y: 1 }, () => 'x');
    if (first.status !== 'prompt') throw new Error('Expected prompt');
    expect(() => acceptOcctCommandPoint(first.session, { x: 1, y: 1 }, () => 'x')).toThrow(/different/);
    const rect = acceptOcctCommandPoint(beginOcctCommand('rectangle'), { x: 1, y: 1 }, () => 'r');
    if (rect.status !== 'prompt') throw new Error('Expected prompt');
    expect(() => acceptOcctCommandPoint(rect.session, { x: 1, y: 4 }, () => 'r')).toThrow(/width and height/);
    const circle = acceptOcctCommandPoint(beginOcctCommand('circle'), { x: 1, y: 1 }, () => 'c');
    if (circle.status !== 'prompt') throw new Error('Expected prompt');
    expect(() => acceptOcctCommandPoint(circle.session, { x: 1, y: 1 }, () => 'c')).toThrow(/radius/);
    expect(() => acceptOcctCommandPoint(beginOcctCommand('line'), { x: NaN, y: 0 }, () => 'x')).toThrow(/finite/);
  });
});
