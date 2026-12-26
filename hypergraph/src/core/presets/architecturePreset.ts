import type { GraphEdge, GraphNode, PresetConfig, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import { ICON_NODE, iconDataUri, type IconName } from './icons';
import { booleanField, centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'apiServers', label: 'API servers', type: 'number', default: 3, min: 1, max: 6, step: 1 },
  { key: 'shards', label: 'Database shards', type: 'number', default: 3, min: 1, max: 6, step: 1 },
  { key: 'replicas', label: 'Read replicas', type: 'number', default: 2, min: 0, max: 4, step: 1 },
  { key: 'asyncJobs', label: 'Queue and workers', type: 'boolean', default: true },
  { key: 'edgeLabels', label: 'Label the connections', type: 'boolean', default: true },
];

type Kind = 'client' | 'network' | 'service' | 'cache' | 'data' | 'async' | 'ops';

const COLORS: Record<Kind, string> = {
  client: '#475569',
  network: '#0e7490',
  service: '#3b5bd4',
  cache: '#b45309',
  data: '#15803d',
  async: '#7e22ce',
  ops: '#9f1239',
};

const COLUMN = 185;
const ROW = 185;

interface Spec {
  key: string;
  name: string;
  icon: IconName;
  kind: Kind;
  /** Column (0 = middle) and row of the layout. */
  at: [number, number];
  info: Record<string, string>;
}

interface Link {
  from: string;
  to: string;
  label: string;
  dashed?: boolean;
}

/** `count` column numbers centred on `middle`, `gap` apart. */
const spread = (count: number, middle: number, gap = 1): number[] => Array.from({ length: count }, (_, i) => middle + (i - (count - 1) / 2) * gap);

function design(apiServers: number, shards: number, replicas: number, asyncJobs: boolean): { specs: Spec[]; links: Link[] } {
  const specs: Spec[] = [];
  const links: Link[] = [];
  const add = (key: string, name: string, icon: IconName, kind: Kind, at: [number, number], info: Record<string, string>): string => {
    specs.push({ key, name, icon, kind, at, info });
    return key;
  };
  const link = (from: string, to: string, label: string, dashed = false): void => {
    links.push({ from, to, label, dashed });
  };

  add('web', 'Web app', 'web', 'client', [-0.75, 0], { technology: 'React' });
  add('mobile', 'Mobile app', 'mobile', 'client', [0.75, 0], { technology: 'iOS / Android' });
  add('cdn', 'CDN', 'globe', 'network', [-2.25, 1], { serves: 'static files' });
  add('lb', 'Load balancer', 'balancer', 'network', [0, 1], { technology: 'nginx', strategy: 'least connections' });
  add('gateway', 'API gateway', 'gateway', 'network', [0, 2], { does: 'routing, rate limits' });
  link('web', 'cdn', 'assets');
  link('web', 'lb', 'HTTPS');
  link('mobile', 'lb', 'HTTPS');
  link('lb', 'gateway', 'forward');

  add('auth', 'Auth service', 'auth', 'service', [2.25, 2], { issues: 'tokens' });
  link('gateway', 'auth', 'verify');

  const columns = spread(apiServers, 0);
  columns.forEach((column, i) => {
    add(`api${i}`, `API server ${i + 1}`, 'server', 'service', [column, 3], { technology: 'Node.js', port: '3000' });
    link('gateway', `api${i}`, i === 0 ? 'REST' : '');
  });

  add('cache', 'Redis cache', 'cache', 'cache', [-2, 4.3], { technology: 'Redis', pattern: 'cache-aside' });
  add('router', 'Shard router', 'router', 'data', [0, 4.3], { shardKey: 'user_id', method: 'hash' });
  columns.forEach((_, i) => {
    link(`api${i}`, 'cache', i === 0 ? 'get / set' : '');
    link(`api${i}`, 'router', i === 0 ? 'queries' : '');
  });
  link('auth', `api${apiServers - 1}`, 'identity', true);

  // shards sit under the router, with room between them for their replicas
  const gap = 1.1;
  spread(shards, 0, gap).forEach((column, i) => {
    add(`shard${i}`, `Shard ${i + 1}`, 'database', 'data', [column, 5.5], { technology: 'PostgreSQL', role: 'primary' });
    link('router', `shard${i}`, i === 0 ? 'hash range' : '');
    for (let r = 0; r < replicas; r += 1) {
      add(`replica${i}_${r}`, `Replica ${i + 1}.${r + 1}`, 'database', 'data', [column, 6.6 + r * 0.8], { role: 'read replica' });
      link(r === 0 ? `shard${i}` : `replica${i}_${r - 1}`, `replica${i}_${r}`, i === 0 && r === 0 ? 'replicates' : '', true);
    }
  });

  const side = Math.max(2.5, ((shards - 1) * gap) / 2 + 1.3, (apiServers - 1) / 2 + 1.3);
  add('search', 'Search index', 'search', 'data', [-side, 3], { technology: 'OpenSearch' });
  link('api0', 'search', 'search');
  add('storage', 'Object storage', 'storage', 'data', [-side - 0.6, 2], { holds: 'uploads, assets' });
  link('cdn', 'storage', 'origin');

  if (asyncJobs) {
    add('queue', 'Message queue', 'queue', 'async', [side, 3.6], { technology: 'RabbitMQ' });
    add('worker', 'Workers', 'worker', 'async', [side, 4.8], { does: 'email, thumbnails, indexing' });
    link(`api${apiServers - 1}`, 'queue', 'publish');
    link('queue', 'worker', 'consume');
  }

  add('monitor', 'Monitoring', 'monitor', 'ops', [side + 0.4, 1], { collects: 'metrics, logs' });
  link('lb', 'monitor', 'metrics', true);
  link('gateway', 'monitor', '', true);

  return { specs, links };
}

function architectureNode(spec: Spec, position: Vec2): GraphNode {
  const entryId = newId('data_');
  return presetNode(position, spec.name, {
    tags: ['architecture', spec.kind],
    data: [{ id: entryId, name: 'details', kind: 'keyValue', pairs: { ...spec.info } }],
    info: { fields: ['name', 'tags', 'data'], dataEntryIds: [entryId] },
    appearance: {
      shape: 'roundRect',
      size: { ...ICON_NODE },
      fill: { kind: 'solid', color: COLORS[spec.kind] },
      stroke: { paint: { kind: 'solid', color: 'rgba(255,255,255,0.35)' }, width: 1.5 },
      image: { src: iconDataUri(spec.icon), fit: 'contain', opacity: 1 },
      label: { style: { fontSize: 13, fontWeight: 'bold', verticalAlign: 'bottom', offset: { x: 0, y: -6 } } },
    },
  });
}

function connection(tail: GraphNode, head: GraphNode, link: Link, showLabel: boolean): GraphEdge {
  const labelled = showLabel && link.label !== '';
  return presetEdge(tail, head, {
    name: link.label === '' ? `${tail.name} → ${head.name}` : link.label,
    tags: ['architecture'],
    appearance: {
      line: { width: 2, dash: link.dashed ? 'dashed' : 'solid', paint: { kind: 'solid', color: '#7c8db5' } },
      headHead: { size: 11, fill: { kind: 'solid', color: '#7c8db5' } },
      badge: labelled
        ? { shape: 'none', label: { visible: true, template: '{{name}}', style: { fontSize: 12, color: '#dbe4ff', offset: { x: 0, y: -10 } } } }
        : { shape: 'none' },
    },
  });
}

function generate(config: PresetConfig, origin: Vec2): PresetResult {
  const values = resolveFields(FIELDS, config);
  const { specs, links } = design(
    numberField(values, 'apiServers'),
    numberField(values, 'shards'),
    numberField(values, 'replicas'),
    booleanField(values, 'asyncJobs'),
  );
  const positions = centeredPositions(specs.map(({ at }) => ({ x: at[0] * COLUMN, y: at[1] * ROW })), origin);
  const nodes = new Map(specs.map((spec, i) => [spec.key, architectureNode(spec, positions[i])]));
  const showLabels = booleanField(values, 'edgeLabels');
  const edges = links.map((link) => connection(nodes.get(link.from) as GraphNode, nodes.get(link.to) as GraphNode, link, showLabels));
  return { nodes: [...nodes.values()], edges };
}

export const architecturePreset: PresetDefinition = {
  id: 'architecture',
  name: 'Codebase architecture',
  description: 'An example system: clients, load balancer, API servers, cache, shards, queue and more, with icons.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate,
};
