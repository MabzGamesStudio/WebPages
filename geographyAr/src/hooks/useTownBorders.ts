import { useCallback, useEffect, useMemo, useState } from 'react';
import { bboxAround, bboxCovers, fetchTownShapes, type Bbox, type TownShape } from '../geo/townBorders';
import { buildHit, makeRegion, type Region } from '../geo/regions';
import type { LatLon } from '../geo/wgs84';
import * as storage from '../storage';

/** Largest area fetched in one go: beyond this the download gets very big. */
export const MAX_TOWN_RADIUS = 100_000;
const SIZES = [15_000, 30_000, 55_000, 85_000, MAX_TOWN_RADIUS];
const KEEP = 6;

interface Area {
  key: string;
  bbox: Bbox;
  saved: number;
  towns: TownShape[];
}

/** All rings of a town are tested together, so enclaves stay holes. */
function makeTown(t: TownShape): Region {
  const region = makeRegion(
    `town:${t.id}`,
    'town',
    t.name,
    t.rings.map((r) => [r]),
  );
  return { ...region, parts: [buildHit(t.rings)] };
}

export type TownStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Town borders covering `radius` metres around `origin`: from this device if
 * already saved, otherwise downloaded (when allowed) and then saved.
 */
export function useTownBorders(origin: LatLon | null, radius: number | null, server: string, auto: boolean) {
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [status, setStatus] = useState<TownStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    void storage.getAll<Area>('towns').then(setAreas);
  }, []);

  const size = radius === null ? null : (SIZES.find((s) => s >= radius) ?? MAX_TOWN_RADIUS);
  const needed = useMemo(
    () => (origin && radius !== null ? bboxAround(origin, Math.min(radius, MAX_TOWN_RADIUS)) : null),
    [origin?.lat, origin?.lon, radius === null ? null : Math.min(radius, MAX_TOWN_RADIUS)],
  );
  const saved = needed && areas?.filter((a) => bboxCovers(a.bbox, needed)).sort((a, b) => b.saved - a.saved)[0];
  const missing = Boolean(needed && areas && !saved);
  // One download per area size and ~5 km of movement, not one per slider tick.
  const wanted =
    missing && origin && size && (auto || manual)
      ? JSON.stringify({ lat: Math.round(origin.lat * 20) / 20, lon: Math.round(origin.lon * 20) / 20, size })
      : null;

  useEffect(() => {
    if (!wanted) {
      setStatus('idle');
      return;
    }
    const { lat, lon, size } = JSON.parse(wanted);
    // Extra margin covers the rounding above and short walks.
    const bbox = bboxAround({ lat, lon }, size + 6_000);
    const controller = new AbortController();
    setError(null);
    setStatus('loading');
    const timer = setTimeout(() => {
      fetchTownShapes(bbox, server, controller.signal)
        .then(async (towns) => {
          const area: Area = { key: bbox.join(','), bbox, saved: Date.now(), towns };
          setStatus('ready');
          setManual(false);
          setAreas((all) => [...(all ?? []).filter((a) => a.key !== area.key), area]);
          await storage.put('towns', area.key, area);
          // Forget the oldest areas so storage does not grow without limit.
          const stored = await storage.getAll<Area>('towns');
          for (const old of stored.sort((a, b) => b.saved - a.saved).slice(KEEP)) {
            await storage.remove('towns', old.key);
          }
        })
        .catch((e: Error) => {
          if (controller.signal.aborted) return;
          setStatus('error');
          setError(e instanceof TypeError ? 'Could not reach the town border server.' : e.message);
        });
    }, 800);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, server, attempt]);

  // Keep showing the previous outlines while a bigger area is on its way.
  const shown = saved || (needed && areas?.find((a) => bboxCovers(a.bbox, bboxAround(origin!, 1))));
  const regions = useMemo<Region[]>(
    () =>
      (shown ? shown.towns : [])
        .map((t) => ({ region: makeTown(t), level: t.level }))
        // Villages (8) sit inside townships (7): try the most specific first.
        .sort((a, b) => b.level - a.level || a.region.area - b.region.area)
        .map((x) => x.region),
    [shown ? shown.key : '', shown ? shown.saved : 0],
  );

  const retry = useCallback(() => {
    setManual(true);
    setAttempt((n) => n + 1);
  }, []);
  const forget = useCallback(async () => {
    await storage.clear('towns').catch(() => {});
    setAreas([]);
  }, []);

  return {
    regions,
    /** True when the outlines cover the whole requested radius. */
    covered: Boolean(saved),
    missing,
    status,
    error,
    retry,
    forget,
    savedAreas: areas?.length ?? 0,
  };
}
