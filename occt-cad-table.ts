import type { DraftPoint } from './occt-cad-edit-operations';

export type TableSourceEntity=Readonly<{id:string;type:'line'|'polyline'|'rect'|'circle';points:readonly DraftPoint[];radius?:number;layer:string;closed?:boolean}>;
export type NativeTableEntity=Readonly<{
  id:string;type:'line'|'polyline';points:DraftPoint[];layer:string;closed?:boolean;
  annotation?:Readonly<{kind:'text';text:string;height:number;rotation?:number}>;
  widthMm?:number;
}>;

function lengthOf(entity:TableSourceEntity):number {
  if(entity.type==='circle')return 2*Math.PI*(entity.radius??0);
  if(entity.type==='rect'&&entity.points.length>=2){const a=entity.points[0],b=entity.points[1];return 2*(Math.abs(b.x-a.x)+Math.abs(b.y-a.y));}
  let length=0;
  for(let i=1;i<entity.points.length;i++)length+=Math.hypot(entity.points[i].x-entity.points[i-1].x,entity.points[i].y-entity.points[i-1].y);
  if(entity.closed&&entity.points.length>2)length+=Math.hypot(entity.points[0].x-entity.points[entity.points.length-1].x,entity.points[0].y-entity.points[entity.points.length-1].y);
  return length;
}
function measureOf(entity:TableSourceEntity):string {
  if(entity.type==='circle')return 'R '+(entity.radius??0).toFixed(3)+' m';
  return lengthOf(entity).toFixed(3)+' m';
}
export function buildNativeCadTable(
  source:readonly TableSourceEntity[],
  origin:DraftPoint,
  createId:()=>string,
  options:{name?:string;textHeightM?:number;rowHeightM?:number;columnWidthsM?:number[]}={},
):NativeTableEntity[] {
  if(!Number.isFinite(origin.x)||!Number.isFinite(origin.y))throw new Error('Table insertion point must be finite.');
  const textHeight=options.textHeightM??0.0025,rowHeight=options.rowHeightM??0.012;
  if(!Number.isFinite(textHeight)||textHeight<=0||!Number.isFinite(rowHeight)||rowHeight<=textHeight)throw new Error('Table text and row heights are invalid.');
  const columns=options.columnWidthsM??[0.075,0.065,0.095,0.09];
  if(columns.length!==4||columns.some(value=>!Number.isFinite(value)||value<=0))throw new Error('Table requires four positive column widths.');
  const rows=[['ENTITY','TYPE','LAYER','MEASURE'],...source.map(entity=>[entity.id,entity.type.toUpperCase(),entity.layer,measureOf(entity)])];
  const totalWidth=columns.reduce((sum,value)=>sum+value,0),totalHeight=rows.length*rowHeight;
  const entities:NativeTableEntity[]=[];
  const addLine=(a:DraftPoint,b:DraftPoint)=>entities.push({id:createId(),type:'line',points:[a,b],layer:'TABLES',widthMm:0.18});
  const addText=(text:string,x:number,y:number)=>entities.push({id:createId(),type:'polyline',points:[{x,y}],layer:'TABLES',annotation:{kind:'text',text,height:textHeight}});
  for(let row=0;row<=rows.length;row++){
    const y=origin.y-row*rowHeight;addLine({x:origin.x,y},{x:origin.x+totalWidth,y});
  }
  let x=origin.x;addLine({x,y:origin.y},{x,y:origin.y-totalHeight});
  for(const width of columns){x+=width;addLine({x,y:origin.y},{x,y:origin.y-totalHeight});}
  rows.forEach((row,rowIndex)=>{
    let cellX=origin.x;
    row.forEach((value,columnIndex)=>{
      addText(value,cellX+0.002,origin.y-(rowIndex+0.68)*rowHeight);
      cellX+=columns[columnIndex];
    });
  });
  if(options.name)addText(options.name,origin.x,origin.y+rowHeight*0.55);
  return entities;
}
