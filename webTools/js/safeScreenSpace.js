/*
 * Safe screen space — shared across every project in this repository.
 *
 * Adds padding to the page for the parts of a phone/browser window that cannot
 * be interacted with (notches, rounded corners, browser bars, …).
 *
 *   localStorage["safeScreenSpace"] = {"top":0,"right":0,"bottom":0,"left":0}
 *
 * Values are percentages of the whole screen: top/bottom of the screen height,
 * left/right of the screen width. The same key is shared by every page on the
 * site (localStorage is per-origin), so one setting applies everywhere.
 *
 * Usage
 *   <script src=".../shared/safeScreenSpace.js"></script>
 *   <button data-safe-space-open>Safe space</button>
 *
 * The module exposes window.SafeScreenSpace:
 *   open(), close(), get(), set({top,right,bottom,left}), reset()
 *
 * It also publishes CSS custom properties on <html> for any page-level layout
 * that needs to respect the safe area itself:
 *   --safe-top, --safe-right, --safe-bottom, --safe-left        (percent numbers)
 *   --safe-top-px, --safe-right-px, --safe-bottom-px, --safe-left-px (pixels)
 *
 * No dependencies; works as a classic script or as a side-effect import in a
 * bundled app. The modal lives in a shadow root so each project's CSS cannot
 * change it.
 */
(function () {
  'use strict';

  if (window.SafeScreenSpace && window.SafeScreenSpace.__safeScreenSpace) return;

  var STORAGE_KEY = 'safeScreenSpace';
  var SIDES = ['top', 'right', 'bottom', 'left'];
  var MAX_PERCENT = 50;
  var STYLE_ID = 'safe-screen-space-style';
  var HOST_ID = 'safe-screen-space-host';

  var current = { top: 0, right: 0, bottom: 0, left: 0 };
  var draft = null;
  var open = false;
  var activeSide = null;
  var previousFocus = null;

  var host = null;
  var shadow = null;
  var els = null;

  // ------------------------------------------------------------------ state

  function clamp(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    return Math.max(0, Math.min(MAX_PERCENT, Math.round(n * 10) / 10));
  }

  function normalize(raw) {
    var out = { top: 0, right: 0, bottom: 0, left: 0 };
    if (raw && typeof raw === 'object') {
      for (var i = 0; i < SIDES.length; i += 1) out[SIDES[i]] = clamp(raw[SIDES[i]]);
    }
    return out;
  }

  function clone(state) {
    return { top: state.top, right: state.right, bottom: state.bottom, left: state.left };
  }

  function readStored() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { top: 0, right: 0, bottom: 0, left: 0 };
      return normalize(JSON.parse(raw));
    } catch (error) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
  }

  function writeStored(state) {
    var next = normalize(state);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      /* storage may be unavailable (private mode, file://); the page still gets padded */
    }
    return next;
  }

  function format(value) {
    var rounded = Math.round(value * 10) / 10;
    return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + '%';
  }

  // --------------------------------------------------------------- applying

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      'html[data-safe-screen-space="on"] body{',
      '  box-sizing:border-box!important;',
      '  padding-top:var(--safe-top-px,0px)!important;',
      '  padding-right:var(--safe-right-px,0px)!important;',
      '  padding-bottom:var(--safe-bottom-px,0px)!important;',
      '  padding-left:var(--safe-left-px,0px)!important;',
      '}',
      'html[data-safe-screen-space="on"]{',
      '  scroll-padding-top:var(--safe-top-px,0px);',
      '  scroll-padding-right:var(--safe-right-px,0px);',
      '  scroll-padding-bottom:var(--safe-bottom-px,0px);',
      '  scroll-padding-left:var(--safe-left-px,0px);',
      '}',
      /* Optional consistent trigger styling; projects may style their own. */
      '.safe-space-trigger{',
      '  display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;',
      '  border:1px solid rgba(255,255,255,.25);background:rgba(15,23,42,.86);color:#eef2f7;',
      '  font:600 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;',
      '  box-shadow:0 4px 14px rgba(0,0,0,.25);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);',
      '  white-space:nowrap;',
      '}',
      '.safe-space-trigger:hover{border-color:rgba(255,255,255,.55)}',
      '.safe-space-trigger:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}',
      '.safe-space-trigger--floating{position:fixed;z-index:2147482000;',
      '  right:calc(var(--safe-right-px,0px) + 12px);bottom:calc(var(--safe-bottom-px,0px) + 12px);}',
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function applyState(state) {
    var root = document.documentElement;
    var width = window.innerWidth || root.clientWidth || 1;
    var height = window.innerHeight || root.clientHeight || 1;
    var next = normalize(state);

    for (var i = 0; i < SIDES.length; i += 1) {
      var side = SIDES[i];
      root.style.setProperty('--safe-' + side, String(next[side]));
    }
    root.style.setProperty('--safe-top-px', (next.top / 100) * height + 'px');
    root.style.setProperty('--safe-right-px', (next.right / 100) * width + 'px');
    root.style.setProperty('--safe-bottom-px', (next.bottom / 100) * height + 'px');
    root.style.setProperty('--safe-left-px', (next.left / 100) * width + 'px');

    var active = next.top > 0 || next.right > 0 || next.bottom > 0 || next.left > 0;
    if (active) root.setAttribute('data-safe-screen-space', 'on');
    else root.removeAttribute('data-safe-screen-space');

    window.safeScreenSpace = next;
  }

  // ------------------------------------------------------------------ modal

  function modalStyles() {
    return [
      ':host{all:initial}',
      '*,*::before,*::after{box-sizing:border-box}',
      '.overlay{',
      '  position:absolute;inset:0;overflow:hidden;',
      '  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f1f5f9;',
      '  -webkit-user-select:none;user-select:none;touch-action:none;',
      '  background:rgba(2,6,23,.52);',
      '  animation:safeFade .12s ease-out;',
      '}',
      '@keyframes safeFade{from{opacity:0}to{opacity:1}}',
      '.map{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.region{fill:rgba(148,163,184,.08);transition:fill .12s ease;outline:none}',
      '.region--top,.region--bottom{cursor:ns-resize}',
      '.region--left,.region--right{cursor:ew-resize}',
      '.region:hover,.region.is-active{fill:rgba(56,189,248,.22)}',
      '.x{stroke:rgba(248,250,252,.55);stroke-width:2;stroke-dasharray:7 7;vector-effect:non-scaling-stroke;pointer-events:none}',
      '.safe-line{stroke:#38bdf8;stroke-width:2.5;vector-effect:non-scaling-stroke;pointer-events:none;filter:drop-shadow(0 0 3px rgba(56,189,248,.8))}',
      '.handle{position:absolute;display:grid;place-items:center;width:30px;height:30px;border-radius:999px;',
      '  border:1px solid rgba(56,189,248,.85);background:rgba(8,47,73,.9);color:#e0f2fe;font-size:14px;line-height:1;',
      '  transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.35)}',
      '.handle--top,.handle--bottom{cursor:ns-resize}',
      '.handle--left,.handle--right{cursor:ew-resize}',
      '.region-label{position:absolute;display:flex;align-items:center;gap:6px;pointer-events:none;',
      '  padding:5px 10px;border-radius:999px;background:rgba(2,6,23,.62);border:1px solid rgba(148,163,184,.35);',
      '  font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#cbd5e1}',
      '.region-label b{color:#7dd3fc;font-size:13px;letter-spacing:0;font-variant-numeric:tabular-nums}',
      '.region-label--top{top:16%;left:50%;transform:translateX(-50%)}',
      '.region-label--bottom{bottom:20%;left:50%;transform:translateX(-50%)}',
      '.region-label--left{left:11%;top:50%;transform:translateY(-50%)}',
      '.region-label--right{right:11%;top:50%;transform:translateY(-50%)}',
      '.topbar{position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:2;',
      '  display:flex;align-items:center;gap:14px;max-width:min(760px,calc(100vw - 28px));',
      '  padding:10px 12px 10px 18px;border-radius:14px;background:rgba(2,6,23,.85);',
      '  border:1px solid rgba(148,163,184,.35);box-shadow:0 10px 30px rgba(0,0,0,.35);pointer-events:auto}',
      '.topbar h2{margin:0;font-size:16px;line-height:1.2;white-space:nowrap;font-weight:700}',
      '.topbar p{margin:0;font-size:12px;line-height:1.35;color:#94a3b8;max-width:40ch}',
      '.close{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:999px;',
      '  border:1px solid rgba(148,163,184,.4);background:rgba(15,23,42,.8);color:#cbd5e1;font-size:18px;line-height:1;cursor:pointer}',
      '.close:hover{border-color:#38bdf8;color:#fff}',
      '.footer{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:2;',
      '  display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px 18px;',
      '  max-width:calc(100vw - 20px);padding:10px 14px;border-radius:14px;background:rgba(2,6,23,.87);',
      '  border:1px solid rgba(148,163,184,.35);box-shadow:0 10px 30px rgba(0,0,0,.35);pointer-events:auto}',
      '.values{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 14px;font-size:12px;color:#94a3b8}',
      '.values span{white-space:nowrap}',
      '.values b{color:#7dd3fc;font-weight:700;font-variant-numeric:tabular-nums}',
      '.actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}',
      '.actions button{padding:8px 14px;border-radius:9px;border:1px solid rgba(148,163,184,.4);',
      '  background:rgba(15,23,42,.9);color:#e2e8f0;font:600 13px/1.1 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer}',
      '.actions button:hover{border-color:#38bdf8}',
      '.actions button.primary{background:#0ea5e9;border-color:#0ea5e9;color:#fff}',
      '.actions button.primary:hover{background:#38bdf8;border-color:#38bdf8}',
      'button:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}',
      '@media (max-width:640px){',
      '  .topbar{top:8px;padding:8px 10px 8px 12px;gap:8px;border-radius:12px}',
      '  .topbar h2{font-size:14px}',
      '  .topbar p{display:none}',
      '  .footer{bottom:8px;padding:8px 10px;gap:6px 10px;border-radius:12px}',
      '  .values{font-size:11px;gap:2px 10px}',
      '  .actions button{padding:7px 11px;font-size:12px}',
      '  .region-label{padding:4px 8px;font-size:10px}',
      '  .region-label b{font-size:11px}',
      '  .region-label--top{top:20%}',
      '  .region-label--bottom{bottom:26%}',
      '  .handle{width:26px;height:26px;font-size:12px}',
      '}',
    ].join('\n');
  }

  function buildModal() {
    if (host) return;

    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;';
    shadow = host.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = modalStyles();
    shadow.appendChild(style);

    var overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Safe screen space');
    overlay.innerHTML =
      '<svg class="map" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      '<polygon class="region region--top" data-side="top" points="0,0 100,0 50,50"></polygon>' +
      '<polygon class="region region--right" data-side="right" points="100,0 100,100 50,50"></polygon>' +
      '<polygon class="region region--bottom" data-side="bottom" points="100,100 0,100 50,50"></polygon>' +
      '<polygon class="region region--left" data-side="left" points="0,100 0,0 50,50"></polygon>' +
      '<line class="x" x1="0" y1="0" x2="100" y2="100"></line>' +
      '<line class="x" x1="100" y1="0" x2="0" y2="100"></line>' +
      '<line class="safe-line" data-line="top" x1="0" y1="0" x2="100" y2="0"></line>' +
      '<line class="safe-line" data-line="right" x1="100" y1="0" x2="100" y2="100"></line>' +
      '<line class="safe-line" data-line="bottom" x1="0" y1="100" x2="100" y2="100"></line>' +
      '<line class="safe-line" data-line="left" x1="0" y1="0" x2="0" y2="100"></line>' +
      '</svg>' +
      '<div class="topbar">' +
      '<h2>Safe screen space</h2>' +
      '<p>Drag inside the top, right, bottom or left region to move its safe-space line. Values are a percent of the screen width or height.</p>' +
      '<button class="close" type="button" data-action="cancel" aria-label="Close safe screen space">&times;</button>' +
      '</div>' +
      '<div class="handle" data-handle="top">&#x2195;</div>' +
      '<div class="handle" data-handle="right">&#x2194;</div>' +
      '<div class="handle" data-handle="bottom">&#x2195;</div>' +
      '<div class="handle" data-handle="left">&#x2194;</div>' +
      '<div class="region-label region-label--top">Top <b data-value="top">0%</b></div>' +
      '<div class="region-label region-label--right">Right <b data-value="right">0%</b></div>' +
      '<div class="region-label region-label--bottom">Bottom <b data-value="bottom">0%</b></div>' +
      '<div class="region-label region-label--left">Left <b data-value="left">0%</b></div>' +
      '<div class="footer">' +
      '<div class="values">' +
      '<span>Top <b data-chip="top">0%</b></span>' +
      '<span>Right <b data-chip="right">0%</b></span>' +
      '<span>Bottom <b data-chip="bottom">0%</b></span>' +
      '<span>Left <b data-chip="left">0%</b></span>' +
      '</div>' +
      '<div class="actions">' +
      '<button type="button" data-action="reset">Reset</button>' +
      '<button type="button" data-action="cancel">Cancel</button>' +
      '<button type="button" data-action="save" class="primary">Save</button>' +
      '</div>' +
      '</div>';

    shadow.appendChild(overlay);
    (document.body || document.documentElement).appendChild(host);

    els = {
      overlay: overlay,
      regions: {},
      lines: {},
      handles: {},
      labels: {},
      chips: {},
      save: overlay.querySelector('[data-action="save"]'),
    };
    for (var i = 0; i < SIDES.length; i += 1) {
      var side = SIDES[i];
      els.regions[side] = overlay.querySelector('.region--' + side);
      els.lines[side] = overlay.querySelector('[data-line="' + side + '"]');
      els.handles[side] = overlay.querySelector('[data-handle="' + side + '"]');
      els.labels[side] = overlay.querySelector('.region-label--' + side + ' [data-value]');
      els.chips[side] = overlay.querySelector('[data-chip="' + side + '"]');
      els.regions[side].addEventListener('pointerdown', onPointerDown);
    }

    overlay.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
      if (!button) return;
      event.preventDefault();
      var action = button.getAttribute('data-action');
      if (action === 'save') saveModal();
      else if (action === 'reset') resetDraft();
      else if (action === 'cancel') closeModal();
    });
  }

  function updateModal() {
    if (!els || !draft) return;
    var t = draft.top;
    var r = draft.right;
    var b = draft.bottom;
    var l = draft.left;

    els.lines.top.setAttribute('y1', t);
    els.lines.top.setAttribute('y2', t);
    els.lines.right.setAttribute('x1', 100 - r);
    els.lines.right.setAttribute('x2', 100 - r);
    els.lines.bottom.setAttribute('y1', 100 - b);
    els.lines.bottom.setAttribute('y2', 100 - b);
    els.lines.left.setAttribute('x1', l);
    els.lines.left.setAttribute('x2', l);

    els.handles.top.style.left = '50%';
    els.handles.top.style.top = t + '%';
    els.handles.bottom.style.left = '50%';
    els.handles.bottom.style.top = 100 - b + '%';
    els.handles.left.style.left = l + '%';
    els.handles.left.style.top = '50%';
    els.handles.right.style.left = 100 - r + '%';
    els.handles.right.style.top = '50%';

    for (var i = 0; i < SIDES.length; i += 1) {
      var side = SIDES[i];
      var text = format(draft[side]);
      els.labels[side].textContent = text;
      els.chips[side].textContent = text;
    }
  }

  function dragValue(side, event) {
    var width = window.innerWidth || document.documentElement.clientWidth || 1;
    var height = window.innerHeight || document.documentElement.clientHeight || 1;
    if (side === 'top') return clamp((event.clientY / height) * 100);
    if (side === 'bottom') return clamp(((height - event.clientY) / height) * 100);
    if (side === 'left') return clamp((event.clientX / width) * 100);
    return clamp(((width - event.clientX) / width) * 100);
  }

  function setActiveRegion(side) {
    if (!els) return;
    for (var i = 0; i < SIDES.length; i += 1) {
      els.regions[SIDES[i]].classList.toggle('is-active', SIDES[i] === side);
    }
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    var side = event.currentTarget.getAttribute('data-side');
    if (!draft) return;
    activeSide = side;
    setActiveRegion(side);
    if (event.currentTarget.setPointerCapture) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (error) {}
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function onPointerMove(event) {
    if (!open || !activeSide || !draft) return;
    draft[activeSide] = dragValue(activeSide, event);
    updateModal();
    applyState(draft); // live preview behind the overlay
    event.preventDefault();
  }

  function endDrag(event) {
    if (!activeSide) return;
    if (event && event.currentTarget && event.currentTarget.releasePointerCapture) {
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch (error) {}
    }
    activeSide = null;
    setActiveRegion(null);
  }

  function onKeyDown(event) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab' || !shadow) return;
    var focusable = Array.prototype.slice.call(shadow.querySelectorAll('button'));
    if (focusable.length === 0) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = shadow.activeElement || document.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // ------------------------------------------------------------------ open/close

  function openModal() {
    ensureStyles();
    buildModal();
    if (open) return;
    open = true;
    previousFocus = document.activeElement;
    draft = clone(current);
    host.style.display = 'block';
    updateModal();
    setActiveRegion(null);
    document.documentElement.classList.add('safe-space-modal-open');
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    if (els.save && els.save.focus) els.save.focus();
  }

  function closeModal() {
    if (!open) return;
    open = false;
    activeSide = null;
    if (host) host.style.display = 'none';
    draft = null;
    if (els) setActiveRegion(null);
    document.documentElement.classList.remove('safe-space-modal-open');
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    applyState(current);
    if (previousFocus && previousFocus.focus) {
      try { previousFocus.focus(); } catch (error) {}
    }
    previousFocus = null;
  }

  function saveModal() {
    current = writeStored(draft || current);
    applyState(current);
    closeModal();
  }

  function resetDraft() {
    draft = { top: 0, right: 0, bottom: 0, left: 0 };
    updateModal();
    applyState(draft);
  }

  // ------------------------------------------------------------------ wiring

  function wireTriggers() {
    document.addEventListener('click', function (event) {
      var target = event.target;
      var trigger = target && target.closest ? target.closest('[data-safe-space-open]') : null;
      if (!trigger) return;
      event.preventDefault();
      openModal();
    });
  }

  function init() {
    ensureStyles();
    current = readStored();
    applyState(current);
    wireTriggers();
  }

  // Expose the public API even before init (open() initializes lazily).
  window.SafeScreenSpace = {
    __safeScreenSpace: true,
    STORAGE_KEY: STORAGE_KEY,
    open: openModal,
    close: closeModal,
    get: function () { return clone(current); },
    set: function (state) {
      current = writeStored(state);
      applyState(current);
      return clone(current);
    },
    reset: function () {
      current = writeStored({ top: 0, right: 0, bottom: 0, left: 0 });
      applyState(current);
      return clone(current);
    },
  };

  // Make sure the modal's open class cannot leave the page scrollable.
  var lockStyle = document.createElement('style');
  lockStyle.id = 'safe-screen-space-lock-style';
  lockStyle.textContent = 'html.safe-space-modal-open{overflow:hidden!important}';
  if (document.head) document.head.appendChild(lockStyle);

  window.addEventListener('resize', function () {
    applyState(open && draft ? draft : current);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () {
      applyState(open && draft ? draft : current);
    });
  }
  window.addEventListener('keydown', onKeyDown);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
