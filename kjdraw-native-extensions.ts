import type { KJCommandArguments, KJCommandDefinition, KJDrawEditor, KJDrawSDK, KJPluginManifest, KJPluginScope } from '@kanjieteam/kjdraw';

type P3 = [number, number, number];
type P2 = [number, number];
const PLUGIN_ID = 'rayan-aqua.aquacad-native-tools';

const manifest: KJPluginManifest = {
  schema: 'com.kanjie.kjdraw.plugin', schemaVersion: 1,
  id: PLUGIN_ID, name: 'RayanAqua AquaCAD Native Drafting Tools', version: '1.0.0',
  compatibility: { sdk: '>=1.0.0 <2.0.0', kernel: '*' },
  permissions: ['commands.register'],
  contributes: {
    commands: ['AQUA_CIRCLE','AQUA_RECTANGLE','AQUA_POLARARRAY','AQUA_REVISIONCLOUD','AQUA_WIPEOUT','AQUA_DONUT','AQUA_DIVIDE','AQUA_OVERKILL','AQUA_PATHARRAY','AQUA_BLEND','AQUA_GRADIENT'],
    extensions: [], fileAdapters: [], algorithms: [], keymaps: [], workspaces: [], sceneSources: [], ribbons: [], panels: [], symbols: [],
  },
};

function numberValue(value: unknown, label: string, min = -Infinity): number {
  const result = Number(value);
  if (!Number.isFinite(result) || result < min) throw new Error(label + ' must be a finite number' + (Number.isFinite(min) ? ' greater than or equal to ' + min : '') + '.');
  return result;
}
function point(value: unknown, label: string): P3 {
  const raw = Array.isArray(value) ? value : value && typeof value === 'object'
    ? [(value as Record<string, unknown>).x, (value as Record<string, unknown>).y, (value as Record<string, unknown>).z ?? 0] : [];
  if (raw.length < 2) throw new Error(label + ' must be an [x,y] or [x,y,z] coordinate.');
  return [numberValue(raw[0], label + ' X'), numberValue(raw[1], label + ' Y'), numberValue(raw[2] ?? 0, label + ' Z')];
}
function points(value: unknown, label: string, minimum = 3): P3[] {
  if (!Array.isArray(value) || value.length < minimum) throw new Error(label + ' requires at least ' + minimum + ' points.');
  return value.map((item, index) => point(item, label + ' point ' + (index + 1)));
}
function signedArea(values: P3[]): number {
  return values.reduce((sum, p, i) => { const q = values[(i + 1) % values.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
}
function assertPolygon(values: P3[], label: string): void {
  if (Math.abs(signedArea(values)) < 1e-10) throw new Error(label + ' boundary has zero area.');
}
function rectangleCloud(a: P3, b: P3, radiusInput: unknown): P3[] {
  const left = Math.min(a[0], b[0]), right = Math.max(a[0], b[0]);
  const bottom = Math.min(a[1], b[1]), top = Math.max(a[1], b[1]);
  const width = right - left, height = top - bottom;
  if (!(width > 0 && height > 0)) throw new Error('Revision cloud requires two distinct rectangle corners.');
  const radius = numberValue(radiusInput ?? Math.min(width, height) / 12, 'Cloud scallop radius', 1e-6);
  const output: P3[] = [];
  const sides: Array<{ start:P2; end:P2; normal:P2 }> = [
    { start:[left,bottom], end:[right,bottom], normal:[0,-1] },
    { start:[right,bottom], end:[right,top], normal:[1,0] },
    { start:[right,top], end:[left,top], normal:[0,1] },
    { start:[left,top], end:[left,bottom], normal:[-1,0] },
  ];
  for (const side of sides) {
    const dx=side.end[0]-side.start[0], dy=side.end[1]-side.start[1], length=Math.hypot(dx,dy);
    const scallops=Math.max(1,Math.min(32,Math.ceil(length/(2*radius))));
    const r=length/(2*scallops), ux=dx/length, uy=dy/length;
    for(let n=0;n<scallops;n++) for(let step=0;step<8;step++) {
      const theta=Math.PI-step*Math.PI/7;
      const along=(n*2*r)+(r+r*Math.cos(theta));
      const outward=r*Math.sin(theta);
      output.push([side.start[0]+ux*along+side.normal[0]*outward, side.start[1]+uy*along+side.normal[1]*outward, a[2]]);
    }
  }
  return output;
}
function entityPath(entity: { type:string; payload:Record<string,unknown> }): P3[] {
  const p=entity.payload;
  if(entity.type==='LINE') return [point(p.start,'Line start'),point(p.end,'Line end')];
  if(entity.type==='LWPOLYLINE'||entity.type==='POLYLINE') {
    const vertices=Array.isArray(p.vertices)?p.vertices:[];
    return vertices.map(v=>point(Array.isArray(v)?v:(v as Record<string,unknown>)?.point,'Polyline vertex'));
  }
  throw new Error('This operation currently supports LINE and LWPOLYLINE path geometry only.');
}
function samplePath(path:P3[], t:number): { position:P3; angle:number } {
  const segments=path.slice(1).map((end,i)=>({start:path[i],end,length:Math.hypot(end[0]-path[i][0],end[1]-path[i][1])}));
  const total=segments.reduce((sum,s)=>sum+s.length,0);
  if(!(total>0)) throw new Error('Path has zero length.');
  let remaining=Math.max(0,Math.min(1,t))*total;
  for(const segment of segments) {
    if(remaining<=segment.length) {
      const f=segment.length?remaining/segment.length:0;
      return {position:[segment.start[0]+(segment.end[0]-segment.start[0])*f,segment.start[1]+(segment.end[1]-segment.start[1])*f,segment.start[2]],angle:Math.atan2(segment.end[1]-segment.start[1],segment.end[0]-segment.start[0])};
    }
    remaining-=segment.length;
  }
  const last=segments[segments.length-1];
  return {position:last.end,angle:Math.atan2(last.end[1]-last.start[1],last.end[0]-last.start[0])};
}
function transformPoint(input: unknown, base:P3, target:P3, angle:number): P3 {
  const p=point(input,'Entity coordinate'),dx=p[0]-base[0],dy=p[1]-base[1],c=Math.cos(angle),s=Math.sin(angle);
  return [target[0]+dx*c-dy*s,target[1]+dx*s+dy*c,target[2]+p[2]-base[2]];
}
function transformPayload(type:string, source:Record<string,unknown>, base:P3, target:P3, angle:number):Record<string,unknown> {
  const out=JSON.parse(JSON.stringify(source)) as Record<string,unknown>;
  const rotateAngle=(value:unknown)=>numberValue(value??0,'Entity angle')+angle;
  if(type==='LINE') { out.start=transformPoint(source.start,base,target,angle); out.end=transformPoint(source.end,base,target,angle); }
  else if(type==='CIRCLE'||type==='ARC') { out.center=transformPoint(source.center,base,target,angle); if(type==='ARC'){out.startAngle=rotateAngle(source.startAngle);out.endAngle=rotateAngle(source.endAngle);} }
  else if(type==='ELLIPSE') { out.center=transformPoint(source.center,base,target,angle); const axis=point(source.majorAxis,'Ellipse major axis'); const c=Math.cos(angle),s=Math.sin(angle); out.majorAxis=[axis[0]*c-axis[1]*s,axis[0]*s+axis[1]*c,axis[2]]; }
  else if(type==='POINT') out.position=transformPoint(source.position,base,target,angle);
  else if(['LWPOLYLINE','POLYLINE','WIPEOUT','REVISION_CLOUD'].includes(type)) {
    if(!Array.isArray(source.vertices)) throw new Error(type+' has no vertex array.');
    out.vertices=(source.vertices as unknown[]).map(v=>{
      if(Array.isArray(v)) return transformPoint(v,base,target,angle);
      const record=v as Record<string,unknown>;
      return {...record,point:transformPoint(record.point,base,target,angle)};
    });
  } else throw new Error('Path array does not yet support copying '+type+' entities. No copies were committed.');
  return out;
}
function rgb(value:unknown,label:string,fallback:string):number {
  const raw=String(value??fallback);
  if(!/^#[0-9a-f]{6}$/i.test(raw)) throw new Error(label+' must be a six-digit hex color such as #2878b8.');
  return Number.parseInt(raw.slice(1),16);
}
function hatchLoop(vertices:P3[]) { return { vertices: vertices.map(p=>[p[0],p[1],p[2]]) }; }

const definitions: KJCommandDefinition[] = [

  { id:'AQUA_CIRCLE', title:'AquaCAD Centre Radius Circle', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const center=point(args.center,'Circle centre'),radius=numberValue(args.radius,'Circle radius',1e-9);
    return transaction.createEntity('CIRCLE',{center,radius});
  }},
  { id:'AQUA_RECTANGLE', title:'AquaCAD Length Width Rectangle', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const origin=point(args.firstCorner,'Rectangle first corner'),length=numberValue(args.length,'Rectangle length',1e-9),width=numberValue(args.width,'Rectangle width',1e-9);
    const x=origin[0],y=origin[1],z=origin[2];
    return transaction.createEntity('LWPOLYLINE',{vertices:[[x,y,z],[x+length,y,z],[x+length,y+width,z],[x,y+width,z]].map(point=>({point,bulge:0})),closed:true});
  }},
  { id:'AQUA_POLARARRAY', title:'AquaCAD Polar Array', aliases:[], execute:({transaction,document},args:KJCommandArguments)=>{
    const ids=Array.isArray(args.ids)?args.ids.map(String):[];
    if(!ids.length) throw new Error('POLAR ARRAY requires selected source entities before specifying the centre.');
    const center=point(args.center,'Polar array centre'),count=Math.floor(numberValue(args.count,'Array item count',2));
    const sweep=numberValue(args.sweepDegrees??360,'Array sweep angle',1e-9);
    if(count>500) throw new Error('POLAR ARRAY is limited to 500 total items.');
    const created:string[]=[];
    for(const id of ids){
      const source=document.getObject(id); if(!source) throw new Error('Polar array source '+id+' was not found.');
      const payload=source.payload as Record<string,unknown>;
      const base=source.type==='LINE'?point(payload.start,'Source start'):source.type==='CIRCLE'||source.type==='ARC'||source.type==='ELLIPSE'?point(payload.center,'Source centre'):source.type==='POINT'?point(payload.position,'Source point'):point((payload.vertices as Array<Record<string,unknown>>)?.[0]?.point,'Source base point');
      for(let index=1;index<count;index++){
        const angle=(sweep*Math.PI/180)*index/count;
        const rotated=transformPayload(source.type,payload,base,center,angle);
        const clone=transaction.createEntity(source.type,rotated,{ownerId:source.ownerId}); created.push(clone.id);
      }
    }
    return {created:created.length,entityIds:created,totalItems:count,sourceIds:ids,center,sweepDegrees:sweep};
  }},

  { id:'AQUA_REVISIONCLOUD', title:'AquaCAD Revision Cloud', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const a=point(args.firstPoint,'First corner'),b=point(args.secondPoint,'Opposite corner');
    const vertices=rectangleCloud(a,b,args.radius); assertPolygon(vertices,'Revision cloud');
    return transaction.createEntity('REVISION_CLOUD',{vertices,closed:true});
  }},
  { id:'AQUA_WIPEOUT', title:'AquaCAD Wipeout', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const vertices=points(args.vertices,'Wipeout boundary'); assertPolygon(vertices,'Wipeout');
    return transaction.createEntity('WIPEOUT',{vertices,closed:true});
  }},
  { id:'AQUA_DONUT', title:'AquaCAD Donut Fill', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const center=point(args.center,'Donut centre'),outer=numberValue(args.outerRadius,'Outer radius',1e-9),inner=numberValue(args.innerRadius,'Inner radius',1e-9);
    if(inner>=outer) throw new Error('Donut inner radius must be smaller than its outer radius.');
    const edge=(radius:number,counterClockwise:boolean)=>({type:'ARC',center,radius,startAngle:0,endAngle:Math.PI*2,counterClockwise});
    return transaction.createEntity('HATCH',{patternName:'SOLID',solid:true,patternScale:1,patternAngle:0,boundaryLoops:[{external:true,edges:[edge(outer,true)]},{external:false,edges:[edge(inner,false)]}]});
  }},
  { id:'AQUA_DIVIDE', title:'AquaCAD Divide with Native Markers', aliases:[], execute:({transaction,document},args:KJCommandArguments)=>{
    const ids=Array.isArray(args.ids)?args.ids.map(String):[];
    if(ids.length!==1) throw new Error('DIVIDE requires exactly one selected LINE or LWPOLYLINE.');
    const entity=document.getObject(ids[0]); if(!entity) throw new Error('Selected DIVIDE entity was not found.');
    const path=entityPath(entity as {type:string;payload:Record<string,unknown>}),count=Math.floor(numberValue(args.count,'Segment count',2));
    if(count>1000) throw new Error('DIVIDE is limited to 1,000 segments per operation.');
    const made=[]; const radius=numberValue(args.markerRadius??0.5,'Marker radius',1e-6);
    for(let i=1;i<count;i++){const sample=samplePath(path,i/count);made.push(transaction.createEntity('CIRCLE',{center:sample.position,radius}));}
    return {created:made.length,segmentCount:count,entityIds:made.map(x=>x.id)};
  }},
  { id:'AQUA_OVERKILL', title:'AquaCAD Exact Duplicate Cleanup', aliases:[], execute:({transaction,document},args:KJCommandArguments)=>{
    const supplied=Array.isArray(args.ids)?args.ids.map(String):[]; const ids=supplied.length?supplied:document.listEntities().map(e=>e.id);
    const canonical=(value:unknown):string=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value as object).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}':(JSON.stringify(value) ?? 'undefined');
    const seen=new Set<string>(),removed:string[]=[];
    for(const id of ids){const entity=document.getObject(id);if(!entity)continue;const key=entity.type+'|'+canonical({ownerId:entity.ownerId,payload:entity.payload});if(seen.has(key)){transaction.eraseObject(id);removed.push(id);}else seen.add(key);}
    return {removed:removed.length,removedIds:removed,scope:'exact duplicate type/owner/payload only'};
  }},
  { id:'AQUA_PATHARRAY', title:'AquaCAD Path Array', aliases:[], execute:({transaction,document},args:KJCommandArguments)=>{
    const pathId=String(args.pathId??''),pathEntity=document.getObject(pathId);
    if(!pathEntity) throw new Error('ARRAYPATH requires a valid pathId for a LINE or LWPOLYLINE.');
    const path=entityPath(pathEntity as {type:string;payload:Record<string,unknown>}),ids=Array.isArray(args.ids)?args.ids.map(String).filter(id=>id!==pathId):[];
    if(!ids.length) throw new Error('ARRAYPATH requires one or more selected source entities as well as the path.');
    const count=Math.floor(numberValue(args.count,'Array item count',2)); if(count>500) throw new Error('ARRAYPATH is limited to 500 total items.');
    const base=point(args.basePoint??[0,0,0],'Array base point'),created:string[]=[];
    for(const id of ids){const source=document.getObject(id);if(!source)throw new Error('Array source '+id+' was not found.');
      for(let i=1;i<count;i++){const sample=samplePath(path,i/(count-1));const payload=transformPayload(source.type,source.payload as Record<string,unknown>,base,sample.position,sample.angle);const clone=transaction.createEntity(source.type,payload,{ownerId:source.ownerId});created.push(clone.id);}
    }
    return {created:created.length,entityIds:created,totalItems:count,sourceIds:ids,pathId};
  }},
  { id:'AQUA_BLEND', title:'AquaCAD Blend Spline', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const controlPoints=points(args.points,'Blend curve',3); const degree=Math.min(3,controlPoints.length-1);
    return transaction.createEntity('SPLINE',{controlPoints,degree,closed:false,fitPoints:controlPoints});
  }},
  { id:'AQUA_GRADIENT', title:'AquaCAD Banded Gradient Fill', aliases:[], execute:({transaction},args:KJCommandArguments)=>{
    const a=point(args.firstPoint,'First rectangle corner'),b=point(args.secondPoint,'Opposite rectangle corner');
    const left=Math.min(a[0],b[0]),right=Math.max(a[0],b[0]),bottom=Math.min(a[1],b[1]),top=Math.max(a[1],b[1]);
    if(!(right>left&&top>bottom)) throw new Error('Gradient fill requires a non-zero rectangular boundary.');
    const from=rgb(args.startColor,'Start color','#2563eb'),to=rgb(args.endColor,'End color','#dbeafe');
    const bands=Math.floor(numberValue(args.bands??32,'Gradient bands',2)); if(bands>128) throw new Error('Gradient fill is limited to 128 bands.');
    const made=[];
    for(let i=0;i<bands;i++){
      const t=(i+0.5)/bands,channels=[16,8,0].map(shift=>Math.round(((from>>shift)&255)*(1-t)+((to>>shift)&255)*t));
      const color=(channels[0]<<16)|(channels[1]<<8)|channels[2],y0=bottom+(top-bottom)*i/bands,y1=bottom+(top-bottom)*(i+1)/bands;
      made.push(transaction.createEntity('HATCH',{patternName:'SOLID',solid:true,trueColor:color,color:256,boundaryLoops:[hatchLoop([[left,y0,a[2]],[right,y0,a[2]],[right,y1,a[2]],[left,y1,a[2]]])]}));
    }
    return {created:made.length,bands,representation:'native SOLID HATCH bands (stepped gradient approximation)'};
  }},
];

export function activateAquaCadNativeExtensions(sdk:KJDrawSDK):KJPluginScope {
  const scope=sdk.createPluginScope(manifest,{grantedPermissions:['commands.register']});
  for(const definition of definitions) scope.registerCommand(definition);
  return scope;
}

const COMMANDS=new Set(['CIRCLE','C','RECTANGLE','RECTANG','REC','ARRAYPOLAR','POLARARRAY','REVISIONCLOUD','REVCLOUD','WIPEOUT','DONUT','DIVIDE','OVERKILL','ARRAYPATH','PATHARRAY','BLEND','GRADIENT']);
export function isAquaCadNativeCommandInput(value:string):boolean {
  return COMMANDS.has(value.trim().split(/\s+/)[0]?.toUpperCase()??'');
}
function coordinate(token:string):P3 {
  const parts=token.split(',').map(Number);
  if(parts.length<2||parts.length>3||parts.some(n=>!Number.isFinite(n))) throw new Error('Coordinates must use x,y or x,y,z (example: 120,45).');
  return [parts[0],parts[1],parts[2]??0];
}
type PromptState = { kind:'circle'; step:'center'|'radius'; center?:P3 } | { kind:'rectangle'; step:'corner'|'length'|'width'; corner?:P3; length?:number } | { kind:'polar'; step:'center'|'count'; center?:P3; ids:string[] };
const promptStates=new WeakMap<KJDrawEditor,PromptState>();
export async function executeAquaCadNativeCommandInput(editor:KJDrawEditor,value:string):Promise<boolean> {
  const tokens=value.trim().split(/\s+/).filter(Boolean),command=(tokens.shift()??'').toUpperCase();
  const selected=[...editor.getSelection()],run=(id:string,args:Record<string,unknown>)=>editor.execute(id,args);
  let state=promptStates.get(editor);
  if(['CIRCLE','C'].includes(command)&&!state){state={kind:'circle',step:'center'};promptStates.set(editor,state);if(!tokens.length)return true;}
  if(['RECTANGLE','RECTANG','REC'].includes(command)&&!state){state={kind:'rectangle',step:'corner'};promptStates.set(editor,state);if(!tokens.length)return true;}
  if(['ARRAYPOLAR','POLARARRAY'].includes(command)&&!state){
    if(!selected.length)throw new Error('Select one or more source objects first, then run POLAR ARRAY.');
    state={kind:'polar',step:'center',ids:selected};promptStates.set(editor,state);if(!tokens.length)return true;
  }
  if(state){
    if(state.kind==='circle'){
      if(state.step==='center'){state.center=coordinate(tokens[0]??'');promptStates.set(editor,{...state,step:'radius'});return true;}
      await run('AQUA_CIRCLE',{center:state.center,radius:Number(tokens[0])});promptStates.delete(editor);return true;
    }
    if(state.kind==='rectangle'){
      if(state.step==='corner'){state.corner=coordinate(tokens[0]??'');promptStates.set(editor,{...state,step:'length'});return true;}
      if(state.step==='length'){const length=Number(tokens[0]);numberValue(length,'Rectangle length',1e-9);promptStates.set(editor,{...state,length,step:'width'});return true;}
      await run('AQUA_RECTANGLE',{firstCorner:state.corner,length:state.length,width:Number(tokens[0])});promptStates.delete(editor);return true;
    }
    if(state.kind==='polar'){
      if(state.step==='center'){state.center=coordinate(tokens[0]??'');promptStates.set(editor,{...state,step:'count'});return true;}
      await run('AQUA_POLARARRAY',{ids:state.ids,center:state.center,count:Number(tokens[0]),sweepDegrees:Number(tokens[1]??360)});promptStates.delete(editor);return true;
    }
  }
  if(!COMMANDS.has(command)) return false;

  if(command==='REVISIONCLOUD'||command==='REVCLOUD'){
    if(tokens.length<2) throw new Error('Syntax: REVISIONCLOUD x1,y1 x2,y2 [scallopRadius]');
    await run('AQUA_REVISIONCLOUD',{firstPoint:coordinate(tokens[0]),secondPoint:coordinate(tokens[1]),...(tokens[2]?{radius:Number(tokens[2])}:{})});
  } else if(command==='WIPEOUT'){
    if(tokens.length<3) throw new Error('Syntax: WIPEOUT x1,y1 x2,y2 x3,y3 [more vertices]');
    await run('AQUA_WIPEOUT',{vertices:tokens.map(coordinate)});
  } else if(command==='DONUT'){
    if(tokens.length<3) throw new Error('Syntax: DONUT centerX,centerY outerRadius innerRadius');
    await run('AQUA_DONUT',{center:coordinate(tokens[0]),outerRadius:Number(tokens[1]),innerRadius:Number(tokens[2])});
  } else if(command==='DIVIDE'){
    if(tokens.length<1||selected.length!==1) throw new Error('Syntax: DIVIDE segmentCount (select exactly one LINE or LWPOLYLINE first).');
    await run('AQUA_DIVIDE',{ids:selected,count:Number(tokens[0])});
  } else if(command==='OVERKILL'){
    await run('AQUA_OVERKILL',{ids:selected});
  } else if(command==='ARRAYPATH'||command==='PATHARRAY'){
    if(tokens.length<2) throw new Error('Syntax: ARRAYPATH pathEntityId totalItems (select source entities and include the path in the selection).');
    const pathId=tokens[0],count=Number(tokens[1]),ids=selected.length?selected:editor.document?.listEntities().map(e=>e.id)??[];
    await run('AQUA_PATHARRAY',{pathId,count,ids});
  } else if(command==='BLEND'){
    if(tokens.length<3) throw new Error('Syntax: BLEND x1,y1 x2,y2 x3,y3 [more fit points]');
    await run('AQUA_BLEND',{points:tokens.map(coordinate)});
  } else if(command==='GRADIENT'){
    if(tokens.length<2) throw new Error('Syntax: GRADIENT x1,y1 x2,y2 [#startColor #endColor bands]');
    await run('AQUA_GRADIENT',{firstPoint:coordinate(tokens[0]),secondPoint:coordinate(tokens[1]),startColor:tokens[2]??'#2563eb',endColor:tokens[3]??'#dbeafe',bands:tokens[4]?Number(tokens[4]):32});
  }
  return true;
}
