/**
 * Explicit AquaIrrigation ↔ AquaEPANET demand exchange.
 * Mapping is user supplied: this module never guesses which hydraulic node
 * represents a field zone. Flow is converted from daily m3 to L/s over
 * stated irrigation operating hours.
 */
export type IrrigationZoneDemand={zoneId:string;zoneName:string;dailyVolumeM3:number;operatingHoursPerDay:number;priority?:number;startTime?:string;endTime?:string;endDayOffset?:number;designFlowLps?:number};
export type HydraulicNodeDemand={nodeId:string;zoneId:string;zoneName:string;dailyVolumeM3:number;operatingHoursPerDay:number;averageFlowLps:number;peakFlowLps:number;startTime?:string;endTime?:string;endDayOffset?:number;designFlowLps?:number;flowCapacityPass?:boolean};
export type HydraulicDemandExchange={schemaVersion:1;source:'AquaIrrigation';target:'AquaEPANET';units:'L/s';demands:HydraulicNodeDemand[];unmappedZoneIds:string[];warnings:string[];basis?:{kind:'advanced-schedule-event'|'quick-calculator';eventDate?:string;grossVolumeM3:number;fieldAreaHa:number;sourceDescription:string}};
export function buildHydraulicDemandExchange(zones:IrrigationZoneDemand[],mapping:Record<string,string>,peakFactor=1):HydraulicDemandExchange{
 if(!Array.isArray(zones))throw new Error('Irrigation zones must be supplied as an array.');
 if(!Number.isFinite(peakFactor)||peakFactor<1)throw new RangeError('Irrigation peak factor must be at least 1.');
 const seen=new Set<string>(),demands:HydraulicNodeDemand[]=[],unmapped:string[]=[],warnings:string[]=[];
 for(const zone of zones){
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
  demands.push({nodeId,zoneId:zone.zoneId,zoneName:zone.zoneName,dailyVolumeM3:zone.dailyVolumeM3,
   operatingHoursPerDay:zone.operatingHoursPerDay,averageFlowLps:average,peakFlowLps:average*peakFactor,
   ...(zone.startTime?{startTime:zone.startTime}:{}),...(zone.endTime?{endTime:zone.endTime}:{}),...(zone.endDayOffset===undefined?{}:{endDayOffset:zone.endDayOffset}),
   ...(zone.designFlowLps===undefined?{}:{designFlowLps:zone.designFlowLps,flowCapacityPass})});
 }
 if(unmapped.length)warnings.push('Map every irrigation zone to an existing EPANET junction before applying this exchange.');
 if(demands.some(d=>d.dailyVolumeM3===0))warnings.push('One or more mapped zones have zero daily irrigation volume.');
 if(demands.some(d=>d.flowCapacityPass===false))warnings.push('One or more zone average flows exceed the zone design-flow capacity. Revise the runtime or design flow before applying demands.');
 if(demands.some(d=>d.averageFlowLps>0))warnings.push('Flows represent irrigation-only operating-period averages; add domestic, leakage, fire and other demands separately, and check simultaneous zone operation.');
 if(peakFactor>1)warnings.push('Peak flow is provided as a separate check value only. Applying this exchange writes average operating-period base demand; configure and validate an EPANET time pattern before using peak demand in an extended-period simulation.');
 return {schemaVersion:1,source:'AquaIrrigation',target:'AquaEPANET',units:'L/s',demands,unmappedZoneIds:unmapped,warnings};
}
export function applyHydraulicDemandExchange<T extends {nodes:Array<{id:string;demand:number;demandCategories?:Array<{baseDemandLps:number;category?:string}>}>}>(network:T,exchange:HydraulicDemandExchange):T{
 if(!network||!Array.isArray(network.nodes))throw new Error('A valid EPANET network with a node list is required.');
 if(!exchange||exchange.source!=='AquaIrrigation'||exchange.target!=='AquaEPANET'||!Array.isArray(exchange.demands))throw new Error('A valid AquaIrrigation demand exchange is required.');
 if(exchange.demands.some(d=>d.flowCapacityPass===false))throw new Error('One or more irrigation zone demands exceed their design-flow capacity; correct the valve runtime before applying the EPANET exchange.');
 const copy=structuredClone(network);
 const missing:string[]=[];
 const irrigationByNode=new Map<string,number>();
 for(const d of exchange.demands){
  if(!d.nodeId||!Number.isFinite(d.averageFlowLps)||d.averageFlowLps<0)throw new Error('Every exchanged demand requires a node ID and a non-negative finite average flow.');
  irrigationByNode.set(d.nodeId,(irrigationByNode.get(d.nodeId)||0)+d.averageFlowLps);
 }
 for(const [nodeId,irrigationFlow] of irrigationByNode){
  const node=copy.nodes.find(n=>n.id===nodeId);
  if(!node){missing.push(nodeId);continue;}
  if(!Number.isFinite(node.demand)||node.demand<0)throw new Error('EPANET node '+nodeId+' has an invalid existing base demand.');
  const existing=node.demandCategories||[];
  if(existing.some(x=>!Number.isFinite(x.baseDemandLps)||x.baseDemandLps<0))throw new Error('EPANET node '+nodeId+' has an invalid demand category.');
  const previousIrrigationTotal=existing.filter(x=>x.category==='AquaIrrigation').reduce((sum,x)=>sum+x.baseDemandLps,0);
  const categories=existing.filter(x=>x.category!=='AquaIrrigation').map(x=>({...x}));
  const categoryTotal=categories.reduce((sum,x)=>sum+x.baseDemandLps,0);
  const baseDemandExcludingPreviousIrrigation=Math.max(0,node.demand-previousIrrigationTotal);
  const unclassifiedBase=Math.max(0,baseDemandExcludingPreviousIrrigation-categoryTotal);
  if(unclassifiedBase>1e-9)categories.push({baseDemandLps:unclassifiedBase,category:'Existing / unclassified'});
  categories.push({baseDemandLps:irrigationFlow,category:'AquaIrrigation'});
  node.demandCategories=categories;
  node.demand=categories.reduce((sum,x)=>sum+x.baseDemandLps,0);
 }
 if(missing.length)throw new Error('Mapped EPANET junction(s) not found: '+missing.join(', '));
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
