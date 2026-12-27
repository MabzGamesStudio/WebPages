# Precision SVG

A CAD-style 2D vector editor for logo geometry. React, TypeScript, SCSS and HTML canvas. No server.

## Run

    npm install
    npm run dev      # development
    npm test         # geometry tests
    npm run build    # dist/index.html, a single file you can open directly

## Features

- Segments, polylines, infinite guide lines, circles (centre or 3-point), arcs (centre or 3-point), ellipses,
  rectangles, polygons, stars, Béziers, function plots (cartesian, polar, parametric), text
- Every object has editable exact values; fields accept math (`512/3`, `40*phi`, `sqrt(2)*64`)
- Typed coordinates while drawing: `x,y`, `@dx,dy`, `length<angle`, or a distance
- Lock any panel value with its padlock; drag a field label left or right to change it
- Snaps: endpoint, midpoint, centre, quadrant, intersection, tangent, perpendicular, on-curve, grid, angle
- Fill area (any enclosed region, holes included); fills follow their boundary when it changes
- Union, subtract, intersect, exclude; offset curves and outlines with round or sharp corners
- Trim (single edges or pieces between intersections), extrude (line ends, arc ends, straight sides), fillet, join, explode
- Bézier nodes with draggable handles; any shape can be converted to Béziers
- Multi-line text with line spacing, per-line spacing and per-letter-pair kerning
- Move, rotate, scale, mirror, linear and polar arrays, align, distribute
- Stacked fill layers, linear and radial multi-stop gradients, stroke width, caps, joins, dashes
- Construction geometry, layers (hide, lock, reorder), undo/redo, autosave
- Save/open project JSON, import SVG, export SVG, PNG and JPG at any resolution

Press **Help** in the app for shortcuts.

## Conventions and limits

- Coordinates follow SVG: +X right, +Y down. Angles are in degrees, clockwise from +X.
  Inside function plots +y is up.
- Lines, circles and arcs are exact. Ellipses are exact in export, but are approximated by cubics
  in region fills, trim and snapping. Function plots are fitted with cubic Béziers.
- A linked fill tracks the objects that bounded it when it was made. A new curve drawn across it does not
  split it. Deleting a boundary object detaches the fill. Fills made in the earlier version are not linked.
- Text in SVG/PNG/JPG uses fonts installed where it is rendered. Convert to outlines
  (with a .ttf/.otf/.woff file) before sharing a logo.
- SVG import covers shapes, paths, text, transforms and gradients. Clip paths, masks, filters,
  patterns and images are ignored. Stacked fill layers come back as separate objects, so keep the
  project file as your master copy.
- Booleans need closed shapes and are not linked: undo to get the originals back.
- Offsets of Béziers, ellipses and function plots are close approximations; lines and arcs are exact.

## Layout

    src/geom     segments, intersections, region tracing, expression parser
    src/model    document types, shapes, editing operations, undo store
    src/io       SVG import/export, raster export, project files
    src/canvas   rendering, snapping, drawing tools, grips, pointer handling
    src/ui       toolbar, inspector, layers, dialogs
