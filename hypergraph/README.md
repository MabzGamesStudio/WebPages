# hypergraph

A local, data-driven hypergraph editor. React + TypeScript + SCSS on a `<canvas>` plane, served by a small Express server that saves projects as JSON files.

> **Status: runnable.** The model, history, registry, appearance cascade, geometry, triggers, scripting, animation and persistence layers are implemented and unit-tested; the canvas renderer, canvas tools and the whole interface (toolbar, library panel, inspector, view-mode info panel, dialogs, toasts) are implemented and were driven in a real browser. Tests for the renderer, tools and interface components are still to come.

## Run

```bash
npm install
npm run dev        # server on :3001, client on http://localhost:5173
npm run typecheck  # client + server
npm test           # vitest
npm run build && npm start   # production: Express serves dist/ on :3001
```

Saved projects live in `data/projects/*.json` (override with `HG_DATA_DIR`).

## Publish as a static site

```
npm run build:pages
```

Builds into `../pages/hypergraph` (beside this folder); upload or commit that folder. There is no server there, so projects are saved in the visitor's browser (IndexedDB), per browser and per site address. Use *Export* / *Import* to move a project between them. The build only empties its own `hg-assets` folder.

## Layout

```
server/                 Express API + flat-file project storage
  index.ts              app entry (API + static in production)
  routes/projects.ts    GET/PUT/DELETE /api/projects[/:id]
  storage/fileStore.ts  atomic JSON read/write
src/
  types/                shared types (nodes, edges, appearance, animation, triggers, data, registry, project, history, script, preset, ui)
  utils/                id, math, color, deepMerge, events, notImplemented
  core/                 pure logic (no React / no stores)
    model/              factories, queries, draft mutations, validation
    appearance/         defaults, cascade resolve, label templates
    registry/           auto-collected tags/colors/fonts/images/keys
    history/            patch-based undo/redo (Immer)
    navigation/         nested graph-view path helpers
    triggers/           events, resolver, engine
    scripting/          sandbox, ScriptApi, runner
    runtime/            view-mode sandbox
    animation/          easing, interpolators, engine
    geometry/           viewport math, bounds, shapes, edge paths, hit testing, snapping
    io/                 schema, migrate, serialize, import/export
    presets/            array, matrix, list, binary tree, neural network, architecture, codebase, WFC
    analysis/           JavaScript / TypeScript dependency analysis
    wfc/                Wave Function Collapse
  store/                zustand stores, mutator (mode routing), engines wiring, mode controller
  canvas/               render loop, renderer/ (draw*), tools/ (select, multiselect, create node/edge, pan, view)
  components/           layout (toolbar, panels), common controls, left panel tabs, right inspector, view-mode UI
  app/                  App, bootstrap, actions, hotkeys
  api/                  typed client for the local server
  styles/               SCSS: abstracts, base, layout, components
AI_INSTRUCTIONS.md      project context + conventions for AI assistants
```

## Using it

- **Edit mode** (default): pick a tool in the toolbar (select, marquee, create node, create edge, pan), drag to move, double-click a node to rename it, `Del` deletes, `Ctrl/Cmd+Z` undoes, arrow keys nudge the selection (Shift = 10 steps), `Ctrl/Cmd+C / X / V` copy, cut and paste, `Ctrl/Cmd+D` duplicates, `Ctrl/Cmd+] / [` move it forward / backward. A second edge between the same two nodes automatically curves into its own lane; Alt+click an edge to add a waypoint, Alt+click or double-click a waypoint to remove it. Select something and use the **Inspector** on the right: *Metadata* (name, tags, position, subgraph), *Appearance* (shape, fill, gradients, outline, shadow, image, text, arrows, dashes, animations, buttons), *Data* (values, key/value tables, scripts, triggers, inputs), *Triggers* (when X happens, do Y, plus the script console).
- **Library panel** on the left: *Presets* (array, matrix, list, binary tree, neural network, codebase architecture, JavaScript codebase, Wave Function Collapse), *Global* options (grid, colors, default looks, global events and buttons), *Registry* (everything the project uses, rename-everywhere, tag styles) and *Views* (the tree of subgraphs).
- **View mode**: click objects to see their info and fire their triggers. Changes made by scripts there are temporary; *Reset session* throws them away.
- Edges are drawn between exactly two nodes; to make a hypergraph, give a node or edge a **subgraph** (Metadata tab) and open it from the breadcrumb or the Open button.

### Presets that need a word

- **Codebase architecture**: an example system with icons (load balancer, API gateway and servers, cache, shard router, shards and replicas, queue, workers and more). Click a node in view mode for its details.
- **JavaScript codebase**: press *Choose folder…* (up to 5,000 source files / 20 MB; `node_modules` and build output are skipped). You start with the folder's top-level folders and files; double click to go inside, down to a file's functions and variables. Dashed nodes are things in other places (*Go to* jumps there). Buttons under each node: *Code*, *Notes* (source comments and your own notes), *Deps* (direct dependencies) and *Deep* (several layers; change the number in the window). *Max nodes* and *Dependency depth* are under *Global* options. The top level also has four overview graphs: *Data structures*, *APIs* (routes matched to the requests that call them), *Function triggers* and *User interactions*. They are found by reading the code's patterns, so unusual libraries or computed names can be missed. The code window is syntax coloured.
- **Wave Function Collapse**: choose a small pixel image (up to 64 × 64), a tileset sheet, or an example tile map, set the tile size for the last two, and add it. The editor switches to view mode: click a cell to collapse it, or use *Step*, *Run all* and *Reset*. View-mode changes are temporary.

## Key ideas

- **One mutation path.** All changes go through `mutateActive`: edit mode edits the real project (undoable, saved); view mode edits a throwaway sandbox.
- **Everything undoable.** User actions, presets, imports, scripts and trigger cascades are Immer patches in a history stack.
- **Edges connect one node to one node.** Parallel edges between the same pair are fine, each with its own id and properties.
- **Hypergraph = nesting.** Any node or edge can own a subgraph (another graph view) you can navigate into. A subgraph automatically contains undeletable *portal* nodes for what the owner connects to: one per outgoing/incoming edge for a node, a tail and a head portal for an edge.
- **Data-driven objects.** Each node/edge has `id`, `name`, `tags`, `subgraph`, `position`, an array of typed `data` entries (raw, key/value, script, trigger, input), appearance and buttons.
- **Canvas is imperative.** React owns the element; rendering and pointer input run outside React.

See `AI_INSTRUCTIONS.md` for rules and "how to add X" recipes.
