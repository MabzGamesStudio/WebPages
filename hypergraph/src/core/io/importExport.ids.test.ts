import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Fresh ids are random; to force the rare collisions the id generator is scripted per test.
vi.mock('../../utils/id', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/id')>();
  return { ...actual, newId: vi.fn(actual.newId) };
});

import { newId } from '../../utils/id';
import { createEmptyProject } from '../model/factories';
import { createRichProject } from '../testing/richProject';
import { remapIdsForMerge } from './importExport';

const scripted = vi.mocked(newId);
let realNewId: (prefix?: string) => string;

beforeEach(async () => {
  realNewId = (await vi.importActual<typeof import('../../utils/id')>('../../utils/id')).newId;
});
afterEach(() => {
  scripted.mockReset();
  scripted.mockImplementation(realNewId);
});

const clone = (value: unknown): any => JSON.parse(JSON.stringify(value));

const rich = createRichProject();
const template = clone(Object.values(rich.project.views[rich.rootId].nodes)[0]);

/** A tiny project whose root view holds nodes with exactly these ids. */
function projectWithNodes(ids: string[]): any {
  const project = clone(createEmptyProject());
  const view = project.views[project.rootViewId];
  for (const id of ids) {
    view.nodes[id] = { ...clone(template), id, portal: null, subgraph: null, buttons: [], data: [] };
    view.zOrder.push(id);
  }
  return project;
}

const nodeIds = (project: any): string[] => Object.values<any>(project.views).flatMap((view) => Object.keys(view.nodes));

describe('remapIdsForMerge picks genuinely fresh ids', () => {
  it('never takes an id that the incoming project already uses', () => {
    const existing = projectWithNodes(['n0']);
    const incoming = clone(existing);
    incoming.views[incoming.rootViewId].nodes.node_extra = { ...clone(template), id: 'node_extra', portal: null, subgraph: null, buttons: [], data: [] };
    incoming.views[incoming.rootViewId].zOrder.push('node_extra');
    // view -> fine; first node candidate collides with an incoming id, so a second one is drawn
    scripted.mockReturnValueOnce('view_fresh').mockReturnValueOnce('node_extra').mockReturnValueOnce('node_unique');
    const result: any = remapIdsForMerge(existing, incoming);
    expect(nodeIds(result)).toEqual(['node_unique', 'node_extra']);
    expect(result.rootViewId).toBe('view_fresh');
  });

  it('never takes an id that the existing project already uses', () => {
    const existing = projectWithNodes(['n0', 'node_taken']);
    const incoming = clone(existing);
    scripted.mockReturnValueOnce('view_fresh').mockReturnValueOnce('node_taken').mockReturnValueOnce('node_a').mockReturnValueOnce('node_b');
    const result: any = remapIdsForMerge(existing, incoming);
    expect(nodeIds(result)).toEqual(['node_a', 'node_b']);
  });

  it('never hands out the same fresh id twice in one merge', () => {
    const existing = projectWithNodes(['n0', 'n1']);
    const incoming = clone(existing);
    scripted.mockReturnValueOnce('view_fresh').mockReturnValueOnce('node_dup').mockReturnValueOnce('node_dup').mockReturnValueOnce('node_other');
    const result: any = remapIdsForMerge(existing, incoming);
    expect(nodeIds(result)).toEqual(['node_dup', 'node_other']);
  });

  it('draws new ids with the prefix of the kind of object being renamed', () => {
    const existing = projectWithNodes(['n0']);
    const incoming = clone(existing);
    scripted.mockClear(); // building the projects drew ids too
    remapIdsForMerge(existing, incoming);
    expect(scripted.mock.calls.map(([prefix]) => prefix)).toEqual(['view_', 'node_']);
  });

  it('only draws ids for what collides', () => {
    const existing = projectWithNodes(['n0']);
    const incoming = projectWithNodes(['m0']);
    incoming.rootViewId = 'other_view';
    incoming.views = { other_view: { ...incoming.views[Object.keys(incoming.views)[0]], id: 'other_view' } };
    scripted.mockClear();
    expect(remapIdsForMerge(existing, incoming)).toBe(incoming);
    expect(scripted).not.toHaveBeenCalled();
  });
});
