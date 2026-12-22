/** User-input solar and battery sizing for an irrigation pump duty. */
export type SolarPumpDesignInput={
 dailyEnergyKwh:number;peakElectricalLoadKw:number;peakSunHoursPerDay:number;
 pvPerformanceRatio:number;inverterEfficiencyPct:number;designReserveFraction:number;
 batteryAutonomyDays:number;batteryDepthOfDischargePct:number;batteryRoundTripEfficiencyPct:number;gridContributionFraction:number;
};
export type SolarPumpDesignResult={
 pvArrayCapacityKwp:number;inverterOutputRatingKw:number;batteryNominalCapacityKwh:number;
 dailySolarGenerationTargetKwh:number;gridEnergyKwhPerDay:number;warnings:string[];
};
function positive(name:string,value:number,allowZero=false){
 if(!Number.isFinite(value)||(allowZero?value<0:value<=0))throw new RangeError(name+' must be '+(allowZero?'non-negative':'greater than zero')+'.');
}
export function designSolarPumpSystem(input:SolarPumpDesignInput):SolarPumpDesignResult{
 positive('Daily pump energy',input.dailyEnergyKwh);positive('Peak electrical load',input.peakElectricalLoadKw);
 positive('Peak sun hours',input.peakSunHoursPerDay);positive('PV performance ratio',input.pvPerformanceRatio);
 positive('Inverter efficiency',input.inverterEfficiencyPct);positive('Design reserve',input.designReserveFraction,true);
 positive('Battery autonomy',input.batteryAutonomyDays);positive('Battery depth of discharge',input.batteryDepthOfDischargePct);
 positive('Battery round-trip efficiency',input.batteryRoundTripEfficiencyPct);
 positive('Grid contribution fraction',input.gridContributionFraction,true);
 if(input.gridContributionFraction>=1)throw new RangeError('Grid contribution fraction must be less than one for a solar hybrid design.');
 if(input.pvPerformanceRatio>1||input.peakSunHoursPerDay>24||input.designReserveFraction>1||input.inverterEfficiencyPct>100||input.batteryDepthOfDischargePct>100||input.batteryRoundTripEfficiencyPct>100)
  throw new RangeError('PV performance ratio and percentage efficiencies must not exceed their physical limits.');
 const inverter=input.inverterEfficiencyPct/100, dod=input.batteryDepthOfDischargePct/100, batteryEfficiency=input.batteryRoundTripEfficiencyPct/100;
 const reserve=1+input.designReserveFraction;
 const solarShare=1-input.gridContributionFraction;
 const dailyTarget=input.dailyEnergyKwh*solarShare*reserve;
 const pv=dailyTarget/(input.peakSunHoursPerDay*input.pvPerformanceRatio*inverter);
 const inverterKw=input.peakElectricalLoadKw*reserve;
 const battery=input.dailyEnergyKwh*solarShare*input.batteryAutonomyDays/(dod*batteryEfficiency*inverter);
 const warnings=[
  'Preliminary energy-balance sizing only. Verify hourly irradiance, temperature derating, module/inverter compatibility, motor starting current, MPPT range, cable losses, battery chemistry and manufacturer limits.',
  'Tank storage can be more economical than electrical batteries for irrigation autonomy; compare pumped-water storage against the battery option.',
 ];
 if(input.peakSunHoursPerDay<4)warnings.push('Low entered peak-sun-hours value increases required PV capacity; use a seasonal worst-month solar resource rather than annual average.');
 return {pvArrayCapacityKwp:pv,inverterOutputRatingKw:inverterKw,batteryNominalCapacityKwh:battery,
  dailySolarGenerationTargetKwh:dailyTarget,gridEnergyKwhPerDay:input.dailyEnergyKwh*input.gridContributionFraction,warnings};
}
