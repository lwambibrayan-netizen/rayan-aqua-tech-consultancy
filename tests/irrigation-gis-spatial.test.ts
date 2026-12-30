import {describe,expect,it} from 'vitest';
import {measureWgs84FieldGeometry,measureWgs84FieldFeatures} from '../irrigation-gis-spatial';
describe('AquaGIS WGS84 irrigation field measurements',()=>{
 const square={type:'Polygon' as const,coordinates:[[[-1,0],[-1,0.01],[-0.99,0.01],[-0.99,0],[-1,0]]]};
 it('measures geodesic polygon area and perimeter in engineering units',()=>{
  const m=measureWgs84FieldGeometry(square);
  expect(m.areaHa).toBeGreaterThan(100);expect(m.areaHa).toBeLessThan(130);
  expect(m.perimeterM).toBeGreaterThan(4000);expect(m.centroid[0]).toBeCloseTo(-0.995,3);
 });
 it('subtracts interior holes and combines multipolygon components',()=>{
  const withHole={type:'Polygon' as const,coordinates:[square.coordinates[0],[[-.998,.002],[-.998,.004],[-.996,.004],[-.996,.002],[-.998,.002]]]};
  const a=measureWgs84FieldGeometry(square),b=measureWgs84FieldGeometry(withHole);
  expect(b.areaHa).toBeLessThan(a.areaHa);expect(b.holeCount).toBe(1);
  const multi=measureWgs84FieldGeometry({type:'MultiPolygon',coordinates:[square.coordinates,[square.coordinates[0].map(([x,y])=>[x+.02,y])]]});
  expect(multi.polygonCount).toBe(2);expect(multi.areaHa).toBeGreaterThan(a.areaHa*1.9);
 });
 it('rejects open rings and projected coordinates',()=>{
  expect(()=>measureWgs84FieldGeometry({type:'Polygon',coordinates:[[[-1,0],[-1,1],[-1,0]]]})).toThrow(/four valid/);
  expect(()=>measureWgs84FieldGeometry({type:'Polygon',coordinates:[[[500000,0],[500001,0],[500001,1],[500000,1],[500000,0]]]})).toThrow(/WGS84/);
 });
 it('summarises only valid field features and reports invalid boundaries',()=>{
  const r=measureWgs84FieldFeatures([{type:'Feature',id:'a',properties:{name:'Block A'},geometry:square},{type:'Feature',geometry:{type:'Polygon',coordinates:[]}}]);
  expect(r.featuresMeasured).toBe(1);expect(r.measurements[0].name).toBe('Block A');expect(r.warnings).toHaveLength(1);
 });
});
