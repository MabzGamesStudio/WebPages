import { describe, expect, it } from 'vitest';
import { analyzeCodebase } from '../analysis/jsAnalyzer';
import { addMany, addSubgraphs, addNode } from '../model/mutations';
import { NodeLimitError } from '../model/errors';
import { createNode } from '../model/factories';
import { SAMPLE_CODEBASE } from '../presets/sampleCodebase';
import { createHarness } from '../testing/harness';
import { expectInsertable } from '../testing/presetChecks';
import { validateProject } from '../model/validation';
import { codeRefOf, dependencyLayers, indexCodebase } from './dependencies';
import { buildCodeGraph } from './graphBuilder';

const options = { variables: true, nested: true, packages: false, external: true, overviews: false };
const build = (files = SAMPLE_CODEBASE) => buildCodeGraph(files, analyzeCodebase(files), options, { x: 0, y: 0 });
const names = (nodes: Array<{ name: string }>) => nodes.map((n) => n.name).sort();

describe('buildCodeGraph', () => {
  const graph = build();
  const inside = (name: string) => graph.subgraphs.find((s) => s.name === name)!;

  it('starts with only the top level folders and files', () => {
    expect(names(graph.nodes)).toEqual(['data/', 'server.js', 'services/', 'utils/']);
    expect(graph.edges.length).toBeGreaterThan(0);
  });

  it('puts each file’s members in its own graph, with references to other files', () => {
    const service = inside('services/todoService.js');
    const own = service.nodes.filter((n) => !n.tags.includes('reference'));
    expect(names(own)).toEqual(['addTodo()', 'createTodo()', 'listTodos()', 'nextId']);
    const references = service.nodes.filter((n) => n.tags.includes('reference')).map((n) => codeRefOf(n)!.key);
    expect(references).toEqual(expect.arrayContaining(['symbol:data/store.js#save', 'symbol:utils/logger.js#log', 'symbol:server.js#handleAdd']));
    expect(inside('services').nodes.some((n) => n.name === 'todoService.js')).toBe(true);
  });

  it('inserts as one undoable step with valid nested views and no portals', () => {
    const project = expectInsertable(graph);
    expect(Object.keys(project.views).length).toBe(1 + graph.subgraphs.length);
    expect(validateProject(project)).toEqual([]);
  });

  it('follows dependencies layer by layer across files', () => {
    const project = expectInsertable(graph);
    const token = codeRefOf(graph.nodes[0])!.codebase;
    const index = indexCodebase(project, token);
    const direct = dependencyLayers(index, 'symbol:server.js#handleAdd', 1);
    expect(direct.layers).toEqual([['symbol:services/todoService.js#addTodo', 'symbol:utils/logger.js#log']]);
    expect(direct.more).toBe(true);
    const deep = dependencyLayers(index, 'symbol:server.js#handleAdd', 10);
    expect(deep.layers.flat()).toEqual(expect.arrayContaining(['symbol:data/store.js#save', 'symbol:data/store.js#memory', 'symbol:utils/logger.js#LEVEL']));
    expect(deep.more).toBe(false);
    // a folder depends on what its contents reach outside of it
    expect(dependencyLayers(index, 'dir:services', 1).layers[0]).toContain('symbol:data/store.js#load');
  });

  it('keeps the comments that belong to a function', () => {
    const load = inside('data/store.js').nodes.find((n) => n.name === 'load()')!;
    expect(load.data.find((e) => e.name === 'comments')).toMatchObject({ value: expect.stringContaining('Returns every saved to-do') });
  });
});

describe('the node limit', () => {
  it('refuses going over Max nodes and changes nothing', () => {
    const h = createHarness();
    h.run('Limit', (d) => void (d.settings.maxNodes = 5));
    const graph = build();
    expect(() => h.run('Add', (d) => {
      addMany(d, h.rootId, graph.nodes, graph.edges);
      addSubgraphs(d, h.rootId, graph.subgraphs);
    })).toThrow(NodeLimitError);
    expect(Object.keys(h.view().nodes)).toEqual([]);
    h.run('Fill', (d) => void (d.settings.maxNodes = 1));
    h.run('One', (d) => addNode(d, h.rootId, createNode({ x: 0, y: 0 })));
    expect(() => h.run('Two', (d) => addNode(d, h.rootId, createNode({ x: 0, y: 0 })))).toThrow('allows 1');
  });
});
