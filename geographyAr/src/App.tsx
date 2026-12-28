import { useEffect, useMemo, useState } from 'react';
import geomagnetism from 'geomagnetism';
import type { Position } from 'geojson';
import ARView, { type Scene } from './components/ARView';
import Minimap from './components/Minimap';
import RingControls, { MAX_RADIUS, MIN_RADIUS } from './components/RingControls';
import SearchPanel from './components/SearchPanel';
import SettingsPanel from './components/SettingsPanel';
import StartScreen from './components/StartScreen';
import { placePlaces, type Target } from './ar/drawPlaces';
import { layersAt, LAYER_KEYS } from './geo/layers';
import { findRegion } from './geo/regions';
import { stateEntryFor, useStates } from './hooks/useStates';
import { MAX_TOWN_RADIUS, useTownBorders } from './hooks/useTownBorders';
import { useResume } from './hooks/useResume';
import { buildLineSet, rebase } from './geo/lines';
import { defaultBand, regionRing, townRing, type RingTown, type Span } from './geo/ring';
import { EARTH_A, formatDistance, geodesic, setUnits, toEnu, wrap360, type LatLon, type Observer } from './geo/wgs84';
import { useCamera } from './sensors/useCamera';
import { useGeolocation } from './sensors/useGeolocation';
import { useOrientation } from './sensors/useOrientation';
import { useSettings } from './settings';
import { useWorldData } from './useWorldData';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const NO_SPANS: Span[] = [];
const NO_TOWNS: RingTown[] = [];
const lineSetOf = (regions: { rings: Position[][] }[]) =>
  regions.length ? buildLineSet(regions.flatMap((r) => r.rings)) : undefined;

export default function App() {
  const { world, towns, water, error: dataError } = useWorldData();
  const [epoch, restart] = useResume();
  const camera = useCamera(epoch);
  const geo = useGeolocation(epoch);
  const orientation = useOrientation(epoch);
  const [settings, update] = useSettings();
  const states = useStates();
  setUnits(settings.units);

  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<'explore' | 'ring'>('explore');
  const [panel, setPanel] = useState<'search' | 'settings' | null>(null);
  const [aligning, setAligning] = useState(false);
  const [target, setTarget] = useState<Target>();
  const [manual, setManual] = useState<LatLon | null>(null);
  const [look, setLook] = useState({ az: 0, el: 0, crowded: 0, sensor: false });
  const [ring, setRing] = useState<{ spans: Span[]; towns: RingTown[]; key: string }>({
    spans: [],
    towns: [],
    key: '',
  });

  const start = () => {
    // Orientation first: iOS only allows its prompt straight from the tap.
    void orientation.start();
    camera.start();
    geo.start();
    setStarted(true);
  };

  // Round to about 5 m so GPS jitter does not redraw the whole world.
  const source = manual ?? geo.fix;
  const lat = source ? Math.round(source.lat * 2e4) / 2e4 : null;
  const lon = source ? Math.round(source.lon * 2e4) / 2e4 : null;
  const origin = useMemo<Observer | null>(
    () => (lat === null || lon === null ? null : { lat, lon, height: settings.eyeHeight }),
    [lat, lon, settings.eyeHeight],
  );

  const declination = useMemo(() => {
    if (lat === null || lon === null) return 0;
    return geomagnetism.model(new Date()).point([lat, lon]).decl;
  }, [lat, lon]);

  const highlightLines = useMemo(() => {
    const country = target?.countryIndex === undefined ? undefined : world?.countries[target.countryIndex];
    return country && buildLineSet(country.rings);
  }, [target, world]);

  // Line sets are re-expressed in place whenever the observer moves.
  const based = useMemo(() => {
    if (!origin || !world) return false;
    rebase(world.borders, origin);
    rebase(world.grid, origin);
    return true;
  }, [origin, world]);
  const highlight = useMemo(() => {
    if (origin && highlightLines) rebase(highlightLines, origin);
    return origin ? highlightLines : undefined;
  }, [origin, highlightLines]);

  const places = useMemo(
    () =>
      origin && world
        ? placePlaces(origin, [...world.countries, ...states.regions, ...water.seas, ...water.lakes], towns)
        : [],
    [origin, world, towns, states.regions, water],
  );

  const targetInfo = useMemo(() => {
    if (!origin || !target) return undefined;
    return { ...geodesic(origin, target), enu: toEnu(origin, target.lat, target.lon) };
  }, [origin, target]);

  const here = useMemo(
    () => (origin && world ? findRegion(world.countries, origin.lat, origin.lon) : null),
    [origin, world],
  );

  const radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, settings.radius));
  const { layers } = settings;
  const order = useMemo(() => layersAt(layers, radius), [layers, radius]);

  // Town outlines: out to the ring in Ring mode, a modest circle in Explore.
  const wantsTowns = mode === 'ring' ? order[0] === 'town' : layers.town.on;
  const townReach = mode === 'ring' ? radius : Math.min(layers.town.max, 25_000);
  const townBorders = useTownBorders(
    origin,
    started && wantsTowns && townReach <= MAX_TOWN_RADIUS ? townReach : null,
    settings.townServer,
    settings.autoTowns,
  );
  // Point towns fill in while there are no outlines for this ring.
  const pillars = order[0] === 'town' && (radius > MAX_TOWN_RADIUS || !townBorders.covered);

  const stateSet = useMemo(() => lineSetOf(states.regions), [states.regions]);
  const townSet = useMemo(() => lineSetOf(townBorders.regions), [townBorders.regions]);
  const stateLines = useMemo(() => {
    if (origin && stateSet) rebase(stateSet, origin);
    return origin ? stateSet : undefined;
  }, [origin, stateSet]);
  const townLines = useMemo(() => {
    if (origin && townSet) rebase(townSet, origin);
    return origin ? townSet : undefined;
  }, [origin, townSet]);

  // Spans are surface distances; the renderer works in straight lines.
  const chord = (d: number) => 2 * EARTH_A * Math.sin(Math.min(Math.PI / 2, d / EARTH_A / 2));
  const windows = Object.fromEntries(
    LAYER_KEYS.map((k) => {
      const layer = layers[k];
      if (!layer.on) return [k, null];
      if (mode !== 'explore' || !settings.limitExplore) return [k, [0, Infinity]];
      // The farthest span runs to the other side of the planet.
      const max = layer.max >= Math.PI * EARTH_A * 0.95 ? Infinity : chord(layer.max) + 1;
      return [k, [chord(layer.min) - 1, max]];
    }),
  ) as Scene['windows'];

  const ringKey = [
    order,
    radius,
    lat,
    lon,
    settings.water,
    pillars,
    towns.length,
    states.regions.length,
    townBorders.regions.length,
    townBorders.regions[0]?.key,
    water.seas.length,
  ].join(':');

  useEffect(() => {
    if (mode !== 'ring' || lat === null || lon === null || !world) return;
    // Wait for the slider to settle before the heavier geometry.
    const timer = setTimeout(() => {
      const at = { lat, lon };
      const sources = { town: townBorders.regions, state: states.regions, country: world.countries, ...water };
      // Without outlines the pillars name the towns, over the next layer's wall.
      const solid = pillars ? order.filter((k) => k !== 'town') : order;
      setRing({
        spans: regionRing(at, radius, solid, sources, settings.water),
        towns: pillars ? townRing(at, radius, defaultBand(radius), towns) : [],
        key: ringKey,
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [mode, lat, lon, world, ringKey]);

  const scene: Scene = {
    mode,
    windows,
    states: stateLines,
    townLines,
    borders: world?.borders,
    grid: world?.grid,
    highlight,
    places,
    spans: ring.spans,
    ringTowns: ring.towns,
    target,
    targetInfo,
    height: settings.eyeHeight,
    ready: based,
  };

  const heading = wrap360(look.az);
  const hereStates = here ? stateEntryFor(states.index, here.name) : undefined;
  const missingStates =
    order[0] === 'state' && hereStates && !states.stored.includes(hereStates.code) ? hereStates : undefined;

  const reset = () => {
    update({ trim: 0, declination: true, eyeHeight: 1.7 });
    setManual(null);
    setAligning(false);
    geo.clear();
    restart();
  };

  const names = new Set(ring.spans.map((s) => s.region.key)).size;
  const summary =
    ring.key !== ringKey
      ? 'updating…'
      : pillars
        ? `${ring.towns.length} towns${look.crowded ? ` · ${look.crowded} hidden, pinch to zoom` : ''}`
        : `${names} name${names === 1 ? '' : 's'} around you`;
  const status = [
    camera.error && `Camera: ${camera.error}`,
    !manual && geo.error && `Location: ${geo.error}`,
    look.sensor && orientation.source === 'relative' && 'No compass: use Align to set north.',
    orientation.accuracy !== null &&
      orientation.accuracy > 20 &&
      `Compass accuracy ±${Math.round(orientation.accuracy)}°: wave the phone in a figure 8.`,
    started && !look.sensor && 'No motion sensor data: drag to look around.',
    look.sensor && !orientation.settled && 'Tip the phone toward the ground to set the compass.',
    townBorders.status === 'loading' && 'Downloading town borders…',
    townBorders.status === 'error' && townBorders.error,
    dataError,
  ].filter(Boolean) as string[];

  return (
    <main className="app">
      {/* A new element after each resume: a reused one can come back the wrong size. */}
      <video key={epoch} ref={camera.videoRef} className="camera" playsInline muted autoPlay />
      {!started ? (
        <StartScreen onStart={start} loading={!world} />
      ) : (
        <>
          <ARView
            videoRef={camera.videoRef}
            poseRef={orientation.poseRef}
            scene={scene}
            settings={settings}
            update={update}
            declination={declination}
            epoch={epoch}
            aligning={aligning}
            onLook={setLook}
          />

          <header className="hud">
            <div className="hud__row">
              <div className="tabs">
                <button aria-pressed={mode === 'explore'} onClick={() => setMode('explore')}>
                  Explore
                </button>
                <button aria-pressed={mode === 'ring'} onClick={() => setMode('ring')}>
                  Ring
                </button>
              </div>
              <button onClick={() => setPanel('search')}>Search</button>
              <button aria-label="Settings" onClick={() => setPanel('settings')}>
                ⚙
              </button>
            </div>
            <p className="hud__readout">
              {POINTS[Math.round(heading / 45) % 8]} {Math.round(heading) % 360}° · tilt {Math.round(look.el)}° · FOV{' '}
              {Math.round(settings.fov)}°
              <br />
              {origin
                ? `${origin.lat.toFixed(4)}, ${origin.lon.toFixed(4)}${manual ? ' (chosen)' : geo.fix ? ` ±${Math.round(geo.fix.accuracy)} m` : ''}${here ? ` · ${here.name}` : ''}`
                : 'Waiting for location… or use Search → “Stand here”'}
              {!world && ' · loading map…'}
            </p>
            {target && (
              <div className="hud__target">
                <span>
                  <strong>{target.name}</strong>
                  {targetInfo && ` ${formatDistance(targetInfo.distance)}, bearing ${Math.round(targetInfo.bearing)}°`}
                  {target.countryIndex !== undefined && here?.index === target.countryIndex && ' · you are in it'}
                </span>
                {mode === 'ring' && targetInfo && (
                  <button onClick={() => update({ radius: targetInfo.distance })}>Ring to here</button>
                )}
                <button aria-label="Clear search target" onClick={() => setTarget(undefined)}>
                  ✕
                </button>
              </div>
            )}
            {missingStates && (
              <button className="hud__download" onClick={() => void states.download(missingStates.code)}>
                {states.busy ? 'Downloading…' : `Download ${missingStates.country} states`}
              </button>
            )}
            {townBorders.missing && (!settings.autoTowns || townBorders.status === 'error') && (
              <button className="hud__download" onClick={townBorders.retry}>
                Download town borders
              </button>
            )}
            {status.map((s) => (
              <p key={s} className="hud__status">
                {s}
              </p>
            ))}
          </header>

          <footer className="dock">
            {mode === 'ring' && (
              <RingControls layers={layers} radius={radius} summary={summary} onRadius={(r) => update({ radius: r })} />
            )}
            <div className="dock__row">
              <button aria-pressed={settings.minimap} onClick={() => update({ minimap: !settings.minimap })}>
                Minimap
              </button>
              {settings.minimap && (
                <div className="tabs">
                  <button
                    aria-pressed={settings.minimapView === 'world'}
                    onClick={() => update({ minimapView: 'world' })}
                  >
                    World
                  </button>
                  <button
                    aria-pressed={settings.minimapView === 'ring'}
                    onClick={() => update({ minimapView: 'ring' })}
                  >
                    Around me
                  </button>
                </div>
              )}
              <button aria-pressed={aligning} onClick={() => setAligning(!aligning)}>
                {aligning ? 'Drag to align…' : 'Align'}
              </button>
            </div>
            {settings.minimap && world && origin && (
              <Minimap
                view={settings.minimapView}
                land={world.land}
                origin={origin}
                heading={Math.round(heading)}
                fov={settings.fov}
                radius={mode === 'ring' ? radius : null}
                spans={mode === 'ring' ? ring.spans : NO_SPANS}
                towns={mode === 'ring' ? ring.towns : NO_TOWNS}
                target={target}
              />
            )}
          </footer>

          {panel === 'search' && world && (
            <SearchPanel
              countries={world.countries}
              towns={towns}
              origin={origin}
              onSelect={(t) => {
                setTarget(t);
                setPanel(null);
              }}
              onStandHere={(t) => {
                setManual({ lat: t.lat, lon: t.lon });
                setPanel(null);
              }}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'settings' && (
            <SettingsPanel
              settings={settings}
              update={update}
              declination={declination}
              gpsAltitude={geo.fix?.altitude ?? null}
              manual={manual}
              onManual={setManual}
              onClose={() => setPanel(null)}
              onReset={reset}
              downloads={{ states, towns: townBorders, country: here?.name ?? null }}
            />
          )}
        </>
      )}
    </main>
  );
}
