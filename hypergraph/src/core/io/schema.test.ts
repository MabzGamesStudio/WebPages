import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../appearance/defaults';
import { createEmptyProject } from '../model/factories';
import { createRichProject } from '../testing/richProject';
import { explainAppearanceProblems, explainShapeProblems, isProjectShape } from './schema';

/** A plain, mutable deep copy to damage in tests. */
const copy = <T,>(value: T): any => JSON.parse(JSON.stringify(value));

describe('project shape', () => {
  it('accepts an empty project and the default settings', () => {
    const project = createEmptyProject();
    expect(explainShapeProblems(project)).toEqual([]);
    expect(isProjectShape(project)).toBe(true);
    expect(explainShapeProblems({ ...project, settings: createDefaultSettings() })).toEqual([]);
  });

  it('accepts a project that uses every persisted feature', () => {
    const { project } = createRichProject();
    expect(explainShapeProblems(project)).toEqual([]);
  });

  it('rejects anything that is not an object', () => {
    for (const value of [null, undefined, 5, 'x', [], true]) {
      expect(isProjectShape(value)).toBe(false);
    }
    expect(explainShapeProblems(null)).toEqual(['(root): expected an object, got null']);
    expect(explainShapeProblems([])).toEqual(['(root): expected an object, got an array']);
  });

  it('names the missing required keys with their path', () => {
    const problems = explainShapeProblems({});
    expect(problems).toContain('schemaVersion: is required');
    expect(problems).toContain('id: is required');
    expect(problems).toContain('views: is required');
    expect(problems).toContain('settings: is required');
    expect(problems).toContain('registry: is required');
  });

  it('reports the path of a wrong type deep inside the graph', () => {
    const project = copy(createRichProject().project);
    const view = project.views[project.rootViewId];
    const nodeId = Object.keys(view.nodes)[0];
    view.nodes[nodeId].position.x = 'left';
    view.nodes[nodeId].tags = [1];
    const problems = explainShapeProblems(project);
    expect(problems).toContain(`views.${project.rootViewId}.nodes.${nodeId}.position.x: expected a finite number, got a string`);
    expect(problems).toContain(`views.${project.rootViewId}.nodes.${nodeId}.tags[0]: expected a string, got a number`);
    expect(problems).toHaveLength(2);
  });

  it('ignores keys it does not know', () => {
    const project = copy(createEmptyProject());
    project.futureFeature = { a: 1 };
    project.views[project.rootViewId].comment = 'hi';
    expect(explainShapeProblems(project)).toEqual([]);
  });

  it('rejects non-finite numbers (1e999 parses to Infinity)', () => {
    const project = JSON.parse(JSON.stringify(createEmptyProject()).replace('"zoom":1', '"zoom":1e999'));
    expect(explainShapeProblems(project)[0]).toMatch(/initialViewport\.zoom: expected a number greater than 0, got Infinity/);
    expect(explainShapeProblems({ ...copy(createEmptyProject()), schemaVersion: 1.5 })).toContain('schemaVersion: expected an integer, got a number');
  });

  it('requires positive zoom, grid size and zoom limits', () => {
    const project = copy(createEmptyProject());
    project.views[project.rootViewId].initialViewport.zoom = 0;
    project.settings.gridSize = -4;
    project.settings.zoomLimits.min = 0;
    const problems = explainShapeProblems(project);
    expect(problems.some((p) => p.includes('initialViewport.zoom') && p.includes('(0)'))).toBe(true);
    expect(problems.some((p) => p.startsWith('settings.gridSize') && p.includes('(-4)'))).toBe(true);
    expect(problems.some((p) => p.startsWith('settings.zoomLimits.min'))).toBe(true);
  });

  it('rejects empty ids and forbidden record keys', () => {
    const project = copy(createEmptyProject());
    project.id = '';
    const problems = explainShapeProblems(project);
    expect(problems).toContain('id: expected a non-empty string id, got an empty string');

    const withKey = copy(createEmptyProject());
    Object.defineProperty(withKey.views, '__proto__', { value: {}, enumerable: true });
    expect(explainShapeProblems(withKey)).toContain('views: the key "__proto__" is not allowed');
  });

  it('caps the list of problems', () => {
    const project = copy(createEmptyProject());
    const view = project.views[project.rootViewId];
    for (let i = 0; i < 100; i += 1) {
      view.nodes[`n${i}`] = { id: `n${i}`, kind: 'node' };
    }
    const problems = explainShapeProblems(project);
    expect(problems).toHaveLength(41);
    expect(problems[40]).toMatch(/^\.\.\.and \d+ more problem\(s\)$/);
  });
});

describe('graph objects', () => {
  const damaged = (change: (project: any, view: any, nodeId: string, edgeId: string) => void): string[] => {
    const project = copy(createRichProject().project);
    const view = project.views[project.rootViewId];
    const nodeId = Object.keys(view.nodes)[0];
    const edgeId = Object.keys(view.edges)[0];
    change(project, view, nodeId, edgeId);
    return explainShapeProblems(project);
  };

  it('checks node and edge discriminators and portal info', () => {
    expect(damaged((_p, v, n) => (v.nodes[n].kind = 'edge'))).toEqual([expect.stringMatching(/\.kind: expected one of "node", got "edge"$/)]);
    expect(damaged((_p, v, _n, e) => (v.edges[e].kind = 'node'))).toEqual([expect.stringMatching(/\.kind: expected one of "edge", got "node"$/)]);
    expect(damaged((_p, v, n) => (v.nodes[n].portal = { role: 'sideways', represents: 'x' }))[0]).toMatch(/portal\.role: expected one of "edgeTail", "edgeHead", "outgoing", "incoming", got "sideways"/);
    expect(damaged((_p, v, n) => (v.nodes[n].portal = { role: 'outgoing', represents: 'e1' }))).toEqual([]);
  });

  it('checks edge endpoints, geometry and badge placement', () => {
    expect(damaged((_p, v, _n, e) => (v.edges[e].tail = 5))[0]).toMatch(/tail: expected a non-empty string id, got a number/);
    expect(damaged((_p, v, _n, e) => (v.edges[e].geometry = { kind: 'spline' }))[0]).toMatch(/geometry\.kind: expected one of "straight", "bezier", "piecewise", got "spline"/);
    expect(damaged((_p, v, _n, e) => (v.edges[e].geometry = { kind: 'bezier', c1: { x: 0, y: 0 } }))).toEqual([expect.stringMatching(/geometry\.c2: is required/)]);
    expect(damaged((_p, v, _n, e) => (v.edges[e].geometry = { kind: 'piecewise', segments: [{ kind: 'arc' }] }))[0]).toMatch(/segments\[0\]\.kind: expected one of "line", "bezier"/);
    expect(damaged((_p, v, _n, e) => (v.edges[e].geometry = { kind: 'piecewise', segments: [{ kind: 'line' }] }))).toEqual([expect.stringMatching(/segments\[0\]\.to: is required/)]);
    expect(damaged((_p, v, _n, e) => (v.edges[e].badgePlacement = 'left'))[0]).toMatch(/badgePlacement/);
  });

  it('allows null for subgraph and info, but not other types', () => {
    expect(damaged((_p, v, n) => (v.nodes[n].subgraph = null))).toEqual([]);
    expect(damaged((_p, v, n) => (v.nodes[n].info = null))).toEqual([]);
    expect(damaged((_p, v, n) => (v.nodes[n].subgraph = 7))[0]).toMatch(/subgraph/);
    expect(damaged((_p, v, n) => (v.nodes[n].info = { fields: ['colour'], dataEntryIds: [] }))[0]).toMatch(/info\.fields\[0\]: expected one of "id", "name"/);
  });

  it('checks buttons', () => {
    expect(damaged((_p, v, n) => (v.nodes[n].buttons[0].visibleIn = 'never'))[0]).toMatch(/buttons\[0\]\.visibleIn/);
    expect(damaged((_p, v, n) => delete v.nodes[n].buttons[0].fill)).toEqual([expect.stringMatching(/buttons\[0\]\.fill: is required/)]);
    expect(damaged((_p, v, n) => (v.nodes[n].buttons[0].fill = { kind: 'solid' }))[0]).toMatch(/buttons\[0\]\.fill\.color: is required/);
    expect(damaged((_p, v, n) => (v.nodes[n].buttons[0].textStyle.maxWidth = 'wide'))[0]).toMatch(/textStyle\.maxWidth: expected a finite number, got a string/);
  });
});

describe('data entries', () => {
  const withEntry = (entry: unknown): string[] => {
    const project = copy(createEmptyProject());
    const view = project.views[project.rootViewId];
    const { project: rich } = createRichProject();
    const node = copy(Object.values(rich.views[rich.rootViewId].nodes)[0]);
    node.data = [entry];
    view.nodes[node.id] = node;
    return explainShapeProblems(project);
  };

  it('accepts every entry kind (see the rich fixture) and rejects an unknown kind', () => {
    expect(withEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'text', value: 'v' })).toEqual([]);
    expect(withEntry({ id: 'x', name: 'x', kind: 'chart' })[0]).toMatch(/data\[0\]\.kind: expected one of "raw", "keyValue", "script", "trigger", "input", got "chart"/);
    expect(withEntry({ name: 'x', kind: 'raw', valueType: 'text', value: 'v' })).toEqual([expect.stringMatching(/data\[0\]\.id: is required/)]);
  });

  it('checks raw, key/value, script and input entries', () => {
    expect(withEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'xml', value: 1 })[0]).toMatch(/valueType/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'keyValue', pairs: { a: () => 1 } })).toEqual([expect.stringMatching(/pairs\.a: expected JSON data, got function/)]);
    expect(withEntry({ id: 'x', name: 'x', kind: 'keyValue', pairs: [] })[0]).toMatch(/pairs: expected an object, got an array/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'script', language: 'python', source: '', params: [] })[0]).toMatch(/language/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'script', language: 'javascript', source: 5, params: [] })[0]).toMatch(/source: expected a string/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'script', language: 'javascript', source: '', params: [{ name: 'p', type: 'date' }] })[0]).toMatch(/params\[0\]\.type/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'input', inputType: 'slider', value: 1 })[0]).toMatch(/inputType/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'input', inputType: 'select', value: 'a', options: ['a', 'b'], min: 'x' })[0]).toMatch(/min: expected a finite number/);
  });

  it('checks JSON values: finite numbers only, limited nesting', () => {
    expect(withEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'json', value: { a: [1, { b: null }] } })).toEqual([]);
    let deep: unknown = 1;
    for (let i = 0; i < 70; i += 1) deep = [deep];
    expect(withEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'json', value: deep })[0]).toMatch(/is nested deeper than 64 levels/);
    const huge = { id: 'x', name: 'x', kind: 'raw', valueType: 'json', value: Number.POSITIVE_INFINITY };
    expect(withEntry(huge)[0]).toMatch(/value: expected a finite number, got Infinity/);
    expect(withEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'json', value: undefined })).toEqual([expect.stringMatching(/value: expected JSON data, got undefined/)]);
  });

  it('checks trigger bindings: sources and actions', () => {
    const binding = (source: unknown, action: unknown, enabled: unknown = true) => ({ id: 't', name: 't', kind: 'trigger', binding: { source, action, enabled } });
    expect(withEntry(binding({ kind: 'viewEnter' }, { kind: 'enterSubgraph' }))).toEqual([]);
    expect(withEntry(binding({ kind: 'global', event: 'tick' }, { kind: 'emit', event: 'x', scope: 'global' }))).toEqual([]);
    expect(withEntry(binding({ kind: 'button', buttonId: 'b' }, { kind: 'playAnimation', animationId: 'a' }))).toEqual([]);
    expect(withEntry(binding({ kind: 'adjacentEdge', event: 'e', tags: ['t'] }, { kind: 'runScript', scriptEntryId: 's', args: { n: 1 } }))).toEqual([]);

    expect(withEntry(binding({ kind: 'hover' }, { kind: 'enterSubgraph' }))[0]).toMatch(/source\.kind: expected one of "global", "adjacentNode", "adjacentEdge", "button", "click", "viewEnter", got "hover"/);
    expect(withEntry(binding({ kind: 'global' }, { kind: 'enterSubgraph' }))).toEqual([expect.stringMatching(/source\.event: is required/)]);
    expect(withEntry(binding({ kind: 'click' }, { kind: 'emit', event: 'x', scope: 'everyone' }))[0]).toMatch(/action\.scope/);
    expect(withEntry(binding({ kind: 'click' }, { kind: 'explode' }))[0]).toMatch(/action\.kind: expected one of "runScript", "emit", "playAnimation", "enterSubgraph"/);
    expect(withEntry(binding({ kind: 'click' }, { kind: 'enterSubgraph' }, 'yes'))[0]).toMatch(/enabled: expected true or false/);
    expect(withEntry(binding({ kind: 'adjacentNode', event: 'e', tags: 'hot' }, { kind: 'enterSubgraph' }))[0]).toMatch(/tags: expected an array/);
    expect(withEntry(binding({ kind: 'click' }, { kind: 'runScript', scriptEntryId: 's', args: { a: Number.POSITIVE_INFINITY } }))[0]).toMatch(/args\.a: expected a finite number/);
  });
});

describe('appearances', () => {
  it('accepts sparse node appearances: any subset of keys, partial union variants', () => {
    expect(explainAppearanceProblems('node', {})).toEqual([]);
    expect(explainAppearanceProblems('node', { opacity: 0.5, size: { w: 10 } })).toEqual([]);
    // an overlay on the default solid fill that does not repeat `kind`
    expect(explainAppearanceProblems('node', { fill: { color: '#ff0000' } })).toEqual([]);
    expect(explainAppearanceProblems('node', { fill: { kind: 'gradient', gradient: { stops: [{ offset: 0, color: '#fff' }] } } })).toEqual([]);
    expect(explainAppearanceProblems('node', { stroke: { dash: 'dashed' } })).toEqual([]);
    expect(explainAppearanceProblems('node', { stroke: { dash: { pattern: [3, 1] } } })).toEqual([]);
    expect(explainAppearanceProblems('node', { label: { style: { fontWeight: 700, maxWidth: null } } })).toEqual([]);
    expect(explainAppearanceProblems('edge', { line: { paint: { kind: 'alongPath', stops: [{ offset: 0, color: '#fff' }] } }, badgeAnchor: 0.3 })).toEqual([]);
  });

  it('rejects wrong types and wrong variants in sparse appearances', () => {
    expect(explainAppearanceProblems('node', { opacity: 'half' })).toEqual(['opacity: expected a finite number, got a string']);
    expect(explainAppearanceProblems('node', { shape: 'blob' })[0]).toMatch(/^shape: expected one of "circle"/);
    expect(explainAppearanceProblems('node', { fill: 'red' })).toEqual(['fill: expected an object, got a string']);
    expect(explainAppearanceProblems('node', { fill: { kind: 'conic' } })[0]).toMatch(/fill\.kind: expected one of "none", "solid", "gradient", got "conic"/);
    expect(explainAppearanceProblems('node', { fill: { color: 5 } })).toEqual(['fill.color: does not fit any "none" / "solid" / "gradient" variant']);
    expect(explainAppearanceProblems('node', { fill: { kind: 'solid', color: 5 } })).toEqual(['fill.color: expected a string, got a number']);
    expect(explainAppearanceProblems('node', { stroke: { dash: 'wavy' } })).toEqual(['stroke.dash: expected "solid", "dotted", "dashed" or { pattern: number[] }, got a string']);
    expect(explainAppearanceProblems('node', { stroke: { dash: { pattern: ['a'] } } })[0]).toMatch(/stroke\.dash: expected/);
    expect(explainAppearanceProblems('node', { size: { w: 'x', h: 1 } })).toEqual(['size.w: expected a finite number, got a string']);
    expect(explainAppearanceProblems('node', { zoomScaling: { text: 1 } })).toEqual(['zoomScaling.text: expected true or false, got a number']);
    expect(explainAppearanceProblems('node', { fill: { kind: 'gradient', gradient: { kind: 'linear', stops: [{ offset: 'x', color: '#fff' }] } } })[0]).toMatch(/fill\.gradient\.stops\[0\]\.offset/);
    expect(explainAppearanceProblems('node', { fill: { kind: 'gradient', gradient: { kind: 'radial', center: { x: 'a' } } } })[0]).toMatch(/gradient\.center\.x/);
    expect(explainAppearanceProblems('edge', { line: { cap: 'pointy' } })[0]).toMatch(/line\.cap/);
    expect(explainAppearanceProblems('edge', { tailHead: { shape: 'arrow' } })[0]).toMatch(/tailHead\.shape/);
    expect(explainAppearanceProblems('edge', { line: { paint: { kind: 'alongPath', stops: 'red' } } })[0]).toMatch(/line\.paint\.stops: expected an array/);
  });

  it('requires complete appearances when partial is false, and accepts the defaults', () => {
    const settings = createDefaultSettings();
    expect(explainAppearanceProblems('node', settings.defaultNodeAppearance, false)).toEqual([]);
    expect(explainAppearanceProblems('edge', settings.defaultEdgeAppearance, false)).toEqual([]);
    expect(explainAppearanceProblems('node', {}, false).length).toBeGreaterThan(5);
    const incomplete: any = copy(settings.defaultNodeAppearance);
    delete incomplete.stroke.width;
    expect(explainAppearanceProblems('node', incomplete, false)).toEqual(['stroke.width: is required']);
    const noKind: any = copy(settings.defaultNodeAppearance);
    delete noKind.fill.kind;
    expect(explainAppearanceProblems('node', noKind, false)).toEqual([expect.stringMatching(/^fill\.kind: expected one of/)]);
  });

  it('checks animation definitions', () => {
    const def = (change: (d: any) => void) => {
      const d = copy({
        id: 'a',
        name: 'A',
        durationMs: 100,
        delayMs: 0,
        loop: 'loop',
        iterations: 3,
        start: { kind: 'manual' },
        tracks: [{ id: 't', property: 'opacity', keyframes: [{ time: 0, value: 0, easing: 'linear' }] }],
      });
      change(d);
      return explainAppearanceProblems('node', { animations: [d] });
    };
    expect(def(() => {})).toEqual([]);
    expect(def((d) => (d.iterations = 'infinite'))).toEqual([]);
    expect(def((d) => (d.start = { kind: 'onTrigger', event: 'go' }))).toEqual([]);
    expect(def((d) => (d.iterations = 'forever'))[0]).toMatch(/iterations: expected a number or "infinite", got a string/);
    expect(def((d) => (d.loop = 'bounce'))[0]).toMatch(/loop/);
    expect(def((d) => (d.start = { kind: 'onTrigger' }))).toEqual([expect.stringMatching(/start\.event: is required/)]);
    expect(def((d) => (d.tracks[0].property = 'shape'))[0]).toMatch(/tracks\[0\]\.property: expected an animatable property such as "opacity" or "line.width", got "shape"/);
    expect(def((d) => (d.tracks[0].property = 7))[0]).toMatch(/got a number/);
    expect(def((d) => (d.tracks[0].keyframes[0].easing = 'wobble'))[0]).toMatch(/easing/);
    expect(def((d) => (d.tracks[0].keyframes[0].value = { fn: Number.NaN }))[0]).toMatch(/value\.fn: expected a finite number/);
  });
});

describe('registry and settings', () => {
  it('requires every registry kind and valid entries', () => {
    const project = copy(createRichProject().project);
    delete project.registry.font;
    expect(explainShapeProblems(project)).toEqual(['registry.font: is required']);

    const entry = copy(createRichProject().project);
    entry.registry.tag.hot.usageCount = 'many';
    entry.registry.tag.hot.kind = 'label';
    const problems = explainShapeProblems(entry);
    expect(problems).toContain('registry.tag.hot.usageCount: expected a finite number, got a string');
    expect(problems.some((p) => p.startsWith('registry.tag.hot.kind: expected one of "tag", "color"'))).toBe(true);
  });

  it('validates tag styles as sparse appearances', () => {
    const project = copy(createRichProject().project);
    project.registry.tag.hot.style.node.opacity = 'x';
    expect(explainShapeProblems(project)).toEqual(['registry.tag.hot.style.node.opacity: expected a finite number, got a string']);
  });

  it('checks settings', () => {
    const project = copy(createEmptyProject());
    project.settings.animationsEnabled = 'yes';
    project.settings.globalButtons = [{ id: 'g', label: 'Go', event: 'go', corner: 'middle' }];
    project.settings.globalTriggers = [{ id: 't', event: 'go' }];
    delete project.settings.defaultNodeAppearance.opacity;
    const problems = explainShapeProblems(project);
    expect(problems).toContain('settings.animationsEnabled: expected true or false, got a string');
    expect(problems.some((p) => p.startsWith('settings.globalButtons[0].corner: expected one of "top-left"'))).toBe(true);
    expect(problems).toContain('settings.globalTriggers[0].label: is required');
    expect(problems).toContain('settings.defaultNodeAppearance.opacity: is required');
  });
});
