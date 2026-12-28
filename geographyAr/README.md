# Geography AR

Web AR that draws the world, to scale and curved, over your phone camera.

## Run

    npm install
    npm run dev          # desktop: http://localhost:5173 (drag to look around)
    npm run dev:phone    # phone on the same Wi-Fi: open the https:// "Network" address
    npm run build        # writes ../pages/geographyAr (that folder is emptied first)
    npm test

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
- **Ring**: walls rise from the horizon naming what lies at the chosen distance.
  Countries: 10 to 20,000 km in 50/500 km steps. Towns: 0.5 to 500 km in
  0.1/1 km steps, matching towns within 5% of the radius (at least 500 m).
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

## Layout

    src/geo      ellipsoid maths, borders, towns, ring calculations
    src/sensors  camera, GPS, orientation and compass
    src/ar       projection and canvas drawing
    src/components  React UI (styles in src/styles)
