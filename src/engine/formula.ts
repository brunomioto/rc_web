// Derived-weight formulas in a small subset of R syntax, compiled to a JavaScript function.
// Only numbers, column names, the operators below and the functions in FNS are accepted,
// so a formula cannot run arbitrary code.
//
// Precedence follows R: ^ (right-associative, binds tighter than unary minus, so -2^2 = -4),
// unary + -, %%, * /, + -, comparisons, !, & &&, | ||.

/** Remainder with the sign of the divisor, as R's %%. */
const mod = (a: number, b: number) => a - b * Math.floor(a / b);

/** R's round: halves go to the even digit. */
function round(x: number, digits = 0): number {
  const m = 10 ** digits;
  const y = x * m;
  const r = Math.abs(y % 1) === 0.5 ? 2 * Math.round(y / 2) : Math.round(y);
  return r / m;
}

const FNS: Record<string, (...a: number[]) => number> = {
  exp: Math.exp,
  log: (x, base?: number) => (base === undefined ? Math.log(x) : Math.log(x) / Math.log(base)),
  log10: Math.log10,
  log2: Math.log2,
  log1p: Math.log1p,
  sqrt: Math.sqrt,
  abs: Math.abs,
  min: Math.min,
  max: Math.max,
  pmin: Math.min,
  pmax: Math.max,
  round,
  floor: Math.floor,
  ceiling: Math.ceil,
  trunc: Math.trunc,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  ifelse: (c, a, b) => (c ? a : b),
  'is.na': (x) => Number(Number.isNaN(x)),
  mod,
};

const CONSTS: Record<string, string> = { pi: String(Math.PI), TRUE: '1', FALSE: '0', T: '1', F: '0', Inf: 'Infinity', NA: 'NaN', NaN: 'NaN' };

/** Function names a formula may call, for help text. */
export const FORMULA_FUNCTIONS = Object.keys(FNS).filter((f) => f !== 'mod');

type Tok = { k: 'num' | 'id' | 'op'; v: string; at: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  const re = /\s+|#.*$|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_.]*)|(%%|&&|\|\||<=|>=|==|!=|[-+*/^()<>!&|,])/y;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`unexpected "${src[i]}" at character ${i + 1}`);
    if (m[1] !== undefined) toks.push({ k: 'num', v: m[1], at: i });
    else if (m[2] !== undefined) toks.push({ k: 'id', v: m[2], at: i });
    else if (m[3] !== undefined) toks.push({ k: 'op', v: m[3], at: i });
    i = re.lastIndex;
  }
  return toks;
}

/** Translates an R-style expression to JavaScript; functions are called as __f.name. */
export function rToJs(src: string): string {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (...ops: string[]) => peek()?.k === 'op' && ops.includes(peek().v);
  const expect = (op: string) => {
    if (!isOp(op)) throw new Error(peek() ? `expected "${op}" before "${peek().v}"` : `expected "${op}" at the end`);
    p++;
  };

  const or = (): string => {
    let a = and();
    while (isOp('|', '||')) { p++; a = `(!!${a} || !!${and()})`; }
    return a;
  };
  const and = (): string => {
    let a = not();
    while (isOp('&', '&&')) { p++; a = `(!!${a} && !!${not()})`; }
    return a;
  };
  const not = (): string => {
    if (isOp('!')) { p++; return `(!${not()})`; }
    return comp();
  };
  const comp = (): string => {
    const a = add();
    if (isOp('<', '>', '<=', '>=', '==', '!=')) {
      const op = toks[p++].v;
      return `(${a} ${op === '==' ? '===' : op === '!=' ? '!==' : op} ${add()})`;
    }
    return a;
  };
  const add = (): string => {
    let a = mul();
    while (isOp('+', '-')) { const op = toks[p++].v; a = `(${a} ${op} ${mul()})`; }
    return a;
  };
  const mul = (): string => {
    let a = unary();
    while (isOp('*', '/', '%%')) {
      const op = toks[p++].v;
      const b = unary();
      a = op === '%%' ? `__f.mod(${a}, ${b})` : `(${a} ${op} ${b})`;
    }
    return a;
  };
  const unary = (): string => {
    if (isOp('-', '+')) { const op = toks[p++].v; return `(${op}${unary()})`; }
    return pow();
  };
  const pow = (): string => {
    const a = primary();
    if (isOp('^')) { p++; return `(${a} ** ${unary()})`; }
    return a;
  };
  const primary = (): string => {
    const t = peek();
    if (!t) throw new Error('the expression ends too early');
    p++;
    if (t.k === 'num') return `(${Number(t.v)})`;
    if (t.k === 'id') {
      if (isOp('(')) {
        if (!Object.hasOwn(FNS, t.v) || t.v === 'mod') throw new Error(`unknown function ${t.v}()`);
        p++;
        const args: string[] = [];
        if (!isOp(')')) {
          args.push(or());
          while (isOp(',')) { p++; args.push(or()); }
        }
        expect(')');
        return `__f[${JSON.stringify(t.v)}](${args.join(', ')})`;
      }
      if (Object.hasOwn(CONSTS, t.v)) return `(${CONSTS[t.v]})`;
      if (t.v.includes('.')) throw new Error(`unknown name ${t.v}`);
      return t.v;
    }
    if (t.v === '(') { const e = or(); expect(')'); return `(${e})`; }
    throw new Error(`unexpected "${t.v}"`);
  };

  if (!toks.length) throw new Error('the expression is empty');
  const js = or();
  if (p < toks.length) throw new Error(`unexpected "${toks[p].v}" at character ${toks[p].at + 1}`);
  return js;
}

/** Compiles an R-style expression over the given column names. */
export function compileFormula(src: string, names: string[]): (...v: number[]) => number {
  const fn = new Function('__f', ...names, `return (${rToJs(src)});`) as (f: typeof FNS, ...v: number[]) => unknown;
  return (...v) => {
    const r = fn(FNS, ...v);
    return typeof r === 'number' ? r : Number(r);
  };
}

/** Splits a "name = expression" (or "name <- expression") line; null when it has another shape. */
export function splitFormulaLine(line: string): [string, string] | null {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*(?:<-|=)\s*(.+)$/.exec(line);
  return m ? [m[1], m[2]] : null;
}

/** The formula lines of a text box: trimmed, without blank and comment lines. */
export function formulaLines(code: string): string[] {
  return code.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
