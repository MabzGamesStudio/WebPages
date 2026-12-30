import { useState } from 'react';
import { useStore } from '../model/store';
import { HINTS, typed, finish } from '../canvas/tools';
import { fmt } from '../io/svgExport';

export default function StatusBar() {
  const cursor = useStore((s) => s.cursor);
  const tool = useStore((s) => s.tool);
  const message = useStore((s) => s.message);
  const precision = useStore((s) => s.settings.precision);
  const [input, setInput] = useState('');
  const drawing = !['select', 'pan', 'fill', 'trim', 'extend', 'fillet'].includes(tool);
  return (
    <footer className="statusbar">
      {drawing && (
        <form onSubmit={(e) => { e.preventDefault(); if (typed(input)) setInput(''); }}>
          <input id="command" aria-label="Coordinate input" value={input} autoComplete="off" spellCheck={false}
            placeholder="x,y  @dx,dy  len<angle" onChange={(e) => setInput(e.target.value)} />
          <button type="submit">Enter</button>
          {(tool === 'polyline' || tool === 'bezier') && (
            <>
              <button type="button" onClick={() => finish()}>Finish</button>
              <button type="button" onClick={() => finish(true)}>Close shape</button>
            </>
          )}
        </form>
      )}
      <span className="hint" role="status">{message || HINTS[tool]}</span>
      <span className="coords">{cursor ? `X ${fmt(cursor.x, precision)}  Y ${fmt(cursor.y, precision)}` : ''}</span>
    </footer>
  );
}
