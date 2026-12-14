// Main Game Controller for Big Bass HNL
// Orchestrates Math Engine, 60fps Canvas Renderer, Web Audio, Keyboard/Pointer Input, Autoplay & Host Events

import {
  COLS,
  ROWS,
  BET_LADDER,
  DEFAULT_BET_INDEX,
  I18N,
  BUY_FS_MULTIPLIER,
  BUY_SUPER_FS_MULTIPLIER,
  LEVEL_MULTIPLIERS,
  formatMoney,
} from './config.js';
import {
  createRng,
  spinBaseGame,
  spinFreeSpin,
  getSpinCost,
  generateGrid,
  cloneGrid,
  roundMoney,
} from './engine.js';
import { SoundEngine } from './audio.js';
import { SpriteBank } from './sprites.js';
import { SlotRenderer } from './renderer.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class BigBassHNLGame {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = {
      balance: 1000,
      currency: '€',
      lang: 'en',
      betIndex: DEFAULT_BET_INDEX,
      muted: false,
      seed: null,
      assets: {},
      postMessageBridge: false,
      onStateChange: null,
      ...options,
    };

    this.rng = createRng(this.options.seed);
    this.audio = new SoundEngine({ ajmooo: this.options.assets?.ajmooo });
    this.audio.setMuted(this.options.muted);

    this.sprites = new SpriteBank(this.options.assets);
    this.renderer = new SlotRenderer(canvas, this.sprites);

    // Event listeners map
    this._listeners = new Map();
    this._destroyed = false;
    this._quickStopRequested = false;
    this._modalResolver = null;
    this._bigWinResolver = null;
    this._autoTimer = null;

    // Resolve initial bet index cleanly
    let initBetIdx = this.options.betIndex;
    if (typeof this.options.bet === 'number') {
      const nearest = BET_LADDER.findIndex((b) => Math.abs(b - this.options.bet) < 0.001);
      if (nearest >= 0) initBetIdx = nearest;
    }
    initBetIdx = Math.max(0, Math.min(BET_LADDER.length - 1, initBetIdx));

    // Initial eye-catching landing grid showcasing the signature HNL symbols & fish size contrast!
    const introGrid = generateGrid({ isFreeSpins: false, isSuper: false, anteBet: false, rng: this.rng });
    introGrid[1][0] = { symbol: 'TROPHY', moneyValue: null };
    introGrid[1][1] = { symbol: 'BALL', moneyValue: null };
    introGrid[1][2] = { symbol: 'SCATTER', moneyValue: null };
    introGrid[1][3] = { symbol: 'KITBOX', moneyValue: null };
    introGrid[1][4] = { symbol: 'FISH', moneyValue: 50 };
    introGrid[2][0] = { symbol: 'FISH', moneyValue: 2 };
    introGrid[2][4] = { symbol: 'FISH', moneyValue: 15 };

    this.state = {
      balance: roundMoney(Math.max(0, Number(this.options.balance) || 1000)),
      currency: this.options.currency || '€',
      lang: this.options.lang === 'hr' ? 'hr' : 'en',
      betIndex: initBetIdx,
      maxBetIndex: BET_LADDER.length - 1,
      baseBet: BET_LADDER[initBetIdx],
      anteBet: false,
      turbo: false,
      muted: !!this.options.muted,
      autoRemaining: 0,
      isSpinning: false,
      grid: introGrid,
      lineWins: [],
      displayWin: 0,
      statusText: '',
      freeSpins: null,
      modal: null,
      mobileDrawer: null, // null | 'bonus' | 'matchday'
      bigWinOverlay: null,
      recentWins: [],
    };

    this.renderer.state = this.state;

    // Bind input handlers
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onWindowMessage = this._handleWindowMessage.bind(this);

    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    window.addEventListener('keydown', this._onKeyDown);
    if (this.options.postMessageBridge) {
      window.addEventListener('message', this._onWindowMessage);
    }

    // Load bespoke Livaja & Poljud artwork asynchronously
    this.sprites.loadAssets(() => {
      if (!this._destroyed) {
        this._emit('assetsLoaded', {});
      }
    });

    // Start 60fps Canvas loop
    this.renderer.startLoop((dt) => this._tick(dt));
    this._emit('ready', this.getPublicState());
  }

  // ---- PUBLIC EVENT & HOST API ----
  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this._listeners.get(event);
    if (set) set.delete(fn);
  }

  _emit(event, payload) {
    const set = this._listeners.get(event);
    if (set) {
      for (const fn of set) {
        try {
          fn(payload);
        } catch (err) {
          console.error('[BigBassHNL] listener error:', err);
        }
      }
    }
    if (this.options.onStateChange) {
      try {
        this.options.onStateChange(event, payload, this.getPublicState());
      } catch {}
    }
    if (this.options.postMessageBridge && typeof window !== 'undefined' && window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ source: 'big-bass-hnl', event, payload }, '*');
      } catch {}
    }
  }

  getPublicState() {
    return {
      balance: this.state.balance,
      baseBet: this.state.baseBet,
      anteBet: this.state.anteBet,
      currency: this.state.currency,
      lang: this.state.lang,
      muted: this.state.muted,
      turbo: this.state.turbo,
      isSpinning: this.state.isSpinning,
      inFreeSpins: !!(this.state.freeSpins && this.state.freeSpins.active),
      displayWin: this.state.displayWin,
    };
  }

  resize(width, height) {
    this.renderer.resize(width, height);
  }

  setBalance(amount) {
    this.state.balance = roundMoney(Math.max(0, Number(amount) || 0));
    this._emit('balanceChange', { balance: this.state.balance });
  }

  setLang(lang) {
    this.state.lang = lang === 'hr' ? 'hr' : 'en';
    this._emit('langChange', { lang: this.state.lang });
  }

  setMuted(muted) {
    this.state.muted = !!muted;
    this.audio.setMuted(this.state.muted);
  }

  setBetIndex(idx) {
    if (this.state.isSpinning || (this.state.freeSpins && this.state.freeSpins.active)) return;
    const clamped = Math.max(0, Math.min(BET_LADDER.length - 1, idx));
    this.state.betIndex = clamped;
    this.state.baseBet = BET_LADDER[clamped];
    this._emit('betChange', { baseBet: this.state.baseBet, anteBet: this.state.anteBet });
  }

  toggleAnteBet() {
    if (this.state.isSpinning || (this.state.freeSpins && this.state.freeSpins.active)) return;
    this.state.anteBet = !this.state.anteBet;
    this._emit('betChange', { baseBet: this.state.baseBet, anteBet: this.state.anteBet });
  }

  openInfo(page = 1) {
    if (this.state.isSpinning) return;
    this.state.modal = { type: 'info', page };
  }

  destroy() {
    this._destroyed = true;
    clearTimeout(this._autoTimer);
    this.renderer.stopLoop();
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('message', this._onWindowMessage);
    this._listeners.clear();
  }

  // ---- FRAME TICK (Big Win count-up & animations) ----
  _tick(dt) {
    const bw = this.state.bigWinOverlay;
    if (bw && !bw.done) {
      bw.elapsed += dt;
      const dur = bw.duration;
      const p = Math.min(1, bw.elapsed / dur);
      bw.currentAmount = roundMoney(bw.targetAmount * p);
      // Periodic coin fountain & tick sound
      if (Math.floor(bw.elapsed * 12) !== Math.floor((bw.elapsed - dt) * 12)) {
        this.audio.playCoinTick(p);
      }
      if (Math.floor(bw.elapsed * 3) !== Math.floor((bw.elapsed - dt) * 3)) {
        this.renderer.spawnCoinFountain(8);
      }
      if (p >= 1) {
        bw.done = true;
        bw.currentAmount = bw.targetAmount;
      }
    }
  }

  // ---- INPUT HANDLING (Mouse / Touch / Space & Enter) ----
  _handlePointerMove(e) {
    const { x, y } = this.renderer.screenToVirtual(e.clientX, e.clientY);
    const hit = this.renderer.hitTest(x, y);
    this.renderer.hoverId = hit ? hit.id : null;
    this.canvas.style.cursor = hit ? 'pointer' : 'default';
  }

  _handlePointerLeave() {
    this.renderer.hoverId = null;
    this.renderer.pressedId = null;
    this.canvas.style.cursor = 'default';
  }

  _handlePointerUp() {
    this.renderer.pressedId = null;
  }

  _handlePointerDown(e) {
    this.audio.unlock();
    const { x, y } = this.renderer.screenToVirtual(e.clientX, e.clientY);
    const hit = this.renderer.hitTest(x, y);
    if (!hit) {
      // Allow tapping bleed margins on tall phones to dismiss open drawers or Big Win overlay
      if (this.state.bigWinOverlay) {
        this._handleAction('dismiss_bigwin');
      } else if (this.state.mobileDrawer && !this.state.modal) {
        this._handleAction('close_drawer');
      }
      return;
    }
    this.renderer.pressedId = hit.id;
    this._handleAction(hit.id);
  }

  _handleKeyDown(e) {
    // Ignore when user is typing in an input on a 3rd-party host page!
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
      return;
    }

    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      this.audio.unlock();
      if (this.state.bigWinOverlay) {
        this._handleAction('dismiss_bigwin');
      } else if (this.state.modal) {
        if (this.state.modal.type === 'fs_intro' || this.state.modal.type === 'fs_summary') {
          this._handleAction('modal_confirm');
        } else if (this.state.modal.type === 'info') {
          this._handleAction('modal_close');
        }
      } else {
        this._handleAction('spin');
      }
    } else if (e.code === 'Escape') {
      if (this.state.modal && (this.state.modal.type === 'info' || this.state.modal.type === 'buy_confirm')) {
        this._handleAction('modal_close');
      } else if (this.state.mobileDrawer) {
        this._handleAction('close_drawer');
      } else {
        const host = this.canvas.getRootNode?.()?.host;
        if (host && host.hasAttribute && host.hasAttribute('data-pseudo-fs')) {
          host.removeAttribute('data-pseudo-fs');
          if (document.body) document.body.style.overflow = '';
        }
      }
    } else if (e.code === 'KeyM') {
      this._handleAction('toggle_mute');
    } else if (e.code === 'KeyI' && !this.state.isSpinning) {
      if (this.state.modal && this.state.modal.type === 'info') {
        this._handleAction('modal_close');
      } else if (!this.state.modal) {
        this._handleAction('open_info');
      }
    }
  }

  _handleWindowMessage(e) {
    const data = e.data;
    if (!data || data.target !== 'big-bass-hnl') return;
    if (data.action === 'spin') this._handleAction('spin');
    else if (data.action === 'setBalance' && typeof data.value === 'number') this.setBalance(data.value);
    else if (data.action === 'setLang' && typeof data.value === 'string') this.setLang(data.value);
    else if (data.action === 'setMuted') this.setMuted(!!data.value);
    else if (data.action === 'openInfo') this.openInfo(1);
  }

  _handleAction(id) {
    const t = I18N[this.state.lang] || I18N.en;

    if (id === 'dismiss_bigwin') {
      const bw = this.state.bigWinOverlay;
      if (!bw) return;
      if (!bw.done) {
        // First click finishes count-up immediately
        bw.done = true;
        bw.currentAmount = bw.targetAmount;
      } else {
        this.state.bigWinOverlay = null;
        if (this._bigWinResolver) {
          const res = this._bigWinResolver;
          this._bigWinResolver = null;
          res();
        }
      }
      return;
    }

    if (id === 'modal_confirm') {
      this.audio.playButtonClick();
      const m = this.state.modal;
      if (!m) return;
      if (m.type === 'buy_confirm') {
        const mode = m.buyMode;
        this.state.modal = null;
        this.spin({ buyMode: mode });
      } else if (this._modalResolver) {
        this.state.modal = null;
        const res = this._modalResolver;
        this._modalResolver = null;
        res(true);
      }
      return;
    }

    if (id === 'modal_cancel' || id === 'modal_close') {
      this.audio.playButtonClick();
      this.state.modal = null;
      if (this._modalResolver) {
        const res = this._modalResolver;
        this._modalResolver = null;
        res(false);
      }
      return;
    }

    if (id === 'info_next' && this.state.modal?.type === 'info') {
      this.audio.playButtonClick();
      this.state.modal.page = (this.state.modal.page % 4) + 1;
      return;
    }
    if (id === 'info_prev' && this.state.modal?.type === 'info') {
      this.audio.playButtonClick();
      this.state.modal.page = this.state.modal.page === 1 ? 4 : this.state.modal.page - 1;
      return;
    }
    if (id.startsWith('info_tab_') && this.state.modal?.type === 'info') {
      const p = Number(id.slice('info_tab_'.length));
      if (p >= 1 && p <= 4) {
        this.audio.playButtonClick();
        this.state.modal.page = p;
      }
      return;
    }

    switch (id) {
      case 'open_drawer_bonus':
        if (this.state.isSpinning || (this.state.freeSpins && this.state.freeSpins.active)) break;
        this.audio.playButtonClick();
        this.state.mobileDrawer = this.state.mobileDrawer === 'bonus' ? null : 'bonus';
        break;
      case 'open_drawer_matchday':
        this.audio.playButtonClick();
        this.state.mobileDrawer = this.state.mobileDrawer === 'matchday' ? null : 'matchday';
        break;
      case 'close_drawer':
        this.audio.playButtonClick();
        this.state.mobileDrawer = null;
        break;
      case 'toggle_fullscreen':
        this.audio.playButtonClick();
        this._toggleFullscreen();
        break;
      case 'spin':
        this.state.mobileDrawer = null;
        if (this.state.isSpinning) {
          // Quick-stop active spin!
          this._quickStopRequested = true;
        } else {
          this.spin();
        }
        break;
      case 'bet_minus':
        this.audio.playButtonClick();
        this.setBetIndex(this.state.betIndex - 1);
        break;
      case 'bet_plus':
        this.audio.playButtonClick();
        this.setBetIndex(this.state.betIndex + 1);
        break;
      case 'toggle_ante':
        this.audio.playButtonClick();
        this.toggleAnteBet();
        break;
      case 'toggle_turbo':
        this.audio.playButtonClick();
        this.state.turbo = !this.state.turbo;
        break;
      case 'toggle_auto':
        this.audio.playButtonClick();
        if (this.state.autoRemaining > 0) {
          this.state.autoRemaining = 0;
          clearTimeout(this._autoTimer);
        } else {
          this.state.autoRemaining = 25;
          if (!this.state.isSpinning) {
            this.state.autoRemaining -= 1;
            this.spin();
          }
        }
        break;
      case 'toggle_mute':
        this.state.muted = this.audio.toggleMute();
        break;
      case 'toggle_lang':
        this.audio.playButtonClick();
        this.setLang(this.state.lang === 'en' ? 'hr' : 'en');
        break;
      case 'open_info':
        this.audio.playButtonClick();
        this.state.mobileDrawer = null;
        this.openInfo(1);
        break;
      case 'buy_fs':
        this.audio.playButtonClick();
        this.state.mobileDrawer = null;
        this._requestBuyBonus('freeSpins');
        break;
      case 'buy_super_fs':
        this.audio.playButtonClick();
        this.state.mobileDrawer = null;
        this._requestBuyBonus('superFreeSpins');
        break;
      case 'top_up':
        this.audio.playButtonClick();
        this.setBalance(roundMoney(this.state.balance + 1000));
        this.state.statusText = t.demoReloaded;
        this.renderer.spawnFloatingText(
          this.renderer.isMobile ? this.renderer.vw / 2 : 1176,
          this.renderer.isMobile ? this.renderer.vh * 0.52 : 510,
          '+€1,000',
          '#4ADE80',
          24
        );
        break;
    }
  }

  _toggleFullscreen() {
    if (typeof document === 'undefined') return;
    const target = this.canvas.getRootNode?.()?.host || this.canvas.parentElement || this.canvas;
    const togglePseudo = () => {
      if (!target || typeof target.toggleAttribute !== 'function') return;
      const entering = target.toggleAttribute('data-pseudo-fs');
      if (document.body) {
        document.body.style.overflow = entering ? 'hidden' : '';
      }
    };
    try {
      if (target && target.hasAttribute && target.hasAttribute('data-pseudo-fs')) {
        togglePseudo();
        return;
      }
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => togglePseudo());
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (target.requestFullscreen) {
        target.requestFullscreen().catch(() => togglePseudo());
      } else if (target.webkitRequestFullscreen) {
        target.webkitRequestFullscreen();
      } else {
        // iOS Safari fallback: true edge-to-edge full-viewport overlay!
        togglePseudo();
      }
    } catch {
      togglePseudo();
    }
  }

  _requestBuyBonus(buyMode) {
    if (this.state.isSpinning || this.state.anteBet || (this.state.freeSpins && this.state.freeSpins.active)) {
      return;
    }
    const cost = getSpinCost(this.state.baseBet, { buyMode });
    const t = I18N[this.state.lang] || I18N.en;
    if (this.state.balance < cost) {
      this.state.statusText = t.insufficientFunds;
      this.renderer.showBanner(t.insufficientFunds, t.topUp, '#EF4444', 1.4);
      return;
    }
    this.state.autoRemaining = 0;
    this.state.modal = { type: 'buy_confirm', buyMode };
  }

  _waitModal(modalObj) {
    return new Promise((resolve) => {
      this.state.modal = modalObj;
      this._modalResolver = resolve;
    });
  }

  _waitBigWin(amount, isMaxWin = false) {
    const t = I18N[this.state.lang] || I18N.en;
    const mult = amount / this.state.baseBet;
    let title = t.bigWin;
    if (isMaxWin) title = t.maxWinTitle;
    else if (mult >= 100) title = t.sensationalWin;
    else if (mult >= 50) title = t.superWin;
    else if (mult >= 25) title = t.megaWin;

    this.audio.playFreeSpinsTrigger();
    this.renderer.spawnCoinFountain(32);
    this.renderer.screenShake = 10;

    return new Promise((resolve) => {
      this.state.bigWinOverlay = {
        title,
        targetAmount: amount,
        currentAmount: 0,
        elapsed: 0,
        duration: Math.min(4.2, Math.max(1.8, Math.log10(Math.max(10, mult)) * 1.4)),
        done: false,
      };
      this._bigWinResolver = resolve;
    });
  }

  // ---- CORE SPIN SEQUENCE ----
  async spin({ buyMode = null } = {}) {
    if (this._destroyed || this.state.isSpinning || this.state.modal) return;
    if (this.state.freeSpins && this.state.freeSpins.active) return;

    const t = I18N[this.state.lang] || I18N.en;
    const baseBet = this.state.baseBet;
    const anteBet = buyMode ? false : this.state.anteBet;
    const cost = getSpinCost(baseBet, { anteBet, buyMode });

    if (this.state.balance < cost) {
      this.state.autoRemaining = 0;
      this.state.statusText = t.insufficientFunds;
      this.renderer.showBanner(t.insufficientFunds, t.topUp, '#EF4444', 1.5);
      return;
    }

    // Deduct stake
    this.state.balance = roundMoney(this.state.balance - cost);
    this._emit('balanceChange', { balance: this.state.balance });

    this.state.isSpinning = true;
    this._quickStopRequested = false;
    this.state.lineWins = [];
    this.state.displayWin = 0;
    this.state.statusText = '';
    this.renderer.paylineCycleT = 0;

    this.audio.playSpinStart();
    this._emit('spinStart', { cost, baseBet, anteBet, buyMode });

    // Compute exact deterministic spin outcome
    const outcome = spinBaseGame({ baseBet, anteBet, buyMode, rng: this.rng });

    // Animate base reels spinning & stopping onto outcome.initialGrid
    await this._animateReelSpin(outcome.initialGrid, { checkScatterAnticipation: true });
    if (this._destroyed) return;

    // Handle 2-Scatter Base Game Rescue Features (Nudge Respin OR Hook Pull!)
    if (outcome.rescueFeature) {
      if (outcome.rescueFeature.type === 'nudge_respin') {
        await this._animateScatterNudgeRespin(outcome.rescueFeature);
      } else if (outcome.rescueFeature.type === 'hook_scatter') {
        await this._animateHookScatter(outcome.rescueFeature);
      }
      if (this._destroyed) return;
    }

    // Ensure final grid matches outcome
    this.state.grid = cloneGrid(outcome.finalGrid);

    // Show base payline wins
    if (outcome.totalWin > 0) {
      this.state.lineWins = outcome.lineWins;
      this.state.displayWin = outcome.totalWin;
      this.renderer.paylineCycleT = 0;
      const mult = outcome.totalWin / baseBet;
      this.audio.playLineWin(mult);

      this.state.balance = roundMoney(this.state.balance + outcome.totalWin);
      this._emit('balanceChange', { balance: this.state.balance });
      this._recordWin(outcome.totalWin, `${mult.toFixed(1)}x`, false);

      if (mult >= 15) {
        await this._waitBigWin(outcome.totalWin, false);
        if (this._destroyed) return;
      }
    }

    // Did 3+ Marko Livaja Fisherman Scatters trigger Free Spins?!
    if (outcome.triggeredFreeSpins) {
      this.state.autoRemaining = 0; // Always stop autoplay on bonus trigger!
      this.audio.playFreeSpinsHit();
      for (const s of outcome.scatters) {
        const pt = this.renderer.cellCenter(s.row, s.col);
        this.renderer.spawnSparkles(pt.x, pt.y, 24, '#FB923C');
      }
      await sleep(950);
      if (this._destroyed) return;

      await this._runFreeSpinsFeature(outcome.freeSpinsState);
      if (this._destroyed) return;
    }

    this.state.isSpinning = false;
    this._emit('spinEnd', {
      totalWin: outcome.totalWin,
      triggeredFreeSpins: outcome.triggeredFreeSpins,
      balance: this.state.balance,
    });

    // Continue Autoplay if active
    if (this.state.autoRemaining > 0 && !this._destroyed) {
      const delay = this.state.turbo ? 320 : outcome.totalWin > 0 ? 1150 : 480;
      this._autoTimer = setTimeout(() => {
        if (!this._destroyed && this.state.autoRemaining > 0 && !this.state.isSpinning && !this.state.modal) {
          this.state.autoRemaining -= 1;
          this.spin();
        }
      }, delay);
    }
  }

  // ---- STAGGERED REEL SPIN ANIMATION WITH SCATTER ANTICIPATION ----
  async _animateReelSpin(targetGrid, { checkScatterAnticipation = false, onlyCols = null } = {}) {
    const turbo = this.state.turbo;
    const activeCols = onlyCols || [0, 1, 2, 3, 4];

    for (const c of activeCols) {
      const r = this.renderer.reels[c];
      r.state = 'spinning';
      r.speed = turbo ? 2800 : 2050 + c * 75;
      r.offsetY = 0;
      r.anticipate = false;
      r.bounceT = 0;
    }

    const baseLeadMs = turbo ? 170 : 380;
    await this._interruptibleSleep(baseLeadMs);

    let scattersSeen = 0;
    let anticipationActive = false;

    for (let i = 0; i < activeCols.length; i++) {
      if (this._destroyed) return;
      const c = activeCols[i];

      // If 2 Scatters already landed on previous reels, trigger electric anticipation on remaining reels!
      if (checkScatterAnticipation && scattersSeen >= 2 && !this._quickStopRequested) {
        anticipationActive = true;
        this.renderer.reels[c].anticipate = true;
        this.audio.playAnticipationPulse(c);
        await this._interruptibleSleep(turbo ? 340 : 720);
      } else if (i > 0 && !this._quickStopRequested) {
        await this._interruptibleSleep(turbo ? 75 : 155);
      }

      // Copy target column into state.grid & land reel with spring bounce!
      for (let row = 0; row < ROWS; row++) {
        this.state.grid[row][c] = { ...targetGrid[row][c] };
      }

      const reel = this.renderer.reels[c];
      reel.state = 'stopping';
      reel.bounceT = 0;
      reel.anticipate = false;
      this.audio.playReelStop(c);

      // Check special symbol landings on this reel
      let hasScatter = false;
      let hasWild = false;
      for (let row = 0; row < ROWS; row++) {
        const sym = targetGrid[row][c].symbol;
        if (sym === 'SCATTER') {
          hasScatter = true;
          scattersSeen++;
          const pt = this.renderer.cellCenter(row, c);
          this.renderer.spawnSparkles(pt.x, pt.y, 18, '#FB923C');
        } else if (sym === 'WILD') {
          hasWild = true;
          const pt = this.renderer.cellCenter(row, c);
          this.renderer.spawnSparkles(pt.x, pt.y, 18, '#FEF08A');
        }
      }
      if (hasScatter) this.audio.playScatterLand(scattersSeen);
      if (hasWild) this.audio.playWildLand();

      if (anticipationActive && scattersSeen >= 3) {
        anticipationActive = false;
      }
    }

    // Wait briefly for final reel bounce settle
    await sleep(turbo ? 120 : 210);
  }

  async _interruptibleSleep(ms) {
    const start = performance.now();
    while (performance.now() - start < ms) {
      if (this._quickStopRequested || this._destroyed) return;
      await sleep(20);
    }
  }

  // ---- 2-SCATTER BASE RESCUE A: NUDGE DOWN + 3-REEL RESPIN ----
  async _animateScatterNudgeRespin(rescue) {
    const t = I18N[this.state.lang] || I18N.en;
    this.renderer.showBanner(t.nudgeFeature, 'HOLDING SCATTERS • RESPINNING REELS!', '#FB923C', 1.3);
    this.audio.playNudge();
    await sleep(420);

    // Animate nudged columns smoothly sliding down 1 row
    const dur = 380;
    const t0 = performance.now();
    for (const c of rescue.nudgedCols) {
      this.renderer.reels[c].state = 'nudging';
      this.renderer.reels[c].nudgeProgress = 0;
    }

    while (performance.now() - t0 < dur) {
      const p = Math.min(1, (performance.now() - t0) / dur);
      for (const c of rescue.nudgedCols) {
        this.renderer.reels[c].nudgeProgress = p;
      }
      await sleep(16);
    }

    // Commit nudged columns to their new row+1 positions
    for (const c of rescue.nudgedCols) {
      for (let r = 0; r < ROWS; r++) {
        this.state.grid[r][c] = { ...rescue.afterGrid[r][c] };
      }
      this.renderer.reels[c].state = 'idle';
      this.renderer.reels[c].nudgeProgress = 0;
    }

    // Respin only the non-scatter reels with dramatic scatter anticipation!
    this._quickStopRequested = false;
    await this._animateReelSpin(rescue.afterGrid, {
      checkScatterAnticipation: true,
      onlyCols: rescue.respunCols,
    });
  }

  // ---- 2-SCATTER BASE RESCUE B: GOLDEN FISHING HOOK PULLS 3RD SCATTER ----
  async _animateHookScatter(rescue) {
    const t = I18N[this.state.lang] || I18N.en;
    this.renderer.showBanner(t.hookScatterFeature, 'MARKO LIVAJA REELS IN THE BONUS!', '#FACC15', 1.5);
    this.audio.playHookPull();

    const col = rescue.targetCol;
    const dur = 950;
    const t0 = performance.now();
    let swapped = false;

    this.renderer.hookAnim = { cols: [col], progress: 0 };
    while (performance.now() - t0 < dur) {
      const p = Math.min(1, (performance.now() - t0) / dur);
      this.renderer.hookAnim.progress = p;
      if (p >= 0.56 && !swapped) {
        swapped = true;
        for (let r = 0; r < ROWS; r++) {
          this.state.grid[r][col] = { ...rescue.afterGrid[r][col] };
        }
        this.renderer.screenShake = 8;
        const pt = this.renderer.cellCenter(rescue.targetRow, col);
        this.renderer.spawnSparkles(pt.x, pt.y, 28, '#FEF08A');
        this.audio.playScatterLand(3);
      }
      await sleep(16);
    }
    this.renderer.hookAnim = null;
  }

  // ---- COMPLETE FREE SPINS FEATURE LOOP ----
  async _runFreeSpinsFeature(initialFsState) {
    const t = I18N[this.state.lang] || I18N.en;
    this.state.freeSpins = { ...initialFsState };
    this._emit('bonusStart', {
      spins: initialFsState.initialSpins,
      isSuper: initialFsState.isSuper,
      baseBet: initialFsState.baseBet,
    });

    // Intro Modal (Click or Space to launch Free Spins!)
    await this._waitModal({
      type: 'fs_intro',
      spins: initialFsState.initialSpins,
      isSuper: initialFsState.isSuper,
    });
    if (this._destroyed) return;

    while (this.state.freeSpins && this.state.freeSpins.active && !this._destroyed) {
      this._quickStopRequested = false;
      this.state.lineWins = [];

      const out = spinFreeSpin(this.state.freeSpins, this.rng);
      this.audio.playSpinStart();

      // 1. Spin & stop onto initialGrid
      await this._animateReelSpin(out.initialGrid, { checkScatterAnticipation: false });
      if (this._destroyed) return;

      // 2. Run any Free Spins Random Modifier (Bazooka / Torcida Flare / Hook Wild!)
      if (out.modifier) {
        await this._animateFsModifier(out.modifier, out.finalGrid);
        if (this._destroyed) return;
      }

      this.state.grid = cloneGrid(out.finalGrid);

      // 3. Payline wins first
      if (out.totalLineWin > 0) {
        this.state.lineWins = out.lineWins;
        this.renderer.paylineCycleT = 0;
        this.audio.playLineWin(out.totalLineWin / this.state.baseBet);
        this.state.displayWin = out.totalLineWin;
        await sleep(this.state.turbo ? 380 : 680);
      }

      // 4. Wild-to-Fish Money Collection Animation (Cast -> Hook Splash -> Leaping Fish -> Wild Slam!)
      if (out.collections.length > 0) {
        let runningSpinWin = out.totalLineWin;
        let soundIdx = 0;
        const allFishKeys = new Set(out.fishes.map((f) => `${f.row},${f.col}`));

        for (const colObj of out.collections) {
          const wildKey = `${colObj.wildPos.row},${colObj.wildPos.col}`;
          const wildPt = this.renderer.cellCenter(colObj.wildPos.row, colObj.wildPos.col);
          const collectedFishKeys = new Set();

          // Spotlight Livaja WILD & all Money Fish while dimming background symbols
          this.renderer.collectionFocus = {
            wildKey,
            wildPt,
            activeFishKey: null,
            reelingFishKey: null,
            collectedFishKeys,
            allFishKeys,
            wildTally: 0,
            wildTallyPop: 0,
            wildBounce: 0.75,
          };
          this.renderer.spawnSplashRing(wildPt.x, wildPt.y, '#FEF08A', 76, 0.42);
          this.renderer.spawnSparkles(wildPt.x, wildPt.y, 24, '#FEF08A');
          await sleep(this.state.turbo ? 100 : 200);

          for (const ft of colObj.fishTargets) {
            if (this._destroyed) return;
            const fishKey = `${ft.row},${ft.col}`;
            const fishPt = this.renderer.cellCenter(ft.row, ft.col);
            const fishTier = this.sprites.getFishTier(ft.moneyValue);
            const isBig = ft.moneyValue >= 50;
            const cashLabel = formatMoney(ft.cash, this.state.currency);
            const multSuffix = out.currentMultiplier > 1 ? ` ×${out.currentMultiplier}` : '';
            const curNote = soundIdx++;

            // Stage 1: Livaja casts his golden hook out toward this fish!
            this.renderer.collectionFocus.activeFishKey = fishKey;
            this.renderer.collectionFocus.reelingFishKey = null;
            this.audio.playCastHook();

            const baseDur = this.state.turbo ? 0.38 : 0.68;
            const duration = isBig ? baseDur * 1.32 : baseDur;

            await this.renderer.playFishCatch({
              fromPt: fishPt,
              toPt: wildPt,
              fishTier,
              moneyValue: ft.moneyValue,
              cashLabel,
              multSuffix,
              duration,
              onHooked: () => {
                if (this._destroyed || !this.renderer.collectionFocus) return;
                this.renderer.collectionFocus.reelingFishKey = fishKey;
                this.audio.playFishCollect(curNote, isBig);
              },
              onImpact: () => {
                if (this._destroyed || !this.renderer.collectionFocus) return;
                collectedFishKeys.add(fishKey);
                this.renderer.collectionFocus.activeFishKey = null;
                this.renderer.collectionFocus.reelingFishKey = null;
                this.renderer.collectionFocus.wildTally = roundMoney(
                  this.renderer.collectionFocus.wildTally + ft.cash
                );
                runningSpinWin = roundMoney(runningSpinWin + ft.cash);
                this.state.displayWin = Math.min(out.spinWin, runningSpinWin);
                this.audio.playCatchSlam(curNote, isBig);
                this.renderer.spawnFloatingText(
                  wildPt.x,
                  wildPt.y - 98,
                  `+${cashLabel}`,
                  ft.moneyValue >= 1000 ? '#FEF08A' : '#86EFAC',
                  ft.moneyValue >= 1000 ? 34 : 24
                );
              },
            });
            if (this._destroyed) return;
          }

          // Triumphant pause showing Livaja WILD's final catch tally badge before moving on
          await sleep(this.state.turbo ? 160 : 380);
        }

        this.renderer.collectionFocus = null;
      }

      // 5. Commit updated Free Spins state (updates Wild Trail meter & running Bonus Total!)
      this.state.freeSpins = { ...out.nextState };
      this.state.displayWin = out.spinWin;

      // Retrigger meter milestone ping when hitting 4th / 8th / 12th Livaja Wild!
      if (out.newlyEarnedRetriggers > 0) {
        this.audio.playRetrigger();
        const nextMult = LEVEL_MULTIPLIERS[out.nextState.retriggersEarned];
        this.renderer.showBanner(
          t.retriggerTitle,
          `${t.retriggerSub} ${nextMult}x!`,
          '#4ADE80',
          1.45
        );
        await sleep(this.state.turbo ? 650 : 1200);
      }

      // Big Win Celebration on huge single Free Spin hits (>= 20x)
      const spinMult = out.spinWin / this.state.baseBet;
      if (out.maxWinReached || spinMult >= 25) {
        await this._waitBigWin(out.spinWin, out.maxWinReached);
        if (this._destroyed) return;
      }

      // Transition banner when entering the newly retriggered +10 FS batch (2x -> 3x -> 10x!)
      if (out.enteringNextBatch) {
        this.audio.playFreeSpinsTrigger();
        this.renderer.showBanner(
          `+10 ${t.freeSpins}!`,
          `COLLECTION ${t.multiplier}: ${out.nextBatchMultiplier}x!`,
          '#FACC15',
          1.85
        );
        await sleep(this.state.turbo ? 900 : 1750);
      } else if (!out.featureComplete) {
        await sleep(this.state.turbo ? 320 : 620);
      }
    }

    // Feature Complete — Credit total Free Spins win to player balance!
    const finalFs = this.state.freeSpins;
    if (finalFs.totalWin > 0) {
      this.state.balance = roundMoney(this.state.balance + finalFs.totalWin);
      this._emit('balanceChange', { balance: this.state.balance });
      this._recordWin(
        finalFs.totalWin,
        finalFs.isSuper ? 'SUPER FS' : 'FREE SPINS',
        true
      );
    }

    this.audio.playFreeSpinsTrigger();
    await this._waitModal({
      type: 'fs_summary',
      totalWin: finalFs.totalWin,
      baseBet: finalFs.baseBet,
      spinsPlayed: finalFs.spinsPlayed,
      wildsCollected: finalFs.wildsCollected,
      batchLevel: finalFs.batchLevel,
      maxWinReached: finalFs.maxWinReached,
    });

    this.state.displayWin = finalFs.totalWin;
    this.state.freeSpins = null;
    this._emit('bonusEnd', {
      totalWin: finalFs.totalWin,
      spinsPlayed: finalFs.spinsPlayed,
      wildsCollected: finalFs.wildsCollected,
      maxWinReached: finalFs.maxWinReached,
    });
  }

  // ---- FREE SPINS RANDOM MODIFIER ANIMATIONS (Bazooka, Torcida Flare, Hook Wild) ----
  async _animateFsModifier(mod, finalGrid) {
    const t = I18N[this.state.lang] || I18N.en;

    if (mod.type === 'bazooka') {
      this.renderer.showBanner(t.bazookaFeature, 'TRANSFORMING SYMBOLS INTO MONEY FISH!', '#FB923C', 1.35);
      this.audio.playBazooka();
      this.renderer.bazookaAnim = { targets: mod.addedFish, progress: 0 };
      const dur = 920;
      const t0 = performance.now();
      let swapped = false;
      while (performance.now() - t0 < dur) {
        const p = Math.min(1, (performance.now() - t0) / dur);
        this.renderer.bazookaAnim.progress = p;
        if (p >= 0.48 && !swapped) {
          swapped = true;
          this.renderer.screenShake = 14;
          for (const f of mod.addedFish) {
            this.state.grid[f.row][f.col] = { ...finalGrid[f.row][f.col] };
            const pt = this.renderer.cellCenter(f.row, f.col);
            this.renderer.spawnSparkles(pt.x, pt.y, 20, '#FACC15');
          }
        }
        await sleep(16);
      }
      this.renderer.bazookaAnim = null;
    } else if (mod.type === 'flare') {
      this.renderer.showBanner(t.flareFeature, 'BONUS ADRIATIC MONEY FISH!', '#EF4444', 1.3);
      this.audio.playFlare();
      this.renderer.flareAnim = { targets: mod.addedFish, progress: 0 };
      const dur = 860;
      const t0 = performance.now();
      let swapped = false;
      while (performance.now() - t0 < dur) {
        const p = Math.min(1, (performance.now() - t0) / dur);
        this.renderer.flareAnim.progress = p;
        if (p >= 0.6 && !swapped) {
          swapped = true;
          this.renderer.screenShake = 8;
          for (const f of mod.addedFish) {
            this.state.grid[f.row][f.col] = { ...finalGrid[f.row][f.col] };
            const pt = this.renderer.cellCenter(f.row, f.col);
            this.renderer.spawnSparkles(pt.x, pt.y, 18, '#F87171');
          }
        }
        await sleep(16);
      }
      this.renderer.flareAnim = null;
    } else if (mod.type === 'hook_wild') {
      this.renderer.showBanner(t.hookWildFeature, 'MARKO LIVAJA REELS IN A WILD!', '#FACC15', 1.35);
      this.audio.playHookPull();
      this.renderer.hookAnim = { cols: mod.hookedCols, progress: 0 };
      const dur = 920;
      const t0 = performance.now();
      let swapped = false;
      while (performance.now() - t0 < dur) {
        const p = Math.min(1, (performance.now() - t0) / dur);
        this.renderer.hookAnim.progress = p;
        if (p >= 0.56 && !swapped) {
          swapped = true;
          this.renderer.screenShake = 9;
          for (const col of mod.hookedCols) {
            for (let r = 0; r < ROWS; r++) {
              this.state.grid[r][col] = { ...finalGrid[r][col] };
            }
          }
          for (const w of mod.addedWilds) {
            const pt = this.renderer.cellCenter(w.row, w.col);
            this.renderer.spawnSparkles(pt.x, pt.y, 26, '#FEF08A');
          }
          this.audio.playWildLand();
        }
        await sleep(16);
      }
      this.renderer.hookAnim = null;
    }
  }

  _recordWin(amount, label, isBonus) {
    this.state.recentWins.unshift({ amount, label, isBonus });
    if (this.state.recentWins.length > 6) this.state.recentWins.length = 6;
    this._emit('win', { amount, label, isBonus, balance: this.state.balance });
  }
}
