export type IrrigationValveZone={id:string;name:string;areaHa:number;flowLps:number;pressureBar?:number};
export type IrrigationValveScheduleInput={
 zones:IrrigationValveZone[];event:{date:string;grossVolumeM3:number};fieldAreaHa:number;
 startTime:string;availableWindowHours:number;mode:'sequential'|'simultaneous';pumpCapacityM3h?:number;
};
export type IrrigationValveScheduleRow={zoneId:string;zoneName:string;volumeM3:number;flowLps:number;flowM3h:number;runtimeHours:number;startTime:string;endTime:string;endDayOffset:number;pressureBar?:number};
export type IrrigationValveScheduleResult={eventDate:string;mode:'sequential'|'simultaneous';rows:IrrigationValveScheduleRow[];totalVolumeM3:number;requiredPumpFlowM3h:number;totalOperatingHours:number;windowPass:boolean;pumpCapacityPass?:boolean;warnings:string[]};
function parseTime(value:string):number{
 const match=/^(?:[01]\d|2[0-3]):[0-5]\d$/.exec(value);
 if(!match)throw new Error('Valve schedule start time must use 24-hour HH:MM format.');
 return Number(value.slice(0,2))*60+Number(value.slice(3,5));
}
function clock(minutes:number):{time:string;dayOffset:number}{
 const dayOffset=Math.floor(minutes/1440),m=((minutes%1440)+1440)%1440;
 return {time:String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),dayOffset};
}
/** Converts a soil-water refill event into explicit zone runtimes and a sequential/simultaneous valve plan. */
export function buildIrrigationValveSchedule(input:IrrigationValveScheduleInput):IrrigationValveScheduleResult{
 if(!Array.isArray(input.zones)||!input.zones.length)throw new Error('At least one measured irrigation zone is required.');
 if(!input.event?.date||!Number.isFinite(input.event.grossVolumeM3)||input.event.grossVolumeM3<=0)throw new RangeError('A dated positive irrigation event is required.');
 if(!Number.isFinite(input.fieldAreaHa)||input.fieldAreaHa<=0)throw new RangeError('Field area must be greater than zero.');
 if(!Number.isFinite(input.availableWindowHours)||input.availableWindowHours<=0||input.availableWindowHours>24)throw new RangeError('Available irrigation window must be greater than zero and no more than 24 hours.');
 if(input.mode!=='sequential'&&input.mode!=='simultaneous')throw new Error('Select sequential or simultaneous valve operation mode.');
 const start=parseTime(input.startTime);
 const ids=new Set<string>();
 for(const z of input.zones){
  if(!z.id?.trim()||ids.has(z.id)||!z.name?.trim())throw new Error('Every valve zone requires a unique ID and name.');
  ids.add(z.id);
  if(!Number.isFinite(z.areaHa)||z.areaHa<=0||!Number.isFinite(z.flowLps)||z.flowLps<=0)throw new RangeError('Every valve zone requires positive measured area and design flow.');
  if(z.pressureBar!==undefined&&(!Number.isFinite(z.pressureBar)||z.pressureBar<0))throw new RangeError('Zone pressure must be non-negative when supplied.');
 }
 const area=input.zones.reduce((sum,z)=>sum+z.areaHa,0);
 if(area>input.fieldAreaHa+Math.max(.001,input.fieldAreaHa*.001))throw new Error('Valve zone areas exceed the measured field area.');
 if(input.pumpCapacityM3h!==undefined&&(!Number.isFinite(input.pumpCapacityM3h)||input.pumpCapacityM3h<=0))throw new RangeError('Pump capacity must be positive when supplied.');
 const volumes=input.zones.map(z=>({z,volume:input.event.grossVolumeM3*z.areaHa/input.fieldAreaHa,flowM3h:z.flowLps*3.6}));
 const totalVolume=volumes.reduce((s,x)=>s+x.volume,0);
 const requiredFlow=input.mode==='simultaneous'?volumes.reduce((s,x)=>s+x.flowM3h,0):Math.max(...volumes.map(x=>x.flowM3h));
 let cursor=start;
 const rows=volumes.map(({z,volume,flowM3h})=>{
  const runtime=volume/flowM3h;
  const startMinute=input.mode==='sequential'?cursor:start;
  const endMinute=startMinute+runtime*60;
  if(input.mode==='sequential')cursor=endMinute;
  const s=clock(startMinute),e=clock(endMinute);
  return {zoneId:z.id,zoneName:z.name,volumeM3:volume,flowLps:z.flowLps,flowM3h,runtimeHours:runtime,startTime:s.time,endTime:e.time,endDayOffset:e.dayOffset-s.dayOffset,...(z.pressureBar===undefined?{}:{pressureBar:z.pressureBar})};
 });
 const totalOperatingHours=input.mode==='sequential'?rows.reduce((s,r)=>s+r.runtimeHours,0):Math.max(...rows.map(r=>r.runtimeHours));
 const windowPass=totalOperatingHours<=input.availableWindowHours+1e-9;
 const pumpCapacityPass=input.pumpCapacityM3h===undefined?undefined:requiredFlow<=input.pumpCapacityM3h+1e-9;
 const warnings:string[]=[];
 if(!windowPass)warnings.push('Required valve runtime exceeds the available irrigation operating window.');
 if(pumpCapacityPass===false)warnings.push('Required simultaneous/zone pump flow exceeds the supplied pump capacity.');
 if(area<input.fieldAreaHa-Math.max(.001,input.fieldAreaHa*.001))warnings.push('Valve zones cover only part of the measured field area; uncovered area is excluded from the schedule.');
 if(rows.some(r=>r.endDayOffset>0))warnings.push('The valve sequence crosses midnight; confirm operating permissions and source availability across the day boundary.');
 return {eventDate:input.event.date,mode:input.mode,rows,totalVolumeM3:totalVolume,requiredPumpFlowM3h:requiredFlow,totalOperatingHours,windowPass,...(pumpCapacityPass===undefined?{}:{pumpCapacityPass}),warnings};
}
