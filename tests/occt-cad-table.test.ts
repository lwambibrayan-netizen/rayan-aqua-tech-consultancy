import { describe, expect, it } from 'vitest';
import { buildNativeCadTable } from '../occt-cad-table';

describe('native OCCT drawing tables',()=>{
  it('builds editable table borders and text from selected geometry',()=>{
    const source=[
      {id:'P-1',type:'line' as const,points:[{x:0,y:0},{x:3,y:4}],layer:'PIPES'},
      {id:'T-1',type:'circle' as const,points:[{x:2,y:2}],radius:0.5,layer:'TANKS'},
    ];
    let id=0;
    const table=buildNativeCadTable(source,{x:10,y:20},()=>'table-'+(++id),{name:'PIPE SCHEDULE'});
    expect(table.length).toBeGreaterThan(20);
    expect(table.filter(entity=>entity.type==='line').length).toBeGreaterThan(0);
    const text=table.filter(entity=>entity.annotation?.kind==='text');
    expect(text.map(entity=>entity.annotation?.text)).toContain('P-1');
    expect(text.map(entity=>entity.annotation?.text)).toContain('T-1');
    expect(text.map(entity=>entity.annotation?.text)).toContain('5.000 m');
    expect(text.map(entity=>entity.annotation?.text)).toContain('R 0.500 m');
    expect(text.map(entity=>entity.annotation?.text)).toContain('PIPE SCHEDULE');
  });
  it('rejects invalid insertion points and dimensions',()=>{
    expect(()=>buildNativeCadTable([],{x:NaN,y:0},()=> 'id')).toThrow(/finite/);
    expect(()=>buildNativeCadTable([],{x:0,y:0},()=> 'id',{textHeightM:0.02,rowHeightM:0.01})).toThrow(/heights/);
  });
});
