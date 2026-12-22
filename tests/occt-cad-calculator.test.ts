import { describe, expect, it } from 'vitest';
import { evaluateCadExpression } from '../occt-cad-calculator';

describe('OCCT command calculator',()=>{
  it('evaluates precedence, powers, constants and functions',()=>{
    expect(evaluateCadExpression('2+3*4')).toBe(14);
    expect(evaluateCadExpression('(2+3)^2')).toBe(25);
    expect(evaluateCadExpression('sqrt(9)+sin(pi/2)')).toBeCloseTo(4);
    expect(evaluateCadExpression('max(2,5,3)')).toBe(5);
  });
  it('rejects invalid syntax, unknown functions and division by zero',()=>{
    expect(()=>evaluateCadExpression('2+')).toThrow();
    expect(()=>evaluateCadExpression('window.alert(1)')).toThrow();
    expect(()=>evaluateCadExpression('4/0')).toThrow(/zero/);
  });
});
