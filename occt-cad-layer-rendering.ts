/** Screen-space rendering rules for CAD layer line types and plot weights. */
export type CadLayerLineType='CONTINUOUS'|'DASHED'|'CENTER'|'HIDDEN'|'PHANTOM';
const PATTERNS:Record<CadLayerLineType,number[]> = {
  CONTINUOUS:[],
  DASHED:[0.25,0.125],
  CENTER:[0.5,0.125,0.08,0.125],
  HIDDEN:[0.12,0.06],
  PHANTOM:[0.5,0.125,0.08,0.125,0.08,0.125],
};
/** Convert drawing-unit linetype patterns into readable CSS-pixel dash arrays. */
export function cadLayerDashPattern(lineType:CadLayerLineType,viewScale:number):number[]{
  const scale=Number.isFinite(viewScale)&&viewScale>0?viewScale:1;
  return PATTERNS[lineType].map(length=>Math.max(1.5,Math.min(1000,length*scale)));
}
/** Plot lineweight is physical; keep its on-screen preview bounded and readable. */
export function cadLayerStrokeWidth(lineWeightMm:number):number{
  if(!Number.isFinite(lineWeightMm)||lineWeightMm<0)return 1.8;
  return Math.max(0.75,Math.min(5,lineWeightMm*96/25.4));
}
export function cadLayerOpacity(transparency:number):number{
  if(!Number.isFinite(transparency))return 1;
  return 1-Math.max(0,Math.min(90,transparency))/100;
}
