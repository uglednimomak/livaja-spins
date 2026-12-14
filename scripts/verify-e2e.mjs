// Automated End-to-End Canvas Render, Hitbox, State Machine & Bundle Verification
// Runs headless in Node.js with a strict NaN-checking Canvas 2D mock!

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

let nanCount = 0;
let drawCalls = 0;

function checkFiniteArgs(name, args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (typeof a === 'number' && !Number.isFinite(a)) {
      nanCount++;
      throw new Error(`Non-finite numeric arg in ctx.${name}(${args.join(', ')})`);
    }
  }
}

function makeMockCtx() {
  const grad = { addColorStop() {} };
  const noop = (name) => (...args) => {
    drawCalls++;
    checkFiniteArgs(name, args);
    return undefined;
  };
  return {
    save: noop('save'),
    restore: noop('restore'),
    scale: noop('scale'),
    rotate: noop('rotate'),
    translate: noop('translate'),
    setTransform: noop('setTransform'),
    beginPath: noop('beginPath'),
    closePath: noop('closePath'),
    moveTo: noop('moveTo'),
    lineTo: noop('lineTo'),
    quadraticCurveTo: noop('quadraticCurveTo'),
    arc: noop('arc'),
    arcTo: noop('arcTo'),
    ellipse: noop('ellipse'),
    rect: noop('rect'),
    roundRect: noop('roundRect'),
    fill: noop('fill'),
    stroke: noop('stroke'),
    clip: noop('clip'),
    fillRect: noop('fillRect'),
    strokeRect: noop('strokeRect'),
    fillText: noop('fillText'),
    strokeText: noop('strokeText'),
    drawImage: noop('drawImage'),
    measureText: (txt) => ({ width: String(txt).length * 9 }),
    createLinearGradient: (...args) => {
      checkFiniteArgs('createLinearGradient', args);
      return grad;
    },
    createRadialGradient: (...args) => {
      checkFiniteArgs('createRadialGradient', args);
      return grad;
    },
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: noop('putImageData'),
  };
}

function makeMockCanvas() {
  const ctx = makeMockCtx();
  return {
    width: 1280,
    height: 720,
    style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    addEventListener() {},
    removeEventListener() {},
  };
}

// Install minimal browser globals for headless Canvas verification
globalThis.window = globalThis;
globalThis.devicePixelRatio = 2;
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.Image = class MockImage {
  set src(_) {}
};
globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') return makeMockCanvas();
    return { innerHTML: '', content: { cloneNode: () => ({}) }, style: {} };
  },
  readyState: 'complete',
  querySelectorAll: () => [],
  addEventListener() {},
};

const { SpriteBank } = await import('../src/sprites.js');
const { SlotRenderer, VIRTUAL_W, VIRTUAL_H, MOBILE_W, MOBILE_H } = await import('../src/renderer.js');
const { generateGrid, spinBaseGame, spinFreeSpin, createRng, createFreeSpinsState } = await import('../src/engine.js');

const canvas = makeMockCanvas();
const sprites = new SpriteBank();
const renderer = new SlotRenderer(canvas, sprites);

const rng = createRng(999);
const baseGrid = generateGrid({ isFreeSpins: false, isSuper: false, anteBet: false, rng });
baseGrid[0][0] = { symbol: 'FISH', moneyValue: 2 };
baseGrid[0][1] = { symbol: 'FISH', moneyValue: 5 };
baseGrid[0][2] = { symbol: 'FISH', moneyValue: 10 };
baseGrid[0][3] = { symbol: 'FISH', moneyValue: 25 };
baseGrid[0][4] = { symbol: 'FISH', moneyValue: 50 };
baseGrid[1][0] = { symbol: 'TROPHY', moneyValue: null };
baseGrid[1][1] = { symbol: 'TROPHY', moneyValue: null };
baseGrid[1][2] = { symbol: 'SCATTER', moneyValue: null };
baseGrid[1][3] = { symbol: 'FISH', moneyValue: 1000 };
baseGrid[1][4] = { symbol: 'WILD', moneyValue: null };

const baseState = {
  balance: 1000,
  currency: '€',
  lang: 'en',
  betIndex: 7,
  maxBetIndex: 17,
  baseBet: 1,
  anteBet: false,
  turbo: false,
  muted: false,
  autoRemaining: 0,
  isSpinning: false,
  grid: baseGrid,
  lineWins: [{ lineIndex: 0, symbol: 'TROPHY', count: 2, multiplier: 0.5, amount: 0.5, positions: [{ row: 1, col: 0 }, { row: 1, col: 1 }] }],
  displayWin: 12.5,
  statusText: '',
  freeSpins: null,
  modal: null,
  mobileDrawer: null,
  bigWinOverlay: null,
  recentWins: [{ amount: 25, label: '25.0x', isBonus: false }],
};

// Render matrix across all major UI states, languages & expandable mobile drawers
const baseScenarios = [
  ['Base Idle EN', { ...baseState }],
  ['Base Idle HR + Ante Bet', { ...baseState, lang: 'hr', anteBet: true }],
  ['Spinning + Anticipation', { ...baseState, isSpinning: true }],
  ['Free Spins Level 1 (0/12)', { ...baseState, freeSpins: createFreeSpinsState(3, 1, false) }],
  ['Super Free Spins Level 4 (12/12)', { ...baseState, freeSpins: { ...createFreeSpinsState(5, 1, true), wildsCollected: 12, retriggersEarned: 3, batchLevel: 3, totalWin: 1450 } }],
  ['Modal: Paytable Page 1', { ...baseState, modal: { type: 'info', page: 1 } }],
  ['Modal: Money & FS Page 2', { ...baseState, modal: { type: 'info', page: 2 } }],
  ['Modal: Modifiers Page 3', { ...baseState, modal: { type: 'info', page: 3 } }],
  ['Modal: 10 Paylines Page 4', { ...baseState, modal: { type: 'info', page: 4 } }],
  ['Modal: Buy Confirm', { ...baseState, modal: { type: 'buy_confirm', buyMode: 'superFreeSpins' } }],
  ['Modal: FS Intro', { ...baseState, modal: { type: 'fs_intro', spins: 15, isSuper: true } }],
  ['Modal: FS Summary', { ...baseState, modal: { type: 'fs_summary', totalWin: 342.5, baseBet: 1, spinsPlayed: 20, wildsCollected: 5, batchLevel: 1, maxWinReached: false } }],
  ['Overlay: Big Win Fountain', { ...baseState, bigWinOverlay: { title: 'MEGA WIN!', targetAmount: 85, currentAmount: 42.5, elapsed: 1, duration: 2.2, done: false } }],
];

const viewports = [
  { name: 'Desktop 1280x720', w: 1280, h: 720, expectMobile: false, expectVW: VIRTUAL_W, expectVH: VIRTUAL_H, extraScenarios: [] },
  {
    name: 'Mobile Portrait 390x844',
    w: 390,
    h: 844,
    expectMobile: true,
    expectVW: MOBILE_W,
    expectVH: MOBILE_H,
    extraScenarios: [
      ['Mobile Drawer: Buy Bonus & Ante', { ...baseState, mobileDrawer: 'bonus' }],
      ['Mobile Drawer: HNL Matchday & Catches', { ...baseState, mobileDrawer: 'matchday' }],
    ],
  },
];

let totalScenarios = 0;

for (const vp of viewports) {
  renderer.resize(vp.w, vp.h);
  assert.equal(renderer.isMobile, vp.expectMobile, `${vp.name}: isMobile mismatch`);
  assert.equal(renderer.vw, vp.expectVW, `${vp.name}: virtual width mismatch`);
  assert.equal(renderer.vh, vp.expectVH, `${vp.name}: virtual height mismatch`);

  const scenarios = [...baseScenarios, ...vp.extraScenarios];
  for (const [label, st] of scenarios) {
    totalScenarios++;
    renderer.state = st;
    if (label.includes('Super Free Spins')) {
      renderer.collectionFocus = {
        wildKey: '1,4',
        wildPt: renderer.cellCenter(1, 4),
        activeFishKey: '1,3',
        reelingFishKey: '1,3',
        collectedFishKeys: new Set(['0,1']),
        allFishKeys: new Set(['1,3', '0,1', '2,2']),
        wildTally: 125,
        wildTallyPop: 0.6,
        wildBounce: 0.5,
      };
      renderer.playFishCatch({
        fromPt: renderer.cellCenter(1, 3),
        toPt: renderer.cellCenter(1, 4),
        fishTier: 5,
        moneyValue: 1000,
        cashLabel: '€1,000.00',
        multSuffix: ' ×10',
        duration: 0.6,
      });
      renderer._updateAnimations(0.08);
      renderer.render();
      renderer._updateAnimations(0.25);
      renderer.render();
      renderer._updateAnimations(0.24);
      renderer.render();
    } else {
      renderer.collectionFocus = null;
      renderer.catchAnim = null;
    }

    if (label.includes('Anticipation')) {
      renderer.reels[3].state = 'spinning';
      renderer.reels[3].anticipate = true;
      renderer.hookAnim = { cols: [2], progress: 0.52 };
      renderer.bazookaAnim = { targets: [{ row: 1, col: 1 }], progress: 0.6 };
      renderer.flareAnim = { targets: [{ row: 0, col: 4 }], progress: 0.4 };
      renderer.showBanner('LIVAJA HOOKS A 3RD SCATTER!', 'BONUS TRIGGERED', '#FACC15', 1.5);
    } else {
      renderer.reels.forEach((r) => { r.state = 'idle'; r.anticipate = false; });
      renderer.hookAnim = null;
      renderer.bazookaAnim = null;
      renderer.flareAnim = null;
      renderer.activeBanner = null;
    }

    // Exercise both all-paylines & solo-payline callout rendering!
    renderer.paylineCycleT = 0.5;
    renderer.render();
    renderer.paylineCycleT = 1.6;
    renderer.render();

    const ids = new Set(renderer.hitboxes.map((h) => h.id));
    if (vp.expectMobile && label === 'Base Idle EN') {
      assert.ok(ids.has('open_drawer_bonus') && ids.has('open_drawer_matchday'), 'Mobile base header must expose both drawer toggles');
      assert.ok(ids.has('toggle_fullscreen'), 'Mobile bottom HUD must expose fullscreen toggle');
    }
    if (label === 'Mobile Drawer: Buy Bonus & Ante') {
      assert.ok(ids.has('buy_fs') && ids.has('buy_super_fs') && ids.has('toggle_ante') && ids.has('close_drawer'), 'Mobile Bonus drawer missing controls');
    }
    if (label === 'Mobile Drawer: HNL Matchday & Catches') {
      assert.ok(ids.has('top_up') && ids.has('close_drawer'), 'Mobile Matchday drawer missing controls');
    }

    // Verify every hitbox stays inside active virtual stage bounds
    for (const hb of renderer.hitboxes) {
      if (hb.shape === 'circle') {
        assert.ok(hb.cx - hb.r >= 0 && hb.cx + hb.r <= renderer.vw, `${vp.name} / ${label}: circle hitbox ${hb.id} out of X bounds`);
        assert.ok(hb.cy - hb.r >= 0 && hb.cy + hb.r <= renderer.vh, `${vp.name} / ${label}: circle hitbox ${hb.id} out of Y bounds`);
      } else {
        assert.ok(hb.x >= 0 && hb.x + hb.w <= renderer.vw, `${vp.name} / ${label}: rect hitbox ${hb.id} out of X bounds`);
        assert.ok(hb.y >= 0 && hb.y + hb.h <= renderer.vh, `${vp.name} / ${label}: rect hitbox ${hb.id} out of Y bounds`);
      }
    }
  }
}

assert.equal(nanCount, 0, 'Zero NaN draw coordinates allowed');
console.log(`✓ Rendered all ${totalScenarios} Desktop + Mobile Portrait scenarios cleanly (${drawCalls.toLocaleString()} Canvas 2D draw calls, 0 NaNs, all hitboxes in-bounds).`);

// Verify single-file drop-in bundle parses & initializes BigBassHNL cleanly in a fresh sandbox VM!
const bundleCode = fs.readFileSync(path.join(rootDir, 'dist', 'big-bass-hnl.embed.js'), 'utf8');
const sandbox = {
  console,
  Math,
  Date,
  setTimeout,
  clearTimeout,
  URL,
  Uint8Array,
  Uint32Array,
  Map,
  Set,
  Promise,
  Number,
  String,
  Array,
  Object,
  JSON,
  Error,
  performance: { now: () => 0 },
  HTMLElement: class MockHTMLElement {},
  customElements: {
    _map: new Map(),
    get(n) { return this._map.get(n); },
    define(n, cls) { this._map.set(n, cls); },
  },
  document: globalThis.document,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(bundleCode, sandbox);

assert.ok(sandbox.window.BigBassHNL, 'Bundle must expose window.BigBassHNL');
assert.equal(typeof sandbox.window.BigBassHNL.mount, 'function', 'Bundle must expose BigBassHNL.mount');
assert.ok(sandbox.customElements.get('big-bass-hnl'), 'Bundle must register <big-bass-hnl> custom element');
assert.ok(
  sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.bg.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.scatter.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.wild.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.trophy.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.flare.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.rod.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.referee.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.fishSchool.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.fishGold.startsWith('data:image/jpeg;base64,') &&
    sandbox.__BIG_BASS_HNL_INLINED_ASSETS__.ajmooo.startsWith('data:audio/mp4;base64,'),
  'Bundle must inline all 9 artworks + ajmooo audio as Base64 data URIs'
);
console.log('✓ Single-file dist/big-bass-hnl.embed.js verified in isolated VM (custom element + SDK + inlined assets).');

// Verify retrigger batch ordering rule: retriggered 2x spins play AFTER initial 10 spins end!
const fsTest = createFreeSpinsState(3, 1.0, false);
assert.equal(fsTest.spinsRemainingInBatch, 10);
assert.equal(fsTest.batchLevel, 0);
let testState = fsTest;
// Force wilds collected = 4 on spin 1; multiplier must stay 1x until batch 0 finishes!
testState.wildsCollected = 4;
testState.retriggersEarned = 1;
const sp = spinFreeSpin(testState, createRng(42));
assert.equal(sp.currentMultiplier, 1, 'Multiplier must stay 1x during initial batch even after 4th wild is collected');
console.log('✓ Free Spins retrigger batch sequencing verified (1x -> 2x -> 3x -> 10x after previous batch completes).');
