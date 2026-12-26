import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Pretend the editor is at schema 2 so a real upgrade can run through the whole load pipeline.
// (factories build their projects with their own internal constant, so those stay "schema 1" files.)
vi.mock('../model/factories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../model/factories')>()),
  CURRENT_SCHEMA_VERSION: 2,
}));

import { createEmptyProject } from '../model/factories';
import { createRichProject } from '../testing/richProject';
import { MIGRATIONS, type Migration } from './migrate';
import { deserializeProject, loadProjectFromJson, serializeProject } from './serialize';

const table = MIGRATIONS as Record<number, Migration>;

beforeEach(() => {
  table[1] = (p) => ({ ...p, name: `${String(p.name)} (upgraded)` });
});
afterEach(() => {
  delete table[1];
});

describe('loadProjectFromJson across a schema upgrade', () => {
  it('upgrades an old file, stamps the new version and reports where it came from', () => {
    const old = serializeProject({ ...createEmptyProject(), name: 'Old' });
    expect(JSON.parse(old).schemaVersion).toBe(1);
    const result = loadProjectFromJson(old);
    expect(result.migratedFrom).toBe(1);
    expect(result.project.schemaVersion).toBe(2);
    expect(result.project.name).toBe('Old (upgraded)');
    expect(result.issues).toEqual([]);
  });

  it('does not migrate a file that is already current', () => {
    const current = serializeProject({ ...createEmptyProject(), name: 'New', schemaVersion: 2 });
    const result = loadProjectFromJson(current);
    expect(result.migratedFrom).toBeNull();
    expect(result.project.name).toBe('New');
  });

  it('deserializeProject upgrades too', () => {
    expect(deserializeProject(serializeProject({ ...createEmptyProject(), name: 'Old' })).name).toBe('Old (upgraded)');
  });

  it('an upgraded file still goes through repair and the registry resync', () => {
    const { project, rootId, AB } = createRichProject();
    const damaged: any = JSON.parse(serializeProject(project));
    damaged.views[rootId].edges[AB.id].head = 'ghost';
    damaged.registry.tag.hot.usageCount = 99;
    const result = loadProjectFromJson(JSON.stringify(damaged));
    expect(result.migratedFrom).toBe(1);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.project.registry.tag.hot.usageCount).toBe(1);
    expect(result.project.views[rootId].edges[AB.id]).toBeUndefined();
  });
});
