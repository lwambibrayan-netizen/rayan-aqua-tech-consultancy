/**
 * Import daily climate, rainfall and irrigation observations from a CSV register.
 * Required columns are explicit and unit-labelled in the returned schema.
 * The importer validates structure; it does not validate station quality or fill gaps.
 */
import type {DailyClimateInput} from './irrigation-climate-engine';
import type {DailyWaterBalanceInput} from './irrigation-soil-water-balance';
export type ImportedDailyRecord={climate:DailyClimateInput;water:DailyWaterBalanceInput};
export type ClimateImportResult={records:ImportedDailyRecord[];warnings:string[];headers:string[]};
const required=['date','tminC','tmaxC','relativeHumidityMeanPct','windSpeed2mMs','solarRadiationMjM2Day','extraterrestrialRadiationMjM2Day','elevationM','rainfallMm','runoffMm','irrigationGrossMm'];
function parseCsvLine(line:string):string[]{
 const cells:string[]=[];let current='';let quoted=false;
 for(let i=0;i<line.length;i++){const ch=line[i];
  if(ch==='"'&&quoted&&line[i+1]==='"'){current+='"';i++;}
  else if(ch==='"')quoted=!quoted;
  else if(ch===','&&!quoted){cells.push(current.trim());current='';}
  else current+=ch;
 }
 if(quoted) throw new Error('CSV contains an unclosed quoted field.');
 cells.push(current.trim());return cells;
}
export function parseIrrigationClimateCsv(csv:string):ClimateImportResult {
 if(typeof csv!=='string'||!csv.trim()) throw new Error('Select a non-empty daily climate CSV file.');
 const lines=csv.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim());
 if(lines.length<2) throw new Error('CSV must contain a header and at least one daily record.');
 const headers=parseCsvLine(lines[0]).map(h=>h.trim());
 const missing=required.filter(h=>!headers.includes(h));
 if(missing.length) throw new Error('Missing required CSV columns: '+missing.join(', '));
 const index=(name:string)=>headers.indexOf(name);
 const warnings:string[]=[];
 const records=lines.slice(1).map((line,rowIndex)=>{
  const cells=parseCsvLine(line);
  if(cells.length!==headers.length) throw new Error('CSV row '+(rowIndex+2)+' has '+cells.length+' fields; expected '+headers.length+'.');
  const value=(name:string)=>cells[index(name)];
  const number=(name:string)=>{const n=Number(value(name));if(value(name)===''||!Number.isFinite(n))throw new Error('CSV row '+(rowIndex+2)+': '+name+' must be numeric.');return n;};
  const date=value('date');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))) throw new Error('CSV row '+(rowIndex+2)+': date must use YYYY-MM-DD.');
  const climate:DailyClimateInput={date,tminC:number('tminC'),tmaxC:number('tmaxC'),
   relativeHumidityMeanPct:number('relativeHumidityMeanPct'),windSpeed2mMs:number('windSpeed2mMs'),
   solarRadiationMjM2Day:number('solarRadiationMjM2Day'),extraterrestrialRadiationMjM2Day:number('extraterrestrialRadiationMjM2Day'),
   elevationM:number('elevationM')};
  const water:DailyWaterBalanceInput={day:date,etcMm:0,rainfallMm:number('rainfallMm'),
   runoffMm:number('runoffMm'),irrigationGrossMm:number('irrigationGrossMm')};
  return {climate,water};
 });
 for(let i=1;i<records.length;i++){
  const previous=records[i-1].climate.date,current=records[i].climate.date;
  if(current<=previous) throw new Error('Daily records must be in strictly increasing date order without duplicates.');
  const gap=(Date.parse(current+'T00:00:00Z')-Date.parse(previous+'T00:00:00Z'))/86400000;
  if(gap>1) warnings.push('Climate series has a '+(gap-1)+' day gap between '+previous+' and '+current+'.');
 }
 return {records,warnings,headers};
}
export const IRRIGATION_CLIMATE_CSV_TEMPLATE=required.join(',')+'\n2026-06-01,18,30,55,2,20,35,100,0,0,0';
