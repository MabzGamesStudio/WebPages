/*
 * Favicon fallback — shared across every project in this repository.
 *
 * Every page links its icons to  .../favicons/<project>/...  If that project
 * folder (or its icon set) is missing, this script swaps the links to the
 * matching files in  .../favicons/Mabz/  instead, without any build-time check.
 *
 * It works from any page depth because it only rewrites the folder segment of
 * the href that is already present in the page, e.g.
 *   ../../favicons/webTools/favicon.ico  ->  ../../favicons/Mabz/favicon.ico
 *
 * Usage: include this script after the favicon <link> tags (or import it in a
 * bundled entry). No configuration is needed.
 */
(function () {
  'use strict';

  if (window.__faviconFallbackInstalled) return;
  window.__faviconFallbackInstalled = true;

  var FALLBACK = 'Mabz';
  var ICON_SELECTOR = [
    'link[rel~="icon"]',
    'link[rel="shortcut icon"]',
    'link[rel="apple-touch-icon"]',
    'link[rel="apple-touch-icon-precomposed"]',
  ].join(',');
  // [whole, prefix, project, file]
  var FAVICON_PATH = /^(.*?\/favicons\/)([^/]+)\/(.+)$/;

  function run() {
    var links = document.querySelectorAll(ICON_SELECTOR);
    var folders = Object.create(null);

    for (var i = 0; i < links.length; i += 1) {
      var href = links[i].getAttribute('href');
      if (!href) continue;
      var match = href.match(FAVICON_PATH);
      if (!match || match[2] === FALLBACK) continue;
      var folder = match[1] + match[2] + '/';
      if (!folders[folder]) folders[folder] = { prefix: match[1], project: match[2], items: [] };
      folders[folder].items.push({ link: links[i], file: match[3] });
    }

    Object.keys(folders).forEach(function (folder) {
      var group = folders[folder];
      var items = group.items;
      var finished = false;

      function fallback() {
        if (finished) return;
        finished = true;
        for (var j = 0; j < items.length; j += 1) {
          items[j].link.setAttribute('href', group.prefix + FALLBACK + '/' + items[j].file);
        }
      }

      // All favicon folders in this repo share the same icon set, so probing
      // one small PNG is enough to know whether the project folder exists.
      var probe = new Image();
      probe.onload = function () { finished = true; };
      probe.onerror = fallback;
      probe.src = folder + 'favicon-32x32.png';
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true });
  } else {
    run();
  }
})();
