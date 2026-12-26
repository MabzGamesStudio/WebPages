import { describe, expect, it } from 'vitest';
import { analyzeCodebase, type CodeModel } from './jsAnalyzer';

const links = (model: CodeModel): string[] => {
  const name = (key: string) => key.replace(/^symbol:[^#]*#/, '').replace(/^(file|package):/, '');
  return model.links.filter((l) => l.type !== 'defines').map((l) => `${name(l.from)} ${l.type} ${name(l.to)}`).sort();
};
const run = (files: Record<string, string>) => analyzeCodebase(Object.entries(files).map(([path, source]) => ({ path, source })));

describe('analyzeCodebase', () => {
  it('follows ES imports, re-exports and default exports', () => {
    const model = run({
      'a.js': "import make, { x as y } from './lib'; import * as u from './util.js'; export function go() { make(); u.help(); return y; }",
      'lib/index.js': "export { x } from './values'; export default function make() {}",
      'lib/values.js': 'export const x = 1;',
      'util.js': 'export const help = () => 2;',
    });
    expect(links(model)).toEqual(
      expect.arrayContaining(['go calls make', 'go calls help', 'go uses x', 'a.js imports lib/index.js', 'a.js imports util.js', 'lib/index.js imports lib/values.js']),
    );
  });

  it('understands CommonJS and lists packages', () => {
    const model = run({
      'main.js': "const fs = require('node:fs'); const { add } = require('./math'); const math = require('./math'); function f() { add(); math.sub(); fs.readFileSync(); }",
      'math.js': 'function add() {} const sub = () => {}; module.exports = { add, sub };',
    });
    expect(links(model)).toEqual(expect.arrayContaining(['f calls add', 'f calls sub', 'f calls node:fs', 'main.js imports node:fs', 'main.js imports math.js']));
    expect(model.packages.map((p) => p.name)).toEqual(['node:fs']);
  });

  it('does not report shadowed names', () => {
    const model = run({
      'a.js': 'const value = 1; function helper() {} function f(value) { const helper = () => value; return helper(); } function g() { for (const value of []) value; try {} catch (helper) { helper; } }',
    });
    expect(links(model).filter((l) => l.includes(' value') || l === 'f calls helper')).toEqual([]);
  });

  it('records nested functions, classes, JSX and top-level calls', () => {
    const model = run({
      'a.jsx': 'class Base {} class View extends Base {} function Item() { return <li/>; } function List() { function row() { return <Item/>; } return row(); } List();',
    });
    expect(links(model)).toEqual(expect.arrayContaining(['View extends Base', 'List.row calls Item', 'List calls List.row', 'a.jsx calls List']));
    expect(model.symbols.find((s) => s.name === 'row')?.parent).toContain('#List');
  });

  it('reports a file it cannot parse and still analyzes the rest', () => {
    const model = run({ 'bad.js': 'const = ;;; }{', 'ok.js': 'export function fine() {}' });
    expect(model.files[0].error).not.toBeNull();
    expect(model.symbols.map((s) => s.name)).toContain('fine');
  });

  it('reads TypeScript and ignores types', () => {
    const model = run({ 'a.ts': 'interface T { a: number } const k: number = 1; export function f(x: T): T { return x as T ?? k; }' });
    expect(links(model)).toEqual(['f uses k']);
  });
});
