import { useState } from 'react';
import { buildEngineeringAcceptanceReport, renderEngineeringAcceptanceHtml, REQUIRED_ENGINEERING_GATES, type EngineeringAcceptanceReport, type EngineeringEvidence } from './water-engineering-acceptance';
type Props={projectName?:string;projectId?:string;modelVersion?:string;sourceCommit?:string};
const input:React.CSSProperties={width:'100%',padding:8,border:'1px solid #d7e2df',borderRadius:8,fontSize:12};
const button:React.CSSProperties={padding:'8px 11px',border:'1px solid #cbd9d4',borderRadius:8,background:'#f5f8f7',color:'#17434a',fontWeight:700,fontSize:12};
export default function EpanetAcceptanceReportPanel({projectName='',projectId='',modelVersion=''}:Props){
 const [project,setProject]=useState(projectId),[name,setName]=useState(projectName),[version,setVersion]=useState(modelVersion),[fingerprint,setFingerprint]=useState(''),[commit,setCommit]=useState(''),[engine,setEngine]=useState('OWA-EPANET via epanet-js'),[evidenceJson,setEvidenceJson]=useState('[]'),[report,setReport]=useState<EngineeringAcceptanceReport|null>(null),[error,setError]=useState('');
 const template=()=>setEvidenceJson(JSON.stringify(REQUIRED_ENGINEERING_GATES.map((category,index)=>({id:'gate-'+(index+1),category,title:category+' evidence',status:'not_run',source:'Not supplied',recordedAt:new Date().toISOString(),details:'Attach the actual test result, run log or engineering record before changing this status.'})),null,2));
 const generate=()=>{
  setError('');setReport(null);
  try{const evidence=JSON.parse(evidenceJson) as EngineeringEvidence[];if(!Array.isArray(evidence))throw new Error('Evidence must be a JSON array.');
   const result=buildEngineeringAcceptanceReport({projectId:project,projectName:name,modelVersion:version,modelFingerprint:fingerprint,sourceCommit:commit,epanetEngineVersion:engine,generatedAt:new Date().toISOString(),evidence});
   setReport(result);
  }catch(reason){setError(reason instanceof Error?reason.message:'Unable to validate acceptance evidence.');}
 };
 const download=()=>{if(!report)return;const blob=new Blob([renderEngineeringAcceptanceHtml(report)],{type:'text/html;charset=utf-8'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='rayan-aqua-engineering-acceptance-'+report.reportId+'.html';document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);};
 const downloadJson=()=>{if(!report)return;const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='rayan-aqua-engineering-acceptance-'+report.reportId+'.json';document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);};
 const downloadCsv=()=>{if(!report)return;const columns=['category','title','status','source','recordedAt','details','artifactUrl'];const quote=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';const rows=[columns.join(','),...report.evidence.map(item=>columns.map(key=>quote(item[key as keyof EngineeringEvidence])).join(','))];const blob=new Blob(['\\uFEFF'+rows.join('\\r\\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='rayan-aqua-engineering-acceptance-'+report.reportId+'.csv';document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);};
 return <section data-epanet-region="acceptance-report" style={{border:'1px solid #dce7e2',borderRadius:12,padding:14,background:'#fff',marginTop:12}}>
  <strong style={{fontSize:13}}>M8 · Traceable engineering acceptance report</strong><p style={{fontSize:11,color:'#657b7f'}}>The report only passes when every required gate has explicit passed evidence. Missing evidence remains incomplete; a generated report never certifies a design for construction.</p>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:8}}>
   <label style={{fontSize:11,fontWeight:700}}>Project ID<input value={project} onChange={e=>setProject(e.target.value)} style={input}/></label>
   <label style={{fontSize:11,fontWeight:700}}>Project name<input value={name} onChange={e=>setName(e.target.value)} style={input}/></label>
   <label style={{fontSize:11,fontWeight:700}}>Model version<input value={version} onChange={e=>setVersion(e.target.value)} style={input}/></label>
   <label style={{fontSize:11,fontWeight:700}}>Model fingerprint / checksum<input value={fingerprint} onChange={e=>setFingerprint(e.target.value)} style={input} placeholder="SHA-256 or approved model revision ID"/></label>
   <label style={{fontSize:11,fontWeight:700}}>Source commit SHA<input value={commit} onChange={e=>setCommit(e.target.value)} style={input}/></label>
   <label style={{fontSize:11,fontWeight:700}}>EPANET engine version<input value={engine} onChange={e=>setEngine(e.target.value)} style={input}/></label>
  </div>
  <label style={{display:'block',fontSize:11,fontWeight:700,marginTop:10}}>Evidence records (JSON array)<textarea value={evidenceJson} onChange={e=>setEvidenceJson(e.target.value)} rows={8} style={{...input,marginTop:5,fontFamily:'monospace',resize:'vertical'}}/></label>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}><button type="button" style={button} onClick={template}>Insert all required gates as NOT RUN</button><button type="button" style={button} onClick={generate}>Validate and build report</button>{report?<><button type="button" style={button} onClick={download}>Download HTML report</button><button type="button" style={button} onClick={downloadJson}>Download JSON evidence</button><button type="button" style={button} onClick={downloadCsv}>Download CSV evidence</button></>:null}</div>
  {error?<p role="alert" style={{fontSize:11,color:'#b34840'}}>{error}</p>:null}
  {report?<div role="status" style={{marginTop:10,borderTop:'1px solid #e4ece8',paddingTop:10}}><strong style={{color:report.status==='PASS'?'#16866b':report.status==='FAIL'?'#b34840':'#a15c2b'}}>Acceptance status: {report.status}</strong><p style={{fontSize:11}}>Passed: {report.passed} · Failed: {report.failed} · Not run: {report.notRun} · Missing passed gates: {report.missingCategories.length}</p>{report.missingCategories.length?<p style={{fontSize:11,color:'#a15c2b'}}>Still required: {report.missingCategories.join(', ')}</p>:null}<p style={{fontSize:10,color:'#71868a'}}>Report ID: {report.reportId}. Engineering sign-off remains required.</p></div>:null}
 </section>;
}
