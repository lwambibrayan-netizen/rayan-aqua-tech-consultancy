import {describe,it,expect} from 'vitest';
import {importSvgWireframe} from '../cad-svg';
describe('SVG geometry importer',()=>{
 it('imports line, rectangle, circle, polygon and straight path entities',()=>{
  const svg='<svg viewBox="0 0 100 100"><line x1="0" y1="1" x2="10" y2="11"/><rect x="2" y="3" width="4" height="5"/><circle cx="20" cy="20" r="3"/><polygon points="0,0 4,0 4,4"/><path d="M 1 1 L 5 1 L 5 5 Z"/></svg>';
  const result=importSvgWireframe(svg);expect(result.entities.map(e=>e.type)).toEqual(['line','rect','circle','polyline','polyline']);expect(result.entities[4].closed).toBe(true);
 });
 it('warns when the SVG contains only unsupported curved path commands',()=>{
  const result=importSvgWireframe('<svg><path d="M0 0 C1 2 3 4 5 6"/></svg>');expect(result.entities).toHaveLength(0);expect(result.warnings.some(w=>w.includes('curves/arcs'))).toBe(true);
 });
});
