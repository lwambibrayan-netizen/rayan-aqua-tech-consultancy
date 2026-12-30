import type {IrrigationWorkflowResult} from './irrigation-workflow';
function csvCell(value:unknown):string{
 if(typeof value==='number'&&Number.isFinite(value))return String(value);
 if(typeof value==='boolean')return String(value);
 return '"'+String(value??'').replace(/"/g,'""')+'"';
}
export function irrigationWorkflowCsv(result:IrrigationWorkflowResult,projectName:string):string {
 const rows:unknown[][]=[
  ['Project',projectName],['Engine','AquaIrrigation integrated workflow'],['Crop data status',result.evidence.cropStatus],
  ['Crop data source',result.evidence.cropSource],['Crop source version',result.evidence.cropSourceVersion],
  ['Climate records',result.evidence.climateRecordCount],['Climate source',result.evidence.climateSource],
  ['Climate station',result.evidence.climateStation],['Climate dataset version',result.evidence.climateDatasetVersion],
  ['Climate evidence status',result.evidence.climateStatus],['Soil source',result.evidence.soilSource],
  ['Soil sample date',result.evidence.soilSampleDate],['Soil sample depth (m)',result.evidence.soilSampleDepthM],
  ['Soil evidence status',result.evidence.soilStatus],['Field area (ha)',result.evidence.fieldAreaHa],
  ['Field area source / boundary',result.evidence.fieldAreaBasis],['Target refill fraction',result.evidence.targetRefillFraction],
  ['Equipment basis',result.evidence.equipmentBasis],[],
  ['Daily water balance register'],['Date','Days after planting','ETo (mm/day)','Kc','ETc (mm/day)',
   'Rainfall infiltration (mm)','Net irrigation (mm)','Deep percolation (mm)','Ks','Actual ET (mm)',
   'Root-zone depletion (mm)','Balance residual (mm)'],
 ];
 result.cropEt.forEach((crop,i)=>{
  const soil=result.soilWater[i];
  rows.push([crop.date,crop.dayAfterPlanting,crop.etoMmDay,crop.kc,crop.etcMmDay,
   soil.rainfallInfiltrationMm,soil.netIrrigationMm,soil.deepPercolationMm,
   soil.cropStressCoefficient,soil.actualEtMm,soil.depletionEndMm,soil.waterBalanceResidualMm]);
 });
 rows.push([],['Irrigation trigger schedule'],['Trigger date','Depletion before irrigation (mm)','Readily available water (mm)','Net refill (mm)','Gross application (mm)','Gross volume (m3)']);
 result.schedule.events.forEach(event=>rows.push([event.date,event.depletionBeforeIrrigationMm,event.readilyAvailableWaterMm,event.netRefillDepthMm,event.grossApplicationDepthMm,event.grossVolumeM3]));
 rows.push(['Total scheduled gross volume (m3)',result.schedule.totalGrossVolumeM3],
  ['Total scheduled gross volume (m3/ha)',result.schedule.totalGrossVolumeM3/result.evidence.fieldAreaHa],
  ['Total scheduled net depth (mm)',result.schedule.totalNetDepthMm]);
 rows.push([],['Equipment design results']);
 if('minimumEmitterDischargeLph' in result.equipment){
  rows.push(['Equipment method','installationDepthM' in result.equipment?'Subsurface drip':'Drip lateral'],['Minimum emitter discharge (L/h)',result.equipment.minimumEmitterDischargeLph],
   ['Maximum emitter discharge (L/h)',result.equipment.maximumEmitterDischargeLph],
   ['Estimated emission uniformity (%)',result.equipment.estimatedEmissionUniformityPct],
   ['Emitter count per lateral',result.equipment.emitterCountPerLateral],['Target uniformity met',result.equipment.targetMet],
   ...('installationDepthM' in result.equipment?[['Installation depth (m)',result.equipment.installationDepthM],['Flush velocity pass',result.equipment.flushVelocityPass]]:[]));
 }else if('grossApplicationRateMmHour' in result.equipment){
  rows.push(['Equipment method','method' in result.equipment?result.equipment.method:'Sprinkler set'],['Gross application rate (mm/h)',result.equipment.grossApplicationRateMmHour],
   ['Net application rate (mm/h)',result.equipment.netApplicationRateMmHour],
   ['Gross depth per set (mm)',result.equipment.grossDepthPerSetMm],['Net depth per set (mm)',result.equipment.netDepthPerSetMm]);
 }else if('instantaneousApplicationRateMmHour' in result.equipment){
  rows.push(['Equipment method',result.equipment.method],['Average application rate (mm/h)',result.equipment.averageApplicationRateMmHour],
   ['Instantaneous application rate (mm/h)',result.equipment.instantaneousApplicationRateMmHour],
   ['Gross depth (mm)',result.equipment.grossDepthMm],['Operating hours',result.equipment.operatingHoursForTarget]);
 }else if('flowCapacityM3s' in result.equipment){
  rows.push(['Equipment method','Open channel'],['Required flow (m3/s)',result.equipment.requiredFlowM3s],
   ['Calculated capacity (m3/s)',result.equipment.flowCapacityM3s],['Capacity pass',result.equipment.capacityPass],
   ['Design-flow velocity (m/s)',result.equipment.velocityMs],['Froude number',result.equipment.froudeNumber],
   ['Freeboard (m)',result.equipment.freeboardM]);
 }else if('applicationEfficiencyPct' in result.equipment){
  rows.push(['Equipment method','Surface / furrow'],['Mean opportunity time (min)',result.equipment.meanOpportunityTimeMin],
   ['Infiltration depth (mm)',result.equipment.infiltrationDepthMm],
   ['Gross application depth (mm)',result.equipment.grossApplicationDepthMm],
   ['Net infiltration depth (mm)',result.equipment.netInfiltrationDepthMm],
   ['Application efficiency (%)',result.equipment.applicationEfficiencyPct],
   ['Applied volume (m3)',result.equipment.appliedVolumeM3],
   ['Infiltrated volume (m3)',result.equipment.infiltratedVolumeM3],
   ['Potential tailwater / non-infiltrated volume (m3)',result.equipment.runoffVolumeM3]);
 }else if('designBasis' in result.equipment)rows.push(['Equipment method','Other'],['Design basis',result.equipment.designBasis]);
 rows.push([],['Design checks']);
 result.designChecks.forEach(check=>rows.push([check]));
 if(result.source){
  rows.push([],['Source reliability'],['Total demand (m3)',result.source.totalDemandM3],
   ['Delivered (m3)',result.source.totalDeliveredM3],['Deficit (m3)',result.source.totalDeficitM3],
   ['Reliability (%)',result.source.irrigationReliabilityPct]);
 }
 if(result.pumping){
  rows.push([],['Pumping energy'],['Hydraulic power (kW)',result.pumping.hydraulicPowerKw],
   ['Electrical input (kW)',result.pumping.electricalInputKw],['Daily energy (kWh)',result.pumping.dailyEnergyKwh],
   ['Daily energy cost',result.pumping.dailyEnergyCost??'not supplied'],
   ['NPSH margin (m)',result.pumping.npshMarginM??'not supplied'],['NPSH margin pass',result.pumping.npshPass??'not checked'],
   ...result.pumping.warnings.map(w=>['Pump warning',w]));
 }
 if(result.solar){
  rows.push([],['Solar pump system sizing'],['PV array capacity (kWp)',result.solar.pvArrayCapacityKwp],
   ['Inverter output rating (kW)',result.solar.inverterOutputRatingKw],
   ['Battery nominal capacity (kWh)',result.solar.batteryNominalCapacityKwh],
   ['Daily solar generation target (kWh)',result.solar.dailySolarGenerationTargetKwh],['Grid energy contribution (kWh/day)',result.solar.gridEnergyKwhPerDay],
   ...result.solar.warnings.map(w=>['Solar design warning',w]));
 }
 if(result.evidence.sourceName){
  rows.push([],['Water-source reliability evidence'],['Water source',result.evidence.sourceName],
   ['Yield assessment reference',result.evidence.sourceAssessmentReference??''],
   ['Assessment date',result.evidence.sourceAssessmentDate??''],
   ['Evidence status',result.evidence.sourceStatus??'']);
 }
 if(result.evidence.terrainRouteName){
  rows.push([],['GIS terrain profile'],['Route',result.evidence.terrainRouteName],
   ['DEM source',result.evidence.terrainDemSource??''],['DEM resolution (m)',result.evidence.terrainResolutionM??''],
   ['DEM CRS',result.evidence.terrainCrs??''],['Route start elevation (m)',result.evidence.terrainStartElevationM??''],
   ['Route end elevation (m)',result.evidence.terrainEndElevationM??''],['Route length (m)',result.evidence.terrainRouteLengthM??'']);
 }
 if(result.waterQuality){
  const q=result.waterQuality;
  rows.push([],['Water quality and filtration'],['Sample date',q.sampleDate],['Water source',q.sourceDescription],
   ['Laboratory',q.laboratory],['Laboratory report reference',q.reportReference],
   ['Measured pH',q.sample.pH],['Measured EC (dS/m)',q.sample.electricalConductivityDsM],
   ['Measured TSS (mg/L)',q.sample.totalSuspendedSolidsMgL],['Measured iron (mg/L)',q.sample.ironMgL],
   ['Measured manganese (mg/L)',q.sample.manganeseMgL],['Measured bicarbonate (mg/L)',q.sample.bicarbonateMgL],
   ['Measured hardness as CaCO3 (mg/L)',q.sample.hardnessMgLAsCaCO3],
   ['Project pH minimum',q.criteria.pHMinimum],['Project pH maximum',q.criteria.pHMaximum],
   ['Project EC maximum (dS/m)',q.criteria.electricalConductivityMaximumDsM],
   ['Project TSS maximum (mg/L)',q.criteria.totalSuspendedSolidsMaximumMgL],
   ['Project iron maximum (mg/L)',q.criteria.ironMaximumMgL],['Project manganese maximum (mg/L)',q.criteria.manganeseMaximumMgL],
   ['Project bicarbonate maximum (mg/L)',q.criteria.bicarbonateMaximumMgL],
   ['Project hardness maximum (mg/L)',q.criteria.hardnessMaximumMgLAsCaCO3],
   ['Crop soil salinity threshold ECe (dS/m)',q.criteria.cropSoilSalinityThresholdDsM??'not supplied'],
   ['Calculated leaching requirement fraction',q.leachingRequirementFraction??'not calculated'],
   ['Within project water-quality criteria',q.withinProjectCriteria],
   ['Filter design flow (m3/h)',q.filtration.designFlowM3h],
   ['Allowable filtration loading (m3/h/m2)',q.filtration.allowableFiltrationRateM3hM2],
   ['Emitter passage (micron)',q.filtration.emitterPassageMicron],['Filter rating (micron)',q.filtration.filterRatingMicron],
   ['Maximum filter/passage ratio',q.filtration.maximumFilterToPassageRatio],
   ['Required filter area (m2)',q.requiredFilterAreaM2],['Installed filter area (m2)',q.providedFilterAreaM2],
   ['Filter area capacity pass',q.filtrationCapacityPass],['Filter/emitter-passage ratio',q.filterToPassageRatio],
   ['Filter rating pass',q.filtrationRatingPass]);
  q.exceedances.forEach(issue=>rows.push(['Water-quality exceedance',issue]));
  q.warnings.forEach(warning=>rows.push(['Filtration / treatment review',warning]));
 }
 return rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
