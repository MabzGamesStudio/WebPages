import { useStore, Tool } from '../model/store';
import { setTool } from '../canvas/tools';

export const TOOLS: { id: Tool; name: string; key: string; icon: string }[] = [
  { id: 'select', name: 'Select', key: 'v', icon: 'M6 3l12 10h-7l-4 7z' },
  { id: 'pan', name: 'Pan', key: 'h', icon: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3' },
  { id: 'line', name: 'Segment', key: 'l', icon: 'M5 19L19 5M3 19h4M5 17v4M17 5h4M19 3v4' },
  { id: 'polyline', name: 'Polyline', key: 'p', icon: 'M3 19L8 7l7 9 6-12' },
  { id: 'xline', name: 'Guide line', key: 'i', icon: 'M2 17L22 7M8 14v0M16 10v0' },
  { id: 'circle', name: 'Circle', key: 'c', icon: 'M12 3a9 9 0 1 0 .01 0zM12 12h9' },
  { id: 'circle3', name: '3-pt circle', key: 'C', icon: 'M12 3a9 9 0 1 0 .01 0zM12 3v.1M4.2 16.5v.1M19.8 16.5v.1' },
  { id: 'arc', name: 'Arc', key: 'a', icon: 'M4 19A15 15 0 0 1 19 4M4 19h.1M19 19h.1' },
  { id: 'arc3', name: '3-pt arc', key: 'A', icon: 'M3 18a9 9 0 0 1 18 0M3 18h.1M12 9h.1M21 18h.1' },
  { id: 'ellipse', name: 'Ellipse', key: 'e', icon: 'M12 5c6 0 10 3 10 7s-4 7-10 7-10-3-10-7 4-7 10-7z' },
  { id: 'rect', name: 'Rectangle', key: 'r', icon: 'M4 6h16v12H4z' },
  { id: 'polygon', name: 'Polygon', key: 'y', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z' },
  { id: 'star', name: 'Star', key: 'Y', icon: 'M12 3l2.5 6 6.500.5-5 4.3 1.6 6.4L12 16.800 6.400 20.200 8 13.800 3 9.500 9.500 9z' },
  { id: 'bezier', name: 'Bézier', key: 'b', icon: 'M3 19C8 3 16 21 21 5M3 19h.1M21 5h.1' },
  { id: 'function', name: 'Function', key: 'u', icon: 'M15 4c-4-1-4 3-5 8s-1 9-5 8M6 11h9' },
  { id: 'text', name: 'Text', key: 't', icon: 'M5 5h14M12 5v15M9 20h6' },
  { id: 'fill', name: 'Fill area', key: 'f', icon: 'M5 11l7-7 7 7-7 7zM20 15c2 3 2 5 0 5s-2-2 0-5z' },
  { id: 'trim', name: 'Trim', key: 'm', icon: 'M4 4l16 12M4 20L20 8M5 7v.1M5 17v.1' },
  { id: 'extend', name: 'Extrude', key: 'q', icon: 'M4 5v14M8 12h13M17 8l4 4-4 4' },
  { id: 'fillet', name: 'Fillet', key: 'j', icon: 'M5 3v9c0 5 4 9 9 9h7' },
  { id: 'measure', name: 'Measure', key: 'd', icon: 'M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2' },
];

export default function Toolbar() {
  const tool = useStore((s) => s.tool);
  return (
    <nav className="toolbar" aria-label="Tools">
      {TOOLS.map((t) => (
        <button key={t.id} className={tool === t.id ? 'on' : ''} aria-pressed={tool === t.id}
          title={`${t.name} (${t.key === t.key.toUpperCase() ? 'Shift+' : ''}${t.key.toUpperCase()})`} onClick={() => setTool(t.id)}>
          <svg viewBox="0 0 24 24" aria-hidden><path d={t.icon} /></svg>
          <span>{t.name}</span>
        </button>
      ))}
    </nav>
  );
}
