/** Associative region fills: built from boundary objects and rebuilt when they change. */
import { v, polar, rad, dist } from '../geom/vec';
import { findFaces, Face, Tagged } from '../geom/region';
import { insidePaths } from '../geom/inside';
import type { Doc, FillLink, Shape } from './types';
import { toPaths, uid } from './shapes';

type PathShape = Extract<Shape, { type: 'path' }>;
export const isLinked = (s: Shape): s is PathShape & { link: FillLink } => s.type === 'path' && !!s.link;
const bounds = (s: Shape) => s.type !== 'text' && !isLinked(s) && s.name !== 'Region';

function facesOf(doc: Doc, shapes: Shape[]): Face[] {
  // Infinite lines are clipped to a generous window around the artboard.
  const reach = (doc.artboard.width + doc.artboard.height) * 3;
  const items: Tagged[] = shapes.flatMap((s, tag) => (s.type === 'xline'
    ? [{ seg: { k: 'L' as const, a: polar(s.p, -reach, rad(s.angle)), b: polar(s.p, reach, rad(s.angle)) }, tag }]
    : toPaths(s).flatMap((q) => q.segs.map((seg) => ({ seg, tag })))));
  return findFaces(items);
}

function linkFor(face: Face, shapes: Shape[]): FillLink {
  const used = [...face.tags].map((t) => shapes[t]);
  const inside: Record<string, boolean> = {};
  for (const s of used) {
    const paths = toPaths(s);
    if (paths.length && paths.every((p) => p.closed)) inside[s.id] = insidePaths(paths, face.inner);
  }
  return { ids: used.map((s) => s.id), inside, area: face.area, centre: face.centre };
}

export function makeRegion(doc: Doc, p: { x: number; y: number }) {
  const shapes = doc.shapes.filter((s) => s.visible && bounds(s));
  const face = facesOf(doc, shapes).filter((f) => f.contains(v(p.x, p.y))).sort((a, b) => a.area - b.area)[0];
  return face ? { paths: face.paths, link: linkFor(face, shapes) } : null;
}

/** The face that best matches what the region was: same side of each object, then closest. */
function refill(doc: Doc, link: FillLink) {
  const shapes = doc.shapes.filter((s) => link.ids.includes(s.id));
  let best: { face: Face; link: FillLink } | null = null, score = Infinity;
  for (const face of facesOf(doc, shapes)) {
    const next = linkFor(face, shapes);
    const wrong = shapes.some((s) => s.id in link.inside && insidePaths(toPaths(s), face.inner) !== link.inside[s.id]);
    if (wrong) continue;
    const missing = link.ids.filter((id) => !next.ids.includes(id)).length;
    const size = Math.sqrt(Math.max(link.area, 1));
    const value = missing * 100 + dist(face.centre, link.centre) / size + Math.abs(face.area - link.area) / Math.max(link.area, 1);
    if (value < score) { score = value; best = { face, link: next }; }
  }
  return best;
}

const geometry = (s: Shape) => JSON.stringify(toPaths(s));

/**
 * @param base the document the edit was derived from
 * @param last the document currently shown (they differ during a drag)
 */
export function syncFills(base: Doc, last: Doc, next: Doc): Doc {
  if (next.shapes === base.shapes || !next.shapes.some(isLinked)) return next;
  const before = new Map(base.shapes.map((s) => [s.id, s]));
  const now = new Map(next.shapes.map((s) => [s.id, s]));
  const shown = new Map(last.shapes.map((s) => [s.id, s]));
  let changed = false;
  const shapes = next.shapes.map((s): Shape => {
    if (!isLinked(s)) return s;
    const old = before.get(s.id);
    if (!old || old.type !== 'path') return s;
    const moved = s.link.ids.some((id) => {
      const a = before.get(id), b = now.get(id);
      return !b || (a !== b && (!a || geometry(a) !== geometry(b)));
    });
    if (!moved) {
      // Reshaping a region by hand detaches it.
      if (s.paths === old.paths) return s;
      changed = true;
      return { ...s, link: undefined };
    }
    changed = true;
    if (s.link.ids.some((id) => !now.has(id))) return { ...s, link: undefined };
    if (s.fieldLocks?.some((k) => !/^(stroke\.|fills\.|opacity$|construction$|name$)/.test(k))) return s;
    const hint = shown.get(s.id);
    const link = hint && isLinked(hint) ? hint.link : s.link;
    const found = refill(next, link);
    // No matching enclosure: show nothing, but stay linked so it returns when the gap closes.
    return found ? { ...s, paths: found.face.paths, link: found.link } : { ...s, paths: [], link };
  });
  return changed ? { ...next, shapes } : next;
}

/** Point linked fills at the pieces that replaced their boundary objects (trim, explode, fillet…). */
export function relink(shapes: Shape[], removed: string[], inserted: Shape[]): Shape[] {
  const added = inserted.filter(bounds).map((s) => s.id);
  return shapes.map((s) => {
    if (!isLinked(s) || !s.link.ids.some((id) => removed.includes(id))) return s;
    const ids = [...new Set([...s.link.ids.filter((id) => !removed.includes(id)), ...added])];
    const inside = Object.fromEntries(Object.entries(s.link.inside).filter(([id]) => ids.includes(id)));
    return { ...s, link: { ...s.link, ids, inside } };
  });
}

/** Copies with fresh ids. A copied fill follows the copied boundary, or none at all. */
export function cloneShapes(list: Shape[], change: (s: Shape) => Shape = (s) => s): Shape[] {
  const ids = new Map(list.map((s) => [s.id, uid()]));
  return list.map((source) => {
    const s = { ...change(structuredClone(source)), id: ids.get(source.id)! } as Shape;
    if (!isLinked(s)) return s;
    if (!s.link.ids.every((id) => ids.has(id))) return { ...s, link: undefined };
    return {
      ...s,
      link: { ...s.link, ids: s.link.ids.map((id) => ids.get(id)!), inside: Object.fromEntries(Object.entries(s.link.inside).map(([id, x]) => [ids.get(id)!, x])) },
    };
  });
}
