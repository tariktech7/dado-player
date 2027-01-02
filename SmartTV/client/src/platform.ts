import { glideOffset, moveScroll, scrollDestination } from './scroll-motion';
import { googleTv, tvCommand } from './google-tv';
export const samsung = () =>
  typeof window !== "undefined" && !!(window as any).webapis?.avplay;

// Packaged webOS apps identify themselves through the LG WebAppManager UA.
export const webosTv = () =>
  typeof navigator !== "undefined" && /\bweb[0o]s\b/i.test(navigator.userAgent) &&
  /WebAppManager|SmartTV/i.test(navigator.userAgent);

export const isBackKey = (event: KeyboardEvent) =>
  event.key === "Escape" || event.key === "BrowserBack" || event.keyCode === 10009 ||
  (webosTv() && event.keyCode === 461);
let infoKeyCode: number | undefined;
export const isInfoKey = (event: KeyboardEvent) => event.key === "Info" || event.keyCode === infoKeyCode;
export function registerKeys(): void {
  const input = (window as any).tizen?.tvinputdevice;
  for (const key of [
    "ColorF0Red",
    "ColorF1Green",
    "ColorF2Yellow",
    "ColorF3Blue",
    "MediaPlayPause",
    "MediaPlay",
    "MediaPause",
    "MediaStop",
    "MediaRewind",
    "MediaFastForward",
    "ChannelUp",
    "ChannelDown",
    "Info",
    "0",
  ]) {
    try {
      input?.registerKey(key);
      if (key === "Info") infoKeyCode = input?.getKey?.(key)?.code;
    } catch {
      /* Optional keys vary by remote. */
    }
  }
}
// Only the display-idle screensaver is controlled here (Samsung AppCommon,
// Google TV bridge). Device power-off timers such as Samsung "Auto Power Off"
// are user settings and stay untouched.
let playerScreensaver = true;
let awakeOwners = 0;
let screensaverRetry: ReturnType<typeof setTimeout> | undefined;
let screensaverAttempts = 0;
// AppCommon answers asynchronously. Only the latest request may touch the
// shared retry state; callbacks of superseded requests are ignored.
let screensaverRequest = 0;
const screensaverEnabled = () => document.hidden || (playerScreensaver && awakeOwners === 0);

function applyScreensaver(retry = false): void {
  const enabled = screensaverEnabled();
  const request = ++screensaverRequest;
  clearTimeout(screensaverRetry);
  if (!retry) screensaverAttempts = 0;
  if (googleTv()) {
    tvCommand("screensaver", { enabled });
    return;
  }
  try {
    const appcommon = (window as any).webapis?.appcommon;
    const states = appcommon?.AppCommonScreenSaverState;
    appcommon?.setScreenSaver(
      enabled ? states?.SCREEN_SAVER_ON ?? 1 : states?.SCREEN_SAVER_OFF ?? 0,
      () => {
        if (request !== screensaverRequest) return;
        if (screensaverEnabled() !== enabled) applyScreensaver();
      },
      () => {
        // A rejected request used to be ignored, leaving the TV idle timer
        // active for the whole session. Retry a few times while still wanted.
        if (request !== screensaverRequest || screensaverAttempts >= 3) return;
        screensaverAttempts++;
        screensaverRetry = setTimeout(() => {
          if (request !== screensaverRequest) return;
          // Never repeat a state that is no longer wanted; send the current one.
          applyScreensaver(screensaverEnabled() === enabled);
        }, 1000);
      },
    );
  } catch {
    /* Browser preview has no Samsung APIs. */
  }
}

export function screensaver(enabled: boolean): void {
  playerScreensaver = enabled;
  applyScreensaver();
}

/** Re-sends the current wake state, e.g. after a native player was reopened. */
export function refreshScreenAwake(): void {
  if (awakeOwners > 0) applyScreensaver();
}

export function keepScreenAwake(): () => void {
  awakeOwners++;
  applyScreensaver();
  const refresh = () => applyScreensaver();
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("focus", refresh);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    awakeOwners--;
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("focus", refresh);
    applyScreensaver();
  };
}
// LG verlangt ab webOS 23, dass Zurück auf der Einstiegsseite ohne Rückfrage zum Home-Bildschirm führt.
// PalmSystem.platformBack ist der Aufruf, den auch webOSTV.js für webOS.platformBack() nutzt.
export function webosHome(): void {
  const palm = (window as any).PalmSystem;
  if (typeof palm?.platformBack === "function") palm.platformBack();
  else window.close();
}
export function exitApp(): void {
  if (webosTv()) {
    // The shared exit dialog has already confirmed this action.
    window.close();
    return;
  }
  if (googleTv()) {
    tvCommand("exit");
    return;
  }
  try {
    (window as any).tizen.application.getCurrentApplication().exit();
  } catch {
    /* Desktop preview stays open. */
  }
}
/** Space between the rows of the poster grid. */
export const POSTER_GAP = 16;
const selector =
  'button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]';
const hidden = '[hidden],[aria-hidden="true"]';
export function focusables(root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      getComputedStyle(el).visibility !== "hidden" &&
      !el.closest(hidden)
    );
  });
}
const zoneMemory = new Map<string, { key: string; index: number }>();
const homeRowMemory = new WeakMap<Element, HTMLElement>();
export function resetFocusMemory() {
  zoneMemory.clear();
}
export function rememberFocus(target: HTMLElement) {
  const homeRow = target.closest(".home-primary > section");
  if (homeRow) homeRowMemory.set(homeRow, target);
  const zone = target.closest<HTMLElement>("[data-focus-zone]");
  if (!zone) return;
  const scope =
    zone.closest<HTMLElement>("[data-focus-scope]")?.dataset.focusScope || "";
  zoneMemory.set(scope + ":" + zone.dataset.focusZone, {
    key: target.dataset.focusKey || target.textContent || "",
    // Semantic keys already identify virtual rows. Scanning/measuring every
    // category here on every focus event made long provider lists expensive.
    index: target.dataset.focusKey ? 0 : focusables(zone).indexOf(target),
  });
}
function zoneTarget(zone: HTMLElement) {
  const scope =
    zone.closest<HTMLElement>("[data-focus-scope]")?.dataset.focusScope || "";
  const memory = zoneMemory.get(scope + ":" + zone.dataset.focusZone),
    controls = focusables(zone);
  return (
    (memory &&
      controls.find(
        (e) => (e.dataset.focusKey || e.textContent || "") === memory.key,
      )) ||
    controls.find(
      (e) =>
        e.classList.contains("selected") ||
        e.getAttribute("aria-selected") === "true",
    ) ||
    // Posters before the sort button above them.
    zone.querySelector<HTMLElement>("[data-focus-grid] [data-grid-index]") ||
    controls[memory?.index || 0] ||
    controls[0]
  );
}
// Stages of the "Kino" style. A title page lies on top of the page behind it.
const stages: Array<() => boolean> = [];
export function registerStage(focus: () => boolean): () => void {
  stages.push(focus);
  return () => { stages.splice(stages.indexOf(focus), 1); };
}
export function focusStage(): boolean {
  return stages.length > 0 && stages[stages.length - 1]();
}
export function focusNavigation(): void {
  const zone = document.querySelector<HTMLElement>(".navigation[data-focus-zone],.cinema-nav");
  const target = zone && (zone.querySelector<HTMLElement>(".cinema-tabs .selected") || zoneTarget(zone));
  if (target) { target.focus({preventScroll: true}); scrollFocused(target); }
}
export function moveFocus(
  direction: string,
  root: ParentNode = document,
): void {
  const current = document.activeElement as HTMLElement;
  if (!current || !root.contains(current) || !current.matches(selector)) {
    focusables(root)[0]?.focus();
    return;
  }
  const horizontal = direction === "ArrowLeft" || direction === "ArrowRight",
    sign = direction === "ArrowLeft" || direction === "ArrowUp" ? -1 : 1;
  const rail = horizontal
    ? current.closest<HTMLElement>(".card-rail,.series-rail,.kind-tabs,.classic-primary")
    : null;
  if (rail) {
    let next: HTMLElement | undefined;
    if (rail.matches(".home-primary .card-rail")) {
      const card = current.parentElement;
      const adjacent = sign < 0 ? card?.previousElementSibling : card?.nextElementSibling;
      next = adjacent?.querySelector<HTMLElement>(selector) ?? undefined;
    } else {
      const controls = focusables(rail);
      next = controls[controls.indexOf(current) + sign];
    }
    if (next) {
      next.focus({ preventScroll: true });
      scrollFocused(next);
      return;
    }
    if (rail.matches(".series-rail,.classic-primary")) return;
  }
  const grid = current.closest<HTMLElement>("[data-focus-grid]");
  if (grid) {
    const cols = Number(grid.dataset.focusGrid),
      index = Number(current.dataset.gridIndex),
      next = index + sign * (horizontal ? 1 : cols);
    if (next >= 0 && (!horizontal || Math.floor(next / cols) === Math.floor(index / cols))) {
      let target = grid.querySelector<HTMLElement>(
        `[data-grid-index="${next}"]`,
      );
      if (!target && !horizontal && sign > 0) {
        // A short last row still belongs to the way down.
        const cards = grid.querySelectorAll<HTMLElement>("[data-grid-index]");
        const last = cards[cards.length - 1];
        if (last && Math.floor(Number(last.dataset.gridIndex) / cols) === Math.floor(index / cols) + 1) target = last;
      }
      if (target) {
        target.focus({ preventScroll: true });
        scrollFocused(target);
        return;
      }
    }
    // At the first/last row stay in the grid. Never use animated screen
    // coordinates to guess the next row while the current row is moving.
    if (!horizontal && sign > 0) return;
  }
  const zone = current.closest<HTMLElement>("[data-focus-zone]");
  if (!horizontal && sign > 0 && zone?.matches(".cinema-nav") && focusStage()) return;
  if (!horizontal && sign > 0 && current.matches(".classic-header .settings-back")) {
    const options = document.querySelector<HTMLElement>(".settings-options");
    const first = options && focusables(options)[0];
    first?.focus({preventScroll:true});
    if (first) scrollFocused(first);
    return;
  }
  if (!horizontal && zone?.matches(".settings-options")) {
    const controls = focusables(zone);
    const index = controls.indexOf(current);
    const next = index === 0 && sign < 0
      ? document.querySelector<HTMLElement>(".classic-header .settings-back")
      : controls[index + sign];
    if (next) {
      next.focus({ preventScroll: true });
      scrollFocused(next);
    }
    return;
  }
  const homeRow = !horizontal && current.closest(".home-primary > section");
  if (homeRow) {
    for (let row = sign < 0 ? homeRow.previousElementSibling : homeRow.nextElementSibling;
      row; row = sign < 0 ? row.previousElementSibling : row.nextElementSibling) {
      const remembered = homeRowMemory.get(row);
      const target = remembered && row.contains(remembered)
        ? remembered
        : row.querySelector<HTMLElement>(selector);
      if (target) {
        target.focus({preventScroll: true});
        scrollFocused(target);
        break;
      }
    }
    return;
  }
  if(!horizontal && current.parentElement?.matches('.category-list,.channel-list,.home-favorites .favorite-programs')) {
    const sibling=sign<0?current.previousElementSibling:current.nextElementSibling;
    if(sibling instanceof HTMLElement && sibling.matches(selector)) {
      sibling.focus({preventScroll:true});scrollFocused(sibling);return;
    }
  }
  const scope = zone?.closest<HTMLElement>("[data-focus-scope]");
  const a = current.getBoundingClientRect();
  const inSignIn = current.closest(".profile-sign-in");
  const move = (target: HTMLElement | undefined) => {
    if (!target) return false;
    // From above or below into a row of tabs: the open one, not the one that happens to stand there.
    const tabs = !horizontal && target.closest(".kind-tabs,.season-buttons");
    if (tabs && !tabs.contains(current)) target = tabs.querySelector<HTMLElement>(".selected") || target;
    target.focus({ preventScroll: true });
    rememberFocus(target);
    scrollFocused(target);
    return true;
  };
  const nearest = (controls: Iterable<HTMLElement>, inRow = false) => {
    const found: Array<{ el: HTMLElement; score: number; near: number; far: number }> = [];
    for (const el of controls) {
      if (el === current) continue;
      const b = el.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0) continue;
      // Down from the search field leads into the page, never into the menu beside it.
      if (!horizontal && !zone && el.closest(".navigation")) continue;
      const dx = (b.left + b.right - a.left - a.right) / 2;
      const dy = (b.top + b.bottom - a.top - a.bottom) / 2;
      const primary = (horizontal ? dx : dy) * sign;
      if (primary <= 2) continue;
      const rowOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const sameRow = rowOverlap >= Math.min(a.height, b.height) / 2;
      if ((inRow && !sameRow) || (!horizontal && sameRow)) continue;
      const overlap = horizontal
        ? rowOverlap
        : Math.min(a.right, b.right) - Math.max(a.left, b.left);
      // The server input spans both sign-in columns and belongs to either
      // vertical path. Its centre alone would move focus over it to Password.
      const coveredColumn = !horizontal && inSignIn && overlap >= Math.min(a.width, b.width) - 1;
      const crossAxis = coveredColumn ? 0 : Math.abs(horizontal ? dy : dx);
      found.push({ el, score: primary + crossAxis * (overlap > 0 ? 1 : 3),
        near: sign > 0 ? b.top : -b.bottom, far: sign > 0 ? b.bottom : -b.top });
    }
    const first = (order: (one: typeof found[0], other: typeof found[0]) => number) => found.sort(order)
      .find(({ el }) => !el.closest(hidden) && getComputedStyle(el).visibility !== "hidden");
    // Up and down always take the next row, also when nothing in it stands in
    // the same column. Only within that row the column decides.
    const row = horizontal ? undefined : first((one, other) => one.near - other.near);
    return first((one, other) => Number(!!row && one.near >= row.far - 2) - Number(!!row && other.near >= row.far - 2)
      || one.score - other.score)?.el;
  };
  const local = zone && root.contains(zone) ? zone : root;
  const candidates = local.querySelectorAll<HTMLElement>(selector);
  if (move(nearest(local === root ? candidates :
    Array.from(candidates).filter(el => el.closest("[data-focus-zone]") === zone), horizontal))) return;
  if (!scope || !zone || !root.contains(scope)) return;

  // The classic header and dashboard action row sit above/below the content.
  // Left/Right must never jump up or down to either of them.
  const stacked = ".classic-header,.cinema-nav,.classic-primary,.classic-actions";
  if (horizontal && !zone.matches(stacked)) {
    const zones = [...scope.querySelectorAll<HTMLElement>("[data-focus-zone]")]
      .filter(z => z === zone || (!z.matches(stacked) && !z.contains(zone) && !zone.contains(z)))
      .sort((one, other) => one.getBoundingClientRect().left - other.getBoundingClientRect().left);
    for (let index = zones.indexOf(zone) + sign; zones[index]; index += sign) {
      if (move(zoneTarget(zones[index]))) return;
    }
  } else if (!horizontal) {
    const destination = zone.matches(".classic-header,.cinema-nav")
      ? (sign > 0 ? ".classic-primary,[data-focus-zone='categories'],main" : "")
      : zone.matches(".classic-primary")
        ? (sign > 0 ? ".classic-actions" : ".classic-header")
        : zone.matches(".classic-actions")
          ? (sign < 0 ? ".classic-primary" : "")
          : (sign < 0 ? ".classic-header,.cinema-nav" : "");
    if (destination.includes(".cinema-nav") && scope.querySelector(".cinema-nav")) { focusNavigation(); return; }
    const section = destination && scope.querySelector<HTMLElement>(destination);
    if (section) move(nearest(section.querySelectorAll<HTMLElement>(selector)));
  }
}
let pendingFocus:HTMLElement|null=null, pendingFocusAt=0, focusFrame=0;
export function scrollFocused(target: HTMLElement): void {
  pendingFocus=target;
  pendingFocusAt=performance.now();
  if(focusFrame)return;
  focusFrame=requestAnimationFrame(()=>{
    focusFrame=0;const next=pendingFocus;pendingFocus=null;
    if(next?.isConnected && document.activeElement===next)revealFocused(next,pendingFocusAt);
  });
}
function revealFocused(target: HTMLElement, requestedAt: number): void {
  // Native scrollIntoView also scrolls hidden canvas/document ancestors and
  // destroys the TV safe-area placement. Only scroll our actual content panes.
  for (
    let parent = target.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    if (parent.id === "app") break;
    const style = getComputedStyle(parent);
    if (
      /(auto|scroll)/.test(style.overflowX) &&
      parent.scrollWidth > parent.clientWidth
    ) {
      const box = parent.getBoundingClientRect(),
        rect = target.getBoundingClientRect(),
        scale = innerWidth / 1920,
        pad = 8 * scale;
      const dest = scrollDestination(parent), shift = (dest.left-parent.scrollLeft+glideOffset(parent).left)*scale;
      let left = dest.left;
      if (parent.querySelector(selector) === target) left = 0;
      else if (rect.left-shift < box.left + pad) left -= (box.left+pad-rect.left+shift)/scale;
      else if (rect.right-shift > box.right-pad) left += (rect.right-shift-box.right+pad)/scale;
      moveScroll(parent,left,dest.top,requestedAt);
    }
    if (
      !/(auto|scroll)/.test(style.overflowY) ||
      parent.scrollHeight <= parent.clientHeight
    )
      continue;
    const posters = parent.classList.contains("catalog-title-list");
    const virtual = posters || parent.classList.contains("channel-list");
    let top = scrollDestination(parent).top;
    const atStart = (
      (virtual &&
        (target.closest("[data-list-index]")?.getAttribute("data-list-index") ?? target.dataset.gridIndex) ===
          "0") ||
      (!virtual && parent.querySelector(selector) === target)
    );
    if (atStart) top = 0;
    {
      const box = parent.getBoundingClientRect(),
        rect = target.getBoundingClientRect(),
        scale = innerWidth / 1920,
        pad = (virtual || parent.matches(".category-list,.multiview-picker-list")) && rect.height <= box.height / 2
          ? box.height / 4
          : 8 * scale;
      const shift = (top-parent.scrollTop+glideOffset(parent).top)*scale;
      // Avoid repainting the poster grid while the next card is already fully
      // visible. When a card needs scrolling, keep the same landing margin.
      const edge = posters ? 8 * scale : pad;
      // Posters always rest on two full rows with the start of the third below.
      const above = posters ? 4 * scale : pad,
        below = posters ? box.height - 2 * rect.height - (POSTER_GAP + 4) * scale : pad;
      if (!atStart && rect.top-shift < box.top+edge) top -= (box.top+above-rect.top+shift)/scale;
      else if (!atStart && rect.bottom-shift > box.bottom-edge) top += (rect.bottom-shift-box.bottom+below)/scale;
      moveScroll(parent,scrollDestination(parent).left,top,requestedAt);
    }
  }
  const root = document.getElementById("app");
  if (root) {
    root.scrollTop = 0;
    root.scrollLeft = 0;
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}
export function resizeCanvas(): void {
  // Samsung's IME reduces viewport height. Keep TV typography tied to width,
  // and scroll the form instead of shrinking the whole application.
  const scale = innerWidth / 1920,
    root = document.getElementById("app");
  if (root) {
    const visibleHeight = Math.min(
      innerHeight,
      window.visualViewport?.height || innerHeight,
    );
    const keyboard = visibleHeight < 1080 * scale * 0.8;
    root.classList.toggle("keyboard-open", keyboard);
    root.style.setProperty("--visible-height", `${visibleHeight / scale}px`);
    root.style.transform = `scale(${scale})`;
    root.style.left = `${(innerWidth - 1920 * scale) / 2}px`;
    root.style.top = `${Math.max(0, (innerHeight - 1080 * scale) / 2)}px`;
    const active = document.activeElement as HTMLElement | null;
    if (active && root.contains(active))
      requestAnimationFrame(() => scrollFocused(active));
  }
}
