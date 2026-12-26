# AI Instructions — Hypergraph

Context file for any AI assistant working on this repository. Read it fully before changing code.
(If your tool expects `CLAUDE.md`, `AGENTS.md` or `.cursorrules`, point it at this file or copy it.)

## 1. What this project is

A **hypergraph editor** that runs as a local web app, or as a static site (`npm run build:pages` -> `../pages/hypergraph`, projects in IndexedDB via `src/api/browserStore.ts`; anything new that needs the server must have a browser counterpart there).

- **Stack:** TypeScript, React 19, SCSS (BEM, `hg-` prefix), Vite (client), Express (local server), Zustand (state), Immer (patches for undo/redo), Vitest (tests).
- **Main view:** a single `<canvas>` plane. Everything on the plane is drawn imperatively, not as React/DOM elements.
- **Objects:** exactly two kinds — **nodes** and **edges**.
  - An **edge is a plain directed connection from ONE node (`tail`) to ONE node (`head`)**. It is NOT a hyperedge. Several edges may connect the same two nodes ("parallel edges") or one node to itself; each has its own id and its own properties.
- **Why "hyper"? Nesting.** Any node OR edge can own a **subgraph**: another graph view. Navigating "into" the object loads that view; a path of nested views is tracked so the user can go in and out. A graph is a hypergraph because a single node or edge can stand for a whole graph.
- **Portals (automatic subgraph nodes).** A subgraph automatically contains nodes that stand for what the owner is connected to in the supergraph. These cannot be deleted:
  - Subgraph **of a node N**: one portal per edge leaving N (`outgoing`) and one per edge entering N (`incoming`). A node with 3 outgoing edges gets 3 outgoing portals.
  - Subgraph **of an edge E**: a tail portal (`edgeTail`, = E's start node) and a head portal (`edgeHead`, = E's end node).
  - Portals are kept in sync by `core/model/portals.ts` as part of every mutation (see 4.9).
- **Modes:**
  - **Edit** — full tools, left panel, right inspector, real (saved, undoable) edits.
  - **View** — exploration only: pan/zoom, click, buttons, animations, navigation. Any change made by triggers/scripts is **temporary** (sandbox) and discarded on leaving view mode.
- **Data-driven:** every node/edge has `id`, `name`, `tags`, `subgraph`, `position`, `data[]`, plus appearance and buttons.
- **Persistence:** whole project <-> one JSON file. The local server stores files in `data/projects/`; import/export uses the same JSON.

Status: **runnable.** All layers are implemented: the model, history, registry, appearance cascade, geometry, triggers, scripting, animation, persistence and presets in `core/`; the stores and app layer; the canvas renderer and tools; and the whole interface (toolbar, library panel, inspector, view-mode info panel, dialogs, toasts). It has been driven in a real browser. Unit tests cover `core/`, `store/` and `app/`; tests for `canvas/` and `components/` are still to be written. No module is left as a `notImplemented` stub (the helper in `utils/notImplemented.ts` is kept for future unfinished work).

## 2. Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | server (`:3001`) + Vite client (`:5173`, proxies `/api`) |
| `npm run typecheck` | `tsc` for client **and** server; must pass before finishing any task |
| `npm test` | Vitest; must pass before finishing any task |
| `npm run build` | typecheck + production client build into `dist/` |
| `npm start` | serve API + built client from Express |

## 3. Architecture and layering

Dependencies point **downward only**. Never import upward.

```
components/ (React UI)        canvas/ (rendering + tools)
        \                         /
         store/ (zustand + mutator + engine wiring)
                    |
                 core/  (pure, UI-free, store-free logic)
                    |
         types/  utils/  (no deps on the layers above)
```

- `src/types/` — all shared types. **Relative imports only** (the server type-checks this folder too). Re-exported from `types/index.ts`.
- `src/core/` — pure logic: `model`, `appearance`, `registry`, `history`, `navigation`, `triggers`, `scripting`, `runtime`, `animation`, `geometry`, `io`, `presets`, `testing` (test helpers). **Must not import React, zustand, or anything from `store/`, `components/`, `canvas/`.**
- `src/store/` — zustand stores and the only place engines are wired to state (`engines.ts`, `mutator.ts`).
- `src/app/` — the editor's commands and startup: `actions.ts` (every user command), `hotkeys.ts`, `bootstrap.ts`, `App.tsx`. It may use `store/` and `core/`; components call it, never the other way round (see 4.12).
- `src/canvas/` — `renderer/` (pure draw functions of a `RenderScene`), `tools/` (pointer tools via `ToolContext`), hooks that run the render loop and input.
- `src/components/` — React UI. Reads state via hooks in `store/selectors.ts`; changes data **only** via `mutateActive` or `app/actions.ts`.
- `server/` — Express. Treats project files as opaque JSON. No graph logic here.

## 4. The rules that matter most

### 4.1 All graph changes go through the mutator
- **Never** mutate project data directly or call `useProjectStore.getState().mutate` from components.
- Use `mutateActive(label, recipe, meta)` from `store/mutator.ts`. It routes by mode: edit -> real project (undoable, saved); view -> sandbox (temporary, own undo stack).
- A `recipe` is an Immer recipe built from the draft-level primitives in `core/model/mutations.ts` (`addNode`, `addEdge`, `updateNode`, `removeObjects`, `moveObjects`, `createSubgraph`, `setSubgraph`, ...). These enforce the model invariants; do not hand-edit `view.nodes` / `view.edges` instead.
- Give every mutation a human-readable `label` ("Move 3 nodes", "Change fill color") — it is shown in undo/redo tooltips.
- Continuous gestures (drag, slider) pass `{ source: 'user', mergeKey: '<gesture>' }` so they collapse to **one** undo step.
- Triggers and scripts are undoable too. A whole trigger cascade runs inside `runInActiveTransaction` (one undo step).
- Mutation primitives return `false` / `{ ok: false, reason }` for user-level refusals (deleting a portal or locked object, linking a subgraph that is already owned) and throw `ModelError` for programmer errors (missing view, dangling endpoint). Surface the former to the user; never swallow the latter.

### 4.2 Undo/redo is patch-based
- `core/history/historyManager.ts` stores Immer patches + inverse patches. Anything that changes a `Project` must be an Immer recipe so patches exist.
- **Always build histories with `createProjectHistory()`** (`core/history/createHistory.ts`). It installs the derived-state post-processors in the required order: **portals first, then registry**. Derived changes therefore land in the same undo step as the user's change. Undo/redo replay patches only.
- A recipe that changes nothing records nothing.
- Runtime-only state (selection, viewport, hover, animation playback, panel layout) is **not** in history and **not** in the saved file.

### 4.3 Edit vs view mode
- View mode clones the project into `runtimeStore.sandbox` (`core/runtime/sandbox.ts`). Never write sandbox state back to the real project.
- Always read the project through `getActiveProject()` / `useActiveProject()`, never straight from `projectStore`, unless you specifically need the real project (saving, entering view mode).
- Switch modes only through `store/modeController.ts`.

### 4.4 IDs
- **View, node and edge ids are unique within a project.** Generate with `utils/id.newId(prefix)`; check with `isIdTaken`. On import/merge use `remapIdsForMerge`.
- Data-entry ids and button ids only need to be unique **within their owning object**.
- Ids can come from imported files: use `own(record, key)` / `Object.hasOwn` for lookups, never `record[key]` on untrusted keys.

### 4.5 Appearance cascade
**Objects store only their EXPLICIT overrides.** `node.appearance` / `edge.appearance` are sparse (`PartialNodeAppearance` / `PartialEdgeAppearance`); a new object starts with `{}`. Never store a full copy of the defaults on an object.

The renderer only draws **resolved** appearance (`core/appearance/resolve.ts`: `resolveNodeAppearance`, `resolveEdgeAppearance`). Order, later wins:
1. `settings.default{Node,Edge}Appearance` (complete)
2. registry tag styles (`registry.tag[tag].style.node|edge`, in order of `object.tags`)
3. `object.appearance` (explicit overrides only)
4. animation overrides (runtime-only, never persisted; `applyAnimationOverrides`)

- Merge rules (`utils/deepMerge`): plain objects merge key by key; arrays (`animations`) and primitives replace; a different union variant (`kind`) replaces the whole value, so `{kind:'solid'}` -> `{kind:'gradient'}` leaves no stale fields. `updateNode`/`updateEdge` use the same rules.
- Editors write a patch with `updateNode`/`updateEdge` (that sets an override) and use `resetAppearance(draft, viewId, refs, paths?)` to inherit again. Inspector fields show the resolved value and mark which ones are overridden.
- Resolved results may be shared with the project defaults or a cache: treat them as read-only. The cache only holds frozen (Immer) objects.
- Animation override keys are dotted paths into the resolved appearance (`opacity`, `fill`, `line.width`, `badge.label.template`, ...). On edges, bare `opacity` / `shadow.color` / `shadow.blur` map to the line. Unknown paths and wrong-typed values are ignored.

Everything scales with zoom by default (`zoomScaling` flags are all `true`); a part with its flag off keeps constant screen size via an inverse-zoom transform.

An edge's **badge** (`appearance.badge`, placed at `badgeAnchor` along the route or manually) is the shape + image + label drawn on the edge; its text/image can be animated with `badge.*` tracks.

Label text comes from `core/appearance/template.ts` (`{{name}}`, `{{id}}`, `{{kind}}`, `{{tags}}`, `{{data.<entry>.<key>}}`); it only reads own properties of data.

### 4.6 Registry
- Tags, colors, gradients, fonts, images and data keys are auto-collected into `project.registry`.
- Collection runs as a history **post-processor** (`syncRegistry`) inside the same recipe. Do not add manual registry bookkeeping in components.
- `core/registry/styleSlots.ts` is the single definition of "where an object stores colors/gradients/fonts/images". Add new styled fields there; collect, rename and apply pick them up.
- Colors are normalized with `utils/color.normalizeColor` so `#FFF`, `white` and `rgb(255,255,255)` are one entry.
- The scan covers object appearances and buttons, the project default appearances, and tag styles; renaming a color or font changes all of them.

### 4.7 Triggers, scripts, animation
- Trigger sources: `global`, `adjacentNode`, `adjacentEdge`, `button`, `click`, `viewEnter`. Actions: `runScript`, `emit`, `playAnimation`, `enterSubgraph`. Bindings live in `TriggerDataEntry` items of `object.data`.
- Event flow: `TriggerEngine.dispatch` -> `triggerResolver.resolveBindings` -> `executeBinding` (`core/triggers/executeBinding.ts`, which takes the same `ScriptApiDeps` bag as scripts). `store/engines.ts` only supplies the deps.
- **Who receives an event** (`TriggerEvent.scope`, absent = `global`): `global` bindings get global events (any owner) and self events (only the emitter); `adjacentNode` / `adjacentEdge` bindings get only `adjacent` events raised by a node / edge next to the owner (optional `tags` filter on the emitter); `click`, `button` (`"button:<id>"`) and `viewEnter` ignore the scope. Bindings are only looked up in the event's own view. Adjacency (`getAdjacentObjects`) is symmetric: node-node via a shared edge, node-edge via endpoints, edge-edge via a shared node; parallel edges and self-loops count.
- **Cascades:** events raised while handling an event are queued and handled breadth-first, after the current event; the whole cascade is ONE history transaction (`Trigger: <first event>`). `settings.maxTriggerDepth` = max number of event-raises-event hops (0 = nothing cascades); `MAX_EVENTS_PER_CASCADE` (1000) bounds wide fan-out. A throwing binding is written to `engine.log` and never stops the rest. A `dispatch` made from inside a handler is treated as a deeper event, never a fresh depth 0.
- **ScriptApi rules:** reads return copies; ids are project-unique so reads/edits by id work in any view; new objects are created in the event's view (edges need both endpoints there); `getData`/`setData` act on the script's own object; every write is `deps.mutate(..., { source: 'script' })`; misuse (unknown id, locked or portal object, non-JSON value, unknown setting or wrong type) throws `ScriptError`. `settings.scriptingEnabled === false` silences scripts only (emit / playAnimation / enterSubgraph actions still run). `emit` is queued, not synchronous: handlers run after the emitting script returns.
- `new Function` in `scriptSandbox.ts` is **not a security boundary**; acceptable only for local single-user use. That file is the one place to swap in a Worker/iframe sandbox.
- **Who an event reaches for animations:** `getEventRecipients(project, event)` (`triggerResolver.ts`) is the set of objects an event "touches": `viewEnter` / `viewExit` and global events reach every object of the view, `click` / `button:<id>` / self-scope events only the emitter, `adjacent` events the emitter's neighbours (`getAdjacentObjects`). `TriggerEngine` calls its `onEvent(event, project)` dep once per delivered event, BEFORE the bindings run, so `onTrigger` animations start even for objects that have no binding (a throw from `onEvent` is logged and never stops the bindings).
- **Script-set values:** `api.setAnimatedProperty(id, property, value)` -> `AnimationEngine.setProperty`. The value sits in a "direct" layer under every animation (animations win while they play), is runtime-only (never in the project or in history), and lasts until `stop(objectId)` without an animation id, `stopInView`, `clear()`, or `animationsEnabled = false`. Only properties of `AnimatableProperty` are accepted (`isAnimatableProperty`); a value of the wrong type is ignored when applied. A render loop that is idle (`isAnimating() === false`) must still redraw once after any event dispatch, because a script may have set a direct value.
- `AnimationEngine` never writes to the project. It outputs `AnimationOverrides` per object per frame (`tick(project, nowMs)`); play state is runtime-only and not in undo history. Animation definitions are read from the RESOLVED appearance, so a shared tag style can define animations.
- **Animation playback rules** (`core/animation/`): `play` restarts and counts as the latest start; when several animations drive one property the last started wins. During `delayMs` the object shows the animation's first pose. A finished animation is removed and the object returns to its stored look (no fill-forwards; use a script to make a change permanent). `once` ignores `iterations`; fractional counts end mid-cycle; `pingPong` reverses odd iterations. `pause(objectId, nowMs, animationId?)` / `resume(...)` take the clock explicitly and paused time does not count. `settings.animationsEnabled = false` drops everything. Objects or definitions that disappear are forgotten on the next tick.
- **Starting animations:** `startMatching(project, viewId, {kind:'onViewEnter'} | {kind:'onTrigger', event}, nowMs, objectIds?)` starts the matching definitions of the view's objects (`objectIds` limits it, e.g. to the objects an event reaches); call `stopInView(project, viewId)` when leaving a view so endless loops do not keep the render loop running. `manual` animations only start through `play`.
- **Blending** (`interpolators.ts`): numbers, `{w,h}` sizes and `{x,y}` offsets lerp; colors lerp in RGBA; paints blend stop by stop (differing stop counts are resampled; solid/none are lifted to the other paint's gradient; linear <-> radial and gradient <-> alongPath flip); text and image sources flip halfway (`step` easing holds until the next keyframe). Malformed keyframe values flip instead of throwing. `sampleTrack` sorts keyframes, eases each segment with the EARLIER keyframe's easing, and treats two keyframes at the same time as a hard jump. `sampleAnimation(def, elapsedMs)` is the pure sampler (use it for timeline previews).

### 4.8 Canvas and performance
- React owns the `<canvas>` element and its size only. Drawing, hit-testing and pointer handling are imperative (`canvas/`), driven by `requestAnimationFrame`, reading stores with `getState()` — **never** re-render React per frame.
- `renderScene(ctx, scene)` is a pure function of a `RenderScene`; keep it free of store access.
- **Geometry is pure and takes a `StyleResolver`** (`createStyleResolver(project, overrides?)` in `core/appearance/resolve.ts`, with `.node(n)` / `.edge(e)` returning resolved appearances). Pass the resolver into `buildEdgeRoute`, `getNodeBounds`, `getEdgeBounds`, `hitTest` and friends; never read `object.appearance` for sizes or widths. Include the animation overrides in the resolver when drawing so the picture and the hit area agree.
- Shapes are described by a pure `ShapeOutline` (`shapeOutline` / `footprintOutline`). The SAME outline feeds drawing (`outlineToPath2D`), image clipping, hit testing (`pointInOutline`) and edge attachment (`outlineBoundaryPoint`), so they cannot disagree. All shapes are star-convex around their center. A shape of `'none'` is invisible but still has a footprint box for hit testing, marquee and zoom-to-fit.
- Parts with `zoomScaling.<part> === false` keep a constant on-screen size, which is `1 / zoom` in world units. Every geometry function that draws or hits such a part takes `zoom` (default 1) and uses `partScale(flag, zoom)`.
- Piecewise edges store the segments from the tail through the waypoints; the final hop to the head is implicit. A self-loop with straight geometry gets an automatic teardrop above the node. Routes never throw for a missing endpoint (zero-length fallback). Parallel straight edges between the same two nodes overlap exactly, so the create-edge tool gives the 2nd, 3rd ... edge between a pair its own lane with `parallelEdgeGeometry` (`core/geometry/parallelEdges.ts`: curves bowing to alternating sides, lanes fixed in the world; nested loops for self-loops). Edges made any other way (presets, scripts, import) are not adjusted and can still overlap.
- Hit-test order: buttons, then nodes, then edge badges, then edge lines; within each group the topmost z-order entry wins. An edge line is hit within `lineWidth / 2 + appearance.hitPadding`, and never closer than 4 screen pixels (`4 / zoom` world units), so edges stay easy to hit when zoomed out. Buttons are filtered by `visibleIn` when a mode is passed.
- Text is not measured by bounds (that needs a canvas), so a label that spills out of its shape is not included in `getNodeBounds`.
- Tools implement `CanvasTool` and only use the injected `ToolContext`; they never import stores.
- An edge with `badgePlacement: 'auto'` has its badge position derived at render time (`computeBadgePosition`); its stored `position` is only authoritative for `'manual'`.

**Renderer (`canvas/renderer/`)**
- Drawing is split by concern: `paint.ts` (colors, gradients, dash, shadow, `strokeAlongPath`), `drawShape.ts` (shared by node bodies, edge badges and buttons), `drawLabel.ts`, `drawArrowHead.ts`, `drawNode.ts`, `drawEdge.ts`, `drawButtons.ts`, `drawSelection.ts`, `drawOverlays.ts`, `imageCache.ts`, orchestrated by `renderScene.ts`. A failing object is reported once (`reportOnce`) and skipped; it must never stop the frame.
- **Canvas shadows are in device pixels and ignore the transform**: always go through `applyShadow`, which multiplies by `deviceScale(ctx)`. Colors are parsed with the DOM probe in `paint.ts` (`parseCssColor`), so any CSS color works.
- Along-path gradients are drawn as many short butt-capped pieces colored by `sampleStops`; dashed along-path lines keep a flat dash end.
- **Rendering is on demand.** `useCanvasRenderLoop` schedules a frame when a store changes or `requestRender()` (`store/renderRequest.ts`) is called, and keeps looping while `animationEngine.isAnimating()`. Anything that changes what is drawn outside the stores (image loaded, engine started an animation) must call `requestRender()`.
- Hidden objects (`hidden: true`) are skipped in view mode but drawn faintly and still hit-testable in edit mode (otherwise they could never be selected and shown again). `hitTest` / `hitTestRect` take the mode for this.

**Tools (`canvas/tools/`)**
- Tools talk only to `ToolContext` (`toolContext.ts`). Every drag uses a unique `mergeKey` (`move:N`, `handle:N`) so it is one undo step. Tools do NOT handle Escape (`app/actions.cancelOrExit` does): a tool notices a cleared edge draft through `ctx.getEdgeDraft()`.
- **Shaping a route:** Alt+click on an edge adds a waypoint there and the same press keeps dragging it (insert and drag are ONE undo step, via a shared `mergeKey`); Alt+click or double-click on a waypoint of the selected edge removes it. The pure part is `core/geometry/waypoints.ts` (`insertWaypoint` splits the nearest hop, a bezier hop with de Casteljau so its curve stays; a straight or bezier edge becomes piecewise with one waypoint; `removeWaypoint` turns the last one back into a straight edge).
- **Keyboard on the plane** (all in `app/`, edit mode only): arrow keys `nudgeSelection` by 1 world unit (the next grid line with snapping on; Shift = 10 steps; quick presses merge into one undo step); Ctrl/Cmd+C, X, V are `app/clipboard.ts` (see 4.12); Ctrl/Cmd+] / [ and Ctrl/Cmd+Shift+Up / Down are `arrangeSelection` (forward, backward, front, back; also the Order buttons in the Metadata tab).
- In view mode `viewModeTool` selects what was clicked (the info panel shows the selection), then raises its click / button trigger; clicking empty space clears the selection.
- Dev only: `window.__hg` (`app/devTools.ts`) exposes the stores, factories and `mutate` so a scripted browser can build scenes; never ship logic that depends on it.

### 4.9 Subgraphs, portals and navigation
- `subgraph: Id | null` points to another `GraphView` in `project.views`. Root is `project.rootViewId`.
- **A view is the subgraph of at most ONE object**, the root is never a subgraph, and subgraph links never form a cycle. `setSubgraph` enforces this (returns `{ ok: false, reason }`); `validateProject` reports violations. Consequently the route from the root to any view is unique (`findPathToView`).
- **Portals** (`GraphNode.portal !== null`) are created, renamed, re-pointed and removed ONLY by `core/model/portals.ts`:
  - `planPortalSync(project)` is pure and returns the operations needed; `syncPortals(draft)` applies them to the Immer draft and loops until nothing changes (removing a portal can delete edges and nested subgraphs, which changes other portals).
  - It runs as a history post-processor, so creating a subgraph, adding/deleting/renaming/retargeting a supergraph edge, or unlinking a subgraph updates portals inside the same undo step. **Never create portal nodes by hand.**
  - Portals keep their id, position, appearance and attached inner edges across renames and retargets; only their derived `name` and `portal.represents` change. For an edge-owner, retargeting the edge re-points the existing tail/head portal instead of replacing it.
  - Users cannot delete portals (`removeNode`/`removeObjects` refuse and report them as `skipped`) and cannot overwrite `portal`, `subgraph` or a portal's derived `name` through `updateNode`. They can still move and restyle them, and draw edges to/from them inside the subgraph.
  - New portals get the `portal` tag. Their look (hexagon, dashed stroke) comes from the `portal` tag style that `applyPortalOps` seeds into the registry, so editing that one tag style restyles every portal; an explicit override on a single portal still wins.
- **Deleting an object deletes its subgraph tree**; deleting a node deletes its edges (and theirs). All inside one undo step.
- Unlinking (`setSubgraph(..., null)`) keeps the view but removes its portals.
- The user's route is `navigationStore.path` (`PathStep[]`). Use `core/navigation/graphPath.ts` helpers and call `sanitizePath` after deletes/undo/redo.

### 4.10 Persistence (`core/io/`)
- **Load pipeline** (`loadProjectFromJson(json): { project, issues, migratedFrom }`; `deserializeProject` returns just the project): parse (a UTF-8 BOM is stripped) -> version check -> migrations -> `hydrateDefaults` -> shape check (`schema.ts`) -> `repairProject` -> `syncRegistry`. The shape check runs AFTER migration, otherwise every old file would fail it. Anything that makes the file unusable throws `ProjectFileError(message, problems[])` with a readable message; structural damage that can be repaired (dangling edges, duplicate ids, bad subgraph links, portals out of sync) is repaired and listed in `issues` instead.
- **Version rules** (`migrateProjectData(raw, migrations?, currentVersion?)`): a missing `schemaVersion` counts as current (hand-written files), a non-integer or `< 1` one is an error, a NEWER one is an error that says to update the editor, and a missing migration step is an error ("no migration to N+1"). `migrations[n]` upgrades RAW json n -> n+1 on a private copy; the runner stamps `schemaVersion`, steps must not. **Any change to the persisted shape bumps `CURRENT_SCHEMA_VERSION` (`core/model/factories.ts`) and adds a step to `MIGRATIONS`** (empty while v1 is current; the tail/head `Id[]` -> `Id`, `hub*` -> `badge*` and `portal` changes happened before any release).
- **Hydration** (`hydrateDefaults`) fills only what is ABSENT: project id/name/timestamps, `settings` (deep-merged over `createDefaultSettings()`), registry buckets and entry fields, a root view when there are no views, `rootViewId` (first view), view fields, object fields (`id` from the record key) and `zOrder` (creation order, nodes then edges). Present-but-wrong values are never "fixed"; they fail the shape check. This is what lets an AI or a person write a minimal file: `{ "views": { "v": { "nodes": { "a": { "position": {"x":0,"y":0} } } } } }` loads.
- **Schema** (`schema.ts`, dependency-free combinators): unknown keys are ignored (files from newer minor versions still load); numbers must be finite; `__proto__`/`constructor`/`prototype` record keys are rejected; JSON values (`data`, keyframe values, script args) may nest at most 64 levels; at most 40 problems are listed (then "...and N more"). Stored appearances are validated SPARSE (every struct key optional, a union's `kind` may be absent), the defaults in `settings` COMPLETE. `explainAppearanceProblems(kind, value, partial = true)` checks a single appearance (style editors, scripts). It checks types and presence only; cross-references belong to `core/model/validation.ts`. **When you add a persisted field, add it to `schema.ts` too**, otherwise files that use it are accepted without any check.
- **Saving** (`serializeProject(project, { pretty? })`): 2-space JSON with a trailing newline (`pretty: false` = one line). Key order is preserved ON PURPOSE, never sort keys: creation order of nodes and edges drives trigger order. It throws `ProjectFileError` naming the field when the project holds NaN/Infinity (JSON would silently write `null` and the file would not load again) or is nested deeper than 200 levels. Runtime state (selection, viewport, animation play state) is not in the project, so nothing is stripped.
- **Export / import** (`importExport.ts`): `exportProjectFile(project)` and `exportViewFile(project, viewId)` download `<safe name>.hypergraph.json` (`safeFileName` removes characters Windows rejects). `extractViewProject(project, viewId)` is the pure part: the view plus its descendant views become a standalone project with a new project id; if the view was itself a subgraph, its portal nodes are DEMOTED to ordinary nodes (the owner is not exported and a root view cannot hold portals). `importProjectFile()` resolves `LoadResult | null` (null = the user cancelled) and throws `ProjectFileError`; show `issues` to the user.
- **Merging** (`importAsSubgraph(draft, ownerViewId, owner, incoming)`, a draft recipe): the imported root view becomes the subgraph of a chosen node or edge, so imported views are never unreachable orphans and the 1:1 view ownership holds. It throws `ModelError` when the owner does not exist or already has a subgraph. `remapIdsForMerge(existing, incoming)` renames only COLLIDING ids (and rewrites tail/head, `subgraph`, `portal.represents`, `zOrder`, `rootViewId`, keeping record order); with no collision it returns the same `incoming` object. Ids written inside script source or data values are opaque and NOT rewritten. Tag styles the project lacks are copied; imported settings are ignored.
- **Browser I/O** lives only in `platform/fileDialog.ts` (`downloadTextFile`, `pickTextFile`, `pickImageAsDataUri` with a 4 MB limit since images are stored as data: URIs inside the project). Core never touches the DOM.
- The renderer must still wrap per-object drawing in try/catch: the schema validates the TYPE of appearance values, not their sense (a negative size is a number).
- Server routes are validated by `isValidProjectId` (file-name-safe ids). Keep it that way.

### 4.11 Presets (`core/presets/`)
- A preset is a `PresetDefinition` (`<name>Preset.ts`) with `fields` (drives the config form automatically), `defaultConfig` (always `defaultsOf(fields)`, never typed twice) and a **pure** `generate(config, origin)` returning `{ nodes, edges }`: brand-new objects with fresh ids, laid out so the CENTER of their bounding box is `origin`. Register it in `core/presets/index.ts` (`PRESETS`, the order is the order in the UI).
- `generate` must start with `resolveFields(FIELDS, config)` (`presetHelpers.ts`): it fills missing keys, drops unknown ones, falls back to the default for values of the wrong type (an emptied number input is `NaN`), rounds to `step` and clamps to `min`/`max`. Read the result with `numberField` / `booleanField` / `stringField`. So a preset never sees an out-of-range value, and the limits in `fields` are the only place they are written.
- Build nodes at their FINAL (centered) positions with `centeredPositions` and only then the edges with `presetEdge(tail, head, init)`: an edge's badge position is the midpoint of its nodes when it is created. Every node and edge gets its own `tags` / `appearance` objects (create them inside the loop; a shared constant would be shared between objects after `addMany`).
- Edge geometry uses ABSOLUTE control points (`bezierVia`): they do not follow nodes that are moved later.
- Tags are how presets stay styleable and trigger-addressable: `array-cell`, `matrix-cell` / `row-link` / `column-link`, `list-node` / `next` / `prev`, `tree-node` / `tree-root` / `tree-leaf` / `tree-edge`, `neuron` / `input-layer` / `hidden-layer` / `output-layer` / `synapse`. Names are plain data (`[2]`, `[1,3]`, `Node 4`, heap index `5`, `x1` / `h1_2` / `y1`). Edge names are "tail → head".
- A configuration a preset cannot build (only the neural network's free-text `layers`, plus an unknown preset id) throws `PresetConfigError` with a message written for the person typing it. Hard limits keep a typo from freezing the editor: field `max`es, and for networks `MAX_NETWORK_LAYERS` / `MAX_LAYER_NEURONS` / `MAX_NETWORK_EDGES`.
- Inserting is `planPresetInsertion(presetId, config, viewId, origin)` -> `{ label, meta, recipe, nodeIds, edgeIds }`. Core cannot touch the store, so the caller applies it: `mutateActive(plan.label, plan.recipe, plan.meta)` (`app/actions.insertPreset`), which is ONE undo step (`addMany`; portals and the registry follow in the post-processors), then selects `nodeIds` + `edgeIds`. A plan is single-use (its ids are fixed): plan again for another insertion.
- Test a preset with `expectInsertable(result)` (`core/testing/presetChecks.ts`): it inserts through the real pipeline and checks validity, the file-shape schema and undo.
- **`file` fields** (`{ type: 'file', source: 'codeFolder' | 'image' }`) hold the picked content as a JSON string, `''` for none, so `generate` stays pure. Encoders/decoders are in `presets/fileValues.ts`; the picking and decoding (folder reading, image to pixels) is `platform/codeFolder.ts`; the control is `leftPanel/FilePickerField.tsx`. With no file chosen a preset must use a built-in example.
- `opensInViewMode: true` makes `insertPreset` switch to view mode after adding (for presets driven by click triggers).
- **Architecture** (`architecturePreset.ts`): icons are SVG data URIs from `icons.ts` set as the node's image; the SVG has the node's proportions with the icon in the upper part, leaving room for a bottom label. Edge labels are badge labels on a `none`-shaped badge.
- **JavaScript codebase** (`codebasePreset.ts`): static analysis (`core/analysis/jsAnalyzer.ts`, `@babel/parser`, never executes code; it cannot follow methods on values of unknown type or computed names), then `core/codebase/graphBuilder.ts` builds NESTED graphs: the chosen folder's folders and files, a graph inside each folder, file and function-with-nested-functions. Each graph shows things outside it as dashed `reference` nodes. These views set `noPortals`. Every code node has a `codeRef` keyValue entry (`codebase` token, `key`, `kind`, `deps`); keys and containment are in `core/codebase/keys.ts`; `dependencies.ts` follows `deps` across graphs. A real node holds its own `code` / `comments` / `notes` raw entries; a reference holds only its key.
  - Overviews (option `overviews`): `jsAnalyzer` also collects `sites` (API routes and requests, triggers, user interactions; heuristics in `core/analysis/facets.ts`) and `structures`. `core/codebase/overviews.ts` adds four `facet` nodes at the top level, each with its own graph, split into group nodes past `OVERVIEW_GROUP_SIZE`. Their boxes are `item` nodes holding a `code` entry; `codeRef.target` is what *Go to* opens. Detection is by naming and call patterns, so new libraries need new rules in `facets.ts`.
  - The code window colours code with `core/codebase/highlight.ts` (classes `hg-tok--*`).
- **Button commands**: `ButtonConfig.command` (`code`, `notes`, `deps`, `depsDeep`, `goto`) is handled by `store/buttonCommands.ts`, not by scripts, and works in edit and view mode. The windows are `components/common/CodeDialog.tsx`; hotkeys are off while one is open.
- **Wave Function Collapse** (`wfcPreset.ts` + `core/wfc/`): `wfc.ts` is the solver (bit sets, weighted choice, contradiction-avoiding retry, lowest entropy), `patterns.ts` the three input modes (overlapping pixel patterns, edge-matched tileset, example tile map), `samples.ts` the built-in inputs, `board.ts` the on-plane state. A board node stores rules and wave in its `wfcBoard` data; each cell node has `wfcCell` data plus a click trigger running `api.wfc('collapse')`; board buttons run `step` / `run` / `reset`. `ScriptApi.wfc` applies one action as one mutation, so in view mode it is temporary and undoable. Tile images are built with `utils/png.ts`.

**Nested results and limits.** `PresetResult.subgraphs` (parents before children) is inserted with `addSubgraphs` in the same undo step. `settings.maxNodes` (default 100,000, all views together) is enforced by `addNode` / `addMany` / `addSubgraphs`, which throw `NodeLimitError`; `mutateActive` turns that into a notification and `insertPreset` into a form error. Portals are not counted against the limit. For large projects: never call `isIdTaken` in a loop (collect the ids once), and keep post-processors cheap (`syncRegistry` caches counts per unchanged view). Projects over 5 MB are saved without indentation.

### 4.12 App layer and store wiring (`app/`, `store/`)
- **`store/engines.ts`** is the only place engines meet state. `connectEngines()` (called once by `bootstrapApp`, returns its cleanup) registers the view lifecycle with `navigationController`, subscribes the project and sandbox stores to `syncNavigation()`, and prints failing trigger scripts to the console (`<event>: <error>`). `buildScriptApiDeps()` is the bag scripts and bindings get (mutate = `mutateActive`, `log` -> `consoleStore` via `formatLogArgs`, enter/exit subgraph -> `navigationController`).
- **`store/navigationController.ts`** owns route changes. Always use `enterSubgraph` / `exitSubgraph` / `jumpToStep`, never write `navigationStore.path` directly: a move calls `lifecycle.leaving(old)`, clears the selection, then `lifecycle.entered(new)`. In VIEW mode only, leaving dispatches `viewExit`, entering starts `onViewEnter` animations and dispatches `viewEnter`; animations of the old view are always stopped. `syncNavigation()` (run after every project/sandbox change and mode switch) sets a root path when there is none, cuts a route whose views vanished back to the last valid view, and prunes selected ids that no longer exist. The lifecycle is injected (`setViewLifecycle`) to avoid an import cycle with `engines.ts`.
- **`store/modeController.switchMode`** is the only way to change mode (sandbox, selection, animations, tool, route check, `viewEnter`). `resetViewSession` restarts the sandbox from the saved project.
- **Small stores:** `consoleStore` (script log, at most `MAX_CONSOLE_ENTRIES` = 200, ids never reused), `notificationStore` (`notify.info/success/error`, at most `MAX_NOTIFICATIONS` = 5, no timers: the toast list calls `dismiss`), `dialogStore` (one open dialog: `{ kind: 'openProject', projects }`). `viewportStore` holds the cameras and `canvasSize`: **`HypergraphCanvas` must publish its size with `setCanvasSize`** (zoom-to-fit and preset insertion read it).
- **`app/actions.ts`** holds every user command; UI and hotkeys call these, they do not touch stores themselves. Rules: edits go through `mutateActive` as ONE undo step with a readable label; anything that replaces the project goes through `replaceProject` (leaves view mode, clears animations, cameras, console, hover and route) after `confirmDiscard()`; failures are reported with `notify.error`, never thrown (except `insertPreset`, which throws `PresetConfigError` for the form to show). `saveProject({ quiet?, onError? })` is serialized (a queue), validates with `serializeProject` before sending, stamps `updatedAt` on a COPY, and clears `dirty` only if the project object is still the one it saved. `importProject` assigns a fresh project id and marks the project unsaved, so saving can never overwrite the file it came from. `openLatestProject({ signal })` is the quiet startup load (it leaves anything the person started meanwhile alone). `deleteSelection` keeps locked objects and portals (still selected, reported); `nudgeSelection(direction, big)` and `arrangeSelection(where)` are the arrow-key and layer commands; `duplicateSelection` uses the pure `planDuplicate` (copies the selected nodes and the edges between them, offset by `DUPLICATE_OFFSET`, never subgraphs or portals); `cancelOrExit` is Escape (dialog, edge draft / marquee, selection, then up one level), so canvas tools must NOT handle Escape themselves.
- **`app/clipboard.ts`**: `copySelection` snapshots the selected nodes plus every edge between copied nodes (portals are never copied; an edge alone cannot be copied), `cutSelection` = copy + `deleteSelection`, `pasteClipboard` inserts fresh copies through `planDuplicate` as ONE undo step and selects them. In the view it was copied from each paste lands a further `DUPLICATE_OFFSET` away; in another view (or project) the copy is centered on what is on screen. Subgraphs are not copied. The clipboard lives in module state, not in the stores or the file.
- **`app/hotkeys.ts`**: `getHotkeys()` is the table (`HotkeyDef`: `id`, `keys` like `"mod+shift+z,mod+y"` with exact modifier matching, `label`, `modes`, optional `repeat` / `inInputs`, `run`). `handleHotkeyEvent(event, { mode })` decides whether an event is a shortcut (ignores typing in fields, a button's own Enter/Space, key repeat, `defaultPrevented`, IME composition, and, for entries with `yieldsToTextSelection` (copy, cut), selected text on the page so the browser can copy it) and runs it; `hooks/useHotkeys.ts` only adds the window listener. Use `hotkeyTitle(id)` for tooltips ("Undo (Ctrl+Z)"). Adding a shortcut = one entry in `buildHotkeys()`; the table test fails if two entries share keys in a mode.
- **`app/bootstrap.ts`**: `bootstrapApp(options?)` returns its cleanup (use it directly as a React effect; strict mode runs it twice and the first load is aborted). It connects the engines, opens the newest saved project (empty project when none or when the server is down), runs `startAutosave` (2 s after the last edit; retries every 15 s after a failure; tells the person about the first failure and about recovery only) and `guardUnsavedChanges` (`beforeunload`).
- New projects come from `projectStore.newProject`, which syncs the registry; never put `createEmptyProject` output into the store directly (its registry is not synced yet).

### 4.13 Interface layer (`components/`)
- **Panels never mutate directly.** The inspector writes through `useEdit(selection)` (`rightPanel/useEdit.ts`): `appearance()`, `both()`, `objects()`, `each()` (per-object draft changes: tags, data, buttons), `run()` and `resetAppearance()`. Each call is ONE undoable mutation labelled for the history; pass a `mergeKey` for anything continuous (a color drag, a number scrub, typing in code) so it merges into one step. Left-panel settings use `mutateActive` with `source: 'user'`.
- **Editors show the resolved look, store only changes.** Objects hold sparse appearances, so editors read `useResolvedNode` / `useResolvedEdge` (cascade of defaults, tags and own overrides) and send a DeepPartial patch. Union leaves (paint, dash) and arrays (animations, data) are replaced whole. With several objects selected, the first one is shown and a change applies to all of them (`Mixed` is shown for differing names/flags).
- **Shared editors are reused on purpose:** `ShapeAppearanceEditor` serves node bodies, edge badges, project defaults and tag styles; `LineStyleEditor` / `ArrowHeadEditor` serve edges, defaults and tag styles.
- **Common controls** (`components/common/`): `NumberInput` / `TextInput` / `ColorInput` commit on Enter or blur (not per keystroke) and Escape restores; `Field` renders a `<label>` unless `group` is set. Use `group` for fields that hold buttons or several unrelated controls, otherwise the label attaches to the first button inside it.
- **Narrow panels:** nested editors in the left panel stack label over control (see `_inspector.scss`); do not rely on a two-column field fitting there.
- **Running things from the UI** (`data/runBinding.ts` `runActionNow`) uses the same engine path as a real trigger (one undo step in edit mode, sandbox in view mode) and reports failures to the console and a toast; it never throws.
- Toasts and dialogs are mounted once in `AppShell` (`ToastList`, `DialogHost`); components call `notify.*` / `dialogStore`, they do not render their own.

## 5. Conventions

**TypeScript**
- `strict` is on. No `any`; use `unknown` and narrow. Prefer discriminated unions (`kind` field) over optional flags.
- Types for persisted data live in `src/types`; do not define persisted shapes inline elsewhere.
- Core functions are pure and return new values; only Immer recipes mutate (and only drafts). Values that cross into a recipe from callers go through `cloneData` (Immer freezes what it stores).
- Unfinished code: `return notImplemented('module.function')` / `notImplemented(...)`, never silent stubs returning fake data.

**React**
- Function components, named exports, one component per file, file name = component name.
- Components are thin: they read via selectors and call `mutateActive`/`app/actions`. No business logic, no direct DOM drawing.
- Selectors that return derived arrays/objects must be stable (select primitives or memoize) to avoid render loops.

**State**
- Zustand store per concern (`ui`, `selection`, `viewport`, `navigation`, `interaction`, `project`, `runtime`). Do not create a god-store.
- Cross-store orchestration lives in `modeController.ts`, `engines.ts`, `app/actions.ts` — not inside stores.

**SCSS**
- Entry `styles/main.scss`; partials in `abstracts/`, `base/`, `layout/`, `components/`. Use `@use`, never `@import`.
- BEM with `hg-` prefix: `.hg-panel__header`, state classes `.is-active`, `.is-folded`.
- Use tokens from `abstracts/_variables.scss`; no hard-coded colors/spacing in components.

**Tests**
- Vitest, colocated `*.test.ts`. Use `core/testing/harness.ts` (`createHarness`) — it wires the same history post-processors as the real stores.
- Every core behavior gets a test; bug fixes start with a failing test.

**Naming and structure**
- `camelCase` functions/variables, `PascalCase` types/components, `SCREAMING_SNAKE` constants.
- Files: `camelCase.ts` for modules, `PascalCase.tsx` for components.
- Imports: relative within `src`. (The `@/` alias exists in tsconfig/vite but the codebase uses relative paths; stay consistent.)

## 6. How to add things

| Task | Where |
| --- | --- |
| New node/edge appearance property | `types/appearance.ts` -> `core/appearance/defaults.ts` -> `core/registry/styleSlots.ts` if it holds a color/gradient/font/image -> renderer `drawNode`/`drawEdge` -> editor in `components/rightPanel/appearance/` -> add path to `AnimatableProperty` if animatable -> bump schema + migrate |
| New data entry kind | `types/data.ts` (union) -> `createDataEntry.ts` + an editor in `rightPanel/data/` wired in `DataEntryEditor` -> consumers (`template.ts`, `scriptApi.getData`) -> migrate |
| New portal kind | `PortalRole` in `types/graph.ts` -> `computeDesiredPortals` + `portalSide` in `core/model/portals.ts` -> tests in `portals.test.ts` |
| New tool | `canvas/tools/<name>Tool.ts` -> register in `toolRegistry.ts` -> add `ToolId` in `types/ui.ts` -> toolbar button in `components/layout/toolbar/EditTools.tsx` -> hotkey in `app/hotkeys.ts` |
| New inspector field | `components/rightPanel/appearance/*` editor using `useEdit` (see 4.13); reuse `ShapeAppearanceEditor` / `LineStyleEditor` so defaults and tag styles get it for free |
| New preset | new `*Preset.ts` (fields + `resolveFields` + `generate`) + list in `core/presets/index.ts` + a test using `expectInsertable` (no UI code needed) |
| New trigger source/action | `types/trigger.ts` -> `triggerResolver.ts` -> `core/triggers/executeBinding.ts` -> `TriggersTab` editor |
| New script API function | `types/script.ts` -> `core/scripting/scriptApi.ts` (route writes through `deps.mutate`) |
| Change the persisted shape | `types/*` -> `core/model/factories.ts` (`CURRENT_SCHEMA_VERSION`) -> `core/io/migrate.ts` (`MIGRATIONS[old]`, and hydration defaults if hand-written files may omit it) -> `core/io/schema.ts` -> `core/testing/richProject.ts` fixture |
| New model mutation | `core/model/mutations.ts` (draft-level, enforce invariants, return/throw as in 4.1) + a test |
| New app command | `app/actions.ts` (+ a test in `actions.test.ts`), then an entry in `buildHotkeys()` and the toolbar button (use `hotkeyTitle(id)` for its tooltip) |
| New server endpoint | `server/routes/*.ts`; keep storage in `server/storage/` |

## 7. Do / Don't

**Do**
- Run `npm run typecheck` and `npm test` after every change.
- Keep core logic pure and unit-testable.
- Label every mutation; use `mergeKey` for gestures.
- Handle bad input on import (`validateProject` / `repairProject`) instead of crashing.

**Don't**
- Don't treat edges as hyperedges: `tail` and `head` are single node ids.
- Don't create, delete or rename portal nodes outside `core/model/portals.ts`.
- Don't mutate project objects outside an Immer recipe.
- Don't store a full appearance on a node or edge, or read `object.appearance` for drawing; store overrides, draw `resolve*Appearance`.
- Don't import `store/`, React, or DOM APIs inside `core/`.
- Don't put runtime/UI state (selection, hover, viewport, animation playback) in the project file.
- Don't write to the real project from view mode.
- Don't call `eval`/`new Function` anywhere except `core/scripting/scriptSandbox.ts`.
- Don't trigger React renders from the render loop.
- Don't add new dependencies without a clear need; prefer the existing stack.

## 8. Glossary

- **Edge** — a directed connection from one node (`tail`) to one node (`head`). Parallel edges and self-loops are allowed.
- **Badge** — the shape + image + label drawn on an edge (formerly "hub").
- **Override** — a value an object stores explicitly in its sparse `appearance`; everything else is inherited from tag styles and project defaults.
- **Graph view** — one plane (`GraphView`) with its own nodes/edges; the project holds many.
- **Subgraph** — the graph view an object (node or edge) owns; "going into" the object opens it.
- **Supergraph** — the view an owner lives in, relative to its subgraph.
- **Portal** — an automatic, undeletable node inside a subgraph standing for an owner's connection to the supergraph (`outgoing`, `incoming`, `edgeTail`, `edgeHead`).
- **Path** — the user's route of nested graph views (breadcrumb).
- **Sandbox** — temporary clone of the project used in view mode.
- **Registry** — auto-collected catalogue of tags, colors, gradients, fonts, images, data keys.
- **Preset** — a configurable generator for a small graph (array, matrix, list, binary tree, neural network, codebase architecture, JavaScript codebase, Wave Function Collapse).
