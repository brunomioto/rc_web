import { describe, expect, it } from 'vitest';
import { compileFormula, rToJs } from '../src/engine/formula';
import { checkDerived } from '../src/ui/steps-geo';

describe('checkDerived', () => {
  it('accepts valid lines, comments and chained names', () => {
    expect(checkDerived('hsi = exp(-rc_upland / 50000)\n# note\nwul <- hsi * length', ['rc_upland', 'length'])).toBeNull();
  });
  it('rejects a line that is not name = expression', () => {
    expect(checkDerived('length * 2', ['length'])).toMatch(/write it as name = expression/);
  });
  it('rejects invalid syntax', () => {
    expect(checkDerived('a = (1 +', ['length'])).toMatch(/not valid/);
  });
  it('names a column that does not exist, only when the columns are known', () => {
    expect(checkDerived('a = lenght * 2', ['length'])).toMatch(/lenght is not defined/);
    expect(checkDerived('a = lenght * 2', null)).toBeNull();
  });
  it('rejects JavaScript and unknown functions', () => {
    expect(checkDerived('a = Math.exp(length)', ['length'])).toMatch(/not valid/);
    expect(checkDerived('a = alert(1)', ['length'])).toMatch(/unknown function alert/);
  });
});

describe('R formulas', () => {
  const ev = (src: string, names: string[] = [], vals: number[] = []) => compileFormula(src, names)(...vals);
  it('follows R precedence for ^ and unary minus', () => {
    expect(ev('-2^2')).toBe(-4);
    expect(ev('2^3^2')).toBe(512);
    expect(ev('2^-1')).toBe(0.5);
  });
  it('has R functions, constants and %%', () => {
    expect(ev('log(8, 2)')).toBeCloseTo(3, 12);
    expect(ev('ifelse(x > 1, 10, 20)', ['x'], [2])).toBe(10);
    expect(ev('-5 %% 3')).toBe(1);
    expect(ev('round(2.5)')).toBe(2);
    expect(ev('pi')).toBe(Math.PI);
    expect(ev('TRUE + TRUE')).toBe(2);
    expect(ev('x == 1 & y != 2', ['x', 'y'], [1, 3])).toBe(1);
  });
  it('rejects a single = inside an expression', () => {
    expect(() => rToJs('a = 1')).toThrow(/unexpected/);
  });
});
