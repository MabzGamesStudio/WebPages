import { describe, expect, it } from 'vitest';
import { analyzeCodebase } from '../analysis/jsAnalyzer';
import { validateProject } from '../model/validation';
import { expectInsertable } from '../testing/presetChecks';
import { buildCodeGraph } from './graphBuilder';
import { highlight } from './highlight';

const files = Object.entries({
  'server/index.js': `import express from 'express';
import { router } from './todos.js';
const app = express();
app.use('/api/todos', router);
app.get('/api/health', (req, res) => res.json({ ok: true }));
process.on('SIGINT', stop);
function stop() {}
app.listen(3000);
`,
  'server/todos.js': `import { Router } from 'express';
export const router = Router();
export const cache = new Map();
function list(req, res) { res.json([]); }
router.get('/', list);
router.delete('/:id', (req, res) => remove(req.params.id));
function remove(id) { cache.delete(id); }
`,
  'web/api.ts': `export interface Todo { id: string; owner: User }
export interface User { name: string }
export enum State { Open, Done }
const BASE = '/api';
export const loadTodos = () => fetch(\`\${BASE}/todos\`);
export function removeTodo(id: string) { return fetch(\`/api/todos/\${id}\`, { method: 'DELETE' }); }
export function orphan() { return axios.post('/api/nothing', {}); }
`,
  'web/App.jsx': `import { loadTodos, removeTodo } from './api';
export function App({ onClose }) {
  useEffect(() => { loadTodos(); }, []);
  setInterval(loadTodos, 5000);
  window.addEventListener('keydown', handleKey);
  return <div><button onClick={() => removeTodo(1)}>x</button><Modal onClose={onClose} /></div>;
}
function handleKey() {}
`,
}).map(([path, source]) => ({ path, source }));

const model = analyzeCodebase(files);
const where = (facet: string) => model.sites.filter((s) => s.facets.includes(facet as never));
const handlers = (name: string) => model.sites.find((s) => s.name === name)!.handlers.map((h) => h.split('#')[1]);

describe('what the overviews list', () => {
  it('finds data structures and how they relate', () => {
    expect(model.structures.map((s) => `${s.kind} ${s.name}`).sort()).toEqual(['collection cache', 'enum State', 'interface Todo', 'interface User']);
    const todo = model.structures.find((s) => s.name === 'Todo')!;
    expect(todo.relations.map((r) => model.structures[r.to].name)).toEqual(['User']);
  });

  it('finds routes, with mount prefixes, and requests', () => {
    const api = where('api').map((s) => `${s.api!.side} ${s.api!.method} ${s.api!.path}`);
    expect(api).toEqual(
      expect.arrayContaining(['server GET /api/health', 'server GET /api/todos', 'server DELETE /api/todos/*', 'client GET /api/todos', 'client DELETE /api/todos/*', 'client POST /api/nothing']),
    );
    expect(api).toHaveLength(6);
  });

  it('finds triggers and interactions with what they run', () => {
    expect(where('ui').map((s) => s.name).sort()).toEqual(['keydown on window', 'onClick <button>', 'onClose <Modal>']);
    expect(handlers('onClick <button>')).toEqual(['removeTodo']);
    expect(handlers('useEffect: on mount')).toEqual(['loadTodos']);
    expect(handlers('setInterval 5000 ms')).toEqual(['loadTodos']);
    expect(handlers('SIGINT on process')).toEqual(['stop']);
    expect(handlers('DELETE /api/todos/*')).toEqual(['remove']);
  });

  it('adds four graphs at the top level', () => {
    const graph = buildCodeGraph(files, model, { variables: true, nested: true, packages: false, external: true, overviews: true }, { x: 0, y: 0 });
    const facets = graph.nodes.filter((n) => n.tags.includes('facet'));
    expect(facets.map((n) => n.name)).toEqual(['Data structures · 4', 'APIs · 4', expect.stringContaining('Function triggers'), 'User interactions · 3']);
    const apis = graph.subgraphs.find((s) => s.name === 'APIs')!;
    expect(apis.nodes.map((n) => n.name)).toEqual(expect.arrayContaining(['GET /api/todos', 'DELETE /api/todos/*', 'POST /api/nothing']));
    expect(validateProject(expectInsertable(graph))).toEqual([]);
  });
});

describe('highlight', () => {
  it('colours words without changing the text', () => {
    const code = "// note\nconst x = fetch('/a'); if (x > 1.5) return /ab+/g; const s = `t ${x}`;";
    const tokens = highlight(code);
    expect(tokens.map((t) => t.text).join('')).toBe(code);
    const of = (text: string) => tokens.find((t) => t.text.trim() === text)?.kind;
    expect([of('// note'), of('const'), of('fetch'), of("'/a'"), of('1.5'), of('/ab+/g')]).toEqual(['comment', 'keyword', 'function', 'string', 'number', 'string']);
  });
});
