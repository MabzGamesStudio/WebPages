import { useCallback, useEffect, useMemo, useState } from 'react';
import { makeRegion, type PolygonEntry, type Region } from '../geo/regions';
import * as storage from '../storage';

export interface StateIndexEntry {
  code: string;
  country: string;
  count: number;
  bytes: number;
}

interface StateFile {
  code: string;
  country: string;
  states: PolygonEntry[];
}

/** Country names in the state files that differ from the country borders'. */
const ALIASES: Record<string, string> = {
  Czechia: 'Czech Republic',
  Serbia: 'Republic of Serbia',
  Tanzania: 'United Republic of Tanzania',
  Bahamas: 'The Bahamas',
  eSwatini: 'Swaziland',
  'Timor-Leste': 'East Timor',
  Congo: 'Republic of the Congo',
  "Côte d'Ivoire": 'Ivory Coast',
  'Guinea-Bissau': 'Guinea Bissau',
  'Cabo Verde': 'Cape Verde',
  Macedonia: 'North Macedonia',
  'Hong Kong': 'Hong Kong S.A.R.',
};

export const stateEntryFor = (index: StateIndexEntry[], country: string) =>
  index.find((e) => e.country === country || e.country === ALIASES[country]);

/** State/province borders the user has chosen to keep on this device. */
export function useStates() {
  const [index, setIndex] = useState<StateIndexEntry[]>([]);
  const [files, setFiles] = useState<StateFile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/regions/index.json`)
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setError('Could not load the list of states.'));
    void storage.getAll<StateFile>('states').then(setFiles);
  }, []);

  const download = useCallback(async (code: string) => {
    setBusy(code);
    setError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}data/regions/admin1/${code}.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const file: StateFile = await response.json();
      // If storage is blocked the states still work until the page closes.
      await storage.put('states', code, file).catch(() => setError('Could not save for next time.'));
      setFiles((all) => [...all.filter((f) => f.code !== code), file]);
    } catch {
      setError('Download failed. Check your connection.');
    } finally {
      setBusy(null);
    }
  }, []);

  const removeStates = useCallback(async (code: string) => {
    await storage.remove('states', code).catch(() => {});
    setFiles((all) => all.filter((f) => f.code !== code));
  }, []);

  const regions = useMemo<Region[]>(
    () => files.flatMap((f) => f.states.map((s, i) => makeRegion(`state:${f.code}:${i}`, 'state', s.name, s.polygons))),
    [files],
  );

  return { index, stored: files.map((f) => f.code), regions, busy, error, download, remove: removeStates };
}
