import { useMemo, useState } from 'react';
import type { GraphNode, Id } from '../../types';
import { codeRefOf, dependencyLayers, indexCodebase, type CodeEntry } from '../../core/codebase/dependencies';
import { highlight } from '../../core/codebase/highlight';
import { kindOfKey, pathOfKey } from '../../core/codebase/keys';
import { own } from '../../core/model/queries';
import { newId } from '../../utils/id';
import { revealNode } from '../../store/buttonCommands';
import { useDialogStore, type DialogRequest } from '../../store/dialogStore';
import { mutateActive } from '../../store/mutator';
import { useActiveProject } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { Button } from './Button';
import { NumberInput } from './NumberInput';

type Request = Extract<DialogRequest, { kind: 'code' | 'notes' | 'deps' }>;

const textOf = (node: GraphNode, name: string): string => {
  const entry = node.data.find((e) => e.name === name && e.kind === 'raw');
  return entry?.kind === 'raw' && typeof entry.value === 'string' ? entry.value : '';
};

/** How a dependency is written: the name, and the file it is in. */
function labelOf(key: string): { name: string; where: string } {
  const kind = kindOfKey(key);
  const tail = key.slice(key.indexOf(':') + 1);
  if (kind === 'package') return { name: tail, where: 'package' };
  if (kind === 'symbol') return { name: tail.slice(tail.indexOf('#') + 1), where: pathOfKey(key) };
  if (kind === 'module') return { name: '(top-level code)', where: tail };
  const cut = tail.lastIndexOf('/');
  return { name: tail.slice(cut + 1) + (kind === 'dir' ? '/' : ''), where: tail.slice(0, Math.max(0, cut)) };
}

function Code({ node }: { node: GraphNode }) {
  const ref = codeRefOf(node);
  const code = textOf(node, 'code');
  if (code === '') return <p className="hg-hint">There is no code stored for this.</p>;
  const first = ref?.line ?? 1;
  const lines = code.split('\n');
  return (
    <div className="hg-code">
      <pre className="hg-code__numbers" aria-hidden="true">{lines.map((_, i) => first + i).join('\n')}</pre>
      <pre className="hg-code__text">
        {highlight(code).map((token, i) => (token.kind === 'plain' ? token.text : <span key={i} className={`hg-tok--${token.kind}`}>{token.text}</span>))}
      </pre>
    </div>
  );
}

function Notes({ node, viewId }: { node: GraphNode; viewId: Id }) {
  const editing = useUiStore((s) => s.mode) === 'edit';
  const saved = textOf(node, 'notes');
  const [draft, setDraft] = useState(saved);
  const comments = textOf(node, 'comments');

  const save = (): void => {
    mutateActive('Edit notes', (project) => {
      const target = project.views[viewId]?.nodes[node.id];
      if (!target) return;
      const entry = target.data.find((e) => e.name === 'notes' && e.kind === 'raw');
      if (entry?.kind === 'raw') entry.value = draft;
      else target.data.push({ id: newId('data_'), name: 'notes', kind: 'raw', valueType: 'text', value: draft });
    });
  };

  return (
    <>
      <h3 className="hg-section-title">Comments in the code</h3>
      {comments ? <pre className="hg-code__comments hg-tok--comment">{comments}</pre> : <p className="hg-hint">No comments.</p>}
      <h3 className="hg-section-title">Notes</h3>
      <textarea className="hg-code__notes" aria-label="Notes" value={draft} readOnly={!editing} rows={5} onChange={(e) => setDraft(e.target.value)} />
      {editing ? (
        <div className="hg-row">
          <Button variant="primary" disabled={draft === saved} onClick={save}>Save notes</Button>
        </div>
      ) : (
        <p className="hg-hint">Switch to Edit mode to change notes.</p>
      )}
    </>
  );
}

const BOX = { w: 190, h: 36, column: 270, row: 46 };
const MAX_DRAWN = 600;

function Graph({ node, depth, onDepth }: { node: GraphNode; depth: number; onDepth(depth: number): void }) {
  const project = useActiveProject();
  const ref = codeRefOf(node)!;
  const index = useMemo(() => indexCodebase(project, ref.codebase), [project, ref.codebase]);
  const result = useMemo(() => dependencyLayers(index, ref.key, depth), [index, ref.key, depth]);
  const total = result.layers.reduce((sum, layer) => sum + layer.length, 0);

  // columns: the start, then one per layer
  let room = MAX_DRAWN;
  const columns = [[ref.key], ...result.layers].map((keys) => {
    const drawn = keys.slice(0, Math.max(0, room));
    room -= drawn.length;
    return drawn;
  });
  const at = new Map<string, { x: number; y: number }>();
  columns.forEach((keys, c) => keys.forEach((key, r) => at.set(key, { x: c * BOX.column, y: r * BOX.row })));
  const width = columns.length * BOX.column;
  const height = Math.max(1, ...columns.map((c) => c.length)) * BOX.row;

  const open = (key: string): void => {
    const entry: CodeEntry | undefined = index.get(key);
    if (entry) revealNode(entry);
  };

  return (
    <>
      <div className="hg-row hg-code__depth">
        <label className="hg-row">
          Layers
          <NumberInput value={depth} min={1} max={50} onChange={(n) => onDepth(Math.max(1, Math.min(50, Math.round(n) || 1)))} />
        </label>
        <Button onClick={() => onDepth(1)} disabled={depth === 1}>Direct only</Button>
        <span className="hg-hint">
          {total === 0 ? 'No dependencies.' : `${total} dependenc${total === 1 ? 'y' : 'ies'} in ${result.layers.length} layer${result.layers.length === 1 ? '' : 's'}${result.more ? '; there are more further down' : ''}.`}
        </span>
      </div>
      {total > 0 && (
        <div className="hg-code__graph">
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
            {result.links.map(([from, to], i) => {
              const a = at.get(from);
              const b = at.get(to);
              if (!a || !b) return null;
              const x1 = a.x + BOX.w;
              const y1 = a.y + BOX.h / 2;
              const y2 = b.y + BOX.h / 2;
              // an edge back to the same or an earlier layer loops in from the left
              const bend = b.x > a.x ? (b.x - x1) / 2 : 50;
              return <path key={i} className="hg-code__edge" d={`M${x1} ${y1} C${x1 + bend} ${y1} ${b.x - bend} ${y2} ${b.x} ${y2}`} />;
            })}
            {[...at].map(([key, p]) => {
              const { name, where } = labelOf(key);
              const clickable = index.has(key);
              return (
                <g
                  key={key}
                  transform={`translate(${p.x} ${p.y})`}
                  className={`hg-code__box hg-code__box--${kindOfKey(key)}${clickable ? ' is-link' : ''}`}
                  role={clickable ? 'button' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  onClick={() => open(key)}
                  onKeyDown={(e) => e.key === 'Enter' && open(key)}
                >
                  <title>{where ? `${name} — ${where}` : name}</title>
                  <rect width={BOX.w} height={BOX.h} rx={6} />
                  <text x={8} y={15}>{name.length > 26 ? `${name.slice(0, 25)}…` : name}</text>
                  <text x={8} y={29} className="hg-code__where">{where.length > 32 ? `…${where.slice(-31)}` : where}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      {total + 1 > MAX_DRAWN && <p className="hg-hint">Only the first {MAX_DRAWN} are drawn.</p>}
    </>
  );
}

/** The window a codebase node's buttons open: its code, its comments and notes, or its dependencies. */
export function CodeDialog({ dialog }: { dialog: Request }) {
  const project = useActiveProject();
  const close = useDialogStore((s) => s.close);
  const view = own(project.views, dialog.viewId);
  const node = view ? own(view.nodes, dialog.nodeId) : undefined;
  const [depth, setDepth] = useState(dialog.kind === 'deps' ? dialog.depth : 1);
  if (!node) return null;
  const ref = codeRefOf(node);
  const title = { code: 'Code', notes: 'Comments', deps: 'Dependencies' }[dialog.kind];

  return (
    <div className="hg-dialog hg-dialog--code" role="dialog" aria-modal="true" aria-labelledby="hg-dialog-title">
      <header className="hg-code__header">
        <div>
          <h2 className="hg-dialog__title" id="hg-dialog-title">{title}: {node.name}</h2>
          {ref && <span className="hg-hint">{ref.path}{ref.line === null ? '' : `, line ${ref.line}`}</span>}
        </div>
        <Button onClick={close} autoFocus>Close</Button>
      </header>
      {dialog.kind === 'code' && <Code node={node} />}
      {dialog.kind === 'notes' && <Notes node={node} viewId={dialog.viewId} />}
      {dialog.kind === 'deps' && ref && <Graph node={node} depth={depth} onDepth={setDepth} />}
    </div>
  );
}
