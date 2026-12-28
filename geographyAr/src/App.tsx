import { useEffect, useMemo, useState } from 'react';
import geomagnetism from 'geomagnetism';
import ARView, { type Scene } from './components/ARView';
import Minimap from './components/Minimap';
import RingControls, { type RingLayer } from './components/RingControls';
import SearchPanel from './components/SearchPanel';
import SettingsPanel from './components/SettingsPanel';
import StartScreen from './components/StartScreen';
import { placePlaces, type Target } from './ar/drawPlaces';
import { findCountry } from './geo/countries';
import { buildLineSet, rebase } from './geo/lines';
import { countryRing, defaultBand, townRing, type CountrySpan, type RingTown } from './geo/ring';
import { formatDistance, geodesic, toEnu, wrap360, type LatLon, type Observer } from './geo/wgs84';
import { useCamera } from './sensors/useCamera';
import { useGeolocation } from './sensors/useGeolocation';
import { useOrientation } from './sensors/useOrientation';
import { useSettings } from './settings';
import { useWorldData } from './useWorldData';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const NO_SPANS: CountrySpan[] = [];
const NO_TOWNS: RingTown[] = [];

export default function App() {
  const { world, towns, error: dataError } = useWorldData();
  const camera = useCamera();
  const geo = useGeolocation();
  const orientation = useOrientation();
  const [settings, update] = useSettings();

  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<'explore' | 'ring'>('explore');
  const [ringLayer, setRingLayer] = useState<RingLayer>('countries');
  const [panel, setPanel] = useState<'search' | 'settings' | null>(null);
  const [aligning, setAligning] = useState(false);
  const [target, setTarget] = useState<Target>();
  const [manual, setManual] = useState<LatLon | null>(null);
  const [look, setLook] = useState({ az: 0, el: 0, crowded: 0, sensor: false });
  const [ring, setRing] = useState<{ spans: CountrySpan[]; towns: RingTown[]; key: string }>({
    spans: [],
    towns: [],
    key: '',
  });

  const start = () => {
    // Orientation first: iOS only allows its prompt straight from the tap.
    void orientation.start();
    void camera.start();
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
    () => (origin && world ? placePlaces(origin, world.countries, towns) : []),
    [origin, world, towns],
  );

  const targetInfo = useMemo(() => {
    if (!origin || !target) return undefined;
    return { ...geodesic(origin, target), enu: toEnu(origin, target.lat, target.lon) };
  }, [origin, target]);

  const here = useMemo(
    () => (origin && world ? findCountry(world.countries, origin.lat, origin.lon) : null),
    [origin, world],
  );

  const radius = ringLayer === 'countries' ? settings.countryRadius : settings.townRadius;
  const ringKey = `${ringLayer}:${radius}:${lat}:${lon}:${towns.length}`;

  useEffect(() => {
    if (mode !== 'ring' || lat === null || lon === null || !world) return;
    // Wait for the slider to settle before the heavier geometry.
    const timer = setTimeout(() => {
      const at = { lat, lon };
      setRing({
        spans: ringLayer === 'countries' ? countryRing(at, radius, world.countries) : [],
        towns: ringLayer === 'towns' ? townRing(at, radius, defaultBand(radius), towns) : [],
        key: ringKey,
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [mode, ringLayer, radius, lat, lon, world, towns, ringKey]);

  const scene: Scene = {
    mode,
    ringLayer,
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
  const status = [
    camera.error && `Camera: ${camera.error}`,
    !manual && geo.error && `Location: ${geo.error}`,
    look.sensor && orientation.source === 'relative' && 'No compass: use Align to set north.',
    orientation.accuracy !== null &&
      orientation.accuracy > 20 &&
      `Compass accuracy ±${Math.round(orientation.accuracy)}°: wave the phone in a figure 8.`,
    started && !look.sensor && 'No motion sensor data: drag to look around.',
    dataError,
  ].filter(Boolean) as string[];

  return (
    <main className="app">
      <video ref={camera.videoRef} className="camera" playsInline muted autoPlay />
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
                  <button
                    onClick={() =>
                      update(
                        ringLayer === 'countries'
                          ? { countryRadius: Math.max(10_000, targetInfo.distance) }
                          : { townRadius: Math.min(500_000, Math.max(500, targetInfo.distance)) },
                      )
                    }
                  >
                    Ring to here
                  </button>
                )}
                <button aria-label="Clear search target" onClick={() => setTarget(undefined)}>
                  ✕
                </button>
              </div>
            )}
            {status.map((s) => (
              <p key={s} className="hud__status">
                {s}
              </p>
            ))}
          </header>

          <footer className="dock">
            {mode === 'ring' && (
              <RingControls
                layer={ringLayer}
                radius={radius}
                count={ringLayer === 'towns' ? ring.towns.length : new Set(ring.spans.map((s) => s.country.index)).size}
                crowded={look.crowded}
                busy={ring.key !== ringKey}
                onLayer={setRingLayer}
                onRadius={(r) => update(ringLayer === 'countries' ? { countryRadius: r } : { townRadius: r })}
              />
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
            />
          )}
        </>
      )}
    </main>
  );
}
