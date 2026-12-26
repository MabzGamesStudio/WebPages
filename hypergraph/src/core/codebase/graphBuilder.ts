/**
 * Lays an analyzed codebase out as nested graphs: the chosen folder's folders and files; inside a
 * folder, its folders and files; inside a file, its functions, classes and variables; inside a
 * function, its nested functions. Every graph also shows what reaches outside of it, as "reference"
 * nodes joined by edges. Pure.
 */
import type { ButtonCommand, ButtonConfig, DataEntry, GraphEdge, GraphNode, NodeShape, PresetSubgraph, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import type { CodeModel, CodeSymbol, LinkType, SourceFile } from '../analysis/jsAnalyzer';
import { DEFAULT_TEXT_STYLE } from '../appearance/defaults';
import { centeredPositions, presetEdge, presetNode } from '../presets/presetHelpers';
import { CODE_REF, type CodeKind } from './dependencies';
import { buildOverviews } from './overviews';
import { dirKey, isWithin, kindOfKey, moduleKey, pathOfKey } from './keys';

export interface GraphOptions {
  variables: boolean;
  nested: boolean;
  packages: boolean;
  /** Show references to things outside each graph. */
  external: boolean;
  /** Extra top level graphs: data structures, APIs, triggers, user interactions. */
  overviews: boolean;
}

export interface CodeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  subgraphs: PresetSubgraph[];
}

/** Something that gets a node of its own in its parent's graph. */
export interface Item {
  key: string;
  kind: CodeKind;
  name: string;
  /** '' is the chosen folder. */
  parent: string;
  line?: number;
  code?: string;
  comments?: string;
  error?: string;
  exported?: boolean;
}

const LOOK: Record<CodeKind, { shape: NodeShape; color: string }> = {
  dir: { shape: 'roundRect', color: '#92600a' },
  file: { shape: 'rect', color: '#0f766e' },
  module: { shape: 'rect', color: '#334155' },
  function: { shape: 'ellipse', color: '#1d4ed8' },
  class: { shape: 'hexagon', color: '#7e22ce' },
  variable: { shape: 'rect', color: '#a16207' },
  package: { shape: 'hexagon', color: '#475569' },
  facet: { shape: 'roundRect', color: '#9f1239' },
  item: { shape: 'roundRect', color: '#155e75' },
};

const LINKS: Record<LinkType, { color: string; dash: 'solid' | 'dashed' }> = {
  calls: { color: '#60a5fa', dash: 'solid' },
  extends: { color: '#c084fc', dash: 'solid' },
  uses: { color: '#f59e0b', dash: 'dashed' },
  imports: { color: '#4ade80', dash: 'solid' },
  defines: { color: '#94a3b8', dash: 'dashed' },
};
const PRIORITY: LinkType[] = ['extends', 'calls', 'uses', 'imports', 'defines'];

const COLUMN = 240;
const ROW = 140;

/* ------------------------------------------------------------- the items */

function collectItems(files: readonly SourceFile[], model: CodeModel, options: GraphOptions) {
  const items = new Map<string, Item>();
  const sources = new Map(files.map((f) => [f.path, f.source]));
  const addDir = (path: string): string => {
    if (path === '') return '';
    const key = dirKey(path);
    if (!items.has(key)) {
      const cut = path.lastIndexOf('/');
      const parent = addDir(cut < 0 ? '' : path.slice(0, cut));
      items.set(key, { key, kind: 'dir', name: `${path.slice(cut + 1)}/`, parent });
    }
    return key;
  };

  for (const file of model.files) {
    const cut = file.path.lastIndexOf('/');
    items.set(file.key, {
      key: file.key,
      kind: 'file',
      name: file.path.slice(cut + 1),
      parent: addDir(cut < 0 ? '' : file.path.slice(0, cut)),
      code: sources.get(file.path),
      comments: file.comments,
      error: file.error ?? undefined,
    });
  }

  const symbols = new Map(model.symbols.map((s) => [s.key, s]));
  const hidden = (s: CodeSymbol): boolean => (!options.variables && s.kind === 'variable') || (!options.nested && s.parent !== null);
  /** What stands for a key: a hidden nested function is part of its parent; a hidden variable is nothing. */
  const shown = (key: string): string | null => {
    const symbol = symbols.get(key);
    if (!symbol || !hidden(symbol)) return key;
    return symbol.parent === null ? null : shown(symbol.parent);
  };
  for (const symbol of model.symbols) {
    if (hidden(symbol)) continue;
    const parent = symbol.parent === null ? `file:${symbol.file}` : (shown(symbol.parent) ?? `file:${symbol.file}`);
    items.set(symbol.key, {
      key: symbol.key,
      kind: symbol.kind,
      name: symbol.kind === 'function' ? `${symbol.name}()` : symbol.name,
      parent,
      line: symbol.line,
      code: symbol.snippet,
      comments: symbol.comments,
      exported: symbol.exported,
    });
  }

  if (options.packages) {
    for (const pkg of model.packages) items.set(pkg.key, { key: pkg.key, kind: 'package', name: pkg.name, parent: '' });
  }

  // links between items; code written at the top level of a file belongs to its "module" item
  const links: Array<{ from: string; to: string; type: LinkType }> = [];
  for (const link of model.links) {
    if (link.type === 'defines') continue;
    let from = shown(link.from);
    const to = shown(link.to);
    if (from !== null && from.startsWith('file:') && link.type !== 'imports') {
      const path = pathOfKey(from);
      from = moduleKey(path);
      if (!items.has(from)) items.set(from, { key: from, kind: 'module', name: '(top-level code)', parent: `file:${path}` });
    }
    if (from !== null && to !== null && from !== to && items.has(from) && items.has(to)) links.push({ from, to, type: link.type });
  }

  // a function with nested functions, when entered, also needs a node for its own code
  return { items, links };
}

/* -------------------------------------------------------------- the nodes */

function button(label: string, command: ButtonCommand, x: number, y: number): ButtonConfig {
  return {
    id: newId('button_'),
    label,
    shape: 'roundRect',
    size: { w: 42, h: 18 },
    offset: { x, y },
    fill: { kind: 'solid', color: '#273244' },
    textStyle: { ...DEFAULT_TEXT_STYLE, offset: { ...DEFAULT_TEXT_STYLE.offset }, fontSize: 10 },
    visibleIn: 'both',
    command,
  };
}

export function row(commands: Array<[string, ButtonCommand]>, y: number): ButtonConfig[] {
  return commands.map(([label, command], i) => button(label, command, (i - (commands.length - 1) / 2) * 45, y));
}

export interface Meta {
  token: string;
  deps: Map<string, Set<string>>;
}

export function codeNode(item: Item, position: Vec2, meta: Meta, reference: boolean): GraphNode {
  const look = LOOK[item.kind];
  const label = reference && item.kind !== 'package' && item.kind !== 'file' ? `${item.name}\n${pathOfKey(item.key)}` : reference && item.kind === 'file' ? pathOfKey(item.key) : item.name;
  const longest = Math.max(...label.split('\n').map((l) => l.length));
  const size = { w: Math.min(210, Math.max(120, longest * 7.5 + 30)), h: reference ? 46 : 52 };
  const data: DataEntry[] = [
    {
      id: newId('data_'),
      name: CODE_REF,
      kind: 'keyValue',
      pairs: {
        codebase: meta.token,
        key: item.key,
        kind: item.kind,
        path: pathOfKey(item.key),
        ...(item.line === undefined ? {} : { line: item.line }),
        ...(reference ? { reference: true } : { deps: [...(meta.deps.get(item.key) ?? [])] }),
        ...(item.error ? { error: item.error } : {}),
      },
    },
  ];
  if (!reference) {
    if (item.code !== undefined) data.push({ id: newId('data_'), name: 'code', kind: 'raw', valueType: 'text', value: item.code });
    if (item.comments) data.push({ id: newId('data_'), name: 'comments', kind: 'raw', valueType: 'text', value: item.comments });
  }

  const y = size.h / 2 + 13;
  const commands: Array<[string, ButtonCommand]> = reference
    ? item.kind === 'package'
      ? []
      : [['Go to', 'goto'], ['Code', 'code']]
    : item.kind === 'package'
      ? []
      : item.kind === 'dir'
        ? [['Notes', 'notes'], ['Deps', 'deps'], ['Deep', 'depsDeep']]
        : [['Code', 'code'], ['Notes', 'notes'], ['Deps', 'deps'], ['Deep', 'depsDeep']];

  return presetNode(position, reference ? label.replace('\n', ' · ') : item.name, {
    tags: ['code', item.kind, ...(reference ? ['reference'] : []), ...(item.exported ? ['exported'] : []), ...(item.error ? ['parse-error'] : [])],
    data,
    buttons: row(commands, y),
    info: { fields: ['name', 'tags'], dataEntryIds: [] },
    appearance: {
      shape: look.shape,
      size,
      fill: { kind: 'solid', color: item.error ? '#b91c1c' : reference ? '#1e293b' : look.color },
      stroke: { paint: { kind: 'solid', color: reference ? look.color : 'rgba(255,255,255,0.35)' }, width: reference ? 2 : 1.5, dash: reference ? 'dashed' : 'solid' },
      label: { template: label, style: { fontSize: reference ? 10 : 12 } },
    },
  });
}

function codeEdge(tail: GraphNode, head: GraphNode, counts: Map<LinkType, number>): GraphEdge {
  const type = PRIORITY.find((t) => counts.has(t)) as LinkType;
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const style = LINKS[type];
  return presetEdge(tail, head, {
    name: [...counts].map(([t, n]) => `${n} ${t}`).join(', '),
    tags: ['code', type],
    appearance: {
      line: { width: Math.min(5, 1.5 + Math.log2(total) / 2), dash: style.dash, paint: { kind: 'solid', color: style.color } },
      headHead: { size: 10, fill: { kind: 'solid', color: style.color } },
      badge: total > 1 ? { shape: 'none', label: { visible: true, template: String(total), style: { fontSize: 11, color: '#e2e8f0' } } } : { shape: 'none' },
    },
  });
}

/* ------------------------------------------------------------- the graphs */

interface Plan {
  members: Set<string>;
  references: Set<string>;
  /** "tail\nhead" -> how many links of each type. */
  edges: Map<string, Map<LinkType, number>>;
}

/** Orders keys so that what depends on something comes before it. */
function dependencyOrder(keys: string[], edges: Iterable<string>): string[] {
  const next = new Map<string, string[]>(keys.map((k) => [k, []]));
  for (const edge of edges) {
    const [from, to] = edge.split('\n');
    if (next.has(to)) next.get(from)?.push(to);
  }
  const done = new Set<string>();
  const order: string[] = [];
  // an explicit stack: chains can be thousands long
  for (const start of keys) {
    const stack: Array<[string, boolean]> = [[start, false]];
    while (stack.length > 0) {
      const [key, finished] = stack.pop() as [string, boolean];
      if (finished) order.push(key);
      else if (!done.has(key)) {
        done.add(key);
        stack.push([key, true]);
        for (const n of next.get(key) ?? []) if (!done.has(n)) stack.push([n, false]);
      }
    }
  }
  return order.reverse();
}

function drawGraph(plan: Plan, items: Map<string, Item>, meta: Meta, origin: Vec2): { nodes: GraphNode[]; edges: GraphEdge[]; byKey: Map<string, GraphNode> } {
  const members = dependencyOrder([...plan.members], plan.edges.keys());
  // folders first, then files, then the rest; dependency order within each
  const rank = (key: string): number => ({ dir: 0, file: 1, module: 2, symbol: 2, package: 3 })[kindOfKey(key)];
  members.sort((a, b) => rank(a) - rank(b));

  const columns = Math.max(1, Math.ceil(Math.sqrt(members.length * 1.4)));
  const points: Vec2[] = members.map((_, i) => ({
    // alternate rows are nudged so straight edges do not run through the nodes below
    x: (i % columns) * COLUMN + (Math.floor(i / columns) % 2) * 45,
    y: Math.floor(i / columns) * ROW + (i % 2) * 18,
  }));

  // references to things that depend on this graph go on the left, what it depends on goes on the right
  const used = new Set([...plan.edges.keys()].map((e) => e.split('\n')[1]));
  const references = [...plan.references].sort();
  const sides = [references.filter((r) => !used.has(r)), references.filter((r) => used.has(r))];
  const PER_COLUMN = Math.max(8, Math.ceil(members.length / columns) * 2);
  sides.forEach((list, side) => {
    list.forEach((_, i) => {
      const column = Math.floor(i / PER_COLUMN);
      const x = side === 0 ? -(column + 1.4) * COLUMN : (columns + 0.4 + column) * COLUMN;
      points.push({ x, y: (i % PER_COLUMN) * 90 });
    });
  });

  const keys = [...members, ...sides[0], ...sides[1]];
  const positions = centeredPositions(points, origin);
  const byKey = new Map(keys.map((key, i) => [key, codeNode(items.get(key) as Item, positions[i], meta, i >= members.length)]));
  const edges = [...plan.edges].map(([pair, counts]) => {
    const [from, to] = pair.split('\n');
    return codeEdge(byKey.get(from) as GraphNode, byKey.get(to) as GraphNode, counts);
  });
  return { nodes: [...byKey.values()], edges, byKey };
}

export function buildCodeGraph(files: readonly SourceFile[], model: CodeModel, options: GraphOptions, origin: Vec2): CodeGraph {
  const { items, links } = collectItems(files, model, options);

  const children = new Map<string, string[]>();
  for (const item of items.values()) {
    const list = children.get(item.parent);
    if (list) list.push(item.key);
    else children.set(item.parent, [item.key]);
  }

  // each item's chain up to the chosen folder: [itself, parent, ..., '']
  const chains = new Map<string, string[]>();
  const chainOf = (key: string): string[] => {
    let chain = chains.get(key);
    if (!chain) {
      chain = key === '' ? [''] : [key, ...chainOf((items.get(key) as Item).parent)];
      chains.set(key, chain);
    }
    return chain;
  };

  const plans = new Map<string, Plan>();
  const planFor = (container: string): Plan => {
    let plan = plans.get(container);
    if (!plan) {
      plan = { members: new Set(children.get(container)), references: new Set(), edges: new Map() };
      plans.set(container, plan);
    }
    return plan;
  };
  for (const container of children.keys()) planFor(container);

  // the deps stored on each item: exactly what its own code (not its children's) reaches
  const meta: Meta = { token: newId('codebase_'), deps: new Map() };

  for (const { from, to, type } of links) {
    const up = chainOf(from);
    const down = chainOf(to);
    if (!meta.deps.has(from)) meta.deps.set(from, new Set());
    meta.deps.get(from)?.add(to);

    for (const container of new Set([...up.slice(1), ...down.slice(1)])) {
      if (!children.has(container)) continue;
      const a = up.indexOf(container);
      const b = down.indexOf(container);
      // the child of this graph that each end is, or is inside of
      let tail: string | null = a > 0 ? up[a - 1] : null;
      let head: string | null = b > 0 ? down[b - 1] : null;
      if (tail === null && head === null) continue;
      if (tail === null || head === null) {
        const outside = tail === null ? from : to;
        // one end is the graph's own owner: nothing to draw
        if (container !== '' && (outside === container || isWithin(outside, container))) continue;
        if (!options.external) continue;
        let reference = outside;
        if (container === '') continue;
        if (kindOfKey(container) === 'dir') {
          // folders list what they reach by file
          if (kindOfKey(outside) !== 'package') reference = `file:${pathOfKey(outside)}`;
        } else if (kindOfKey(outside) === 'file') {
          continue;
        }
        if (tail === null) tail = reference;
        else head = reference;
        planFor(container).references.add(reference);
      }
      if (tail === head) continue;
      const plan = planFor(container);
      const pair = `${tail}\n${head}`;
      const counts = plan.edges.get(pair) ?? new Map<LinkType, number>();
      counts.set(type, (counts.get(type) ?? 0) + 1);
      plan.edges.set(pair, counts);
    }
  }

  // top graph first, then every graph after the one holding its owner
  const top = drawGraph(planFor(''), items, meta, origin);
  const result: CodeGraph = { nodes: top.nodes, edges: top.edges, subgraphs: [] };
  if (options.overviews) {
    const extra = buildOverviews(model, items, meta, top.nodes, origin);
    result.nodes = [...result.nodes, ...extra.nodes];
    result.subgraphs.push(...extra.subgraphs);
    // the row of overviews sits above the folders: centre the two together on the origin
    const mid = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    const dx = origin.x - mid(result.nodes.map((n) => n.position.x));
    const dy = origin.y - mid(result.nodes.map((n) => n.position.y));
    for (const node of result.nodes) node.position = { x: node.position.x + dx, y: node.position.y + dy };
  }
  const queue: Array<{ key: string; node: GraphNode }> = [...top.byKey].filter(([key]) => planFor('').members.has(key)).map(([key, node]) => ({ key, node }));
  for (let i = 0; i < queue.length; i += 1) {
    const { key, node } = queue[i];
    if (!children.has(key)) continue;
    const plan = planFor(key);
    const graph = drawGraph(plan, items, meta, { x: 0, y: 0 });
    result.subgraphs.push({ ownerId: node.id, name: pathOfKey(key) + (kindOfKey(key) === 'symbol' ? `#${key.slice(key.indexOf('#') + 1)}` : ''), nodes: graph.nodes, edges: graph.edges });
    for (const member of plan.members) queue.push({ key: member, node: graph.byKey.get(member) as GraphNode });
  }
  return result;
}
