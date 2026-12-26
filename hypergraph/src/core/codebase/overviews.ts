/**
 * The four extra graphs next to the folder tree: data structures, APIs, function triggers and user
 * interactions. Each is a node at the top level with its own graph; a big one is split into a node
 * per file (per first path segment for APIs), so no single graph gets too large to read or draw.
 */
import type { ButtonCommand, DataEntry, GraphEdge, GraphNode, PresetSubgraph, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import type { CodeModel, CodeSite } from '../analysis/jsAnalyzer';
import { presetEdge, presetNode } from '../presets/presetHelpers';
import { CODE_REF } from './dependencies';
import { codeNode, row, type Item, type Meta } from './graphBuilder';
import { kindOfKey, pathOfKey } from './keys';

/** More entries than this and a graph is split into groups. */
export const OVERVIEW_GROUP_SIZE = 60;

/** One box of an overview, before it becomes a node. */
interface Entry {
  label: string;
  name: string;
  group: string;
  file: string;
  line: number;
  code: string;
  color: string;
  /** Definition it stands for, for "Go to". */
  target: string | null;
  /** Functions drawn to its left (they lead to it) and right (it leads to them). */
  from: Array<{ key: string; label: string }>;
  to: Array<{ key: string; label: string }>;
}

interface Relation {
  tail: number;
  head: number;
  label: string;
}

interface Facet {
  id: string;
  title: string;
  color: string;
  entries: Entry[];
  relations: Relation[];
}

const short = (text: string, max = 34): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/* ------------------------------------------------------------- collecting */

const STRUCTURE_COLORS = { class: '#7e22ce', interface: '#0e7490', type: '#0f766e', enum: '#9f1239', object: '#a16207', array: '#a16207', collection: '#b45309' };

function structures(model: CodeModel, items: ReadonlyMap<string, Item>): Facet {
  const entries: Entry[] = model.structures.map((s) => {
    const shown = s.members.slice(0, 4).map((m) => short(m, 16)).join(', ');
    return {
      label: `${short(s.name)}\n${s.kind}${shown ? `: ${short(shown, 30)}` : ''}${s.members.length > 4 ? '…' : ''}`,
      name: s.name,
      group: s.file,
      file: s.file,
      line: s.line,
      code: s.snippet,
      color: STRUCTURE_COLORS[s.kind],
      target: s.symbol !== null && items.has(s.symbol) ? s.symbol : null,
      from: [],
      to: [],
    };
  });
  const relations = model.structures.flatMap((s, i) => s.relations.map((r) => ({ tail: i, head: r.to, label: r.type === 'extends' ? 'extends' : 'has' })));
  return { id: 'structures', title: 'Data structures', color: '#a16207', entries, relations };
}

function apis(model: CodeModel, end: (key: string) => { key: string; label: string } | null): Facet {
  const sites = model.sites.filter((s) => s.facets.includes('api') && s.api);
  const found = new Map<string, Entry & { servers: CodeSite[]; clients: CodeSite[] }>();
  const add = (site: CodeSite, path: string, method: string): void => {
    const key = `${method} ${path}`;
    let entry = found.get(key);
    if (!entry) {
      entry = {
        label: '', name: key, group: `/${path.split('/').filter((p) => p !== '' && p !== 'api')[0] ?? ''}`, file: site.file, line: site.line,
        code: '', color: '#155e75', target: null, from: [], to: [], servers: [], clients: [],
      };
      found.set(key, entry);
    }
    (site.api!.side === 'server' ? entry.servers : entry.clients).push(site);
  };
  const pattern = (path: string): string => normalize(path);
  // routes first, so requests can be matched to them
  for (const site of sites) if (site.api!.side === 'server') add(site, pattern(site.api!.path), site.api!.method);
  const routes = [...found.keys()].map((k) => k.split(' ') as [string, string]);
  const matches = (request: string, route: string): boolean => {
    const a = request.split('/');
    const b = route.split('/');
    return a.length === b.length && a.every((part, i) => part === b[i] || b[i] === '*' || part === '*');
  };
  for (const site of sites) {
    if (site.api!.side !== 'client') continue;
    const path = pattern(site.api!.path);
    const method = site.api!.method;
    const candidates = routes.filter(([m, p]) => (m === method || m === 'ALL') && matches(path, p));
    const route = candidates.find(([, p]) => p === path) ?? candidates[0];
    add(site, route ? route[1] : path, route ? route[0] : method);
  }

  const entries = [...found.values()].map(({ servers, clients, ...entry }) => {
    const unique = (keys: string[]) => [...new Set(keys)].map(end).filter((e): e is { key: string; label: string } => e !== null);
    const all = [...servers, ...clients];
    const note = servers.length === 0 ? 'requested, no route found' : clients.length === 0 ? 'served' : 'served and requested';
    return {
      ...entry,
      label: `${short(entry.name)}\n${note}`,
      file: all[0].file,
      line: all[0].line,
      code: all.map((s) => `// ${s.api!.side === 'server' ? 'route' : 'request'} in ${s.file}, line ${s.line}\n${s.snippet}`).join('\n\n'),
      from: unique(clients.map((s) => s.owner)),
      // an inline route handler has no function of its own: show where the route is written
      to: unique(servers.flatMap((s) => (s.handlers.length > 0 ? s.handlers : [s.owner]))),
    };
  });
  entries.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  return { id: 'api', title: 'APIs', color: '#155e75', entries, relations: [] };
}

function normalize(path: string): string {
  const bare = path.replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  return `/${bare.split('/').filter((p) => p !== '').map((p) => (p.startsWith(':') || p.startsWith('[') || p.includes('*') ? '*' : p)).join('/')}`;
}

function sitesFacet(model: CodeModel, facet: 'trigger' | 'ui', end: (key: string) => { key: string; label: string } | null): Facet {
  const color = facet === 'ui' ? '#be185d' : '#c2410c';
  const entries: Entry[] = model.sites
    .filter((s) => s.facets.includes(facet))
    .map((s) => {
      const owner = end(s.owner);
      const handlers = s.handlers.map(end).filter((e): e is { key: string; label: string } => e !== null);
      const name = s.api?.side === 'server' ? `HTTP ${s.name}` : s.name;
      return {
        label: `${short(name)}\n${short(s.file.split('/').pop() ?? s.file, 26)}:${s.line}`,
        name,
        group: s.file,
        file: s.file,
        line: s.line,
        code: s.snippet,
        color,
        target: owner?.key ?? null,
        from: owner ? [owner] : [],
        to: handlers,
      };
    });
  entries.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return facet === 'ui'
    ? { id: 'ui', title: 'User interactions', color, entries, relations: [] }
    : { id: 'triggers', title: 'Function triggers', color, entries, relations: [] };
}

/* ---------------------------------------------------------------- drawing */

function itemNode(entry: Entry, position: Vec2, meta: Meta, key: string): GraphNode {
  const longest = Math.max(...entry.label.split('\n').map((l) => l.length));
  const size = { w: Math.min(250, Math.max(130, longest * 6.8 + 24)), h: 48 };
  const data: DataEntry[] = [
    {
      id: newId('data_'),
      name: CODE_REF,
      kind: 'keyValue',
      pairs: { codebase: meta.token, key, kind: 'item', path: entry.file, line: entry.line, deps: [], ...(entry.target ? { target: entry.target } : {}) },
    },
  ];
  if (entry.code) data.push({ id: newId('data_'), name: 'code', kind: 'raw', valueType: 'text', value: entry.code });
  const commands: Array<[string, ButtonCommand]> = [['Code', 'code'], ['Notes', 'notes']];
  if (entry.target) commands.push(['Go to', 'goto']);
  return presetNode(position, entry.name, {
    tags: ['code', 'overview'],
    data,
    buttons: row(commands, size.h / 2 + 13),
    info: { fields: ['name', 'tags'], dataEntryIds: [] },
    appearance: {
      shape: 'roundRect',
      size,
      fill: { kind: 'solid', color: entry.color },
      stroke: { paint: { kind: 'solid', color: 'rgba(255,255,255,0.35)' }, width: 1.5 },
      label: { template: entry.label, style: { fontSize: 11 } },
    },
  });
}

const link = (tail: GraphNode, head: GraphNode, label: string, color: string): GraphEdge =>
  presetEdge(tail, head, {
    name: label || `${tail.name} → ${head.name}`,
    tags: ['code', 'overview'],
    appearance: {
      line: { width: 1.5, dash: 'solid', paint: { kind: 'solid', color } },
      headHead: { size: 10, fill: { kind: 'solid', color } },
      badge: label ? { shape: 'none', label: { visible: true, template: label, style: { fontSize: 10, color: '#cbd5e1' } } } : { shape: 'none' },
    },
  });

const ROW = 100;

/** Boxes in the middle column, with what leads to them on the left and what they lead to on the right. */
function flow(entries: Entry[], items: ReadonlyMap<string, Item>, meta: Meta, ids: number[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const sides = [new Map<string, GraphNode>(), new Map<string, GraphNode>()];
  const nextFree = [0, 0];
  const end = (side: 0 | 1, key: string, y: number): GraphNode => {
    let node = sides[side].get(key);
    if (!node) {
      const at = Math.max(y, nextFree[side]);
      nextFree[side] = at + 80;
      node = codeNode(items.get(key) as Item, { x: side === 0 ? -340 : 340, y: at }, meta, true);
      sides[side].set(key, node);
      nodes.push(node);
    }
    return node;
  };
  let y = 0;
  entries.forEach((entry, i) => {
    const middle = itemNode(entry, { x: 0, y }, meta, `item:${ids[i]}`);
    nodes.push(middle);
    for (const source of entry.from) edges.push(link(end(0, source.key, y), middle, '', '#64748b'));
    for (const target of entry.to) edges.push(link(middle, end(1, target.key, y), '', entry.color));
    // leave room for however many functions this entry brought along
    y = Math.max(y + ROW, ...nextFree.map((free) => free - 40));
  });
  return { nodes, edges };
}

/** Structures: a grid, with "extends" and "has" edges between them. */
function grid(entries: Entry[], relations: Relation[], meta: Meta, ids: number[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const columns = Math.max(1, Math.ceil(Math.sqrt(entries.length)));
  const nodes = entries.map((entry, i) =>
    itemNode(entry, { x: (i % columns) * 300 + (Math.floor(i / columns) % 2) * 60, y: Math.floor(i / columns) * 140 + (i % 2) * 20 }, meta, `item:${ids[i]}`),
  );
  const at = new Map(ids.map((id, i) => [id, nodes[i]]));
  const edges = relations.flatMap((r) => {
    const tail = at.get(r.tail);
    const head = at.get(r.head);
    return tail && head ? [link(tail, head, r.label, r.label === 'extends' ? '#c084fc' : '#38bdf8')] : [];
  });
  return { nodes, edges };
}

/** Centres a finished drawing on (0, 0). */
function centred(graph: { nodes: GraphNode[]; edges: GraphEdge[] }): { nodes: GraphNode[]; edges: GraphEdge[] } {
  if (graph.nodes.length === 0) return graph;
  const xs = graph.nodes.map((n) => n.position.x);
  const ys = graph.nodes.map((n) => n.position.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  for (const node of graph.nodes) node.position = { x: node.position.x - x, y: node.position.y - y };
  return graph;
}

/** A node that only leads somewhere: the facet itself, or one group of it. */
function folderNode(label: string, position: Vec2, color: string, meta: Meta, key: string): GraphNode {
  return presetNode(position, label.replace('\n', ' · '), {
    tags: ['code', 'facet'],
    data: [{ id: newId('data_'), name: CODE_REF, kind: 'keyValue', pairs: { codebase: meta.token, key, kind: 'facet', path: '', deps: [] } }],
    info: { fields: ['name', 'tags'], dataEntryIds: [] },
    appearance: {
      shape: 'roundRect',
      size: { w: Math.min(260, Math.max(170, Math.max(...label.split('\n').map((l) => l.length)) * 7.5 + 30)), h: 56 },
      fill: { kind: 'solid', color },
      stroke: { paint: { kind: 'solid', color: '#f8fafc' }, width: 2 },
      label: { template: label, style: { fontSize: 13, fontWeight: 'bold' } },
    },
  });
}

export function buildOverviews(
  model: CodeModel,
  items: ReadonlyMap<string, Item>,
  meta: Meta,
  top: readonly GraphNode[],
  origin: Vec2,
): { nodes: GraphNode[]; subgraphs: PresetSubgraph[] } {
  /** The node standing for a function or file; hidden ones fall back to the file. */
  const end = (key: string): { key: string; label: string } | null => {
    if (items.has(key)) return { key, label: key };
    const file = kindOfKey(key) === 'package' ? '' : `file:${pathOfKey(key)}`;
    return items.has(file) ? { key: file, label: file } : null;
  };
  const facets = [structures(model, items), apis(model, end), sitesFacet(model, 'trigger', end), sitesFacet(model, 'ui', end)];

  // a row of their own above the folders and files
  const above = top.length > 0 ? Math.min(...top.map((n) => n.position.y)) - 200 : origin.y;
  const nodes: GraphNode[] = [];
  const subgraphs: PresetSubgraph[] = [];
  facets.forEach((facet, f) => {
    const node = folderNode(`${facet.title}\n${facet.entries.length}`, { x: origin.x + (f - 1.5) * 280, y: above }, facet.color, meta, `facet:${facet.id}`);
    nodes.push(node);
    const draw = (ids: number[]) => {
      const entries = ids.map((i) => facet.entries[i]);
      return centred(facet.id === 'structures' ? grid(entries, facet.relations, meta, ids) : flow(entries, items, meta, ids));
    };
    const every = facet.entries.map((_, i) => i);
    if (every.length === 0) {
      const none = folderNode(`No ${facet.title.toLowerCase()} found\nin this codebase`, { x: 0, y: 0 }, '#475569', meta, `facet:${facet.id}:none`);
      subgraphs.push({ ownerId: node.id, name: facet.title, nodes: [none], edges: [] });
      return;
    }
    if (every.length <= OVERVIEW_GROUP_SIZE) {
      subgraphs.push({ ownerId: node.id, name: facet.title, ...draw(every) });
      return;
    }
    const groups = new Map<string, number[]>();
    facet.entries.forEach((entry, i) => groups.set(entry.group, [...(groups.get(entry.group) ?? []), i]));
    const chunks: Array<{ label: string; ids: number[] }> = [];
    for (const [group, ids] of groups) {
      for (let start = 0; start < ids.length; start += OVERVIEW_GROUP_SIZE) {
        const part = ids.length > OVERVIEW_GROUP_SIZE ? ` (${start / OVERVIEW_GROUP_SIZE + 1})` : '';
        chunks.push({ label: `${group}${part}`, ids: ids.slice(start, start + OVERVIEW_GROUP_SIZE) });
      }
    }
    const columns = Math.max(1, Math.ceil(Math.sqrt(chunks.length)));
    const groupNodes = chunks.map((chunk, i) =>
      folderNode(`${chunk.label.length > 32 ? `…${chunk.label.slice(-31)}` : chunk.label}\n${chunk.ids.length}`, { x: (i % columns) * 290, y: Math.floor(i / columns) * 100 }, facet.color, meta, `facet:${facet.id}:${i}`),
    );
    subgraphs.push({ ownerId: node.id, name: facet.title, ...centred({ nodes: groupNodes, edges: [] }) });
    chunks.forEach((chunk, i) => subgraphs.push({ ownerId: groupNodes[i].id, name: `${facet.title}: ${chunk.label}`, ...draw(chunk.ids) }));
  });
  return { nodes, subgraphs };
}
