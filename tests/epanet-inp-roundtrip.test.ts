import { describe, expect, it } from 'vitest';
import { fromInp, toInp, validate } from '../EpanetEnginePanel';

describe('EPANET INP exchange',()=>{
  it('blocks invalid water-quality acceptance limits and reaction settings',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:100,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:20,demand:5,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:1,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'age',qualityUnits:'Chlorine',qualityStepMinutes:5,maxWaterAgeHours:0,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}};
    expect(validate(network).join(' ')).toContain('Maximum water age limit');
    network.settings.qualityMode='chemical';network.settings.maxWaterAgeHours=24;network.settings.qualityMinResidual=-0.1;
    expect(validate(network).join(' ')).toContain('Minimum chemical residual target');
    network.settings.qualityMinResidual=0.2;network.settings.qualityBulkReaction=Number.NaN;
    expect(validate(network).join(' ')).toContain('reaction coefficients must be finite');
  });
  it('rejects additional demand categories with undefined patterns',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:100,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:20,demand:5,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0,demandCategories:[{baseDemandLps:2,patternId:'MISSING',category:'Commercial'}]}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:24,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'none',qualityStepMinutes:5,emitterExponent:.5,pumpEfficiency:75,energyTariff:30,operatingHoursPerDay:12,tankControls:[],timeControls:[],ruleControls:[]}};
    expect(validate(network).join(' ')).toContain('references undefined pattern MISSING');
    network.inpExtras={PATTERNS:['MISSING 1.0 1.2']};
    expect(validate(network).join(' ')).not.toContain('references undefined pattern MISSING');
  });

  it('converts US pump POWER ratings from horsepower to kilowatts',()=>{
    const inp='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[PUMPS]\nPU1 R1 J1 POWER 100\n[OPTIONS]\nUNITS GPM\n[END]';
    const imported=fromInp(inp);
    expect(imported.links.find(l=>l.id==='PU1')?.pumpPower).toBeCloseTo(74.5699872,6);
    expect(toInp(imported)).toContain('PU1 R1 J1 POWER 74.5699872');
  });

  it('keeps EPANET zero-reaction defaults when an INP omits reaction coefficients',()=>{
    const inp='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 6 100 0 OPEN\n[OPTIONS]\nUNITS LPS\nQUALITY Chlorine mg/L\n[END]';
    const imported=fromInp(inp);
    expect(imported.settings.qualityBulkReaction).toBe(0);
    expect(imported.settings.qualityWallReaction).toBe(0);
    expect(toInp(imported)).toContain('GLOBAL WALL 0');
  });

  it('preserves per-tank reaction coefficients and tank reaction order',()=>{
    const inp='[RESERVOIRS]\nR1 200\n[TANKS]\nT1 50 10 0 20 30 0\n[OPTIONS]\nUNITS LPS\nQUALITY Chlorine mg/L\n[REACTIONS]\nORDER TANK 2\nTANK T1 -0.05\n[END]';
    const imported=fromInp(inp);
    expect(imported.settings.qualityTankOrder).toBe(2);
    expect(imported.nodes.find(n=>n.id==='T1')?.tankReactionCoefficient).toBe(-0.05);
    expect(toInp(imported)).toContain('TANK T1 -0.05');
  });

  it('converts US wall reaction coefficients by reaction order and preserves per-pipe overrides',()=>{
    const base='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 6 100 0 OPEN\n[OPTIONS]\nUNITS GPM\nQUALITY Chlorine mg/L\n[REACTIONS]\nORDER BULK 2\nORDER WALL 0\nORDER TANK 1\nGLOBAL BULK -0.5\nGLOBAL WALL -1\nWALL P1 -0.5\n[END]';
    const imported=fromInp(base);
    expect(imported.settings.qualityWallOrder).toBe(0);
    expect(imported.settings.qualityBulkOrder).toBe(2);
    expect(imported.settings.qualityTankOrder).toBe(1);
    expect(imported.settings.qualityWallReaction).toBeCloseTo(-1/Math.pow(0.3048,2),6);
    expect(imported.inpExtras?.REACTIONS?.some(line=>line.includes('WALL P1 '+String(-0.5/Math.pow(0.3048,2))))).toBe(true);
    const exported=toInp(imported);
    expect(exported).toContain('ORDER WALL 0');
    expect(exported).toContain('ORDER BULK 2');
    expect(exported).toContain('GLOBAL WALL '+String(-1/Math.pow(0.3048,2)));
  });

  it('converts US customary emitter coefficients using psi pressure units',()=>{
    const inp='[JUNCTIONS]\nJ1 100 0\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 6 100 0 OPEN\n[EMITTERS]\nJ1 1\n[OPTIONS]\nUNITS GPM\nEMITTER EXPONENT 0.5\n[END]';
    const imported=fromInp(inp);
    expect(imported.nodes.find(n=>n.id==='J1')?.emitterCoefficient).toBeCloseTo(0.0630901964/Math.sqrt(0.7032496149),8);
  });

  it('blocks GIS-imported placeholder elevations and missing junction demand until corrected', () => {
    const network:any={
      nodes:[
        {id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:100,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},
        {id:'J1',kind:'J',x:100,y:0,elevation:0,demand:0,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0,needsElevation:true,needsDemand:true}
      ],
      links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],
      settings:{duration:24,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'none',qualityStepMinutes:5,emitterExponent:.5,pumpEfficiency:75,energyTariff:30,operatingHoursPerDay:12,tankControls:[],timeControls:[],ruleControls:[]}
    };
    expect(validate(network).join(' ')).toContain('survey/DEM elevation is missing');
    expect(validate(network).join(' ')).toContain('junction design demand is missing');
    network.nodes[1].needsElevation=false;
    network.nodes[1].needsDemand=false;
    network.nodes[1].demand=5;
    expect(validate(network).join(' ')).not.toContain('junction design demand is missing');
  });

  it('does not invent pump or GPV curves when imported INP data omit them', () => {
    const pumpInp='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[PUMPS]\nPU1 R1 J1\n[OPTIONS]\nUNITS LPS\n[END]';
    const pumpModel=fromInp(pumpInp);
    expect(pumpModel.links.find(link=>link.id==='PU1')?.pumpCurve).toBe('');
    expect(validate(pumpModel).join(' ')).toContain('pump-curve pairs');

    const valveInp='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[VALVES]\nV1 R1 J1 150 GPV MISSING 0\n[OPTIONS]\nUNITS LPS\n[END]';
    const valveModel=fromInp(valveInp);
    expect(valveModel.links.find(link=>link.id==='V1')?.pumpCurve).toBe('');
    expect(validate(valveModel).join(' ')).toContain('GPV flow:headloss points');
  });

  it('preserves independent report timestep, report start and pattern start times', () => {
    const inp='[JUNCTIONS]\nJ1 100 5 PAT1\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\n[PATTERNS]\nPAT1 1.0 1.2\n[TIMES]\nDURATION 24:00\nHYDRAULIC TIMESTEP 1:00\nREPORT TIMESTEP 0:15\nREPORT START 2:00\nPATTERN TIMESTEP 0:30\nPATTERN START 0:15\n[END]';
    const imported = fromInp(inp);
    expect(imported.settings.reportStep).toBeCloseTo(0.25);
    expect(imported.settings.reportStart).toBeCloseTo(2);
    expect(imported.settings.patternStart).toBeCloseTo(0.25);
    const exported = toInp(imported);
    expect(exported).toContain('REPORT TIMESTEP 0:15');
    expect(exported).toContain('REPORT START 2:00');
    expect(exported).toContain('PATTERN TIMESTEP 0:30');
    expect(exported).toContain('PATTERN START 0:15');
    expect(fromInp(exported).settings.reportStep).toBeCloseTo(0.25);
  });

  it('preserves fractional-minute water-quality timesteps exactly',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:95,demand:10,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:1,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'age',qualityUnits:'Chlorine',qualityStepMinutes:2.5,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}};
    const inp=toInp(network);
    expect(inp).toContain('QUALITY TIMESTEP 0:02:30');
    expect(fromInp(inp).settings.qualityStepMinutes).toBeCloseTo(2.5);
  });

  it('round-trips multiple junction demand categories with pattern IDs and category names',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:95,demand:5,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0,demandCategories:[{baseDemandLps:2,patternId:'PAT1',category:'Commercial'},{baseDemandLps:3,patternId:'1',category:'Institutional'}]}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:24,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'none',qualityUnits:'Chlorine',qualityStepMinutes:5,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]},inpExtras:{PATTERNS:['PAT1 1.0 1.2']}};
    const inp=toInp(network);
    expect(inp).toContain('J1 2 PAT1 Commercial');
    expect(inp).toContain('J1 3 1 Institutional');
    const reopened=fromInp(inp);
    expect(reopened.nodes.find(node=>node.id==='J1')?.demandCategories).toEqual([{baseDemandLps:2,patternId:'PAT1',category:'Commercial'},{baseDemandLps:3,patternId:'1',category:'Institutional'}]);
  });

  it('retains a pattern shared by a junction base demand and an additional demand category',()=>{
    const inp='[JUNCTIONS]\nJ1 100 5 PAT1\n[DEMANDS]\nJ1 2 PAT1 Commercial\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\n[PATTERNS]\nPAT1 1.0 1.2\n[OPTIONS]\nUNITS LPS\n[END]';
    const imported=fromInp(inp);
    expect(imported.nodes.find(n=>n.id==='J1')?.demandCategories).toEqual([{baseDemandLps:2,patternId:'PAT1',category:'Commercial'}]);
    expect(imported.inpExtras?.PATTERNS).toContain('PAT1 1.0 1.2');
    const exported=toInp(imported);
    expect(exported).toContain('PAT1 1.0 1.2');
    expect(exported).toContain('J1 2 PAT1 Commercial');
  });

  it('converts imported US customary PDA pressure limits from psi to metres',()=>{
    const inp='[JUNCTIONS]\nJ1 100 10\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 6 100 0 OPEN\n[OPTIONS]\nUNITS GPM\nHEADLOSS H-W\nDEMAND MODEL PDA\nMINIMUM PRESSURE 10\nREQUIRED PRESSURE 30\nPRESSURE EXPONENT 0.5\n[END]';
    const reopened=fromInp(inp);
    expect(reopened.settings.minimumPressure).toBeCloseTo(10*0.7032496149,5);
    expect(reopened.settings.requiredPressure).toBeCloseTo(30*0.7032496149,5);
    const withoutExplicitRequired=fromInp(inp.replace('REQUIRED PRESSURE 30\n',''));
    expect(withoutExplicitRequired.settings.requiredPressure).toBe(20);
  });

  it('preserves pressure-dependent demand model and its EPANET 2.2 parameters',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:95,demand:10,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:1,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',demandModel:'PDA',minimumPressure:5,requiredPressure:25,pressureExponent:0.6,qualityMode:'none',qualityUnits:'Chlorine',qualityStepMinutes:5,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}};
    const inp=toInp(network);
    expect(inp).toContain('DEMAND MODEL PDA');
    expect(inp).toContain('MINIMUM PRESSURE 5');
    expect(inp).toContain('REQUIRED PRESSURE 25');
    expect(inp).toContain('PRESSURE EXPONENT 0.6');
    const reopened=fromInp(inp);
    expect(reopened.settings.demandModel).toBe('PDA');
    expect(reopened.settings.minimumPressure).toBe(5);
    expect(reopened.settings.requiredPressure).toBe(25);
    expect(reopened.settings.pressureExponent).toBeCloseTo(0.6);
  });

  it('preserves a non-default EPANET emitter exponent across INP round trips',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'J1',kind:'J',x:100,y:0,elevation:95,demand:10,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0,emitterCoefficient:0.25}],links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:1,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'none',qualityUnits:'Chlorine',qualityStepMinutes:5,emitterExponent:0.7,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}};
    const inp=toInp(network);
    expect(inp).toContain('EMITTER EXPONENT 0.7');
    const reopened=fromInp(inp);
    expect(reopened.settings.emitterExponent).toBeCloseTo(0.7);
    expect(reopened.nodes.find(node=>node.id==='J1')?.emitterCoefficient).toBeCloseTo(0.25);
  });

  it('preserves configurable tank mixing model and two-compartment fraction',()=>{
    const network:any={nodes:[{id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},{id:'T1',kind:'T',x:100,y:0,elevation:90,demand:0,head:0,initialLevel:5,minLevel:1,maxLevel:10,diameter:20,minVolume:0,mixingModel:'2COMP',mixingFraction:0.35}],links:[{id:'P1',kind:'pipe',from:'R1',to:'T1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],settings:{duration:24,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'age',qualityUnits:'Chlorine',qualityStepMinutes:5,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}};
    const inp=toInp(network);
    expect(inp).toContain('T1 2COMP 0.35');
    const reopened=fromInp(inp);
    expect(reopened.nodes.find(node=>node.id==='T1')?.mixingModel).toBe('2COMP');
    expect(reopened.nodes.find(node=>node.id==='T1')?.mixingFraction).toBeCloseTo(0.35);
  });

  it('preserves reservoir head patterns when shared with a junction demand pattern', () => {
    const inp='[JUNCTIONS]\nJ1 100 5 RPAT\n[RESERVOIRS]\nR1 200 RPAT\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\n[PATTERNS]\nRPAT 1.0 0.5 1.2\n[OPTIONS]\nUNITS LPS\n[END]';
    const imported=fromInp(inp);
    expect(imported.nodes.find(node=>node.id==='R1')?.headPattern).toBe('RPAT');
    expect(imported.inpExtras?.PATTERNS?.some(line=>line.startsWith('RPAT '))).toBe(true);
    const exported=toInp(imported);
    expect(exported).toContain('R1 200 RPAT');
    expect(exported).toContain('RPAT 1.0 0.5 1.2');
    expect(fromInp(exported).nodes.find(node=>node.id==='R1')?.headPattern).toBe('RPAT');
  });

  it('round-trips a chemical injection concentration pattern shared with a junction demand pattern', () => {
    const inp='[JUNCTIONS]\nJ1 100 5 CLPAT\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\n[PATTERNS]\nCLPAT 1.0 0.5 1.2\n[SOURCES]\nJ1 CONCEN 1.5 CLPAT\n[OPTIONS]\nUNITS LPS\nQUALITY Chlorine mg/L\n[END]';
    const imported=fromInp(inp);
    expect(imported.settings.qualitySourcePattern).toBe('CLPAT');
    expect(imported.inpExtras?.PATTERNS?.some(line=>line.startsWith('CLPAT '))).toBe(true);
    const exported=toInp(imported);
    expect(exported).toContain('J1 CONCEN 1.5 CLPAT');
    expect(exported).toContain('CLPAT 1.0 0.5 1.2');
    expect(fromInp(exported).settings.qualitySourcePattern).toBe('CLPAT');
  });

  it('round-trips pump speed and pump speed patterns, including patterns shared with junction demand', () => {
    const inp='[JUNCTIONS]\nJ1 100 5 PAT1\n[RESERVOIRS]\nR1 200\n[PUMPS]\nPU1 R1 J1 HEAD C1 SPEED 1.2 PATTERN PAT1\n[CURVES]\nC1 0 70\nC1 20 55\nC1 40 0\n[PATTERNS]\nPAT1 1.0 0.8 1.2\n[OPTIONS]\nUNITS LPS\n[END]';
    const imported=fromInp(inp);
    const pump=imported.links.find(link=>link.id==='PU1');
    expect(pump?.pumpSpeed).toBeCloseTo(1.2);
    expect(pump?.pumpSpeedPattern).toBe('PAT1');
    expect(imported.inpExtras?.PATTERNS?.some(line=>line.startsWith('PAT1 '))).toBe(true);
    const exported=toInp(imported);
    expect(exported).toContain('PU1 R1 J1 HEAD C_PU1 SPEED 1.2 PATTERN PAT1');
    expect(exported).toContain('PAT1 1.0 0.8 1.2');
    const reopened=fromInp(exported);
    expect(reopened.links.find(link=>link.id==='PU1')?.pumpSpeedPattern).toBe('PAT1');
  });

  it('applies STATUS-section overrides to pipes and preserves numeric pump speed settings', () => {
    const inp='[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\n[PUMPS]\nPU1 R1 J1 HEAD C1\nPU2 R1 J1 HEAD C1\n[VALVES]\nV1 R1 J1 150 PRV 10 0\n[CURVES]\nC1 0 70\nC1 20 55\nC1 40 0\n[STATUS]\nP1 CLOSED\nPU1 0.8\nPU2 OFF\nV1 25\n[OPTIONS]\nUNITS LPS\n[END]';
    const imported=fromInp(inp);
    expect(imported.links.find(link=>link.id==='P1')?.status).toBe('Closed');
    expect(imported.links.find(link=>link.id==='PU1')?.status).toBe('Open');
    expect(imported.links.find(link=>link.id==='PU2')?.status).toBe('Closed');
    expect(imported.links.find(link=>link.id==='V1')?.setting).toBe(25);
    const exported=toInp(imported);
    expect(exported).toContain('P1 R1 J1 1000 150 130 0 Closed');
    expect(imported.links.find(link=>link.id==='PU1')?.pumpSpeed).toBeCloseTo(0.8);
    expect(exported).toContain('PU1 R1 J1 HEAD C_PU1 SPEED 0.8');
    expect(exported).not.toContain('PU1 0.8');
    expect(exported).toContain('PU2 CLOSED');
    expect(exported).toContain('V1 R1 J1 150 PRV 25 0');
    expect(exported).not.toContain('V1 25');
    expect(fromInp(exported).links.find(link=>link.id==='P1')?.status).toBe('Closed');
  });

  it('preserves closed pump and valve link statuses through saved INP exchange',()=>{
    const network:any={
      nodes:[
        {id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},
        {id:'J1',kind:'J',x:100,y:0,elevation:95,demand:10,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},
        {id:'R2',kind:'R',x:200,y:0,elevation:0,demand:0,head:108,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0}
      ],
      links:[
        {id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'},
        {id:'PU1',kind:'pump',from:'J1',to:'R2',length:0,diameter:0,roughness:130,minorLoss:0,status:'Closed',valveType:'PRV',setting:30,pumpPower:4,pumpCurve:'20:55'},
        {id:'V1',kind:'valve',from:'R1',to:'J1',length:0,diameter:150,roughness:130,minorLoss:0,status:'Closed',valveType:'PRV',setting:25,pumpCurve:'20:55'}
      ],
      settings:{duration:1,step:1,patternStep:1,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',qualityMode:'none',qualityUnits:'Chlorine',qualityStepMinutes:5,qualityBulkReaction:-.5,qualityWallReaction:-.1,tankControls:[],timeControls:[],ruleControls:[]}
    };
    const inp=toInp(network);
    expect(inp).toContain('[STATUS]');
    expect(inp).toContain('PU1 CLOSED');
    expect(inp).toContain('V1 CLOSED');
    const reopened=fromInp(inp);
    expect(reopened.links.find(link=>link.id==='PU1')?.status).toBe('Closed');
    expect(reopened.links.find(link=>link.id==='V1')?.status).toBe('Closed');
    expect(reopened.links.find(link=>link.id==='P1')?.status).toBe('Open');
  });
});
