import {describe,expect,it} from 'vitest';
import {calculateDraftArea,calculateDraftLength,measureDraftPoints} from '../occt-cad-inquiry';

describe('AquaCAD inquiry calculations',()=>{
  it('measures distance, axis offsets and angle in drawing units',()=>{
    expect(measureDraftPoints({x:0,y:0},{x:3,y:4})).toEqual({distance:5,deltaX:3,deltaY:4,angleDegrees:Math.atan2(4,3)*180/Math.PI});
  });
  it('calculates circle and rectangle areas',()=>{
    expect(calculateDraftArea({id:'c',type:'circle',points:[{x:0,y:0}],radius:2,layer:'0'})).toBeCloseTo(Math.PI*4);
    expect(calculateDraftArea({id:'r',type:'rect',points:[{x:1,y:2},{x:5,y:7}],layer:'0'})).toBe(20);
  });
  it('calculates a closed polyline area and includes its closing edge in length',()=>{
    const triangle={id:'p',type:'polyline' as const,points:[{x:0,y:0},{x:3,y:0},{x:3,y:4}],layer:'0',closed:true};
    expect(calculateDraftArea(triangle)).toBe(6);
    expect(calculateDraftLength(triangle)).toBe(12);
  });
  it('includes circular bulge segments in closed area and length calculations',()=>{
    const semicircle={id:'arc',type:'polyline' as const,points:[{x:-1,y:0},{x:1,y:0}],bulges:[1,0],layer:'0',closed:true};
    expect(calculateDraftArea(semicircle)).toBeCloseTo(Math.PI/2,8);
    expect(calculateDraftLength(semicircle)).toBeCloseTo(Math.PI+2,8);
  });

  it('rejects open boundaries for area and non-finite measurements',()=>{
    expect(calculateDraftArea({id:'p',type:'polyline',points:[{x:0,y:0},{x:1,y:0}],layer:'0'})).toBeNull();
    expect(()=>measureDraftPoints({x:0,y:0},{x:Infinity,y:1})).toThrow(/finite/);
  });
});
