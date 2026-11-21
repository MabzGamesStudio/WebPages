// Keeps development servers from adding their own HTML to the page.
//
// VS Code Live Server (and similar reload servers) rewrite served HTML and insert a reload
// script before </body>. That script is fine while developing, but it is not part of the
// app: it shows up in the DOM, leaks into anything that copies the page, and can inject
// error overlays. The built site and `npm run dev` serve the files untouched, so this file
// is a no-op there — it only removes what a reload server added.
(function () {
    "use strict";

    // A reload script loaded from a URL (the classic <script src=".../livereload.js">).
    var RELOAD = /(^|\/)(livereload|live-server|browser-sync|_live|@vite\/client)/i;

    // An INLINE reload script has no src, so it has to be recognised by its own code. Match
    // only strings that appear in the injected client and never in a normal page. Do NOT
    // match the words "Live Server" / "livereload" on their own: the app's own scripts may
    // mention them (e.g. in a comment or a RegExp), and removing the app's scripts breaks
    // the page.
    var INLINE = /IsThisFirstTime_Log_From_LiveServer|Live reload enabled\.|WebSocket for Live-Reloading|live-server-client|browser-sync-client|@vite\/client/i;

    function looksInjected(node) {
        try {
            if (node.tagName === "SCRIPT") {
                var src = node.getAttribute("src") || "";
                if (src && RELOAD.test(src)) return true;
                // Some servers inline their client script.
                var text = node.textContent || "";
                if (INLINE.test(text)) return true;
            }
            if (node.id && /^livereload/i.test(node.id)) return true;
            if (node.getAttribute && /livereload/i.test(node.getAttribute("class") || "")) return true;
        } catch (e) { /* ignore */ }
        return false;
    }

    function strip(root) {
        if (!root || !root.querySelectorAll) return;
        root.querySelectorAll("script,div,iframe,link,style").forEach(function (node) {
            if (looksInjected(node)) node.remove();
        });
    }

    strip(document);

    // Servers inject after the document is parsed: keep watching for a moment.
    if (typeof MutationObserver === "function") {
        var observer = new MutationObserver(function (records) {
            for (var i = 0; i < records.length; i++) {
                var added = records[i].addedNodes || [];
                for (var j = 0; j < added.length; j++) {
                    var node = added[j];
                    if (node.nodeType !== 1) continue;
                    if (looksInjected(node)) { node.remove(); continue; }
                    strip(node);
                }
            }
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
        // Nothing meaningful is injected after a few seconds.
        setTimeout(function () { observer.disconnect(); }, 8000);
    }
})();
