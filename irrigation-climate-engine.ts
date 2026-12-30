/**
 * FAO-56 reference evapotranspiration and crop ET calculations.
 * Weather data must be measured or sourced and quality-controlled by the caller.
 * Wind speed is explicitly required at 2 m; radiation is MJ/m²/day.
 */
import { cropCoefficientAtDay, type CropProfile } from './irrigation-crop-library';

export type DailyClimateInput = {
  date: string;
  tminC: number;
  tmaxC: number;
  relativeHumidityMeanPct: number;
  windSpeed2mMs: number;
  solarRadiationMjM2Day: number;
  extraterrestrialRadiationMjM2Day: number;
  elevationM: number;
};
export type ReferenceEtResult = {
  etoMmDay: number;
  saturationVapourPressureKPa: number;
  actualVapourPressureKPa: number;
  vapourPressureDeficitKPa: number;
  slopeVapourPressureCurveKPaC: number;
  psychrometricConstantKPaC: number;
  netShortwaveRadiationMjM2Day: number;
  netLongwaveRadiationMjM2Day: number;
  netRadiationMjM2Day: number;
  qualityFlags: string[];
};
export type CropEtResult = ReferenceEtResult & {
  date: string;
  dayAfterPlanting: number;
  kc: number;
  etcMmDay: number;
  kcStageFrom: string;
  kcStageTo: string;
  kcInterpolated: boolean;
};

const finite=(n:number)=>Number.isFinite(n);
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const saturationVapourPressure=(t:number)=>0.6108*Math.exp((17.27*t)/(t+237.3));

export function calculateReferenceEvapotranspiration(input:DailyClimateInput):ReferenceEtResult {
  const values:Record<string,number> = {
    tminC:input.tminC,tmaxC:input.tmaxC,relativeHumidityMeanPct:input.relativeHumidityMeanPct,
    windSpeed2mMs:input.windSpeed2mMs,solarRadiationMjM2Day:input.solarRadiationMjM2Day,
    extraterrestrialRadiationMjM2Day:input.extraterrestrialRadiationMjM2Day,elevationM:input.elevationM,
  };
  for(const [field,value] of Object.entries(values)) if(!finite(value)) throw new RangeError(field+' must be finite.');
  if(!input.date.trim()||!finite(Date.parse(input.date))) throw new Error('A valid climate observation date is required.');
  if(input.tmaxC<=input.tminC) throw new RangeError('Maximum temperature must exceed minimum temperature.');
  if(input.relativeHumidityMeanPct<0||input.relativeHumidityMeanPct>100) throw new RangeError('Relative humidity must be between 0 and 100%.');
  if(input.windSpeed2mMs<0||input.solarRadiationMjM2Day<0||input.extraterrestrialRadiationMjM2Day<=0||input.elevationM< -500)
    throw new RangeError('Wind, radiation and elevation inputs are outside supported physical bounds.');

  const tmean=(input.tmaxC+input.tminC)/2;
  const es=(saturationVapourPressure(input.tmaxC)+saturationVapourPressure(input.tminC))/2;
  const ea=es*input.relativeHumidityMeanPct/100;
  const vpd=Math.max(0,es-ea);
  const delta=4098*saturationVapourPressure(tmean)/Math.pow(tmean+237.3,2);
  const pressure=101.3*Math.pow((293-0.0065*input.elevationM)/293,5.26);
  const gamma=0.000665*pressure;
  const rns=0.77*input.solarRadiationMjM2Day;
  const rso=(0.75+2e-5*input.elevationM)*input.extraterrestrialRadiationMjM2Day;
  const cloudRatio=rso>0?clamp(input.solarRadiationMjM2Day/rso,0,1):0;
  const cloudFactor=clamp(1.35*cloudRatio-0.35,0.05,1);
  const sigma=4.903e-9;
  const tmaxK=input.tmaxC+273.16,tminK=input.tminC+273.16;
  const rnl=sigma*((Math.pow(tmaxK,4)+Math.pow(tminK,4))/2)*(0.34-0.14*Math.sqrt(Math.max(0,ea)))*cloudFactor;
  const rn=rns-rnl;
  const u2=input.windSpeed2mMs;
  const numerator=0.408*delta*rn+gamma*(900/(tmean+273))*u2*vpd;
  const denominator=delta+gamma*(1+0.34*u2);
  const eto=Math.max(0,numerator/denominator);
  const flags:string[]=[];
  if(input.relativeHumidityMeanPct===0||input.relativeHumidityMeanPct===100) flags.push('Relative humidity is at a physical limit; verify sensor data.');
  if(input.solarRadiationMjM2Day>input.extraterrestrialRadiationMjM2Day) flags.push('Measured solar radiation exceeds extraterrestrial radiation; verify units and inputs.');
  if(rn<0) flags.push('Net radiation is negative; verify climate inputs and day/night aggregation.');
  if(input.windSpeed2mMs>10) flags.push('Wind speed is unusually high; verify sensor exposure and measurement height.');
  return {etoMmDay:eto,saturationVapourPressureKPa:es,actualVapourPressureKPa:ea,
    vapourPressureDeficitKPa:vpd,slopeVapourPressureCurveKPaC:delta,
    psychrometricConstantKPaC:gamma,netShortwaveRadiationMjM2Day:rns,
    netLongwaveRadiationMjM2Day:rnl,netRadiationMjM2Day:rn,qualityFlags:flags};
}

export function calculateDailyCropEvapotranspiration(
  climate:DailyClimateInput, crop:CropProfile, dayAfterPlanting:number,
):CropEtResult {
  const reference=calculateReferenceEvapotranspiration(climate);
  const coefficient=cropCoefficientAtDay(crop,dayAfterPlanting);
  return {...reference,date:climate.date,dayAfterPlanting,kc:coefficient.kc,
    etcMmDay:reference.etoMmDay*coefficient.kc,kcStageFrom:coefficient.fromStage,
    kcStageTo:coefficient.toStage,kcInterpolated:coefficient.interpolated};
}
