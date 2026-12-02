import { useState } from 'react';
import { assessDesignDemand, calculatePumpPower, selectPipeDiameter, sizeStorageTank, type DemandAssessment, type PipeSizingResult, type PumpPowerResult, type StorageSizingResult } from './water-engineering-analysis';

const fieldStyle: React.CSSProperties = { width: '100%', minWidth: 0, padding: '7px 9px', border: '1px solid #cbd5d1', borderRadius: 7, background: '#fff', color: '#20312d' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 11, color: '#52635d' };
const gridStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 9, marginTop: 10 };
function NumberField({label,value,onChange,step='any'}:{label:string;value:string;onChange:(value:string)=>void;step?:string}) {
  return <label style={labelStyle}>{label}<input type="number" step={step} value={value} onChange={event=>onChange(event.target.value)} style={fieldStyle}/></label>;
}
function ResultLine({label,value}:{label:string;value:string}) {
  return <div style={{display:'flex',justifyContent:'space-between',gap:12,padding:'5px 0',borderBottom:'1px solid #e5ebe8',fontSize:12}}><span style={{color:'#53635d'}}>{label}</span><strong style={{textAlign:'right'}}>{value}</strong></div>;
}

export default function WaterEngineeringDesignPanel() {
  const [demand,setDemand]=useState({population:'25000',perCapita:'100',nonDomestic:'500',nrw:'20',peakDay:'1.5',peakHour:'2.5'});
  const [tank,setTank]=useState({demand:'500',autonomy:'24',reserve:'50',dead:'10'});
  const [pump,setPump]=useState({flow:'15',head:'40',efficiency:'75',sg:'1'});
  const [pipe,setPipe]=useState({flow:'15',length:'1000',roughness:'140',minVelocity:'0.3',maxVelocity:'1.2',maxHeadloss:'10',schedule:'90:79.2, 110:96.8, 160:141'});
  const [demandResult,setDemandResult]=useState<DemandAssessment|null>(null);
  const [tankResult,setTankResult]=useState<StorageSizingResult|null>(null);
  const [pumpResult,setPumpResult]=useState<PumpPowerResult|null>(null);
  const [pipeResult,setPipeResult]=useState<PipeSizingResult|null>(null);
  const [error,setError]=useState('');
  const number=(value:string)=>Number(value);
  const calculate=(action:()=>void)=>{try{setError('');action();}catch(e){setError(e instanceof Error?e.message:'Check the design inputs and try again.');}};
  const parseSchedule=()=>pipe.schedule.split(',').map(item=>{const [nominal,internal]=item.trim().split(':').map(Number);return {nominalDiameterMm:nominal,internalDiameterMm:internal};});
  return <details className="panel" style={{marginTop:14,padding:14,border:'1px solid #cbd9d5',borderRadius:12,background:'#f8fbfa'}}>
    <summary style={{cursor:'pointer',fontWeight:700,color:'#203c36'}}>Water engineering design assistant <span className="muted" style={{fontWeight:400,fontSize:11}}>· demand · pipe sizing · pump duty · storage</span></summary>
    <p className="muted" style={{fontSize:11,margin:'8px 0'}}>Preliminary calculations for design development. Confirm demand criteria, material data, manufacturer pipe bores, levels and applicable standards before issue or construction.</p>
    {error&&<div role="alert" className="alert" style={{marginBottom:10}}>{error}</div>}
    <section style={{padding:'10px 0',borderTop:'1px solid #dce6e2'}}>
      <strong style={{fontSize:13}}>1. Water demand assessment</strong>
      <div style={gridStyle}>
        <NumberField label="Population" value={demand.population} onChange={v=>setDemand(s=>({...s,population:v}))}/>
        <NumberField label="Per-capita demand (L/person/day)" value={demand.perCapita} onChange={v=>setDemand(s=>({...s,perCapita:v}))}/>
        <NumberField label="Non-domestic demand (m³/day)" value={demand.nonDomestic} onChange={v=>setDemand(s=>({...s,nonDomestic:v}))}/>
        <NumberField label="NRW / losses (%)" value={demand.nrw} onChange={v=>setDemand(s=>({...s,nrw:v}))}/>
        <NumberField label="Peak-day factor" value={demand.peakDay} onChange={v=>setDemand(s=>({...s,peakDay:v}))}/>
        <NumberField label="Peak-hour factor" value={demand.peakHour} onChange={v=>setDemand(s=>({...s,peakHour:v}))}/>
      </div>
      <button style={{marginTop:9}} onClick={()=>calculate(()=>setDemandResult(assessDesignDemand({population:number(demand.population),perCapitaDemandLpcd:number(demand.perCapita),nonDomesticDemandM3Day:number(demand.nonDomestic),unaccountedForWaterPct:number(demand.nrw),peakDayFactor:number(demand.peakDay),peakHourFactor:number(demand.peakHour)})))}>Calculate demand</button>
      {demandResult&&<div style={{marginTop:8}}><ResultLine label="Domestic average" value={demandResult.domesticDemandM3Day.toFixed(2)+' m³/day'}/><ResultLine label="Gross average (incl. NRW)" value={demandResult.grossAverageDemandM3Day.toFixed(2)+' m³/day'}/><ResultLine label="Peak-day demand" value={demandResult.peakDayDemandM3Day.toFixed(2)+' m³/day'}/><ResultLine label="Peak-hour flow" value={demandResult.peakHourDemandM3h.toFixed(2)+' m³/h'}/></div>}
    </section>
    <section style={{padding:'10px 0',borderTop:'1px solid #dce6e2'}}>
      <strong style={{fontSize:13}}>2. Pipe diameter screening</strong>
      <div style={gridStyle}>
        <NumberField label="Design flow (m³/h)" value={pipe.flow} onChange={v=>setPipe(s=>({...s,flow:v}))}/>
        <NumberField label="Hydraulic length (m)" value={pipe.length} onChange={v=>setPipe(s=>({...s,length:v}))}/>
        <NumberField label="Hazen-Williams C" value={pipe.roughness} onChange={v=>setPipe(s=>({...s,roughness:v}))}/>
        <NumberField label="Minimum velocity (m/s)" value={pipe.minVelocity} onChange={v=>setPipe(s=>({...s,minVelocity:v}))}/>
        <NumberField label="Maximum velocity (m/s)" value={pipe.maxVelocity} onChange={v=>setPipe(s=>({...s,maxVelocity:v}))}/>
        <NumberField label="Maximum headloss (m/km)" value={pipe.maxHeadloss} onChange={v=>setPipe(s=>({...s,maxHeadloss:v}))}/>
      </div>
      <label style={{...labelStyle,marginTop:9}}>Pipe schedule: nominal bore mm : actual internal bore mm<input aria-label="Pipe schedule nominal and internal diameters" value={pipe.schedule} onChange={event=>setPipe(s=>({...s,schedule:event.target.value}))} style={fieldStyle}/></label>
      <p className="muted" style={{fontSize:10}}>The prefilled pipe schedule is illustrative only. Replace every internal diameter with the selected manufacturer's data.</p>
      <button onClick={()=>calculate(()=>setPipeResult(selectPipeDiameter({flowM3h:number(pipe.flow),lengthM:number(pipe.length),hazenWilliamsC:number(pipe.roughness),minimumVelocityMs:number(pipe.minVelocity),maximumVelocityMs:number(pipe.maxVelocity),maximumHeadlossMPerKm:number(pipe.maxHeadloss),candidates:parseSchedule()})))}>Screen pipe sizes</button>
      {pipeResult&&<div style={{marginTop:8}}><strong style={{fontSize:12}}>{pipeResult.recommended?'Recommended candidate: DN '+pipeResult.recommended.nominalDiameterMm:'No candidate passes'}</strong><p className="muted" style={{fontSize:11}}>{pipeResult.message}</p>{pipeResult.candidates.map(item=><ResultLine key={item.nominalDiameterMm+'-'+item.internalDiameterMm} label={'DN '+item.nominalDiameterMm+' · ID '+item.internalDiameterMm+' mm'} value={item.velocityMs.toFixed(2)+' m/s · '+item.headlossMPerKm.toFixed(2)+' m/km'+(item.recommended?' · SELECTED':'')}/>)}</div>}
    </section>
    <div style={gridStyle}>
      <section style={{padding:'10px 0',borderTop:'1px solid #dce6e2'}}>
        <strong style={{fontSize:13}}>3. Pump power</strong>
        <div style={gridStyle}>
          <NumberField label="Flow (m³/h)" value={pump.flow} onChange={v=>setPump(s=>({...s,flow:v}))}/>
          <NumberField label="Total dynamic head (m)" value={pump.head} onChange={v=>setPump(s=>({...s,head:v}))}/>
          <NumberField label="Efficiency (%)" value={pump.efficiency} onChange={v=>setPump(s=>({...s,efficiency:v}))}/>
          <NumberField label="Specific gravity" value={pump.sg} onChange={v=>setPump(s=>({...s,sg:v}))}/>
        </div>
        <button style={{marginTop:9}} onClick={()=>calculate(()=>setPumpResult(calculatePumpPower({flowM3h:number(pump.flow),totalDynamicHeadM:number(pump.head),efficiencyPct:number(pump.efficiency),specificGravity:number(pump.sg)})))}>Calculate pump power</button>
        {pumpResult&&<div style={{marginTop:8}}><ResultLine label="Hydraulic power" value={pumpResult.hydraulicPowerKw.toFixed(2)+' kW'}/><ResultLine label="Required shaft power" value={pumpResult.requiredShaftPowerKw.toFixed(2)+' kW'}/></div>}
      </section>
      <section style={{padding:'10px 0',borderTop:'1px solid #dce6e2'}}>
        <strong style={{fontSize:13}}>4. Storage tank sizing</strong>
        <div style={gridStyle}>
          <NumberField label="Demand (m³/day)" value={tank.demand} onChange={v=>setTank(s=>({...s,demand:v}))}/>
          <NumberField label="Autonomy (hours)" value={tank.autonomy} onChange={v=>setTank(s=>({...s,autonomy:v}))}/>
          <NumberField label="Reserve volume (m³)" value={tank.reserve} onChange={v=>setTank(s=>({...s,reserve:v}))}/>
          <NumberField label="Dead storage (%)" value={tank.dead} onChange={v=>setTank(s=>({...s,dead:v}))}/>
        </div>
        <button style={{marginTop:9}} onClick={()=>calculate(()=>setTankResult(sizeStorageTank({demandM3Day:number(tank.demand),autonomyHours:number(tank.autonomy),reserveVolumeM3:number(tank.reserve),deadStoragePct:number(tank.dead)})))}>Size storage tank</button>
        {tankResult&&<div style={{marginTop:8}}><ResultLine label="Usable operating volume" value={tankResult.usableOperatingVolumeM3.toFixed(2)+' m³'}/><ResultLine label="Gross required capacity" value={tankResult.grossRequiredCapacityM3.toFixed(2)+' m³'}/></div>}
      </section>
    </div>
  </details>;
}
