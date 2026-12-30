/**
 * Trigger-based irrigation scheduling from a daily FAO-56 ETc series.
 * This is a root-zone refill schedule, not a pump/network timetable.
 */
export type IrrigationScheduleInput={days:Array<{date:string;etcMm:number;rainfallMm:number;runoffMm?:number}>;fieldCapacityPct:number;wiltingPointPct:number;rootDepthM:number;allowableDepletionFraction:number;applicationEfficiencyFraction:number;targetRefillFraction?:number;fieldAreaHa?:number;initialDepletionMm?:number;leachingRequirementFraction?:number};
export type IrrigationScheduleEvent={date:string;depletionBeforeIrrigationMm:number;readilyAvailableWaterMm:number;netRefillDepthMm:number;grossApplicationDepthMm:number;grossVolumeM3:number;projectedStressRisk:boolean};
export type IrrigationScheduleResult={events:IrrigationScheduleEvent[];totalGrossVolumeM3:number;totalNetDepthMm:number;daysWithoutEvent:number;warnings:string[]};
export function buildIrrigationSchedule(input:IrrigationScheduleInput):IrrigationScheduleResult{
 const finite=(v:number)=>Number.isFinite(v);
 const values=[input.fieldCapacityPct,input.wiltingPointPct,input.rootDepthM,input.allowableDepletionFraction,input.applicationEfficiencyFraction,input.targetRefillFraction??0.1,input.fieldAreaHa??1];
 if(values.some(v=>!finite(v)||v<0))throw new RangeError('Schedule inputs must be finite and non-negative.');
 if(input.fieldCapacityPct<=input.wiltingPointPct||input.fieldCapacityPct>100||input.wiltingPointPct>100||input.rootDepthM<=0||input.allowableDepletionFraction<=0||input.allowableDepletionFraction>1||input.applicationEfficiencyFraction<=0||input.applicationEfficiencyFraction>1||(input.targetRefillFraction??0.1)>=input.allowableDepletionFraction||(input.fieldAreaHa??1)<=0)
  throw new RangeError('Soil, depletion, efficiency, refill target and field area are outside valid design bounds.');
 if(!Array.isArray(input.days)||!input.days.length)throw new Error('Daily ET and rainfall records are required to schedule irrigation.');
 const taw=(input.fieldCapacityPct-input.wiltingPointPct)/100*1000*input.rootDepthM,raw=taw*input.allowableDepletionFraction,target=taw*(input.targetRefillFraction??0.1);
 const initialDepletion=input.initialDepletionMm??0;
 if(!finite(initialDepletion)||initialDepletion<0||initialDepletion>taw)throw new RangeError('Initial depletion must be between zero and total available root-zone water.');
 const leachingFraction=input.leachingRequirementFraction??0;
 if(!finite(leachingFraction)||leachingFraction<0||leachingFraction>=1)throw new RangeError('Leaching requirement fraction must be between zero and one.');
 let depletion=initialDepletion,totalGross=0,totalNet=0,without=0;const events:IrrigationScheduleEvent[]=[];
 const seen=new Set<string>();let previous='';
 for(const [i,d] of input.days.entries()){
  const parsed=new Date(d.date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!finite(parsed.getTime())||parsed.toISOString().slice(0,10)!==d.date||!finite(d.etcMm)||d.etcMm<0||!finite(d.rainfallMm)||d.rainfallMm<0||!finite(d.runoffMm??0)||(d.runoffMm??0)<0||(d.runoffMm??0)>d.rainfallMm)throw new Error('Invalid daily schedule input at row '+(i+1)+'.');
  if(seen.has(d.date)|| (previous&&d.date<=previous))throw new Error('Schedule dates must be unique and in ascending order.');
  seen.add(d.date);previous=d.date;
  depletion=Math.max(0,depletion-(d.rainfallMm-(d.runoffMm??0)));
  if(depletion>=raw){
   const before=depletion,net=Math.max(0,before-target),gross=net/(input.applicationEfficiencyFraction*(1-leachingFraction)),volume=gross*10*(input.fieldAreaHa??1);
   events.push({date:d.date,depletionBeforeIrrigationMm:before,readilyAvailableWaterMm:raw,netRefillDepthMm:net,grossApplicationDepthMm:gross,grossVolumeM3:volume,projectedStressRisk:before>taw});
   depletion=target;totalGross+=volume;totalNet+=net;
  }else without++;
  depletion=Math.min(taw,depletion+d.etcMm);
 }
 const warnings=['Schedule assumes a fixed effective root depth and a simple root-zone bucket; confirm infiltration, application rate, soil variability, salinity/leaching and field operating constraints.',
  ...(events.length===0?['No irrigation trigger was reached in the supplied period; extend the weather series or review the initial soil-water condition.']:[])];
 return {events,totalGrossVolumeM3:totalGross,totalNetDepthMm:totalNet,daysWithoutEvent:without,warnings};
}
