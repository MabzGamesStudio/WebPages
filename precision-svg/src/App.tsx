import { useEffect, useState } from 'react';
import CanvasView from './canvas/CanvasView';
import * as tools from './canvas/tools';
import { fitView, fitSelection, zoomBy } from './canvas/view';
import * as store from './model/store';
import { useStore } from './model/store';
import Toolbar, { TOOLS } from './ui/Toolbar';
import TopBar from './ui/TopBar';
import StatusBar from './ui/StatusBar';
import Inspector from './ui/Inspector';
import Layers from './ui/Layers';
import * as act from './ui/actions';

const SHORTCUTS: [string, string][] = [
  ['Scroll / pinch', 'Zoom at pointer'], ['Middle-drag, Space-drag', 'Pan'], ['Shift', 'Lock angle while drawing or dragging'], ['Alt', 'Bypass snapping'],
  ['Type while drawing', '100,50 absolute · @20,0 relative · 80<45 polar · 64 distance'], ['Drag a field label', 'Change the number left/right (Shift ×10, Alt ×0.1)'], ['Padlock on a field', 'No edit can change that value until unlocked'],
  ['Math in any field', '512/3 · 40*phi · sqrt(2)*64'],
  ['Enter / right-click', 'Finish a polyline or Bézier'], ['Esc', 'Cancel, then return to Select'], ['Ctrl/⌘ Z, Shift+Z', 'Undo, redo'],
  ['Ctrl/⌘ C X V D A', 'Copy, cut, paste, duplicate, select all'], ['Ctrl/⌘ S', 'Save project file'], ['Delete', 'Remove selection'],
  ['Arrows, Shift+Arrows', 'Nudge by 1 or by grid size'], ['[ and ]', 'Lower, raise'], ['0 / Z', 'Fit artboard / fit selection'],
  ['G / S / O / X', 'Grid, grid snap, object snap, construction mode'], ['Box select', 'Left→right: fully inside. Right→left: touching.'],
  ['Fill area', 'Fills follow their boundary objects; reshaping or moving a fill by itself detaches it'],
  ['Extrude (Q)', 'Click a line or arc end, or a straight side, then a point or curve. Click the same spot twice for the next intersection.'],
  ['Trim (M)', 'Removes one edge, or the piece between intersections'], ['Text', 'Enter adds a line; click outside or Ctrl/⌘+Enter to apply'],
  ['Angles', 'Degrees, clockwise from the +X axis (SVG coordinates, +Y down).'],
];

export default function App() {
  const [help, setHelp] = useState(false);
  const [tab, setTab] = useState<'props' | 'layers'>('props');
  const [panel, setPanel] = useState(false);
  const count = useStore((s) => s.doc.shapes.length);
  const selected = useStore((s) => s.selection.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName);
      const mod = e.ctrlKey || e.metaKey;
      const s = store.get();
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); document.getElementById('save')?.click(); return; }
      if (e.key === 'Escape') {
        setHelp(false);
        if (typing) target.blur();
        else if (tools.draft.points.length || tools.draft.nodes.length) { tools.reset(); store.set({ message: '' }); }
        else if (s.tool !== 'select') tools.setTool('select');
        else store.set({ selection: [] });
        return;
      }
      if (typing) return;
      const k = e.key.toLowerCase();
      if (mod) {
        const run: Record<string, () => void> = {
          z: e.shiftKey ? store.redo : store.undo, y: store.redo, c: act.copy, x: act.cut, v: () => act.paste(), d: act.duplicate, a: act.selectAll,
        };
        if (run[k]) { e.preventDefault(); run[k](); }
        return;
      }
      if (e.altKey) return;
      // Digits and coordinate symbols go straight to the command line.
      const command = document.getElementById('command');
      const midDraw = tools.draft.points.length > 0 || tools.draft.nodes.length > 0;
      if (command && (/^[@(.<-]$/.test(e.key) || /^\d$/.test(e.key)) && (midDraw || e.key !== '0')) { command.focus(); return; }
      if (e.key === 'Enter') { tools.finish(); return; }
      if (e.key === 'Backspace' && midDraw) { e.preventDefault(); if (tools.draft.nodes.length) tools.draft.nodes.pop(); else tools.draft.points.pop(); store.set({}); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); act.remove(); return; }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const d = e.shiftKey ? s.settings.gridSize : 1;
        act.move(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
        return;
      }
      const set = (patch: Partial<typeof s.settings>) => store.set({ settings: { ...s.settings, ...patch } });
      if (k === 'g') set({ gridVisible: !s.settings.gridVisible });
      else if (k === 's') set({ gridSnap: !s.settings.gridSnap });
      else if (k === 'o') set({ objectSnap: !s.settings.objectSnap });
      else if (k === 'x') store.set({ style: { ...s.style, construction: !s.style.construction }, message: `Construction mode ${s.style.construction ? 'off' : 'on'}` });
      else if (k === '0') fitView();
      else if (k === 'z') fitSelection();
      else if (k === '+' || k === '=') zoomBy(1.25);
      else if (k === '_') zoomBy(0.8);
      else if (k === '[') act.reorder('down');
      else if (k === ']') act.reorder('up');
      else {
        const tool = TOOLS.find((t) => t.key === e.key) ?? TOOLS.find((t) => t.key === k);
        if (tool) tools.setTool(tool.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar onHelp={() => setHelp(true)} />
      <Toolbar />
      <main>
        <CanvasView />
        <button className="panel-toggle" onClick={() => setPanel(!panel)}>{panel ? 'Close' : selected ? 'Properties' : 'Settings'}</button>
      </main>
      <aside className={panel ? 'open' : ''}>
        <div className="tabs">
          <button className={tab === 'props' ? 'on' : ''} onClick={() => setTab('props')}>Properties</button>
          <button className={tab === 'layers' ? 'on' : ''} onClick={() => setTab('layers')}>Layers ({count})</button>
        </div>
        {tab === 'props' ? <Inspector /> : <Layers />}
      </aside>
      <StatusBar />
      {help && (
        <div className="modal" onClick={() => setHelp(false)}>
          <div role="dialog" aria-label="Help" onClick={(e) => e.stopPropagation()}>
            <h2>Controls</h2>
            <dl>{SHORTCUTS.map(([k, d]) => <div key={k}><dt>{k}</dt><dd>{d}</dd></div>)}</dl>
            <button className="primary" onClick={() => setHelp(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
