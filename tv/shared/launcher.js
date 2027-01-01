// The Samsung and LG apps are only this page: it asks where your server is the first time, then opens the TV
// version from there (/tv), so they never need updating along with the server.
//
// Plain old JavaScript: a TV keeps the browser it was made with.
(function () {
  var KEY = 'server';
  var BACK = { 10009: 1, 461: 1, 27: 1 };
  /** The keyboard's Done and Cancel, on a Samsung. */
  var DONE = 65376;
  var CANCEL = 65385;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var attempt = 0;

  function exit() {
    try {
      if (window.tizen) return window.tizen.application.getCurrentApplication().exit();
    } catch (e) {}
    var lg = window.webOSSystem || window.PalmSystem;
    if (lg && lg.platformBack) return lg.platformBack();
    window.close();
  }

  // A Samsung remote only sends these to an app that asks, and it has to be this page that does.
  try {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'MediaTrackPrevious', 'MediaTrackNext'].forEach(function (k) {
      window.tizen.tvinputdevice.registerKey(k);
    });
  } catch (e) {}

  /** What was typed, as addresses to try. */
  function addresses(typed) {
    var s = typed.trim().replace(/\/+$/, '').replace(/\/tv$/i, '');
    if (!s) return [];
    if (/^https?:\/\//i.test(s)) return [s];
    // At home it's most likely http, and anywhere else https.
    var home = /^(\d+\.){3}\d+(:|$)/.test(s) || /:\d+$/.test(s) || s.indexOf('.') < 0 || /\.(local|lan|home)$/i.test(s);
    return home ? ['http://' + s, 'https://' + s] : ['https://' + s, 'http://' + s];
  }

  /** Whether WalkerFlix is there: its icon is the one thing any page may ask for. */
  function there(base, answer) {
    var img = new Image();
    var timer = setTimeout(function () {
      done(false);
    }, 8000);
    function done(ok) {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      answer(ok);
    }
    img.onload = function () {
      done(img.naturalWidth === 192);
    };
    img.onerror = function () {
      done(false);
    };
    img.src = base + '/icon-192.png?' + Date.now();
  }

  function ask(message) {
    attempt++;
    $('connecting').hidden = true;
    $('form').hidden = false;
    $('message').textContent = message || '';
    $('address').value = localStorage.getItem(KEY) || '';
    // Not into the box by itself once there's an address in it: that opens the TV's keyboard over the message.
    $($('address').value ? 'go' : 'address').focus();
  }

  function connect(list, typed) {
    var mine = ++attempt;
    var from = Date.now();
    $('form').hidden = true;
    $('connecting').hidden = false;
    $('to').textContent = 'Connecting to ' + typed.replace(/^https?:\/\//i, '') + '…';
    (function next(i) {
      if (i >= list.length) {
        localStorage.setItem(KEY, typed);
        return ask('WalkerFlix didn’t answer there. Check the address, and that the TV is on the same network.');
      }
      there(list[i], function (ok) {
        if (mine !== attempt) return;
        if (!ok) return next(i + 1);
        localStorage.setItem(KEY, list[i]);
        // Long enough to press OK and change it.
        setTimeout(function () {
          if (mine !== attempt) return;
          sessionStorage.setItem('opened', '1');
          location.href = list[i] + '/tv';
        }, Math.max(0, 1500 - (Date.now() - from)));
      });
    })(0);
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var typed = $('address').value.trim();
    var list = addresses(typed);
    if (list.length) connect(list, typed);
    else ask();
  });
  window.addEventListener('keydown', function (e) {
    var at = document.activeElement;
    if (BACK[e.keyCode]) {
      e.preventDefault();
      return exit();
    }
    if (!$('connecting').hidden) {
      if (e.keyCode === 13) {
        e.preventDefault();
        ask();
      }
    } else if (e.keyCode === DONE || e.keyCode === CANCEL) {
      $('go').focus();
    } else if (at === $('address') && e.keyCode === 40) {
      e.preventDefault();
      $('go').focus();
    } else if (at !== $('address') && (e.keyCode === 38 || e.keyCode === 37)) {
      e.preventDefault();
      $('address').focus();
    }
  });

  function start() {
    // Come back to from the server's page, which has no way of closing the app itself (src/tv/tv.ts).
    if (sessionStorage.getItem('opened')) {
      sessionStorage.removeItem('opened');
      exit();
      return setTimeout(ask, 1000); // still here
    }
    var saved = localStorage.getItem(KEY);
    if (saved) connect(addresses(saved), saved);
    else ask();
  }
  window.addEventListener('pageshow', start);
})();
