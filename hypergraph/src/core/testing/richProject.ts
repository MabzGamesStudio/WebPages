/**
 * Test fixture: a project that exercises every persisted feature (all data entry kinds, buttons,
 * sparse appearances with gradients and animations, parallel / curved / piecewise edges, subgraphs
 * of a node and of an edge with their portals, a nested subgraph, tag styles, a script and
 * triggers). Built through the real mutations, so portals and the registry are what the app makes.
 */
import type { AnimationDef, DataEntry, GraphEdge, GraphNode, Id, Project } from '../../types';
import { createEdgeBetween } from '../model/factories';
import { addEdge, createSubgraph, updateEdge, updateNode } from '../model/mutations';
import { setTagStyle } from '../registry/projectRegistry';
import { createHarness } from './harness';

export interface RichProject {
  project: Project;
  rootId: Id;
  /** Root view objects. */
  A: GraphNode;
  B: GraphNode;
  C: GraphNode;
  AB: GraphEdge;
  /** Second edge between the same two nodes. */
  AB2: GraphEdge;
  BC: GraphEdge;
  /** View inside node A / inside edge BC / inside a node of A's view. */
  insideA: Id;
  insideBC: Id;
  insideInner: Id;
}

const pulse: AnimationDef = {
  id: 'pulse',
  name: 'Pulse',
  durationMs: 800,
  delayMs: 100,
  loop: 'pingPong',
  iterations: 'infinite',
  start: { kind: 'onViewEnter' },
  tracks: [
    {
      id: 'pulse-fill',
      property: 'fill',
      keyframes: [
        { time: 0, value: { kind: 'solid', color: '#ff0000' }, easing: 'easeInOut' },
        { time: 1, value: { kind: 'solid', color: '#0000ff' }, easing: 'linear' },
      ],
    },
  ],
};

const dataEntries: DataEntry[] = [
  { id: 'd-raw', name: 'note', kind: 'raw', valueType: 'text', value: 'hello', description: 'free text' },
  { id: 'd-kv', name: 'stats', kind: 'keyValue', pairs: { hp: 10, tags: ['a', 'b'], nested: { ok: true, none: null } } },
  {
    id: 'd-script',
    name: 'bump',
    kind: 'script',
    language: 'javascript',
    source: 'api.setData("note", "bumped");',
    params: [{ name: 'by', type: 'number', default: 1 }],
  },
  {
    id: 'd-trigger',
    name: 'on click',
    kind: 'trigger',
    binding: { source: { kind: 'click' }, action: { kind: 'runScript', scriptEntryId: 'd-script', args: { by: 2 } }, enabled: true },
  },
  {
    id: 'd-trigger2',
    name: 'neighbour pinged',
    kind: 'trigger',
    binding: { source: { kind: 'adjacentNode', event: 'ping', tags: ['hot'] }, action: { kind: 'emit', event: 'pong', scope: 'self', payload: { n: 1 } }, enabled: false },
  },
  { id: 'd-input', name: 'speed', kind: 'input', inputType: 'number', value: 3, min: 0, max: 10 },
];

export function createRichProject(): RichProject {
  const h = createHarness();
  const A = h.node('A', 0, 0);
  const B = h.node('B', 200, 0);
  const C = h.node('C', 400, 80);
  const AB = h.edge(A, B, 'AB');
  const AB2 = h.edge(A, B, 'AB2');
  const BC = h.edge(B, C, 'BC');

  h.run('Style and data', (d) => {
    setTagStyle(d, 'hot', { node: { fill: { kind: 'solid', color: '#ff8800' } } });
    updateNode(d, h.rootId, A.id, {
      tags: ['hot', 'start'],
      data: dataEntries,
      buttons: [
        {
          id: 'btn-go',
          label: 'Go',
          shape: 'roundRect',
          size: { w: 40, h: 20 },
          offset: { x: 0, y: -40 },
          fill: { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 90, stops: [{ offset: 0, color: '#fff' }, { offset: 1, color: '#08f' }] } },
          textStyle: {
            fontFamily: 'Inter',
            fontSize: 12,
            fontWeight: 600,
            italic: false,
            color: '#000',
            align: 'center',
            verticalAlign: 'middle',
            lineHeight: 1.2,
            maxWidth: null,
            offset: { x: 0, y: 0 },
          },
          visibleIn: 'both',
        },
      ],
      info: { fields: ['name', 'data'], dataEntryIds: ['d-raw'] },
      appearance: {
        shape: 'hexagon',
        size: { w: 90, h: 60 },
        fill: { kind: 'gradient', gradient: { kind: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.7, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#3366ff' }] } },
        stroke: { dash: { pattern: [4, 2] }, width: 3 },
        label: { template: '{{name}} ({{data.stats.hp}})' },
        animations: [pulse],
      },
    });
    updateNode(d, h.rootId, B.id, { locked: true, hidden: false, appearance: { image: { src: 'data:image/png;base64,AAAA', fit: 'contain' } } });
    updateEdge(d, h.rootId, AB.id, { appearance: { line: { paint: { kind: 'alongPath', stops: [{ offset: 0, color: '#f00' }, { offset: 1, color: '#00f' }] }, width: 4 } } });
    updateEdge(d, h.rootId, AB2.id, {
      geometry: { kind: 'bezier', c1: { x: 50, y: -80 }, c2: { x: 150, y: -80 } },
      badgePlacement: 'manual',
      position: { x: 100, y: -60 },
      appearance: { badge: { label: { template: 'two' } }, tailHead: { shape: 'diamond' } },
    });
    updateEdge(d, h.rootId, BC.id, {
      geometry: { kind: 'piecewise', segments: [{ kind: 'line', to: { x: 300, y: 100 } }, { kind: 'bezier', c1: { x: 320, y: 100 }, c2: { x: 380, y: 100 }, to: { x: 400, y: 80 } }] },
    });
  });

  let insideA = '';
  let insideBC = '';
  let insideInner = '';
  h.run('Subgraphs', (d) => {
    insideA = createSubgraph(d, h.rootId, { kind: 'node', id: A.id }, 'Inside A');
    insideBC = createSubgraph(d, h.rootId, { kind: 'edge', id: BC.id }, 'Inside BC');
  });
  const inner = h.node('Inner', 0, 0, insideA);
  const inner2 = h.node('Inner 2', 150, 0, insideA);
  h.run('Inner edge + nested subgraph', (d) => {
    addEdge(d, insideA, createEdgeBetween(inner, inner2, { name: 'inner edge' }));
    insideInner = createSubgraph(d, insideA, { kind: 'node', id: inner.id }, 'Deep');
  });

  return { project: h.project, rootId: h.rootId, A, B, C, AB, AB2, BC, insideA, insideBC, insideInner };
}
