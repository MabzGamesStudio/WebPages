import { describe, expect, it } from 'vitest';
import { expectInsertable } from '../testing/presetChecks';
import { LIST_BEND, LIST_WRAP_DEPTH, listPreset } from './listPreset';

const at = { x: 0, y: 0 };

describe('listPreset', () => {
  it('bows a doubly linked pair by 16 and arcs the wrap-around edge by 90', () => {
    expect(LIST_BEND).toBe(16);
    expect(LIST_WRAP_DEPTH).toBe(90);
  });

  it('builds five nodes in a centered row, chained by straight "next" edges, by default', () => {
    const { nodes, edges } = listPreset.generate(listPreset.defaultConfig, at);
    expect(nodes.map((n) => n.name)).toEqual(['Node 1', 'Node 2', 'Node 3', 'Node 4', 'Node 5']);
    expect(nodes.map((n) => n.position)).toEqual([-240, -120, 0, 120, 240].map((x) => ({ x, y: 0 })));
    expect(nodes.every((n) => n.tags.length === 1 && n.tags[0] === 'list-node')).toBe(true);
    expect(nodes.every((n) => Object.keys(n.appearance).length === 0)).toBe(true);
    expect(edges).toHaveLength(4);
    edges.forEach((edge, index) => {
      expect([edge.tail, edge.head]).toEqual([nodes[index].id, nodes[index + 1].id]);
      expect(edge.name).toBe(`Node ${index + 1} → Node ${index + 2}`);
      expect(edge.tags).toEqual(['next']);
      expect(edge.geometry).toEqual({ kind: 'straight' });
    });
  });

  it('honours the spacing and the origin', () => {
    const { nodes } = listPreset.generate({ length: 3, spacing: 50 }, { x: 10, y: 20 });
    expect(nodes.map((n) => n.position)).toEqual([{ x: -40, y: 20 }, { x: 10, y: 20 }, { x: 60, y: 20 }]);
  });

  describe('doubly linked', () => {
    it('adds a "prev" edge for every "next" edge, creating each pair together', () => {
      const { nodes, edges } = listPreset.generate({ length: 3, doublyLinked: true }, at);
      expect(edges.map((e) => [e.tags[0], nodes.findIndex((n) => n.id === e.tail), nodes.findIndex((n) => n.id === e.head)])).toEqual([
        ['next', 0, 1], ['prev', 1, 0], ['next', 1, 2], ['prev', 2, 1],
      ]);
      expect(edges[1].name).toBe('Node 2 → Node 1');
    });

    it('bows the two edges of a pair apart: next above the line, prev below', () => {
      const { edges } = listPreset.generate({ length: 2, spacing: 120, doublyLinked: true }, at);
      expect(edges[0].geometry).toEqual({ kind: 'bezier', c1: { x: -60 + 40, y: -LIST_BEND }, c2: { x: -60 + 80, y: -LIST_BEND } });
      expect(edges[1].geometry).toEqual({ kind: 'bezier', c1: { x: 60 - 40, y: LIST_BEND }, c2: { x: 60 - 80, y: LIST_BEND } });
    });
  });

  describe('circular', () => {
    it('closes a singly linked list with an arc below the chain, from the last node back to the first', () => {
      const { nodes, edges } = listPreset.generate({ length: 5, circular: true }, at);
      expect(edges).toHaveLength(5);
      const wrap = edges[4];
      expect([wrap.tail, wrap.head]).toEqual([nodes[4].id, nodes[0].id]);
      expect(wrap.name).toBe('Node 5 → Node 1');
      expect(wrap.tags).toEqual(['next']);
      expect(wrap.geometry).toEqual({ kind: 'bezier', c1: { x: 240, y: LIST_WRAP_DEPTH }, c2: { x: -240, y: LIST_WRAP_DEPTH } });
    });

    it('doubly linked: next wraps above, prev wraps below', () => {
      const { nodes, edges } = listPreset.generate({ length: 5, circular: true, doublyLinked: true }, at);
      expect(edges).toHaveLength(10);
      const [next, prev] = edges.slice(8);
      expect([next.tail, next.head, next.tags[0]]).toEqual([nodes[4].id, nodes[0].id, 'next']);
      expect(next.geometry).toEqual({ kind: 'bezier', c1: { x: 240, y: -LIST_WRAP_DEPTH }, c2: { x: -240, y: -LIST_WRAP_DEPTH } });
      expect([prev.tail, prev.head, prev.tags[0]]).toEqual([nodes[0].id, nodes[4].id, 'prev']);
      expect(prev.geometry).toEqual({ kind: 'bezier', c1: { x: -240, y: LIST_WRAP_DEPTH }, c2: { x: 240, y: LIST_WRAP_DEPTH } });
    });

    it('two nodes: one edge each way', () => {
      const { nodes, edges } = listPreset.generate({ length: 2, circular: true }, at);
      expect(edges.map((e) => [e.tail, e.head])).toEqual([[nodes[0].id, nodes[1].id], [nodes[1].id, nodes[0].id]]);
      expect(edges[0].geometry).toEqual({ kind: 'straight' });
      expect(edges[1].geometry.kind).toBe('bezier');
    });

    it('one node: a self-loop (drawn automatically above), plus one below when doubly linked', () => {
      const single = listPreset.generate({ length: 1, circular: true }, { x: 5, y: 6 });
      expect(single.edges).toHaveLength(1);
      expect([single.edges[0].tail, single.edges[0].head]).toEqual([single.nodes[0].id, single.nodes[0].id]);
      expect(single.edges[0].geometry).toEqual({ kind: 'straight' });
      expect(single.edges[0].tags).toEqual(['next']);

      const both = listPreset.generate({ length: 1, circular: true, doublyLinked: true }, { x: 5, y: 6 });
      expect(both.edges.map((e) => e.tags[0])).toEqual(['next', 'prev']);
      expect(both.edges[1].geometry).toEqual({ kind: 'bezier', c1: { x: 5 + 38, y: 6 + 61 }, c2: { x: 5 - 38, y: 6 + 61 } });
    });
  });

  it('has no edges for one node that is not circular', () => {
    const { nodes, edges } = listPreset.generate({ length: 1, doublyLinked: true }, { x: 3, y: 4 });
    expect(nodes.map((n) => n.position)).toEqual([{ x: 3, y: 4 }]);
    expect(edges).toEqual([]);
  });

  it('forces every setting into its allowed range', () => {
    expect(listPreset.generate({ length: 0 }, at).nodes).toHaveLength(1);
    expect(listPreset.generate({ length: 1000 }, at).nodes).toHaveLength(200);
    expect(listPreset.generate({ length: 2.6 }, at).nodes).toHaveLength(3);
    expect(listPreset.generate({ length: 2, spacing: 1 }, at).nodes.map((n) => n.position.x)).toEqual([-10, 10]);
    expect(listPreset.generate({ length: 2, spacing: 99999 }, at).nodes.map((n) => n.position.x)).toEqual([-300, 300]);
    expect(listPreset.generate({ doublyLinked: 'yes' as unknown as boolean }, at).edges).toHaveLength(4);
  });

  it('gives every node and edge its own objects', () => {
    const { nodes, edges } = listPreset.generate({ length: 3, doublyLinked: true }, at);
    expect(nodes[0].tags).not.toBe(nodes[1].tags);
    expect(edges[0].tags).not.toBe(edges[2].tags);
    expect(edges[0].geometry).not.toBe(edges[2].geometry);
  });

  it('inserts every variant as valid, shape-checked, undoable content', () => {
    for (const length of [1, 2, 6]) {
      for (const doublyLinked of [false, true]) {
        for (const circular of [false, true]) {
          expectInsertable(listPreset.generate({ length, doublyLinked, circular }, { x: 30, y: 30 }));
        }
      }
    }
  });
});
