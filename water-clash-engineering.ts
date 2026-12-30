import type { WaterCadDocument, WaterCadComponent, WaterPoint } from './water-cad';

export type WaterClashResult = {
  componentAId: string;
  componentBId: string;
  segmentAIndex: number;
  segmentBIndex: number;
  status: 'clash' | 'clearance' | 'indeterminate';
  measuredSeparationM: number | null;
  requiredSeparationM: number;
  message: string;
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const diameterM = (component: WaterCadComponent): number | null => {
  const mm = component.properties.externalDiameterMm;
  return finite(mm) && mm > 0 ? mm / 1000 : null;
};
const xyz = (point: WaterPoint) => ({ x: point.x, y: point.y, z: point.z as number });
const dot = (a: ReturnType<typeof xyz>, b: ReturnType<typeof xyz>) => a.x*b.x+a.y*b.y+a.z*b.z;
const sub = (a: ReturnType<typeof xyz>, b: ReturnType<typeof xyz>) => ({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});

/** Minimum distance between two finite 3D line segments, in metres. */
export function segmentSeparation3d(p1: WaterPoint, q1: WaterPoint, p2: WaterPoint, q2: WaterPoint): number {
  const coordinates = [p1, q1, p2, q2].flatMap(point => [point.x, point.y, point.z]);
  if (!coordinates.every(finite)) throw new Error('3D segment separation requires finite X, Y and Z coordinates in metres.');
  const u=sub(xyz(q1),xyz(p1)), v=sub(xyz(q2),xyz(p2)), w=sub(xyz(p1),xyz(p2));
  const a=dot(u,u), b=dot(u,v), c=dot(v,v), d=dot(u,w), e=dot(v,w);
  const denominator=a*c-b*b;
  let sN:number, sD=denominator, tN:number, tD=denominator;
  if(a<=1e-18||c<=1e-18) throw new Error('Clash segments must have positive length.');
  if(denominator<1e-18){sN=0;sD=1;tN=e;tD=c;}
  else {sN=b*e-c*d;tN=a*e-b*d;if(sN<0){sN=0;tN=e;tD=c;}else if(sN>sD){sN=sD;tN=e+b;tD=c;}}
  if(tN<0){tN=0;if(-d<0)sN=0;else if(-d>a)sN=sD;else{sN=-d;sD=a;}}
  else if(tN>tD){tN=tD;if(-d+b<0)sN=0;else if(-d+b>a)sN=sD;else{sN=-d+b;sD=a;}}
  const sc=Math.abs(sN)<1e-18?0:sN/sD, tc=Math.abs(tN)<1e-18?0:tN/tD;
  const delta={x:w.x+sc*u.x-tc*v.x,y:w.y+sc*u.y-tc*v.y,z:w.z+sc*u.z-tc*v.z};
  return Math.hypot(delta.x,delta.y,delta.z);
}

/**
 * Compares pipe centreline segments in a shared project CRS and vertical datum.
 * Missing Z or OD is deliberately reported as indeterminate; plan-only crossings
 * are never misrepresented as confirmed 3D clashes.
 */
export function checkWaterPipeClashes(document: WaterCadDocument, minimumClearanceM = 0.3, toleranceM = 0.001): WaterClashResult[] {
  if(!finite(minimumClearanceM)||minimumClearanceM<0||!finite(toleranceM)||toleranceM<0) throw new Error('Clearance and tolerance must be finite non-negative metre values.');
  const pipes=document.components.filter(component=>component.kind==='pipe');
  const results:WaterClashResult[]=[];
  const referenceIsValid = document.units === 'm' && document.horizontalUnits === 'm' && Boolean(document.horizontalCrs?.trim()) && Boolean(document.verticalDatum?.trim());
  const referenceWarning = 'Cannot verify 3D clearance: declare a shared horizontal CRS in metres and the project vertical datum before comparing pipe elevations.';
  for(let i=0;i<pipes.length;i++) for(let j=i+1;j<pipes.length;j++){
    const a=pipes[i],b=pipes[j],odA=diameterM(a),odB=diameterM(b);
    if(a.geometry.length<2||b.geometry.length<2) continue;
    const required=(odA??0)/2+(odB??0)/2+minimumClearanceM;
    for(let ai=1;ai<a.geometry.length;ai++) for(let bi=1;bi<b.geometry.length;bi++){
      const a0=a.geometry[ai-1],a1=a.geometry[ai],b0=b.geometry[bi-1],b1=b.geometry[bi];
      const hasZ=[a0,a1,b0,b1].every(point=>finite(point.x)&&finite(point.y)&&finite(point.z));
      const base={componentAId:a.id,componentBId:b.id,segmentAIndex:ai-1,segmentBIndex:bi-1,requiredSeparationM:required};
      if(!referenceIsValid||!hasZ||odA===null||odB===null){
        const reason = !referenceIsValid ? referenceWarning : !hasZ ? 'Cannot verify 3D pipe clearance: every segment endpoint needs finite X, Y and surveyed/design Z coordinates in metres.' : 'Cannot verify 3D pipe clearance: both pipes need a verified outside diameter.';
        results.push({...base,status:'indeterminate',measuredSeparationM:null,message:reason});
        continue;
      }
      const separation=segmentSeparation3d(a0,a1,b0,b1);
      const deficit=required-separation;
      if(deficit>toleranceM) results.push({...base,status:'clash',measuredSeparationM:separation,message:'Pipe envelopes violate the required separation by '+deficit.toFixed(3)+' m.'});
      else if(deficit>=-toleranceM) results.push({...base,status:'clearance',measuredSeparationM:separation,message:'Pipe envelopes are within the configured clearance tolerance; engineering review is required.'});
    }
  }
  return results;
}
