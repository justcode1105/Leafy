import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_SCREENS,
  ROOT_SCREENS,
  SCREEN_PARENTS,
  TRANSIENT_SCREENS,
  getParentScreen,
  isKnownScreen,
  isRootScreen,
  isTransientScreen,
  planBackNavigation,
  planNavigation,
  resolveBackTarget,
} from '../src/services/navigation.js';

const isScreen = (name) => SCREEN_PARENTS[name] !== undefined;

test('every screen the app can render has a parent rule', () => {
  // The exact set of screens App.jsx switches on. If someone adds a screen
  // without a parent, this fails instead of Back silently breaking.
  const renderedInApp = [
    'about', 'admin_gate', 'admin_panel', 'ai_chatbot', 'assistance', 'camera',
    'disease_module', 'garden_3d', 'garden_dashboard', 'garden_insights',
    'garden_setup', 'harvest_timeline', 'herb_prices', 'history', 'loading',
    'main', 'onboarding', 'photo_capture', 'result', 'results_panel', 'settings',
    'splash', 'trivia', 'trivia_leaderboard', 'tutorial',
  ];

  for (const screen of renderedInApp) {
    assert.ok(isScreen(screen), `${screen} is missing from SCREEN_PARENTS`);
  }
  assert.deepEqual([...ALL_SCREENS].sort(), [...renderedInApp].sort());
});

test('every declared parent is itself a known screen', () => {
  for (const [screen, parent] of Object.entries(SCREEN_PARENTS)) {
    if (parent === null) continue;
    assert.ok(isKnownScreen(parent), `${screen} points at unknown parent ${parent}`);
    assert.notEqual(parent, screen, `${screen} must not be its own parent`);
  }
});

test('root screens have no parent', () => {
  for (const screen of ROOT_SCREENS) {
    assert.equal(getParentScreen(screen), null);
    assert.equal(resolveBackTarget(screen), null);
  }
  assert.ok(isRootScreen('main'));
  assert.ok(!isRootScreen('settings'));
});

test('transient screens are never a Back destination', () => {
  for (const screen of TRANSIENT_SCREENS) {
    assert.ok(isTransientScreen(screen));
    assert.equal(resolveBackTarget(screen), null);
  }
});

test('Back from a child resolves to its declared parent', () => {
  assert.equal(resolveBackTarget('about'), 'settings');
  assert.equal(resolveBackTarget('assistance'), 'settings');
  assert.equal(resolveBackTarget('admin_panel'), 'admin_gate');
  assert.equal(resolveBackTarget('trivia_leaderboard'), 'trivia');
  assert.equal(resolveBackTarget('photo_capture'), 'garden_dashboard');
  assert.equal(resolveBackTarget('garden_3d'), 'garden_dashboard');
  assert.equal(resolveBackTarget('harvest_timeline'), 'garden_dashboard');
  assert.equal(resolveBackTarget('results_panel'), 'disease_module');
});

test('Back prefers the screen the user actually came from', () => {
  // results_panel is reachable from disease_module and from history.
  assert.equal(resolveBackTarget('results_panel', 'disease_module'), 'disease_module');
  assert.equal(resolveBackTarget('results_panel', 'history'), 'history');
  // A transient or bogus origin must not win.
  assert.equal(resolveBackTarget('results_panel', 'loading'), 'disease_module');
  assert.equal(resolveBackTarget('results_panel', 'nonsense'), 'disease_module');
  assert.equal(resolveBackTarget('results_panel', 'results_panel'), 'disease_module');
});

test('forward navigation pushes a history entry', () => {
  const first = planNavigation(['main'], 'settings');
  assert.equal(first.mode, 'push');
  assert.deepEqual(first.stack, ['main', 'settings']);
  assert.equal(first.origin.settings, 'main');
});

test('an in-app Back button reuses the entry instead of duplicating it', () => {
  // main -> settings -> about, then tap the in-app Back button.
  let state = planNavigation(['main'], 'settings');
  state = planNavigation(state.stack, 'about', state.origin);

  assert.deepEqual(state.stack, ['main', 'settings', 'about']);

  const back = planNavigation(state.stack, 'settings', state.origin);
  assert.equal(back.mode, 'back');
  // No duplicate 'settings' left on the stack for hardware Back to walk into.
  assert.deepEqual(back.stack, ['main', 'settings']);
});

test('the camera -> loading -> result flow never dead-ends on loading', () => {
  let state = planNavigation(['main'], 'camera');
  state = planNavigation(state.stack, 'loading', state.origin);
  assert.equal(state.mode, 'none');
  assert.deepEqual(state.stack, ['main', 'camera']);

  state = planNavigation(state.stack, 'result', state.origin);
  assert.deepEqual(state.stack, ['main', 'camera', 'result']);
  assert.equal(resolveBackTarget('result', state.origin.result), 'camera');
});

test('hardware Back walks up one level at a time', () => {
  let state = planNavigation(['main'], 'settings');
  state = planNavigation(state.stack, 'about', state.origin);
  state = planNavigation(state.stack, 'admin_gate', state.origin);
  assert.deepEqual(state.stack, ['main', 'settings', 'about', 'admin_gate']);

  // The top of the stack is the screen being shown, so Back yields the entry
  // below it and drops the top.
  assert.equal(planBackNavigation(state.stack), 'about');
  state = { ...state, stack: state.stack.slice(0, -1) };
  assert.equal(planBackNavigation(state.stack), 'settings');
  state = { ...state, stack: state.stack.slice(0, -1) };
  assert.equal(planBackNavigation(state.stack), 'main');
});

test('Back at a root screen is trapped rather than leaving the app', () => {
  assert.equal(planBackNavigation(['main']), null);
  assert.equal(planBackNavigation(['onboarding']), null);
  assert.equal(planBackNavigation([]), null);
});

test('going to a root screen collapses the stack', () => {
  let state = planNavigation(['main'], 'settings');
  state = planNavigation(state.stack, 'about', state.origin);

  const home = planNavigation(state.stack, 'main', state.origin);
  assert.equal(home.mode, 'reset');
  assert.deepEqual(home.stack, ['main']);
  assert.equal(planBackNavigation(home.stack), null);
});

test('re-entering the current screen changes nothing', () => {
  const state = planNavigation(['main', 'settings'], 'settings');
  assert.equal(state.mode, 'none');
  assert.deepEqual(state.stack, ['main', 'settings']);
});

test('unknown screens are rejected instead of corrupting the stack', () => {
  const state = planNavigation(['main'], 'not_a_screen');
  assert.equal(state.mode, 'none');
  assert.deepEqual(state.stack, ['main']);
  assert.equal(isKnownScreen('not_a_screen'), false);
  assert.equal(isKnownScreen(undefined), false);
  assert.equal(resolveBackTarget('not_a_screen'), null);
});

test('the parent map never contains a cycle', () => {
  for (const screen of ALL_SCREENS) {
    let cursor = screen;
    for (let hops = 0; hops <= ALL_SCREENS.length; hops += 1) {
      const parent = getParentScreen(cursor);
      if (parent === null) break;
      assert.ok(parent !== screen, `${screen} is in a cycle`);
      cursor = parent;
    }
  }
});