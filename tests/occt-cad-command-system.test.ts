import { describe, expect, it } from 'vitest';
import {
  AQUACAD_COMMANDS, advanceAquaCadCommand, beginAquaCadCommand,
  listAquaCadCommands, resolveAquaCadCommand,
} from '../occt-cad-command-system';

describe('AquaCAD staged command interpreter', () => {
  it('exposes drawing, editing, annotation, layer, block, view and query workflows', () => {
    expect(AQUACAD_COMMANDS.length).toBeGreaterThanOrEqual(40);
    for (const category of ['draw','modify','annotate','select','view','document','layer','block','query'] as const) {
      expect(listAquaCadCommands(category).length).toBeGreaterThan(0);
    }
  });

  it('resolves canonical names, labels and command aliases', () => {
    expect(resolveAquaCadCommand('L')).toMatchObject({id:'line'});
    expect(resolveAquaCadCommand('RECTANG')).toMatchObject({id:'rectangle'});
    expect(resolveAquaCadCommand('DIMLINEAR')).toMatchObject({id:'dimlinear'});
    expect(resolveAquaCadCommand('QSAVE')).toMatchObject({id:'save'});
    expect(resolveAquaCadCommand('ARRAYPOLAR')).toMatchObject({id:'polararray'});
    expect(resolveAquaCadCommand('ARRAYPATH')).toMatchObject({id:'patharray'});
    expect(resolveAquaCadCommand('H')).toMatchObject({id:'hatch'});
    expect(resolveAquaCadCommand('UNHATCH')).toMatchObject({id:'unhatch'});
    expect(resolveAquaCadCommand('UCS')).toMatchObject({id:'ucs'});
    expect(resolveAquaCadCommand('LAYERSTATE')).toMatchObject({id:'layerstate'});
    expect(resolveAquaCadCommand('RECOVERY')).toMatchObject({id:'recovery'});
    expect(resolveAquaCadCommand('ATTDEF')).toMatchObject({id:'attdef'});
    expect(resolveAquaCadCommand('ATTEDIT')).toMatchObject({id:'attedit'});
    expect(resolveAquaCadCommand('REVCLOUD')).toMatchObject({id:'revisioncloud'});
    expect(resolveAquaCadCommand('MLINE')).toMatchObject({id:'multiline'});
    expect(resolveAquaCadCommand('SLOT')).toMatchObject({id:'slot'});
    expect(resolveAquaCadCommand('DO')).toMatchObject({id:'donut'});
    expect(resolveAquaCadCommand('CIRCLE-TTR')).toMatchObject({id:'circle-ttr'});
    expect(resolveAquaCadCommand('CIRCLE-TTT')).toMatchObject({id:'circle-ttt'});
    expect(resolveAquaCadCommand('ELLIPSE-CENTER')).toMatchObject({id:'ellipse-center'});
    expect(resolveAquaCadCommand('ELLIPSE-ARC')).toMatchObject({id:'ellipse-arc'});
    expect(resolveAquaCadCommand('SPL-CV')).toMatchObject({id:'spline-cv'});
    for(const alias of ['ARC-SCE','ARC-SCA','ARC-SCL','ARC-CSE','ARC-CSA','ARC-CSL','ARC-SEA','ARC-SER','ARC-SED']) expect(resolveAquaCadCommand(alias)).toBeTruthy();
    expect(resolveAquaCadCommand('not-a-command')).toBeNull();
  });

  it('exposes fence and lasso selection commands as repeatable point workflows',()=>{
    for(const name of ['FENCE','LASSO']){
      const definition=resolveAquaCadCommand(name);
      expect(definition?.category).toBe('select');
      expect(definition?.steps[0]).toMatchObject({kind:'point',repeat:true});
      let session=beginAquaCadCommand(name);
      const first=advanceAquaCadCommand(session,'0,0');
      expect(first.status).toBe('prompt');
      if(first.status!=='prompt')throw new Error('Expected another selection-path point.');
      session=first.session;
      expect(advanceAquaCadCommand(session,'ENTER')).toMatchObject({status:'complete',commandId:name.toLowerCase()});
    }
  });
  it('stages revision-cloud, multiline and slot input through the OCCT interpreter',()=>{
    let cloud=beginAquaCadCommand('REVCLOUD');
    let step=advanceAquaCadCommand(cloud,'0,0');
    if(step.status!=='prompt')throw new Error('Expected revision cloud opposite-corner prompt');
    expect(advanceAquaCadCommand(step.session,'20,10')).toMatchObject({status:'complete',commandId:'revisioncloud'});

    let multiline=beginAquaCadCommand('MLINE');
    step=advanceAquaCadCommand(multiline,'0,0');
    if(step.status!=='prompt')throw new Error('Expected multiline end prompt');
    step=advanceAquaCadCommand(step.session,'10,0');
    if(step.status!=='prompt')throw new Error('Expected multiline spacing prompt');
    step=advanceAquaCadCommand(step.session,'0.5');
    if(step.status!=='prompt')throw new Error('Expected multiline count prompt');
    expect(advanceAquaCadCommand(step.session,'3')).toMatchObject({status:'complete',commandId:'multiline'});

    let slot=beginAquaCadCommand('SLOT');
    step=advanceAquaCadCommand(slot,'0,0');
    if(step.status!=='prompt')throw new Error('Expected slot second-centre prompt');
    step=advanceAquaCadCommand(step.session,'10,0');
    if(step.status!=='prompt')throw new Error('Expected slot width prompt');
    expect(advanceAquaCadCommand(step.session,'2')).toMatchObject({status:'complete',commandId:'slot'});
  });

  it('completes the default three-point ARC prompt sequence',()=>{
    let session=beginAquaCadCommand('ARC');
    let result=advanceAquaCadCommand(session,'1,0');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt')throw new Error('Expected ARC through-point prompt.');
    result=advanceAquaCadCommand(result.session,'0,1');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt')throw new Error('Expected ARC end-point prompt.');
    expect(advanceAquaCadCommand(result.session,'-1,0')).toMatchObject({
      status:'complete',commandId:'arc',values:{start:{x:1,y:0},through:{x:0,y:1},end:{x:-1,y:0}},
    });
  });

  it('stages all supported arc construction variants through the OCCT command interpreter',()=>{
    const scenarios=[
      ['ARC-SCE',['1,0','0,0','0,1'],'arc-sce'],
      ['ARC-SCA',['1,0','0,0','90'],'arc-sca'],
      ['ARC-SCL',['1,0','0,0','1.57079632679'],'arc-scl'],
      ['ARC-CSE',['0,0','1,0','0,1'],'arc-cse'],
      ['ARC-CSA',['0,0','1,0','90'],'arc-csa'],
      ['ARC-CSL',['0,0','1,0','1.57079632679'],'arc-csl'],
      ['ARC-SEA',['1,0','0,1','90'],'arc-sea'],
      ['ARC-SER',['1,0','0,1','1','0,0'],'arc-ser'],
      ['ARC-SED',['1,0','0,1','1,1'],'arc-sed'],
      ['CIRCLE-TTR',['-5,0','5,0','0,-5','0,5','1','1,1'],'circle-ttr'],
      ['CIRCLE-TTT',['0,-5','0,5','-5,0','5,0','0,4','4,0','1,1'],'circle-ttt'],
      ['SPL-CV',['0,0','1,1','2,0','FINISH'],'spline-cv'],
      ['MLINE',['0,0','10,0','0.5','3'],'multiline'],
    ] as const;
    for(const [alias,values,commandId] of scenarios){
      let session=beginAquaCadCommand(alias);
      let result:ReturnType<typeof advanceAquaCadCommand>|null=null;
      for(const value of values){result=advanceAquaCadCommand(session,value);if(result.status==='prompt')session=result.session;}
      expect(result).toMatchObject({status:'complete',commandId});
    }
  });

  it('advances a line prompt through multiple vertices and finishes on Enter', () => {
    let session=beginAquaCadCommand('LINE');
    let result=advanceAquaCadCommand(session,'0,0');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected next-point prompt');
    session=result.session;
    result=advanceAquaCadCommand(session,'10,0');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected repeatable line prompt');
    session=result.session;
    result=advanceAquaCadCommand(session,'10,10');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected repeatable line prompt');
    result=advanceAquaCadCommand(result.session,'ENTER');
    expect(result).toMatchObject({status:'complete',commandId:'line',values:{start:{x:0,y:0},next:[{x:10,y:0},{x:10,y:10}]}});
  });

  it('supports relative point notation as explicitly relative input', () => {
    const result=advanceAquaCadCommand(beginAquaCadCommand('LINE'),'@5,2');
    expect(result.status).toBe('prompt');
    if(result.status!=='prompt') throw new Error('Expected next-point prompt');
    expect(result.session.values.start).toEqual({x:5,y:2,relative:true});
  });

  it('accepts command keywords at prompts that also accept numeric input', () => {
    const circle = beginAquaCadCommand('CIRCLE');
    const center = advanceAquaCadCommand(circle, '0,0');
    if (center.status !== 'prompt') throw new Error('Expected radius prompt');
    const diameterPrompt = advanceAquaCadCommand(center.session, 'D');
    expect(diameterPrompt).toMatchObject({ status: 'prompt', session: { prompt: 'Specify circle diameter' } });
    if (diameterPrompt.status !== 'prompt') throw new Error('Expected diameter prompt');
    expect(advanceAquaCadCommand(diameterPrompt.session, '10')).toMatchObject({
      status: 'complete', commandId: 'circle', values: { center: { x: 0, y: 0 }, radius: 5 },
    });
  });

  it('parses relative polar coordinates in degrees', () => {
    const first = advanceAquaCadCommand(beginAquaCadCommand('LINE'), '0,0');
    if (first.status !== 'prompt') throw new Error('Expected next-point prompt');
    const next = advanceAquaCadCommand(first.session, '@10<90');
    if (next.status !== 'prompt') throw new Error('Expected repeatable line prompt');
    expect(next.session.values.next).toEqual([{ x: expect.closeTo(0), y: expect.closeTo(10) }]);
  });

  it('validates positive dimensions and integer counts', () => {
    const circle=beginAquaCadCommand('CIRCLE');
    const center=advanceAquaCadCommand(circle,'0,0');
    if(center.status!=='prompt') throw new Error('Expected radius prompt');
    expect(advanceAquaCadCommand(center.session,'0')).toMatchObject({status:'error'});
    const array=beginAquaCadCommand('ARRAY');
    const selection=advanceAquaCadCommand(array,'entity-1');
    if(selection.status!=='prompt') throw new Error('Expected rows prompt');
    expect(advanceAquaCadCommand(selection.session,'2.5')).toMatchObject({status:'error'});
  });

  it('runs OFFSET, POLARARRAY and PATHARRAY through staged prompts',()=>{
    let offset=beginAquaCadCommand('OFFSET');
    let step=advanceAquaCadCommand(offset,'2');
    if(step.status!=='prompt') throw new Error('Expected OFFSET entity selection prompt');
    step=advanceAquaCadCommand(step.session,'line-1');
    if(step.status!=='prompt') throw new Error('Expected OFFSET side-point prompt');
    const offsetDone=advanceAquaCadCommand(step.session,'5,4');
    expect(offsetDone).toMatchObject({status:'complete',commandId:'offset',values:{distance:2,entity:['line-1'],side:{x:5,y:4}}});

    let polar=beginAquaCadCommand('POLARARRAY');
    step=advanceAquaCadCommand(polar,'source-1');
    if(step.status!=='prompt') throw new Error('Expected POLARARRAY centre prompt');
    step=advanceAquaCadCommand(step.session,'0,0');
    if(step.status!=='prompt') throw new Error('Expected POLARARRAY count prompt');
    step=advanceAquaCadCommand(step.session,'6');
    if(step.status!=='prompt') throw new Error('Expected POLARARRAY angle prompt');
    expect(advanceAquaCadCommand(step.session,'360')).toMatchObject({status:'complete',commandId:'polararray',values:{selection:['source-1'],center:{x:0,y:0},count:6,angle:360}});

    let path=beginAquaCadCommand('PATHARRAY');
    step=advanceAquaCadCommand(path,'source-1,path-1');
    if(step.status!=='prompt') throw new Error('Expected PATHARRAY path ID prompt');
    step=advanceAquaCadCommand(step.session,'path-1');
    if(step.status!=='prompt') throw new Error('Expected PATHARRAY count prompt');
    step=advanceAquaCadCommand(step.session,'4');
    if(step.status!=='prompt') throw new Error('Expected PATHARRAY alignment prompt');
    expect(advanceAquaCadCommand(step.session,'YES')).toMatchObject({status:'complete',commandId:'patharray',values:{selection:['source-1','path-1'],path:['path-1'],count:4,align:'YES'}});
  });

  it('stages TRIM and EXTEND boundary and target selections',()=>{
    let trim=beginAquaCadCommand('TRIM');
    let step=advanceAquaCadCommand(trim,'boundary-1');
    if(step.status!=='prompt') throw new Error('Expected TRIM target selection prompt');
    step=advanceAquaCadCommand(step.session,'target-1');
    if(step.status!=='prompt') throw new Error('Expected TRIM pick-point prompt');
    expect(advanceAquaCadCommand(step.session,'4,0')).toMatchObject({status:'complete',commandId:'trim',values:{cutters:['boundary-1'],targets:['target-1'],pick:{x:4,y:0}}});

    let extend=beginAquaCadCommand('EXTEND');
    step=advanceAquaCadCommand(extend,'boundary-1');
    if(step.status!=='prompt') throw new Error('Expected EXTEND target selection prompt');
    expect(advanceAquaCadCommand(step.session,'target-1')).toMatchObject({status:'complete',commandId:'extend',values:{boundaries:['boundary-1'],targets:['target-1']}});
  });

  it('stages FILLET and CHAMFER as one-polyline corner edits',()=>{
    let fillet=beginAquaCadCommand('FILLET');
    let step=advanceAquaCadCommand(fillet,'poly-1');
    if(step.status!=='prompt') throw new Error('Expected FILLET corner index prompt');
    step=advanceAquaCadCommand(step.session,'2');
    if(step.status!=='prompt') throw new Error('Expected FILLET radius prompt');
    expect(advanceAquaCadCommand(step.session,'0.5')).toMatchObject({status:'complete',commandId:'fillet',values:{selection:['poly-1'],cornerIndex:2,radius:0.5}});

    let chamfer=beginAquaCadCommand('CHAMFER');
    step=advanceAquaCadCommand(chamfer,'poly-1');
    if(step.status!=='prompt') throw new Error('Expected CHAMFER corner index prompt');
    step=advanceAquaCadCommand(step.session,'2');
    if(step.status!=='prompt') throw new Error('Expected CHAMFER distance prompt');
    expect(advanceAquaCadCommand(step.session,'0.25')).toMatchObject({status:'complete',commandId:'chamfer',values:{selection:['poly-1'],cornerIndex:2,distance:0.25}});
  });

  it('keeps CIRCLE 2P and 3P options in the active centre-point prompt', () => {
    for (const mode of ['2P', '3P'] as const) {
      let step = advanceAquaCadCommand(beginAquaCadCommand('CIRCLE'), mode);
      expect(step).toMatchObject({ status: 'prompt' });
      if (step.status !== 'prompt') throw new Error('Expected first circle construction point.');
      step = advanceAquaCadCommand(step.session, mode === '2P' ? '0,0' : '10,0');
      expect(step).toMatchObject({ status: 'prompt' });
      if (step.status !== 'prompt') throw new Error('Expected another circle construction point.');
      step = advanceAquaCadCommand(step.session, mode === '2P' ? '4,0' : '12,0');
      if (mode === '2P') {
        expect(step).toMatchObject({ status: 'complete', commandId: 'circle', values: { _circleMode: '2P' } });
      } else {
        expect(step).toMatchObject({ status: 'prompt' });
        if (step.status !== 'prompt') throw new Error('Expected third circle construction point.');
        step = advanceAquaCadCommand(step.session, '11,1');
        expect(step).toMatchObject({ status: 'complete', commandId: 'circle', values: { _circleMode: '3P' } });
      }
    }
  });

  it('resolves relative points from the previous 2-point circle diameter endpoint', () => {
    let step = advanceAquaCadCommand(beginAquaCadCommand('CIRCLE'), '2P');
    if (step.status !== 'prompt') throw new Error('Expected first 2P point prompt');
    step = advanceAquaCadCommand(step.session, '10,10');
    if (step.status !== 'prompt') throw new Error('Expected second 2P point prompt');
    expect(advanceAquaCadCommand(step.session, '@4,0')).toMatchObject({
      status: 'complete',
      commandId: 'circle',
      values: { _circleMode: '2P', _circlePoints: [{ x: 10, y: 10 }, { x: 14, y: 10 }] },
    });
  });

  it('resolves each relative point from the previous 3-point circle construction point', () => {
    let step = advanceAquaCadCommand(beginAquaCadCommand('CIRCLE'), '3P');
    if (step.status !== 'prompt') throw new Error('Expected first 3P point prompt');
    step = advanceAquaCadCommand(step.session, '10,0');
    if (step.status !== 'prompt') throw new Error('Expected second 3P point prompt');
    step = advanceAquaCadCommand(step.session, '@0,2');
    if (step.status !== 'prompt') throw new Error('Expected third 3P point prompt');
    expect(advanceAquaCadCommand(step.session, '@-2,-2')).toMatchObject({
      status: 'complete',
      commandId: 'circle',
      values: { _circleMode: '3P', _circlePoints: [{ x: 10, y: 0 }, { x: 10, y: 2 }, { x: 8, y: 0 }] },
    });
  });

  it('supports AutoCAD-style COPY Multiple and relative destination coordinates', () => {
    let step=advanceAquaCadCommand(beginAquaCadCommand('COPY'),'source-1');
    if(step.status!=='prompt')throw new Error('Expected COPY base-point prompt');
    step=advanceAquaCadCommand(step.session,'10,10');
    if(step.status!=='prompt')throw new Error('Expected COPY destination prompt');
    step=advanceAquaCadCommand(step.session,'M');
    expect(step).toMatchObject({status:'prompt',session:{values:{selection:['source-1'],base:{x:10,y:10},_copyMultiple:true}}});
    if(step.status!=='prompt')throw new Error('Expected multiple destination prompt');
    const placed=advanceAquaCadCommand(step.session,'@5,-2');
    expect(placed).toMatchObject({status:'complete',commandId:'copy',values:{target:{x:15,y:8},_copyMultiple:true}});
    expect(advanceAquaCadCommand(step.session,'ENTER')).toMatchObject({status:'complete',commandId:'copy',values:{_finishMultiple:true}});
  });

  it('resolves relative destination points from the command base point', () => {
    let step=advanceAquaCadCommand(beginAquaCadCommand('MOVE'),'source-1');
    if(step.status!=='prompt')throw new Error('Expected MOVE base-point prompt');
    step=advanceAquaCadCommand(step.session,'20,30');
    if(step.status!=='prompt')throw new Error('Expected MOVE target prompt');
    expect(advanceAquaCadCommand(step.session,'@4,6')).toMatchObject({status:'complete',commandId:'move',values:{target:{x:24,y:36}}});
  });

  it('closes a polyline with the C keyword without adding a string vertex', () => {
    let step=advanceAquaCadCommand(beginAquaCadCommand('PLINE'),'0,0');
    if(step.status!=='prompt')throw new Error('Expected PLINE vertex prompt');
    step=advanceAquaCadCommand(step.session,'10,0');
    if(step.status!=='prompt')throw new Error('Expected repeated PLINE vertex prompt');
    expect(advanceAquaCadCommand(step.session,'C')).toMatchObject({status:'complete',commandId:'polyline',values:{closed:true,vertex:[{x:10,y:0}]}})
  });

  it('cancels the active command without producing a drawing operation', () => {
    expect(advanceAquaCadCommand(beginAquaCadCommand('MOVE'),'ESC')).toEqual({status:'cancelled'});
  });
 it('accepts signed rectangle side distances so mouse-picked opposite corners preserve direction',()=>{
  let session=beginAquaCadCommand(resolveAquaCadCommand('rectangle')!);
  let result=advanceAquaCadCommand(session,'10,10');expect(result.status).toBe('prompt');
  if(result.status!=='prompt')return;session=result.session;
  result=advanceAquaCadCommand(session,'5');expect(result.status).toBe('prompt');
  if(result.status!=='prompt')return;session=result.session;
  result=advanceAquaCadCommand(session,'-4');expect(result.status).toBe('complete');
  if(result.status==='complete')expect(result.values.width).toBe(-4);
 });

  it('keeps PLINE ARC undo state aligned with vertices and bulges',()=>{
    let step=advanceAquaCadCommand(beginAquaCadCommand('PLINE'),'0,0');
    if(step.status!=='prompt')throw new Error('Expected PLINE vertex prompt');
    step=advanceAquaCadCommand(step.session,'10,0');
    if(step.status!=='prompt')throw new Error('Expected repeated PLINE vertex prompt');
    step=advanceAquaCadCommand(step.session,'A');
    if(step.status!=='prompt')throw new Error('Expected arc through-point prompt');
    step=advanceAquaCadCommand(step.session,'10,5');
    if(step.status!=='prompt')throw new Error('Expected arc endpoint prompt');
    step=advanceAquaCadCommand(step.session,'20,0');
    if(step.status!=='prompt')throw new Error('Expected PLINE continuation prompt');
    step=advanceAquaCadCommand(step.session,'U');
    if(step.status!=='prompt')throw new Error('Expected PLINE undo prompt');
    expect(step.session.values.vertex).toEqual([{x:10,y:0}]);
    expect(step.session.values._polylineBulges).toEqual([0]);
    step=advanceAquaCadCommand(step.session,'A');
    if(step.status!=='prompt')throw new Error('Expected arc through-point prompt');
    step=advanceAquaCadCommand(step.session,'UNDO');
    expect(step).toMatchObject({status:'prompt',session:{prompt:'Specify next vertex or [Arc/Close/Undo]'}});
    if(step.status==='prompt'){
      expect(step.session.values._polylineArcStage).toBeUndefined();
      expect(step.session.values._polylineArcThrough).toBeUndefined();
    }
  });

  it('supports PLINE ARC segments and preserves their circular bulge', () => {
    let step=advanceAquaCadCommand(beginAquaCadCommand('PLINE'),'0,0');
    if(step.status!=='prompt')throw new Error('Expected PLINE vertex prompt');
    step=advanceAquaCadCommand(step.session,'10,0');
    if(step.status!=='prompt')throw new Error('Expected repeated PLINE vertex prompt');
    step=advanceAquaCadCommand(step.session,'A');
    expect(step).toMatchObject({status:'prompt',session:{prompt:'Specify point on polyline arc'}});
    if(step.status!=='prompt')throw new Error('Expected arc through-point prompt');
    step=advanceAquaCadCommand(step.session,'10,5');
    if(step.status!=='prompt')throw new Error('Expected arc endpoint prompt');
    step=advanceAquaCadCommand(step.session,'20,0');
    expect(step.status).toBe('prompt');
    if(step.status!=='prompt')throw new Error('Expected PLINE to continue after arc segment');
    expect(step.session.values.vertex).toEqual([{x:10,y:0},{x:20,y:0}]);
    const bulges=step.session.values._polylineBulges;
    expect(Array.isArray(bulges)).toBe(true);
    if(Array.isArray(bulges)){
      expect(bulges).toHaveLength(2);
      expect(Number(bulges[1])).not.toBe(0);
    }
    expect(advanceAquaCadCommand(step.session,'ENTER')).toMatchObject({status:'complete',commandId:'polyline'});
  });

});
