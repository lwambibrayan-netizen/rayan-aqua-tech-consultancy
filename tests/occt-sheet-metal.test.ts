import { describe, expect, it } from 'vitest';
import { calculateSheetMetalBendAllowance } from '../occt-sheet-metal';

describe('OCCT sheet-metal engineering calculations',()=>{
  it('calculates bend allowance from inside radius, thickness, K-factor and angle',()=>{
    expect(calculateSheetMetalBendAllowance(0.002,0.002,90,0.42)).toBeCloseTo(Math.PI/2*(0.002+0.42*0.002),10);
    expect(calculateSheetMetalBendAllowance(0.003,0.004,180,0.5)).toBeCloseTo(Math.PI*(0.004+0.0015),10);
  });
  it('rejects invalid sheet-metal dimensions and bend factors',()=>{
    expect(()=>calculateSheetMetalBendAllowance(0,0.002,90,0.42)).toThrow(/thickness/);
    expect(()=>calculateSheetMetalBendAllowance(0.002,-0.001,90,0.42)).toThrow(/radius/);
    expect(()=>calculateSheetMetalBendAllowance(0.002,0.002,181,0.42)).toThrow(/angle/);
    expect(()=>calculateSheetMetalBendAllowance(0.002,0.002,90,1.1)).toThrow(/K-factor/);
  });
});
