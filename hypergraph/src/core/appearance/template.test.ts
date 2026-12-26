import { describe, expect, it } from 'vitest';
import { createNode } from '../model/factories';
import { renderLabelTemplate } from './template';

const node = createNode(
  { x: 0, y: 0 },
  {
    id: 'n1',
    name: 'Server',
    tags: ['prod', 'eu'],
    data: [
      { id: 'd1', name: 'info', kind: 'keyValue', pairs: { owner: 'Ada', 'user.name': 'ada', count: 3, ok: true, nothing: null, list: [10, 20], deep: { a: { b: 'x' } } } },
      { id: 'd2', name: 'limits', kind: 'raw', valueType: 'json', value: { max: 5, tiers: ['a', 'b'] } },
      { id: 'd3', name: 'blob', kind: 'raw', valueType: 'binary', value: 'QUJD', mimeType: 'image/png' },
      { id: 'd4', name: 'speed', kind: 'input', inputType: 'number', value: 42 },
      { id: 'd5', name: 'run', kind: 'script', language: 'javascript', source: 'api.log(1)', params: [] },
      { id: 'd6', name: 'v1.0', kind: 'raw', valueType: 'text', value: 'dotted entry' },
    ],
  },
);

describe('renderLabelTemplate', () => {
  it('expands the basic placeholders and tolerates spaces inside the braces', () => {
    expect(renderLabelTemplate('{{name}} / {{ id }} / {{kind}} / {{tags}}', node)).toBe('Server / n1 / node / prod, eu');
    expect(renderLabelTemplate('plain text', node)).toBe('plain text');
    expect(renderLabelTemplate('', node)).toBe('');
  });

  it('reads key/value pairs, numbers, booleans, null and nested JSON', () => {
    expect(renderLabelTemplate('{{data.info.owner}}', node)).toBe('Ada');
    expect(renderLabelTemplate('{{data.info.count}}|{{data.info.ok}}|{{data.info.nothing}}', node)).toBe('3|true|');
    expect(renderLabelTemplate('{{data.info.list.1}}', node)).toBe('20');
    expect(renderLabelTemplate('{{data.info.deep.a.b}}', node)).toBe('x');
    expect(renderLabelTemplate('{{data.info.deep.a}}', node)).toBe('{"b":"x"}');
  });

  it('reads raw and input entries, with paths into JSON values', () => {
    expect(renderLabelTemplate('{{data.limits.max}} {{data.limits.tiers.0}}', node)).toBe('5 a');
    expect(renderLabelTemplate('{{data.speed}}', node)).toBe('42');
    expect(renderLabelTemplate('{{data.limits}}', node)).toBe('{"max":5,"tiers":["a","b"]}');
  });

  it('lets entry names and keys contain dots (longest match wins)', () => {
    expect(renderLabelTemplate('{{data.info.user.name}}', node)).toBe('ada');
    expect(renderLabelTemplate('{{data.v1.0}}', node)).toBe('dotted entry');
  });

  it('renders anything unknown, hidden or unreadable as an empty string', () => {
    for (const expr of ['nope', 'data', 'data.', 'data.missing', 'data.info.missing', 'data.info.owner.deeper', 'data.blob', 'data.run', 'data.info.list.9']) {
      expect(renderLabelTemplate(`[{{${expr}}}]`, node)).toBe('[]');
    }
  });

  it('never reads inherited properties', () => {
    for (const expr of ['data.info.toString', 'data.info.constructor', 'data.info.__proto__', 'data.limits.hasOwnProperty', 'data.info.list.length']) {
      expect(renderLabelTemplate(`[{{${expr}}}]`, node)).toBe('[]');
    }
  });

  it('works for edges and handles several placeholders and unbalanced braces', () => {
    const edge = { ...node, kind: 'edge' } as unknown as Parameters<typeof renderLabelTemplate>[1];
    expect(renderLabelTemplate('{{kind}}:{{name}}:{{name}}', edge)).toBe('edge:Server:Server');
    expect(renderLabelTemplate('{{name} and {{', node)).toBe('{{name} and {{');
  });
});
