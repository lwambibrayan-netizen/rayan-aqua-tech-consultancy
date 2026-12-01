import {describe,it,expect} from 'vitest';
import {importIgesWireframe,exportIgesWireframe} from '../cad-iges';
function record(data:string,section:string,pointer=1){return data.padEnd(64,' ').slice(0,64).padEnd(72,' ')+section+(section==='P'?String(pointer).padStart(7,' '):'       ');}
describe('IGES planar wireframe importer',()=>{
 it('imports planar lines, points and circular arcs from directory and parameter records',()=>{
  const d=[record('110       1','D'),record('110','D'),record('100       2','D'),record('100','D'),record('116       3','D'),record('116','D')];
  const p=[record('110,0,0,0,10,0,0;','P',1),record('100,0,0,0,1,0,0,1;','P',2),record('116,4,5,0;','P',3)];
  const result=importIgesWireframe([...d,...p].join('\n'));
  expect(result.entities.map(e=>e.type)).toEqual(['line','polyline','circle']);
  expect(result.entities[0].points[1]).toEqual({x:10,y:0});
  expect(result.warnings.some(w=>w.includes('unit metadata'))).toBe(true);
 });
 it('exports and round-trips line and polyline wireframe geometry',()=>{const iges=exportIgesWireframe([{id:'l1',type:'line',points:[{x:0,y:0},{x:5,y:6}]},{id:'p1',type:'polyline',points:[{x:1,y:1},{x:2,y:3}]}]);const result=importIgesWireframe(iges);expect(result.entities.length).toBe(2);expect(result.entities[0].points[1]).toEqual({x:5,y:6});});
 it('reports unsupported entities and rejects no content as an empty silent success',()=>{
  const d=[record('128       1','D'),record('128','D')],p=[record('128,1,0,0,1,1,1;','P',1)];
  const result=importIgesWireframe([...d,...p].join('\n'));
  expect(result.entities).toHaveLength(0);
  expect(result.unsupportedTypes).toContain(128);
  expect(result.warnings[0]).toContain('No supported planar IGES');
 });
});
