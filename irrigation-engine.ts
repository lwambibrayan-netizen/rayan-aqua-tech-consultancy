export type IrrigationInputs = {
  areaHa: number; etoMmDay: number; cropCoefficient: number; effectiveRainMmDay: number;
  applicationEfficiencyPct: number; availableWaterMmPerM: number; rootDepthM: number;
  allowableDepletionPct: number; flowLps: number; pipeDiameterMm: number; pipeLengthM: number;
  staticHeadM: number; minorLossK: number; pipeRoughnessMm:number; pumpEfficiencyPct: number; operatingPressureBar: number;
  distributionUniformityPct: number; emitterExponent: number; emitterK: number;
};
export type IrrigationResults = {
  etcMmDay:number; netDailyRequirementMm:number; netApplicationDepthMm:number; grossApplicationDepthMm:number;
  irrigationIntervalDays:number; grossDailyVolumeM3:number; annualGrossVolumeM3:number;
  applicationRateMmHour:number; runtimeHours:number; velocityMs:number; reynolds:number;
  frictionFactor:number; frictionHeadlossM:number; minorHeadlossM:number; totalDynamicHeadM:number;
  hydraulicPowerKw:number; shaftPowerKw:number; emitterDischargeLph:number;
  distributionUniformityPct:number; warnings:string[];
};
const positive=(n:number)=>Number.isFinite(n)&&n>=0?n:0;
export function calculateIrrigation(input:IrrigationInputs):IrrigationResults {
 const area=positive(input.areaHa), eto=positive(input.etoMmDay), kc=positive(input.cropCoefficient);
 const efficiencyValid=Number.isFinite(input.applicationEfficiencyPct)&&input.applicationEfficiencyPct>0&&input.applicationEfficiencyPct<=100;
 const efficiency=efficiencyValid?input.applicationEfficiencyPct/100:1;
 const depletion=Math.min(100,Math.max(0,positive(input.allowableDepletionPct)))/100;
 const etc=eto*kc, daily=Math.max(0,etc-positive(input.effectiveRainMmDay));
 const netDepth=positive(input.availableWaterMmPerM)*positive(input.rootDepthM)*depletion;
 const interval=daily>0?netDepth/daily:Infinity;
 const grossDepth=efficiencyValid?netDepth/efficiency:0;
 const grossVolume=efficiencyValid?daily*area*10/efficiency:0;
 // 1 L/s spread over 1 ha is 0.36 mm/h (3.6 m³/h ÷ 10,000 m²).
 // The previous 3.6/area conversion overstated application rate tenfold and
 // understated irrigation runtime by the same factor.
 const applicationRate=area>0?positive(input.flowLps)*0.36/area:0;
 const runtime=applicationRate>0?grossDepth/applicationRate:0;
 const q=positive(input.flowLps)/1000, diameter=positive(input.pipeDiameterMm)/1000, length=positive(input.pipeLengthM);
 const velocity=diameter>0?4*q/(Math.PI*diameter*diameter):0;
 const reynolds=diameter>0?velocity*diameter/1e-6:0;
 // Swamee–Jain requires a material-specific absolute roughness supplied by the designer.
 const roughnessValid=Number.isFinite(input.pipeRoughnessMm)&&input.pipeRoughnessMm>0;
 const relativeRoughness=diameter>0&&roughnessValid?(input.pipeRoughnessMm/1000)/diameter:0;
 const sj=reynolds>0.0001?0.25/Math.pow(Math.log10(relativeRoughness/3.7+5.74/Math.pow(reynolds,0.9)),2):0;
 const f=reynolds>0?(reynolds<2300?64/reynolds:(roughnessValid?sj:0)):0;
 const frictionHeadloss=diameter>0&&roughnessValid?f*(length/diameter)*(velocity*velocity/(2*9.80665)):0;
 const minorHeadloss=positive(input.minorLossK)*velocity*velocity/(2*9.80665);
 const pressureHead=positive(input.operatingPressureBar)*10.197;
 const tdh=positive(input.staticHeadM)+pressureHead+frictionHeadloss+minorHeadloss;
 const hydraulicPower=1000*9.80665*q*tdh/1000;
 const pumpEfficiencyValid=Number.isFinite(input.pumpEfficiencyPct)&&input.pumpEfficiencyPct>0&&input.pumpEfficiencyPct<=100;
 const pumpEfficiency=pumpEfficiencyValid?input.pumpEfficiencyPct/100:1;
 const warnings:string[]=[];
 if(!area)warnings.push('Field area is missing; no project volume can be established.');
 if(!eto)warnings.push('Reference evapotranspiration (ETo) is missing; crop water demand is not established.');
 if(!kc)warnings.push('Crop coefficient is missing; enter a source-backed Kc for the current crop stage.');
 if(!efficiencyValid)warnings.push('Application efficiency must be entered from the selected system design and manufacturer evidence (0–100%); gross demand and runtime are withheld.');
 if(!positive(input.availableWaterMmPerM)||!positive(input.rootDepthM))warnings.push('Available soil water and effective root depth are required from soil investigation or an explicitly labelled estimate.');
 if(input.allowableDepletionPct<=0||input.allowableDepletionPct>100)warnings.push('Allowable depletion must be entered from crop and soil design criteria (0–100%).');
 if(!input.flowLps||!input.pipeDiameterMm)warnings.push('Enter design flow and pipe diameter to calculate lateral/mainline hydraulics.');
 if(!roughnessValid)warnings.push('Enter material-specific absolute pipe roughness; friction headloss is withheld until this value is supplied.');
 if(!pumpEfficiencyValid)warnings.push('Pump efficiency is missing or outside 0–100%; shaft power is withheld until the pump curve and duty-point efficiency are supplied.');
 if(input.distributionUniformityPct<=0||input.distributionUniformityPct>100)warnings.push('Distribution uniformity must be entered from manufacturer data or field testing (0–100%).');
 if(input.emitterK<=0||input.emitterExponent<0||input.emitterExponent>1)warnings.push('Enter a valid manufacturer emitter discharge coefficient and pressure exponent.');
 if(input.distributionUniformityPct<85)warnings.push('Distribution-uniformity target is below 85%; review emitter spacing, pressure variation and filtration.');
 if(interval!==Infinity&&interval>0&&interval<1)warnings.push('Calculated allowable-depletion interval is less than one day; review daily irrigation scheduling.');
 if(velocity>2)warnings.push('Pipe velocity exceeds 2.0 m/s; review pipe diameter and operating flow.');
 if(reynolds>0&&reynolds<2300)warnings.push('Flow is laminar; verify assumptions and use an appropriate friction model.');
 if(applicationRate===0&&grossDepth>0)warnings.push('Runtime cannot be calculated until a field flow is entered.');
 return {etcMmDay:etc,netDailyRequirementMm:daily,netApplicationDepthMm:netDepth,grossApplicationDepthMm:grossDepth,
 irrigationIntervalDays:interval,grossDailyVolumeM3:grossVolume,annualGrossVolumeM3:grossVolume*365,
 applicationRateMmHour:applicationRate,runtimeHours:runtime,velocityMs:velocity,reynolds,frictionFactor:f,
 frictionHeadlossM:frictionHeadloss,minorHeadlossM:minorHeadloss,totalDynamicHeadM:tdh,
 hydraulicPowerKw:hydraulicPower,shaftPowerKw:pumpEfficiencyValid?hydraulicPower/pumpEfficiency:0,
 emitterDischargeLph:positive(input.emitterK)*Math.pow(positive(input.operatingPressureBar),Math.max(0,input.emitterExponent)),
 distributionUniformityPct:Math.min(100,positive(input.distributionUniformityPct)),warnings};
}
export function irrigationCsv(inputs:IrrigationInputs,results:IrrigationResults,projectName:string,zoneCount=0):string {
 const rows=[['Project',projectName],['Parameter','Value','Unit'],['Field area',inputs.areaHa,'ha'],['ETo',inputs.etoMmDay,'mm/day'],['Crop coefficient',inputs.cropCoefficient,'-'],['ETc',results.etcMmDay,'mm/day'],['Net daily requirement',results.netDailyRequirementMm,'mm/day'],['Gross daily volume',results.grossDailyVolumeM3,'m3/day'],['Irrigation interval',Number.isFinite(results.irrigationIntervalDays)?results.irrigationIntervalDays:'continuous','days'],['Runtime',results.runtimeHours,'h/day'],['Pipe velocity',results.velocityMs,'m/s'],['Friction headloss',results.frictionHeadlossM,'m'],['Total dynamic head',results.totalDynamicHeadM,'m'],['Pump shaft power',results.shaftPowerKw,'kW'],['Distribution uniformity target',inputs.distributionUniformityPct,'%'],['Indicative material schedule','',''],['Mainline pipe',inputs.pipeLengthM,'m; '+inputs.pipeDiameterMm+' mm internal diameter; roughness '+inputs.pipeRoughnessMm+' mm'],['Pump set',1,'set'],['Filtration assembly',1,'set'],['Zone control valves',zoneCount,'units']];
 return rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
}
