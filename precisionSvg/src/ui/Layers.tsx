import { useStore } from '../model/store';
import * as store from '../model/store';
import type { Shape } from '../model/types';

export default function Layers() {
  const shapes = useStore((s) => s.doc.shapes);
  const selection = useStore((s) => s.selection);
  const toggle = (id: string, key: 'visible' | 'locked') => store.updateShapes([id], (s) => ({ ...s, [key]: !s[key] }) as Shape);
  return (
    <div className="layers">
      {!shapes.length && <p className="note">Nothing drawn yet. Objects appear here, topmost first.</p>}
      {[...shapes].reverse().map((s) => (
        <div key={s.id} className={`row${selection.includes(s.id) ? ' on' : ''}`}>
          <button className="name" onClick={(e) => store.set({
            selection: e.shiftKey || e.ctrlKey || e.metaKey
              ? selection.includes(s.id) ? selection.filter((x) => x !== s.id) : [...selection, s.id]
              : [s.id],
          })}>
            <i style={{ background: s.fills[0] ? (s.fills[0].type === 'solid' ? s.fills[0].color : s.fills[0].stops[0].color) : 'transparent', borderColor: s.construction ? '#0891b2' : s.stroke.color }} />
            {s.name}
          </button>
          <button aria-pressed={!s.visible} title="Show or hide" onClick={() => toggle(s.id, 'visible')}>{s.visible ? 'Hide' : 'Show'}</button>
          <button aria-pressed={s.locked} title="Lock or unlock" onClick={() => toggle(s.id, 'locked')}>{s.locked ? 'Unlock' : 'Lock'}</button>
        </div>
      ))}
    </div>
  );
}
