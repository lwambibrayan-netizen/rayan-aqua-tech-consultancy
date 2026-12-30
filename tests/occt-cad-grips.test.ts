import {describe,it,expect} from 'vitest';
import {getEntityGrips,applyEntityGrip} from '../occt-cad-grips';
describe('OCCT direct entity grips',()=>{
 it('exposes line and polyline vertex grips',()=>{
  const line={id:'l',type:'line' as const,points:[{x:0,y:0},{x:5,y:0}]};
  expect(getEntityGrips(line).map(g=>g.id)).toEqual(['vertex-0','vertex-1']);
  expect(applyEntityGrip(line,getEntityGrips(line)[1],{x:8,y:3}).points[1]).toEqual({x:8,y:3});
 });
 it('moves circle centres and adjusts radius with a separate radius grip',()=>{
  const circle={id:'c',type:'circle' as const,points:[{x:1,y:2}],radius:3};
  const grips=getEntityGrips(circle);
  expect(grips.map(g=>g.id)).toEqual(['center','radius']);
  expect(applyEntityGrip(circle,grips[0],{x:4,y:5}).points[0]).toEqual({x:4,y:5});
  expect(applyEntityGrip(circle,grips[1],{x:1,y:7}).radius).toBe(5);
 });
 it('rejects zero-radius circle edits and non-finite points',()=>{
  const circle={id:'c',type:'circle' as const,points:[{x:0,y:0}],radius:2};
  expect(()=>applyEntityGrip(circle,getEntityGrips(circle)[1],{x:0,y:0})).toThrow(/greater than zero/);
  expect(()=>applyEntityGrip(circle,getEntityGrips(circle)[0],{x:Infinity,y:0})).toThrow(/finite/);
 });
});
