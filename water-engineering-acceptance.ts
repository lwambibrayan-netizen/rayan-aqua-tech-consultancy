/**
 * M8 traceable engineering acceptance evidence and report assembly.
 * Passing software gates does not certify a hydraulic design for construction.
 */
export type EngineeringGateCategory=
 | 'hydraulic_reference'|'network_validation'|'hydraulic_compliance'|'water_quality'
 | 'pump_optimisation'|'field_calibration'|'gis_cad_alignment'|'inp_roundtrip'
 | 'browser_acceptance'|'mobile_acceptance'|'account_isolation'|'performance';
export type EngineeringEvidenceStatus='passed'|'failed'|'not_run';
export type EngineeringEvidence={
 id:string;category:EngineeringGateCategory;title:string;status:EngineeringEvidenceStatus;
 source:string;recordedAt:string;details:string;artifactUrl?:string;
};
export type EngineeringAcceptanceInput={
 projectId:string;projectName:string;modelVersion:string;modelFingerprint:string;
 sourceCommit:string;epanetEngineVersion:string;generatedAt:string;evidence:EngineeringEvidence[];
};
export type EngineeringAcceptanceReport={
 reportId:string;projectId:string;projectName:string;modelVersion:string;modelFingerprint:string;
 sourceCommit:string;epanetEngineVersion:string;generatedAt:string;
 status:'PASS'|'FAIL'|'INCOMPLETE';passed:number;failed:number;notRun:number;
 missingCategories:EngineeringGateCategory[];evidence:EngineeringEvidence[];
 engineeringSignoff:'REQUIRED';constructionCertification:false;
};
export const REQUIRED_ENGINEERING_GATES:EngineeringGateCategory[]=[
 'hydraulic_reference','network_validation','hydraulic_compliance','water_quality',
 'pump_optimisation','field_calibration','gis_cad_alignment','inp_roundtrip',
 'browser_acceptance','mobile_acceptance','account_isolation','performance'
];
const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
export function buildEngineeringAcceptanceReport(input:EngineeringAcceptanceInput):EngineeringAcceptanceReport {
 const required=['projectId','projectName','modelVersion','modelFingerprint','sourceCommit','epanetEngineVersion','generatedAt'] as const;
 for(const field of required)if(!String(input[field]??'').trim())throw new Error('Acceptance report requires '+field+'.');
 if(!/^[0-9a-f]{7,40}$/i.test(input.sourceCommit))throw new Error('sourceCommit must be a Git commit SHA containing 7–40 hexadecimal characters.');
 const ids=new Set<string>();
 input.evidence.forEach(item=>{
  if(!item.id.trim()||ids.has(item.id))throw new Error('Evidence IDs must be non-empty and unique.');
  ids.add(item.id);
  if(!REQUIRED_ENGINEERING_GATES.includes(item.category))throw new Error('Evidence record contains an unknown acceptance category.');
  if(!['passed','failed','not_run'].includes(item.status))throw new Error('Evidence record contains an invalid status.');
  if(!item.title.trim()||!item.source.trim()||!item.recordedAt.trim()||!item.details.trim())throw new Error('Every evidence record requires a title, source, timestamp and details.');
  if(!Number.isFinite(Date.parse(item.recordedAt)))throw new Error('Evidence recordedAt must be a valid date/time.');
 });
 const categories=new Set(input.evidence.filter(item=>item.status==='passed').map(item=>item.category));
 const missingCategories=REQUIRED_ENGINEERING_GATES.filter(category=>!categories.has(category));
 const passed=input.evidence.filter(item=>item.status==='passed').length;
 const failed=input.evidence.filter(item=>item.status==='failed').length;
 const notRun=input.evidence.filter(item=>item.status==='not_run').length;
 const status:EngineeringAcceptanceReport['status']=failed?'FAIL':missingCategories.length||notRun?'INCOMPLETE':'PASS';
 return {
  reportId:[input.projectId,input.modelVersion,input.sourceCommit.slice(0,12),input.generatedAt].join('-').replace(/[^A-Za-z0-9._-]/g,'-'),
  projectId:input.projectId,projectName:input.projectName,modelVersion:input.modelVersion,
  modelFingerprint:input.modelFingerprint,sourceCommit:input.sourceCommit,
  epanetEngineVersion:input.epanetEngineVersion,generatedAt:input.generatedAt,
  status,passed,failed,notRun,missingCategories,evidence:[...input.evidence],
  engineeringSignoff:'REQUIRED',constructionCertification:false
 };
}
export function renderEngineeringAcceptanceHtml(report:EngineeringAcceptanceReport):string {
 const rows=report.evidence.map(item=>{const safeUrl=item.artifactUrl&&/^https?:\/\//i.test(item.artifactUrl)?item.artifactUrl:null;return '<tr><td>'+escapeHtml(item.category)+'</td><td>'+escapeHtml(item.title)+'</td><td>'+escapeHtml(item.status.toUpperCase())+'</td><td>'+escapeHtml(item.source)+'</td><td>'+escapeHtml(item.recordedAt)+'</td><td>'+escapeHtml(item.details)+'</td><td>'+(safeUrl?'<a href="'+escapeHtml(safeUrl)+'">Evidence</a>':'—')+'</td></tr>';}).join('');
 const missing=report.missingCategories.map(category=>'<li>'+escapeHtml(category)+'</li>').join('');
 return '<!doctype html><html><head><meta charset="utf-8"><title>Engineering acceptance · '+escapeHtml(report.projectName)+'</title><style>body{font:14px Arial,sans-serif;color:#17343b;margin:28px}h1,h2{color:#145c55}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd8d4;padding:7px;text-align:left;font-size:12px}th{background:#eaf2ef}.meta{background:#f3f7f5;padding:12px;margin:12px 0}.warning{border-left:4px solid #c18a36;background:#fff6e8;padding:12px;margin:16px 0}@media print{body{margin:12mm}}</style></head><body><h1>RayanAqua engineering acceptance report</h1><h2>'+escapeHtml(report.projectName)+'</h2><div class="meta"><b>Status:</b> '+report.status+'<br><b>Project:</b> '+escapeHtml(report.projectId)+'<br><b>Model version:</b> '+escapeHtml(report.modelVersion)+'<br><b>Model fingerprint:</b> '+escapeHtml(report.modelFingerprint)+'<br><b>Source commit:</b> '+escapeHtml(report.sourceCommit)+'<br><b>EPANET engine:</b> '+escapeHtml(report.epanetEngineVersion)+'<br><b>Generated:</b> '+escapeHtml(report.generatedAt)+'<br><b>Evidence:</b> '+report.passed+' passed · '+report.failed+' failed · '+report.notRun+' not run</div><h2>Acceptance evidence</h2><table><thead><tr><th>Gate</th><th>Test / evidence</th><th>Status</th><th>Source</th><th>Recorded</th><th>Details</th><th>Artifact</th></tr></thead><tbody>'+rows+'</tbody></table><h2>Missing acceptance gates</h2><ul>'+missing+'</ul><div class="warning"><b>Engineering sign-off required.</b> This report records software and model verification evidence only. It does not certify the design, approve construction, replace independent engineering review, or establish compliance with project-specific standards.</div></body></html>';
}
