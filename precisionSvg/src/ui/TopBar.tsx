import { useRef, useState } from 'react';
import { useStore } from '../model/store';
import * as store from '../model/store';
import { saveProject, parseProject, exportSVG, rasterize, download } from '../io/files';
import { importSVG } from '../io/svgImport';
import { toSVG } from '../io/svgExport';
import { fitView, fitSelection, zoomBy } from '../canvas/view';
import { reset } from '../canvas/tools';
import { cloneShapes } from '../model/fills';
import { NumberField, TextField, Select } from './fields';

export default function TopBar({ onHelp }: { onHelp: () => void }) {
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const zoom = useStore((s) => s.view.zoom);
  const settings = useStore((s) => s.settings);
  const tool = useStore((s) => s.tool);
  const artboard = useStore((s) => s.doc.artboard);
  const [name, setName] = useState('logo');
  const [exporting, setExporting] = useState(false);
  const [format, setFormat] = useState<'svg' | 'png' | 'jpg'>('png');
  const [width, setWidth] = useState<number | null>(null);
  const openInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const w = Math.round(width ?? artboard.width * 2);
  const h = Math.max(1, Math.round((w * artboard.height) / artboard.width));
  const set = (patch: Partial<typeof settings>) => store.set({ settings: { ...settings, ...patch } });

  const read = async (file: File, merge: boolean) => {
    try {
      const text = await file.text();
      const doc = /\.svg$/i.test(file.name) || text.trimStart().startsWith('<') ? importSVG(text) : parseProject(text);
      reset();
      if (merge) {
        store.addShapes(cloneShapes(doc.shapes));
      } else {
        store.commit(doc, { selection: [] }, true);
        setName(file.name.replace(/(\.psvg)?\.(json|svg)$/i, ''));
      }
      fitView();
      store.notify(`${merge ? 'Imported' : 'Opened'} ${file.name}`);
    } catch (e) {
      store.notify(`Could not open ${file.name}: ${(e as Error).message}`);
    }
  };
  const pick = (merge: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void read(file, merge);
  };

  const runExport = async () => {
    const doc = store.get().doc;
    try {
      if (format === 'svg') exportSVG(doc, name);
      else download(`${name}-${w}x${h}.${format}`, await rasterize(doc, w, h, format === 'png' ? 'image/png' : 'image/jpeg'));
      store.notify(`Exported ${format.toUpperCase()}`);
      setExporting(false);
    } catch (e) {
      store.notify(`Export failed: ${(e as Error).message}`);
    }
  };

  return (
    <header className="topbar">
      <input className="docname" aria-label="File name" value={name} onChange={(e) => setName(e.target.value.replace(/[\\/:*?"<>|]/g, ''))} />
      <button onClick={() => { reset(); store.commit(store.emptyDoc(), { selection: [] }, true); fitView(); store.notify('New drawing. Undo brings the previous one back.'); }}>New</button>
      <button onClick={() => openInput.current?.click()}>Open</button>
      <button id="save" onClick={() => saveProject(store.get().doc, name)}>Save</button>
      <button onClick={() => importInput.current?.click()}>Import</button>
      <button className="primary" aria-expanded={exporting} onClick={() => setExporting(!exporting)}>Export</button>
      <span className="sep" />
      <button onClick={store.undo} disabled={!past}>Undo</button>
      <button onClick={store.redo} disabled={!future}>Redo</button>
      <span className="sep" />
      <button aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>−</button>
      <button className="zoom" title="Fit artboard (0)" onClick={fitView}>{Math.round(zoom * 100)}%</button>
      <button aria-label="Zoom in" onClick={() => zoomBy(1.25)}>+</button>
      <button title="Zoom to selection (Z)" onClick={fitSelection}>Focus</button>
      <span className="sep" />
      <button aria-pressed={settings.gridSnap} className={settings.gridSnap ? 'on' : ''} onClick={() => set({ gridSnap: !settings.gridSnap })}>Grid snap</button>
      <button aria-pressed={settings.objectSnap} className={settings.objectSnap ? 'on' : ''} onClick={() => set({ objectSnap: !settings.objectSnap })}>Object snap</button>
      <button aria-pressed={settings.outline} className={settings.outline ? 'on' : ''} onClick={() => set({ outline: !settings.outline })}>Wireframe</button>
      {(tool === 'polygon' || tool === 'star') && <NumberField k="settings.sides" label={tool === 'star' ? 'Points' : 'Sides'} min={3} max={360} value={settings.sides} onChange={(n) => set({ sides: Math.round(n) })} />}
      {tool === 'fillet' && <NumberField k="settings.filletRadius" label="Fillet radius" min={0.001} value={settings.filletRadius} onChange={(filletRadius) => set({ filletRadius })} />}
      <button onClick={onHelp}>Help</button>
      <button data-safe-space-open title="Safe screen space" type="button">Safe space</button>
      <input ref={openInput} type="file" accept=".json,.svg,image/svg+xml,application/json" hidden onChange={pick(false)} />
      <input ref={importInput} type="file" accept=".svg,.json,image/svg+xml,application/json" hidden onChange={pick(true)} />
      {exporting && (
        <div className="popover">
          <Select label="Format" value={format} onChange={setFormat} options={[['svg', 'SVG (vector)'], ['png', 'PNG'], ['jpg', 'JPG']]} />
          {format !== 'svg' && (
            <>
              <NumberField label="Width px" min={1} max={16000} value={w} onChange={setWidth} />
              <NumberField label="Height px" min={1} max={16000} value={h} onChange={(n) => setWidth((n * artboard.width) / artboard.height)} />
              <div className="row">
                {[1, 2, 4, 8].map((k) => <button key={k} onClick={() => setWidth(artboard.width * k)}>{k}×</button>)}
              </div>
            </>
          )}
          <TextField label="File name" value={name} onChange={setName} />
          <button className="primary" onClick={runExport}>Download {format.toUpperCase()}</button>
          <button onClick={() => { void navigator.clipboard?.writeText(toSVG(store.get().doc)).then(() => store.notify('SVG code copied'), () => store.notify('The browser blocked clipboard access')); }}>Copy SVG code</button>
        </div>
      )}
    </header>
  );
}
