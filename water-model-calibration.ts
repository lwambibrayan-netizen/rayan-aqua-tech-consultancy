/**
 * M6 field-data comparison and calibration diagnostics.
 * This module aligns field observations with EPANET output; it does not
 * silently alter model parameters or claim that a model is calibrated.
 */
export type CalibrationMetric = 'pressureM' | 'flowLps' | 'velocityMs' | 'tankLevelM' | 'chlorineMgL' | 'waterAgeHours' | 'sourceTracePct';
export type FieldObservation = { observedAt: string | number; elementId: string; metric: CalibrationMetric; value: number; unit?: string };
export type SimulatedObservation = { timeSeconds: number; elementId: string; metric: CalibrationMetric; value: number };
export type CalibrationMatch = { elementId: string; metric: CalibrationMetric; observedAt: string | number; simulationTimeSeconds: number; offsetSeconds: number; observedValue: number; simulatedValue: number; residual: number };
export type CalibrationMetricStatistics = { metric: CalibrationMetric; count: number; bias: number; meanAbsoluteError: number; rootMeanSquareError: number; meanAbsolutePercentageError: number | null; observedMean: number; simulatedMean: number; observedRange: number; coefficientOfDetermination: number | null };
export type CalibrationAssessment = { matched: CalibrationMatch[]; unmatched: FieldObservation[]; statistics: CalibrationMetricStatistics[]; overall: { matchedCount: number; unmatchedCount: number; meanAbsoluteError: number | null; rootMeanSquareError: number | null }; };

const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const key=(id:string,metric:CalibrationMetric)=>id.trim().toUpperCase()+'|'+metric;
function parseTimestamp(value:string|number):number {
  if(typeof value==='number') return value;
  const parsed=Date.parse(value);
  if(!Number.isFinite(parsed)) throw new Error('Observation timestamp must be a valid ISO date/time or epoch milliseconds.');
  return parsed;
}
function csvRows(input:string):string[][] {
  const rows:string[][]=[];let row:string[]=[],field='',quoted=false;
  for(let i=0;i<input.length;i++){
    const char=input[i];
    if(quoted){if(char==='"'&&input[i+1]==='"'){field+='"';i++;}else if(char==='"')quoted=false;else field+=char;}
    else if(char==='"') quoted=true;
    else if(char===','){row.push(field);field='';}
    else if(char==='\n'){row.push(field.replace(/\r$/,''));if(row.some(v=>v.trim()))rows.push(row);row=[];field='';}
    else field+=char;
  }
  if(quoted) throw new Error('CSV contains an unterminated quoted field.');
  row.push(field.replace(/\r$/,''));if(row.some(v=>v.trim()))rows.push(row);
  return rows;
}
const unitFactors:Record<CalibrationMetric,Record<string,number>>={
  pressureM:{m:1,metre:1,metres:1,kpa:1/9.80665,bar:10.19716213,psi:0.70306958},
  flowLps:{'l/s':1,lps:1,'m3/h':1000/3600,cmh:1000/3600,'m3/s':1000,gpm:0.0630902},
  velocityMs:{'m/s':1,ms:1,'ft/s':0.3048},
  tankLevelM:{m:1,metre:1,metres:1,ft:0.3048},
  chlorineMgL:{'mg/l':1,mgl:1,ppm:1,'ug/l':0.001},
  waterAgeHours:{h:1,hr:1,hours:1,min:1/60,minutes:1/60,days:24},
  sourceTracePct:{'%':1,percent:1,pct:1},
};
export function normalizeCalibrationValue(value:number,metric:CalibrationMetric,unit=''):number {
  if(!finite(value)) throw new Error('Calibration value must be finite.');
  const normalized=unit.trim().toLowerCase().replace(/\s+/g,'');
  const factor=unitFactors[metric][normalized];
  if(factor===undefined) throw new Error('Unsupported '+metric+' unit: '+(unit||'(blank)')+'.');
  return value*factor;
}
/** Parse a simple observation CSV with columns timestamp, element_id, metric, value and optional unit. */
export function parseFieldObservationCsv(input:string):{observations:FieldObservation[];errors:string[]} {
  const rows=csvRows(input);
  if(rows.length<2) throw new Error('Field-data CSV must contain a header and at least one observation.');
  const headers=rows[0].map(value=>value.trim().toLowerCase().replace(/[\s-]+/g,'_'));
  const index=(...names:string[])=>headers.findIndex(header=>names.includes(header));
  const timeIndex=index('timestamp','observed_at','datetime','date_time');
  const idIndex=index('element_id','node_id','link_id','id');
  const metricIndex=index('metric','parameter','measurement');
  const valueIndex=index('value','observed_value','measurement_value');
  const unitIndex=index('unit','units');
  if([timeIndex,idIndex,metricIndex,valueIndex].some(i=>i<0)) throw new Error('CSV requires timestamp, element_id, metric and value columns.');
  const observations:FieldObservation[]=[];const errors:string[]=[];
  const aliases:Record<string,CalibrationMetric>={pressure:'pressureM',pressure_m:'pressureM',flow:'flowLps',flow_lps:'flowLps',velocity:'velocityMs',velocity_ms:'velocityMs',tank_level:'tankLevelM',tanklevel:'tankLevelM',chlorine:'chlorineMgL',chlorine_mgl:'chlorineMgL',water_age:'waterAgeHours',waterage:'waterAgeHours',source_trace:'sourceTracePct',source_trace_pct:'sourceTracePct',trace_percent:'sourceTracePct'};
  const canonicalUnits:Record<CalibrationMetric,string>={pressureM:'m',flowLps:'l/s',velocityMs:'m/s',tankLevelM:'m',chlorineMgL:'mg/l',waterAgeHours:'h',sourceTracePct:'%'};
  rows.slice(1).forEach((row,i)=>{
    const line=i+2;const timestamp=row[timeIndex]?.trim(),elementId=row[idIndex]?.trim(),metricRaw=row[metricIndex]?.trim();
    const metric=(aliases[metricRaw?.toLowerCase()]??metricRaw) as CalibrationMetric;const rawValue=row[valueIndex]?.trim()??'';const value=Number(rawValue);
    if(!timestamp||!elementId||!['pressureM','flowLps','velocityMs','tankLevelM','chlorineMgL','waterAgeHours','sourceTracePct'].includes(metric)||!rawValue||!Number.isFinite(value)){errors.push('Line '+line+': missing timestamp/ID, unsupported metric or invalid value.');return;}
    try{parseTimestamp(timestamp);const unit=(unitIndex>=0?row[unitIndex]?.trim():'')||canonicalUnits[metric];observations.push({observedAt:timestamp,elementId,metric,value:normalizeCalibrationValue(value,metric,unit),unit:'canonical'});}
    catch(error){errors.push('Line '+line+': '+(error instanceof Error?error.message:'invalid observation')); }
  });
  return {observations,errors};
}
/** Match by stable element ID and metric to the nearest EPANET result within a time tolerance. */
export function assessModelCalibration(
  observations:FieldObservation[],
  simulated:SimulatedObservation[],
  options:{simulationStart:string|number;timeToleranceSeconds?:number}
):CalibrationAssessment {
  const startMs=parseTimestamp(options.simulationStart);const tolerance=options.timeToleranceSeconds??1800;
  if(!finite(tolerance)||tolerance<0) throw new Error('Calibration time tolerance must be a non-negative number of seconds.');
  const grouped=new Map<string,SimulatedObservation[]>();
  simulated.forEach(sample=>{if(!finite(sample.timeSeconds)||!finite(sample.value)||!sample.elementId.trim())return;const k=key(sample.elementId,sample.metric);const list=grouped.get(k)??[];list.push(sample);grouped.set(k,list);});
  grouped.forEach(list=>list.sort((a,b)=>a.timeSeconds-b.timeSeconds));
  const matched:CalibrationMatch[]=[],unmatched:FieldObservation[]=[];
  observations.forEach(observation=>{
    if(!finite(observation.value)||!observation.elementId.trim()){unmatched.push(observation);return;}
    let observedMs:number;try{observedMs=parseTimestamp(observation.observedAt);}catch{unmatched.push(observation);return;}
    const targetSeconds=(observedMs-startMs)/1000;
    const candidates=grouped.get(key(observation.elementId,observation.metric))??[];
    let nearest:SimulatedObservation|undefined,best=Infinity;
    for(const candidate of candidates){const difference=Math.abs(candidate.timeSeconds-targetSeconds);if(difference<best){best=difference;nearest=candidate;}}
    if(!nearest||best>tolerance){unmatched.push(observation);return;}
    matched.push({elementId:observation.elementId,metric:observation.metric,observedAt:observation.observedAt,simulationTimeSeconds:nearest.timeSeconds,offsetSeconds:nearest.timeSeconds-targetSeconds,observedValue:observation.value,simulatedValue:nearest.value,residual:nearest.value-observation.value});
  });
  const metrics=[...new Set(matched.map(item=>item.metric))];
  const statistics=metrics.map(metric=>{
    const values=matched.filter(item=>item.metric===metric);const n=values.length;
    const observedMean=values.reduce((sum,item)=>sum+item.observedValue,0)/n;
    const simulatedMean=values.reduce((sum,item)=>sum+item.simulatedValue,0)/n;
    const residuals=values.map(item=>item.residual);
    const bias=residuals.reduce((sum,value)=>sum+value,0)/n;
    const meanAbsoluteError=residuals.reduce((sum,value)=>sum+Math.abs(value),0)/n;
    const rootMeanSquareError=Math.sqrt(residuals.reduce((sum,value)=>sum+value*value,0)/n);
    const nonZero=values.filter(item=>Math.abs(item.observedValue)>1e-12);
    const meanAbsolutePercentageError=nonZero.length?nonZero.reduce((sum,item)=>sum+Math.abs(item.residual/item.observedValue)*100,0)/nonZero.length:null;
    const observedValues=values.map(item=>item.observedValue);const range=Math.max(...observedValues)-Math.min(...observedValues);
    const total=values.reduce((sum,item)=>sum+(item.observedValue-observedMean)**2,0);
    const unexplained=values.reduce((sum,item)=>sum+item.residual**2,0);
    return {metric,count:n,bias,meanAbsoluteError,rootMeanSquareError,meanAbsolutePercentageError,observedMean,simulatedMean,observedRange:range,coefficientOfDetermination:total>1e-12?1-unexplained/total:null};
  });
  const residuals=matched.map(item=>item.residual);
  return {matched,unmatched,statistics,overall:{matchedCount:matched.length,unmatchedCount:unmatched.length,meanAbsoluteError:residuals.length?residuals.reduce((sum,value)=>sum+Math.abs(value),0)/residuals.length:null,rootMeanSquareError:residuals.length?Math.sqrt(residuals.reduce((sum,value)=>sum+value*value,0)/residuals.length):null}};
}
