// 3rd-Party Embed Layer for Big Bass HNL
// Provides:
//   1. <big-bass-hnl> Custom Element (open Shadow DOM, delegatesFocus, adoptedStyleSheets, responsive Canvas)
//   2. window.BigBassHNL.mount(target, options) programmatic JS API
//   3. Auto-init for [data-big-bass-hnl] mount nodes

import { BigBassHNLGame } from './game.js';
import { GAME_VERSION } from './config.js';

// Optional inlined asset data URIs injected by scripts/build-embed.mjs in single-file bundle builds
const INLINED_ASSETS =
  (typeof globalThis !== 'undefined' && globalThis.__BIG_BASS_HNL_INLINED_ASSETS__) || null;

function resolveDefaultAssets(explicitBase) {
  if (!explicitBase && INLINED_ASSETS) {
    return { ...INLINED_ASSETS };
  }
  let base = explicitBase;
  if (!base) {
    try {
      if (typeof import.meta !== 'undefined' && import.meta.url) {
        base = new URL('../assets/', import.meta.url).href;
      }
    } catch {}
  }
  if (!base && typeof document !== 'undefined' && document.currentScript && document.currentScript.src) {
    try {
      base = new URL('./assets/', document.currentScript.src).href;
    } catch {}
  }
  if (!base) base = './assets/';
  if (!base.endsWith('/')) base += '/';
  return {
    bg: `${base}bg-poljud-adriatic.jpg`,
    scatter: `${base}scatter-livaja.jpg`,
    wild: `${base}wild-livaja.jpg`,
    trophy: `${base}sym-trophy.jpg`,
    flare: `${base}sym-flare.jpg`,
    rod: `${base}sym-rod.jpg`,
    referee: `${base}sym-referee.jpg`,
    fishSchool: `${base}sym-fish-school.jpg`,
    fishGold: `${base}sym-fish-gold.jpg`,
    ajmooo: `${base}ajmooo.m4a`,
  };
}

// Single shared template cloned once per <big-bass-hnl> instance (Modern Web Guidance)
const widgetTemplate = document.createElement('template');
widgetTemplate.innerHTML = `
  <div class="stage" part="stage">
    <canvas class="game-canvas" tabindex="0" role="application" aria-label="Big Bass HNL Slot Game — Press Space or Enter to spin, I for rules, M to mute"></canvas>
    <div class="sr-only" aria-live="polite" aria-atomic="true"></div>
  </div>
`;

const WIDGET_CSS = `
  :host {
    display: block;
    width: 100%;
    max-width: 100%;
    aspect-ratio: 16 / 9;
    position: relative;
    overflow: hidden;
    border-radius: var(--bbhnl-radius, 16px);
    background: #031322;
    box-shadow: var(--bbhnl-shadow, 0 24px 64px rgba(2, 10, 24, 0.72), 0 0 0 1px rgba(250, 204, 21, 0.22));
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    box-sizing: border-box;
  }
  @media (max-width: 680px) and (orientation: portrait) {
    :host {
      aspect-ratio: 9 / 15.5;
      border-radius: var(--bbhnl-mobile-radius, 12px);
    }
  }
  :host([fill]) {
    aspect-ratio: auto;
    width: 100%;
    height: 100%;
    border-radius: 0;
    box-shadow: none;
  }
  :host(:fullscreen),
  :host(:-webkit-full-screen) {
    aspect-ratio: auto;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    border-radius: 0;
    box-shadow: none;
    background: #020812;
  }
  :host([data-pseudo-fs]) {
    position: fixed !important;
    inset: 0 !important;
    z-index: 2147483647 !important;
    aspect-ratio: auto !important;
    width: 100vw !important;
    height: 100dvh !important;
    max-width: none !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    background: #020812 !important;
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .game-canvas {
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
    touch-action: manipulation;
  }
  .game-canvas:focus-visible {
    box-shadow: inset 0 0 0 3px #facc15;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
    pointer-events: none;
  }
`;

let sharedSheet = null;
function applyShadowStyles(shadowRoot) {
  if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in shadowRoot) {
    if (!sharedSheet) {
      sharedSheet = new CSSStyleSheet();
      sharedSheet.replaceSync(WIDGET_CSS);
    }
    shadowRoot.adoptedStyleSheets = [sharedSheet];
  } else {
    const style = document.createElement('style');
    style.textContent = WIDGET_CSS;
    shadowRoot.appendChild(style);
  }
}

export class BigBassHNLElement extends HTMLElement {
  static get observedAttributes() {
    return ['lang', 'muted', 'balance'];
  }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    applyShadowStyles(this.shadowRoot);
    this.shadowRoot.append(widgetTemplate.content.cloneNode(true));

    this._canvas = this.shadowRoot.querySelector('.game-canvas');
    this._liveRegion = this.shadowRoot.querySelector('.sr-only');
    this._game = null;
    this._ro = null;
  }

  get game() {
    return this._game;
  }

  connectedCallback() {
    if (this._game) return;

    const options = {
      balance: this._readNumberAttr('balance', 1000),
      bet: this.hasAttribute('bet') ? this._readNumberAttr('bet', 1) : undefined,
      currency: this.getAttribute('currency') || '€',
      lang: this.getAttribute('lang') || 'en',
      muted: this.hasAttribute('muted') && this.getAttribute('muted') !== 'false',
      postMessageBridge: this.hasAttribute('post-message'),
      assets: resolveDefaultAssets(this.getAttribute('asset-base')),
    };

    this._game = new BigBassHNLGame(this._canvas, options);

    // Bridge game events into standard CustomEvents (bubbles + composed so 3rd-party hosts can listen!)
    const forward = (gameEvt, domEvt) => {
      this._game.on(gameEvt, (detail) => {
        this.dispatchEvent(new CustomEvent(domEvt, { detail, bubbles: true, composed: true }));
      });
    };
    forward('ready', 'bbhnl:ready');
    forward('spinStart', 'bbhnl:spin-start');
    forward('spinEnd', 'bbhnl:spin-end');
    forward('win', 'bbhnl:win');
    forward('bonusStart', 'bbhnl:bonus-start');
    forward('bonusEnd', 'bbhnl:bonus-end');
    forward('balanceChange', 'bbhnl:balance');

    this._game.on('win', ({ amount, label }) => {
      if (this._liveRegion) {
        this._liveRegion.textContent = `Win ${options.currency}${amount.toFixed(2)} (${label})`;
      }
    });
    this._game.on('bonusStart', ({ spins, isSuper }) => {
      if (this._liveRegion) {
        this._liveRegion.textContent = `${isSuper ? 'Super ' : ''}Free Spins triggered! ${spins} free spins awarded.`;
      }
    });

    // ResizeObserver for crisp DPR rendering in any responsive 3rd-party container
    const syncSize = () => {
      const rect = this.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && this._game) {
        this._game.resize(rect.width, rect.height);
      }
    };
    syncSize();

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(syncSize);
      this._ro.observe(this);
    } else {
      window.addEventListener('resize', syncSize);
      this._fallbackResize = syncSize;
    }
  }

  disconnectedCallback() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._fallbackResize) {
      window.removeEventListener('resize', this._fallbackResize);
      this._fallbackResize = null;
    }
    if (this._game) {
      this._game.destroy();
      this._game = null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (!this._game || oldVal === newVal) return;
    if (name === 'lang') this._game.setLang(newVal || 'en');
    else if (name === 'muted') this._game.setMuted(newVal !== null && newVal !== 'false');
    else if (name === 'balance') {
      const n = Number(newVal);
      if (Number.isFinite(n)) this._game.setBalance(n);
    }
  }

  _readNumberAttr(name, fallback) {
    const raw = this.getAttribute(name);
    if (raw === null || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }
}

export function registerBigBassHNL() {
  if (typeof customElements !== 'undefined' && !customElements.get('big-bass-hnl')) {
    customElements.define('big-bass-hnl', BigBassHNLElement);
  }
}

// Programmatic mount helper for 3rd-party JS integrations
export function mount(target, options = {}) {
  registerBigBassHNL();
  const container = typeof target === 'string' ? document.querySelector(target) : target;
  if (!container) {
    throw new Error(`[BigBassHNL] Mount target not found: ${target}`);
  }

  const el = document.createElement('big-bass-hnl');
  if (options.balance !== undefined) el.setAttribute('balance', String(options.balance));
  if (options.bet !== undefined) el.setAttribute('bet', String(options.bet));
  if (options.currency) el.setAttribute('currency', options.currency);
  if (options.lang) el.setAttribute('lang', options.lang);
  if (options.muted) el.setAttribute('muted', 'true');
  if (options.assetBase) el.setAttribute('asset-base', options.assetBase);
  if (options.fill) el.setAttribute('fill', '');
  if (options.postMessageBridge) el.setAttribute('post-message', '');

  container.innerHTML = '';
  container.appendChild(el);

  const game = el.game;
  if (game && typeof options.onWin === 'function') game.on('win', options.onWin);
  if (game && typeof options.onSpinEnd === 'function') game.on('spinEnd', options.onSpinEnd);
  if (game && typeof options.onBonusStart === 'function') game.on('bonusStart', options.onBonusStart);
  if (game && typeof options.onBonusEnd === 'function') game.on('bonusEnd', options.onBonusEnd);
  if (game && typeof options.onBalanceChange === 'function') game.on('balanceChange', options.onBalanceChange);

  return {
    element: el,
    game,
    destroy() {
      el.remove();
    },
  };
}

// Auto-register element and auto-mount [data-big-bass-hnl] nodes
registerBigBassHNL();

function autoInitDeclarativeMounts() {
  if (typeof document === 'undefined') return;
  const nodes = document.querySelectorAll('[data-big-bass-hnl]');
  for (const node of nodes) {
    if (node.dataset.bbhnlMounted) continue;
    node.dataset.bbhnlMounted = '1';
    mount(node, {
      balance: node.dataset.balance ? Number(node.dataset.balance) : 1000,
      bet: node.dataset.bet ? Number(node.dataset.bet) : undefined,
      currency: node.dataset.currency || '€',
      lang: node.dataset.lang || 'en',
      muted: node.dataset.muted === 'true',
      assetBase: node.dataset.assetBase || undefined,
      fill: node.dataset.fill === 'true',
      postMessageBridge: node.dataset.postMessage === 'true',
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInitDeclarativeMounts);
  } else {
    autoInitDeclarativeMounts();
  }
}

// Global SDK namespace for <script> tag embeds
export const BigBassHNL = {
  version: GAME_VERSION,
  mount,
  register: registerBigBassHNL,
  Element: BigBassHNLElement,
};

if (typeof window !== 'undefined') {
  window.BigBassHNL = BigBassHNL;
}
