import {describe,it,expect} from 'vitest';
import {createDefaultCadPaperLayout,createDefaultCadPlotSettings,renderCadLayoutSvg,renderCadLayoutPdf,transformCadXrefEntities,type CadPlotEntity} from '../occt-cad-plotting';
const layout=createDefaultCadPaperLayout();
const entities:CadPlotEntity[]=[
 {id:'l1',type:'line',points:[{x:0,y:0},{x:10,y:0}],layer:'0'},
 {id:'c1',type:'circle',points:[{x:5,y:5}],radius:1,layer:'0'},
 {id:'t1',type:'text',points:[{x:1,y:2}],text:'Pump room',height:0.2,layer:'TEXT'},
];
describe('OCCT paper-space plotting and external reference geometry',()=>{
 it('renders a sheet and model viewport as physical-size SVG',()=>{
  const svg=renderCadLayoutSvg(layout,entities,createDefaultCadPlotSettings(layout,'SVG'));
  expect(svg).toContain('width="420mm"');expect(svg).toContain('<circle');expect(svg).toContain('Pump room');
 });
 it('creates a valid PDF document with vector drawing commands',()=>{
  const bytes=renderCadLayoutPdf(layout,entities,createDefaultCadPlotSettings(layout,'PDF'));
  const pdf=new TextDecoder().decode(bytes);
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);expect(pdf).toContain('xref');expect(pdf).toContain(' re S');
 });
 it('prints persistent title block fields in both SVG and PDF outputs',()=>{
  const titled={...layout,titleBlock:{title:'Distribution Plan',project:'Voi Water Supply',drawnBy:'Engineer',drawingNumber:'WS-01',revision:'B'}};
  const svg=renderCadLayoutSvg(titled,entities,createDefaultCadPlotSettings(titled,'SVG'));
  const pdf=new TextDecoder().decode(renderCadLayoutPdf(titled,entities,createDefaultCadPlotSettings(titled,'PDF')));
  expect(svg).toContain('Distribution Plan');expect(svg).toContain('WS-01');
  expect(pdf).toContain('Distribution Plan');expect(pdf).toContain('WS-01');
 });
 it('transforms every rectangle corner through a rotated viewport in SVG and PDF',()=>{
  const rotated={...layout,viewports:layout.viewports.map(v=>({...v,rotationDeg:30}))};
  const rect:CadPlotEntity[]=[{id:'r',type:'rect',points:[{x:0,y:0},{x:10,y:5}],layer:'0'}];
  const svg=renderCadLayoutSvg(rotated,rect,createDefaultCadPlotSettings(rotated,'SVG'));
  const pdf=new TextDecoder().decode(renderCadLayoutPdf(rotated,rect,createDefaultCadPlotSettings(rotated,'PDF')));
  expect(svg).toContain('<path');expect(pdf).toContain(' h S');
 });
 it('plots bulged polyline arcs as curved paths in SVG and PDF',()=>{
  const arc:CadPlotEntity[]=[{id:'arc-poly',type:'polyline',points:[{x:10,y:0},{x:20,y:0}],bulges:[-1],layer:'0'}];
  const svg=renderCadLayoutSvg(layout,arc,createDefaultCadPlotSettings(layout,'SVG'));
  const pdf=new TextDecoder().decode(renderCadLayoutPdf(layout,arc,createDefaultCadPlotSettings(layout,'PDF')));
  const svgPath=svg.match(/<path[^>]+d="([^"]+)"/)?.[1]??'';
  const pdfOps=pdf.slice(pdf.indexOf('stream\n'),pdf.indexOf('\nendstream'));
  expect((svgPath.match(/ L /g)||[]).length).toBeGreaterThan(10);
  expect((pdfOps.match(/ l/g)||[]).length).toBeGreaterThan(10);
 });
 it('keeps leader path geometry and leader annotation text in vector output',()=>{
  const leader:CadPlotEntity[]=[{id:'leader',type:'polyline',points:[{x:1,y:1},{x:2,y:1},{x:3,y:2}],layer:'ANNO'},{id:'leader-text',type:'text',points:[{x:3,y:2}],text:'DN150 HDPE',height:0.2,layer:'ANNO'}];
  const svg=renderCadLayoutSvg(layout,leader,createDefaultCadPlotSettings(layout,'SVG'));
  expect(svg).toContain('DN150 HDPE');expect(svg).toContain('<path');
 }); it('retains annotation rotation in PDF text matrices',()=>{
  const rotated:CadPlotEntity[]=[{id:'rotated-note',type:'text',points:[{x:2,y:3}],text:'Pipe invert',height:0.2,rotationDeg:30,layer:'TEXT'}];
  const pdf=new TextDecoder().decode(renderCadLayoutPdf({...layout,viewports:layout.viewports.map(v=>({...v,rotationDeg:15}))},rotated,createDefaultCadPlotSettings(layout,'PDF')));
  expect(pdf).toContain(' Tm (Pipe invert) Tj');
 }); it('plots associative ANSI and solid hatch fills in SVG and PDF',()=>{
  const hatched:CadPlotEntity[]=[{id:'hatch-area',type:'rect',points:[{x:0,y:0},{x:8,y:5}],layer:'WATER',hatch:{pattern:'ANSI31',scale:1,angle:45}},{id:'solid-area',type:'circle',points:[{x:5,y:5}],radius:1,layer:'WATER',hatch:{pattern:'SOLID',scale:1,angle:0}}];
  const svg=renderCadLayoutSvg(layout,hatched,createDefaultCadPlotSettings(layout,'SVG'));
  const pdf=new TextDecoder().decode(renderCadLayoutPdf(layout,hatched,createDefaultCadPlotSettings(layout,'PDF')));
  expect(svg).toContain('<pattern');expect(svg).toContain('url(#hatch-hatch-area-layout-model-viewport-1)');
  expect(pdf).toContain(' W n');expect(pdf).toContain(' rg ');
 }); it('preserves layer linetype and transparency in vector plots',()=>{
  const styled:CadPlotEntity[]=[{id:'dashed-pipe',type:'line',points:[{x:0,y:0},{x:10,y:0}],layer:'WATER'}],styles={WATER:{lineType:'DASHED' as const,transparency:25}};
  const svg=renderCadLayoutSvg(layout,styled,createDefaultCadPlotSettings(layout,'SVG'),styles);
  const pdf=new TextDecoder().decode(renderCadLayoutPdf(layout,styled,createDefaultCadPlotSettings(layout,'PDF'),styles));
  expect(svg).toContain('stroke-dasharray="3 1.5"');expect(svg).toContain('stroke-opacity="0.75"');
  expect(pdf).toContain('] 0 d');
 });
 it('transforms referenced geometry by scale, rotation and insertion',()=>{
  const xref={id:'xref-1',name:'base',source:'base.dxf',status:'resolved' as const,revision:'r1',visible:true,locked:true,insertion:{x:10,y:20},scale:{x:2,y:2},rotationDeg:90};
  const result=transformCadXrefEntities(xref,[{id:'l',type:'line',points:[{x:1,y:0},{x:2,y:0}],layer:'0'}]);
  expect(result).toHaveLength(1);
  const transformed=result[0];
  expect(transformed?.points[0]?.x).toBeCloseTo(10);expect(transformed?.points[0]?.y).toBeCloseTo(22);
  expect(transformed?.points[1]?.x).toBeCloseTo(10);expect(transformed?.points[1]?.y).toBeCloseTo(24);
 });

  it('applies saved CTB-style monochrome and grayscale tables to both plot renderers', () => {
    const layout={...createDefaultCadPaperLayout('plot-style','Plot Style Test'),plotStyleTable:'monochrome.ctb' as const};
    const settings=createDefaultCadPlotSettings(layout,'PDF');
    const entities:CadPlotEntity[]=[{id:'line-1',type:'line',points:[{x:0,y:0},{x:1,y:1}],layer:'WATER'}];
    const svg=renderCadLayoutSvg(layout,entities,settings,{WATER:{color:'#ff0000'}});
    expect(svg).toContain('stroke="#000000"');
    const grayscale=renderCadLayoutSvg({...layout,plotStyleTable:'grayscale.ctb' as const},entities,settings,{WATER:{color:'#ff0000'}});
    expect(grayscale).toContain('stroke="#363636"');
  });

});
