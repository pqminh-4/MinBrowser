/**
 * Zero-eval Omnibox Smart Evaluator (Edge / Chrome style instant answers):
 * - Arithmetic expressions: `245 * 18`, `(120 + 45) / 3`, `2^16`, `sqrt(144)`, `15% of 480`
 * - Unit conversions: `10 km to mi`, `32 c to f`, `75 kg to lb`, `512 mb to gb`
 * - Color previews & conversions: `#7da6b8`, `rgb(125, 166, 184)`
 */

export interface SmartEvalResult {
  kind: 'calc' | 'unit' | 'color';
  title: string;
  subtitle: string;
  copyValue: string;
  swatchColor?: string;
}

// ---------------- Color Evaluator ----------------
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

function tryEvalColor(raw: string): SmartEvalResult | null {
  const hexMatch = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(raw);
  if (hexMatch) {
    const hex = hexMatch[1].length === 3
      ? hexMatch[1].split('').map((c) => c + c).join('')
      : hexMatch[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const [h, s, l] = rgbToHsl(r, g, b);
    const normHex = `#${hex.toUpperCase()}`;
    return {
      kind: 'color',
      title: `${normHex}  ·  rgb(${r}, ${g}, ${b})`,
      subtitle: `hsl(${h}°, ${s}%, ${l}%)`,
      copyValue: normHex,
      swatchColor: normHex,
    };
  }

  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(raw);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r > 255 || g > 255 || b > 255) return null;
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    const [h, s, l] = rgbToHsl(r, g, b);
    return {
      kind: 'color',
      title: `${hex}  ·  rgb(${r}, ${g}, ${b})`,
      subtitle: `hsl(${h}°, ${s}%, ${l}%)`,
      copyValue: hex,
      swatchColor: hex,
    };
  }

  return null;
}

// ---------------- Unit Converter ----------------
interface UnitDef {
  category: 'length' | 'weight' | 'data' | 'time' | 'speed';
  toBase: number;
  label: string;
}

const UNITS: Record<string, UnitDef> = {
  // Length (base: meter)
  mm: { category: 'length', toBase: 0.001, label: 'mm' },
  cm: { category: 'length', toBase: 0.01, label: 'cm' },
  m: { category: 'length', toBase: 1, label: 'm' },
  km: { category: 'length', toBase: 1000, label: 'km' },
  in: { category: 'length', toBase: 0.0254, label: 'in' },
  inch: { category: 'length', toBase: 0.0254, label: 'in' },
  inches: { category: 'length', toBase: 0.0254, label: 'in' },
  ft: { category: 'length', toBase: 0.3048, label: 'ft' },
  feet: { category: 'length', toBase: 0.3048, label: 'ft' },
  yd: { category: 'length', toBase: 0.9144, label: 'yd' },
  mi: { category: 'length', toBase: 1609.344, label: 'mi' },
  mile: { category: 'length', toBase: 1609.344, label: 'mi' },
  miles: { category: 'length', toBase: 1609.344, label: 'mi' },

  // Weight (base: gram)
  mg: { category: 'weight', toBase: 0.001, label: 'mg' },
  g: { category: 'weight', toBase: 1, label: 'g' },
  kg: { category: 'weight', toBase: 1000, label: 'kg' },
  oz: { category: 'weight', toBase: 28.349523125, label: 'oz' },
  lb: { category: 'weight', toBase: 453.59237, label: 'lb' },
  lbs: { category: 'weight', toBase: 453.59237, label: 'lb' },

  // Data (base: byte, binary IEC / common OS display)
  b: { category: 'data', toBase: 1, label: 'B' },
  kb: { category: 'data', toBase: 1024, label: 'KB' },
  mb: { category: 'data', toBase: 1024 ** 2, label: 'MB' },
  gb: { category: 'data', toBase: 1024 ** 3, label: 'GB' },
  tb: { category: 'data', toBase: 1024 ** 4, label: 'TB' },

  // Time (base: second)
  s: { category: 'time', toBase: 1, label: 's' },
  sec: { category: 'time', toBase: 1, label: 's' },
  min: { category: 'time', toBase: 60, label: 'min' },
  h: { category: 'time', toBase: 3600, label: 'h' },
  hr: { category: 'time', toBase: 3600, label: 'h' },
  day: { category: 'time', toBase: 86400, label: 'd' },
  days: { category: 'time', toBase: 86400, label: 'd' },

  // Speed (base: m/s)
  kmh: { category: 'speed', toBase: 1 / 3.6, label: 'km/h' },
  'km/h': { category: 'speed', toBase: 1 / 3.6, label: 'km/h' },
  mph: { category: 'speed', toBase: 0.44704, label: 'mph' },
  'm/s': { category: 'speed', toBase: 1, label: 'm/s' },
};

function formatSmartNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) >= 1e12 || (Math.abs(n) > 0 && Math.abs(n) < 1e-6)) {
    return n.toExponential(4);
  }
  const rounded = Math.round(n * 1e6) / 1e6;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function tryEvalUnit(raw: string): SmartEvalResult | null {
  const m = /^(-?\d+(?:\.\d+)?)\s*([a-zA-Z°/]+)\s+(?:to|in|->|=|sang)\s+([a-zA-Z°/]+)$/i.exec(raw);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  const fromKey = m[2].toLowerCase().replace(/^°/, '');
  const toKey = m[3].toLowerCase().replace(/^°/, '');

  // Temperature special cases
  const tempNorm = (u: string) =>
    u === 'c' || u === 'celsius' ? 'C' : u === 'f' || u === 'fahrenheit' ? 'F' : u === 'k' || u === 'kelvin' ? 'K' : null;
  const tFrom = tempNorm(fromKey);
  const tTo = tempNorm(toKey);
  if (tFrom && tTo && tFrom !== tTo) {
    let celsius = value;
    if (tFrom === 'F') celsius = ((value - 32) * 5) / 9;
    else if (tFrom === 'K') celsius = value - 273.15;
    let out = celsius;
    if (tTo === 'F') out = (celsius * 9) / 5 + 32;
    else if (tTo === 'K') out = celsius + 273.15;
    const formatted = `${formatSmartNumber(out)} °${tTo}`;
    return {
      kind: 'unit',
      title: `= ${formatted}`,
      subtitle: `${m[1]} °${tFrom} → °${tTo}`,
      copyValue: formatSmartNumber(out),
    };
  }

  const fromUnit = UNITS[fromKey];
  const toUnit = UNITS[toKey];
  if (!fromUnit || !toUnit || fromUnit.category !== toUnit.category || fromUnit.label === toUnit.label) {
    return null;
  }

  const converted = (value * fromUnit.toBase) / toUnit.toBase;
  const numStr = formatSmartNumber(converted);
  return {
    kind: 'unit',
    title: `= ${numStr} ${toUnit.label}`,
    subtitle: `${m[1]} ${fromUnit.label} → ${toUnit.label}`,
    copyValue: numStr,
  };
}

// ---------------- Safe Recursive-Descent Math Parser ----------------
type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string };

function tokenizeMath(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let start = i;
      let dots = 0;
      while (i < input.length && /[\d.]/.test(input[i])) {
        if (input[i] === '.') dots++;
        i++;
      }
      if (dots > 1) return null;
      const num = Number(input.slice(start, i));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z]/.test(input[i])) i++;
      tokens.push({ type: 'ident', value: input.slice(start, i).toLowerCase() });
      continue;
    }
    if ('+-*/^%()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

function tryEvalMath(raw: string): SmartEvalResult | null {
  // Handle "15% of 480"
  const pctMatch = /^(-?\d+(?:\.\d+)?)\s*%\s+(?:of|của)\s+(-?\d+(?:\.\d+)?)$/i.exec(raw);
  if (pctMatch) {
    const res = (Number(pctMatch[1]) / 100) * Number(pctMatch[2]);
    if (!Number.isFinite(res)) return null;
    const formatted = formatSmartNumber(res);
    return { kind: 'calc', title: `= ${formatted}`, subtitle: raw, copyValue: formatted };
  }

  // Must contain at least one math operator or function (don't trigger on plain numbers like "2026" or IP addresses)
  if (!/[+\-*/^%()]|\b(sqrt|abs|sin|cos|tan|log|ln)\b/i.test(raw)) return null;
  // Reject IP-like or domain-like inputs
  if (/^\d+\.\d+\.\d+/.test(raw) || raw.includes('://')) return null;

  const normalized = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '');
  const tokens = tokenizeMath(normalized);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/' || peek()!.value === '%')) {
      const op = consume().value;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('div0');
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek()!.value === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('eof');
    if (tok.type === 'num') {
      consume();
      // Support postfix percent e.g. 50%
      if (peek()?.type === 'op' && peek()!.value === '%' && (!tokens[pos + 1] || tokens[pos + 1].type === 'op')) {
        consume();
        return tok.value / 100;
      }
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (tok.value === 'pi') return Math.PI;
      if (tok.value === 'e') return Math.E;
      if (peek()?.type === 'op' && peek()!.value === '(') {
        consume();
        const arg = parseExpr();
        if (peek()?.type !== 'op' || peek()!.value !== ')') throw new Error('paren');
        consume();
        switch (tok.value) {
          case 'sqrt': return Math.sqrt(arg);
          case 'abs': return Math.abs(arg);
          case 'sin': return Math.sin(arg);
          case 'cos': return Math.cos(arg);
          case 'tan': return Math.tan(arg);
          case 'log': return Math.log10(arg);
          case 'ln': return Math.log(arg);
          default: throw new Error('fn');
        }
      }
      throw new Error('ident');
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpr();
      if (peek()?.type !== 'op' || peek()!.value !== ')') throw new Error('paren');
      consume();
      return val;
    }
    throw new Error('unexpected');
  };

  try {
    const result = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    const formatted = formatSmartNumber(result);
    if (!formatted) return null;
    return {
      kind: 'calc',
      title: `= ${formatted}`,
      subtitle: raw,
      copyValue: formatted,
    };
  } catch {
    return null;
  }
}

export function evaluateOmniboxSmartQuery(rawInput: string): SmartEvalResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 120) return null;
  return tryEvalColor(trimmed) ?? tryEvalUnit(trimmed) ?? tryEvalMath(trimmed);
}
