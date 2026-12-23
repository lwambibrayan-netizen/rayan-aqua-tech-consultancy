/**
 * Explicit AquaIrrigation ↔ AquaEPANET demand exchange.
 * Mapping is user supplied: this module never guesses which hydraulic node
 * represents a field zone. Flow is converted from daily m3 to L/s over
 * stated irrigation operating hours.
 */
export type IrrigationZoneDemand={zoneId:string;zoneName:string;dailyVolumeM3:number;operatingHoursPerDay:number;priority?:number;startTime?:string;endTime?:string;endDayOffset?:number;designFlowLps?:number};
export type HydraulicNodeDemand={nodeId:string;zoneId:string;zoneName:string;dailyVolumeM3:number;operatingHoursPerDay:number;averageFlowLps:number;peakFlowLps:number;startTime?:string;endTime?:string;endDayOffset?:number;designFlowLps?:number;flowCapacityPass?:boolean;patternId?:string};
export type HydraulicDemandPattern={id:string;factors:number[]};
export type HydraulicDemandExchange={schemaVersion:1;source:'AquaIrrigation';target:'AquaEPANET';units:'L/s';demands:HydraulicNodeDemand[];patterns:HydraulicDemandPattern[];patternStepMinutes:number;unmappedZoneIds:string[];warnings:string[];basis?:{kind:'advanced-schedule-event'|'quick-calculator';eventDate?:string;grossVolumeM3:number;fieldAreaHa:number;sourceDescription:string}};
const IRRIGATION_PATTERN_STEP_MINUTES=5;
function parseClock(value:string,label:string){const match=/^(\d{1,2}):(\d{2})$/.exec(value);if(!match)throw new Error(label+' must use HH:MM time.');const h=Number(match[1]),m=Number(match[2]);if(h<0||h>23||m<0||m>59)throw new RangeError(label+' is outside the 24-hour clock.');return h*60+m;}
function makeDailyPattern(zone:IrrigationZoneDemand,id:string):HydraulicDemandPattern|undefined{
 if(!zone.startTime&&!zone.endTime)return undefined;
 if(!zone.startTime||!zone.endTime)throw new Error('Zone '+zone.zoneName+': both scheduled start and end times are required.');
 const start=parseClock(zone.startTime,'Zone '+zone.zoneName+' start time'),end=parseClock(zone.endTime,'Zone '+zone.zoneName+' end time');
 const dayOffset=zone.endDayOffset??(end<start?1:0);
 if(!Number.isInteger(dayOffset)||dayOffset<0||dayOffset>1)throw new RangeError('Zone '+zone.zoneName+': end-day offset must be zero or one.');
 const duration=end+dayOffset*1440-start;
 if(duration<=0||duration>1440)throw new RangeError('Zone '+zone.zoneName+': scheduled runtime must be greater than zero and no longer than 24 hours.');
 if(Math.abs(duration-zone.operatingHoursPerDay*60)>IRRIGATION_PATTERN_STEP_MINUTES)throw new Error('Zone '+zone.zoneName+': scheduled start/end time does not match its operating-hours demand basis. Rebuild the valve schedule before EPANET transfer.');
 const factors=Array.from({length:1440/IRRIGATION_PATTERN_STEP_MINUTES},(_,i)=>{
  const midpoint=i*IRRIGATION_PATTERN_STEP_MINUTES+IRRIGATION_PATTERN_STEP_MINUTES/2;
  const active=dayOffset===1?(midpoint>=start||midpoint<end):(midpoint>=start&&midpoint<end);
  return active?1:0;
 });
 return {id,factors};
}
function patternRows(pattern:HydraulicDemandPattern){const rows:string[]=[];for(let i=0;i<pattern.factors.length;i+=12)rows.push(pattern.id+' '+pattern.factors.slice(i,i+12).join(' '));return rows;}
function greatestCommonDivisor(a:number,b:number):number{while(b){const next=a%b;a=b;b=next;}return a;}
function expandPatternValues(values:number[],repeat:number):number[]{return values.flatMap(value=>Array.from({length:repeat},()=>value));}
function expandPatternText(value:string,repeat:number):string{const factors=value.split(/[\\s,]+/).filter(Boolean).map(Number);if(!factors.length||factors.some(v=>!Number.isFinite(v)||v<0))throw new Error('An existing EPANET demand pattern contains invalid multipliers and cannot be safely resampled.');return expandPatternValues(factors,repeat).join(' ');}
export function buildHydraulicDemandExchange(zones:IrrigationZoneDemand[],mapping:Record<string,string>,peakFactor=1):HydraulicDemandExchange{
 if(!Array.isArray(zones))throw new Error('Irrigation zones must be supplied as an array.');
 if(!Number.isFinite(peakFactor)||peakFactor<1)throw new RangeError('Irrigation peak factor must be at least 1.');
 const seen=new Set<string>(),demands:HydraulicNodeDemand[]=[],patterns:HydraulicDemandPattern[]=[],unmapped:string[]=[],warnings:string[]=[];
 for(const [zoneIndex,zone] of zones.entries()){
  if(!zone.zoneId?.trim()||seen.has(zone.zoneId))throw new Error('Every irrigation zone must have a unique non-empty ID.');
  seen.add(zone.zoneId);
  if(!Number.isFinite(zone.dailyVolumeM3)||zone.dailyVolumeM3<0)throw new RangeError('Zone '+zone.zoneName+': daily volume must be non-negative.');
  if(!Number.isFinite(zone.operatingHoursPerDay)||zone.operatingHoursPerDay<=0||zone.operatingHoursPerDay>24)throw new RangeError('Zone '+zone.zoneName+': operating hours must be greater than zero and no more than 24.');
  const nodeId=String(mapping[zone.zoneId]||'').trim();
  if(!nodeId){unmapped.push(zone.zoneId);continue;}
  if(!/^[A-Za-z0-9_.-]{1,31}$/.test(nodeId))throw new Error('EPANET node IDs must be 1–31 characters using letters, digits, underscore, period or hyphen.');
  if(zone.designFlowLps!==undefined&&(!Number.isFinite(zone.designFlowLps)||zone.designFlowLps<=0))throw new RangeError('Zone '+zone.zoneName+': design flow must be positive when supplied.');
  const average=zone.dailyVolumeM3*1000/(zone.operatingHoursPerDay*3600);
  const flowCapacityPass=zone.designFlowLps===undefined?undefined:average<=zone.designFlowLps+1e-9;
  const patternId='RAIIRR_'+zone.zoneId.replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,18)+'_'+(zoneIndex+1);
  const pattern=makeDailyPattern(zone,patternId);if(pattern)patterns.push(pattern);
  demands.push({nodeId,zoneId:zone.zoneId,zoneName:zone.zoneName,dailyVolumeM3:zone.dailyVolumeM3,
   operatingHoursPerDay:zone.operatingHoursPerDay,averageFlowLps:average,peakFlowLps:average*peakFactor,
   ...(zone.startTime?{startTime:zone.startTime}:{}),...(zone.endTime?{endTime:zone.endTime}:{}),...(zone.endDayOffset===undefined?{}:{endDayOffset:zone.endDayOffset}),
   ...(pattern?{patternId}:{}),...(zone.designFlowLps===undefined?{}:{designFlowLps:zone.designFlowLps,flowCapacityPass})});
 }
 if(unmapped.length)warnings.push('Map every irrigation zone to an existing EPANET junction before applying this exchange.');
 if(demands.some(d=>d.dailyVolumeM3===0))warnings.push('One or more mapped zones have zero daily irrigation volume.');
 if(demands.some(d=>d.flowCapacityPass===false))warnings.push('One or more zone average flows exceed the zone design-flow capacity. Revise the runtime or design flow before applying demands.');
 if(demands.some(d=>d.averageFlowLps>0))warnings.push('Flows represent irrigation-only operating-period averages; add domestic, leakage, fire and other demands separately, and check simultaneous zone operation.');
 if(peakFactor>1)warnings.push('Peak flow is provided as a separate check value only. Applying this exchange writes average operating-period base demand; configure and validate an EPANET time pattern before using peak demand in an extended-period simulation.');
 if(patterns.length)warnings.push('Scheduled zone runtimes are represented as five-minute EPANET demand patterns. Set the EPANET simulation duration to at least 24 hours to assess a complete irrigation day.');
 return {schemaVersion:1,source:'AquaIrrigation',target:'AquaEPANET',units:'L/s',demands,patterns,patternStepMinutes:IRRIGATION_PATTERN_STEP_MINUTES,unmappedZoneIds:unmapped,warnings};
}
export function applyHydraulicDemandExchange<T extends {nodes:Array<{id:string;kind:string;demand:number;demandPattern?:string;demandCategories?:Array<{baseDemandLps:number;category?:string;patternId?:string}>}>;settings?:{patternStep?:number;patternStart?:number;demandPattern?:string};inpExtras?:Record<string,string[]>}>(network:T,exchange:HydraulicDemandExchange):T{
 if(!network||!Array.isArray(network.nodes))throw new Error('A valid EPANET network with a node list is required.');
 if(!exchange||exchange.source!=='AquaIrrigation'||exchange.target!=='AquaEPANET'||!Array.isArray(exchange.demands))throw new Error('A valid AquaIrrigation demand exchange is required.');
 if(exchange.demands.some(d=>d.flowCapacityPass===false))throw new Error('One or more irrigation zone demands exceed their design-flow capacity; correct the valve runtime before applying the EPANET exchange.');
 const copy=structuredClone(network);
 const missing:string[]=[];
 const demandByNode=new Map<string,HydraulicNodeDemand[]>();
 for(const d of exchange.demands){
  if(!d.nodeId||!Number.isFinite(d.averageFlowLps)||d.averageFlowLps<0)throw new Error('Every exchanged demand requires a node ID and a non-negative finite average flow.');
  demandByNode.set(d.nodeId,[...(demandByNode.get(d.nodeId)||[]),d]);
 }
 for(const [nodeId,zoneDemands] of demandByNode){
  const node=copy.nodes.find(n=>n.id===nodeId);
  if(!node){missing.push(nodeId);continue;}
  if(node.kind!=='J')throw new Error('Irrigation demand can only be applied to an EPANET junction (kind J). '+nodeId+' is kind '+node.kind+'.');
  if(!Number.isFinite(node.demand)||node.demand<0)throw new Error('EPANET node '+nodeId+' has an invalid existing base demand.');
  const existing=node.demandCategories||[];
  if(existing.some(x=>!Number.isFinite(x.baseDemandLps)||x.baseDemandLps<0))throw new Error('EPANET node '+nodeId+' has an invalid demand category.');
  // Preserve all non-irrigation demand categories and replace this module's
  // categories atomically, retaining a separate pattern for each scheduled zone.
  const categories=existing.filter(x=>x.category!=='AquaIrrigation').map(x=>({...x}));
  const unscheduled=zoneDemands.filter(d=>!d.patternId),scheduled=zoneDemands.filter(d=>Boolean(d.patternId));
  if(unscheduled.length)categories.push({baseDemandLps:unscheduled.reduce((sum,d)=>sum+d.averageFlowLps,0),category:'AquaIrrigation'});
  scheduled.forEach(d=>categories.push({baseDemandLps:d.averageFlowLps,category:'AquaIrrigation',patternId:d.patternId}));
  node.demandCategories=categories;
 }
 if(missing.length)throw new Error('Mapped EPANET junction(s) not found: '+missing.join(', '));
 const exchangePatterns=Array.isArray(exchange.patterns)?exchange.patterns:[];
 if(exchangePatterns.length){
  if(!copy.settings)throw new Error('AquaNet hydraulic settings are required to apply scheduled irrigation patterns.');
  if((copy.settings.patternStart??0)>1e-9)throw new Error('Set AquaNet Pattern Start to 00:00 before applying clock-based irrigation schedules. Existing pattern-start settings have not been changed.');
  const exchangeStepSeconds=Math.round(exchange.patternStepMinutes*60),oldStepHours=copy.settings.patternStep??1,oldStepSeconds=Math.round(oldStepHours*3600);
  if(!Number.isFinite(exchangeStepSeconds)||exchangeStepSeconds<=0||Math.abs(exchangeStepSeconds-exchange.patternStepMinutes*60)>1e-6||!Number.isFinite(oldStepSeconds)||oldStepSeconds<=0||Math.abs(oldStepSeconds-oldStepHours*3600)>1e-6)throw new Error('AquaNet pattern timesteps must be positive whole-second intervals before irrigation schedules can be applied.');
  const commonStepSeconds=greatestCommonDivisor(exchangeStepSeconds,oldStepSeconds),oldRepeat=oldStepSeconds/commonStepSeconds,exchangeRepeat=exchangeStepSeconds/commonStepSeconds;
  copy.nodes.forEach(node=>{if(node.demandPattern?.trim())node.demandPattern=expandPatternText(node.demandPattern,oldRepeat);});
  if(copy.settings.demandPattern?.trim())copy.settings.demandPattern=expandPatternText(copy.settings.demandPattern,oldRepeat);
  const generatedIds=new Set(exchangePatterns.map(pattern=>pattern.id));
  const currentRows=copy.inpExtras?.PATTERNS||[];
  const preservedRows=currentRows.filter(line=>!generatedIds.has(line.trim().split(/\s+/)[0]||''));
  const existingPatternFactors=new Map<string,number[]>();
  preservedRows.forEach(line=>{const fields=line.trim().split(/\s+/),id=fields.shift()||'',values=fields.map(Number);if(!id||!values.length||values.some(value=>!Number.isFinite(value)||value<0))throw new Error('An existing EPANET pattern is invalid and cannot be safely resampled for irrigation.');existingPatternFactors.set(id,[...(existingPatternFactors.get(id)||[]),...values]);});
  const resampledExistingRows=[...existingPatternFactors.entries()].flatMap(([id,factors])=>patternRows({id,factors:expandPatternValues(factors,oldRepeat)}));
  const generatedRows=exchangePatterns.flatMap(pattern=>{
   if(!/^[A-Za-z0-9_.-]{1,31}$/.test(pattern.id)||!Array.isArray(pattern.factors)||!Number.isFinite(exchange.patternStepMinutes)||exchange.patternStepMinutes<=0||1440%exchange.patternStepMinutes!==0||pattern.factors.length!==1440/exchange.patternStepMinutes||pattern.factors.some(value=>!Number.isFinite(value)||value<0))throw new Error('AquaIrrigation supplied an invalid EPANET demand pattern.');
   return patternRows({id:pattern.id,factors:expandPatternValues(pattern.factors,exchangeRepeat)});
  });
  copy.inpExtras={...(copy.inpExtras||{}),PATTERNS:[...resampledExistingRows,...generatedRows]};
  copy.settings={...copy.settings,patternStep:commonStepSeconds/3600};
 }
 return copy;
}

export type ScheduledIrrigationZone={zoneId:string;zoneName:string;areaHa:number;priority?:number;designFlowLps?:number};
/** Distribute one advanced schedule event across mapped irrigation zones by their measured areas. */
export function buildScheduledZoneDemands(
 zones:ScheduledIrrigationZone[],event:{date:string;grossVolumeM3:number},fieldAreaHa:number,operatingHoursPerDay?:number,operatingHoursByZone?:Record<string,number>,scheduleByZone?:Record<string,{startTime:string;endTime:string;endDayOffset:number}>,
):IrrigationZoneDemand[]{
 if(!Array.isArray(zones)||!zones.length)throw new Error('At least one irrigation zone is required.');
 if(!Number.isFinite(fieldAreaHa)||fieldAreaHa<=0)throw new RangeError('Scheduled field area must be greater than zero.');
 if(!event?.date||!Number.isFinite(event.grossVolumeM3)||event.grossVolumeM3<=0)throw new RangeError('A dated positive irrigation schedule event is required.');
 if(operatingHoursPerDay!==undefined&&(!Number.isFinite(operatingHoursPerDay)||operatingHoursPerDay<=0||operatingHoursPerDay>24))throw new RangeError('Operating hours must be greater than zero and no more than 24.');
 if(operatingHoursPerDay===undefined&&!operatingHoursByZone)throw new Error('Supply a common operating window or a runtime for every zone.');
 const zoneArea=zones.reduce((sum,z)=>sum+z.areaHa,0);
 if(zones.some(z=>!z.zoneId?.trim()||!z.zoneName?.trim()||!Number.isFinite(z.areaHa)||z.areaHa<=0))throw new Error('Every irrigation zone requires an ID, name and positive measured area.');
 if(zoneArea>fieldAreaHa+Math.max(.001,fieldAreaHa*.001))throw new Error('The sum of irrigation-zone areas exceeds the measured field area.');
 return zones.map(z=>{
  const hours=operatingHoursByZone?.[z.zoneId]??operatingHoursPerDay;
  if(!Number.isFinite(hours)||hours!<=0||hours!>24)throw new RangeError('Zone '+z.zoneName+' requires operating hours greater than zero and no more than 24.');
  return {zoneId:z.zoneId,zoneName:z.zoneName,dailyVolumeM3:event.grossVolumeM3*z.areaHa/fieldAreaHa,
   operatingHoursPerDay:hours!,priority:z.priority,...(z.designFlowLps===undefined?{}:{designFlowLps:z.designFlowLps}),...(scheduleByZone?.[z.zoneId]??{})};
 });
}
