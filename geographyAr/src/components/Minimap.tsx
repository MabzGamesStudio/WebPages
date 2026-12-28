import { useEffect, useRef } from 'react';
import type { WorldData } from '../useWorldData';
import { geoAzimuthalEquidistant, geoEquirectangular, geoGraticule10, geoPath, type GeoProjection } from 'd3-geo';
import { countryHue } from '../ar/drawWalls';
import type { CountrySpan, RingTown } from '../geo/ring';
import { DEG, destination, direction, type LatLon } from '../geo/wgs84';

interface Props {
  view: 'world' | 'ring';
  land: WorldData['land'];
  origin: LatLon;
  heading: number;
  fov: number;
  radius: number | null;
  spans: CountrySpan[];
  towns: RingTown[];
  target?: LatLon;
}

export default function Minimap({ view, land, origin, heading, fov, radius, spans, towns, target }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  // The map itself is kept between frames; only the view wedge changes as you turn.
  const cache = useRef<{ deps: unknown[]; image: HTMLCanvasElement; projection: GeoProjection }>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const deps = [view, land, origin, radius, spans, towns, target, width, height, dpr];
    if (!cache.current || deps.some((d, i) => d !== cache.current!.deps[i])) {
      const image = document.createElement('canvas');
      image.width = width * dpr;
      image.height = height * dpr;
      cache.current = { deps, image, projection: drawMap(image.getContext('2d')!) };
    }
    const { image, projection } = cache.current;
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.drawImage(image, 0, 0);
    ctx.scale(dpr, dpr);

    function drawMap(ctx: CanvasRenderingContext2D): GeoProjection {
      ctx.scale(dpr, dpr);
      let projection: GeoProjection;
      if (view === 'world') {
        projection = geoEquirectangular().fitExtent(
          [
            [2, 2],
            [width - 2, height - 2],
          ],
          { type: 'Sphere' },
        );
      } else {
        // Centred on the user, north up: the ring is a true circle.
        const angle = Math.min(Math.PI, ((radius ?? 2_000_000) / 6371008.8) * 1.3);
        projection = geoAzimuthalEquidistant()
          .rotate([-origin.lon, -origin.lat])
          .translate([width / 2, height / 2])
          .scale((Math.min(width, height) / 2 - 3) / angle)
          .clipAngle(Math.min(179.9, (angle / DEG) * 2.5));
      }
      const path = geoPath(projection, ctx);
      const paint = (shape: Parameters<typeof path>[0], fill?: string, stroke?: string, line = 1) => {
        ctx.beginPath();
        path(shape);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = line;
          ctx.stroke();
        }
      };
      paint({ type: 'Sphere' }, '#0a2136');
      paint(geoGraticule10(), undefined, 'rgba(255,255,255,0.1)');
      const reach = radius ?? 2_000_000;
      const detail = view === 'world' ? land.coarse : reach < 300_000 ? land.fine : land.medium;
      paint(detail, '#2f5d4a', '#6fae8f', 0.5);
      if (target) {
        paint(
          {
            type: 'LineString',
            coordinates: [
              [origin.lon, origin.lat],
              [target.lon, target.lat],
            ],
          },
          undefined,
          '#ffd60a',
          1.5,
        );
      }

      if (radius !== null) {
        const at = (bearing: number) => {
          const p = destination(origin, bearing, radius);
          return [p.lon, p.lat];
        };
        const arc = (from: number, to: number) => {
          const n = Math.max(1, Math.ceil((to - from) / 3));
          return Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n));
        };
        paint({ type: 'LineString', coordinates: arc(0, 360) }, undefined, 'rgba(255,255,255,0.8)', 1.2);
        for (const span of spans) {
          paint(
            { type: 'LineString', coordinates: arc(span.from, span.to) },
            undefined,
            `hsl(${countryHue(span.country.index)}, 90%, 60%)`,
            3,
          );
        }
        ctx.fillStyle = '#fff';
        for (const { town } of towns) {
          const p = projection([town.lon, town.lat]);
          if (p) ctx.fillRect(p[0] - 1, p[1] - 1, 2.5, 2.5);
        }
      }

      return projection;
    }

    const me = projection([origin.lon, origin.lat])!;
    // View wedge. In the world map the heading is found by stepping a short way ahead.
    const ahead = (bearing: number) => {
      let dx: number;
      let dy: number;
      if (view === 'ring') {
        const [east, north] = direction(bearing, 0);
        [dx, dy] = [east, -north];
      } else {
        const p = destination(origin, bearing, 20_000);
        const q = projection([p.lon, p.lat])!;
        dx = q[0] - me[0];
        dy = q[1] - me[1];
      }
      return Math.atan2(dy, dx);
    };
    ctx.fillStyle = 'rgba(255,214,10,0.35)';
    ctx.beginPath();
    ctx.moveTo(me[0], me[1]);
    const middle = ahead(heading);
    ctx.arc(me[0], me[1], 28, middle - (fov * DEG) / 3, middle + (fov * DEG) / 3);
    ctx.fill();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.arc(me[0], me[1], 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (target) {
      const t = projection([target.lon, target.lat]);
      if (t) {
        ctx.fillStyle = '#ffd60a';
        ctx.beginPath();
        ctx.arc(t[0], t[1], 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [view, land, origin, heading, fov, radius, spans, towns, target]);

  return <canvas ref={ref} className="minimap__canvas" aria-label={`${view} minimap`} />;
}
