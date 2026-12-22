/**
 * Daily irrigation-source allocation and balancing-storage simulation.
 * Supply availability and environmental reserve are explicit daily inputs.
 * No hydrological yield or groundwater sustainability is inferred.
 */
export type SourceDay={day:string;availableSupplyM3:number;environmentalReserveM3:number;irrigationDemandM3:number;otherCommittedDemandM3?:number};
export type StorageConfig={usableCapacityM3:number;initialStorageM3:number;minimumOperatingStorageM3?:number;maximumDailyReleaseM3?:number};
export type SourceBalanceRow={day:string;availableAfterReserveM3:number;committedDemandM3:number;irrigationDeliveredM3:number;irrigationDeficitM3:number;storageStartM3:number;storageEndM3:number;spillM3:number;shortageM3:number};
export type SourceBalanceSummary={rows:SourceBalanceRow[];totalDemandM3:number;totalDeliveredM3:number;totalDeficitM3:number;irrigationReliabilityPct:number;daysWithDeficit:number;maximumStorageM3:number};
const finite=(n:number)=>Number.isFinite(n);
export function simulateSourceAndStorage(days:SourceDay[],config:StorageConfig):SourceBalanceSummary {
 if(!Array.isArray(days)||days.length===0) throw new Error('At least one daily source and demand record is required.');
 for(const [k,v] of Object.entries(config)) if(v!==undefined&&(!finite(v)||v<0)) throw new RangeError(k+' must be finite and non-negative.');
 if(config.initialStorageM3>config.usableCapacityM3) throw new RangeError('Initial storage cannot exceed usable capacity.');
 if((config.minimumOperatingStorageM3??0)>config.usableCapacityM3) throw new RangeError('Minimum operating storage cannot exceed capacity.');
 const minimum=config.minimumOperatingStorageM3??0;
 let storage=config.initialStorageM3;
 const rows=days.map((d,i)=>{
  for(const [k,v] of Object.entries({availableSupplyM3:d.availableSupplyM3,environmentalReserveM3:d.environmentalReserveM3,
   irrigationDemandM3:d.irrigationDemandM3,otherCommittedDemandM3:d.otherCommittedDemandM3??0}))
   if(!finite(v)||v<0) throw new RangeError('Day '+i+': '+k+' must be finite and non-negative.');
  if(!d.day.trim()) throw new Error('Each source-balance record requires a day label.');
  if(d.environmentalReserveM3>d.availableSupplyM3) throw new RangeError('Environmental reserve cannot exceed available supply.');
  const start=storage;
  const supply=d.availableSupplyM3-d.environmentalReserveM3;
  const other=d.otherCommittedDemandM3??0;
  const releaseLimit=config.maximumDailyReleaseM3??Infinity;
  const available=supply+Math.max(0,start-minimum);
  const otherDelivered=Math.min(other,available,releaseLimit);
  let remainingRelease=releaseLimit-otherDelivered;
  const remaining=available-otherDelivered;
  const delivered=Math.min(d.irrigationDemandM3,remaining,remainingRelease);
  const deficit=d.irrigationDemandM3-delivered;
  const sourceSurplus=Math.max(0,supply-otherDelivered-delivered);
  const storageAfterRelease=Math.max(minimum,start-Math.max(0,otherDelivered+delivered-supply));
  const room=Math.max(0,config.usableCapacityM3-storageAfterRelease);
  const spill=Math.max(0,sourceSurplus-room);
  storage=Math.min(config.usableCapacityM3,storageAfterRelease+sourceSurplus);
  const shortage=Math.max(0,other-otherDelivered);
  return {day:d.day,availableAfterReserveM3:supply,committedDemandM3:other,
   irrigationDeliveredM3:delivered,irrigationDeficitM3:deficit,storageStartM3:start,
   storageEndM3:storage,spillM3:spill,shortageM3:shortage};
 });
 const totalDemand=days.reduce((s,d)=>s+d.irrigationDemandM3,0);
 const delivered=rows.reduce((s,r)=>s+r.irrigationDeliveredM3,0);
 const deficit=rows.reduce((s,r)=>s+r.irrigationDeficitM3,0);
 return {rows,totalDemandM3:totalDemand,totalDeliveredM3:delivered,totalDeficitM3:deficit,
  irrigationReliabilityPct:totalDemand>0?delivered/totalDemand*100:100,
  daysWithDeficit:rows.filter(r=>r.irrigationDeficitM3>1e-9).length,
  maximumStorageM3:Math.max(config.initialStorageM3,...rows.map(r=>r.storageEndM3))};
}
export type PumpEnergyInput={flowM3h:number;totalDynamicHeadM:number;pumpEfficiencyPct:number;motorEfficiencyPct:number;operatingHoursPerDay:number;energyTariffPerKwh?:number;npshAvailableM?:number;npshRequiredM?:number;minimumNpshMarginM?:number};
export type PumpEnergyResult={hydraulicPowerKw:number;electricalInputKw:number;dailyEnergyKwh:number;dailyEnergyCost?:number;npshMarginM?:number;npshPass?:boolean;warnings:string[]};
export function calculatePumpingEnergy(input:PumpEnergyInput):PumpEnergyResult {
 for(const [k,v] of Object.entries(input)) if(v!==undefined&&(!finite(v)||v<0)) throw new RangeError(k+' must be finite and non-negative.');
 if(input.flowM3h<=0||input.totalDynamicHeadM<=0||input.operatingHoursPerDay<=0||input.operatingHoursPerDay>24)
  throw new RangeError('Pump flow, total dynamic head and operating hours must be positive; operating hours cannot exceed 24 per day.');
 if(input.pumpEfficiencyPct<=0||input.pumpEfficiencyPct>100||input.motorEfficiencyPct<=0||input.motorEfficiencyPct>100)
  throw new RangeError('Pump and motor efficiencies must be greater than zero and no more than 100%.');
 const npshValues=[input.npshAvailableM,input.npshRequiredM,input.minimumNpshMarginM];
 const npshProvided=npshValues.some(v=>v!==undefined);
 if(npshProvided&&npshValues.some(v=>v===undefined||!finite(v)||v<0))throw new RangeError('Provide available NPSH, required NPSH and minimum design margin together as non-negative values.');
 const npshMargin=npshProvided?input.npshAvailableM!-input.npshRequiredM!:undefined;
 const npshPass=npshProvided?npshMargin!>=input.minimumNpshMarginM!:undefined;
 const warnings:string[]=[];
 if(npshProvided&&!npshPass)warnings.push('Available NPSH does not meet the entered minimum margin above manufacturer NPSHr; review suction losses, source level, water temperature and pump selection.');
 const q=input.flowM3h/3600;
 const hydraulic=1000*9.80665*q*input.totalDynamicHeadM/1000;
 const electrical=hydraulic/((input.pumpEfficiencyPct/100)*(input.motorEfficiencyPct/100));
 const energy=electrical*input.operatingHoursPerDay;
 return {hydraulicPowerKw:hydraulic,electricalInputKw:electrical,dailyEnergyKwh:energy,
  ...(input.energyTariffPerKwh===undefined?{}:{dailyEnergyCost:energy*input.energyTariffPerKwh}),...(npshProvided?{npshMarginM:npshMargin,npshPass}:{}),warnings};
}
