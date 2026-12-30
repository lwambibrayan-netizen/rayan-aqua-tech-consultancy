/**
 * Preliminary drip and sprinkler equipment design checks.
 * All product coefficients and spacing values are manufacturer/project inputs.
 * This module does not invent emitter or sprinkler catalogue specifications.
 */
export type DripDesignInput = {
  emitterCoefficientLphBarX:number;
  pressureExponent:number;
  minimumEmitterPressureBar:number;
  maximumEmitterPressureBar:number;
  emittersPerPlant:number;
  plantSpacingM:number;
  lateralLengthM:number;
  lateralFlowLps:number;
  targetEmissionUniformityPct:number;
};
export type DripDesignResult = {
  minimumEmitterDischargeLph:number;
  maximumEmitterDischargeLph:number;
  dischargeVariationPct:number;
  estimatedEmissionUniformityPct:number;
  emitterCountPerLateral:number;
  averageEmitterSpacingM:number;
  inletFlowLph:number;
  targetMet:boolean;
  warnings:string[];
};
export type SprinklerDesignInput = {
  sprinklerFlowM3h:number;
  sprinklerSpacingAlongM:number;
  lateralSpacingM:number;
  applicationEfficiencyPct:number;
  soilInfiltrationRateMmHour:number;
  operatingHoursPerSet:number;
};
export type SprinklerDesignResult = {
  grossApplicationRateMmHour:number;
  netApplicationRateMmHour:number;
  grossDepthPerSetMm:number;
  netDepthPerSetMm:number;
  infiltrationExceedanceMmHour:number;
  warnings:string[];
};
const finite=(v:number)=>Number.isFinite(v);
function requirePositive(values:Record<string,number>,allowZero:string[]=[]):void {
 for(const [name,value] of Object.entries(values))
  if(!finite(value)||(allowZero.includes(name)?value<0:value<=0)) throw new RangeError(name+' must be '+(allowZero.includes(name)?'finite and non-negative.':'finite and greater than zero.'));
}
export function designDripLateral(input:DripDesignInput):DripDesignResult {
 requirePositive({emitterCoefficientLphBarX:input.emitterCoefficientLphBarX,pressureExponent:input.pressureExponent,
  minimumEmitterPressureBar:input.minimumEmitterPressureBar,maximumEmitterPressureBar:input.maximumEmitterPressureBar,
  emittersPerPlant:input.emittersPerPlant,plantSpacingM:input.plantSpacingM,lateralLengthM:input.lateralLengthM,
  lateralFlowLps:input.lateralFlowLps,targetEmissionUniformityPct:input.targetEmissionUniformityPct});
 if(input.maximumEmitterPressureBar<input.minimumEmitterPressureBar) throw new RangeError('Maximum pressure must not be below minimum pressure.');
 if(input.pressureExponent>1||input.pressureExponent<0) throw new RangeError('Emitter pressure exponent must be between zero and one.');
 if(input.targetEmissionUniformityPct>100) throw new RangeError('Target emission uniformity cannot exceed 100%.');
 const qmin=input.emitterCoefficientLphBarX*Math.pow(input.minimumEmitterPressureBar,input.pressureExponent);
 const qmax=input.emitterCoefficientLphBarX*Math.pow(input.maximumEmitterPressureBar,input.pressureExponent);
 const variation=qmin>0?(qmax-qmin)/qmax*100:0;
 // Pressure-only approximation: assumes identical emitters and no manufacturing CV.
 const eu=qmax>0?qmin/qmax*100:0;
 const count=Math.max(1,Math.floor(input.lateralLengthM/input.plantSpacingM)*input.emittersPerPlant);
 const warnings:string[]=[];
 if(eu<input.targetEmissionUniformityPct) warnings.push('Pressure-induced emission uniformity is below the target; review lateral diameter, length, slope and pressure regulation.');
 if(input.lateralFlowLps*60*60<count*qmax) warnings.push('Specified lateral inlet flow is below the summed emitter discharge at maximum pressure; verify the lateral flow model and emitter count.');
 warnings.push('Uniformity is a pressure-only estimate; manufacturing coefficient of variation, clogging, filtration and emitter spacing are not included.');
 return {minimumEmitterDischargeLph:qmin,maximumEmitterDischargeLph:qmax,dischargeVariationPct:variation,
  estimatedEmissionUniformityPct:eu,emitterCountPerLateral:count,averageEmitterSpacingM:input.lateralLengthM/count,
  inletFlowLph:input.lateralFlowLps*3600,targetMet:eu>=input.targetEmissionUniformityPct,warnings};
}
export function designSprinklerSet(input:SprinklerDesignInput):SprinklerDesignResult {
 if(!finite(input.sprinklerSpacingAlongM)||input.sprinklerSpacingAlongM<=0||!finite(input.lateralSpacingM)||input.lateralSpacingM<=0)
  throw new RangeError('Sprinkler spacing along the lateral and lateral spacing must be finite and greater than zero.');
 requirePositive({sprinklerFlowM3h:input.sprinklerFlowM3h,sprinklerSpacingAlongM:input.sprinklerSpacingAlongM,
  lateralSpacingM:input.lateralSpacingM,applicationEfficiencyPct:input.applicationEfficiencyPct,
  soilInfiltrationRateMmHour:input.soilInfiltrationRateMmHour,operatingHoursPerSet:input.operatingHoursPerSet});
 if(input.applicationEfficiencyPct>100) throw new RangeError('Application efficiency cannot exceed 100%.');
 const area=input.sprinklerSpacingAlongM*input.lateralSpacingM;
 const grossRate=input.sprinklerFlowM3h*1000/area;
 const netRate=grossRate*input.applicationEfficiencyPct/100;
 const grossDepth=grossRate*input.operatingHoursPerSet;
 const netDepth=netRate*input.operatingHoursPerSet;
 const exceedance=Math.max(0,grossRate-input.soilInfiltrationRateMmHour);
 const warnings:string[]=[];
 if(exceedance>0) warnings.push('Gross sprinkler application rate exceeds the entered soil infiltration rate; runoff risk requires review.');
 warnings.push('Overlap, wind drift, catch-can uniformity, nozzle trajectory and pressure variation require manufacturer data and field testing.');
 return {grossApplicationRateMmHour:grossRate,netApplicationRateMmHour:netRate,grossDepthPerSetMm:grossDepth,
  netDepthPerSetMm:netDepth,infiltrationExceedanceMmHour:exceedance,warnings};
}

export type MechanizedIrrigationInput={
 method:'centre-pivot'|'linear-move';designFlowM3h:number;irrigatedAreaHa:number;
 travelSpeedMPerHour:number;wettedWidthM:number;targetNetDepthMm:number;
 applicationEfficiencyPct:number;soilInfiltrationRateMmHour:number;
};
export type MechanizedIrrigationResult={
 method:'centre-pivot'|'linear-move';averageApplicationRateMmHour:number;
 instantaneousApplicationRateMmHour:number;grossDepthMm:number;netDepthMm:number;
 operatingHoursForTarget:number;infiltrationExceedanceMmHour:number;warnings:string[];
};
/** Preliminary moving-system capacity check; sprinkler package and field uniformity remain manufacturer/field-test inputs. */
export function designMechanizedIrrigation(input:MechanizedIrrigationInput):MechanizedIrrigationResult{
 requirePositive({designFlowM3h:input.designFlowM3h,irrigatedAreaHa:input.irrigatedAreaHa,
  travelSpeedMPerHour:input.travelSpeedMPerHour,wettedWidthM:input.wettedWidthM,
  targetNetDepthMm:input.targetNetDepthMm,applicationEfficiencyPct:input.applicationEfficiencyPct,
  soilInfiltrationRateMmHour:input.soilInfiltrationRateMmHour});
 if(input.applicationEfficiencyPct>100)throw new RangeError('Mechanized-system application efficiency cannot exceed 100%.');
 const average=input.designFlowM3h/(10*input.irrigatedAreaHa);
 const instantaneous=input.designFlowM3h*1000/(input.wettedWidthM*input.travelSpeedMPerHour);
 const gross=input.targetNetDepthMm/(input.applicationEfficiencyPct/100);
 const hours=average>0?gross/average:0;
 const exceedance=Math.max(0,instantaneous-input.soilInfiltrationRateMmHour);
 const warnings:string[]=[];
 if(exceedance>0)warnings.push('Moving-system instantaneous application rate exceeds the entered soil infiltration rate; runoff risk requires review.');
 warnings.push('Verify sprinkler package, nozzle discharge, operating pressure, wetted width, travel speed, wind drift, overlap and catch-can uniformity with manufacturer data and field tests.');
 return {method:input.method,averageApplicationRateMmHour:average,instantaneousApplicationRateMmHour:instantaneous,
  grossDepthMm:gross,netDepthMm:input.targetNetDepthMm,operatingHoursForTarget:hours,
  infiltrationExceedanceMmHour:exceedance,warnings};
}

export type OpenChannelDesignInput={
 requiredFlowM3s:number;bottomWidthM:number;waterDepthM:number;sideSlopeHorizontalToVertical:number;
 bedSlopeFraction:number;manningN:number;freeboardM:number;maximumVelocityMs:number;
};
export type OpenChannelDesignResult={
 flowCapacityM3s:number;requiredFlowM3s:number;capacityPass:boolean;velocityMs:number;capacityVelocityMs:number;
 hydraulicRadiusM:number;froudeNumber:number;topWidthM:number;freeboardM:number;
 velocityPass:boolean;warnings:string[];
};
/** Trapezoidal open-channel capacity check using Manning's equation (SI units). */
export function designOpenChannel(input:OpenChannelDesignInput):OpenChannelDesignResult{
 requirePositive({requiredFlowM3s:input.requiredFlowM3s,bottomWidthM:input.bottomWidthM,waterDepthM:input.waterDepthM,
  bedSlopeFraction:input.bedSlopeFraction,manningN:input.manningN,freeboardM:input.freeboardM,maximumVelocityMs:input.maximumVelocityMs});
 if(!finite(input.sideSlopeHorizontalToVertical)||input.sideSlopeHorizontalToVertical<0)throw new RangeError('Side slope must be finite and non-negative.');
 if(input.bedSlopeFraction>=1)throw new RangeError('Bed slope must be less than one as a dimensionless ratio.');
 const z=input.sideSlopeHorizontalToVertical,b=input.bottomWidthM,y=input.waterDepthM;
 const area=y*(b+z*y),topWidth=b+2*z*y;
 const wettedPerimeter=b+2*y*Math.sqrt(1+z*z);
 const hydraulicRadius=area/wettedPerimeter;
 const capacity=(1/input.manningN)*area*Math.pow(hydraulicRadius,2/3)*Math.sqrt(input.bedSlopeFraction);
 const capacityVelocity=capacity/area;
 const velocity=input.requiredFlowM3s/area;
 const hydraulicDepth=area/topWidth;
 const froude=velocity/Math.sqrt(9.80665*hydraulicDepth);
 const capacityPass=capacity>=input.requiredFlowM3s;
 const velocityPass=velocity<=input.maximumVelocityMs;
 const warnings:string[]=[];
 if(!capacityPass)warnings.push('Calculated canal capacity is below the required design flow.');
 if(!velocityPass)warnings.push('Calculated mean canal velocity exceeds the entered project maximum; assess erosion, lining and energy dissipation.');
 if(froude>=1)warnings.push('Flow is supercritical at the calculated section; assess transitions, drops and energy dissipation.');
 warnings.push('Confirm Manning roughness, lining condition, sediment transport, freeboard criteria, bends, transitions, seepage and flood routing with project standards.');
 return {flowCapacityM3s:capacity,requiredFlowM3s:input.requiredFlowM3s,capacityPass,velocityMs:velocity,capacityVelocityMs:capacityVelocity,
  hydraulicRadiusM:hydraulicRadius,froudeNumber:froude,topWidthM:topWidth,freeboardM:input.freeboardM,velocityPass,warnings};
}

export type FurrowIrrigationInput={
 furrowLengthM:number;furrowSpacingM:number;wettedWidthM:number;inflowLps:number;
 advanceTimeMin:number;cutoffTimeMin:number;kostiakovCoefficientMmMinA:number;
 kostiakovExponent:number;basicInfiltrationMmMin:number;targetNetDepthMm:number;
};
export type FurrowIrrigationResult={
 meanOpportunityTimeMin:number;infiltrationDepthMm:number;grossApplicationDepthMm:number;
 netInfiltrationDepthMm:number;applicationEfficiencyPct:number;appliedVolumeM3:number;
 infiltratedVolumeM3:number;runoffVolumeM3:number;deepPercolationDepthMm:number;
 targetDepthMet:boolean;warnings:string[];
};
/** Preliminary Kostiakov-Lewis furrow screening using a mean opportunity-time approximation. */
export function designFurrowIrrigation(input:FurrowIrrigationInput):FurrowIrrigationResult{
 requirePositive({furrowLengthM:input.furrowLengthM,furrowSpacingM:input.furrowSpacingM,wettedWidthM:input.wettedWidthM,
  inflowLps:input.inflowLps,advanceTimeMin:input.advanceTimeMin,cutoffTimeMin:input.cutoffTimeMin,
  kostiakovCoefficientMmMinA:input.kostiakovCoefficientMmMinA,kostiakovExponent:input.kostiakovExponent,
  basicInfiltrationMmMin:input.basicInfiltrationMmMin,targetNetDepthMm:input.targetNetDepthMm},['basicInfiltrationMmMin']);
 if(input.kostiakovExponent>1)throw new RangeError('Kostiakov exponent must not exceed one.');
 if(input.cutoffTimeMin<input.advanceTimeMin)throw new RangeError('Cutoff time cannot precede advance time.');
 const opportunity=input.cutoffTimeMin-input.advanceTimeMin/2;
 if(opportunity<=0)throw new RangeError('Mean opportunity time must be greater than zero.');
 const infiltration=input.kostiakovCoefficientMmMinA*Math.pow(opportunity,input.kostiakovExponent)+input.basicInfiltrationMmMin*opportunity;
 const fieldArea=input.furrowLengthM*input.furrowSpacingM;
 const applied=input.inflowLps/1000*input.cutoffTimeMin*60;
 const infiltrationCapacity=infiltration/1000*input.wettedWidthM*input.furrowLengthM;
 const infiltrated=Math.min(infiltrationCapacity,applied);
 const actualInfiltrationDepth=infiltrated/(input.wettedWidthM*input.furrowLengthM)*1000;
 const netDepth=infiltrated/fieldArea*1000;
 const grossDepth=applied/fieldArea*1000;
 const efficiency=applied>0?Math.min(100,infiltrated/applied*100):0;
 const runoff=Math.max(0,applied-infiltrated);
 const warnings:string[]=[];
 if(input.wettedWidthM>input.furrowSpacingM)warnings.push('Wetted width exceeds furrow spacing; confirm overlap and field geometry.');
 if(input.advanceTimeMin/input.cutoffTimeMin>.5)warnings.push('Advance time is a large fraction of cutoff time; evaluate distribution uniformity along the furrow.');
 if(netDepth<input.targetNetDepthMm)warnings.push('Estimated infiltrated depth is below the target net depth.');
 if(runoff>0)warnings.push('The simplified volume balance indicates potential tailwater/runoff; assess reuse or runoff control.');
 warnings.push('Mean opportunity-time approximation only. Calibrate Kostiakov-Lewis parameters from field advance/recession tests; verify furrow shape, infiltration variability, slope, inflow control and tailwater.');
 return {meanOpportunityTimeMin:opportunity,infiltrationDepthMm:actualInfiltrationDepth,grossApplicationDepthMm:grossDepth,
  netInfiltrationDepthMm:netDepth,applicationEfficiencyPct:efficiency,appliedVolumeM3:applied,
  infiltratedVolumeM3:infiltrated,runoffVolumeM3:runoff,deepPercolationDepthMm:Math.max(0,netDepth-input.targetNetDepthMm),
  targetDepthMet:netDepth>=input.targetNetDepthMm,warnings};
}

export type SubsurfaceDripInput=DripDesignInput&{installationDepthM:number;flushVelocityMs:number;minimumFlushVelocityMs:number};
export type SubsurfaceDripResult=ReturnType<typeof designDripLateral>&{method:'subsurface-drip';installationDepthM:number;flushVelocityPass:boolean};
export function designSubsurfaceDrip(input:SubsurfaceDripInput):SubsurfaceDripResult{
 requirePositive({installationDepthM:input.installationDepthM,flushVelocityMs:input.flushVelocityMs,minimumFlushVelocityMs:input.minimumFlushVelocityMs});
 const base=designDripLateral(input),flushVelocityPass=input.flushVelocityMs>=input.minimumFlushVelocityMs;
 const warnings=[...base.warnings];
 if(!flushVelocityPass)warnings.push('Entered flushing velocity is below the project minimum; assess lateral flushing and sediment removal.');
 warnings.push('Verify burial depth, soil texture, root intrusion risk, filtration, chemical compatibility, flushing manifolds and manufacturer warranty.');
 return {...base,method:'subsurface-drip',installationDepthM:input.installationDepthM,flushVelocityPass,warnings};
}
export type MicroSprinklerResult=ReturnType<typeof designSprinklerSet>&{method:'micro-sprinkler'};
export function designMicroSprinklerSet(input:SprinklerDesignInput):MicroSprinklerResult{
 const base=designSprinklerSet(input);
 return {...base,method:'micro-sprinkler',warnings:[...base.warnings,'Verify micro-sprinkler droplet size, wetted diameter, wind sensitivity, filtration and manufacturer spacing charts.']};
}
