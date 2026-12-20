import { resolveAssociativeAngularDimension, measureAngularDimension, type DraftAnnotation, type DraftingDocument, type DraftLayer } from './cad-drafting';
export type DxfEngineeringData = Record<string, string | number | boolean | null>;
export type DxfNativeRecord = Readonly<{ handle?: string; type: string; layer: string; pairs: readonly (readonly [string,string])[] }>;
export type DxfNativeBlock = Readonly<{ name: string; basePoint: Readonly<{x:number;y:number}>; flags: number; path?: string; records: readonly DxfNativeRecord[] }>;
export type DxfNativeDocument = Readonly<{ version: 1; entities: readonly DxfNativeRecord[]; blocks: readonly DxfNativeBlock[] }>;
export type DxfShape = { id: string; type: 'line'|'polyline'|'rect'|'circle'; points: {x:number;y:number}[]; radius?: number; bulges?: number[]; ellipse?: { center:{x:number;y:number}; majorRadius:number; minorRadius:number; rotationRad:number }; layer: string; engineeringData?: DxfEngineeringData; blockDefinitionId?: string; blockInstanceId?: string; blockName?: string; sourceEntityId?: string; nativeRecord?: DxfNativeRecord; nativeFingerprint?: string; closed?: boolean; hatch?: {pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number} };
export type DxfImportResult = { shapes: DxfShape[]; annotations: DraftAnnotation[]; layerNames: string[]; layers: DraftLayer[]; warnings: string[]; metresPerDrawingUnit: number | null; documentMetadata?: DxfEngineeringData; nativeDocument: DxfNativeDocument };
type Pair = [string,string];

function readNativeRecords(pairs: Pair[]): DxfNativeDocument {
  const recordsIn = (items: Pair[]): DxfNativeRecord[] => splitEntities(items).filter(item => item.type !== 'ENDSEC' && item.type !== 'ENDBLK' && item.type !== 'SEQEND').map(item => ({
    type: item.type, handle: item.values.find(([code]) => code === '5')?.[1],
    layer: item.values.find(([code]) => code === '8')?.[1] || '0',
    pairs: item.values.map(pair => [pair[0], pair[1]] as const),
  }));
  const sectionRange = (name: string): Pair[] => {
    const start = pairs.findIndex((pair,index) => pair[0] === '2' && pair[1] === name && pairs[index-1]?.[0] === '0' && pairs[index-1]?.[1] === 'SECTION');
    if (start < 0) return [];
    const end = pairs.findIndex((pair,index) => index > start && pair[0] === '0' && pair[1] === 'ENDSEC');
    return end < 0 ? [] : pairs.slice(start + 1, end);
  };
  const entities = recordsIn(sectionRange('ENTITIES'));
  const blockRows = sectionRange('BLOCKS'), blocks: DxfNativeBlock[] = [];
  for (let i = 0; i < blockRows.length;) {
    if (blockRows[i][0] !== '0' || blockRows[i][1] !== 'BLOCK') { i++; continue; }
    const header: Pair[] = []; i++;
    while (i < blockRows.length && blockRows[i][0] !== '0') header.push(blockRows[i++]);
    const body: Pair[] = [];
    while (i < blockRows.length && !(blockRows[i][0] === '0' && blockRows[i][1] === 'ENDBLK')) body.push(blockRows[i++]);
    if (i < blockRows.length) i++;
    const name = header.find(([code]) => code === '2')?.[1] || header.find(([code]) => code === '3')?.[1] || '';
    if (!name || ['*MODEL_SPACE','*PAPER_SPACE','*PAPER_SPACE0'].includes(name.toUpperCase())) continue;
    blocks.push({ name, basePoint: {x:Number(header.find(([code])=>code==='10')?.[1]||0),y:Number(header.find(([code])=>code==='20')?.[1]||0)},
      flags:Number(header.find(([code])=>code==='70')?.[1]||0), ...(header.find(([code])=>code==='1')?.[1]?{path:header.find(([code])=>code==='1')?.[1]}:{}), records:recordsIn(body) });
  }
  return { version:1, entities, blocks };
}

const fmt = (n:number) => Number.isFinite(n) ? String(Number(n.toPrecision(12))) : '0';
function dxfShapeFingerprint(shape: Pick<DxfShape,'type'|'points'|'radius'|'bulges'|'ellipse'|'layer'|'closed'|'hatch'>): string {
  return JSON.stringify({type:shape.type,points:shape.points,radius:shape.radius,bulges:shape.bulges,ellipse:shape.ellipse,layer:shape.layer,closed:shape.closed,hatch:shape.hatch});
}
const entity = (kind:string, values:(string|number)[], handle:string) => {
  const subclasses:Record<string,string>={LINE:'AcDbLine',CIRCLE:'AcDbCircle',LWPOLYLINE:'AcDbPolyline',TEXT:'AcDbText',DIMENSION:'AcDbDimension',HATCH:'AcDbHatch',ARC:'AcDbCircle'};
  const layerIndex=values.findIndex(value=>String(value)==='8');
  const output=['0',kind,'5',handle,'100','AcDbEntity'];
  if(layerIndex>=0){output.push(String(values[layerIndex]),String(values[layerIndex+1]));}
  output.push('100',subclasses[kind]||'AcDbEntity');
  const remaining=layerIndex>=0?[...values.slice(0,layerIndex),...values.slice(layerIndex+2)]:values;
  output.push(...remaining.map(String));
  return output;
};
function pairsOf(source:string): Pair[] {
  const rows=source.replace(/\r/g,'').split('\n');
  const pairs:Pair[]=[];
  for(let i=0;i+1<rows.length;i+=2) pairs.push([rows[i].trim(),rows[i+1].trim()]);
  return pairs;
}

function normalizeLegacyPolylines(input: Pair[], warnings: string[]): Pair[] {
  const output: Pair[] = [];
  for (let i = 0; i < input.length; i++) {
    const pair = input[i];
    if (pair[0] !== '0' || pair[1] !== 'POLYLINE') { output.push(pair); continue; }
    const header: Pair[] = [];
    const vertices: Pair[][] = [];
    let vertex: Pair[] | null = null;
    let closed = false;
    let layer = '0';
    let ended = false;
    for (i++; i < input.length; i++) {
      const [code, value] = input[i];
      if (code === '0' && value === 'VERTEX') { if (vertex) vertices.push(vertex); vertex = []; continue; }
      if (code === '0' && value === 'SEQEND') { if (vertex) vertices.push(vertex); vertex = null; ended = true; break; }
      if (code === '0') { if (vertex) vertices.push(vertex); vertex = null; i--; break; }
      if (vertex) vertex.push(input[i]);
      else header.push(input[i]);
    }
    layer = header.find(([code]) => code === '8')?.[1] || '0';
    closed = ((Number(header.find(([code]) => code === '70')?.[1] || 0)) & 1) === 1;
    const points: Pair[] = [];
    for (const values of vertices) {
      const x = values.find(([code]) => code === '10')?.[1];
      const y = values.find(([code]) => code === '20')?.[1];
      const bulge = values.find(([code]) => code === '42')?.[1];
      if (x !== undefined && y !== undefined) points.push(['10', x], ['20', y], ...(bulge && Number(bulge) !== 0 ? [['42', bulge] as Pair] : []));
    }
    if (points.length >= 4) output.push(['0','LWPOLYLINE'], ['8',layer], ['90',String(vertices.length)], ['70',closed?'1':'0'], ...points);
    else warnings.push('Skipped legacy POLYLINE with fewer than two valid vertices.');
    if (!ended) warnings.push('Legacy POLYLINE ended without SEQEND; imported available vertices where possible.');
  }
  return output;
}


function splitEntities(pairs: Pair[]): Array<{type:string;values:Pair[]}> {
  const result:Array<{type:string;values:Pair[]}>=[];
  let current:{type:string;values:Pair[]}|null=null;
  for(const pair of pairs){
    if(pair[0]==='0'){if(current)result.push(current);current={type:pair[1],values:[]};}
    else if(current)current.values.push(pair);
  }
  if(current)result.push(current);
  return result;
}
function expandBlockInserts(pairs: Pair[], warnings: string[]): Pair[] {
  type Block={base:{x:number;y:number};xref:boolean;entities:Array<{type:string;values:Pair[]}>};
  type Matrix={a:number;b:number;c:number;d:number;tx:number;ty:number};
  const blocks=new Map<string,Block>();
  const blockSection=pairs.findIndex((p,i)=>p[0]==='2'&&p[1]==='BLOCKS');
  if(blockSection>=0){
    let i=blockSection+1;
    while(i<pairs.length&&!(pairs[i][0]==='0'&&pairs[i][1]==='ENDSEC')){
      if(pairs[i][0]!=='0'||pairs[i][1]!=='BLOCK'){i++;continue;}
      const header:Pair[]=[];i++;
      while(i<pairs.length&&pairs[i][0]!=='0')header.push(pairs[i++]);
      const name=header.find(p=>p[0]==='2')?.[1]||header.find(p=>p[0]==='3')?.[1]||'';
      const base={x:Number(header.find(p=>p[0]==='10')?.[1]||0),y:Number(header.find(p=>p[0]==='20')?.[1]||0)};
      const body:Pair[]=[];
      while(i<pairs.length&&!(pairs[i][0]==='0'&&pairs[i][1]==='ENDBLK'))body.push(pairs[i++]);
      if(i<pairs.length)i++;
      if(name){const flags=Number(header.find(p=>p[0]==='70')?.[1]||0),path=header.find(p=>p[0]==='1')?.[1]||'';blocks.set(name.toUpperCase(),{base,xref:(flags&4)===4||!!path,entities:splitEntities(body).filter(e=>e.type!=='ENDBLK'&&e.type!=='ENDSEC')});}
    }
  }
  const section=pairs.findIndex(p=>p[0]==='2'&&p[1]==='ENTITIES');
  if(section<0)return pairs;
  const end=pairs.findIndex((p,i)=>i>section&&p[0]==='0'&&p[1]==='ENDSEC');
  if(end<0)return pairs;
  const prefix=pairs.slice(0,section+1),entities=splitEntities(pairs.slice(section+1,end)),suffix=pairs.slice(end);
  const metadataFor=(values:Pair[]):Record<string,unknown>=>{
    const index=values.findIndex(([code,value])=>code==='1001'&&value==='RAYANAQUA_WATER');
    if(index<0)return {};
    try{const parsed=JSON.parse(values.slice(index+1).filter(([code])=>code==='1000').map(([,value])=>value).join(''));return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,unknown>:{};}catch{return {};}
  };
  const matrixFor=(at:{x:number;y:number},sx:number,sy:number,angle:number,base:{x:number;y:number}):Matrix=>{
    const cos=Math.cos(angle),sin=Math.sin(angle),a=cos*sx,b=-sin*sy,c=sin*sx,d=cos*sy;
    return {a,b,c,d,tx:at.x-a*base.x-b*base.y,ty:at.y-c*base.x-d*base.y};
  };
  const compose=(outer:Matrix,inner:Matrix):Matrix=>({
    a:outer.a*inner.a+outer.b*inner.c,
    b:outer.a*inner.b+outer.b*inner.d,
    c:outer.c*inner.a+outer.d*inner.c,
    d:outer.c*inner.b+outer.d*inner.d,
    tx:outer.a*inner.tx+outer.b*inner.ty+outer.tx,
    ty:outer.c*inner.tx+outer.d*inner.ty+outer.ty,
  });
  const expandBlock=(name:string,transform:Matrix,inheritedLayer:string,stack:string[],depth:number,inheritedMetadata:Record<string,unknown>={}):Pair[]=>{
    if(depth>12){warnings.push('Nested BLOCK depth limit reached at '+name+'.');return [];}
    if(stack.includes(name)){warnings.push('Skipped cyclic nested BLOCK reference '+[...stack,name].join(' -> ')+'.');return [];}
    const block=blocks.get(name);
    if(!block){warnings.push('Skipped INSERT referencing missing BLOCK '+name+'.');return [];}
    if(block.xref){warnings.push('Skipped external XREF '+name+'; external drawing files are not fetched or merged automatically.');return [];}
    const output:Pair[]=[];
    for(const [childIndex,child] of block.entities.entries()){
      const get=(code:string)=>child.values.find(p=>p[0]===code)?.[1];
      let sourceIds:string[]=[];try{const raw=inheritedMetadata.__cadSourceEntityIds;sourceIds=Array.isArray(raw)?raw as string[]:typeof raw==='string'?JSON.parse(raw) as string[]:[];}catch{sourceIds=[];}
      const childMetadata:Record<string,unknown>={...inheritedMetadata,__cadSourceEntityId:sourceIds[childIndex]??get('5')??(name+'-'+childIndex)};
      delete childMetadata.__cadSourceEntityIds;
      const childLayer=get('8')||'0',resolvedLayer=childLayer==='0'?inheritedLayer:childLayer;
      if(child.type==='INSERT'){
        const nestedName=(get('2')||'').toUpperCase(),nested=blocks.get(nestedName);
        if(!nested){warnings.push('Skipped nested INSERT referencing missing BLOCK '+(get('2')||'(unnamed)')+'.');continue;}
        if(nested.xref){warnings.push('Skipped nested external XREF '+nestedName+'.');continue;}
        const at={x:Number(get('10')||0),y:Number(get('20')||0)},sx=Number(get('41')||1),sy=Number(get('42')||1),angle=Number(get('50')||0)*Math.PI/180;
        if(![at.x,at.y,sx,sy,angle].every(Number.isFinite)||sx===0||sy===0){warnings.push('Skipped nested INSERT with invalid transform.');continue;}
        const rows=Math.max(1,Math.floor(Number(get('70')||1))),columns=Math.max(1,Math.floor(Number(get('71')||1))),rowSpacing=Number(get('45')||0),columnSpacing=Number(get('44')||0);
        if(![rows,columns,rowSpacing,columnSpacing].every(Number.isFinite)||rows*columns>1000){warnings.push('Skipped oversized or invalid nested MINSERT array '+nestedName+'.');continue;}
        const cos=Math.cos(angle),sin=Math.sin(angle);
        for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
          const dx=column*columnSpacing*sx,dy=row*rowSpacing*sy;
          const cellAt={x:at.x+dx*cos-dy*sin,y:at.y+dx*sin+dy*cos};
          const nestedTransform=matrixFor(cellAt,sx,sy,angle,nested.base);
          output.push(...expandBlock(nestedName,compose(transform,nestedTransform),resolvedLayer,[...stack,name],depth+1,{...childMetadata,...metadataFor(child.values)}));
        }
        continue;
      }
      const values:Pair[]=[];
      let pending:{code:string;yCode:string;x:number;index:number}|null=null;
      for(const [code,value] of child.values){
        if(['10','11','12','13','14','15','16','17','18','19'].includes(code)){
          pending={code,yCode:String(Number(code)+10),x:Number(value),index:values.length};
          values.push([code,value]);continue;
        }
        if(pending&&code===pending.yCode){
          const x=transform.a*pending.x+transform.b*Number(value)+transform.tx;
          const y=transform.c*pending.x+transform.d*Number(value)+transform.ty;
          values[pending.index]=[pending.code,fmt(x)];
          values.push([code,fmt(y)]);pending=null;continue;
        }
        if(code==='8'&&value==='0')values.push(['8',inheritedLayer]);
        else if(code==='40'&&Number.isFinite(Number(value))&&child.type==='CIRCLE')values.push([code,fmt(Number(value)*Math.sqrt(Math.abs(transform.a*transform.d-transform.b*transform.c)))]);
        else values.push([code,value]);
      }
      if(!child.values.some(p=>p[0]==='8'))values.push(['8',resolvedLayer]);
      const sx=Math.hypot(transform.a,transform.c),sy=Math.hypot(transform.b,transform.d);
      if(Math.abs(sx-sy)>1e-9&&child.type==='CIRCLE')warnings.push('BLOCK '+name+' applies non-uniform scaling to a CIRCLE; the radius was approximated using the geometric-mean scale.');
      if(Math.abs(sx-sy)>1e-9&&child.type==='LWPOLYLINE'&&child.values.some(p=>p[0]==='42'))warnings.push('BLOCK '+name+' non-uniformly scales a bulged polyline; bulge geometry is approximate.');
      output.push(['0',child.type],...values,...(Object.keys(childMetadata).length?([['1001','RAYANAQUA_WATER'],['1000',JSON.stringify(childMetadata)]] as Pair[]):[]));
    }
    return output;
  };
  const expanded:Pair[]=[];
  for(const item of entities){
    if(item.type!=='INSERT'){expanded.push(['0',item.type],...item.values);continue;}
    const get=(code:string)=>item.values.find(p=>p[0]===code)?.[1];
    const name=(get('2')||'').toUpperCase(),block=blocks.get(name);
    if(!block){warnings.push('Skipped INSERT referencing missing BLOCK '+(get('2')||'(unnamed)')+'.');continue;}
    if(block.xref){warnings.push('Skipped external XREF '+name+'; external drawing files are not fetched or merged automatically.');continue;}
    const at={x:Number(get('10')||0),y:Number(get('20')||0)},sx=Number(get('41')||1),sy=Number(get('42')||1),angle=Number(get('50')||0)*Math.PI/180,insertLayer=get('8')||'0';
    if(![at.x,at.y,sx,sy,angle].every(Number.isFinite)||sx===0||sy===0){warnings.push('Skipped INSERT with invalid transform.');continue;}
    const rows=Math.max(1,Math.floor(Number(get('70')||1))),columns=Math.max(1,Math.floor(Number(get('71')||1))),rowSpacing=Number(get('45')||0),columnSpacing=Number(get('44')||0);
    if(![rows,columns,rowSpacing,columnSpacing].every(Number.isFinite)||rows*columns>1000){warnings.push('Skipped oversized or invalid MINSERT array '+name+'.');continue;}
    const cos=Math.cos(angle),sin=Math.sin(angle);
    for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
      const dx=column*columnSpacing*sx,dy=row*rowSpacing*sy;
      const cellAt={x:at.x+dx*cos-dy*sin,y:at.y+dx*sin+dy*cos};
      const insertMetadata=metadataFor(item.values);expanded.push(...expandBlock(name,matrixFor(cellAt,sx,sy,angle,block.base),insertLayer,[],1,insertMetadata));
    }
  }
  return [...prefix,...expanded,...suffix];
}
function sampleCatmullRom(points:{x:number;y:number}[],steps=8):{x:number;y:number}[]{
  if(points.length<3)return points;
  const out:{x:number;y:number}[]=[];
  for(let i=0;i<points.length-1;i++){
    const p0=points[Math.max(0,i-1)],p1=points[i],p2=points[i+1],p3=points[Math.min(points.length-1,i+2)];
    for(let j=0;j<steps;j++){const t=j/steps,t2=t*t,t3=t2*t;out.push({x:0.5*((2*p1.x)+(-p0.x+p2.x)*t+(2*p0.x-5*p1.x+4*p2.x-p3.x)*t2+(-p0.x+3*p1.x-3*p2.x+p3.x)*t3),y:0.5*((2*p1.y)+(-p0.y+p2.y)*t+(2*p0.y-5*p1.y+4*p2.y-p3.y)*t2+(-p0.y+3*p1.y-3*p2.y+p3.y)*t3)});}
  }
  out.push({...points[points.length-1]});return out;
}

export function exportDraftingDxf(shapes:DxfShape[], drafting:DraftingDocument, metresPerDrawingUnit=1, documentMetadata?:DxfEngineeringData):string {
  if(!Number.isFinite(metresPerDrawingUnit)||metresPerDrawingUnit<=0) throw new Error('A valid drawing calibration is required for DXF export.');
  const insunitFactors: Array<[number,number]> = [[0.0254,1],[0.3048,2],[1609.344,3],[0.001,4],[0.01,5],[1,6],[1000,7],[2.54e-8,8],[0.0000254,9],[0.9144,10],[1e-10,11],[1e-9,12],[1e-6,13],[0.1,14],[10,15],[100,16],[1e9,17],[149597870700,18],[9.460730472e15,19],[3.085677581e16,20]];
  const insunits=insunitFactors.find(([factor])=>Math.abs(factor-metresPerDrawingUnit)<1e-12)?.[1]??0;
  const layerMap = new Map(drafting.layers.map(layer => [layer.name.toUpperCase(), layer]));
  shapes.forEach(shape => { const name = shape.layer || '0'; if (!layerMap.has(name.toUpperCase())) layerMap.set(name.toUpperCase(), { name, color: '#666666', lineType: 'CONTINUOUS', lineWeightMm: 0.18, visible: true, locked: false, plot: true }); });
  drafting.annotations.forEach(item => { if (!layerMap.has(item.layer.toUpperCase())) layerMap.set(item.layer.toUpperCase(), { name: item.layer, color: '#666666', lineType: 'CONTINUOUS', lineWeightMm: 0.18, visible: true, locked: false, plot: true }); });
  const exportLayers = [...layerMap.values()];
  const lineTypes: Array<{name:string;description:string;pattern:number[]}> = [
    {name:'CONTINUOUS',description:'Solid line',pattern:[]},
    {name:'DASHED',description:'Dashed __ __ __',pattern:[4,-2]},
    {name:'CENTER',description:'Center ____ _ ____ _',pattern:[6,-2,1,-2]},
    {name:'HIDDEN',description:'Hidden __ __ __',pattern:[1.5,-1.5]},
    {name:'PHANTOM',description:'Phantom ____ _ _ ____',pattern:[6,-2,1,-2,1,-2]},
  ];
  const out:string[]=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70',String(insunits),'9','$MEASUREMENT','70','1','9','$HANDSEED','5','10000','0','ENDSEC','0','SECTION','2','TABLES','0','TABLE','2','LTYPE','5','10','100','AcDbSymbolTable','70',String(lineTypes.length)];
  for(const [index,item] of lineTypes.entries()) out.push('0','LTYPE','5',(11+index).toString(16).toUpperCase(),'100','AcDbSymbolTableRecord','100','AcDbLinetypeTableRecord','2',item.name,'70','0','3',item.description,'72','65','73',String(item.pattern.length),'40',fmt(item.pattern.reduce((sum,value)=>sum+Math.abs(value),0)),...item.pattern.flatMap(value=>['49',fmt(value),'74','0']));
  out.push('0','ENDTAB','0','TABLE','2','APPID','5','1F','100','AcDbSymbolTable','70','1','0','APPID','5','21','100','AcDbSymbolTableRecord','100','AcDbRegAppTableRecord','2','RAYANAQUA_WATER','70','0','0','ENDTAB');
  out.push('0','TABLE','2','LAYER','5','22','100','AcDbSymbolTable','70',String(exportLayers.length));
  for(const [index,layer] of exportLayers.entries()) out.push('0','LAYER','5',(256+index).toString(16).toUpperCase(),'100','AcDbSymbolTableRecord','100','AcDbLayerTableRecord','2',layer.name,'70',layer.locked?'4':'0','62',layer.visible? '7':'-7','420',String(parseInt(layer.color.slice(1),16)),'6',layer.lineType,'370',String(Math.round(layer.lineWeightMm*100)),'290',layer.plot?'1':'0');
  out.push('0','ENDTAB','0','TABLE','2','DIMSTYLE','5','23','100','AcDbSymbolTable','70','1',
    '0','DIMSTYLE','105','24','100','AcDbSymbolTableRecord','100','AcDbDimStyleTableRecord','2','Standard','70','0',
    '40','1','41','2.5','42','0.625','43','3.75','44','1.25','140','2.5','141','2.5','147','0.625','71','0','72','0','73','0','74','0','77','1','78','0',
    '0','ENDTAB','0','ENDSEC');
  let nextEntityHandle=4096;
  const emitEntity=(kind:string,values:(string|number)[])=>entity(kind,values,(nextEntityHandle++).toString(16).toUpperCase());
  const model = (p:{x:number;y:number})=>({x:p.x/metresPerDrawingUnit,y:p.y/metresPerDrawingUnit});
  const xdataPairs=(metadata:DxfEngineeringData)=>{
    const serialized=JSON.stringify(metadata),encoder=new TextEncoder();
    if(encoder.encode(serialized).length>16000)throw new Error('DXF annotation metadata exceeds the XDATA limit.');
    const pairs=['1001','RAYANAQUA_WATER'];let chunk='';
    for(const character of serialized){if(encoder.encode(chunk+character).length>240){pairs.push('1000',chunk);chunk=character;}else chunk+=character;}
    if(chunk)pairs.push('1000',chunk);
    return pairs;
  };
  type ExportBlockEntity={id?:string;type:string;points?:{x:number;y:number}[];radius?:number;bulges?:number[];layer?:string};
  type ExportBlockDefinition={id:string;name:string;basePoint:{x:number;y:number};entities:ExportBlockEntity[];attributeDefinitions?:Array<{tag:string;prompt?:string;defaultValue?:string;required?:boolean}>};
  type ExportBlockInstance={id:string;definitionId:string;name?:string;entityIds?:string[];insertion:{x:number;y:number};rotationDeg?:number;scaleX?:number;scaleY?:number;attributes?:Record<string,string>;visible?:boolean;locked?:boolean;source?:string;status?:string;revision?:string|null};
  const parseMetadataArray=<T,>(key:string):T[]=>{try{const parsed=JSON.parse(String(documentMetadata?.[key]??'[]'));return Array.isArray(parsed)?parsed as T[]:[];}catch{return [];}};
  const blockDefinitions=parseMetadataArray<ExportBlockDefinition>('cadBlockDefinitionsJson'),blockInstances=parseMetadataArray<ExportBlockInstance>('cadBlockInstancesJson');
  const validBlockDefinitions=new Map(blockDefinitions.filter(block=>block&&block.id&&block.name&&Array.isArray(block.entities)).map(block=>[block.id,block]));
  const validBlockInstances=blockInstances.filter(instance=>instance.visible!==false&&validBlockDefinitions.has(instance.definitionId)&&instance.insertion&&Number.isFinite(instance.insertion.x)&&Number.isFinite(instance.insertion.y));
  const nativeInstanceIds=new Set(validBlockInstances.map(instance=>instance.id));
  const dimensionAnnotations=drafting.annotations.filter((item):item is Extract<DraftAnnotation,{kind:'linear'|'aligned'|'angular'|'radial'}>=>item.kind==='linear'||item.kind==='aligned'||item.kind==='angular'||item.kind==='radial');
  const dimensionBlockNames=new Map(dimensionAnnotations.map((item,index)=>[item.id,'*D'+(index+1)]));
  out.push('0','SECTION','2','BLOCKS');
  for(const block of validBlockDefinitions.values()){
    out.push('0','BLOCK','5',(nextEntityHandle++).toString(16).toUpperCase(),'100','AcDbEntity','8','0','100','AcDbBlockBegin','2',block.name,'70','0','10',fmt(block.basePoint.x/metresPerDrawingUnit),'20',fmt(block.basePoint.y/metresPerDrawingUnit),'30','0');
    for(const item of block.entities){
      const points=(item.points??[]).map(point=>({x:point.x/metresPerDrawingUnit,y:point.y/metresPerDrawingUnit})),layer=item.layer||'0';
      if(item.type==='line'&&points.length>=2)out.push(...emitEntity('LINE',['8',layer,'10',fmt(points[0].x),'20',fmt(points[0].y),'11',fmt(points[1].x),'21',fmt(points[1].y)]));
      else if(item.type==='circle'&&points.length>=1)out.push(...emitEntity('CIRCLE',['8',layer,'10',fmt(points[0].x),'20',fmt(points[0].y),'40',fmt((item.radius??0)/metresPerDrawingUnit)]));
      else if((item.type==='polyline'||item.type==='rect')&&points.length>=2){const closed=item.type==='rect'||(points.length>2&&Math.hypot(points[0].x-points[points.length-1].x,points[0].y-points[points.length-1].y)<1e-9);out.push(...emitEntity('LWPOLYLINE',['8',layer,'90',String(points.length),'70',closed?'1':'0']));points.forEach((point,index)=>out.push('10',fmt(point.x),'20',fmt(point.y),...(item.bulges?.[index]?[ '42',fmt(item.bulges[index]) ]:[])));}
    }
    out.push('0','ENDBLK','5',(nextEntityHandle++).toString(16).toUpperCase(),'100','AcDbEntity','8','0','100','AcDbBlockEnd');
  }
  const dimensionPaperScale=Number(drafting.sheet.scale.split(':')[1])||100,dimensionArrow=(drafting.dimensionStyle?.arrowSizeMm??2.5)*dimensionPaperScale/1000/metresPerDrawingUnit,dimensionTextHeight=(drafting.dimensionStyle?.textHeightMm??2.5)*dimensionPaperScale/1000/metresPerDrawingUnit;
  for(const item of dimensionAnnotations){
    const name=dimensionBlockNames.get(item.id)!;
    out.push('0','BLOCK','5',(nextEntityHandle++).toString(16).toUpperCase(),'100','AcDbEntity','8','0','100','AcDbBlockBegin','2',name,'70','1','10','0','20','0','30','0');
    const blockLine=(layer:string,a:{x:number;y:number},b:{x:number;y:number})=>out.push(...emitEntity('LINE',['8',layer,'10',fmt(a.x),'20',fmt(a.y),'11',fmt(b.x),'21',fmt(b.y)]));
    const blockText=(layer:string,at:{x:number;y:number},label:string,rotation=0)=>out.push(...emitEntity('TEXT',['8',layer,'10',fmt(at.x),'20',fmt(at.y),'40',fmt(dimensionTextHeight),'1',label,'50',fmt(rotation)]));
    if(item.kind==='linear'||item.kind==='aligned'){
      const a=model(item.a),b=model(item.b),dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1,nx=-dy/length,ny=dx/length,offset=item.offsetM/metresPerDrawingUnit;
      let p1:{x:number;y:number},p2:{x:number;y:number};
      if(item.kind==='aligned'){p1={x:a.x+nx*offset,y:a.y+ny*offset};p2={x:b.x+nx*offset,y:b.y+ny*offset};}
      else if(Math.abs(dx)>=Math.abs(dy)){p1={x:a.x,y:a.y+offset};p2={x:b.x,y:a.y+offset};}
      else {p1={x:a.x+offset,y:a.y};p2={x:a.x+offset,y:b.y};}
      const segmentLength=Math.hypot(p2.x-p1.x,p2.y-p1.y)||1,ux=(p2.x-p1.x)/segmentLength,uy=(p2.y-p1.y)/segmentLength,wing=dimensionArrow*0.35;
      blockLine(item.layer,a,p1);blockLine(item.layer,b,p2);blockLine(item.layer,p1,p2);
      for(const [point,sign] of [[p1,1],[p2,-1]] as Array<[{x:number;y:number},number]>){for(const side of [-1,1])blockLine(item.layer,point,{x:point.x+ux*dimensionArrow*sign+nx*wing*side,y:point.y+uy*dimensionArrow*sign+ny*wing*side});}
      const measured=item.kind==='aligned'?length:(Math.abs(dx)>=Math.abs(dy)?Math.abs(dx):Math.abs(dy)),label=item.textOverride||measured.toFixed(item.precision)+(drafting.dimensionStyle?.suffix??''),mid={x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2};
      blockText(item.layer,mid,label,item.textRotationDeg??0);
    }else if(item.kind==='angular'){
      const vertex=model(item.vertex),rayA=model(item.rayA),rayB=model(item.rayB),start=Math.atan2(rayA.y-vertex.y,rayA.x-vertex.x),sweep=measureAngularDimension(item),end=start+sweep,radius=Math.max(dimensionArrow*3,Math.abs(item.offsetM/metresPerDrawingUnit)),midAngle=start+sweep/2;
      const startPoint={x:vertex.x+radius*Math.cos(start),y:vertex.y+radius*Math.sin(start)},endPoint={x:vertex.x+radius*Math.cos(end),y:vertex.y+radius*Math.sin(end)},textAt={x:vertex.x+radius*Math.cos(midAngle),y:vertex.y+radius*Math.sin(midAngle)};
      blockLine(item.layer,vertex,startPoint);blockLine(item.layer,vertex,endPoint);
      out.push(...emitEntity('ARC',['8',item.layer,'10',fmt(vertex.x),'20',fmt(vertex.y),'40',fmt(radius),'50',fmt(start*180/Math.PI),'51',fmt(end*180/Math.PI),'100','AcDbArc']));
      for(const [point,angle] of [[startPoint,start+Math.PI/2],[endPoint,end-Math.PI/2]] as Array<[{x:number;y:number},number]>){for(const side of [-1,1])blockLine(item.layer,point,{x:point.x+dimensionArrow*Math.cos(angle+side*0.45),y:point.y+dimensionArrow*Math.sin(angle+side*0.45)});}
      const degrees=sweep*180/Math.PI;blockText(item.layer,textAt,degrees.toFixed(item.precision)+'°',midAngle*180/Math.PI);
    }else{
      const center=model(item.center),radius=item.radiusM/metresPerDrawingUnit,angle=item.leaderAngleRad,dir={x:Math.cos(angle),y:Math.sin(angle)},start=item.dimensionType==='diameter'?{x:center.x-radius*dir.x,y:center.y-radius*dir.y}:center,end={x:center.x+radius*dir.x,y:center.y+radius*dir.y},textAt={x:end.x+dimensionArrow*1.8*dir.x,y:end.y+dimensionArrow*1.8*dir.y};
      blockLine(item.layer,start,end);
      for(const side of [-1,1])blockLine(item.layer,end,{x:end.x-dimensionArrow*dir.x+dimensionArrow*0.35*(-dir.y)*side,y:end.y-dimensionArrow*dir.y+dimensionArrow*0.35*dir.x*side});
      const value=item.dimensionType==='diameter'?radius*2:radius,label=(item.dimensionType==='diameter'?'Ø ':'R ')+value.toFixed(item.precision)+(drafting.dimensionStyle?.suffix??'');
      blockText(item.layer,textAt,label,angle*180/Math.PI);
    }
    out.push('0','ENDBLK','5',(nextEntityHandle++).toString(16).toUpperCase(),'100','AcDbEntity','8','0','100','AcDbBlockEnd');
  }
  out.push('0','ENDSEC','0','SECTION','2','ENTITIES');
  const emitBlockInsert=(instance:ExportBlockInstance)=>{
    const block=validBlockDefinitions.get(instance.definitionId);if(!block)return;
    const layer=shapes.find(shape=>shape.blockInstanceId===instance.id)?.layer||'0';
    const metadata={__cadBlockDefinitionId:block.id,__cadBlockInstanceId:instance.id,__cadBlockName:block.name,__cadSourceEntityIds:JSON.stringify(instance.entityIds??[]),__cadBlockAttributesJson:JSON.stringify(instance.attributes??{}),...(instance.source?{__cadXrefSource:instance.source}:{}),...(instance.status?{__cadXrefStatus:instance.status}:{}),...(instance.revision?{__cadXrefRevision:instance.revision}:{}),__cadXrefLocked:instance.locked===true,...(validBlockInstances[0]?.id===instance.id&&documentMetadata?{__cadDocumentMetadata:JSON.stringify(documentMetadata)}:{})};
    const values=['8',layer,'2',block.name,'10',fmt(instance.insertion.x/metresPerDrawingUnit),'20',fmt(instance.insertion.y/metresPerDrawingUnit),'30','0','41',fmt(instance.scaleX??1),'42',fmt(instance.scaleY??1),'43','1','50',fmt(instance.rotationDeg??0)];
    out.push(...emitEntity('INSERT',values),...xdataPairs(metadata));
  };
  validBlockInstances.forEach(emitBlockInsert);
  const annotationGraphic=(kind:string,values:(string|number)[])=>out.push(...emitEntity(kind,values),...xdataPairs({__cadAnnotationGraphic:true}));
  const emitPreservedNative=(record:DxfNativeRecord,sourceId:string)=>{
    const handle=(nextEntityHandle++).toString(16).toUpperCase();
    out.push('0',record.type,'5',handle,'100','AcDbEntity','8',record.layer||'0');
    for(const [code,value] of record.pairs){if(code==='5'||code==='8'||(code==='100'&&value==='AcDbEntity'))continue;out.push(code,value);}
    out.push(...xdataPairs({__cadSourceEntityId:sourceId,__cadNativeEntityPreserved:true}));
  };
  for(const [shapeIndex,shape] of shapes.entries()){
    const layer=shape.layer||'0';
    if(shape.blockInstanceId&&nativeInstanceIds.has(shape.blockInstanceId))continue;
    if(shape.nativeRecord && shape.nativeFingerprint===dxfShapeFingerprint(shape) && ['SPLINE','ELLIPSE','HATCH'].includes(shape.nativeRecord.type)){
      emitPreservedNative(shape.nativeRecord,shape.id); continue;
    }
    if(shape.hatch&&shape.type==='polyline'&&shape.closed&&shape.points.length>=3){
      const pattern=shape.hatch.pattern,angles=pattern==='ANSI31'?[45]:pattern==='ANSI32'?[45,135]:pattern==='ANSI33'?[45,90,135]:[],hatchPoints=shape.points.slice();
      if(hatchPoints.length>2&&Math.hypot(hatchPoints[0].x-hatchPoints[hatchPoints.length-1].x,hatchPoints[0].y-hatchPoints[hatchPoints.length-1].y)<1e-9)hatchPoints.pop();
      const hatchValues:(string|number)[]=['8',layer,'2',pattern,'70',pattern==='SOLID'?'1':'0','71','0','91','1','92','2','72','0','73','1','93',String(hatchPoints.length)];
      hatchPoints.forEach(point=>hatchValues.push('10',fmt(point.x/metresPerDrawingUnit),'20',fmt(point.y/metresPerDrawingUnit)));
      hatchValues.push('97','0','75','0','76',pattern==='SOLID'?'1':'1','41',fmt(shape.hatch.scale),'52',fmt(shape.hatch.angle),'77','0','78',String(angles.length));
      angles.forEach(angle=>hatchValues.push('53',fmt(angle),'43','0','44','0','45','0','46',fmt(0.1*shape.hatch!.scale),'79','0'));
      hatchValues.push('98','0');
      out.push(...emitEntity('HATCH',hatchValues),...xdataPairs({__cadSourceEntityId:shape.id,__cadNativeEntityPreserved:false}));
      continue;
    }
    const appendEngineeringXData=()=>{
      const metadata={...(shape.engineeringData||{}),...(shape.blockDefinitionId?{__cadBlockDefinitionId:shape.blockDefinitionId}:{}),...(shape.blockInstanceId?{__cadBlockInstanceId:shape.blockInstanceId}:{}),...(shape.blockName?{__cadBlockName:shape.blockName}:{}),__cadSourceEntityId:shape.id,...(shapeIndex===0&&documentMetadata?{__cadDocumentMetadata:JSON.stringify(documentMetadata)}:{})};
      if(!Object.keys(metadata).length)return;
      const serialized=JSON.stringify(metadata);
      const encoder=new TextEncoder();
      if(encoder.encode(serialized).length>16000)throw new Error('Engineering metadata for '+shape.id+' exceeds the DXF XDATA limit.');
      out.push('1001','RAYANAQUA_WATER');
      // DXF XDATA strings are limited to 255 bytes. Split on Unicode code
      // points so UTF-8 descriptions/tags remain valid after external CAD edits.
      let chunk='';
      for(const character of serialized){
        if(encoder.encode(chunk+character).length>240){out.push('1000',chunk);chunk=character;}
        else chunk+=character;
      }
      if(chunk)out.push('1000',chunk);
    };
    if(shape.type==='polyline'&&shape.ellipse){const e=shape.ellipse;out.push(...emitEntity('ELLIPSE',['8',layer,'10',fmt(e.center.x),'20',fmt(e.center.y),'11',fmt(e.majorRadius*Math.cos(e.rotationRad)),'21',fmt(e.majorRadius*Math.sin(e.rotationRad)),'40',fmt(e.minorRadius/e.majorRadius),'41','0','42',fmt(Math.PI*2)]));appendEngineeringXData();continue;}
    if(shape.type==='line') out.push(...emitEntity('LINE',['8',layer,'10',fmt(shape.points[0].x),'20',fmt(shape.points[0].y),'11',fmt(shape.points[1].x),'21',fmt(shape.points[1].y)]));
    else if(shape.type==='circle') out.push(...emitEntity('CIRCLE',['8',layer,'10',fmt(shape.points[0].x),'20',fmt(shape.points[0].y),'40',fmt(shape.radius||1)]));
    else {
      const pts=shape.type==='rect'?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y}]:shape.points;
      const isClosed=shape.type==='rect'||(pts.length>2&&Math.hypot(pts[0].x-pts[pts.length-1].x,pts[0].y-pts[pts.length-1].y)<=1e-9);
      out.push(...emitEntity('LWPOLYLINE',['8',layer,'90',pts.length,'70',isClosed?'1':'0']));
      pts.forEach((p,i)=>out.push('10',fmt(p.x),'20',fmt(p.y),...(shape.bulges?.[i]?[ '42',fmt(shape.bulges[i]) ]:[])));
    }
    appendEngineeringXData();
  }
  const textEntity=(at:{x:number;y:number},text:string,height:number,layer:string,rotation=0,annotation?:DraftAnnotation)=>out.push(...emitEntity('TEXT',['8',layer,'10',fmt(at.x),'20',fmt(at.y),'40',fmt(height),'1',text.replace(/\n/g,' '),'50',fmt(rotation)]),...(annotation?xdataPairs({__cadAnnotationJson:JSON.stringify(annotation)}):[]));
  for(const item of drafting.annotations){
    if(item.kind==='linear'||item.kind==='aligned'){
      const a=model(item.a),b=model(item.b),dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy),nx=-dy/(length||1),ny=dx/(length||1),offset=item.offsetM/metresPerDrawingUnit;
      const textAt=item.kind==='aligned'?{x:(a.x+b.x)/2+nx*offset,y:(a.y+b.y)/2+ny*offset}:Math.abs(dx)>=Math.abs(dy)?{x:(a.x+b.x)/2,y:a.y+offset}:{x:a.x+offset,y:(a.y+b.y)/2},angle=item.kind==='aligned'?Math.atan2(dy,dx)*180/Math.PI:0,measurement=item.kind==='aligned'?length:(Math.abs(dx)>=Math.abs(dy)?Math.abs(dx):Math.abs(dy));
      const values=['8',item.layer,'2',dimensionBlockNames.get(item.id)??'*D1','70',item.kind==='aligned'?'1':'0','10',fmt(textAt.x),'20',fmt(textAt.y),'11',fmt(textAt.x),'21',fmt(textAt.y),'13',fmt(a.x),'23',fmt(a.y),'14',fmt(b.x),'24',fmt(b.y),'42',fmt(measurement),'50',fmt(angle),'1',item.textOverride||'<>','3','Standard','100',item.kind==='aligned'?'AcDbAlignedDimension':'AcDbRotatedDimension'];
      out.push(...emitEntity('DIMENSION',values),...xdataPairs({__cadAnnotationJson:JSON.stringify(item)}));continue;
    }
    if(item.kind==='angular'){
      const vertex=model(item.vertex),rayA=model(item.rayA),rayB=model(item.rayB),start=Math.atan2(rayA.y-vertex.y,rayA.x-vertex.x),degrees=measureAngularDimension(item)*180/Math.PI,textAt={x:vertex.x+Math.max(dimensionArrow*3,Math.abs(item.offsetM/metresPerDrawingUnit))*Math.cos(start+degrees*Math.PI/360),y:vertex.y+Math.max(dimensionArrow*3,Math.abs(item.offsetM/metresPerDrawingUnit))*Math.sin(start+degrees*Math.PI/360)};
      const values=['8',item.layer,'2',dimensionBlockNames.get(item.id)??'*D1','70','2','10',fmt(textAt.x),'20',fmt(textAt.y),'11',fmt(textAt.x),'21',fmt(textAt.y),'13',fmt(rayA.x),'23',fmt(rayA.y),'14',fmt(rayB.x),'24',fmt(rayB.y),'15',fmt(vertex.x),'25',fmt(vertex.y),'42',fmt(degrees),'1','<>','3','Standard','100','AcDb2LineAngularDimension'];
      out.push(...emitEntity('DIMENSION',values),...xdataPairs({__cadAnnotationJson:JSON.stringify(item)}));continue;
    }
    if(item.kind==='radial'){
      const center=model(item.center),radius=item.radiusM/metresPerDrawingUnit,angle=item.leaderAngleRad,dir={x:Math.cos(angle),y:Math.sin(angle)},end={x:center.x+radius*dir.x,y:center.y+radius*dir.y},textAt={x:end.x+dimensionArrow*1.8*dir.x,y:end.y+dimensionArrow*1.8*dir.y},diameter=item.dimensionType==='diameter',measurement=diameter?radius*2:radius;
      const values=['8',item.layer,'2',dimensionBlockNames.get(item.id)??'*D1','70',diameter?'3':'4','10',fmt(textAt.x),'20',fmt(textAt.y),'11',fmt(textAt.x),'21',fmt(textAt.y),'15',fmt(center.x),'25',fmt(center.y),'40',fmt(radius),'42',fmt(measurement),'1','<>','3','Standard','100',diameter?'AcDbDiametricDimension':'AcDbRadialDimension'];
      out.push(...emitEntity('DIMENSION',values),...xdataPairs({__cadAnnotationJson:JSON.stringify(item)}));continue;
    }
    if(item.kind==='text') textEntity(model(item.at),item.text,item.heightMm*(Number(drafting.sheet.scale.split(':')[1])||100)/1000/metresPerDrawingUnit,item.layer,item.rotationDeg,item);
    else if(item.kind==='leader'){
      const pts=item.points.map(model); annotationGraphic('LWPOLYLINE',['8',item.layer,'90',pts.length,'70','0',...pts.flatMap(p=>['10',fmt(p.x),'20',fmt(p.y)])]);
      const last=pts[pts.length-1]; textEntity({x:last.x+0.5,y:last.y+0.5},item.text,item.textHeightMm*(Number(drafting.sheet.scale.split(':')[1])||100)/1000/metresPerDrawingUnit,item.layer,0,item);
    } else if(item.kind==='radial'){
      const circle=item.circleId?shapes.find(shape=>shape.id===item.circleId&&shape.type==='circle'):undefined;
      const center=circle?.points[0]||model(item.center),radius=circle?.radius??item.radiusM/metresPerDrawingUnit,angle=item.leaderAngleRad;
      const edge={x:center.x+Math.cos(angle)*radius,y:center.y+Math.sin(angle)*radius},opposite={x:center.x-Math.cos(angle)*radius,y:center.y-Math.sin(angle)*radius};
      if(item.dimensionType==='diameter')annotationGraphic('LINE',['8',item.layer,'10',fmt(opposite.x),'20',fmt(opposite.y),'11',fmt(edge.x),'21',fmt(edge.y)]);
      else annotationGraphic('LINE',['8',item.layer,'10',fmt(center.x),'20',fmt(center.y),'11',fmt(edge.x),'21',fmt(edge.y)]);
      const currentRadius=radius*metresPerDrawingUnit,label=(item.dimensionType==='radius'?'R ':'Ø ')+(item.dimensionType==='radius'?currentRadius:currentRadius*2).toFixed(item.precision);
      textEntity({x:edge.x+0.2,y:edge.y+0.2},label,2.5*(Number(drafting.sheet.scale.split(':')[1])||100)/1000/metresPerDrawingUnit,item.layer,0,item);
    } else if(item.kind==='angular'){
      const resolved=resolveAssociativeAngularDimension(item,shapes,metresPerDrawingUnit),vertex=model(resolved.vertex),rayA=model(resolved.rayA),rayB=model(resolved.rayB),start=Math.atan2(rayA.y-vertex.y,rayA.x-vertex.x);
      const end=Math.atan2(rayB.y-vertex.y,rayB.x-vertex.x),tau=Math.PI*2;
      const sweep=((end-start+Math.PI*3)%tau)-Math.PI,radius=item.offsetM/metresPerDrawingUnit,arcPoints=Array.from({length:25},(_,i)=>({x:vertex.x+Math.cos(start+sweep*i/24)*radius,y:vertex.y+Math.sin(start+sweep*i/24)*radius}));
      annotationGraphic('LINE',['8',item.layer,'10',fmt(vertex.x),'20',fmt(vertex.y),'11',fmt(rayA.x),'21',fmt(rayA.y)]);
      annotationGraphic('LINE',['8',item.layer,'10',fmt(vertex.x),'20',fmt(vertex.y),'11',fmt(rayB.x),'21',fmt(rayB.y)]);
      annotationGraphic('LWPOLYLINE',['8',item.layer,'90',String(arcPoints.length),'70','0',...arcPoints.flatMap(p=>['10',fmt(p.x),'20',fmt(p.y)])]);
      const degrees=measureAngularDimension(resolved)*180/Math.PI,middle=arcPoints[Math.floor(arcPoints.length/2)];
      textEntity(middle,degrees.toFixed(item.precision)+'°',2.5*(Number(drafting.sheet.scale.split(':')[1])||100)/1000/metresPerDrawingUnit,item.layer,0,item);
    } else {
      const a=model(item.a),b=model(item.b),dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len,off=item.offsetM/metresPerDrawingUnit;
      const p1={x:a.x+nx*off,y:a.y+ny*off},p2={x:b.x+nx*off,y:b.y+ny*off};
      const denominator=Number(drafting.sheet.scale.split(':')[1])||100,style=drafting.dimensionStyle;
      const extOffset=(style?.extensionOffsetMm||1)*denominator/1000/metresPerDrawingUnit,extBeyond=(style?.extensionBeyondMm||1.5)*denominator/1000/metresPerDrawingUnit;
      const e1={x:a.x+nx*extOffset,y:a.y+ny*extOffset},e2={x:b.x+nx*extOffset,y:b.y+ny*extOffset},e1End={x:p1.x+nx*extBeyond,y:p1.y+ny*extBeyond},e2End={x:p2.x+nx*extBeyond,y:p2.y+ny*extBeyond};
      for(const [s,e] of [[e1,e1End],[e2,e2End],[p1,p2]]) annotationGraphic('LINE',['8',item.layer,'10',fmt(s.x),'20',fmt(s.y),'11',fmt(e.x),'21',fmt(e.y)]);
      const arrow=(style?.arrowSizeMm||2.5)*denominator/1000/metresPerDrawingUnit,ux=dx/len,uy=dy/len;
      for(const [p,sign] of [[p1,1],[p2,-1]] as Array<[{x:number;y:number},number]>){
        for(const side of [-1,1]){const end={x:p.x+ux*arrow*sign+nx*arrow*0.5*side,y:p.y+uy*arrow*sign+ny*arrow*0.5*side};annotationGraphic('LINE',['8',item.layer,'10',fmt(p.x),'20',fmt(p.y),'11',fmt(end.x),'21',fmt(end.y)]);}
      }
      const label=item.textOverride||((item.kind==='aligned'?Math.hypot(item.b.x-item.a.x,item.b.y-item.a.y):Math.abs(item.b.x-item.a.x)).toFixed(item.precision));
      textEntity({x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2},label,(style?.textHeightMm||2.5)*denominator/1000/metresPerDrawingUnit,item.layer,item.textRotationDeg||0,item);
    }
  }
  out.push('0','ENDSEC','0','EOF');
  return out.join('\n');
}

function hatchEdgeBoundary(values: Pair[]): {points:{x:number;y:number}[];closed:boolean}[] {
  const loops:{points:{x:number;y:number}[];closed:boolean}[]=[];
  const starts=values.map((pair,index)=>pair[0]==='92'?index:-1).filter(index=>index>=0);
  for(let loopIndex=0;loopIndex<starts.length;loopIndex++){
    const from=starts[loopIndex],to=starts[loopIndex+1]??values.length,loop=values.slice(from,to);
    const flags=Number(loop[0]?.[1]||0),edgeMarker=loop.findIndex((pair,index)=>index>0&&pair[0]==='72');
    if(edgeMarker>=0&&loop[edgeMarker][1]==='0'){
      const countIndex=loop.findIndex((pair,index)=>index>edgeMarker&&pair[0]==='93'),count=countIndex>=0?Number(loop[countIndex][1]):0;
      const points:{x:number;y:number}[]=[];let x:number|null=null;const bulges:number[]=[];
      for(let i=countIndex+1;i<loop.length&&points.length<count;i++){
        const [code,value]=loop[i];
        if(code==='10')x=Number(value);
        else if(code==='20'&&x!==null){points.push({x,y:Number(value)});bulges.push(0);x=null;}
        else if(code==='42'&&bulges.length)bulges[bulges.length-1]=Number(value);
      }
      if(points.length>=3){if(Math.hypot(points[0].x-points[points.length-1].x,points[0].y-points[points.length-1].y)>1e-9)points.push({...points[0]});loops.push({points,closed:true});}
      continue;
    }
    const countIndex=loop.findIndex((pair,index)=>index>0&&pair[0]==='93'),count=countIndex>=0?Number(loop[countIndex][1]):0;
    let cursor=countIndex+1;const points:{x:number;y:number}[]=[];
    for(let edge=0;edge<count&&cursor<loop.length;edge++){
      while(cursor<loop.length&&loop[cursor][0]!=='72')cursor++;
      if(cursor>=loop.length)break;
      const edgeType=Number(loop[cursor++][1]),edgeStart=cursor;
      while(cursor<loop.length&&loop[cursor][0]!=='72'&&loop[cursor][0]!=='97'&&loop[cursor][0]!=='92')cursor++;
      const data=loop.slice(edgeStart,cursor),get=(code:string)=>data.find(pair=>pair[0]===code)?.[1],num=(code:string)=>Number(get(code)||0);
      const append=(point:{x:number;y:number})=>{const last=points[points.length-1];if(!last||Math.hypot(last.x-point.x,last.y-point.y)>1e-9)points.push(point);};
      if(edgeType===1){append({x:num('10'),y:num('20')});append({x:num('11'),y:num('21')});}
      else if(edgeType===2){
        const cx=num('10'),cy=num('20'),radius=num('40'),start=num('50')*Math.PI/180,end=num('51')*Math.PI/180,ccw=num('73')!==0;
        let sweep=ccw?end-start:start-end;if(sweep<=0)sweep+=Math.PI*2;
        const steps=Math.max(8,Math.ceil(sweep/(Math.PI/24)));
        for(let i=0;i<=steps;i++){const angle=start+(ccw?1:-1)*sweep*i/steps;append({x:cx+radius*Math.cos(angle),y:cy+radius*Math.sin(angle)});}
      } else if(edgeType===3){
        const cx=num('10'),cy=num('20'),mx=num('11'),my=num('21'),ratio=num('40'),start=num('50'),end=num('51'),ccw=num('73')!==0;
        const major=Math.hypot(mx,my),rotation=Math.atan2(my,mx);let sweep=ccw?end-start:start-end;if(sweep<=0)sweep+=Math.PI*2;
        const steps=Math.max(12,Math.ceil(sweep/(Math.PI/24)));
        for(let i=0;i<=steps;i++){const angle=start+(ccw?1:-1)*sweep*i/steps;append({x:cx+major*Math.cos(angle)*Math.cos(rotation)-major*ratio*Math.sin(angle)*Math.sin(rotation),y:cy+major*Math.cos(angle)*Math.sin(rotation)+major*ratio*Math.sin(angle)*Math.cos(rotation)});}
      } else if(edgeType===4){
        const control:{x:number;y:number}[]=[];let x:number|null=null;
        for(const [code,value] of data){if(code==='10')x=Number(value);else if(code==='20'&&x!==null){control.push({x,y:Number(value)});x=null;}}
        const fit:{x:number;y:number}[]=[];x=null;
        for(const [code,value] of data){if(code==='11')x=Number(value);else if(code==='21'&&x!==null){fit.push({x,y:Number(value)});x=null;}}
        const sampled=sampleCatmullRom(fit.length>=2?fit:control,12);sampled.forEach(append);
      }
    }
    if(points.length>=3){if(Math.hypot(points[0].x-points[points.length-1].x,points[0].y-points[points.length-1].y)>1e-9)points.push({...points[0]});loops.push({points,closed:true});}
    void flags;
  }
  return loops;
}

export function importDraftingDxf(source:string, metresPerDrawingUnit?:number, scaleDenominator=100):DxfImportResult {
  if(source.startsWith('AutoCAD Binary DXF')||source.includes('\0')) throw new Error('Binary DXF is not supported. Export the drawing as ASCII DXF and import it again.');
  if(metresPerDrawingUnit!==undefined&&(!Number.isFinite(metresPerDrawingUnit)||metresPerDrawingUnit<=0)) throw new Error('Drawing calibration must be positive.');
  if(!Number.isFinite(scaleDenominator)||scaleDenominator<=0) throw new Error('Drawing scale denominator must be positive.');
  const warnings:string[]=[];
  const rawPairs=pairsOf(source);
  const nativeDocument=readNativeRecords(rawPairs);
  const unitHeader=rawPairs.findIndex(pair=>pair[0]==='9'&&pair[1]==='$INSUNITS');
  const declaredUnits=unitHeader>=0?Number(rawPairs.slice(unitHeader+1).find(pair=>pair[0]==='70')?.[1]):0;
  const metresByInsunits:Record<number,number>={1:0.0254,2:0.3048,3:1609.344,4:0.001,5:0.01,6:1,7:1000,8:1e-6,9:0.0000254,10:0.9144,11:1e-10,12:1e-9,13:1e-6,14:0.1,15:10,16:100,17:1e9};
  const detectedMetresPerDrawingUnit=metresPerDrawingUnit??metresByInsunits[declaredUnits]??null;
  const effectiveMetresPerDrawingUnit=detectedMetresPerDrawingUnit??1;
  const fileMetresPerUnit=metresByInsunits[declaredUnits];
  if(metresPerDrawingUnit!==undefined&&fileMetresPerUnit&&Math.abs(metresPerDrawingUnit-fileMetresPerUnit)>Math.max(1e-12,fileMetresPerUnit*1e-6))warnings.push('DXF $INSUNITS metadata conflicts with the active project calibration; the project calibration was used for imported annotations.');
  if(detectedMetresPerDrawingUnit===null)warnings.push('DXF does not declare a recognized $INSUNITS value; annotations are interpreted using a temporary 1 metre per drawing unit assumption. Calibrate the drawing before engineering measurements.');
  const pairs=expandBlockInserts(normalizeLegacyPolylines(rawPairs, warnings), warnings);
  const importedLayers:DraftLayer[]=[];
  const indexedColors:Record<number,string>={1:'#ff0000',2:'#ffff00',3:'#00ff00',4:'#00ffff',5:'#0000ff',6:'#ff00ff',7:'#222222'};
  const supportedLineTypes=new Set(['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM']);
  for(let i=0;i<pairs.length;i++){
    if(pairs[i][0]!=='0'||pairs[i][1]!=='LAYER')continue;
    const values:Pair[]=[];
    for(let j=i+1;j<pairs.length&&pairs[j][0]!=='0';j++)values.push(pairs[j]);
    const get=(code:string)=>values.find(pair=>pair[0]===code)?.[1];
    const name=get('2')||'0';
    const trueColor=Number(get('420'));
    const colorIndex=Math.abs(Number(get('62')||7));
    const color=Number.isFinite(trueColor)&&get('420')!==undefined?'#'+Math.max(0,trueColor).toString(16).padStart(6,'0').slice(-6):(indexedColors[colorIndex]||'#666666');
    const requestedLineType=(get('6')||'CONTINUOUS').toUpperCase();
    const lineType=supportedLineTypes.has(requestedLineType)?requestedLineType as DraftLayer['lineType']:'CONTINUOUS';
    if(lineType!==requestedLineType)warnings.push('Layer '+name+' uses unsupported DXF linetype '+requestedLineType+'; imported as CONTINUOUS.');
    const rawWeight=Number(get('370')||18);
    const lineWeightMm=rawWeight>=0?Math.min(2.11,Math.max(0,rawWeight/100)):0.18;
    const flags=Number(get('70')||0);
    importedLayers.push({name,color,lineType,lineWeightMm,visible:Number(get('62')||7)>=0,locked:(flags&4)!==0,plot:get('290')===undefined?true:get('290')!=='0'});
  }
  const start=pairs.findIndex(p=>p[0]==='2'&&p[1]==='ENTITIES');
  if(start<0) throw new Error('DXF ENTITIES section not found.');
  const shapes:DxfShape[]=[],annotations:DraftAnnotation[]=[],layers=new Set<string>();
  let current:{type:string;values:Pair[]}|null=null,seq=0;
  // Each import batch needs its own ID namespace: drawings may import several DXFs
  // (including a round-trip export) into one document, so DXF-1 style IDs collide.
  const importIdPrefix=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;
  const flush=()=>{
    if(!current)return;
    const importedShapeCount=shapes.length;
    const v=current.values;
    const get=(code:string)=>v.find(p=>p[0]===code)?.[1];
    const num=(code:string)=>Number(get(code)||0);
    const layer=get('8')||'0'; layers.add(layer);
    const id=`DXF-${importIdPrefix}-${++seq}`;
    const xdataIndex=v.findIndex(([code,value])=>code==='1001'&&value==='RAYANAQUA_WATER');
    const xdataJson=xdataIndex>=0?v.slice(xdataIndex+1).filter(([code])=>code==='1000').map(([,value])=>value).join(''):'';
    let engineeringData:DxfEngineeringData|undefined;
    if(xdataJson){try{const parsed=JSON.parse(xdataJson);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))engineeringData=parsed as DxfEngineeringData;else warnings.push('Ignored invalid RAYANAQUA_WATER metadata on '+id+'.');}catch{warnings.push('Ignored malformed RAYANAQUA_WATER metadata on '+id+'.');}}
    const blockDefinitionId=typeof engineeringData?.__cadBlockDefinitionId==='string'?engineeringData.__cadBlockDefinitionId:undefined;
    const blockInstanceId=typeof engineeringData?.__cadBlockInstanceId==='string'?engineeringData.__cadBlockInstanceId:undefined;
    const blockName=typeof engineeringData?.__cadBlockName==='string'?engineeringData.__cadBlockName:undefined;
    const sourceEntityId=typeof engineeringData?.__cadSourceEntityId==='string'?engineeringData.__cadSourceEntityId:undefined;
    const annotationGraphic=engineeringData?.__cadAnnotationGraphic===true;
    const annotationJson=typeof engineeringData?.__cadAnnotationJson==='string'?engineeringData.__cadAnnotationJson:undefined;
    if(engineeringData){delete engineeringData.__cadBlockDefinitionId;delete engineeringData.__cadBlockInstanceId;delete engineeringData.__cadBlockName;delete engineeringData.__cadSourceEntityId;delete engineeringData.__cadAnnotationGraphic;delete engineeringData.__cadAnnotationJson;}
    if(current.type==='LINE') { if(!annotationGraphic)shapes.push({id,type:'line',points:[{x:num('10'),y:num('20')},{x:num('11'),y:num('21')}],layer,...(engineeringData?{engineeringData}:{})}); }
    else if(current.type==='CIRCLE') shapes.push({id,type:'circle',points:[{x:num('10'),y:num('20')}],radius:num('40'),layer,...(engineeringData?{engineeringData}:{})});
    else if(current.type==='LWPOLYLINE'){
      const points:{x:number;y:number}[]=[],bulges:number[]=[];let x:number|null=null;
      v.forEach(([code,value])=>{if(code==='10')x=Number(value);else if(code==='20'&&x!==null){points.push({x,y:Number(value)});bulges.push(0);x=null;}else if(code==='42'&&bulges.length)bulges[bulges.length-1]=Number(value);});
      if(points.length>1&&!annotationGraphic){if((num('70')&1)===1)points.push({...points[0]});shapes.push({id,type:'polyline',points,bulges,layer,...(engineeringData?{engineeringData}:{})});}
    } else if(current.type==='TEXT'||current.type==='MTEXT'){
      const raw=v.filter(p=>p[0]==='3'||p[0]==='1').map(p=>p[1]).join('');
      if(annotationJson){
        try{
          const parsed=JSON.parse(annotationJson) as DraftAnnotation;
          if(parsed&&typeof parsed==='object'&&['text','leader','radial','angular','linear','aligned'].includes(parsed.kind)&&typeof parsed.layer==='string'){
            annotations.push({...parsed,id,layer} as DraftAnnotation);
          } else warnings.push('Ignored invalid associative annotation metadata on '+id+'.');
        }catch{warnings.push('Ignored malformed associative annotation metadata on '+id+'.');}
      } else annotations.push({id,kind:'text',layer,at:{x:num('10')*effectiveMetresPerDrawingUnit,y:num('20')*effectiveMetresPerDrawingUnit},text:raw.replace(/\\P/g,'\n'),heightMm:Math.max(0.5,num('40')*1000*effectiveMetresPerDrawingUnit/scaleDenominator),rotationDeg:num('50')});
    } else if(current.type==='ARC'){
      const cx=num('10'),cy=num('20'),r=num('40'),a=num('50')*Math.PI/180,b=num('51')*Math.PI/180;
      let sweep=b-a;if(sweep<=0)sweep+=Math.PI*2;
      const p1={x:cx+r*Math.cos(a),y:cy+r*Math.sin(a)},p2={x:cx+r*Math.cos(b),y:cy+r*Math.sin(b)};
      shapes.push({id,type:'polyline',points:[p1,p2],bulges:[Math.tan(sweep/4),0],layer});
    } else if(current.type==='SPLINE') {
      const readPoints=(xCode:string,yCode:string)=>{const points:{x:number;y:number}[]=[];let x:number|null=null;for(const [code,value] of v){if(code===xCode)x=Number(value);else if(code===yCode&&x!==null){points.push({x,y:Number(value)});x=null;}}return points;};
      const points=readPoints('11','21').length>=2?readPoints('11','21'):readPoints('10','20');
      if(points.length>=2){shapes.push({id,type:'polyline',points:sampleCatmullRom(points),layer});warnings.push('SPLINE '+id+' is sampled for OCCT display; its original control points, knots and weights are retained for lossless DXF re-export unless edited.');}
      else warnings.push('Skipped SPLINE without at least two usable fit/control points.');
    } else if(current.type==='ELLIPSE') {
      const center={x:num('10'),y:num('20')},mx=num('11'),my=num('21'),ratio=num('40'),start=num('41'),end=num('42')||Math.PI*2;
      const majorRadius=Math.hypot(mx,my),minorRadius=majorRadius*ratio,rotationRad=Math.atan2(my,mx);
      if(majorRadius>0&&minorRadius>0&&ratio<=1&&Number.isFinite(start)&&Number.isFinite(end)){let sweep=end-start;if(sweep<=0)sweep+=Math.PI*2;const count=Math.max(16,Math.ceil(Math.abs(sweep)/(Math.PI*2)*64));const points=Array.from({length:count+1},(_,i)=>{const t=start+sweep*i/count;return {x:center.x+majorRadius*Math.cos(t)*Math.cos(rotationRad)-minorRadius*Math.sin(t)*Math.sin(rotationRad),y:center.y+majorRadius*Math.cos(t)*Math.sin(rotationRad)+minorRadius*Math.sin(t)*Math.cos(rotationRad)};});const full=Math.abs(sweep-Math.PI*2)<1e-8;if(full)points[points.length-1]={...points[0]};shapes.push({id,type:'polyline',points,ellipse:full?{center,majorRadius,minorRadius,rotationRad}:undefined,layer});if(!full)warnings.push('Converted partial ELLIPSE '+id+' to a sampled polyline; exact elliptical-arc parameters are not preserved.');}
      else warnings.push('Skipped ELLIPSE with invalid major axis or ratio.');
    } else if(current.type==='HATCH') {
      const loops=hatchEdgeBoundary(v),boundary=loops[0];
      if(boundary){
        const rawPattern=(get('2')||'ANSI31').toUpperCase(),pattern=['ANSI31','ANSI32','ANSI33','SOLID'].includes(rawPattern)?rawPattern as 'ANSI31'|'ANSI32'|'ANSI33'|'SOLID':'ANSI31';
        const hatch={pattern,scale:Math.max(0.001,Math.abs(num('41')||1)),angle:num('52')};
        shapes.push({id,type:'polyline',points:boundary.points,closed:boundary.closed,layer,hatch});
        if(loops.length>1)warnings.push('HATCH '+id+' contains multiple boundary loops; the first loop is shown in the OCCT canvas while all loops remain preserved in the native DXF record.');
        warnings.push('HATCH '+id+' pattern, scale, angle and native boundary records are retained for DXF re-export unless edited.');
      } else warnings.push('HATCH '+id+' has no supported display boundary; its original native record remains preserved for DXF re-export.');
    } else if(current.type==='SOLID'||current.type==='TRACE'||current.type==='3DFACE') {
      const coordinate=(xCode:string,yCode:string)=>{const x=Number(get(xCode)),y=Number(get(yCode));return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:null;};
      const codes=current.type==='SOLID'||current.type==='TRACE'?['10','11','13','12']:['10','11','12','13'];
      const points=codes.map(code=>coordinate(code,String(Number(code)+10))).filter((point):point is {x:number;y:number}=>!!point);
      const unique=points.filter((point,index)=>!points.slice(0,index).some(previous=>Math.hypot(previous.x-point.x,previous.y-point.y)<1e-9));
      if(unique.length>=3){unique.push({...unique[0]});shapes.push({id,type:'polyline',points:unique,layer});if(v.some(([code,value])=>['30','31','32','33'].includes(code)&&Math.abs(Number(value))>1e-9))warnings.push('Converted '+current.type+' '+id+' to a 2D boundary; elevation/Z values were not retained.');}
      else warnings.push('Skipped '+current.type+' without three distinct valid vertices.');
    } else if(current.type==='DIMENSION') {
      if(annotationJson){
        try{const parsed=JSON.parse(annotationJson) as DraftAnnotation;if(parsed&&typeof parsed==='object'&&['linear','aligned','angular','radial'].includes(parsed.kind)&&typeof parsed.layer==='string')annotations.push({...parsed,id:parsed.id||id,layer} as DraftAnnotation);else warnings.push('Ignored invalid native dimension metadata on '+id+'.');}
        catch{warnings.push('Ignored malformed native dimension metadata on '+id+'.');}
      }else{
        const a={x:num('13')*effectiveMetresPerDrawingUnit,y:num('23')*effectiveMetresPerDrawingUnit};
        const b={x:num('14')*effectiveMetresPerDrawingUnit,y:num('24')*effectiveMetresPerDrawingUnit};
        if(Math.hypot(b.x-a.x,b.y-a.y)>1e-9) { const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),nx=-dy/len,ny=dx/len,locX=num('10')*effectiveMetresPerDrawingUnit,locY=num('20')*effectiveMetresPerDrawingUnit; const offsetM=(locX-a.x)*nx+(locY-a.y)*ny; annotations.push({id,kind:(num('70')&1)?'aligned':'linear',layer,a,b,offsetM,precision:3,textOverride:get('1')&&get('1')!=='<>'?get('1'):undefined}); }
        else warnings.push('Skipped DIMENSION with missing definition points.');
      }
    } else if(current.type==='POINT') {
      shapes.push({id,type:'circle',points:[{x:num('10'),y:num('20')}],radius:0.03,layer});
    } else warnings.push('Skipped unsupported DXF entity '+current.type+'.');
    if(shapes.length>importedShapeCount){
      const importedShape=shapes[shapes.length-1];
      if(blockDefinitionId)importedShape.blockDefinitionId=blockDefinitionId;
      if(blockInstanceId)importedShape.blockInstanceId=blockInstanceId;
      if(blockName)importedShape.blockName=blockName;
      if(sourceEntityId)importedShape.sourceEntityId=sourceEntityId;
      const nativeRecord=nativeDocument.entities.find(record=>record.type===current?.type&&record.handle===get('5')&&JSON.stringify(record.pairs)===JSON.stringify(v));
      if(nativeRecord && ['SPLINE','ELLIPSE','HATCH'].includes(nativeRecord.type)){
        importedShape.nativeRecord=nativeRecord; importedShape.nativeFingerprint=dxfShapeFingerprint(importedShape);
      }
    }
    current=null;
  };
  for(let i=start+1;i<pairs.length;i++){
    const [code,value]=pairs[i];
    if(code==='0'){flush();if(value==='ENDSEC')break;current={type:value,values:[]};}
    else if(current)current.values.push([code,value]);
  }
  flush();
  if(!shapes.length&&!annotations.length)throw new Error('No supported LINE, CIRCLE, ARC, LWPOLYLINE, TEXT or MTEXT entities found.');
  const importedByName=new Set(importedLayers.map(layer=>layer.name.toUpperCase()));
  for(const name of layers)if(!importedByName.has(name.toUpperCase()))importedLayers.push({name,color:'#666666',lineType:'CONTINUOUS',lineWeightMm:0.18,visible:true,locked:false,plot:true});
  const metadataShape=shapes.find(shape=>typeof shape.engineeringData?.__cadDocumentMetadata==='string');
  let documentMetadata:DxfEngineeringData|undefined;
  if(metadataShape){
    try{const parsed=JSON.parse(String(metadataShape.engineeringData?.__cadDocumentMetadata));if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))documentMetadata=parsed as DxfEngineeringData;else warnings.push('Ignored invalid AquaCAD document metadata.');}
    catch{warnings.push('Ignored malformed AquaCAD document metadata.');}
    delete metadataShape.engineeringData?.__cadDocumentMetadata;
    if(metadataShape.engineeringData&&!Object.keys(metadataShape.engineeringData).length)delete metadataShape.engineeringData;
  }
  return {shapes,annotations,layerNames:[...layers],layers:importedLayers,warnings,metresPerDrawingUnit:detectedMetresPerDrawingUnit,nativeDocument,...(documentMetadata?{documentMetadata}:{})};
}
