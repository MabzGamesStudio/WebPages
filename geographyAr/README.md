# Geography AR

Web AR that draws the world, to scale and curved, over your phone camera.

## Run

    npm install
    npm run dev          # desktop: http://localhost:5173 (drag to look around)
    npm run dev:phone    # phone on the same Wi-Fi: open the https:// "Network" address
    npm run build        # writes ../pages/geographyAr (that folder is emptied first)
    npm test
    npm run data:regions   # only to refresh state and water shapes (in public/data/regions)

Phones only allow camera, location and motion on **HTTPS**. `dev:phone` uses a
self-signed certificate, so accept the browser warning. The built folder uses
relative paths and can be hosted under any HTTPS path. Open it with the trailing
slash (`/geographyAr/`) and serve it over HTTP(S), not from `file://`.

## Use

- **Explore**: borders, coastlines, grid and place names in their true 3D
  directions. Anything below the horizon is seen through the Earth.
- **Search**: a country or town (`paris, texas` narrows it). Follow the arrow to
  point at it. A dashed pin on the horizon gives its compass bearing.
  **Stand here** moves you there.
- **Ring**: a wall rises from the horizon all round, naming what lies at the
  chosen distance. By default: towns up to 50 mi, states/provinces to 1,000 mi,
  countries beyond. Water bodies are named too. Change the spans and steps, or
  leave a layer out, in Settings. Gaps (unincorporated land, states you have not
  downloaded) are filled by the next coarser layer that is switched on.
- **State/province borders**: download per country in Settings. They are kept on
  the device (IndexedDB).
- **Town borders**: fetched from OpenStreetMap when the town layer needs them,
  then kept on the device. Ring mode covers up to 100 km (62 mi); Explore fetches
  about 25 km. If none are available, town names show as thin pillars.
- **Reset** (Settings): clears compass correction, location override and viewing
  height, and restarts the camera, compass and GPS.
- **Minimap**: whole world, or centred on you with the ring.

## Getting it lined up

1. Point at something a known angle apart and pinch (or use Settings) until the
   drawing matches the camera. This sets the field of view.
2. Turn on **Align** and drag sideways until a known landmark's direction matches.
   Phone compasses are often several degrees out, especially indoors.
3. On iPhone, tip the phone toward the ground briefly so the compass can settle.

## Limits

- The Earth is the WGS84 ellipsoid at sea level: no hills, buildings or
  atmospheric refraction.
- Borders are Natural Earth 1:10m, stored to within a few hundred metres. They
  are unreliable at street scale and show one view of disputed boundaries.
- Towns come from GeoNames (about 130,000 with 1,000+ people, via the
  `all-the-cities` package, an older snapshot), so very small or new places are
  missing. A town is a single point, not an area. GeoNames is CC BY 4.0.
- The first load downloads several MB of map data.
- Town borders come from a shared, volunteer-run Overpass server. It is meant for
  light use and is sometimes busy. For an app with many users, point Settings (or
  `DEFAULT_SERVER` in `src/geo/townBorders.ts`) at your own or a paid server.
  "Town" means OSM admin levels 7 and 8, which vary by country.
- Town borders are not available offline until downloaded once, and the app
  itself still needs a connection to open.

## Layout

    src/geo      ellipsoid maths, borders, towns, ring calculations
    src/sensors  camera, GPS, orientation and compass
    src/ar       projection and canvas drawing
    src/components  React UI (styles in src/styles)
