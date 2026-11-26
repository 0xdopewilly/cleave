// A small syntax highlighter for the docs' three languages. It splits code into
// tokens with one sticky regex per language and returns [class, text] pairs.
// No dependencies; enough to make TypeScript, Compact and shell readable.

export type Lang = 'ts' | 'compact' | 'bash' | 'text' | 'json';
export type Tok = [cls: string, text: string];

const TS_KW = new Set(
  'import export from as const let var function return if else for of in while new await async type interface extends implements class throw try catch finally typeof keyof readonly true false null undefined void continue break default'.split(' '),
);
const COMPACT_KW = new Set(
  'pragma language_version import export ledger sealed witness circuit pure constructor const return if else for of assert disclose true false as struct enum module'.split(' '),
);
const COMPACT_TYPES = new Set(
  'Field Bytes Boolean Uint Vector Map Set Counter MerkleTree MerkleTreePath JubjubPoint JubjubScalar Opaque'.split(' '),
);
const BASH_CMDS = new Set('npm npx node cd git docker curl compact vite-node export'.split(' '));

function rx(lang: Lang): RegExp {
  switch (lang) {
    case 'bash':
      return /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(--?[A-Za-z][\w-]*)|(\b\d+\b)|([A-Za-z_][\w:.-]*)|(\s+)|([^\s])/y;
    case 'json':
      return /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?\b)|(\s+)|([^\s])/y;
    case 'text':
      return /([\s\S]+)/y;
    default:
      return /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b0x[0-9a-fA-F]+n?\b|\b\d[\d_]*n?\b)|([A-Za-z_$][\w$]*)|(\s+)|([^\s])/y;
  }
}

export function highlight(code: string, lang: Lang): Tok[] {
  if (lang === 'text') return [['', code]];
  const re = rx(lang);
  const out: Tok[] = [];
  let i = 0;
  let lineStart = true;
  const push = (cls: string, t: string) => {
    const last = out[out.length - 1];
    if (last && last[0] === cls) last[1] += t;
    else out.push([cls, t]);
  };
  while (i < code.length) {
    re.lastIndex = i;
    const m = re.exec(code);
    if (!m) {
      push('', code.slice(i));
      break;
    }
    const t = m[0];
    i = re.lastIndex;
    if (lang === 'json') {
      if (m[1]) push('hl-prop', t);
      else if (m[2]) push('hl-str', t);
      else if (m[3]) push('hl-kw', t);
      else if (m[4]) push('hl-num', t);
      else push('', t);
      continue;
    }
    if (lang === 'bash') {
      if (m[1]) push('hl-com', t);
      else if (m[2]) push('hl-str', t);
      else if (m[3]) push('hl-flag', t);
      else if (m[4]) push('hl-num', t);
      else if (m[5]) push(lineStart && BASH_CMDS.has(t) ? 'hl-fn' : '', t);
      else push('', t);
      if (m[6]) {
        if (t.includes('\n')) lineStart = true;
      } else lineStart = t === '&' || t === '|' || t === ';';
      continue;
    }
    if (m[1]) push('hl-com', t);
    else if (m[2]) push('hl-str', t);
    else if (m[3]) push('hl-num', t);
    else if (m[4]) {
      const kw = lang === 'compact' ? COMPACT_KW : TS_KW;
      if (kw.has(t)) push('hl-kw', t);
      else if ((lang === 'compact' && COMPACT_TYPES.has(t)) || /^[A-Z][A-Za-z0-9]*$/.test(t)) push('hl-type', t);
      else if (code[i] === '(' || (code[i] === '<' && lang === 'compact')) push('hl-fn', t);
      else push('', t);
    } else push('', t);
  }
  return out;
}
