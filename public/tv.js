// The TV version, for Samsung and LG TVs: the web app, laid out for a screen across the room and worked
// with a remote. Their apps (tv/) open /tv; so can any browser, with the arrow keys, Enter and Escape.
// This runs before the app, which reads the size of the page as it starts. The rest is in src/tv/.
//
// Plain old JavaScript: a TV keeps the browser it was made with.
(function () {
  var ua = navigator.userAgent;
  var kind = /Tizen/i.test(ua) && /TV/i.test(ua) ? 'samsung' : /Web0S|webOS/i.test(ua) ? 'lg' : '';
  var here = /^\/tv\/?$/.test(location.pathname);
  try {
    if (here) sessionStorage.setItem('wf-tv', kind || 'browser');
    kind = kind || sessionStorage.getItem('wf-tv') || '';
  } catch (e) {
    kind = kind || (here ? 'browser' : '');
  }
  if (!kind) return;
  window.wfTv = kind;

  // What the app uses that came after Chromium 85.
  function at(i) {
    i = Math.trunc(i) || 0;
    return this[i < 0 ? this.length + i : i];
  }
  function add(on, name, f) {
    if (!on[name]) Object.defineProperty(on, name, { value: f, writable: true, configurable: true });
  }
  add(Array.prototype, 'at', at);
  add(String.prototype, 'at', function (i) {
    i = Math.trunc(i) || 0;
    return this.charAt(i < 0 ? this.length + i : i) || undefined;
  });
  add(Array.prototype, 'findLastIndex', function (f, t) {
    for (var i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return i;
    return -1;
  });
  add(Array.prototype, 'findLast', function (f, t) {
    return this[this.findLastIndex(f, t)];
  });
  add(window, 'structuredClone', function (x) {
    return x === undefined ? x : JSON.parse(JSON.stringify(x));
  });
  add(Object, 'hasOwn', function (o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  });

  // Everything is laid out on a page this wide (the Android TV app's, so the two match) and enlarged to fill the
  // screen, so a 1080p TV, a 4K one and a window on a computer all show the same.
  var WIDE = 1067;
  var listeners = {};
  var view = {
    width: WIDE,
    height: 600,
    scale: 1,
    offsetTop: 0,
    offsetLeft: 0,
    pageTop: 0,
    pageLeft: 0,
    addEventListener: function (type, f) {
      (listeners[type] = listeners[type] || []).push(f);
    },
    removeEventListener: function (type, f) {
      listeners[type] = (listeners[type] || []).filter(function (x) {
        return x !== f;
      });
    },
  };
  Object.defineProperty(window, 'visualViewport', { value: view, configurable: true });
  var style = document.createElement('style');
  style.id = 'wf-tv-size';
  function fit() {
    var w = document.documentElement.clientWidth || window.innerWidth;
    var h = window.innerHeight;
    // A TV's keyboard covers part of the page: the page stays as it is.
    if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && style.textContent) return;
    var k = w / WIDE;
    view.height = Math.round(h / k);
    style.textContent =
      'html{overflow:hidden;background:#131419}' +
      'html body{width:' + WIDE + 'px;height:' + view.height + 'px;transform:scale(' + k + ');transform-origin:0 0;position:absolute;top:0;left:0;margin:0}';
    (listeners.resize || []).slice().forEach(function (f) {
      f({ type: 'resize' });
    });
  }
  document.documentElement.className += ' tv';
  document.head.appendChild(style);
  fit();
  window.addEventListener('resize', fit);
})();
