/**
 * Models write maths in several styles. This converts \( \), \[ \] and $...$ into the $$ form
 * that remark-math reads, leaving code untouched. Plain dollar amounts ("$5 and $10") are not
 * treated as maths: an opening $ must not be followed by a space, and a closing $ must not
 * follow a space or precede a digit.
 */
export function prepareMath(text: string): string {
  if (!text.includes('$') && !text.includes('\\')) return text;
  return text
    .split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 ? part : convert(part)))
    .join('');
}

function convert(t: string): string {
  return t
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `\n\n$$\n${m.trim()}\n$$\n\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$$${m.trim()}$$`)
    .replace(/(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![\d$])/g, (_, m: string) => `$$${m}$$`);
}
