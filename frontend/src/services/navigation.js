// src/services/navigation.js
// Pure, dependency-free screen-parent rules.
//
// The app has no router: `App.jsx` holds a single `currentScreen` string and
// swaps the rendered screen in a render switch. That means the hardware (or
// browser) Back button has no idea where to go, and inferring the parent from
// whatever happens to sit on the `history` stack produces two bugs:
//
//   * every screen change pushes an entry, including the in-app Back buttons,
//     so `main -> settings -> about -> (tap Back)` leaves a duplicate
//     `settings` entry and Back then walks that polluted stack; and
//   * transient screens (`loading`, `splash`) are not real destinations, so
//     Back can dead-end on `loading` instead of a screen the user recognises.
//
// Declaring each screen's parent removes the guesswork. Everything here is a
// plain function over plain data so the rules are unit testable with
// `node --test` without a DOM. Keep this file free of React and `window`.

/**
 * Parent of every screen, as a declared fallback.
 *
 * The live origin recorded at runtime (see `planNavigation`) wins over this,
 * because a few screens are genuinely reachable from more than one place
 * (`results_panel` comes from both `disease_module` and `history`). This map
 * is what Back falls back to when no origin was recorded.
 */
export const SCREEN_PARENTS = {
  // Roots: nothing to go back to.
  splash: null,
  onboarding: null,
  main: null,

  // Transient: shown while work happens, never a Back destination.
  loading: 'main',

  // Top level, all parented to the home screen.
  camera: 'main',
  result: 'main',
  herb_prices: 'main',
  garden_insights: 'main',
  ai_chatbot: 'main',
  history: 'main',
  trivia: 'main',
  tutorial: 'main',

  // Settings subtree.
  settings: 'main',
  about: 'settings',
  assistance: 'settings',
  admin_gate: 'settings',
  admin_panel: 'admin_gate',

  // Trivia subtree.
  trivia_leaderboard: 'trivia',

  // Garden subtree.
  garden_dashboard: 'main',
  garden_setup: 'garden_dashboard',
  garden_3d: 'garden_dashboard',
  photo_capture: 'garden_dashboard',
  harvest_timeline: 'garden_dashboard',
  disease_module: 'garden_dashboard',
  results_panel: 'disease_module',
};

/** Screens that are never a Back destination. */
export const TRANSIENT_SCREENS = ['splash', 'loading'];

/** Screens that reset the stack instead of being pushed onto it. */
export const ROOT_SCREENS = ['splash', 'onboarding', 'main'];

export const ALL_SCREENS = Object.keys(SCREEN_PARENTS);

export function isKnownScreen(screen) {
  return typeof screen === 'string' && Object.hasOwn(SCREEN_PARENTS, screen);
}

export function isTransientScreen(screen) {
  return TRANSIENT_SCREENS.includes(screen);
}

export function isRootScreen(screen) {
  return ROOT_SCREENS.includes(screen);
}

/** The declared parent of a screen, or null for roots and unknown screens. */
export function getParentScreen(screen) {
  if (!isKnownScreen(screen)) return null;
  return SCREEN_PARENTS[screen];
}

/**
 * Where Back should go from `screen`.
 *
 * Prefers the origin the user actually arrived from, so an ambiguous screen
 * returns to the right caller. Falls back to the declared parent, and skips
 * transient screens so Back never dead-ends on `loading`.
 */
export function resolveBackTarget(screen, origin) {
  if (!isKnownScreen(screen) || isTransientScreen(screen) || isRootScreen(screen)) {
    return null;
  }

  if (isKnownScreen(origin) && !isTransientScreen(origin) && origin !== screen) {
    return origin;
  }

  const declared = getParentScreen(screen);
  if (isKnownScreen(declared) && !isTransientScreen(declared)) {
    return declared;
  }

  return null;
}

/**
 * Work out how to move from the current stack to `nextScreen`.
 *
 * Returns `{ stack, origin, mode }` where `mode` is one of:
 *   'push'  forward navigation, gains a history entry
 *   'back'  moving to the parent, loses a history entry
 *   'reset' going to a root screen, collapses the stack
 *   'none'  transient or duplicate screen, history untouched
 */
export function planNavigation(stack, nextScreen, origin = {}) {
  const currentStack = Array.isArray(stack) ? stack : [];
  const current = currentStack.length ? currentStack[currentStack.length - 1] : null;
  const nextOrigin = { ...origin };

  // Unknown screens are a programming error; ignore rather than corrupt state.
  if (!isKnownScreen(nextScreen)) return { stack: currentStack, origin: nextOrigin, mode: 'none' };
  if (nextScreen === current) return { stack: currentStack, origin: nextOrigin, mode: 'none' };

  // Transient screens never take a stack slot and never record an origin, so
  // `main -> camera -> loading -> result` still knows `result` came from
  // somewhere real rather than from `loading`.
  if (isTransientScreen(nextScreen)) {
    return { stack: currentStack, origin: nextOrigin, mode: 'none' };
  }

  if (isRootScreen(nextScreen)) {
    nextOrigin[nextScreen] = null;
    return { stack: [nextScreen], origin: nextOrigin, mode: 'reset' };
  }

  const backTarget = resolveBackTarget(current, current ? origin[current] : undefined);

  // The in-app Back buttons navigate to the parent directly. Treat that as a
  // Back so it reuses the existing history entry instead of stacking a
  // duplicate on top of it.
  if (backTarget === nextScreen && currentStack.length > 1) {
    nextOrigin[current] = null;
    return { stack: currentStack.slice(0, -1), origin: nextOrigin, mode: 'back' };
  }

  // Forward navigation. A transient `current` carries no useful origin.
  nextOrigin[nextScreen] = isTransientScreen(current) ? null : current;
  return { stack: [...currentStack, nextScreen], origin: nextOrigin, mode: 'push' };
}

/**
 * Apply a hardware Back press to the stack.
 *
 * Returns the screen to show, or null when the stack is already at its root —
 * in which case the caller should trap the press rather than let the browser
 * leave the app and reveal a stale screen.
 */
export function planBackNavigation(stack) {
  const currentStack = Array.isArray(stack) ? stack : [];
  if (currentStack.length <= 1) return null;
  return currentStack[currentStack.length - 2];
}