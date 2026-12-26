import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/factories';
import { ProjectFileError } from './errors';
import { loadProjectFromJson, serializeProject } from './serialize';

const withExtra = (extra: unknown) => ({ ...createEmptyProject(), extra }) as any;

function nested(levels: number, wrap: (inner: unknown) => unknown): unknown {
  let value: unknown = 1;
  for (let i = 0; i < levels; i += 1) value = wrap(value);
  return value;
}

describe('serializeProject limits', () => {
  it('saves data nested 200 levels deep and refuses 201 (arrays and objects alike)', () => {
    expect(() => serializeProject(withExtra(nested(200, (inner) => [inner])))).not.toThrow();
    expect(() => serializeProject(withExtra(nested(200, (inner) => ({ k: inner }))))).not.toThrow();
    expect(() => serializeProject(withExtra(nested(201, (inner) => [inner])))).toThrow(ProjectFileError);
    expect(() => serializeProject(withExtra(nested(201, (inner) => ({ k: inner }))))).toThrow(/nested too deeply to save \(at extra/);
  });

  it('names the path of a non-finite number inside arrays and objects', () => {
    expect(() => serializeProject(withExtra({ list: [1, [2, Number.NaN]] }))).toThrow('Cannot save: "extra.list[1][1]" is not a finite number.');
    expect(() => serializeProject(withExtra([Number.POSITIVE_INFINITY]))).toThrow('Cannot save: "extra[0]" is not a finite number.');
    expect(() => serializeProject({ ...createEmptyProject(), name: Number.NaN } as any)).toThrow('Cannot save: "name" is not a finite number.');
    expect(() => serializeProject(withExtra({ a: { b: Number.NEGATIVE_INFINITY } }))).toThrow('Cannot save: "extra.a.b" is not a finite number.');
  });

  it('saves finite numbers, including zero, negatives and huge values', () => {
    const text = serializeProject(withExtra([0, -0, -1.5, 1e300, Number.MAX_SAFE_INTEGER]));
    expect(JSON.parse(text).extra).toEqual([0, 0, -1.5, 1e300, Number.MAX_SAFE_INTEGER]);
  });
});

describe('loadProjectFromJson: invalid JSON', () => {
  it('reports the parser\'s own explanation, without an error class name in front', () => {
    let message = '';
    try {
      loadProjectFromJson('{"a": ');
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectFileError);
      message = (error as Error).message;
    }
    expect(message).toMatch(/^The file is not valid JSON \(.+\)\.$/);
    expect(message).not.toContain('SyntaxError');
    expect(message.length).toBeGreaterThan('The file is not valid JSON ().'.length);
  });

  it('strips exactly one leading byte order mark', () => {
    const json = serializeProject(createEmptyProject());
    expect(loadProjectFromJson(`﻿${json}`).project.id).toBe(createEmptyProject().id.length > 0 ? JSON.parse(json).id : '');
    expect(() => loadProjectFromJson(`﻿﻿${json}`)).toThrow(/not valid JSON/);
    expect(() => loadProjectFromJson(` ﻿${json}`)).toThrow(/not valid JSON/);
  });

  it('accepts surrounding whitespace and a compact one-line file', () => {
    const json = serializeProject(createEmptyProject(), { pretty: false });
    expect(json).not.toContain('\n');
    expect(() => loadProjectFromJson(`\n  ${json}\n`)).not.toThrow();
  });
});
