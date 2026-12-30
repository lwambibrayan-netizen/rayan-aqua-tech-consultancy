/** Persistent parametric feature and assembly document for the OCCT 3D workspace.
 * Model lengths are metres; rotations are radians. This is project data, not a display-only tree.
 */
export type OcctFeatureOperation =
  | 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus' | 'ellipsoid' | 'pyramid' | 'wedge'
  | 'import-step' | 'import-stl' | 'fuse' | 'cut' | 'common' | 'compound' | 'extrude' | 'revolve'
  | 'translate' | 'rotate' | 'scale' | 'mirror' | 'section'
  | 'fillet' | 'chamfer' | 'shell' | 'offset' | 'thicken' | 'draft'
  | 'loft' | 'sweep' | 'linear-pattern' | 'circular-pattern'
  | 'planar-surface' | 'convert-solid' | 'sew' | 'align' | 'copy' | 'hole'
  | 'defeature' | 'reverse' | 'simplify' | 'heal' | 'remove-degenerate-edges'
  | 'variable-fillet' | 'chamfer-angle' | 'copy-faces' | 'patch' | 'helix' | 'thread';
export type OcctFeature = Readonly<{
  id: string; name: string; operation: OcctFeatureOperation; inputs: string[];
  parameters: Record<string, number | string | boolean>; suppressed?: boolean;
  createdAt: string; updatedAt: string;
}>;
export type OcctModelConstraint = Readonly<{
  id: string; kind: 'distance' | 'equal' | 'parallel' | 'perpendicular' | 'coincident' | 'fixed';
  references: string[]; value?: number; driving: boolean; parameter?: string;
}>;
export type OcctAssemblyTransform = Readonly<{ tx:number;ty:number;tz:number;rx:number;ry:number;rz:number }>;
export type OcctAssemblyComponent = Readonly<{
  id:string; name:string; featureId:string; instanceFeatureId?:string; parentId?:string;
  transform:OcctAssemblyTransform; visible:boolean; fixed:boolean; color?:string;
}>;
export type OcctParametricDocument = Readonly<{
  schemaVersion:1; revision:number; features:OcctFeature[]; constraints:OcctModelConstraint[];
  assembly:OcctAssemblyComponent[]; activeFeatureId:string|null;
  assemblyExploded?:boolean; assemblyRestTransforms?:Record<string,OcctAssemblyTransform>;
}>;
export type OcctModelIssue = Readonly<{code:string;message:string;entityId?:string}>;
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const requiredInputs:Record<OcctFeatureOperation,number>={box:0,cylinder:0,sphere:0,cone:0,torus:0,ellipsoid:0,'import-step':0,'import-stl':0,pyramid:0,wedge:0,fuse:2,cut:2,common:2,compound:-1,extrude:1,revolve:1,translate:1,rotate:1,scale:1,mirror:1,section:1,fillet:1,chamfer:1,shell:1,offset:1,thicken:1,draft:1,loft:2,sweep:2,'linear-pattern':1,'circular-pattern':1,'planar-surface':1,'convert-solid':1,sew:2,align:1,copy:1,hole:1,defeature:1,reverse:1,simplify:1,heal:1,'remove-degenerate-edges':1,'variable-fillet':1,'chamfer-angle':1,'copy-faces':1,patch:1,helix:0,thread:1};
export function createOcctParametricDocument():OcctParametricDocument {
  return {schemaVersion:1,revision:0,features:[],constraints:[],assembly:[],activeFeatureId:null};
}
export function validateOcctParametricDocument(document:OcctParametricDocument):OcctModelIssue[] {
  const issues:OcctModelIssue[]=[],featureById=new Map<string,OcctFeature>(),componentById=new Map<string,OcctAssemblyComponent>();
  for(const feature of document.features){
    if(!feature.id.trim()||featureById.has(feature.id))issues.push({code:'FEATURE_ID',message:'Feature IDs must be unique and non-empty.',entityId:feature.id});
    featureById.set(feature.id,feature);
    const required=requiredInputs[feature.operation];
    if(required===-1?feature.inputs.length<1:feature.inputs.length!==required)issues.push({code:'FEATURE_INPUTS',message:feature.operation+(required===-1?' requires at least one':' requires '+required)+' input feature(s).',entityId:feature.id});
    for(const [key,value] of Object.entries(feature.parameters))if(typeof value==='number'&&!finite(value))issues.push({code:'FEATURE_PARAMETER',message:'Parameter '+key+' must be finite.',entityId:feature.id});
  }
  const visiting=new Set<string>(),visited=new Set<string>();
  const visit=(id:string)=>{
    if(visiting.has(id)){issues.push({code:'FEATURE_CYCLE',message:'Parametric feature dependencies must be acyclic.',entityId:id});return;}
    if(visited.has(id))return;
    const feature=featureById.get(id);if(!feature)return;
    visiting.add(id);
    for(const input of feature.inputs){if(!featureById.has(input))issues.push({code:'MISSING_FEATURE_INPUT',message:'Feature references missing input '+input+'.',entityId:id});else visit(input);}
    visiting.delete(id);visited.add(id);
  };
  document.features.forEach(feature=>visit(feature.id));
  if(document.activeFeatureId&&!featureById.has(document.activeFeatureId))issues.push({code:'ACTIVE_FEATURE',message:'Active feature does not exist.',entityId:document.activeFeatureId});
  for(const constraint of document.constraints){
    if(!constraint.id.trim())issues.push({code:'CONSTRAINT_ID',message:'Constraint IDs must be non-empty.'});
    if(constraint.references.length<1||constraint.references.some(ref=>!featureById.has(ref)))issues.push({code:'CONSTRAINT_REFERENCE',message:'Constraint references must point to existing model features.',entityId:constraint.id});
    if(constraint.value!==undefined&&!finite(constraint.value))issues.push({code:'CONSTRAINT_VALUE',message:'Constraint value must be finite.',entityId:constraint.id});
    if((constraint.kind==='distance'||constraint.kind==='fixed')&&(!finite(constraint.value)||constraint.value<0))issues.push({code:'CONSTRAINT_DISTANCE',message:constraint.kind+' constraints require a non-negative value.',entityId:constraint.id});
    if(constraint.driving){
      if(!constraint.parameter?.trim())issues.push({code:'CONSTRAINT_PARAMETER',message:'Driving constraints must name a numeric feature parameter.',entityId:constraint.id});
      if(['distance','fixed'].includes(constraint.kind)&&constraint.references.length!==1)issues.push({code:'CONSTRAINT_ARITY',message:constraint.kind+' constraints require exactly one feature reference.',entityId:constraint.id});
      if(constraint.kind==='equal'&&constraint.references.length!==2)issues.push({code:'CONSTRAINT_ARITY',message:'Equal constraints require exactly two feature references.',entityId:constraint.id});
      if(['parallel','perpendicular','coincident'].includes(constraint.kind))issues.push({code:'CONSTRAINT_SOLVER_UNSUPPORTED',message:'Driving '+constraint.kind+' requires geometric references; scalar feature parameters are not a valid substitute.',entityId:constraint.id});
      const refs=constraint.references.map(id=>featureById.get(id)).filter((feature):feature is OcctFeature=>!!feature);
      const parameter=constraint.parameter;
      if(parameter&&refs.some(feature=>typeof feature.parameters[parameter]!=='number'||!finite(feature.parameters[parameter])))issues.push({code:'CONSTRAINT_PARAMETER_TYPE',message:'Constraint parameter must exist and be numeric on every referenced feature.',entityId:constraint.id});
      if(constraint.kind==='equal'&&refs.length===2&&typeof refs[0].parameters[parameter??'']!=='number')issues.push({code:'CONSTRAINT_PARAMETER_SOURCE',message:'Equal constraint source parameter must exist and be numeric.',entityId:constraint.id});
    }
  }
  for(const component of document.assembly){
    if(!component.id.trim()||componentById.has(component.id))issues.push({code:'ASSEMBLY_ID',message:'Assembly component IDs must be unique and non-empty.',entityId:component.id});
    componentById.set(component.id,component);
    if(!featureById.has(component.featureId))issues.push({code:'ASSEMBLY_FEATURE',message:'Assembly component references a missing feature.',entityId:component.id});
    if(component.instanceFeatureId&&!featureById.has(component.instanceFeatureId))issues.push({code:'ASSEMBLY_INSTANCE_FEATURE',message:'Assembly placement references a missing transformed feature.',entityId:component.id});
    if(![component.transform.tx,component.transform.ty,component.transform.tz,component.transform.rx,component.transform.ry,component.transform.rz].every(finite))issues.push({code:'ASSEMBLY_TRANSFORM',message:'Assembly transforms must contain finite metre/radian values.',entityId:component.id});
  }
  for(const component of document.assembly)if(component.parentId&&!componentById.has(component.parentId))issues.push({code:'ASSEMBLY_PARENT',message:'Assembly parent does not exist.',entityId:component.id});
  const visitingComponents=new Set<string>(),visitedComponents=new Set<string>();
  const visitComponent=(id:string)=>{
    if(visitingComponents.has(id)){issues.push({code:'ASSEMBLY_CYCLE',message:'Assembly parent relationships must be acyclic.',entityId:id});return;}
    if(visitedComponents.has(id))return;
    const component=componentById.get(id);if(!component)return;
    visitingComponents.add(id);if(component.parentId)visitComponent(component.parentId);
    visitingComponents.delete(id);visitedComponents.add(id);
  };
  document.assembly.forEach(component=>visitComponent(component.id));
  return issues;
}
/** Solve supported driving scalar constraints against real feature parameters before OCCT rebuild. */
export function solveOcctParameterConstraints(document:OcctParametricDocument):OcctParametricDocument {
  const features=document.features.map(feature=>({...feature,parameters:{...feature.parameters}}));
  const byId=new Map(features.map(feature=>[feature.id,feature]));
  let changed=false;
  for(const constraint of document.constraints){
    if(!constraint.driving)continue;
    if(!constraint.parameter)throw new Error('Driving '+constraint.kind+' constraint '+constraint.id+' must name a feature parameter.');
    if(constraint.kind==='distance'||constraint.kind==='fixed'){
      if(constraint.references.length!==1||!finite(constraint.value)||constraint.value<0)throw new Error('Driving '+constraint.kind+' constraint '+constraint.id+' requires one feature and a non-negative value.');
      const target=byId.get(constraint.references[0]);
      if(!target)throw new Error('Constraint '+constraint.id+' references a missing feature.');
      const current=target.parameters[constraint.parameter];
      if(current!==undefined&&typeof current!=='number')throw new Error('Constraint '+constraint.id+' targets a non-numeric parameter.');
      if(current!==constraint.value){target.parameters[constraint.parameter]=constraint.value;changed=true;}
    }else if(constraint.kind==='equal'){
      if(constraint.references.length!==2)throw new Error('Driving equal constraint '+constraint.id+' requires exactly two feature references.');
      const source=byId.get(constraint.references[0]),target=byId.get(constraint.references[1]);
      if(!source||!target)throw new Error('Constraint '+constraint.id+' references a missing feature.');
      const value=source.parameters[constraint.parameter];
      if(typeof value!=='number'||!finite(value))throw new Error('Equal constraint '+constraint.id+' needs a numeric source parameter.');
      const current=target.parameters[constraint.parameter];
      if(current!==undefined&&typeof current!=='number')throw new Error('Equal constraint '+constraint.id+' targets a non-numeric parameter.');
      if(current!==value){target.parameters[constraint.parameter]=value;changed=true;}
    }else{
      throw new Error('Driving '+constraint.kind+' constraints require geometric reference solving and cannot be approximated as scalar dimensions.');
    }
  }
  return changed?{...document,revision:document.revision+1,features}:document;
}
export function addOcctModelConstraint(document:OcctParametricDocument,constraint:OcctModelConstraint):OcctParametricDocument {
  const next={...document,revision:document.revision+1,constraints:[...document.constraints,constraint]};
  const issues=validateOcctParametricDocument(next);
  if(issues.length)throw new Error('Cannot add OCCT constraint: '+issues[0].message);
  return solveOcctParameterConstraints(next);
}
/** Resolve nested component placements into world-space metre/radian transforms. */
export function resolveOcctAssemblyTransforms(document:OcctParametricDocument):Map<string,OcctAssemblyTransform> {
  const components=new Map(document.assembly.map(component=>[component.id,component]));
  const resolved=new Map<string,OcctAssemblyTransform>(),visiting=new Set<string>();
  const multiply=(a:number[][],b:number[][]):number[][]=>a.map((row,i)=>b[0].map((_,j)=>row.reduce((sum,value,k)=>sum+value*b[k][j],0)));
  const rotation=(t:OcctAssemblyTransform):number[][]=>{
    const cx=Math.cos(t.rx),sx=Math.sin(t.rx),cy=Math.cos(t.ry),sy=Math.sin(t.ry),cz=Math.cos(t.rz),sz=Math.sin(t.rz);
    return [[cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx],[sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx],[-sy,cy*sx,cy*cx]];
  };
  const resolve=(id:string):OcctAssemblyTransform=>{
    const cached=resolved.get(id);if(cached)return cached;
    if(visiting.has(id))throw new Error('Assembly parent cycle detected at '+id+'.');
    const component=components.get(id);if(!component)throw new Error('Missing assembly component '+id+'.');
    visiting.add(id);
    const local=component.transform,parent=component.parentId?resolve(component.parentId):{tx:0,ty:0,tz:0,rx:0,ry:0,rz:0};
    const parentR=rotation(parent),worldR=multiply(parentR,rotation(local));
    const sy=Math.max(-1,Math.min(1,-worldR[2][0])),ry=Math.asin(sy),cy=Math.cos(ry);
    const rx=Math.abs(cy)>1e-8?Math.atan2(worldR[2][1],worldR[2][2]):0;
    const rz=Math.abs(cy)>1e-8?Math.atan2(worldR[1][0],worldR[0][0]):Math.atan2(-worldR[0][1],worldR[1][1]);
    const result={tx:parent.tx+parentR[0][0]*local.tx+parentR[0][1]*local.ty+parentR[0][2]*local.tz,ty:parent.ty+parentR[1][0]*local.tx+parentR[1][1]*local.ty+parentR[1][2]*local.tz,tz:parent.tz+parentR[2][0]*local.tx+parentR[2][1]*local.ty+parentR[2][2]*local.tz,rx,ry,rz};
    visiting.delete(id);resolved.set(id,result);return result;
  };
  document.assembly.forEach(component=>resolve(component.id));
  return resolved;
}
export function appendOcctFeature(document:OcctParametricDocument,feature:OcctFeature):OcctParametricDocument {
  const next={...document,revision:document.revision+1,features:[...document.features,feature],activeFeatureId:feature.id};
  const issues=validateOcctParametricDocument(next);
  if(issues.length)throw new Error('Cannot append OCCT feature: '+issues[0].message);
  return next;
}
export function updateOcctFeature(document:OcctParametricDocument,featureId:string,patch:Partial<Pick<OcctFeature,'name'|'parameters'|'suppressed'>>):OcctParametricDocument {
  if(!document.features.some(feature=>feature.id===featureId))throw new Error('Cannot edit missing OCCT feature '+featureId+'.');
  const next={...document,revision:document.revision+1,features:document.features.map(feature=>feature.id===featureId?{...feature,...patch,updatedAt:new Date().toISOString()}:feature)};
  const issues=validateOcctParametricDocument(next);
  if(issues.length)throw new Error('Cannot update OCCT feature: '+issues[0].message);
  return next;
}
export function addOcctAssemblyComponent(document:OcctParametricDocument,component:OcctAssemblyComponent):OcctParametricDocument {
  const next={...document,revision:document.revision+1,assembly:[...document.assembly,component]};
  const issues=validateOcctParametricDocument(next);
  if(issues.length)throw new Error('Cannot add assembly component: '+issues[0].message);
  return next;
}
