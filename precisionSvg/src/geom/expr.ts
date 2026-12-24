/** Small safe expression compiler: "100/3", "2pi*r", "sin(t)^2", "sqrt(2)*40". No eval. */
export type Scope = Record<string, number>;
type Node = (s: Scope) => number;

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log10, log2: Math.log2, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sign: Math.sign, min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot,
  sind: (d) => Math.sin((d * Math.PI) / 180), cosd: (d) => Math.cos((d * Math.PI) / 180), tand: (d) => Math.tan((d * Math.PI) / 180),
};
const CONSTS: Scope = { pi: Math.PI, tau: Math.PI * 2, e: Math.E, phi: (1 + Math.sqrt(5)) / 2 };

export function compile(src: string, vars: string[] = []): Node {
  const tokens = src.toLowerCase().match(/(\d+\.?\d*(e[+-]?\d+)?|\.\d+(e[+-]?\d+)?|[a-z_][a-z0-9_]*|\S)/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const take = (t?: string) => {
    if (t && tokens[i] !== t) throw new Error(`Expected "${t}"`);
    return tokens[i++];
  };

  const sum = (): Node => {
    let left = term();
    while (peek() === '+' || peek() === '-') {
      const op = take(), a = left, b = term();
      left = op === '+' ? (s) => a(s) + b(s) : (s) => a(s) - b(s);
    }
    return left;
  };
  const term = (): Node => {
    let left = unary();
    for (;;) {
      const t = peek(), a = left;
      if (t === '*' || t === '/' || t === '%') {
        take();
        const b = unary();
        left = t === '*' ? (s) => a(s) * b(s) : t === '/' ? (s) => a(s) / b(s) : (s) => a(s) % b(s);
      } else if (t !== undefined && /^[a-z_(]/.test(t)) {
        const b = power(); // implicit multiplication: 2pi, 3(x+1)
        left = (s) => a(s) * b(s);
      } else return left;
    }
  };
  const unary = (): Node => {
    if (peek() === '-') { take(); const a = unary(); return (s) => -a(s); }
    if (peek() === '+') { take(); return unary(); }
    return power();
  };
  const power = (): Node => {
    const base = atom();
    if (peek() !== '^') return base;
    take();
    const exp = unary();
    return (s) => Math.pow(base(s), exp(s));
  };
  const atom = (): Node => {
    const t = take();
    if (t === undefined) throw new Error('Unexpected end of expression');
    if (t === '(') { const a = sum(); take(')'); return a; }
    if (/^[\d.]/.test(t)) {
      const n = Number(t);
      if (!Number.isFinite(n)) throw new Error(`Bad number "${t}"`);
      return () => n;
    }
    if (Object.hasOwn(FUNCS, t)) {
      take('(');
      const args = [sum()];
      while (peek() === ',') { take(); args.push(sum()); }
      take(')');
      return (s) => FUNCS[t](...args.map((a) => a(s)));
    }
    if (vars.includes(t)) return (s) => s[t];
    if (Object.hasOwn(CONSTS, t)) return () => CONSTS[t];
    throw new Error(`Unknown name "${t}"`);
  };

  const root = sum();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i]}"`);
  return root;
}

export function evaluate(src: string): number | null {
  try {
    const n = compile(src)({});
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
