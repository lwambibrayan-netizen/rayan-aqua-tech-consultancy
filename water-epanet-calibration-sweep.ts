/**
 * M6 single-parameter calibration sweep using repeated real OWA-EPANET runs.
 * The best factor is a recommendation only; the original INP is never mutated.
 */
import { runEpanetHydraulicSimulation } from './water-epanet-runner';
import { assessModelCalibration, type CalibrationMetric, type FieldObservation, type CalibrationAssessment, type SimulatedObservation } from './water-model-calibration';
type Simulator=(input:string)=>Promise<{results:Array<{timeSeconds:number;nodes:Array<{id:string;pressureM?:number}>;links:Array<{id:string;flowLps?:number;velocityMs?:number}>}>;engine:string;report:string}>;
export type CalibrationSweepOptions={
 parameter:'demandMultiplier'|'pipeRoughnessMultiplier';
 metric:'pressureM'|'flowLps'|'velocityMs';
 candidateFactors:number[];
 simulationStart:string|number;
 timeToleranceSeconds?:number;
 targetPipeId?:string;
};
export type CalibrationSweepCandidate={factor:number;rmse:number|null;mae:number|null;bias:number|null;matchedCount:number;unmatchedCount:number;feasible:boolean;issue?:string;engine:string};
export type CalibrationSweepResult={parameter:CalibrationSweepOptions['parameter'];metric:CalibrationSweepOptions['metric'];targetPipeId?:string;candidates:CalibrationSweepCandidate[];recommendedFactor:number|null;engine:string};

export function applyCalibrationFactorToInp(input:string,parameter:CalibrationSweepOptions['parameter'],factor:number,targetPipeId?:string):string{
 if(!Number.isFinite(factor)||factor<=0)throw new Error('Calibration factor must be a positive finite multiplier.');
 if(parameter==='pipeRoughnessMultiplier'&&!targetPipeId?.trim())throw new Error('Select a target pipe for roughness calibration.');
 let section='',changed=0;
 const lines=input.replace(/\r/g,'').split('\n').map(raw=>{
  const trimmed=raw.trim();const header=trimmed.match(/^\[([^\]]+)\]$/);if(header){section=header[1].toUpperCase();return raw;}
  if(!trimmed||trimmed.startsWith(';'))return raw;
  const parts=raw.split(';');const tokens=parts[0].trim().split(/\s+/);
  let index=-1,shouldScale=false;
  if(parameter==='demandMultiplier'&&section==='JUNCTIONS'&&tokens.length>=3){index=2;shouldScale=true;}
  if(parameter==='demandMultiplier'&&section==='DEMANDS'&&tokens.length>=2){index=1;shouldScale=true;}
  if(parameter==='pipeRoughnessMultiplier'&&section==='PIPES'&&tokens.length>=6&&tokens[0].toUpperCase()===targetPipeId!.toUpperCase()){index=5;shouldScale=true;}
  if(!shouldScale)return raw;
  const value=Number(tokens[index]);if(!Number.isFinite(value))throw new Error('Invalid calibration parameter in '+section+' row '+tokens[0]+'.');
  tokens[index]=String(value*factor);changed++;
  return tokens.join(' ')+(parts.length>1?';'+parts.slice(1).join(';'):'');
 });
 if(!changed)throw new Error(parameter==='pipeRoughnessMultiplier'?'Target pipe was not found in [PIPES].':'No junction or additional demand values were available to scale.');
 return lines.join('\n');
}
function simulationObservations(results:Awaited<ReturnType<typeof runEpanetHydraulicSimulation>>['results'],metric:CalibrationSweepOptions['metric']):SimulatedObservation[]{
 const values:SimulatedObservation[]=[];
 results.forEach(frame=>{
  if(metric==='pressureM')frame.nodes.forEach(node=>{if(typeof node.pressureM==='number'&&Number.isFinite(node.pressureM))values.push({timeSeconds:frame.timeSeconds,elementId:node.id,metric,value:node.pressureM});});
  if(metric==='flowLps')frame.links.forEach(link=>{if(typeof link.flowLps==='number'&&Number.isFinite(link.flowLps))values.push({timeSeconds:frame.timeSeconds,elementId:link.id,metric,value:link.flowLps});});
  if(metric==='velocityMs')frame.links.forEach(link=>{if(typeof link.velocityMs==='number'&&Number.isFinite(link.velocityMs))values.push({timeSeconds:frame.timeSeconds,elementId:link.id,metric,value:link.velocityMs});});
 });
 return values;
}
export async function runEpanetCalibrationSweep(
 input:string,observations:FieldObservation[],options:CalibrationSweepOptions,
 simulate:Simulator=runEpanetHydraulicSimulation
):Promise<CalibrationSweepResult>{
 if(!input.trim()||!input.includes('[END]'))throw new Error('A complete EPANET INP model ending with [END] is required.');
 if(!observations.length)throw new Error('At least one field observation is required for calibration.');
 if(!Number.isFinite(options.timeToleranceSeconds??1800)||(options.timeToleranceSeconds??1800)<0)throw new Error('Calibration time tolerance must be non-negative.');
 const factors=[...new Set(options.candidateFactors)].sort((a,b)=>a-b);
 if(!factors.length||factors.some(factor=>!Number.isFinite(factor)||factor<=0))throw new Error('Provide positive finite calibration factors.');
 if(factors.length>20)throw new Error('A calibration sweep is limited to 20 candidate factors per run.');
 const selected=observations.filter(item=>item.metric===options.metric);
 if(!selected.length)throw new Error('No field observations match the selected calibration metric.');
 const candidates:CalibrationSweepCandidate[]=[];
 for(const factor of factors){
  try{
   const adjusted=applyCalibrationFactorToInp(input,options.parameter,factor,options.targetPipeId);
   const output=await simulate(adjusted);
   const simulated=simulationObservations(output.results,options.metric);
   const assessment:CalibrationAssessment=assessModelCalibration(selected,simulated,{simulationStart:options.simulationStart,timeToleranceSeconds:options.timeToleranceSeconds??1800});
   const stats=assessment.statistics.find(item=>item.metric===options.metric);
   candidates.push({factor,rmse:stats?.rootMeanSquareError??null,mae:stats?.meanAbsoluteError??null,bias:stats?.bias??null,matchedCount:assessment.overall.matchedCount,unmatchedCount:assessment.overall.unmatchedCount,feasible:!!stats&&Number.isFinite(stats.rootMeanSquareError),engine:output.engine,...(!stats?{issue:'No field observations matched this EPANET candidate.'}:{})});
  }catch(error){candidates.push({factor,rmse:null,mae:null,bias:null,matchedCount:0,unmatchedCount:selected.length,feasible:false,issue:error instanceof Error?error.message:'EPANET candidate failed.',engine:'OWA-EPANET'});}
 }
 const best=candidates.filter(candidate=>candidate.feasible&&candidate.rmse!==null).sort((a,b)=>(a.rmse??Infinity)-(b.rmse??Infinity)||a.factor-b.factor)[0];
 return {parameter:options.parameter,metric:options.metric,...(options.targetPipeId?{targetPipeId:options.targetPipeId}:{}),candidates,recommendedFactor:best?.factor??null,engine:candidates.find(candidate=>candidate.feasible)?.engine??'OWA-EPANET'};
}
