// Moves around the app with a TV remote. Anything that can be pressed can be reached: from where you are, the
// nearest one in the direction pressed, going by where things are on the screen, so screens need nothing of
// their own. What has the focus gets a white ring, drawn over everything so that no row cuts it off.
//
//   the sidebar   one region and the page another: up and down stay in theirs, left and right cross over
//   a row         keeps its place: up or down into it, back to its page, or out of a pop-up, goes back to what
//                 had the focus
//   text boxes    only open the keyboard when pressed, not when passed over
//   Back          closes what's open, then the page, then goes Home, then to the sidebar, then asks about leaving
import { router } from 'expo-router';
import { Action, askToLeave, closers, handle, isTv, wantMediaKeys } from './tv';

const KEYS: Record<number, Action> = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok',
  461: 'back', 10009: 'back', 27: 'back',
  10252: 'toggle', 179: 'toggle', 415: 'play', 19: 'pause', 413: 'stop', 178: 'stop',
  417: 'forward', 412: 'rewind', 10233: 'next', 176: 'next', 10232: 'previous', 177: 'previous',
};
/** A Samsung keyboard's Done and Cancel. */
const DONE = 65376;
const CANCEL = 65385;
const MOVES = new Set<Action>(['left', 'right', 'up', 'down']);

const PRESSABLE = '[tabindex="0"],a[href],button,input,textarea,select';
type Box = { left: number; right: number; top: number; bottom: number };

const now = () => document.activeElement as HTMLElement | null;
const isField = (e: Element | null): e is HTMLInputElement => !!e && /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(checkbox|radio|button|submit|range)$/.test((e as HTMLInputElement).type);
const regionOf = (e: Element) => e.closest('[data-tv-region]');
const zoneOf = (e: Element) => e.closest('[data-tv-zone]');
const scrolls = (e: Element, across: boolean) => {
  const s = getComputedStyle(e);
  return /auto|scroll/.test(across ? s.overflowX : s.overflowY) && (across ? e.scrollWidth > e.clientWidth + 1 : e.scrollHeight > e.clientHeight + 1);
};
function scrollersOf(e: Element, across: boolean) {
  const out: HTMLElement[] = [];
  for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (scrolls(p, across)) out.push(p);
  return out;
}
/** The open pop-up, or the whole page. */
function stage(): Element {
  const open = [...document.querySelectorAll('[aria-modal="true"]')].filter((x) => x.getClientRects().length);
  return open[open.length - 1] ?? document.body;
}
const onScreen = (b: Box) => b.right > 0 && b.bottom > 0 && b.left < window.innerWidth && b.top < window.innerHeight;
/** There, and not under something else: the page before this one is often still there. */
function shows(e: HTMLElement) {
  if (!e.isConnected || (e as HTMLButtonElement).disabled || e.getAttribute('aria-disabled') === 'true') return false;
  const b = e.getBoundingClientRect();
  if (b.width < 2 || b.height < 2 || getComputedStyle(e).visibility === 'hidden') return false;
  if (e.closest('[aria-hidden="true"],[inert]')) return false;
  // What's behind a pop-up or the player, to click on with a mouse.
  if (b.width >= window.innerWidth * 0.95 && b.height >= window.innerHeight * 0.9) return false;
  // The sidebar's rows go on past what shows of it.
  const c = regionOf(e)?.getBoundingClientRect() ?? b;
  const x = (Math.max(b.left, c.left) + Math.min(b.right, c.right)) / 2;
  const y = (b.top + b.bottom) / 2;
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return true; // can't be asked about
  const top = document.elementFromPoint(x, y);
  return !top || e.contains(top) || top.contains(e) || clipped(e, b);
}
/** The open menu is over where a page begins, until the page has the remote. */
function startable(e: HTMLElement) {
  if (shows(e)) return true;
  const b = e.getBoundingClientRect();
  const top = regionOf(e) || !onScreen(b) ? null : document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
  return !!top && !!regionOf(top) && !e.closest('[aria-hidden="true"],[inert]') && b.width > 1;
}
/** Scrolled out of sight in a list of its own, rather than covered. */
function clipped(e: Element, b: Box) {
  const x = (b.left + b.right) / 2;
  const y = (b.top + b.bottom) / 2;
  return [...scrollersOf(e, false), ...scrollersOf(e, true)].some((s) => {
    const c = s.getBoundingClientRect();
    return x < c.left || x > c.right || y < c.top || y > c.bottom;
  });
}
const outAcross = (e: Element, b: Box, but?: Element) =>
  scrollersOf(e, true).some((s) => {
    if (s === but) return false;
    const c = s.getBoundingClientRect();
    const x = (b.left + b.right) / 2;
    return x < c.left || x > c.right;
  });
// React Native Web gives a button a tabindex of -1 as it puts the focus back after a pop-up. It's still a button.
const everything = (root: Element) => [...root.querySelectorAll<HTMLElement>(PRESSABLE)].filter((e) => e.tabIndex >= 0 || isField(e) || e.tagName === 'BUTTON');

function nearest(from: HTMLElement, way: 'left' | 'right' | 'up' | 'down'): HTMLElement | null {
  const root = stage();
  const f = from.getBoundingClientRect();
  const region = regionOf(from);
  const upDown = way === 'up' || way === 'down';
  if (!upDown) {
    // Buttons inside a card, like an episode's picture: along from the card itself, and back to it.
    const centre = (b: Box) => (b.left + b.right) / 2;
    const ahead = (to: Box, than: Box) => (way === 'right' ? centre(to) - centre(than) : centre(than) - centre(to));
    const card = from.parentElement?.closest<HTMLElement>(PRESSABLE);
    if (card && ahead(card.getBoundingClientRect(), f) > 2) return card;
    const inside = everything(from).filter((e) => shows(e) && ahead(e.getBoundingClientRect(), f) > 2);
    if (inside.length) return inside[0];
  }
  // The row it's in, which it may scroll. Not one that turns whole pages.
  const row = scrollersOf(from, true).find((s) => !/mandatory/.test(getComputedStyle(s).scrollSnapType));
  let found: { e: HTMLElement; b: DOMRect; gap: number; aside: number }[] = [];
  for (const e of everything(root)) {
    if (e === from || e.contains(from) || from.contains(e) || regionOf(e) !== region) continue;
    if (upDown && zoneOf(e) !== zoneOf(from)) continue;
    const b = e.getBoundingClientRect();
    const gap = way === 'down' ? b.top - f.bottom : way === 'up' ? f.top - b.bottom : way === 'right' ? b.left - f.right : f.left - b.right;
    const slack = Math.min(upDown ? b.height : b.width, upDown ? f.height : f.width) * 0.4;
    if (gap < -slack) continue;
    const aside = upDown ? Math.max(0, b.left - f.right, f.left - b.right) : Math.max(0, b.top - f.bottom, f.top - b.bottom);
    // Left and right stay on their own line.
    if (!upDown && Math.min(b.bottom, f.bottom) - Math.max(b.top, f.top) < Math.min(b.height, f.height) * 0.2) continue;
    if (outAcross(e, b, upDown ? undefined : row)) continue;
    found.push({ e, b, gap: Math.max(0, gap), aside });
  }
  found.sort((a, b) => a.gap - b.gap);
  found = found.filter((x) => shows(x.e));
  if (!found.length) return null;
  // From something the width of the page, like a row's heading: to the beginning of the next.
  const wide = upDown && f.width > window.innerWidth * 0.5;
  const middle = (b: Box) => (wide ? b.left : upDown ? Math.abs((b.left + b.right) / 2 - (f.left + f.right) / 2) : Math.abs((b.top + b.bottom) / 2 - (f.top + f.bottom) / 2));
  if (!upDown) {
    const e = found.sort((a, b) => a.gap - b.gap || middle(a.b) - middle(b.b))[0].e;
    // Into the letters: at the one you're at.
    const zone = zoneOf(e);
    return (zone && zone !== zoneOf(from) && zone.querySelector<HTMLElement>('[data-tv-on="1"]')) || e;
  }
  // The next line down, as far as its own first item reaches; then whatever in it is most nearly underneath.
  const first = found[0];
  const line = found.filter((x) => x.gap <= first.gap + Math.min(first.b.height * 0.5, 60));
  return line.sort((a, b) => a.aside - b.aside || middle(a.b) - middle(b.b))[0].e;
}

/** Up or down into a row: where you were in it, or what's picked there, rather than whatever is nearest. */
function kept(to: HTMLElement, from: HTMLElement): HTMLElement {
  let row = to.closest<HTMLElement>('[data-tv-keep]');
  for (let p = to.parentElement; p && p !== document.body && !row; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/auto|scroll/.test(s.overflowX) && !/mandatory/.test(s.scrollSnapType)) row = p;
    else if (/auto|scroll/.test(s.overflowY)) break;
  }
  if (!row || row.contains(from)) return to;
  const here = (e: HTMLElement) => row.contains(e) && shows(e);
  for (let i = past.length - 1; i >= 0; i--) if (here(past[i])) return past[i];
  return [...row.querySelectorAll<HTMLElement>('[aria-selected="true"]')].find((e) => e.matches(PRESSABLE) && here(e)) ?? to;
}

// --- Focus ---
const past: HTMLElement[] = [];
let editing: HTMLInputElement | null = null;
/** Passed over, a text box can't be typed in, or the TV would open its keyboard. */
function guard(e: HTMLElement) {
  if (isField(e) && e !== editing && !e.readOnly) {
    e.readOnly = true;
    e.dataset.tvField = '1';
  }
}
function edit(e: HTMLInputElement) {
  editing = e;
  e.blur();
  e.readOnly = false;
  e.focus({ preventScroll: true });
}
function stopEditing() {
  const e = editing;
  editing = null;
  if (!e) return;
  e.blur();
  focus(e);
}
function focus(e: HTMLElement, scroll = true) {
  guard(e);
  e.focus({ preventScroll: true });
  if (scroll) bring(e);
  const at = past.indexOf(e);
  if (at >= 0) past.splice(at, 1);
  past.push(e);
  if (past.length > 80) past.shift();
}
function glide(s: HTMLElement, to: { top?: number; left?: number }) {
  const top = to.top === undefined ? s.scrollTop : Math.max(0, Math.min(to.top, s.scrollHeight - s.clientHeight));
  const left = to.left === undefined ? s.scrollLeft : Math.max(0, Math.min(to.left, s.scrollWidth - s.clientWidth));
  if (Math.abs(top - s.scrollTop) < 2 && Math.abs(left - s.scrollLeft) < 2) return;
  // Not s.scrollTo: React Native puts its own there, which takes other things.
  (Element.prototype.scrollTo as (to: ScrollToOptions) => void).call(s, { top, left, behavior: 'smooth' });
}
/** Scrolls so it's well inside the screen, with a look at what comes next. */
function bring(e: HTMLElement) {
  const b = e.getBoundingClientRect();
  // Boxes are measured as drawn, enlarged; scrolling is in the page's own sizes (public/tv.js).
  const k = e.offsetWidth ? b.width / e.offsetWidth : 1;
  for (const s of scrollersOf(e, true)) {
    if (/mandatory/.test(getComputedStyle(s).scrollSnapType)) continue;
    const c = s.getBoundingClientRect();
    const from = Number(s.dataset.tvSnap);
    if (from) {
      glide(s, { left: s.scrollLeft + (b.left - c.left) / k - from });
      continue;
    }
    const room = Math.min(90 * k, (c.width - b.width) / 2);
    const left = b.left - c.left;
    const over = b.right - c.right;
    if (left < room) glide(s, { left: s.scrollLeft + (left - room) / k });
    else if (over > -room) glide(s, { left: s.scrollLeft + (over + room) / k });
  }
  const s = scrollersOf(e, false)[0];
  if (!s) return;
  const c = s.getBoundingClientRect();
  const top = (b.top - c.top) / k + s.scrollTop;
  const row = s.dataset.tvSnap ? e.closest('[data-tv-row]') : null;
  if (row) return glide(s, { top: (row.getBoundingClientRect().top - c.top) / k + s.scrollTop });
  const tall = b.height / k;
  const see = s.clientHeight;
  const room = Math.max(12, Math.min(110, (see - tall) / 2));
  // Near the beginning: all the way, so its heading shows.
  if (top + tall < see * 0.62) return glide(s, { top: 0 });
  if (top - room < s.scrollTop) glide(s, { top: top - Math.min(room * 1.5, (see - tall) / 2) });
  else if (top + tall + room > s.scrollTop + see) glide(s, { top: top + tall + room - see });
}

/** Something to start from: where you last were here, what the page asks for, or the first thing on it. */
let since = 0;
/** Where it settled for want of anything better. */
let madeDo: HTMLElement | null = null;
function start(now = false): HTMLElement | null {
  const root = stage();
  const all = everything(root).filter(startable);
  const page = all.filter((e) => !regionOf(e));
  const mine = page.length ? page : all;
  // Something new on top starts at its beginning; a page come back to, where it was left.
  const asked = mine.find((e) => e.closest('[data-tv-first]'));
  for (let i = past.length - 1; i >= 0; i--) if (mine.includes(past[i])) return past[i];
  if (asked) return asked;
  // Something to watch, before something to type in or the way out. They're there first, so give it a moment.
  const quiet = (e: HTMLElement) => root === document.body && ((isField(e) && !document.querySelector('input[type="password"]')) || !!regionOf(e) || /^(Back|Close|Go back)$|, back$/i.test(e.getAttribute('aria-label') ?? ''));
  const good = mine.find((e) => !quiet(e) && onScreen(e.getBoundingClientRect()));
  // The part to start in is there, but what goes in it is still on its way.
  const coming = [...root.querySelectorAll<HTMLElement>('[data-tv-first]')].some((e) => {
    const b = e.getBoundingClientRect();
    return b.height > 1 && e.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + Math.min(b.bottom, window.innerHeight)) / 2));
  });
  if (good && !coming) return (since = 0), good;
  since ||= Date.now();
  if (!now && Date.now() - since < 2500) return null;
  since = 0;
  madeDo = now ? null : (good ?? mine[0] ?? null);
  return good ?? mine[0] ?? null;
}
/** What had the focus is gone, or covered: a new page, a pop-up opened or closed. */
function settle(pressed = false) {
  const e = now();
  if (e && e !== document.body && stage().contains(e) && e.matches(PRESSABLE) && startable(e)) {
    // What the page was waiting for has come, and nobody's moved since.
    const better = e === madeDo ? everything(stage()).find((x) => x.closest('[data-tv-first]') && startable(x)) : null;
    if (better) return (madeDo = null), focus(better);
    guard(e);
    if (past[past.length - 1] !== e) focus(e, false);
    return;
  }
  if (editing) editing = null;
  const s = start(pressed);
  if (s) focus(s, !past.includes(s));
  else if (e && e !== document.body && !stage().contains(e)) e.blur();
}

// --- Keys ---
let scrolledFor = '';
function move(way: 'left' | 'right' | 'up' | 'down') {
  const from = now();
  if (!from || from === document.body) return settle(true);
  const to = nearest(from, way);
  if (to) return focus(way === 'up' || way === 'down' ? kept(to, from) : to);
  const region = regionOf(from);
  const root = stage();
  if (root === document.body && ((way === 'left' && !region) || (way === 'right' && region))) {
    const others = everything(root).filter((e) => !!regionOf(e) !== !!region && shows(e));
    const nav = others.find((e) => e.dataset.tvOn === '1');
    for (let i = past.length - 1; i >= 0 && region; i--) if (others.includes(past[i])) return focus(past[i], false);
    const there = nav ?? others[0];
    if (there) focus(there, !!nav);
    return;
  }
  if (way === 'left' || way === 'right') return;
  // Nothing more that way yet: a long list hasn't made it, or there's only text. Scroll, then look again.
  const s = scrollersOf(from, false)[0] ?? [...root.querySelectorAll<HTMLElement>('*')].find((x) => !regionOf(x) && scrolls(x, false) && x.getClientRects().length);
  if (!s) return;
  const end = way === 'down' ? s.scrollTop + s.clientHeight >= s.scrollHeight - 2 : s.scrollTop <= 1;
  if (end) return;
  glide(s, { top: s.scrollTop + (way === 'down' ? 1 : -1) * s.clientHeight * 0.55 });
  const key = `${way}${s.scrollTop}`;
  if (scrolledFor === key) return;
  scrolledFor = key;
  setTimeout(() => {
    scrolledFor = '';
    const again = now() === from && from.isConnected ? nearest(from, way) : null;
    if (again && onScreen(again.getBoundingClientRect())) focus(again);
  }, 260);
}

function back() {
  const root = stage();
  if (root !== document.body) {
    if (closers.length) return closers[closers.length - 1].current();
    // Anything else on top closes on Escape.
    for (const type of ['keydown', 'keyup']) {
      const e = new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
      mine.add(e);
      (now() ?? document).dispatchEvent(e);
    }
    return;
  }
  if (router.canGoBack()) return router.back();
  // Another section, or a page the TV opened straight onto. Who's watching has to be answered.
  if (!/^\/(library|who)?$/.test(window.location.pathname)) return router.replace('/library');
  const e = now();
  const nav = everything(root).filter((x) => regionOf(x) && shows(x));
  if (e && !regionOf(e) && nav.length) return focus(nav.find((x) => x.dataset.tvOn === '1') ?? nav[0]);
  askToLeave();
}

/** Keys sent from here, to let through. */
const mine = new WeakSet<Event>();
let heldOn: Element | null = null;
let held = false;
/** A browser presses these itself, and as the key goes down: too soon to tell a press from a hold. */
const pressesItself = (e: Element | null) => !!e && /^(BUTTON|A)$/.test(e.tagName);
let holding: ReturnType<typeof setTimeout> | undefined;
/** The right-click that opens the same menu (HoldCard): a held key does nothing by itself on the web. */
function hold(e: Element) {
  held = true;
  if (now() === e) e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}
let lastMove = 0;
function onKey(e: KeyboardEvent) {
  if (mine.has(e)) return;
  const stop = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  if (editing) {
    const a = KEYS[e.keyCode];
    if (e.keyCode === DONE || e.keyCode === CANCEL || a === 'back') {
      stop();
      stopEditing();
    } else if (a === 'up' || a === 'down') {
      stop();
      stopEditing();
      move(a);
    } else if (a === 'ok') {
      // Sends the form, if it has one to send; either way the keyboard goes.
      setTimeout(stopEditing, 0);
    }
    return;
  }
  const a = KEYS[e.keyCode];
  if (!a) return;
  madeDo = null;
  document.documentElement.classList.remove('tv-mouse');
  if (stage() === document.body && handle(a, e.repeat)) return stop();
  if (MOVES.has(a)) {
    stop();
    // Held down, a steady pace a TV can draw.
    if (e.repeat && Date.now() - lastMove < 110) return;
    lastMove = Date.now();
    const at = now();
    if ((a === 'left' || a === 'right') && at?.getAttribute('role') === 'slider') {
      const k = new KeyboardEvent('keydown', { key: e.key, bubbles: true, cancelable: true });
      mine.add(k);
      at.dispatchEvent(k);
      return;
    }
    return move(a as 'left');
  }
  if (a === 'back') {
    stop();
    if (!e.repeat) back();
    return;
  }
  if (a !== 'ok') return;
  const at = now();
  // Still held from opening a menu: not a press of its first row.
  if (e.repeat && heldOn !== at) return stop();
  clearTimeout(e.repeat ? undefined : holding);
  if (!e.repeat) {
    heldOn = at;
    held = false;
    if (at && !isField(at)) holding = setTimeout(hold, 600, at);
  }
  if (!at || at === document.body) {
    stop();
    return settle(true);
  }
  if (regionOf(at) && !e.repeat) {
    // On to the section picked, rather than leaving the menu over it.
    const was = window.location.pathname;
    setTimeout(() => {
      if (now() === at && window.location.pathname !== was) {
        at.blur();
        settle();
      }
    }, 450);
  }
  if (pressesItself(at)) {
    stop(); // pressed when it's let go (onKeyUp)
  } else if (isField(at)) {
    stop();
    edit(at);
  } else if (at instanceof HTMLInputElement) {
    stop();
    if (!e.repeat) at.click();
  }
}

/** Letting go after a hold that opened a menu: only the end of the hold, not a press as well. */
function onKeyUp(e: KeyboardEvent) {
  if (mine.has(e) || KEYS[e.keyCode] !== 'ok' || !heldOn) return;
  clearTimeout(holding);
  const from = heldOn;
  heldOn = null;
  if (pressesItself(from) && !held) {
    e.stopImmediatePropagation();
    if (now() === from) (from as HTMLElement).click();
    return;
  }
  if (stage() === document.body || stage().contains(from)) return;
  e.stopImmediatePropagation();
  const up = new KeyboardEvent('keyup', { key: 'Enter', bubbles: true });
  mine.add(up);
  document.body.dispatchEvent(up);
}

// --- The ring ---
function drawRing() {
  const ring = document.createElement('div');
  ring.id = 'wf-tv-ring';
  // On the page itself, outside the enlarged part, so it lines up with what's measured.
  document.documentElement.appendChild(ring);
  let was = '';
  const draw = () => {
    requestAnimationFrame(draw);
    const e = now();
    const hide = !e || e === document.body || !e.matches(PRESSABLE) || document.documentElement.classList.contains('tv-no-ring');
    if (hide) {
      if (was !== 'off') ring.style.opacity = '0';
      was = 'off';
      return;
    }
    // A card with words under its picture: round the picture.
    const inner = e.firstElementChild as HTMLElement | null;
    const all = e.getBoundingClientRect();
    let b: DOMRect = all;
    let on: Element = e;
    if (inner && e.childElementCount > 1) {
      const p = inner.getBoundingClientRect();
      if (p.width >= all.width * 0.97 && p.height >= all.height * 0.5 && p.height < all.height - 8) {
        b = p;
        on = inner;
      }
    }
    if (isField(e) && e.parentElement) {
      const p = e.parentElement.getBoundingClientRect();
      // The box drawn round it, with its icons.
      if (p.height < all.height * 1.8 && p.width < all.width * 1.4) {
        b = p;
        on = e.parentElement;
      }
    }
    const k = (on as HTMLElement).offsetWidth ? b.width / (on as HTMLElement).offsetWidth : 1;
    const gap = 3 * k;
    const text = `${Math.round(b.left - gap)},${Math.round(b.top - gap)},${Math.round(b.width + gap * 2)},${Math.round(b.height + gap * 2)}`;
    if (text === was) return;
    const far = was === 'off' || !was;
    was = text;
    const [x, y, w, h] = text.split(',').map(Number);
    const round = Math.min(parseFloat(getComputedStyle(on).borderTopLeftRadius) || 8, h / 2);
    ring.style.opacity = '1';
    ring.style.transitionDuration = far ? '0s' : '';
    ring.style.borderWidth = `${Math.round(3 * k)}px`;
    ring.style.borderRadius = `${(round + 3) * k}px`;
    ring.style.transform = `translate(${x}px,${y}px)`;
    ring.style.width = `${w}px`;
    ring.style.height = `${h}px`;
  };
  draw();
}

const STYLE = `
#wf-tv-ring{position:fixed;top:0;left:0;box-sizing:border-box;border:3px solid #fff;z-index:2147483647;pointer-events:none;opacity:0;box-shadow:0 4px 18px rgba(0,0,0,.45)}
html.tv-mouse #wf-tv-ring{opacity:0!important}
html.tv *{outline:none!important;scrollbar-width:none}
html.tv ::-webkit-scrollbar{display:none}
html.tv:not(.tv-mouse) *{cursor:none!important}
html.tv [data-tv-label]{opacity:0;transition:opacity .16s}
html.tv [data-tv-region="nav"]:focus-within [data-tv-label],html.tv.tv-mouse [data-tv-region="nav"]:hover [data-tv-label]{opacity:1}
html.tv [data-tv-region="nav"]{transition:width .16s ease-out;overflow:hidden}
html.tv [data-tv-region="nav"]:focus-within,html.tv.tv-mouse [data-tv-region="nav"]:hover{width:250px!important;background:#1D1F27!important;box-shadow:12px 0 40px rgba(0,0,0,.55)}
`;

let installed = false;
/** Call once, as the app starts. */
export function installRemote() {
  if (!isTv || installed) return;
  installed = true;
  const st = document.createElement('style');
  st.textContent = STYLE;
  document.head.appendChild(st);
  wantMediaKeys();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKeyUp, true);
  // LG's remote is a pointer too. What it's over gets the focus, so the buttons carry on from there.
  let px = -1;
  let py = -1;
  window.addEventListener('mousemove', (e) => {
    const moved = px >= 0 && Math.abs(e.clientX - px) + Math.abs(e.clientY - py) > 2;
    px = e.clientX;
    py = e.clientY;
    if (!moved || editing) return;
    document.documentElement.classList.add('tv-mouse');
    const over = (e.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE);
    if (over && over !== now() && !isField(over)) focus(over, false);
  });
  window.addEventListener('mousedown', (e) => {
    const over = (e.target as Element | null)?.closest?.(PRESSABLE) ?? null;
    if (isField(over)) edit(over);
  }, true);
  setInterval(() => !editing && !document.hidden && settle(), 150);
  drawRing();
}
