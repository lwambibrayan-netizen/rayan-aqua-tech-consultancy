import {describe,expect,it} from 'vitest';
import {buildEngineeringAcceptanceReport,renderEngineeringAcceptanceHtml,REQUIRED_ENGINEERING_GATES,type EngineeringAcceptanceInput,type EngineeringEvidence} from '../water-engineering-acceptance';
const evidence:EngineeringEvidence[]=REQUIRED_ENGINEERING_GATES.map((category,index)=>({id:'E'+index,category,title:category+' verification',status:'passed',source:'CI run '+index,recordedAt:'2026-12-16T12:00:00Z',details:'Evidence recorded.'}));
const input:EngineeringAcceptanceInput={projectId:'DUT-01',projectName:'DUT water network',modelVersion:'v3',modelFingerprint:'sha256:abc123',sourceCommit:'abcdef1234567890',epanetEngineVersion:'OWA-EPANET 2.2',generatedAt:'2026-12-16T12:30:00Z',evidence};
describe('M8 traceable engineering acceptance report',()=>{
 it('passes only when every required gate has passed evidence',()=>{
  const report=buildEngineeringAcceptanceReport(input);
  expect(report.status).toBe('PASS');
  expect(report.missingCategories).toEqual([]);
  expect(report.constructionCertification).toBe(false);
  expect(report.engineeringSignoff).toBe('REQUIRED');
 });
 it('remains incomplete when a gate has no passed evidence',()=>{
  const report=buildEngineeringAcceptanceReport({...input,evidence:evidence.filter(item=>item.category!=='mobile_acceptance')});
  expect(report.status).toBe('INCOMPLETE');
  expect(report.missingCategories).toContain('mobile_acceptance');
 });
 it('fails when any required evidence fails even if other gates pass',()=>{
  const report=buildEngineeringAcceptanceReport({...input,evidence:evidence.map(item=>item.category==='pump_optimisation'?{...item,status:'failed'}:item)});
  expect(report.status).toBe('FAIL');
  expect(report.failed).toBe(1);
 });
 it('renders a traceable HTML evidence report and explicit engineering disclaimer',()=>{
  const html=renderEngineeringAcceptanceHtml(buildEngineeringAcceptanceReport(input));
  expect(html).toContain('abcdef1234567890');
  expect(html).toContain('OWA-EPANET 2.2');
  expect(html).toContain('Engineering sign-off required.');
  expect(html).toContain('does not certify the design');
 });
 it('rejects invalid source commit identifiers and evidence timestamps',()=>{
  expect(()=>buildEngineeringAcceptanceReport({...input,sourceCommit:'not-a-sha'})).toThrow(/Git commit SHA/);
  expect(()=>buildEngineeringAcceptanceReport({...input,evidence:evidence.map((item,index)=>index===0?{...item,recordedAt:'not-a-date'}:item)})).toThrow(/valid date/);
 });
 it('only emits safe HTTP(S) artifact links in the HTML report',()=>{
  const records=evidence.map(item=>item.category==='hydraulic_reference'?{...item,artifactUrl:'javascript:alert(1)'}:item);
  const html=renderEngineeringAcceptanceHtml(buildEngineeringAcceptanceReport({...input,evidence:records}));
  expect(html).not.toContain('href="javascript:');
  const safe=evidence.map(item=>item.category==='hydraulic_reference'?{...item,artifactUrl:'https://example.com/evidence'}:item);
  expect(renderEngineeringAcceptanceHtml(buildEngineeringAcceptanceReport({...input,evidence:safe}))).toContain('href="https://example.com/evidence"');
 });
 it('rejects duplicate evidence IDs and missing provenance fields',()=>{
  expect(()=>buildEngineeringAcceptanceReport({...input,evidence:[evidence[0],evidence[0]]})).toThrow(/unique/);
  expect(()=>buildEngineeringAcceptanceReport({...input,modelFingerprint:''})).toThrow(/modelFingerprint/);
 });
});
