# Shared site chrome

Two small browser scripts and one Vite helper shared by every project in this repository.

| File | Purpose |
| --- | --- |
| `safeScreenSpace.js` | Adds safe-area padding to the page and provides the consistent **Safe space** modal (the X divided into top / right / bottom / left regions). |
| `faviconFallback.js` | If `favicons/<project>/` is missing, swaps each icon link to the matching file in `favicons/Mabz/`. |
| `viteSiteChrome.mjs` | Vite plugin: stops Vite from copying/rewriting favicon links, rewrites them for `pages/<project>/`, and serves `/favicons/*` from the repository root during dev. |

## Conventions

- Project names are **camelCase everywhere**: source folder, `pages/<name>/`, `favicons/<name>/`, page titles and home-page cards.
- Every page links its icons to the project's own favicon folder, one level up from the source page and two levels up from a built page:
  - source page `webTools/index.html` → `../favicons/webTools/...`
  - built page `pages/webTools/index.html` → `../../favicons/webTools/...`
- `shared/faviconFallback.js` swaps to `favicons/Mabz/` at runtime when the project folder is missing (`investing`, `stocksGame`, `storageLogger`, `travelPlanner`, `vibeShare` currently have no folder of their own).
- Every project has a `Safe space` trigger (`data-safe-space-open`) in its settings or on its main page. The modal, storage key and behaviour are identical everywhere.
- `localStorage["safeScreenSpace"]` is `{"top":N,"right":N,"bottom":N,"left":N}` — percentages of the screen, shared by the whole origin/site.

## Safe space API

```js
window.SafeScreenSpace.open();                    // open the modal
window.SafeScreenSpace.get();                     // {top,right,bottom,left}
window.SafeScreenSpace.set({ top: 6, right: 0, bottom: 4, left: 0 }); // persist + apply
window.SafeScreenSpace.reset();
```

CSS custom properties available on `<html>` for page-level layouts:

```css
--safe-top: 6;            /* percent */
--safe-top-px: 42.3px;    /* pixels, updated on resize */
/* likewise --safe-right(-px), --safe-bottom(-px), --safe-left(-px) */
```

The module pads `body` with `box-sizing: border-box` while a value is non-zero.
Full-viewport layouts should therefore either use `height: 100%` (not `100vh`) or
position themselves with the `--safe-*-px` variables, so the padding actually
insets the app. `position: fixed; inset: 0` roots should use
`inset: var(--safe-top-px, 0px) var(--safe-right-px, 0px) var(--safe-bottom-px, 0px) var(--safe-left-px, 0px)`.

## Adding it to a Vite project

1. `index.html`: add the project's favicon links (`../favicons/<project>/...`).
2. `vite.config.ts`: import and add the plugin:

   ```ts
   import { siteChrome } from '../shared/viteSiteChrome.mjs';
   export default defineConfig({ plugins: [react(), ...siteChrome()] });
   ```

3. Entry module (`src/main.tsx` / `src/main.ts`): side-effect import both scripts:

   ```ts
   import '../../shared/safeScreenSpace.js';
   import '../../shared/faviconFallback.js';
   ```

   (`atomSim/web` is two levels below the root, so use `../../../shared/...`.)
4. Add a `<button data-safe-space-open>` to the main page or settings.
5. Make the app's outer layout respect the safe padding (see `shared/README` above).

## Adding it to a static project

```html
<script src="../../shared/safeScreenSpace.js"></script>
<script src="../../shared/faviconFallback.js"></script>
<!-- relative prefix: ./shared from the repo home page, ../shared from a root-level source project -->
```

`webTools` serves its own folder as the site root, so it carries copies in
`webTools/js/`. Run `npm run sync:shared` from the repository root after
changing either shared script; `webTools/build.js` copies them into the build.

## Verification snippets

```js
// safe space persisted + applied
JSON.parse(localStorage.getItem('safeScreenSpace'))
getComputedStyle(document.body).paddingTop
// favicon target
[...document.querySelectorAll('link[rel~="icon"]')].map(l => l.getAttribute('href'))
// modal open + shadow DOM
window.SafeScreenSpace.open();
document.getElementById('safe-screen-space-host').shadowRoot.querySelector('.overlay')
```
