import type {IrrigationWorkflowResult} from './irrigation-workflow';
function csvCell(value:unknown):string{return '"'+String(value??'').replace(/"/g,'""')+'"';}
export function irrigationWorkflowCsv(result:IrrigationWorkflowResult,projectName:string):string {
 const rows:unknown[][]=[
  ['Project',projectName],['Engine','AquaIrrigation integrated workflow'],['Crop data status',result.evidence.cropStatus],
  ['Crop data source',result.evidence.cropSource],['Crop source version',result.evidence.cropSourceVersion],
  ['Climate records',result.evidence.climateRecordCount],['Soil inputs',result.evidence.soilInputs],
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
 rows.push([],['Irrigation trigger schedule'],['Trigger date','Depletion before irrigation (mm)','Readily available water (mm)','Net refill (mm)','Gross application (mm)','Gross volume (m3/ha)']);
 result.schedule.events.forEach(event=>rows.push([event.date,event.depletionBeforeIrrigationMm,event.readilyAvailableWaterMm,event.netRefillDepthMm,event.grossApplicationDepthMm,event.grossVolumeM3]));
 rows.push(['Total scheduled gross volume (m3/ha)',result.schedule.totalGrossVolumeM3],['Total scheduled net depth (mm)',result.schedule.totalNetDepthMm]);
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
   ['Daily energy cost',result.pumping.dailyEnergyCost??'not supplied']);
 }
 if(result.waterQuality){
  const q=result.waterQuality;
  rows.push([],['Water quality and filtration'],['Sample date',q.sampleDate],['Water source',q.sourceDescription],
   ['Laboratory',q.laboratory],['Laboratory report reference',q.reportReference],
   ['Within project water-quality criteria',q.withinProjectCriteria],
   ['Required filter area (m2)',q.requiredFilterAreaM2],['Installed filter area (m2)',q.providedFilterAreaM2],
   ['Filter area capacity pass',q.filtrationCapacityPass],['Filter/emitter-passage ratio',q.filterToPassageRatio],
   ['Filter rating pass',q.filtrationRatingPass]);
  q.exceedances.forEach(issue=>rows.push(['Water-quality exceedance',issue]));
  q.warnings.forEach(warning=>rows.push(['Filtration / treatment review',warning]));
 }
 return rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
