/** A small JavaScript / TypeScript tokenizer for colouring code. It never fails: unknown text stays plain. */
export type TokenKind = 'comment' | 'string' | 'number' | 'keyword' | 'literal' | 'type' | 'function' | 'property' | 'punctuation' | 'plain';

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set(
  ('abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements ' +
    'import in instanceof interface keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield').split(' '),
);
const LITERALS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);
const PRIMITIVES = new Set(['string', 'number', 'boolean', 'object', 'symbol', 'bigint', 'unknown', 'never', 'any']);

// sticky, tried in this order at each position; quotes and regexes may not cross a line
const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y;
const STRING = /"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/y;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[dgimsuvy]*/y;
const NUMBER = /(?:0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/y;
const WORD = /[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/y;
const SPACE = /\s+/y;
const PUNCTUATION = /[{}()[\];,.<>+\-*/%=!&|^~?:@#]/y;

export function highlight(code: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  /** The last thing that was not space or a comment: decides whether "/" starts a regex. */
  let previous = '';

  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = at;
    const match = pattern.exec(code);
    if (!match) return null;
    at = pattern.lastIndex;
    return match[0];
  };
  const push = (kind: TokenKind, text: string): void => {
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += text;
    else tokens.push({ kind, text });
  };

  while (at < code.length) {
    let text: string | null;
    if ((text = take(SPACE))) {
      push('plain', text);
      continue;
    }
    if ((text = take(COMMENT))) {
      push('comment', text);
      continue;
    }
    const regexAllowed = previous === '' || /^(?:[(,=:[!&|?{};+\-*%~^]|return|typeof|case)$/.test(previous);
    if ((text = take(STRING)) || (regexAllowed && (text = take(REGEX)))) {
      push('string', text);
      previous = 'value';
      continue;
    }
    if ((text = take(NUMBER))) {
      push('number', text);
      previous = 'value';
      continue;
    }
    const start = at;
    if ((text = take(WORD))) {
      const after = code.slice(at, at + 40);
      const member = previous === '.';
      let kind: TokenKind = 'plain';
      if (!member && LITERALS.has(text)) kind = 'literal';
      else if (!member && KEYWORDS.has(text) && !/^\s*[:(]/.test(after.slice(0, /^(?:get|set|type|of|from|as)$/.test(text) ? 40 : 0))) kind = 'keyword';
      else if (/^\s*(?:<[\w, ]*>)?\(/.test(after)) kind = /^[A-Z]/.test(text) ? 'type' : 'function';
      else if (/^[A-Z][a-z]/.test(text) || (previous === ':' && PRIMITIVES.has(text))) kind = 'type';
      else if (member || (/^\s*:/.test(after) && /[{,]\s*$/.test(code.slice(Math.max(0, start - 40), start)))) kind = 'property';
      push(kind, text);
      previous = kind === 'keyword' ? text : 'value';
      continue;
    }
    text = take(PUNCTUATION);
    if (text) {
      push('punctuation', text);
      previous = text;
      continue;
    }
    push('plain', code[at]);
    at += 1;
  }
  return tokens;
}
