// Full 60fps HTML5 Canvas Renderer, Animation Director & UI Hit-Tester for Big Bass HNL
// Renders the entire slot cabinet at virtual 1280x720 scaled crisply to any container & DPR

import {
  ROWS,
  COLS,
  PAYLINES,
  PAYLINE_COLORS,
  SYMBOLS,
  PAYTABLE_ORDER,
  LEVEL_MULTIPLIERS,
  ANTE_BET_MULTIPLIER,
  BUY_FS_MULTIPLIER,
  BUY_SUPER_FS_MULTIPLIER,
  I18N,
  formatMoney,
} from './config.js';
import { BASE_REEL_STRIPS, FS_REEL_STRIPS } from './engine.js';

export const VIRTUAL_W = 1280;
export const VIRTUAL_H = 720;
export const MOBILE_W = 720;
export const MOBILE_H = 1240;

const DESKTOP_REEL_AREA = {
  x: 246,
  y: 122,
  w: 826,
  h: 452,
  colW: 826 / COLS,
  rowH: 452 / ROWS,
};

// Huge edge-to-edge 5x3 mobile reels (93% of phone width!) so paylines & symbols are crystal clear!
const MOBILE_REEL_AREA = {
  x: 26,
  y: 194,
  w: 668,
  h: 560,
  colW: 668 / COLS,
  rowH: 560 / ROWS,
};

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Graceful fallback for older embedded WebViews without native ctx.roundRect
function ensureRoundRect(ctx) {
  if (!ctx || typeof ctx.roundRect === 'function') return;
  ctx.roundRect = function roundRectPolyfill(x, y, w, h, radii = 0) {
    const r = Math.min(typeof radii === 'number' ? radii : radii[0] || 0, Math.abs(w) / 2, Math.abs(h) / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
    return this;
  };
}

export class SlotRenderer {
  constructor(canvas, sprites) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    ensureRoundRect(this.ctx);
    this.sprites = sprites;

    this.dpr = 1;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.cssWidth = VIRTUAL_W;
    this.cssHeight = VIRTUAL_H;
    this.isMobile = false;
    this.vw = VIRTUAL_W;
    this.vh = VIRTUAL_H;
    this.reelArea = DESKTOP_REEL_AREA;

    this.time = 0;
    this.lastFrameTs = 0;
    this.rafId = null;

    // Ambient bubbles & particles
    this.bubbles = this._initBubbles();
    this.reelDividerBubbles = this._initReelDividerBubbles();
    this.particles = [];
    this.coins = [];
    this.reelCoins = [];
    this.splashRings = [];
    this.floatingTexts = [];

    // Interactive hitboxes rebuilt each frame
    this.hitboxes = [];
    this.hoverId = null;
    this.pressedId = null;

    // Visual reel state (5 reels)
    this.reels = Array.from({ length: COLS }, (_, c) => ({
      state: 'idle', // idle | spinning | stopping | nudging | hooking
      offsetY: 0,    // pixel scroll offset in virtual coords
      speed: 0,
      stripPos: c * 7,
      bounceT: 0,
      anticipate: false,
      hookProgress: 0,
      nudgeProgress: 0,
    }));

    // Live animation overlays
    this.activeBanner = null;      // { text, subtext, color, t, duration }
    this.hookAnim = null;          // { cols, progress, phase, label }
    this.bazookaAnim = null;       // { targets, progress }
    this.flareAnim = null;         // { targets, progress }
    this.catchAnim = null;         // Rich 3-stage Fish Catch (cast -> hook splash -> leaping fish reel-in -> Wild slam!)
    this.collectionFocus = null;   // { wildKey, wildPt, activeFishKey, reelingFishKey, collectedFishKeys, allFishKeys, wildTally, wildTallyPop, wildBounce }
    this.screenShake = 0;
    this.paylineCycleT = 0;

    // Modal spring-in animation tracker
    this._lastModalKey = null;
    this.modalAnimT = 1;

    // Reference to external game state snapshot (set by BigBassHNLGame)
    this.state = null;
  }

  _initBubbles() {
    const arr = [];
    for (let i = 0; i < 38; i++) {
      arr.push({
        x: Math.random() * VIRTUAL_W,
        y: 170 + Math.random() * (MOBILE_H - 170),
        r: 2 + Math.random() * 6,
        vy: 18 + Math.random() * 32,
        wobblePhase: Math.random() * Math.PI * 2,
        alpha: 0.14 + Math.random() * 0.28,
      });
    }
    return arr;
  }

  _initReelDividerBubbles() {
    const arr = [];
    for (let d = 1; d < COLS; d++) {
      for (let i = 0; i < 14; i++) {
        arr.push({
          divider: d,
          y: Math.random() * MOBILE_REEL_AREA.h,
          r: 2 + Math.random() * 4.5,
          vy: 28 + Math.random() * 38,
          dx: (Math.random() - 0.5) * 6,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    return arr;
  }

  resize(cssWidth, cssHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    const w = Math.max(260, Math.floor(cssWidth));
    const h = Math.max(200, Math.floor(cssHeight));
    this.cssWidth = w;
    this.cssHeight = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);

    // Switch cleanly between Desktop Landscape (1280x720) and Full-Screen Mobile Portrait (720x1240)
    const mobile = h > w * 1.05 || w < 640;
    this.isMobile = mobile;
    this.vw = mobile ? MOBILE_W : VIRTUAL_W;
    this.vh = mobile ? MOBILE_H : VIRTUAL_H;
    this.reelArea = mobile ? MOBILE_REEL_AREA : DESKTOP_REEL_AREA;

    const scaleX = w / this.vw;
    const scaleY = h / this.vh;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (w - this.vw * this.scale) / 2;
    this.offsetY = (h - this.vh * this.scale) / 2;
  }

  screenToVirtual(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.offsetX) / this.scale,
      y: (sy - this.offsetY) / this.scale,
    };
  }

  hitTest(vx, vy) {
    // Check top-most hitboxes in reverse order (modals render last)
    for (let i = this.hitboxes.length - 1; i >= 0; i--) {
      const hb = this.hitboxes[i];
      if (hb.disabled) continue;
      if (hb.shape === 'circle') {
        const dx = vx - hb.cx;
        const dy = vy - hb.cy;
        if (dx * dx + dy * dy <= hb.r * hb.r) return hb;
      } else {
        if (vx >= hb.x && vx <= hb.x + hb.w && vy >= hb.y && vy <= hb.y + hb.h) {
          return hb;
        }
      }
    }
    return null;
  }

  cellCenter(row, col) {
    return {
      x: this.reelArea.x + (col + 0.5) * this.reelArea.colW,
      y: this.reelArea.y + (row + 0.5) * this.reelArea.rowH,
    };
  }

  spawnSparkles(x, y, count = 14, color = '#FEF08A') {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        size: 3 + Math.random() * 5,
        color,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
      });
    }
  }

  spawnCoinFountain(count = 24) {
    for (let i = 0; i < count; i++) {
      this.coins.push({
        x: this.vw / 2 + (Math.random() - 0.5) * Math.min(260, this.vw * 0.45),
        y: this.vh * 0.55,
        vx: (Math.random() - 0.5) * 460,
        vy: -380 - Math.random() * 340,
        r: 12 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        life: 0,
        maxLife: 2.2 + Math.random() * 1.1,
      });
    }
  }

  spawnFloatingText(x, y, text, color = '#FEF08A', size = 28) {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      size,
      life: 0,
      maxLife: 1.25,
    });
  }

  spawnSplashRing(x, y, color = '#67E8F9', maxR = 78, duration = 0.48) {
    this.splashRings.push({
      x,
      y,
      color,
      maxR,
      life: 0,
      duration,
    });
  }

  spawnReelCoins(x, y, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.9 + Math.random() * Math.PI * 0.8;
      const spd = 160 + Math.random() * 260;
      this.reelCoins.push({
        x: x + (Math.random() - 0.5) * 28,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 90,
        r: 9 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        life: 0,
        maxLife: 0.72 + Math.random() * 0.42,
      });
    }
  }

  // Silky 60fps 3-stage Fish Catch Animation driven natively inside requestAnimationFrame!
  playFishCatch({
    fromPt,
    toPt,
    fishTier,
    moneyValue,
    cashLabel,
    multSuffix = '',
    duration = 0.62,
    onHooked,
    onImpact,
  }) {
    const dx = toPt.x - fromPt.x;
    const dy = toPt.y - fromPt.y;
    const dist = Math.hypot(dx, dy);
    // Compute a sweeping parabolic control point (curves sideways if purely vertical!)
    const midX = (fromPt.x + toPt.x) / 2 + (Math.abs(dx) < 40 ? (fromPt.x > 640 ? -105 : 105) : 0);
    const lift = Math.min(155, 82 + dist * 0.16);
    const midY = Math.min(fromPt.y, toPt.y) - lift;

    return new Promise((resolve) => {
      this.catchAnim = {
        fromX: fromPt.x,
        fromY: fromPt.y,
        toX: toPt.x,
        toY: toPt.y,
        midX,
        midY,
        fishTier,
        moneyValue,
        isBig: moneyValue >= 50,
        cashLabel,
        multSuffix,
        elapsed: 0,
        duration,
        hookedFired: false,
        impactFired: false,
        trailAcc: 0,
        onHooked,
        onImpact,
        resolve,
      };
    });
  }

  showBanner(text, subtext = '', color = '#FACC15', duration = 1.6) {
    this.activeBanner = { text, subtext, color, t: 0, duration };
  }

  startLoop(onTick) {
    this.lastFrameTs = performance.now();
    const step = (ts) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
      this.lastFrameTs = ts;
      this.time += dt;
      this._updateAnimations(dt);
      if (onTick) onTick(dt);
      this.render();
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _updateAnimations(dt) {
    // Ambient bubbles
    for (const b of this.bubbles) {
      b.y -= b.vy * dt;
      if (b.y < 148) {
        b.y = this.vh + 10;
        b.x = Math.random() * this.vw;
      }
    }
    for (const b of this.reelDividerBubbles) {
      b.y -= b.vy * dt;
      if (b.y < -8) {
        b.y = this.reelArea.h + 8;
      }
    }

    // Reels spin & bounce
    for (let c = 0; c < COLS; c++) {
      const r = this.reels[c];
      if (r.state === 'spinning') {
        const speedMult = r.anticipate ? 1.55 : 1.0;
        r.offsetY += r.speed * speedMult * dt;
        while (r.offsetY >= this.reelArea.rowH) {
          r.offsetY -= this.reelArea.rowH;
          r.stripPos = (r.stripPos + 1) % 50;
        }
      } else if (r.state === 'stopping') {
        r.bounceT += dt * 4.2;
        if (r.bounceT >= 1) {
          r.bounceT = 1;
          r.state = 'idle';
          r.offsetY = 0;
        }
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      if (p.life >= p.maxLife) this.particles.splice(i, 1);
    }

    // Celebration coins (Big Win overlay)
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.life += dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 760 * dt;
      c.rot += c.vrot * dt;
      if (c.life >= c.maxLife) this.coins.splice(i, 1);
    }

    // Over-reel spinning gold coins (Fish catch bursts!)
    for (let i = this.reelCoins.length - 1; i >= 0; i--) {
      const c = this.reelCoins[i];
      c.life += dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 720 * dt;
      c.rot += c.vrot * dt;
      if (c.life >= c.maxLife) this.reelCoins.splice(i, 1);
    }

    // Expanding water & golden splash rings
    for (let i = this.splashRings.length - 1; i >= 0; i--) {
      const s = this.splashRings[i];
      s.life += dt;
      if (s.life >= s.duration) this.splashRings.splice(i, 1);
    }

    // Smooth decay on Livaja WILD collection bounce & tally pop
    if (this.collectionFocus) {
      if (this.collectionFocus.wildBounce > 0) {
        this.collectionFocus.wildBounce = Math.max(0, this.collectionFocus.wildBounce - dt * 3.8);
      }
      if (this.collectionFocus.wildTallyPop > 0) {
        this.collectionFocus.wildTallyPop = Math.max(0, this.collectionFocus.wildTallyPop - dt * 4.2);
      }
    }

    // Active 3-stage Fish Catch Animation (Cast -> Hook Splash -> Leaping Fish -> Wild Slam!)
    if (this.catchAnim) {
      const ca = this.catchAnim;
      ca.elapsed += dt;
      const p = Math.min(1, ca.elapsed / ca.duration);

      // Stage 1 -> 2 transition (Hook Latch & Water Splash!)
      if (p >= 0.24 && !ca.hookedFired) {
        ca.hookedFired = true;
        this.spawnSplashRing(ca.fromX, ca.fromY, '#67E8F9', 82, 0.44);
        this.spawnSplashRing(ca.fromX, ca.fromY, '#FEF08A', 58, 0.34);
        this.spawnSparkles(ca.fromX, ca.fromY, ca.isBig ? 26 : 16, '#BAE6FD');
        this.spawnSparkles(ca.fromX, ca.fromY, ca.isBig ? 18 : 10, '#FEF08A');
        if (ca.onHooked) ca.onHooked();
      }

      // Continuous shimmering water + gold wake trail while the fish leaps through the air!
      if (p >= 0.24 && p < 0.88) {
        ca.trailAcc += dt;
        if (ca.trailAcc >= 0.022) {
          ca.trailAcc = 0;
          const rp = easeInOutQuad((p - 0.24) / 0.64);
          const inv = 1 - rp;
          const fx = inv * inv * ca.fromX + 2 * inv * rp * ca.midX + rp * rp * ca.toX;
          const fy = inv * inv * ca.fromY + 2 * inv * rp * ca.midY + rp * rp * ca.toY;
          this.particles.push({
            x: fx + (Math.random() - 0.5) * 14,
            y: fy + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 70,
            vy: -20 - Math.random() * 55,
            size: 3.5 + Math.random() * 4.5,
            color: Math.random() < 0.55 ? '#FEF08A' : '#7DD3FC',
            life: 0,
            maxLife: 0.32 + Math.random() * 0.24,
          });
        }
      }

      // Stage 2 -> 3 transition (Catch Slam into Livaja WILD!)
      if (p >= 0.88 && !ca.impactFired) {
        ca.impactFired = true;
        this.spawnSplashRing(ca.toX, ca.toY, '#FACC15', ca.isBig ? 105 : 78, 0.45);
        this.spawnSparkles(ca.toX, ca.toY, ca.isBig ? 28 : 16, '#FEF08A');
        this.spawnReelCoins(ca.toX, ca.toY, ca.moneyValue >= 1000 ? 28 : ca.isBig ? 18 : 10);
        if (this.collectionFocus) {
          this.collectionFocus.wildBounce = 1;
          this.collectionFocus.wildTallyPop = 1;
        }
        if (ca.isBig) this.screenShake = Math.max(this.screenShake, ca.moneyValue >= 1000 ? 15 : 8);
        if (ca.onImpact) ca.onImpact();
      }

      if (p >= 1) {
        const done = ca.resolve;
        this.catchAnim = null;
        if (done) done();
      }
    }

    // Floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.life += dt;
      f.y -= 42 * dt;
      if (f.life >= f.maxLife) this.floatingTexts.splice(i, 1);
    }

    // Active banner
    if (this.activeBanner) {
      this.activeBanner.t += dt;
      if (this.activeBanner.t >= this.activeBanner.duration) {
        this.activeBanner = null;
      }
    }

    // Screen shake decay
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 28);
    }

    // Payline cycle & modal spring-in timer
    this.paylineCycleT += dt;
    const modalKey = this.state && this.state.modal
      ? `${this.state.modal.type}:${this.state.modal.page || 0}`
      : null;
    if (modalKey !== this._lastModalKey) {
      this._lastModalKey = modalKey;
      this.modalAnimT = modalKey ? 0 : 1;
    } else if (this.modalAnimT < 1) {
      this.modalAnimT = Math.min(1, this.modalAnimT + dt * 4.0);
    }
  }

  render() {
    const ctx = this.ctx;
    const st = this.state;
    if (!st) return;

    this.hitboxes = [];

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Seamless edge-to-edge full-bleed background fill (zero black letterbox bars on tall phones!)
    const physW = this.canvas.width / this.dpr;
    const physH = this.canvas.height / this.dpr;
    this._drawFullBleedBg(ctx, physW, physH);

    // On tall portrait phones, extend the velvet bottom dock seamlessly down to the physical bottom edge
    if (this.isMobile) {
      const dockBottomY = this.offsetY + this.vh * this.scale - 2;
      if (dockBottomY < physH) {
        ctx.fillStyle = '#020812';
        ctx.fillRect(0, dockBottomY, physW, physH - dockBottomY + 2);
      }
    }

    // Virtual stage transform (1280x720 desktop OR 720x1240 mobile portrait) + optional impact shake
    const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
    const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
    ctx.translate(this.offsetX + shakeX * this.scale, this.offsetY + shakeY * this.scale);
    ctx.scale(this.scale, this.scale);

    // Clip base scene cleanly to virtual stage
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.vw, this.vh);
    ctx.clip();

    const t = I18N[st.lang] || I18N.en;

    // 1. Background (Poljud Stadium Sunset + Adriatic Underwater + Sunbeams + Bubbles)
    this._drawBackground(ctx, st);

    // 2. Top Header (Title Logo in Base Game OR 12-Wild Retrigger Trail in Free Spins)
    if (st.freeSpins && st.freeSpins.active) {
      if (this.isMobile) this._drawMobileRetriggerTrail(ctx, st, t);
      else this._drawRetriggerTrail(ctx, st, t);
    } else {
      if (this.isMobile) this._drawMobileBaseHeader(ctx, st, t);
      else this._drawBaseHeader(ctx, st, t);
    }

    // 3. Desktop Side Feature & Matchday Panels (on Mobile these open on demand as slide-over drawers!)
    if (!this.isMobile) {
      this._drawLeftFeaturePanel(ctx, st, t);
      this._drawRightInfoPanel(ctx, st, t);
    }

    // 4. Main 5x3 Slot Cabinet & Reels
    this._drawReelCabinet(ctx, st);

    // 5. Payline Beams & Collection Beams
    this._drawPaylineHighlights(ctx, st);
    this._drawCollectionBeams(ctx);

    // 6. Special Feature Animations (Hook, Bazooka, Torcida Flares)
    this._drawSpecialAnimations(ctx);

    // 7. Particles & Floating Win Popups
    this._drawParticlesAndFloats(ctx);

    // 8. Bottom Control Console HUD (Desktop Dock OR Thumb-First Mobile Portrait Console)
    if (this.isMobile) {
      this._drawMobileBottomHud(ctx, st, t);
    } else {
      this._drawBottomHud(ctx, st, t);
    }

    // 9. Action Banner (Nudge / Hook / Bazooka / Flare / Retrigger)
    if (this.activeBanner) {
      this._drawActionBanner(ctx, this.activeBanner);
    }
    ctx.restore(); // end virtual stage clip so modal/drawer scrims cover 100% of tall phone viewports!

    // Full-viewport scrim behind drawers/modals on tall phones so bleed margins dim seamlessly
    const hasOverlay = (this.isMobile && st.mobileDrawer && !st.modal && !st.bigWinOverlay) || st.bigWinOverlay || st.modal;
    if (hasOverlay) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = 'rgba(2, 8, 18, 0.82)';
      ctx.fillRect(0, 0, physW, physH);
      ctx.restore();
    }

    // 10. Expandable Mobile Slide-Over Drawers (Bonus Buy/Ante & HNL Matchday over slot when needed!)
    if (this.isMobile && st.mobileDrawer && !st.modal && !st.bigWinOverlay) {
      this._drawMobileDrawer(ctx, st, t);
    }

    // 11. Modals (Free Spins Intro, Big Win Celebration, FS Summary, Buy Confirm, 4-Page Rules/Paytable)
    if (st.bigWinOverlay) {
      this._drawBigWinOverlay(ctx, st, t);
    }
    if (st.modal) {
      this._drawModal(ctx, st, t);
    }

    ctx.restore();
  }

  _drawFullBleedBg(ctx, w, h) {
    const img = this.sprites.images.bg;
    if (img) {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.max(w / iw, h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      // Bias slightly toward Poljud Stadium (left-center) on narrow portrait phones
      const dx = this.isMobile ? Math.min(0, -dw * 0.14) : (w - dw) / 2;
      ctx.drawImage(img, dx, 0, dw, dh);
      ctx.fillStyle = 'rgba(2, 14, 28, 0.25)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#031322';
      ctx.fillRect(0, 0, w, h);
    }
  }

  _drawBackground(ctx, st) {
    if (this.sprites.images.bg) {
      if (this.isMobile) {
        const img = this.sprites.images.bg;
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const scale = Math.max(this.vw / iw, this.vh / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        // Anchor Poljud Stadium clearly across upper sky above the mobile reels!
        ctx.drawImage(img, -dw * 0.12, 0, dw, dh);
      } else {
        ctx.drawImage(this.sprites.images.bg, 0, 0, this.vw, this.vh);
      }
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, 170);
      sky.addColorStop(0, '#F97316');
      sky.addColorStop(1, '#FDE047');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, this.vw, 170);
      const sea = ctx.createLinearGradient(0, 165, 0, this.vh);
      sea.addColorStop(0, '#0284C7');
      sea.addColorStop(0.55, '#075985');
      sea.addColorStop(1, '#042F2E');
      ctx.fillStyle = sea;
      ctx.fillRect(0, 165, this.vw, this.vh - 165);
    }

    // Free Spins / Super Free Spins atmospheric floodlight tint
    if (st.freeSpins && st.freeSpins.active) {
      ctx.save();
      const tint = ctx.createLinearGradient(0, 0, 0, this.vh);
      if (st.freeSpins.isSuper) {
        tint.addColorStop(0, 'rgba(180, 30, 15, 0.34)');
        tint.addColorStop(0.4, 'rgba(120, 45, 10, 0.24)');
        tint.addColorStop(1, 'rgba(20, 10, 45, 0.42)');
      } else {
        tint.addColorStop(0, 'rgba(20, 40, 110, 0.30)');
        tint.addColorStop(0.5, 'rgba(6, 78, 120, 0.22)');
        tint.addColorStop(1, 'rgba(3, 24, 52, 0.40)');
      }
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, this.vw, this.vh);
      ctx.restore();
    }

    // Gentle animated diagonal underwater sunbeams
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const phase = this.time * 0.45 + i * 1.4;
      const bx = 260 + i * 240 + Math.sin(phase) * 35;
      const alpha = 0.045 + 0.025 * Math.sin(phase * 1.3);
      const g = ctx.createLinearGradient(bx, 155, bx - 60, 620);
      g.addColorStop(0, `rgba(186, 230, 253, ${alpha * 1.8})`);
      g.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx - 35, 155);
      ctx.lineTo(bx + 35, 155);
      ctx.lineTo(bx + 120, 620);
      ctx.lineTo(bx - 95, 620);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Rising ambient underwater bubbles
    ctx.save();
    for (const b of this.bubbles) {
      const bx = b.x + Math.sin(this.time * 2 + b.wobblePhase) * 6;
      ctx.strokeStyle = `rgba(224, 242, 254, ${b.alpha})`;
      ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha * 0.35})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Helper: periodic glossy diagonal light sheen sweeping smoothly inside a clipped rounded rect
  _drawGlassSheen(ctx, x, y, w, h, radius, period = 4.2, offset = 0) {
    const phase = ((this.time + offset) % period) / period;
    if (phase > 0.32) return;
    const p = phase / 0.32;
    const sx = x - w * 0.4 + p * (w * 1.8);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
    const g = ctx.createLinearGradient(sx - 38, y, sx + 38, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Helper: subtle metallic gold corner rivets
  _drawCornerRivets(ctx, x, y, w, h, inset = 10, r = 3.2) {
    const pts = [
      [x + inset, y + inset],
      [x + w - inset, y + inset],
      [x + inset, y + h - inset],
      [x + w - inset, y + h - inset],
    ];
    for (const [rx, ry] of pts) {
      const rg = ctx.createRadialGradient(rx - 1, ry - 1, 0.5, rx, ry, r);
      rg.addColorStop(0, '#FEF9C3');
      rg.addColorStop(0.55, '#D97706');
      rg.addColorStop(1, '#451A03');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawBaseHeader(ctx, st, t) {
    const cx = this.reelArea.x + this.reelArea.w / 2;

    ctx.save();
    // Soft luminous dark-navy halo backing behind logo for razor contrast against sunset sky
    const glow = ctx.createRadialGradient(cx, 54, 18, cx, 54, 290);
    glow.addColorStop(0, 'rgba(2, 16, 34, 0.68)');
    glow.addColorStop(0.7, 'rgba(2, 16, 34, 0.28)');
    glow.addColorStop(1, 'rgba(2, 16, 34, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 300, 0, 600, 118);

    // Heraldic Croatian checkered gold shields flanking logo
    this._drawCheckerShield(ctx, cx - 242, 52, 26);
    this._drawCheckerShield(ctx, cx + 242, 52, 26);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // Extruded 3D Arcade Typography: BIG BASS HNL
    const titleX = cx - 42;
    const titleY = 44;
    ctx.font = '900 48px "Arial Black", "Impact", system-ui, sans-serif';

    // Deep 3D drop extrusion
    ctx.fillStyle = '#031224';
    ctx.strokeStyle = '#031224';
    ctx.lineWidth = 14;
    ctx.strokeText(t.title, titleX, titleY + 5);
    ctx.fillText(t.title, titleX, titleY + 5);

    // Outer metallic gold bevel outline
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 11;
    ctx.strokeText(t.title, titleX, titleY);

    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 4.5;
    ctx.strokeText(t.title, titleX, titleY);

    // Rich sunlit gold-to-crimson fill
    const titleGrad = ctx.createLinearGradient(titleX, 16, titleX, 72);
    titleGrad.addColorStop(0, '#FFFBEB');
    titleGrad.addColorStop(0.28, '#FEF08A');
    titleGrad.addColorStop(0.62, '#F59E0B');
    titleGrad.addColorStop(0.86, '#EA580C');
    titleGrad.addColorStop(1, '#B91C1C');
    ctx.fillStyle = titleGrad;
    ctx.fillText(t.title, titleX, titleY);

    // Embossed crimson-gold "1000" medallion burst
    ctx.save();
    ctx.translate(cx + 168, 44);
    ctx.rotate(-0.07);
    const pulse = 1 + Math.sin(this.time * 3.5) * 0.03;
    ctx.scale(pulse, pulse);

    // Glossy badge backing
    const bg1000 = ctx.createLinearGradient(-46, -22, 46, 22);
    bg1000.addColorStop(0, '#DC2626');
    bg1000.addColorStop(1, '#7F1D1D');
    ctx.fillStyle = bg1000;
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.8;
    ctx.shadowColor = 'rgba(250, 204, 21, 0.55)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.roundRect(-52, -22, 104, 44, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    ctx.font = '900 32px "Arial Black", "Impact", system-ui, sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#450A0A';
    ctx.strokeText('1000', 0, 2);
    const kGrad = ctx.createLinearGradient(0, -16, 0, 18);
    kGrad.addColorStop(0, '#FFFFFF');
    kGrad.addColorStop(0.45, '#FEF08A');
    kGrad.addColorStop(1, '#F59E0B');
    ctx.fillStyle = kGrad;
    ctx.fillText('1000', 0, 2);
    ctx.restore();

    // Luxury frosted subtitle pill
    const ribW = 378;
    const ribH = 26;
    const ribX = cx - ribW / 2;
    const ribY = 76;
    const ribGrad = ctx.createLinearGradient(ribX, ribY, ribX, ribY + ribH);
    ribGrad.addColorStop(0, 'rgba(6, 28, 52, 0.94)');
    ribGrad.addColorStop(1, 'rgba(2, 12, 26, 0.96)');
    ctx.fillStyle = ribGrad;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(ribX, ribY, ribW, ribH, 13);
    ctx.fill();
    ctx.stroke();
    this._drawGlassSheen(ctx, ribX, ribY, ribW, ribH, 13, 5.2, 1.0);

    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText('SUPERSPORT HNL  •  MARKO LIVAJA #10 FISHERMAN', cx, ribY + 13.5);
    ctx.restore();
  }

  _drawCheckerShield(ctx, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.85, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.72, cy + r * 0.35);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.72, cy + r * 0.35);
    ctx.lineTo(cx - r * 0.85, cy - r * 0.65);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    const sq = r * 0.44;
    for (let row = -3; row <= 3; row++) {
      for (let col = -3; col <= 3; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#DC2626' : '#FFFFFF';
        ctx.fillRect(cx + col * sq, cy + row * sq, sq, sq);
      }
    }
    ctx.restore();
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();
  }

  // ---- FREE SPINS 12-WILD PROGRESSIVE RETRIGGER METER (exact Big Bass mechanic!) ----
  _drawRetriggerTrail(ctx, st, t) {
    const fs = st.freeSpins;
    const bx = this.reelArea.x - 4;
    const by = 10;
    const bw = this.reelArea.w + 8;
    const bh = 96;

    ctx.save();
    // Main glass bar
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    if (fs.isSuper) {
      bg.addColorStop(0, 'rgba(124, 25, 18, 0.92)');
      bg.addColorStop(1, 'rgba(42, 8, 22, 0.94)');
    } else {
      bg.addColorStop(0, 'rgba(7, 42, 74, 0.92)');
      bg.addColorStop(1, 'rgba(3, 20, 42, 0.94)');
    }
    ctx.fillStyle = bg;
    ctx.strokeStyle = fs.isSuper ? '#F97316' : '#FACC15';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 16);
    ctx.fill();
    ctx.stroke();

    // Left badge: Free Spins Remaining & Active Multiplier
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.roundRect(bx + 12, by + 10, 152, bh - 20, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = fs.isSuper ? '#FDBA74' : '#7DD3FC';
    ctx.fillText(fs.isSuper ? t.superFreeSpins : t.freeSpins, bx + 88, by + 26);

    ctx.font = '900 32px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(String(fs.spinsRemainingInBatch), bx + 62, by + 62);

    // Active Multiplier Pill
    const activeMult = LEVEL_MULTIPLIERS[fs.batchLevel];
    ctx.fillStyle = activeMult >= 10 ? '#DC2626' : activeMult >= 3 ? '#9333EA' : activeMult >= 2 ? '#16A34A' : '#0284C7';
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx + 98, by + 44, 58, 34, 9);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 18px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(`${activeMult}x`, bx + 127, by + 61);

    // Center: 12 Wild Collection Slots grouped into 3 Retrigger Milestones (4 -> 2x, 8 -> 3x, 12 -> 10x)
    const trailX = bx + 178;
    const trailW = 486;
    const collected = Math.min(12, fs.wildsCollected);

    // Top label
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.textAlign = 'left';
    ctx.fillText(`LIVAJA WILD TRAIL (${collected}/12)`, trailX + 4, by + 20);

    const groupW = trailW / 3;
    const milestoneLabels = ['+10 FS  2x', '+10 FS  3x', '+10 FS  10x'];
    const milestoneColors = ['#22C55E', '#A855F7', '#EF4444'];

    for (let g = 0; g < 3; g++) {
      const gx = trailX + g * groupW;
      const reached = fs.retriggersEarned > g;
      const isCurrentBatch = fs.batchLevel === g + 1;

      // Group bracket box
      ctx.fillStyle = reached ? 'rgba(250, 204, 21, 0.16)' : 'rgba(255, 255, 255, 0.05)';
      ctx.strokeStyle = isCurrentBatch ? '#FEF08A' : reached ? milestoneColors[g] : 'rgba(148, 163, 184, 0.3)';
      ctx.lineWidth = isCurrentBatch ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(gx + 3, by + 31, groupW - 6, 56, 10);
      ctx.fill();
      ctx.stroke();

      // 4 mini wild portraits in this group
      for (let s = 0; s < 4; s++) {
        const slotIdx = g * 4 + s;
        const filled = slotIdx < collected;
        const sx = gx + 10 + s * 36;
        const sy = by + 37;
        const sw = 31;
        const sh = 28;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 6);
        if (filled && this.sprites.images.wild) {
          ctx.clip();
          ctx.drawImage(this.sprites.images.wild, sx, sy, sw, sh);
        } else {
          ctx.fillStyle = filled ? '#FACC15' : 'rgba(15, 23, 42, 0.72)';
          ctx.fill();
        }
        ctx.restore();

        ctx.strokeStyle = filled ? '#FEF08A' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = filled ? 2 : 1.2;
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 6);
        ctx.stroke();

        if (!filled) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
          ctx.font = '800 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('#10', sx + sw / 2, sy + sh / 2 + 1);
        }
      }

      // Milestone badge underneath the 4 slots
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = reached ? '#FEF08A' : '#CBD5E1';
      ctx.fillText(milestoneLabels[g], gx + groupW / 2, by + 76);
    }

    // Right badge: Bonus Total Win
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.roundRect(bx + bw - 158, by + 10, 146, bh - 20, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = '#86EFAC';
    ctx.fillText(t.totalWin, bx + bw - 85, by + 28);

    ctx.font = '900 22px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(formatMoney(fs.totalWin, st.currency), bx + bw - 85, by + 61);

    ctx.restore();
  }

  // ---- LEFT PANEL: LUXURY 3D BEVELED FEATURE PLAQUES ----
  _drawLeftFeaturePanel(ctx, st, t) {
    const busy = st.isSpinning || (st.freeSpins && st.freeSpins.active) || !!st.modal;
    const buyDisabled = busy || st.anteBet;
    const anteDisabled = busy;

    // 1. BUY FREE SPINS (100x)
    this._drawFeatureCard(ctx, {
      id: 'buy_fs',
      x: 18,
      y: 130,
      w: 206,
      h: 136,
      title: t.buyFs,
      subtitle: '100x • 3–5 SCATTERS',
      price: formatMoney(st.baseBet * BUY_FS_MULTIPLIER, st.currency),
      gradTop: '#16A34A',
      gradMid: '#15803D',
      gradBot: '#052E16',
      border: '#86EFAC',
      accent: '#4ADE80',
      disabled: buyDisabled,
      badge: 'LIVAJA SCATTER',
      iconType: 'scatter',
      sheenOffset: 0.4,
    });

    // 2. BUY SUPER FREE SPINS (450x)
    this._drawFeatureCard(ctx, {
      id: 'buy_super_fs',
      x: 18,
      y: 278,
      w: 206,
      h: 142,
      title: t.buySuperFs,
      subtitle: t.superTag,
      price: formatMoney(st.baseBet * BUY_SUPER_FS_MULTIPLIER, st.currency),
      gradTop: '#EA580C',
      gradMid: '#B91C1C',
      gradBot: '#450A0A',
      border: '#FEF08A',
      accent: '#FACC15',
      disabled: buyDisabled,
      badge: '450x • 1000x BOOST',
      iconType: 'fishGold',
      pulse: !buyDisabled,
      sheenOffset: 2.0,
    });

    // 3. ANTE BET (+50% stake, 2x Bonus Chance)
    const anteX = 18;
    const anteY = 432;
    const anteW = 206;
    const anteH = 138;
    const isHover = this.hoverId === 'toggle_ante' && !anteDisabled;
    const isPressed = this.pressedId === 'toggle_ante' && !anteDisabled;

    ctx.save();
    if (anteDisabled) ctx.globalAlpha = 0.5;
    if (isPressed) {
      ctx.translate(0, 2);
    } else if (isHover) {
      ctx.translate(anteX + anteW / 2, anteY + anteH / 2);
      ctx.scale(1.02, 1.02);
      ctx.translate(-(anteX + anteW / 2), -(anteY + anteH / 2));
    }

    // Card depth shadow + metallic gradient body
    ctx.shadowColor = st.anteBet ? 'rgba(37, 99, 235, 0.55)' : 'rgba(2, 8, 20, 0.65)';
    ctx.shadowBlur = st.anteBet ? 20 : 14;
    ctx.shadowOffsetY = 5;
    const ag = ctx.createLinearGradient(anteX, anteY, anteX, anteY + anteH);
    if (st.anteBet) {
      ag.addColorStop(0, '#2563EB');
      ag.addColorStop(0.55, '#1D4ED8');
      ag.addColorStop(1, '#172554');
    } else {
      ag.addColorStop(0, '#102C4A');
      ag.addColorStop(0.55, '#091E36');
      ag.addColorStop(1, '#04101F');
    }
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.roundRect(anteX, anteY, anteW, anteH, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Upper glass specular curve
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.roundRect(anteX + 5, anteY + 5, anteW - 10, 46, 12);
    ctx.fill();

    // Outer metallic rim & inner hairline
    ctx.strokeStyle = st.anteBet ? '#FACC15' : isHover ? '#BAE6FD' : 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = st.anteBet ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(anteX, anteY, anteW, anteH, 16);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(anteX + 4, anteY + 4, anteW - 8, anteH - 8, 12);
    ctx.stroke();

    if (st.anteBet) {
      this._drawGlassSheen(ctx, anteX, anteY, anteW, anteH, 16, 3.6, 0.8);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(t.anteBet, anteX + anteW / 2, anteY + 25);

    ctx.font = '800 10.5px system-ui, sans-serif';
    ctx.fillStyle = st.anteBet ? '#FEF08A' : '#7DD3FC';
    ctx.fillText(t.anteDesc, anteX + anteW / 2, anteY + 45);

    // Recessed price plate
    ctx.fillStyle = 'rgba(2, 10, 22, 0.62)';
    ctx.strokeStyle = st.anteBet ? 'rgba(250, 204, 21, 0.65)' : 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(anteX + 20, anteY + 58, anteW - 40, 32, 9);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 20px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(formatMoney(st.baseBet * ANTE_BET_MULTIPLIER, st.currency), anteX + anteW / 2, anteY + 74.5);

    // Sleek glossy toggle switch
    const swX = anteX + anteW / 2 - 46;
    const swY = anteY + 100;
    const swW = 92;
    const swH = 26;
    const swGrad = ctx.createLinearGradient(swX, swY, swX, swY + swH);
    if (st.anteBet) {
      swGrad.addColorStop(0, '#4ADE80');
      swGrad.addColorStop(1, '#15803D');
    } else {
      swGrad.addColorStop(0, '#334155');
      swGrad.addColorStop(1, '#1E293B');
    }
    ctx.fillStyle = swGrad;
    ctx.strokeStyle = st.anteBet ? '#FEF08A' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(swX, swY, swW, swH, 13);
    ctx.fill();
    ctx.stroke();

    const knobX = st.anteBet ? swX + swW - 14 : swX + 14;
    const kg = ctx.createRadialGradient(knobX - 2, swY + 10, 2, knobX, swY + 13, 10);
    kg.addColorStop(0, '#FFFFFF');
    kg.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(knobX, swY + 13, 9.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 11px system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(st.anteBet ? 'ACTIVE' : 'OFF', st.anteBet ? swX + 34 : swX + 56, swY + 13.5);
    ctx.restore();

    this.hitboxes.push({
      id: 'toggle_ante',
      x: anteX,
      y: anteY,
      w: anteW,
      h: anteH,
      disabled: anteDisabled,
    });
  }

  _drawFeatureCard(ctx, cfg) {
    const {
      id, x, y, w, h, title, subtitle, price,
      gradTop, gradMid, gradBot, border, disabled, badge, iconType, pulse, sheenOffset = 0,
    } = cfg;
    const isHover = this.hoverId === id && !disabled;
    const isPressed = this.pressedId === id && !disabled;

    ctx.save();
    if (disabled) ctx.globalAlpha = 0.42;
    if (isPressed) {
      ctx.translate(0, 2);
    } else if (isHover) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.scale(1.025, 1.025);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }

    // 3D beveled plaque gradient + shadow
    ctx.shadowColor = isHover ? border : 'rgba(2, 8, 20, 0.65)';
    ctx.shadowBlur = isHover ? 20 : 14;
    ctx.shadowOffsetY = 5;
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, gradTop);
    g.addColorStop(0.55, gradMid || gradTop);
    g.addColorStop(1, gradBot);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Upper domed glass highlight
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(x + 5, y + 5, w - 10, h * 0.36, 12);
    ctx.fill();

    // Outer gleaming gold/color rim + inner bevel hairline
    ctx.strokeStyle = isHover ? '#FFFFFF' : border;
    ctx.lineWidth = pulse ? 2.4 + Math.sin(this.time * 4) * 0.9 : 2.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 12);
    ctx.stroke();

    if (!disabled) {
      this._drawGlassSheen(ctx, x, y, w, h, 16, 4.4, sheenOffset);
    }

    // Miniature painted hero emblem tucked cleanly in upper-left of plaque!
    const miniImg =
      iconType === 'scatter'
        ? this.sprites.images.scatterKeyed || this.sprites.images.scatter
        : iconType === 'fishGold'
          ? this.sprites.images.painted.FISH_5 || this.sprites.cache.get('FISH_5')
          : null;

    const big = h >= 175;

    if (badge) {
      const bh = big ? 26 : 20;
      const by = y + (big ? 13 : 10);
      ctx.fillStyle = 'rgba(2, 10, 22, 0.52)';
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x + 16, by, w - 32, bh, bh / 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `800 ${big ? 12 : 9.5}px system-ui, sans-serif`;
      ctx.fillStyle = '#FEF08A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, x + w / 2, by + bh / 2 + 0.5);
    }

    if (big) {
      const iconS = 84;
      const textCenterX = miniImg ? x + w / 2 + 34 : x + w / 2;
      if (miniImg) {
        ctx.drawImage(miniImg, x + 22, y + 48, iconS, iconS);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 23px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(title, textCenterX, y + 76, miniImg ? w - 134 : w - 32);

      ctx.font = '700 13.5px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText(subtitle, textCenterX, y + 106, miniImg ? w - 134 : w - 32);

      // Large luxury metallic price plate for thumb readability
      const prH = 46;
      const prY = y + h - prH - 14;
      ctx.fillStyle = 'rgba(2, 10, 22, 0.72)';
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x + 18, prY, w - 36, prH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 27px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FEF08A';
      ctx.fillText(price, x + w / 2, prY + prH / 2 + 1, w - 48);
    } else {
      const textCenterX = miniImg ? x + w / 2 + 16 : x + w / 2;
      if (miniImg) {
        ctx.drawImage(miniImg, x + 8, y + 32, 46, 46);
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 14.5px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(title, textCenterX, y + 50, miniImg ? w - 62 : w - 20);

      ctx.font = '700 10.5px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(subtitle, textCenterX, y + 69, miniImg ? w - 62 : w - 20);

      // Recessed luxury metallic price plate
      const prY = y + h - 44;
      ctx.fillStyle = 'rgba(2, 10, 22, 0.68)';
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(x + 14, prY, w - 28, 33, 10);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 19px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FEF08A';
      ctx.fillText(price, x + w / 2, prY + 17, w - 38);
    }
    ctx.restore();

    this.hitboxes.push({ id, x, y, w, h, disabled });
  }

  // ---- RIGHT PANEL: LUXURY HNL MATCHDAY & SESSION FEED ----
  _drawRightInfoPanel(ctx, st, t) {
    const px = 1092;
    const py = 130;
    const pw = 170;
    const ph = 440;

    ctx.save();
    // Frosted luxury navy-glass card with gold trim
    ctx.shadowColor = 'rgba(2, 8, 20, 0.6)';
    ctx.shadowBlur = 16;
    const bg = ctx.createLinearGradient(px, py, px, py + ph);
    bg.addColorStop(0, 'rgba(7, 29, 54, 0.88)');
    bg.addColorStop(1, 'rgba(3, 14, 28, 0.92)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 16);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Inner subtle hairline
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(px + 4, py + 4, pw - 8, ph - 8, 12);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Croatian crimson-gold broadcast ribbon header
    const hdrGrad = ctx.createLinearGradient(px + 10, py + 10, px + pw - 10, py + 40);
    hdrGrad.addColorStop(0, '#DC2626');
    hdrGrad.addColorStop(1, '#991B1B');
    ctx.fillStyle = hdrGrad;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(px + 10, py + 10, pw - 20, 30, 9);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 11.5px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('HNL MATCHDAY', px + pw / 2, py + 25.5);

    // Embossed 20,000x MAX WIN Golden Plaque
    const mwGrad = ctx.createLinearGradient(px + 10, py + 50, px + 10, py + 114);
    mwGrad.addColorStop(0, 'rgba(250, 204, 21, 0.22)');
    mwGrad.addColorStop(1, 'rgba(180, 83, 9, 0.14)');
    ctx.fillStyle = mwGrad;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(px + 10, py + 50, pw - 20, 64, 11);
    ctx.fill();
    ctx.stroke();
    this._drawGlassSheen(ctx, px + 10, py + 50, pw - 20, 64, 11, 5.5, 3.0);

    ctx.font = '800 9.5px system-ui, sans-serif';
    ctx.fillStyle = '#FDE047';
    ctx.fillText('MAX WIN CAP', px + pw / 2, py + 66);
    ctx.font = '900 24px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('20,000x', px + pw / 2, py + 93);

    // Spec rows inside crisp micro-pills
    const rows = [
      ['THEOR. RTP', '96.51%'],
      ['PAYLINES', '10 FIXED'],
      ['TOP FISH', '1,000x'],
      ['SCATTER', 'LIVAJA #10'],
    ];
    let ry = py + 132;
    for (const [k, v] of rows) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.roundRect(px + 10, ry - 10, pw - 20, 21, 6);
      ctx.fill();
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.fillText(k, px + 16, ry + 0.5);
      ctx.font = '900 10.5px system-ui, sans-serif';
      ctx.fillStyle = '#E0F2FE';
      ctx.textAlign = 'right';
      ctx.fillText(v, px + pw - 16, ry + 0.5);
      ry += 25;
    }

    // Recent Catches header
    ctx.textAlign = 'center';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillStyle = '#7DD3FC';
    ctx.fillText('RECENT CATCHES', px + pw / 2, py + 245);

    if (st.recentWins.length === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px + 12, py + 260, pw - 24, 96, 10);
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText('Cast your line', px + pw / 2, py + 298);
      ctx.fillText('to land a catch!', px + pw / 2, py + 316);
    } else {
      let wy = py + 270;
      for (const item of st.recentWins.slice(0, 4)) {
        ctx.fillStyle = item.isBonus ? 'rgba(234, 88, 12, 0.28)' : 'rgba(15, 42, 74, 0.72)';
        ctx.strokeStyle = item.isBonus ? 'rgba(251, 146, 60, 0.55)' : 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(px + 10, wy - 12, pw - 20, 25, 7);
        ctx.fill();
        ctx.stroke();

        ctx.font = '800 10.5px system-ui, sans-serif';
        ctx.fillStyle = item.isBonus ? '#FDBA74' : '#86EFAC';
        ctx.textAlign = 'left';
        ctx.fillText(item.label, px + 16, wy + 1);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#FEF9C3';
        ctx.fillText(formatMoney(item.amount, st.currency), px + pw - 16, wy + 1);
        wy += 29;
      }
    }

    // Polished Demo Reload Button
    const btnX = px + 12;
    const btnY = py + ph - 48;
    const btnW = pw - 24;
    const btnH = 36;
    const lowBal = st.balance < st.baseBet * 2;
    const hoverTop = this.hoverId === 'top_up' && !st.modal;
    const pressTop = this.pressedId === 'top_up' && !st.modal;

    ctx.save();
    if (pressTop) ctx.translate(0, 1.5);
    const tg = ctx.createLinearGradient(btnX, btnY, btnX, btnY + btnH);
    if (lowBal) {
      tg.addColorStop(0, '#22C55E');
      tg.addColorStop(1, '#15803D');
    } else if (hoverTop) {
      tg.addColorStop(0, '#1D4ED8');
      tg.addColorStop(1, '#1E3A8A');
    } else {
      tg.addColorStop(0, '#0F2F52');
      tg.addColorStop(1, '#071B33');
    }
    ctx.fillStyle = tg;
    ctx.strokeStyle = lowBal ? '#FEF08A' : hoverTop ? '#FEF08A' : 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = lowBal ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.roundRect(btnX, btnY, btnW, btnH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(t.topUp, btnX + btnW / 2, btnY + btnH / 2 + 1);
    ctx.restore();

    this.hitboxes.push({
      id: 'top_up',
      x: btnX,
      y: btnY,
      w: btnW,
      h: btnH,
      disabled: !!st.modal,
    });

    ctx.restore();
  }

  // ---- MAIN 5x3 LUXURY BEVELED REEL CABINET ----
  _drawReelCabinet(ctx, st) {
    const { x, y, w, h, colW, rowH } = this.reelArea;
    const isFS = !!(st.freeSpins && st.freeSpins.active);

    ctx.save();
    // Outer chamfered antique-gold / molten-crimson luxury bezel
    const bezelGrad = ctx.createLinearGradient(x - 14, y - 14, x + w + 14, y + h + 14);
    if (isFS && st.freeSpins.isSuper) {
      bezelGrad.addColorStop(0, '#FEF9C3');
      bezelGrad.addColorStop(0.25, '#F97316');
      bezelGrad.addColorStop(0.65, '#B91C1C');
      bezelGrad.addColorStop(1, '#450A0A');
    } else if (isFS) {
      bezelGrad.addColorStop(0, '#FEF9C3');
      bezelGrad.addColorStop(0.3, '#FACC15');
      bezelGrad.addColorStop(0.7, '#0284C7');
      bezelGrad.addColorStop(1, '#0C4A6E');
    } else {
      bezelGrad.addColorStop(0, '#FEF9C3');
      bezelGrad.addColorStop(0.28, '#FACC15');
      bezelGrad.addColorStop(0.68, '#B45309');
      bezelGrad.addColorStop(1, '#451A03');
    }
    ctx.fillStyle = bezelGrad;
    ctx.shadowColor = isFS && st.freeSpins.isSuper ? 'rgba(234, 88, 12, 0.45)' : 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.roundRect(x - 12, y - 12, w + 24, h + 24, 22);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Dark recessed inner bronze channel for authentic 3D cabinet depth
    ctx.fillStyle = '#071629';
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 5, w + 10, h + 10, 16);
    ctx.fill();

    // Sculpted gold corner rivets on outer frame
    this._drawCornerRivets(ctx, x - 12, y - 12, w + 24, h + 24, 9, 3.2);

    // Subtle illuminated 1..10 Payline Gems mounted on left & right cabinet rails
    const activeWinLines = new Set();
    if (!st.isSpinning && st.lineWins && st.lineWins.length > 0) {
      for (const lw of st.lineWins) activeWinLines.add(lw.lineIndex);
    }
    const leftLines = [1, 3, 0, 4, 2];  // 0-indexed: lines 2, 4, 1, 5, 3
    const rightLines = [6, 8, 9, 7, 5]; // 0-indexed: lines 7, 9, 10, 8, 6
    const pinW = this.isMobile ? 20 : 16;
    const pinH = this.isMobile ? 22 : 18;
    const pinOffset = this.isMobile ? 13 : 10;
    const drawPin = (px, py, lineIdx) => {
      const lit = activeWinLines.has(lineIdx);
      const col = PAYLINE_COLORS[lineIdx % PAYLINE_COLORS.length];
      ctx.save();
      ctx.fillStyle = lit ? col : '#0B223B';
      ctx.strokeStyle = lit ? '#FFFFFF' : 'rgba(250, 204, 21, 0.68)';
      ctx.lineWidth = lit ? 2.2 : 1.2;
      if (lit) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 12;
      }
      ctx.beginPath();
      ctx.roundRect(px - pinW / 2, py - pinH / 2, pinW, pinH, 6);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.font = `900 ${this.isMobile ? 11 : 9}px system-ui, sans-serif`;
      ctx.fillStyle = lit ? '#020617' : '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(lineIdx + 1), px, py + 0.5);
      ctx.restore();
    };
    for (let i = 0; i < 5; i++) {
      const py = y + 48 + i * ((h - 96) / 4);
      drawPin(x - pinOffset, py, leftLines[i]);
      drawPin(x + w + pinOffset, py, rightLines[i]);
    }

    // Inner underwater reel glass backdrop
    const glassGrad = ctx.createLinearGradient(x, y, x, y + h);
    glassGrad.addColorStop(0, 'rgba(3, 25, 48, 0.88)');
    glassGrad.addColorStop(0.5, 'rgba(4, 34, 62, 0.80)');
    glassGrad.addColorStop(1, 'rgba(2, 15, 32, 0.91)');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 13);
    ctx.fill();

    // Clip to reel glass interior
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 13);
    ctx.clip();

    // Subtle vertical column shading + scatter anticipation glow
    for (let c = 0; c < COLS; c++) {
      const cx = x + c * colW;
      if (c % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
        ctx.fillRect(cx, y, colW, h);
      }

      // Fiery anticipation aura when 2 scatters have landed!
      if (this.reels[c].anticipate && this.reels[c].state === 'spinning') {
        const pulse = 0.25 + 0.18 * Math.sin(this.time * 16);
        const ag = ctx.createLinearGradient(cx, y, cx + colW, y);
        ag.addColorStop(0, `rgba(251, 146, 60, ${pulse * 1.4})`);
        ag.addColorStop(0.5, `rgba(254, 240, 138, ${pulse * 0.6})`);
        ag.addColorStop(1, `rgba(251, 146, 60, ${pulse * 1.4})`);
        ctx.fillStyle = ag;
        ctx.fillRect(cx, y, colW, h);

        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4;
        ctx.strokeRect(cx + 2, y + 2, colW - 4, h - 4);
      }
    }

    // Build set of highlighted win cells when displaying payline cycle
    const winCellKeys = new Set();
    let hasActiveCycle = false;
    if (!st.isSpinning && st.lineWins && st.lineWins.length > 0) {
      hasActiveCycle = true;
      const showAll = this.paylineCycleT < 1.1;
      if (showAll) {
        for (const lw of st.lineWins) {
          for (const p of lw.positions) winCellKeys.add(`${p.row},${p.col}`);
        }
      } else {
        const idx = Math.floor((this.paylineCycleT - 1.1) / 1.35) % st.lineWins.length;
        for (const p of st.lineWins[idx].positions) winCellKeys.add(`${p.row},${p.col}`);
      }
    }

    // Draw each of the 5 reels!
    const stripPool = isFS ? FS_REEL_STRIPS : BASE_REEL_STRIPS;

    for (let c = 0; c < COLS; c++) {
      const reel = this.reels[c];
      const rx = x + c * colW;

      // Vertical displacement for nudge/hook/bounce
      let colShiftY = 0;
      if (reel.state === 'stopping') {
        const b = easeOutBack(reel.bounceT);
        colShiftY = (1 - b) * -28;
      } else if (reel.state === 'nudging') {
        colShiftY = easeInOutQuad(reel.nudgeProgress) * rowH;
      } else if (reel.state === 'hooking') {
        colShiftY = -easeOutCubic(reel.hookProgress) * rowH;
      }

      if (reel.state === 'spinning') {
        // Scrolling strip symbols with speed blur feel
        const strip = stripPool[c];
        for (let r = -1; r <= ROWS; r++) {
          const symIdx = ((reel.stripPos - r) % strip.length + strip.length) % strip.length;
          const symId = strip[symIdx];
          const fakeCell = { symbol: symId, moneyValue: symId === 'FISH' ? 5 : null };
          const cy = y + r * rowH + reel.offsetY;
          ctx.save();
          ctx.globalAlpha = 0.88;
          this.sprites.drawSymbol(ctx, fakeCell, rx, cy, colW, rowH, {
            baseBet: st.baseBet,
            currency: st.currency,
            time: this.time,
          });
          ctx.restore();
        }
      } else {
        // Render landed 3-row symbols from st.grid
        const focus = this.collectionFocus;
        for (let r = 0; r < ROWS; r++) {
          const cell = st.grid[r][c];
          if (!cell) continue;
          const key = `${r},${c}`;
          const isWinCell = winCellKeys.has(key);
          const isScatterOrWild = cell.symbol === 'SCATTER' || cell.symbol === 'WILD';

          let dim = false;
          let highlight = isWinCell ? 1.0 : isScatterOrWild && !st.isSpinning ? 0.55 : 0;
          let collectState = null;

          if (focus) {
            if (cell.symbol === 'FISH') {
              if (focus.reelingFishKey === key) {
                collectState = 'reeling';
                highlight = 0.8;
              } else if (focus.activeFishKey === key) {
                collectState = 'active';
                highlight = 1.1;
              } else if (focus.collectedFishKeys && focus.collectedFishKeys.has(key)) {
                collectState = 'collected';
              } else if (focus.allFishKeys && focus.allFishKeys.has(key)) {
                collectState = 'queued';
              }
            } else if (focus.wildKey === key) {
              highlight = 1.0 + (focus.wildBounce || 0) * 1.6;
            } else {
              // Strongly dim unrelated symbols so Money Fish & Livaja WILD take center stage!
              dim = 0.24;
            }
          } else {
            dim = hasActiveCycle && !isWinCell && !isScatterOrWild ? 0.42 : false;
          }

          // Spinning golden sunburst halo right behind active Marko Livaja WILD during collection!
          if (focus && focus.wildKey === key) {
            const wcx = rx + colW / 2;
            const wcy = y + r * rowH + colShiftY + rowH / 2;
            ctx.save();
            ctx.translate(wcx, wcy);
            ctx.rotate(this.time * 1.4);
            const rays = 12;
            const rayLen = 84 + (focus.wildBounce || 0) * 28;
            for (let i = 0; i < rays; i++) {
              ctx.rotate((Math.PI * 2) / rays);
              ctx.fillStyle = `rgba(254, 240, 138, ${0.18 + (focus.wildBounce || 0) * 0.28})`;
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.lineTo(-10, -rayLen);
              ctx.lineTo(10, -rayLen);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }

          // Elastic celebratory squash-and-stretch on Livaja WILD on each fish catch slam!
          ctx.save();
          if (focus && focus.wildKey === key && focus.wildBounce > 0) {
            const wcx = rx + colW / 2;
            const wcy = y + r * rowH + colShiftY + rowH / 2;
            const b = focus.wildBounce;
            const sx = 1 + Math.sin(b * Math.PI) * 0.16;
            const sy = 1 + Math.sin(b * Math.PI) * 0.14;
            ctx.translate(wcx, wcy);
            ctx.scale(sx, sy);
            ctx.translate(-wcx, -wcy);
          }

          this.sprites.drawSymbol(ctx, cell, rx, y + r * rowH + colShiftY, colW, rowH, {
            baseBet: st.baseBet,
            currency: st.currency,
            time: this.time,
            highlight,
            dim,
            inFreeSpins: isFS,
            collectState,
          });
          ctx.restore();
        }
      }
    }

    // Signature Big Bass vertical rising bubble dividers between reels!
    for (let d = 1; d < COLS; d++) {
      const dx = x + d * colW;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(dx, y);
      ctx.lineTo(dx, y + h);
      ctx.stroke();
    }
    for (const b of this.reelDividerBubbles) {
      const bx = x + b.divider * colW + b.dx + Math.sin(this.time * 3 + b.phase) * 2.5;
      const by = y + b.y;
      ctx.fillStyle = 'rgba(224, 242, 254, 0.32)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore(); // end reel glass clip

    // Crisp inner gold trim line
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 13);
    ctx.stroke();
    ctx.restore();
  }

  _drawPaylineHighlights(ctx, st) {
    if (st.isSpinning || !st.lineWins || st.lineWins.length === 0) return;

    const showAll = this.paylineCycleT < 1.1;
    const winsToShow = showAll
      ? st.lineWins
      : [st.lineWins[Math.floor((this.paylineCycleT - 1.1) / 1.35) % st.lineWins.length]];

    ctx.save();
    for (const lw of winsToShow) {
      const color = PAYLINE_COLORS[lw.lineIndex % PAYLINE_COLORS.length];
      const pattern = PAYLINES[lw.lineIndex];

      // Draw high-contrast glowing connecting payline beam across all 5 reels (extra bold on mobile!)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const tracePath = () => {
        ctx.beginPath();
        for (let c = 0; c < COLS; c++) {
          const pt = this.cellCenter(pattern[c], c);
          if (c === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
      };

      // 1. Dark contrast backing stroke so payline pops clearly over bright symbols on phone screens
      ctx.strokeStyle = 'rgba(2, 10, 22, 0.84)';
      ctx.lineWidth = this.isMobile ? (showAll ? 12 : 16) : (showAll ? 8 : 11);
      tracePath();
      ctx.stroke();

      // 2. Vibrant glowing colored payline beam
      ctx.strokeStyle = color;
      ctx.lineWidth = this.isMobile ? (showAll ? 6.5 : 9.5) : (showAll ? 4.5 : 6.5);
      ctx.shadowColor = color;
      ctx.shadowBlur = this.isMobile ? 20 : 16;
      tracePath();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 3. Bright luminous inner filament on solo line cycle
      if (!showAll) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = this.isMobile ? 2.6 : 1.8;
        tracePath();
        ctx.stroke();
      }

      // Glowing corner boxes around each winning symbol
      for (const pos of lw.positions) {
        const cx = this.reelArea.x + pos.col * this.reelArea.colW;
        const cy = this.reelArea.y + pos.row * this.reelArea.rowH;
        const inset = this.isMobile ? 5 : 6;
        ctx.strokeStyle = 'rgba(2, 10, 22, 0.72)';
        ctx.lineWidth = this.isMobile ? 8.5 : 6.5;
        ctx.beginPath();
        ctx.roundRect(cx + inset, cy + inset, this.reelArea.colW - inset * 2, this.reelArea.rowH - inset * 2, 13);
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = this.isMobile ? 5 : 4;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.restore();

      // Single-line win amount callout pill when cycling individually (clamped inside reel bounds)
      if (!showAll) {
        const midPos = lw.positions[Math.floor(lw.positions.length / 2)];
        const pt = this.cellCenter(midPos.row, midPos.col);
        const label = `LINE ${lw.lineIndex + 1} • ${formatMoney(lw.amount, st.currency)}`;
        ctx.font = `900 ${this.isMobile ? 20 : 16}px "Arial Black", system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + (this.isMobile ? 34 : 26);
        const pillH = this.isMobile ? 44 : 36;
        const clampedX = Math.max(
          this.reelArea.x + tw / 2 + 8,
          Math.min(this.reelArea.x + this.reelArea.w - tw / 2 - 8, pt.x)
        );
        ctx.fillStyle = 'rgba(2, 16, 32, 0.94)';
        ctx.strokeStyle = color;
        ctx.lineWidth = this.isMobile ? 3.2 : 2.6;
        ctx.beginPath();
        ctx.roundRect(clampedX - tw / 2, pt.y - pillH / 2, tw, pillH, pillH / 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, clampedX, pt.y + 1);
      }
    }
    ctx.restore();
  }

  _drawCollectionBeams(ctx) {
    // 1. Live Catch Tally Badge pinned cleanly atop the active Marko Livaja WILD!
    const focus = this.collectionFocus;
    if (focus && focus.wildPt && focus.wildTally > 0 && this.state) {
      const tx = focus.wildPt.x;
      const ty = focus.wildPt.y - 68;
      const pop = 1 + (focus.wildTallyPop || 0) * 0.24;
      const label = formatMoney(focus.wildTally, this.state.currency);

      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(pop, pop);
      ctx.font = '900 22px "Arial Black", system-ui, sans-serif';
      const tw = Math.max(108, ctx.measureText(label).width + 32);
      const th = 36;

      const bg = ctx.createLinearGradient(0, -th / 2, 0, th / 2);
      bg.addColorStop(0, '#FEF9C3');
      bg.addColorStop(0.45, '#FACC15');
      bg.addColorStop(1, '#B45309');
      ctx.fillStyle = bg;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -th / 2, tw, th, 18);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#451A03';
      ctx.strokeText(label, 0, 1);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, 0, 1);
      ctx.restore();
    }

    // 2. 3-Stage Animated Fish Catch (Cast Line & Hook -> Leaping Hooked Fish -> Wild Slam!)
    const ca = this.catchAnim;
    if (!ca) return;

    const p = Math.min(1, ca.elapsed / ca.duration);
    ctx.save();

    if (p < 0.24) {
      // STAGE 1: Fishing line & gleaming golden J-hook whip OUT from Livaja WILD to the Fish!
      const cp = easeOutCubic(p / 0.24);
      // Sample curve from toPt (Wild) -> midPt -> fromPt (Fish) up to cp
      const tipX = (1 - cp) * (1 - cp) * ca.toX + 2 * (1 - cp) * cp * ca.midX + cp * cp * ca.fromX;
      const tipY = (1 - cp) * (1 - cp) * ca.toY + 2 * (1 - cp) * cp * ca.midY + cp * cp * ca.fromY;
      // Partial bezier control point using De Casteljau
      const subCtrlX = ca.toX + (ca.midX - ca.toX) * cp;
      const subCtrlY = ca.toY + (ca.midY - ca.toY) * cp;

      ctx.strokeStyle = 'rgba(224, 242, 254, 0.92)';
      ctx.lineWidth = 3.2;
      ctx.shadowColor = '#38BDF8';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(ca.toX, ca.toY);
      ctx.quadraticCurveTo(subCtrlX, subCtrlY, tipX, tipY);
      ctx.stroke();

      // Gleaming miniature golden J-hook at the casting tip
      ctx.shadowColor = '#FACC15';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tipX, tipY - 10);
      ctx.lineTo(tipX, tipY + 6);
      ctx.arc(tipX + 7, tipY + 6, 7, Math.PI, 0, true);
      ctx.stroke();
    } else if (p < 0.90) {
      // STAGE 2: Hooked Money Fish LEAPS out along the high arc on the taut fishing line into Livaja WILD!
      const rp = easeInOutQuad(Math.min(1, (p - 0.24) / 0.64));
      const inv = 1 - rp;
      const fx = inv * inv * ca.fromX + 2 * inv * rp * ca.midX + rp * rp * ca.toX;
      const fy = inv * inv * ca.fromY + 2 * inv * rp * ca.midY + rp * rp * ca.toY;

      // Tangent velocity for realistic nose-first fish orientation during the leap
      const vx = 2 * inv * (ca.midX - ca.fromX) + 2 * rp * (ca.toX - ca.midX);
      const vy = 2 * inv * (ca.midY - ca.fromY) + 2 * rp * (ca.toY - ca.midY);

      // Shimmering taut fishing line from Livaja WILD to the leaping fish
      const tensionWave = Math.sin(this.time * 42) * 5 * (1 - rp);
      const lineMidX = (ca.toX + fx) / 2;
      const lineMidY = (ca.toY + fy) / 2 - 14 + tensionWave;

      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ca.toX, ca.toY);
      ctx.quadraticCurveTo(lineMidX, lineMidY, fx, fy);
      ctx.stroke();

      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#FACC15';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(ca.toX, ca.toY);
      ctx.quadraticCurveTo(lineMidX, lineMidY, fx, fy);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Golden glow aura behind the leaping fish
      const auraR = ca.isBig ? 74 : 54;
      const aura = ctx.createRadialGradient(fx, fy, 8, fx, fy, auraR);
      aura.addColorStop(0, ca.isBig ? 'rgba(254, 240, 138, 0.85)' : 'rgba(134, 239, 172, 0.65)');
      aura.addColorStop(0.6, 'rgba(250, 204, 21, 0.25)');
      aura.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(fx, fy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Actual leaping Money Fish sprite — scaled proportionally to value tier (nimble 2x -> HUGE 50x / 1000x!)
      const fishSprite = this.sprites.getFishDrawable(ca.fishTier);
      if (fishSprite) {
        const tierBaseSizes = [98, 114, 130, 146, 164, 178];
        const baseFlySize = tierBaseSizes[Math.min(5, Math.max(0, ca.fishTier))] || 132;
        const leapScale = (0.95 + Math.sin(rp * Math.PI) * 0.36) * (rp > 0.8 ? 1 - (rp - 0.8) * 1.6 : 1);
        const drawS = baseFlySize * Math.max(0.45, leapScale);
        const wiggle = Math.sin(this.time * 38) * 0.16;
        // Fish sprites face LEFT by default; flip horizontally when leaping rightward!
        const flyingRight = vx > 0;
        let angle = Math.atan2(vy, Math.abs(vx) + 0.001) * 0.55;
        if (!flyingRight) angle = -angle;

        ctx.save();
        ctx.translate(fx, fy);
        if (flyingRight) ctx.scale(-1, 1);
        ctx.rotate(angle + wiggle);
        ctx.drawImage(fishSprite, -drawS / 2, -drawS / 2, drawS, drawS);
        ctx.restore();
      }

      // Glossy Cash Pill riding above the leaping fish (shows multiplier e.g. €20.00 x3!)
      const cashTag = ca.multSuffix ? `${ca.cashLabel}${ca.multSuffix}` : ca.cashLabel;
      ctx.save();
      ctx.font = `900 ${ca.isBig ? 24 : 20}px "Arial Black", system-ui, sans-serif`;
      const tw = ctx.measureText(cashTag).width + 24;
      const th = ca.isBig ? 36 : 30;
      const pillY = fy - 54;

      const pg = ctx.createLinearGradient(fx, pillY - th / 2, fx, pillY + th / 2);
      if (ca.isBig) {
        pg.addColorStop(0, '#FEF9C3');
        pg.addColorStop(0.5, '#F59E0B');
        pg.addColorStop(1, '#B45309');
      } else {
        pg.addColorStop(0, '#22C55E');
        pg.addColorStop(1, '#14532D');
      }
      ctx.fillStyle = pg;
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 2.8;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(fx - tw / 2, pillY - th / 2, tw, th, th / 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#052E16';
      ctx.strokeText(cashTag, fx, pillY + 1);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(cashTag, fx, pillY + 1);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawSpecialAnimations(ctx) {
    // 1. Fishing Hook Pull (Base 2-Scatter Hook OR Free Spins Wild/Fish Hook)
    if (this.hookAnim) {
      const { cols, progress } = this.hookAnim;
      // Drop from y=30 down to bottom of reel (0..0.45), latch (0.45..0.55), yank up (0.55..1.0)
      let hookY;
      if (progress < 0.45) {
        hookY = 30 + easeOutCubic(progress / 0.45) * (this.reelArea.y + this.reelArea.h - 60);
      } else if (progress < 0.58) {
        hookY = this.reelArea.y + this.reelArea.h - 30;
      } else {
        const up = easeInOutQuad((progress - 0.58) / 0.42);
        hookY = this.reelArea.y + this.reelArea.h - 30 - up * (this.reelArea.h + 60);
      }

      ctx.save();
      for (const col of cols) {
        const hx = this.reelArea.x + (col + 0.5) * this.reelArea.colW;
        // Fishing line
        ctx.strokeStyle = '#E0F2FE';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, hookY);
        ctx.stroke();

        // Gleaming Golden J-Hook
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.shadowColor = '#F59E0B';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(hx, hookY - 22);
        ctx.lineTo(hx, hookY + 12);
        ctx.arc(hx + 16, hookY + 12, 16, Math.PI, 0, true);
        ctx.lineTo(hx + 32, hookY + 2);
        ctx.stroke();
        // Hook barb
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(hx + 32, hookY + 2);
        ctx.lineTo(hx + 22, hookY + 10);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Bazooka Blast Animation (Free Spins Wild + 0 Fish)
    if (this.bazookaAnim) {
      const { targets, progress } = this.bazookaAnim;
      ctx.save();
      // Rocket zips left-to-right across reels during 0..0.45
      if (progress < 0.48) {
        const p = progress / 0.48;
        const rx = this.reelArea.x - 80 + p * (this.reelArea.w + 160);
        const ry = this.reelArea.y + this.reelArea.h * 0.48 + Math.sin(p * Math.PI * 3) * 18;
        // Smoke trail
        const trail = ctx.createLinearGradient(rx - 180, ry, rx, ry);
        trail.addColorStop(0, 'rgba(251, 146, 60, 0)');
        trail.addColorStop(1, 'rgba(254, 240, 138, 0.92)');
        ctx.strokeStyle = trail;
        ctx.lineWidth = 22;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rx - 180, ry);
        ctx.lineTo(rx, ry);
        ctx.stroke();

        // Rocket nose
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.ellipse(rx, ry, 26, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FEF08A';
        ctx.beginPath();
        ctx.arc(rx - 14, ry, 10, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Explosive shockwave rings on transformed Money Fish cells!
        const ep = (progress - 0.48) / 0.52;
        for (const t of targets) {
          const pt = this.cellCenter(t.row, t.col);
          ctx.strokeStyle = `rgba(250, 204, 21, ${1 - ep})`;
          ctx.lineWidth = 8 * (1 - ep);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 18 + ep * 75, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 3. Torcida Flare Fish Drop Animation
    if (this.flareAnim) {
      const { targets, progress } = this.flareAnim;
      ctx.save();
      for (const t of targets) {
        const pt = this.cellCenter(t.row, t.col);
        const startX = this.vw / 2;
        const startY = this.reelArea.y - 40;
        if (progress < 0.6) {
          const p = easeOutCubic(progress / 0.6);
          const fx = startX + (pt.x - startX) * p;
          const fy = startY + (pt.y - startY) * p - Math.sin(p * Math.PI) * 90;
          const g = ctx.createRadialGradient(fx, fy, 3, fx, fy, 32);
          g.addColorStop(0, '#FFFFFF');
          g.addColorStop(0.35, '#EF4444');
          g.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(fx, fy, 32, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const ep = (progress - 0.6) / 0.4;
          ctx.strokeStyle = `rgba(248, 113, 113, ${1 - ep})`;
          ctx.lineWidth = 6 * (1 - ep);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 16 + ep * 62, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _drawParticlesAndFloats(ctx) {
    ctx.save();

    // Expanding water & gold splash rings
    for (const s of this.splashRings) {
      const p = Math.min(1, s.life / s.duration);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 6 * (1 - p * 0.65);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 16 + easeOutCubic(p) * s.maxR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Sparkles & water droplets
    for (const p of this.particles) {
      const a = 1 - p.life / p.maxLife;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Over-reel 3D spinning gold coins (fish catch bursts!)
    for (const c of this.reelCoins) {
      const a = c.life > c.maxLife * 0.72 ? Math.max(0, 1 - (c.life - c.maxLife * 0.72) / (c.maxLife * 0.28)) : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(c.x, c.y);
      ctx.scale(Math.cos(c.rot), 1);
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(-c.r * 0.2, -c.r * 0.2, c.r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const f of this.floatingTexts) {
      const p = f.life / f.maxLife;
      const alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${f.size}px "Arial Black", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#020617';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  // ---- LUXURY CASINO BOTTOM CONSOLE HUD WITH VECTOR ICONS ----
  _drawBottomHud(ctx, st, t) {
    const barY = 596;
    const barH = this.vh - barY;
    const modalOpen = !!st.modal;
    const fsActive = !!(st.freeSpins && st.freeSpins.active);

    ctx.save();
    // Deep velvet-navy frosted console dock
    const grad = ctx.createLinearGradient(0, barY, 0, this.vh);
    grad.addColorStop(0, 'rgba(6, 24, 46, 0.96)');
    grad.addColorStop(0.35, 'rgba(3, 15, 30, 0.98)');
    grad.addColorStop(1, 'rgba(2, 8, 18, 0.99)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, barY, this.vw, barH);

    // Metallic champagne-gold top trim rail
    const railGrad = ctx.createLinearGradient(0, barY, this.vw, barY);
    railGrad.addColorStop(0, 'rgba(180, 83, 9, 0.5)');
    railGrad.addColorStop(0.25, '#FEF08A');
    railGrad.addColorStop(0.5, '#F59E0B');
    railGrad.addColorStop(0.75, '#FEF08A');
    railGrad.addColorStop(1, 'rgba(180, 83, 9, 0.5)');
    ctx.fillStyle = railGrad;
    ctx.fillRect(0, barY, this.vw, 2.8);

    // Left utility cluster: [i] Info, [Speaker] Mute, [EN/HR] Flag Pill
    this._drawCircleBtn(ctx, {
      id: 'open_info',
      cx: 48,
      cy: 658,
      r: 23,
      icon: 'info',
      bgTop: '#163B63',
      bgBot: '#091E36',
      border: '#38BDF8',
      disabled: modalOpen,
    });
    this._drawCircleBtn(ctx, {
      id: 'toggle_mute',
      cx: 106,
      cy: 658,
      r: 23,
      icon: st.muted ? 'mute' : 'sound',
      bgTop: st.muted ? '#7F1D1D' : '#163B63',
      bgBot: st.muted ? '#450A0A' : '#091E36',
      border: st.muted ? '#FCA5A5' : '#38BDF8',
      disabled: false,
    });
    this._drawLangPill(ctx, {
      id: 'toggle_lang',
      x: 142,
      y: 638,
      w: 68,
      h: 40,
      lang: st.lang,
    });

    // Recessed digital glass display well: CREDIT
    this._drawDisplayWell(ctx, {
      x: 222,
      y: 618,
      w: 174,
      h: 82,
      label: t.credit,
      labelColor: '#7DD3FC',
      value: formatMoney(st.balance, st.currency),
      valueColor: '#FFFFFF',
      border: 'rgba(56, 189, 248, 0.35)',
    });

    // Recessed digital glass display well: BET
    const activeSpinCost = st.anteBet ? st.baseBet * ANTE_BET_MULTIPLIER : st.baseBet;
    this._drawDisplayWell(ctx, {
      x: 406,
      y: 618,
      w: 158,
      h: 82,
      label: st.anteBet ? `${t.bet} • ANTE` : t.bet,
      labelColor: st.anteBet ? '#FACC15' : '#7DD3FC',
      value: formatMoney(activeSpinCost, st.currency),
      valueColor: '#FEF08A',
      border: st.anteBet ? 'rgba(250, 204, 21, 0.7)' : 'rgba(56, 189, 248, 0.35)',
    });

    // Center Recessed Win / Status Showcase Well
    const winX = 576;
    const winY = 614;
    const winW = 318;
    const winH = 88;
    const winCx = winX + winW / 2;

    const wbg = ctx.createLinearGradient(winX, winY, winX, winY + winH);
    wbg.addColorStop(0, st.displayWin > 0 ? 'rgba(20, 62, 42, 0.78)' : 'rgba(4, 18, 34, 0.85)');
    wbg.addColorStop(1, 'rgba(2, 10, 22, 0.94)');
    ctx.fillStyle = wbg;
    ctx.strokeStyle = st.displayWin > 0 ? '#FACC15' : 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = st.displayWin > 0 ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (st.displayWin > 0) {
      ctx.font = '800 11.5px system-ui, sans-serif';
      ctx.fillStyle = '#86EFAC';
      ctx.fillText(t.win, winCx, winY + 20);

      ctx.font = '900 34px "Arial Black", system-ui, sans-serif';
      ctx.strokeStyle = '#451A03';
      ctx.lineWidth = 6;
      const winStr = formatMoney(st.displayWin, st.currency);
      ctx.strokeText(winStr, winCx, winY + 56, winW - 24);
      const wg = ctx.createLinearGradient(winCx, winY + 36, winCx, winY + 74);
      wg.addColorStop(0, '#FFFBEB');
      wg.addColorStop(0.5, '#FACC15');
      wg.addColorStop(1, '#F97316');
      ctx.fillStyle = wg;
      ctx.fillText(winStr, winCx, winY + 56, winW - 24);
    } else {
      ctx.font = '800 14px system-ui, sans-serif';
      ctx.fillStyle = '#E0F2FE';
      ctx.fillText(st.statusText || t.goodLuck, winCx, winY + 34, winW - 24);
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(t.pressSpace, winCx, winY + 61, winW - 24);
    }

    // Right Bet & Spin Cluster: [-]  [SPIN]  [+]  [AUTO / TURBO]
    const betDisabled = st.isSpinning || fsActive || modalOpen;

    this._drawCircleBtn(ctx, {
      id: 'bet_minus',
      cx: 938,
      cy: 658,
      r: 25,
      label: '−',
      fontSize: 28,
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: '#94A3B8',
      disabled: betDisabled || st.betIndex <= 0,
    });

    // HERO 3D JEWELED SPIN BUTTON
    const spinCx = 1032;
    const spinCy = 650;
    const spinR = 51;
    const spinDisabled = modalOpen || (fsActive && !st.isSpinning);
    const spinHover = this.hoverId === 'spin' && !spinDisabled;
    const spinPressed = this.pressedId === 'spin' && !spinDisabled;

    ctx.save();
    ctx.translate(spinCx, spinCy);
    if (spinPressed) ctx.scale(0.94, 0.94);
    else if (spinHover) ctx.scale(1.05, 1.05);

    // Outer brass pedestal ring
    const outerRing = ctx.createLinearGradient(-spinR, -spinR, spinR, spinR);
    outerRing.addColorStop(0, '#FEF9C3');
    outerRing.addColorStop(0.45, '#F59E0B');
    outerRing.addColorStop(1, '#78350F');
    ctx.fillStyle = outerRing;
    ctx.shadowColor = st.isSpinning ? 'rgba(234, 88, 12, 0.65)' : 'rgba(34, 197, 94, 0.65)';
    ctx.shadowBlur = spinHover ? 26 : 18;
    ctx.beginPath();
    ctx.arc(0, 0, spinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Inner jeweled dome
    const innerR = spinR - 5.5;
    const sg = ctx.createRadialGradient(-12, -16, 4, 0, 0, innerR);
    if (st.isSpinning) {
      sg.addColorStop(0, '#FDBA74');
      sg.addColorStop(0.5, '#EA580C');
      sg.addColorStop(1, '#7C2D12');
    } else if (fsActive) {
      sg.addColorStop(0, '#FEF08A');
      sg.addColorStop(0.55, '#D97706');
      sg.addColorStop(1, '#78350F');
    } else {
      sg.addColorStop(0, '#86EFAC');
      sg.addColorStop(0.5, '#16A34A');
      sg.addColorStop(1, '#052E16');
    }
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    // Glossy upper-hemisphere dome reflection
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, -19, 30, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle orbiting golden shimmer arc when ready to spin
    if (!st.isSpinning && !spinDisabled) {
      ctx.save();
      ctx.rotate(this.time * 1.4);
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, innerR - 2, -0.5, 0.5);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp Spin Arrows / Stop Icon
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 4;
    if (st.isSpinning) {
      ctx.beginPath();
      ctx.roundRect(-15, -15, 30, 30, 6);
      ctx.fill();
    } else {
      ctx.save();
      ctx.rotate(spinHover ? this.time * 2.4 : 0);
      ctx.lineWidth = 6.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 22, -Math.PI * 0.82, Math.PI * 0.14);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 22, Math.PI * 0.18, Math.PI * 1.14);
      ctx.stroke();
      const drawHead = (angle) => {
        ctx.save();
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(22, -9);
        ctx.lineTo(31, 4);
        ctx.lineTo(13, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawHead(Math.PI * 0.19);
      drawHead(Math.PI * 1.19);
      ctx.restore();
    }
    ctx.restore();

    this.hitboxes.push({
      id: 'spin',
      shape: 'circle',
      cx: spinCx,
      cy: spinCy,
      r: spinR,
      disabled: spinDisabled,
    });

    this._drawCircleBtn(ctx, {
      id: 'bet_plus',
      cx: 1126,
      cy: 658,
      r: 25,
      label: '+',
      fontSize: 28,
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: '#94A3B8',
      disabled: betDisabled || st.betIndex >= st.maxBetIndex,
    });

    // AUTO & TURBO buttons with crisp vector icons (zero emojis!)
    this._drawPillBtn(ctx, {
      id: 'toggle_auto',
      x: 1166,
      y: 614,
      w: 98,
      h: 38,
      label: st.autoRemaining > 0 ? `STOP (${st.autoRemaining})` : t.auto,
      icon: st.autoRemaining > 0 ? null : 'auto',
      bgTop: st.autoRemaining > 0 ? '#EF4444' : '#163B63',
      bgBot: st.autoRemaining > 0 ? '#991B1B' : '#091E36',
      border: st.autoRemaining > 0 ? '#FCA5A5' : '#38BDF8',
      textColor: '#FFFFFF',
      disabled: modalOpen || fsActive,
    });

    this._drawPillBtn(ctx, {
      id: 'toggle_turbo',
      x: 1166,
      y: 660,
      w: 98,
      h: 38,
      label: t.turbo,
      icon: 'turbo',
      bgTop: st.turbo ? '#F59E0B' : '#163B63',
      bgBot: st.turbo ? '#B45309' : '#091E36',
      border: st.turbo ? '#FEF08A' : '#38BDF8',
      textColor: st.turbo ? '#FFFFFF' : '#E2E8F0',
      disabled: modalOpen,
    });

    ctx.restore();
  }

  _drawDisplayWell(ctx, { x, y, w, h, label, labelColor, value, valueColor, border }) {
    ctx.save();
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, 'rgba(3, 14, 28, 0.92)');
    bg.addColorStop(1, 'rgba(7, 25, 46, 0.85)');
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    const big = h >= 80;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${big ? 12 : 10.5}px system-ui, sans-serif`;
    ctx.fillStyle = labelColor;
    ctx.fillText(label, x + 16, y + (big ? 24 : 24), w - 32);

    ctx.font = `900 ${big ? 28 : 22}px "Arial Black", system-ui, sans-serif`;
    ctx.fillStyle = valueColor;
    ctx.fillText(value, x + 16, y + (big ? 56 : 55), w - 32);
    ctx.restore();
  }

  _drawLangPill(ctx, { id, x, y, w, h, lang }) {
    const hover = this.hoverId === id;
    const pressed = this.pressedId === id;
    ctx.save();
    if (pressed) ctx.translate(0, 1.5);
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, hover ? '#1E40AF' : '#163B63');
    bg.addColorStop(1, '#091E36');
    ctx.fillStyle = bg;
    ctx.strokeStyle = hover ? '#FFFFFF' : '#FACC15';
    ctx.lineWidth = hover ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 11);
    ctx.fill();
    ctx.stroke();

    // Mini crisp flag tricolor swatch left of label (centered dynamically for desktop & mobile heights)
    const big = h >= 48;
    const fw = big ? 24 : 18;
    const fh = big ? 18 : 14;
    const fx = x + (big ? 18 : 10);
    const fy = y + (h - fh) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, 3);
    ctx.clip();
    if (lang === 'hr') {
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(fx, fy, fw, fh / 3);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(fx, fy + fh / 3, fw, fh / 3);
      ctx.fillStyle = '#1D4ED8';
      ctx.fillRect(fx, fy + (fh * 2) / 3, fw, fh / 3);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(fx + fw * 0.39, fy + fh * 0.28, fw * 0.22, fh * 0.36);
    } else {
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(fx + fw * 0.39, fy, fw * 0.22, fh);
      ctx.fillRect(fx, fy + fh * 0.36, fw, fh * 0.28);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(fx + fw * 0.44, fy, fw * 0.12, fh);
      ctx.fillRect(fx, fy + fh * 0.43, fw, fh * 0.14);
    }
    ctx.restore();

    ctx.font = `900 ${big ? 16 : 12.5}px system-ui, sans-serif`;
    ctx.fillStyle = '#FEF08A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelX = big ? x + fw + 18 + (w - fw - 18) / 2 : x + 47;
    ctx.fillText(lang.toUpperCase(), labelX, y + h / 2 + 0.5);
    ctx.restore();

    this.hitboxes.push({ id, x, y, w, h, disabled: false });
  }

  _drawVectorIcon(ctx, icon, cx, cy, color = '#FFFFFF') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (icon === 'info') {
      ctx.beginPath();
      ctx.arc(0, -6.5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, -1);
      ctx.lineTo(0, 8);
      ctx.stroke();
    } else if (icon === 'sound' || icon === 'mute') {
      // Crisp speaker silhouette
      ctx.beginPath();
      ctx.moveTo(-9, -3.5);
      ctx.lineTo(-4.5, -3.5);
      ctx.lineTo(1, -8.5);
      ctx.lineTo(1, 8.5);
      ctx.lineTo(-4.5, 3.5);
      ctx.lineTo(-9, 3.5);
      ctx.closePath();
      ctx.fill();
      if (icon === 'sound') {
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.arc(2.5, 0, 5, -0.75, 0.75);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(2.5, 0, 8.8, -0.75, 0.75);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#FCA5A5';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(4.5, -4.5);
        ctx.lineTo(10.5, 4.5);
        ctx.moveTo(10.5, -4.5);
        ctx.lineTo(4.5, 4.5);
        ctx.stroke();
      }
    } else if (icon === 'turbo') {
      ctx.beginPath();
      ctx.moveTo(2, -8);
      ctx.lineTo(-5, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-2, 8);
      ctx.lineTo(5.5, -1);
      ctx.lineTo(0.5, -1);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'auto') {
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, -Math.PI * 0.7, Math.PI * 0.65);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4.5, -5.5);
      ctx.lineTo(7.5, -1.5);
      ctx.lineTo(2.5, -1);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'close') {
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.lineTo(6, 6);
      ctx.moveTo(6, -6);
      ctx.lineTo(-6, 6);
      ctx.stroke();
    } else if (icon === 'prev') {
      ctx.beginPath();
      ctx.moveTo(4, -7);
      ctx.lineTo(-5, 0);
      ctx.lineTo(4, 7);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'next') {
      ctx.beginPath();
      ctx.moveTo(-4, -7);
      ctx.lineTo(5, 0);
      ctx.lineTo(-4, 7);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'fullscreen') {
      ctx.lineWidth = 2.2;
      // 4 crisp corner brackets
      ctx.beginPath();
      ctx.moveTo(-8, -3); ctx.lineTo(-8, -8); ctx.lineTo(-3, -8);
      ctx.moveTo(3, -8); ctx.lineTo(8, -8); ctx.lineTo(8, -3);
      ctx.moveTo(8, 3); ctx.lineTo(8, 8); ctx.lineTo(3, 8);
      ctx.moveTo(-3, 8); ctx.lineTo(-8, 8); ctx.lineTo(-8, 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCircleBtn(ctx, { id, cx, cy, r, label, icon, fontSize = 22, bg, bgTop, bgBot, border, disabled }) {
    const hover = this.hoverId === id && !disabled;
    const pressed = this.pressedId === id && !disabled;
    ctx.save();
    if (disabled) ctx.globalAlpha = 0.38;
    ctx.translate(cx, cy + (pressed ? 1.5 : 0));
    if (hover && !pressed) ctx.scale(1.06, 1.06);

    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, hover ? '#2563EB' : bgTop || bg || '#163B63');
    g.addColorStop(1, hover ? '#1E3A8A' : bgBot || bg || '#091E36');
    ctx.fillStyle = g;
    ctx.strokeStyle = hover ? '#FEF08A' : border;
    ctx.lineWidth = hover ? 2.8 : 2;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    // Subtle top specular crescent
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.42, r * 0.62, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    if (icon) {
      this._drawVectorIcon(ctx, icon, 0, 0, '#FFFFFF');
    } else if (label) {
      ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1);
    }
    ctx.restore();

    this.hitboxes.push({ id, shape: 'circle', cx, cy, r, disabled });
  }

  _drawPillBtn(ctx, { id, x, y, w, h, label, icon, bg, bgTop, bgBot, border, textColor = '#FFFFFF', disabled }) {
    const hover = this.hoverId === id && !disabled;
    const pressed = this.pressedId === id && !disabled;
    ctx.save();
    if (disabled) ctx.globalAlpha = 0.4;
    if (pressed) ctx.translate(0, 1.5);

    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, hover ? '#2563EB' : bgTop || bg || '#163B63');
    g.addColorStop(1, hover ? '#1E3A8A' : bgBot || bg || '#091E36');
    ctx.fillStyle = g;
    ctx.strokeStyle = hover ? '#FEF08A' : border;
    ctx.lineWidth = hover ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    // Top glass highlight
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.roundRect(x + 3, y + 3, w - 6, h * 0.42, 7);
    ctx.fill();

    const big = h >= 48;
    if (icon) {
      ctx.save();
      const ix = x + (big ? 28 : 20);
      const iy = y + h / 2;
      if (big) {
        ctx.translate(ix, iy);
        ctx.scale(1.18, 1.18);
        this._drawVectorIcon(ctx, icon, 0, 0, icon === 'turbo' ? '#FEF08A' : textColor);
      } else {
        this._drawVectorIcon(ctx, icon, ix, iy, icon === 'turbo' ? '#FEF08A' : textColor);
      }
      ctx.restore();
    }

    ctx.font = `900 ${big ? 15 : 11.5}px system-ui, sans-serif`;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tx = icon ? x + w / 2 + (big ? 14 : 8) : x + w / 2;
    ctx.fillText(label, tx, y + h / 2 + 0.5, w - (icon ? (big ? 48 : 32) : 12));
    ctx.restore();

    this.hitboxes.push({ id, x, y, w, h, disabled });
  }

  // ---- MOBILE PORTRAIT HEADER + EXPANDABLE DRAWER TRIGGER BUTTONS ----
  _drawMobileBaseHeader(ctx, st, t) {
    const cx = this.vw / 2;
    const busy = st.isSpinning || !!st.modal || (st.freeSpins && st.freeSpins.active);

    ctx.save();
    // Soft dark halo behind logo against Poljud sunset
    const glow = ctx.createRadialGradient(cx, 50, 14, cx, 50, 290);
    glow.addColorStop(0, 'rgba(2, 16, 34, 0.72)');
    glow.addColorStop(1, 'rgba(2, 16, 34, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.vw, 114);

    // Heraldic Croatian checkered shields
    this._drawCheckerShield(ctx, cx - 262, 48, 22);
    this._drawCheckerShield(ctx, cx + 262, 48, 22);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 42px "Arial Black", "Impact", system-ui, sans-serif';

    const titleX = cx - 44;
    const titleY = 42;
    ctx.strokeStyle = '#031224';
    ctx.lineWidth = 12;
    ctx.strokeText(t.title, titleX, titleY + 4);
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 9;
    ctx.strokeText(t.title, titleX, titleY);
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 4;
    ctx.strokeText(t.title, titleX, titleY);

    const tg = ctx.createLinearGradient(titleX, 18, titleX, 66);
    tg.addColorStop(0, '#FFFBEB');
    tg.addColorStop(0.45, '#FACC15');
    tg.addColorStop(1, '#EA580C');
    ctx.fillStyle = tg;
    ctx.fillText(t.title, titleX, titleY);

    // Compact embossed 1000 burst
    ctx.save();
    ctx.translate(cx + 162, 42);
    ctx.rotate(-0.06);
    ctx.fillStyle = '#B91C1C';
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-48, -20, 96, 40, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 28px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText('1000', 0, 2);
    ctx.restore();

    // Subtitle ribbon
    ctx.fillStyle = 'rgba(4, 22, 42, 0.88)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(cx - 196, 76, 392, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = '800 11.5px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText('SUPERSPORT HNL  •  MARKO LIVAJA #10', cx, 88.5);

    // TWO EXPANDABLE DRAWER BUTTONS ABOVE THE REELS!
    const btnY = 114;
    const btnH = 54;
    const btnW = 326;

    // Left: BONUS BUY & ANTE drawer button
    const bonusOpen = st.mobileDrawer === 'bonus';
    const bHover = this.hoverId === 'open_drawer_bonus' && !busy;
    ctx.save();
    if (busy) ctx.globalAlpha = 0.5;
    const bg1 = ctx.createLinearGradient(22, btnY, 22, btnY + btnH);
    if (st.anteBet) {
      bg1.addColorStop(0, '#2563EB');
      bg1.addColorStop(1, '#1E3A8A');
    } else {
      bg1.addColorStop(0, '#16A34A');
      bg1.addColorStop(1, '#14532D');
    }
    ctx.fillStyle = bg1;
    ctx.strokeStyle = bonusOpen || bHover ? '#FFFFFF' : '#FEF08A';
    ctx.lineWidth = bonusOpen ? 3 : 2.2;
    ctx.beginPath();
    ctx.roundRect(22, btnY, btnW, btnH, 14);
    ctx.fill();
    ctx.stroke();
    this._drawGlassSheen(ctx, 22, btnY, btnW, btnH, 14, 4.8, 0.4);

    const scImg = this.sprites.images.scatterKeyed || this.sprites.images.scatter;
    if (scImg) ctx.drawImage(scImg, 30, btnY + 5, 44, 44);
    ctx.textAlign = 'left';
    ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(st.lang === 'hr' ? 'BONUS & ANTE' : 'BUY BONUS & ANTE', 82, btnY + 21);
    ctx.font = '800 11.5px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(
      st.anteBet
        ? `ANTE BET ON (${formatMoney(st.baseBet * ANTE_BET_MULTIPLIER, st.currency)})`
        : `FS ${formatMoney(st.baseBet * BUY_FS_MULTIPLIER, st.currency)} • SUPER ${formatMoney(st.baseBet * BUY_SUPER_FS_MULTIPLIER, st.currency)}`,
      82,
      btnY + 39,
      214
    );
    // Chevron indicator
    ctx.textAlign = 'center';
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(bonusOpen ? '▲' : '▼', 330, btnY + 27);
    ctx.restore();

    this.hitboxes.push({ id: 'open_drawer_bonus', x: 22, y: btnY, w: btnW, h: btnH, disabled: busy });

    // Right: HNL MATCHDAY & CATCHES drawer button
    const matchOpen = st.mobileDrawer === 'matchday';
    const mHover = this.hoverId === 'open_drawer_matchday' && !st.modal;
    const lowBal = st.balance < st.baseBet * 2;
    ctx.save();
    const bg2 = ctx.createLinearGradient(372, btnY, 372, btnY + btnH);
    bg2.addColorStop(0, '#0F3257');
    bg2.addColorStop(1, '#06182D');
    ctx.fillStyle = bg2;
    ctx.strokeStyle = matchOpen || mHover ? '#FFFFFF' : lowBal ? '#4ADE80' : '#FACC15';
    ctx.lineWidth = matchOpen || lowBal ? 2.8 : 2;
    ctx.beginPath();
    ctx.roundRect(372, btnY, btnW, btnH, 14);
    ctx.fill();
    ctx.stroke();

    // Mini red HNL badge pill
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.roundRect(382, btnY + 11, 44, 32, 8);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = '900 12px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('HNL', 404, btnY + 27.5);

    ctx.textAlign = 'left';
    ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('HNL MATCHDAY', 436, btnY + 21);
    ctx.font = '800 11.5px system-ui, sans-serif';
    ctx.fillStyle = lowBal ? '#86EFAC' : '#7DD3FC';
    ctx.fillText(
      lowBal
        ? 'TAP TO RELOAD +€1,000 DEMO'
        : st.recentWins.length > 0
          ? `LAST: ${formatMoney(st.recentWins[0].amount, st.currency)} • 20,000x MAX`
          : '20,000x MAX • 96.51% RTP',
      436,
      btnY + 39,
      224
    );
    ctx.textAlign = 'center';
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(matchOpen ? '▲' : '▼', 680, btnY + 27);
    ctx.restore();

    this.hitboxes.push({ id: 'open_drawer_matchday', x: 372, y: btnY, w: btnW, h: btnH, disabled: !!st.modal });
    ctx.restore();
  }

  // ---- MOBILE FULL-WIDTH 12-WILD RETRIGGER TRAIL ----
  _drawMobileRetriggerTrail(ctx, st, t) {
    const fs = st.freeSpins;
    const bx = 20;
    const by = 12;
    const bw = 680;
    const bh = 162;

    ctx.save();
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    if (fs.isSuper) {
      bg.addColorStop(0, 'rgba(124, 25, 18, 0.94)');
      bg.addColorStop(1, 'rgba(42, 8, 22, 0.96)');
    } else {
      bg.addColorStop(0, 'rgba(7, 42, 74, 0.94)');
      bg.addColorStop(1, 'rgba(3, 18, 38, 0.96)');
    }
    ctx.fillStyle = bg;
    ctx.strokeStyle = fs.isSuper ? '#F97316' : '#FACC15';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 18);
    ctx.fill();
    ctx.stroke();

    // Top stat row: SPINS LEFT | ACTIVE MULT | TOTAL WIN
    const activeMult = LEVEL_MULTIPLIERS[fs.batchLevel];
    const stats = [
      { label: fs.isSuper ? t.superFreeSpins : t.freeSpins, val: String(fs.spinsRemainingInBatch), col: '#FFFFFF' },
      { label: t.multiplier, val: `${activeMult}×`, col: '#FEF08A' },
      { label: t.totalWin, val: formatMoney(fs.totalWin, st.currency), col: '#86EFAC' },
    ];
    const sw = (bw - 40) / 3;
    for (let i = 0; i < 3; i++) {
      const sx = bx + 12 + i * (sw + 8);
      ctx.fillStyle = 'rgba(2, 10, 22, 0.56)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(sx, by + 10, sw, 56, 11);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 10.5px system-ui, sans-serif';
      ctx.fillStyle = fs.isSuper ? '#FDBA74' : '#7DD3FC';
      ctx.fillText(stats[i].label, sx + sw / 2, by + 24, sw - 12);
      ctx.font = '900 24px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = stats[i].col;
      ctx.fillText(stats[i].val, sx + sw / 2, by + 48, sw - 12);
    }

    // Bottom row: 12 Livaja Wild Slots in 3 Retrigger Milestone Arches!
    const collected = Math.min(12, fs.wildsCollected);
    const groupW = (bw - 24) / 3;
    const milestoneLabels = ['+10 FS  •  2×', '+10 FS  •  3×', '+10 FS  •  10×'];
    const milestoneColors = ['#22C55E', '#A855F7', '#EF4444'];

    for (let g = 0; g < 3; g++) {
      const gx = bx + 12 + g * groupW;
      const reached = fs.retriggersEarned > g;
      const isCurrentBatch = fs.batchLevel === g + 1;

      ctx.fillStyle = reached ? 'rgba(250, 204, 21, 0.16)' : 'rgba(255, 255, 255, 0.05)';
      ctx.strokeStyle = isCurrentBatch ? '#FEF08A' : reached ? milestoneColors[g] : 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = isCurrentBatch ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.roundRect(gx + 3, by + 76, groupW - 6, 76, 12);
      ctx.fill();
      ctx.stroke();

      for (let s = 0; s < 4; s++) {
        const slotIdx = g * 4 + s;
        const filled = slotIdx < collected;
        const px = gx + 12 + s * 49;
        const py = by + 84;
        const pw = 43;
        const ph = 38;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 7);
        if (filled && this.sprites.images.wild) {
          ctx.clip();
          ctx.drawImage(this.sprites.images.wild, px, py, pw, ph);
        } else {
          ctx.fillStyle = filled ? '#FACC15' : 'rgba(15, 23, 42, 0.78)';
          ctx.fill();
        }
        ctx.restore();

        ctx.strokeStyle = filled ? '#FEF08A' : 'rgba(148, 163, 184, 0.38)';
        ctx.lineWidth = filled ? 2.2 : 1.2;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 7);
        ctx.stroke();

        if (!filled) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
          ctx.font = '800 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('#10', px + pw / 2, py + ph / 2 + 1);
        }
      }

      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = reached ? '#FEF08A' : '#CBD5E1';
      ctx.fillText(milestoneLabels[g], gx + groupW / 2, by + 138);
    }
    ctx.restore();
  }

  // ---- MOBILE THUMB-FIRST BOTTOM CONSOLE ----
  _drawMobileBottomHud(ctx, st, t) {
    const modalOpen = !!st.modal || !!st.mobileDrawer;
    const fsActive = !!(st.freeSpins && st.freeSpins.active);
    const betDisabled = st.isSpinning || fsActive || modalOpen;

    ctx.save();
    // 1. Recessed Win / Status Ticker Ribbon right below the 5x3 reels (y: 778..854)
    const tickX = 24;
    const tickY = 778;
    const tickW = 672;
    const tickH = 74;
    const tickCx = this.vw / 2;

    const wbg = ctx.createLinearGradient(tickX, tickY, tickX, tickY + tickH);
    wbg.addColorStop(0, st.displayWin > 0 ? 'rgba(20, 68, 44, 0.90)' : 'rgba(4, 18, 36, 0.90)');
    wbg.addColorStop(1, 'rgba(2, 10, 22, 0.96)');
    ctx.fillStyle = wbg;
    ctx.strokeStyle = st.displayWin > 0 ? '#FACC15' : 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = st.displayWin > 0 ? 2.6 : 1.6;
    ctx.beginPath();
    ctx.roundRect(tickX, tickY, tickW, tickH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (st.displayWin > 0) {
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.fillStyle = '#86EFAC';
      ctx.fillText(t.win, tickCx, tickY + 18);
      ctx.font = '900 36px "Arial Black", system-ui, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#451A03';
      const winStr = formatMoney(st.displayWin, st.currency);
      ctx.strokeText(winStr, tickCx, tickY + 48, tickW - 32);
      const wg = ctx.createLinearGradient(tickCx, tickY + 28, tickCx, tickY + 66);
      wg.addColorStop(0, '#FFFBEB');
      wg.addColorStop(0.5, '#FACC15');
      wg.addColorStop(1, '#F97316');
      ctx.fillStyle = wg;
      ctx.fillText(winStr, tickCx, tickY + 48, tickW - 32);
    } else {
      ctx.font = '800 18px system-ui, sans-serif';
      ctx.fillStyle = '#E0F2FE';
      ctx.fillText(st.statusText || t.goodLuck, tickCx, tickY + 37, tickW - 32);
    }

    // 2. Dark Velvet Console Dock (y: 868..1240)
    const dockY = 868;
    const dockGrad = ctx.createLinearGradient(0, dockY, 0, this.vh);
    dockGrad.addColorStop(0, 'rgba(5, 22, 42, 0.95)');
    dockGrad.addColorStop(1, 'rgba(2, 8, 18, 0.99)');
    ctx.fillStyle = dockGrad;
    ctx.fillRect(0, dockY, this.vw, this.vh - dockY);

    ctx.fillStyle = '#FACC15';
    ctx.fillRect(0, dockY, this.vw, 2.5);

    // Row 1: Thumb Spin Row (AUTO | - | GIANT SPIN | + | TURBO)
    const row1Y = 964;

    this._drawCircleBtn(ctx, {
      id: 'toggle_auto',
      cx: 66,
      cy: row1Y,
      r: 36,
      icon: st.autoRemaining > 0 ? null : 'auto',
      label: st.autoRemaining > 0 ? `${st.autoRemaining}` : null,
      fontSize: 20,
      bgTop: st.autoRemaining > 0 ? '#EF4444' : '#163B63',
      bgBot: st.autoRemaining > 0 ? '#991B1B' : '#091E36',
      border: st.autoRemaining > 0 ? '#FCA5A5' : '#38BDF8',
      disabled: modalOpen || fsActive,
    });
    ctx.textAlign = 'center';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(st.autoRemaining > 0 ? 'STOP' : t.auto, 66, row1Y + 50);

    this._drawCircleBtn(ctx, {
      id: 'bet_minus',
      cx: 174,
      cy: row1Y,
      r: 40,
      label: '−',
      fontSize: 38,
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: '#94A3B8',
      disabled: betDisabled || st.betIndex <= 0,
    });

    // GIANT THUMB-FRIENDLY 3D JEWELED SPIN BUTTON
    const spinCx = 360;
    const spinCy = row1Y;
    const spinR = 74;
    const spinDisabled = modalOpen || (fsActive && !st.isSpinning);
    const spinHover = this.hoverId === 'spin' && !spinDisabled;
    const spinPressed = this.pressedId === 'spin' && !spinDisabled;

    ctx.save();
    ctx.translate(spinCx, spinCy);
    if (spinPressed) ctx.scale(0.94, 0.94);
    else if (spinHover) ctx.scale(1.04, 1.04);

    const outerRing = ctx.createLinearGradient(-spinR, -spinR, spinR, spinR);
    outerRing.addColorStop(0, '#FEF9C3');
    outerRing.addColorStop(0.45, '#F59E0B');
    outerRing.addColorStop(1, '#78350F');
    ctx.fillStyle = outerRing;
    ctx.shadowColor = st.isSpinning ? 'rgba(234, 88, 12, 0.65)' : 'rgba(34, 197, 94, 0.65)';
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.arc(0, 0, spinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    const innerR = spinR - 7;
    const sg = ctx.createRadialGradient(-16, -22, 6, 0, 0, innerR);
    if (st.isSpinning) {
      sg.addColorStop(0, '#FDBA74');
      sg.addColorStop(0.5, '#EA580C');
      sg.addColorStop(1, '#7C2D12');
    } else if (fsActive) {
      sg.addColorStop(0, '#FEF08A');
      sg.addColorStop(0.55, '#D97706');
      sg.addColorStop(1, '#78350F');
    } else {
      sg.addColorStop(0, '#86EFAC');
      sg.addColorStop(0.5, '#16A34A');
      sg.addColorStop(1, '#052E16');
    }
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, -28, 44, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    if (st.isSpinning) {
      ctx.beginPath();
      ctx.roundRect(-22, -22, 44, 44, 8);
      ctx.fill();
    } else {
      ctx.save();
      ctx.rotate(spinHover ? this.time * 2.4 : 0);
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 32, -Math.PI * 0.82, Math.PI * 0.14);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 32, Math.PI * 0.18, Math.PI * 1.14);
      ctx.stroke();
      const drawHead = (angle) => {
        ctx.save();
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(32, -13);
        ctx.lineTo(44, 6);
        ctx.lineTo(20, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawHead(Math.PI * 0.19);
      drawHead(Math.PI * 1.19);
      ctx.restore();
    }
    ctx.restore();

    this.hitboxes.push({ id: 'spin', shape: 'circle', cx: spinCx, cy: spinCy, r: spinR, disabled: spinDisabled });

    this._drawCircleBtn(ctx, {
      id: 'bet_plus',
      cx: 546,
      cy: row1Y,
      r: 40,
      label: '+',
      fontSize: 38,
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: '#94A3B8',
      disabled: betDisabled || st.betIndex >= st.maxBetIndex,
    });

    this._drawCircleBtn(ctx, {
      id: 'toggle_turbo',
      cx: 654,
      cy: row1Y,
      r: 36,
      icon: 'turbo',
      bgTop: st.turbo ? '#F59E0B' : '#163B63',
      bgBot: st.turbo ? '#B45309' : '#091E36',
      border: st.turbo ? '#FEF08A' : '#38BDF8',
      disabled: modalOpen,
    });
    ctx.textAlign = 'center';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = st.turbo ? '#FEF08A' : '#94A3B8';
    ctx.fillText(t.turbo, 654, row1Y + 50);

    // Row 2: Big Crystal-Clear CREDIT & BET Glass Wells (y: 1058..1138)
    this._drawDisplayWell(ctx, {
      x: 24,
      y: 1058,
      w: 326,
      h: 82,
      label: t.credit,
      labelColor: '#7DD3FC',
      value: formatMoney(st.balance, st.currency),
      valueColor: '#FFFFFF',
      border: 'rgba(56, 189, 248, 0.42)',
    });

    const activeSpinCost = st.anteBet ? st.baseBet * ANTE_BET_MULTIPLIER : st.baseBet;
    this._drawDisplayWell(ctx, {
      x: 370,
      y: 1058,
      w: 326,
      h: 82,
      label: st.anteBet ? `${t.bet} • ANTE 1.5×` : t.bet,
      labelColor: st.anteBet ? '#FACC15' : '#7DD3FC',
      value: formatMoney(activeSpinCost, st.currency),
      valueColor: '#FEF08A',
      border: st.anteBet ? 'rgba(250, 204, 21, 0.78)' : 'rgba(56, 189, 248, 0.42)',
    });

    // Row 3: Utility Action Bar (RULES | SOUND | EN/HR | FULLSCREEN) (y: 1158..1216)
    this._drawPillBtn(ctx, {
      id: 'open_info',
      x: 24,
      y: 1158,
      w: 184,
      h: 56,
      label: t.info,
      icon: 'info',
      bgTop: '#163B63',
      bgBot: '#091E36',
      border: '#38BDF8',
      textColor: '#FFFFFF',
      disabled: modalOpen,
    });
    this._drawPillBtn(ctx, {
      id: 'toggle_mute',
      x: 222,
      y: 1158,
      w: 156,
      h: 56,
      label: st.muted ? 'MUTED' : 'SOUND',
      icon: st.muted ? 'mute' : 'sound',
      bgTop: st.muted ? '#7F1D1D' : '#163B63',
      bgBot: st.muted ? '#450A0A' : '#091E36',
      border: st.muted ? '#FCA5A5' : '#38BDF8',
      textColor: '#FFFFFF',
      disabled: false,
    });
    this._drawLangPill(ctx, {
      id: 'toggle_lang',
      x: 392,
      y: 1158,
      w: 126,
      h: 56,
      lang: st.lang,
    });
    this._drawPillBtn(ctx, {
      id: 'toggle_fullscreen',
      x: 532,
      y: 1158,
      w: 164,
      h: 56,
      label: 'FULL',
      icon: 'fullscreen',
      bgTop: '#163B63',
      bgBot: '#091E36',
      border: '#FACC15',
      textColor: '#FEF08A',
      disabled: false,
    });

    ctx.restore();
  }

  // ---- MOBILE EXPANDABLE SLIDE-OVER DRAWERS (OVER THE SLOT WHEN NEEDED!) ----
  _drawMobileDrawer(ctx, st, t) {
    const type = st.mobileDrawer;
    ctx.save();

    // Tap-outside backdrop dismisses the drawer cleanly
    ctx.fillStyle = 'rgba(2, 10, 22, 0.80)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    this.hitboxes.push({ id: 'close_drawer', x: 0, y: 0, w: this.vw, h: this.vh, disabled: false });

    const dx = 36;
    const dy = 178;
    const dw = 648;
    const dh = type === 'bonus' ? 768 : 790;

    this._drawModalPlaque(ctx, dx, dy, dw, dh, {
      topColor: type === 'bonus' ? '#0C3154' : '#0B2B4B',
      botColor: '#030E1D',
      border: '#FACC15',
      glow: type === 'bonus' ? 'rgba(34, 197, 94, 0.24)' : 'rgba(56, 189, 248, 0.24)',
      radius: 26,
    });

    // Swallow clicks inside the drawer card itself so tapping empty drawer space doesn't accidentally close it
    this.hitboxes.push({ id: 'noop_drawer', x: dx, y: dy, w: dw, h: dh, disabled: false });

    // Close button top-right
    this._drawCircleBtn(ctx, {
      id: 'close_drawer',
      cx: dx + dw - 34,
      cy: dy + 36,
      r: 22,
      icon: 'close',
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: '#FEF08A',
      disabled: false,
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 24px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(
      type === 'bonus' ? 'BONUS BUY & ANTE BET' : 'HNL MATCHDAY & CATCHES',
      this.vw / 2 - 14,
      dy + 40
    );

    if (type === 'bonus') {
      const busy = st.isSpinning || (st.freeSpins && st.freeSpins.active);
      const buyDisabled = busy || st.anteBet;
      const cw = 576;
      const cxCard = dx + (dw - cw) / 2;

      this._drawFeatureCard(ctx, {
        id: 'buy_fs',
        x: cxCard,
        y: dy + 86,
        w: cw,
        h: 200,
        title: t.buyFs,
        subtitle: '100× BET  •  GUARANTEED 3–5 MARKO LIVAJA SCATTERS',
        price: formatMoney(st.baseBet * BUY_FS_MULTIPLIER, st.currency),
        gradTop: '#16A34A',
        gradMid: '#15803D',
        gradBot: '#052E16',
        border: '#86EFAC',
        disabled: buyDisabled,
        badge: 'LIVAJA SCATTER',
        iconType: 'scatter',
        sheenOffset: 0.4,
      });

      this._drawFeatureCard(ctx, {
        id: 'buy_super_fs',
        x: cxCard,
        y: dy + 306,
        w: cw,
        h: 208,
        title: t.buySuperFs,
        subtitle: `${t.superTag}  •  BOOSTED GOLDEN CROWNED BASS`,
        price: formatMoney(st.baseBet * BUY_SUPER_FS_MULTIPLIER, st.currency),
        gradTop: '#EA580C',
        gradMid: '#B91C1C',
        gradBot: '#450A0A',
        border: '#FEF08A',
        disabled: buyDisabled,
        badge: '450×  •  1,000× FISH BOOST',
        iconType: 'fishGold',
        pulse: !buyDisabled,
        sheenOffset: 1.8,
      });

      // Full-size Ante Bet Toggle Card
      const ay = dy + 534;
      const ah = 196;
      const ag = ctx.createLinearGradient(cxCard, ay, cxCard, ay + ah);
      if (st.anteBet) {
        ag.addColorStop(0, '#2563EB');
        ag.addColorStop(1, '#172554');
      } else {
        ag.addColorStop(0, '#102C4A');
        ag.addColorStop(1, '#04101F');
      }
      ctx.fillStyle = ag;
      ctx.strokeStyle = st.anteBet ? '#FACC15' : '#38BDF8';
      ctx.lineWidth = st.anteBet ? 3.5 : 2.2;
      ctx.beginPath();
      ctx.roundRect(cxCard, ay, cw, ah, 18);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '900 22px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(t.anteBet, this.vw / 2, ay + 36);
      ctx.font = '800 14px system-ui, sans-serif';
      ctx.fillStyle = st.anteBet ? '#FEF08A' : '#93C5FD';
      ctx.fillText(`${t.anteDesc}  •  +50% STAKE`, this.vw / 2, ay + 64);

      ctx.font = '900 28px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FEF08A';
      ctx.fillText(formatMoney(st.baseBet * ANTE_BET_MULTIPLIER, st.currency), this.vw / 2, ay + 106);

      // Big thumb toggle pill
      const swW = 148;
      const swH = 38;
      const swX = this.vw / 2 - swW / 2;
      const swY = ay + 138;
      ctx.fillStyle = st.anteBet ? '#22C55E' : '#334155';
      ctx.strokeStyle = st.anteBet ? '#FEF08A' : '#94A3B8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(swX, swY, swW, swH, 19);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(st.anteBet ? swX + swW - 20 : swX + 20, swY + 19, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '900 14px system-ui, sans-serif';
      ctx.fillText(st.anteBet ? 'ACTIVE' : 'OFF', st.anteBet ? swX + 56 : swX + 90, swY + 20);

      this.hitboxes.push({ id: 'toggle_ante', x: cxCard, y: ay, w: cw, h: ah, disabled: busy });
    } else {
      // HNL MATCHDAY & RECENT CATCHES DRAWER
      const cw = 576;
      const cxCard = dx + (dw - cw) / 2;

      // 20,000x MAX WIN Trophy Plaque
      ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(cxCard, dy + 86, cw, 114, 16);
      ctx.fill();
      ctx.stroke();
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.fillStyle = '#FDE047';
      ctx.fillText('MAXIMUM WIN CAP', this.vw / 2, dy + 114);
      ctx.font = '900 44px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('20,000×', this.vw / 2, dy + 160);

      // 2x2 Spec Chips
      const specs = [
        ['THEORETICAL RTP', '96.51%'],
        ['FIXED PAYLINES', '10 LINES'],
        ['TOP MONEY FISH', '1,000× GOLD BASS'],
        ['SCATTER HERO', 'MARKO LIVAJA #10'],
      ];
      const sw = (cw - 16) / 2;
      for (let i = 0; i < 4; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const sx = cxCard + col * (sw + 16);
        const sy = dy + 220 + row * 74;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, 62, 12);
        ctx.fill();
        ctx.stroke();
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(specs[i][0], sx + sw / 2, sy + 20);
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.fillStyle = '#E0F2FE';
        ctx.fillText(specs[i][1], sx + sw / 2, sy + 44);
      }

      // Recent Catches Feed
      ctx.font = '900 14px system-ui, sans-serif';
      ctx.fillStyle = '#7DD3FC';
      ctx.fillText('RECENT CATCHES', this.vw / 2, dy + 394);

      if (st.recentWins.length === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.beginPath();
        ctx.roundRect(cxCard, dy + 416, cw, 224, 14);
        ctx.fill();
        ctx.font = '700 16px system-ui, sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('Spin the reels to log your HNL catches!', this.vw / 2, dy + 528);
      } else {
        let wy = dy + 434;
        for (const item of st.recentWins.slice(0, 5)) {
          ctx.fillStyle = item.isBonus ? 'rgba(234, 88, 12, 0.30)' : 'rgba(15, 42, 74, 0.78)';
          ctx.strokeStyle = item.isBonus ? '#FB923C' : 'rgba(56, 189, 248, 0.28)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(cxCard, wy - 16, cw, 40, 10);
          ctx.fill();
          ctx.stroke();
          ctx.textAlign = 'left';
          ctx.font = '900 15px system-ui, sans-serif';
          ctx.fillStyle = item.isBonus ? '#FDBA74' : '#86EFAC';
          ctx.fillText(item.label, cxCard + 20, wy + 5);
          ctx.textAlign = 'right';
          ctx.fillStyle = '#FEF9C3';
          ctx.fillText(formatMoney(item.amount, st.currency), cxCard + cw - 20, wy + 5);
          wy += 48;
        }
      }

      // Big Emerald Demo Top-Up Button
      this._drawModalButton(ctx, {
        id: 'top_up',
        x: cxCard,
        y: dy + dh - 88,
        w: cw,
        h: 62,
        label: t.topUp,
        gradTop: '#22C55E',
        gradBot: '#15803D',
        sheen: true,
      });
    }

    ctx.restore();
  }

  _drawActionBanner(ctx, banner) {
    const p = banner.t / banner.duration;
    const scale = p < 0.16 ? easeOutBack(p / 0.16) : p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1;
    const alpha = p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1;

    const cx = this.reelArea.x + this.reelArea.w / 2;
    const cy = this.reelArea.y + this.reelArea.h / 2;
    const bw = this.isMobile ? 640 : 680;
    const bh = 116;

    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    const bg = ctx.createLinearGradient(0, -bh / 2, 0, bh / 2);
    bg.addColorStop(0, 'rgba(8, 34, 64, 0.96)');
    bg.addColorStop(1, 'rgba(2, 12, 26, 0.97)');
    ctx.fillStyle = bg;
    ctx.strokeStyle = banner.color;
    ctx.lineWidth = 4;
    ctx.shadowColor = banner.color;
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 22);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-bw / 2 + 6, -bh / 2 + 6, bw - 12, bh - 12, 17);
    ctx.stroke();
    this._drawGlassSheen(ctx, -bw / 2, -bh / 2, bw, bh, 22, 1.4, 0);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${this.isMobile ? 28 : 32}px "Arial Black", system-ui, sans-serif`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#020617';
    ctx.strokeText(banner.text, 0, banner.subtext ? -13 : 0, bw - 40);
    ctx.fillStyle = banner.color;
    ctx.fillText(banner.text, 0, banner.subtext ? -13 : 0, bw - 40);

    if (banner.subtext) {
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.fillStyle = '#E0F2FE';
      ctx.fillText(banner.subtext, 0, 24, bw - 40);
    }
    ctx.restore();
  }

  // ---- BIG / MEGA / SUPER / MAX WIN COIN FOUNTAIN OVERLAY ----
  _drawBigWinOverlay(ctx, st, t) {
    const bw = st.bigWinOverlay;
    const cx = this.vw / 2;
    const cy = this.vh / 2 - 20;

    ctx.save();
    const bgDim = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.max(this.vw, this.vh) * 0.72);
    bgDim.addColorStop(0, 'rgba(12, 32, 62, 0.72)');
    bgDim.addColorStop(1, 'rgba(2, 8, 18, 0.88)');
    ctx.fillStyle = bgDim;
    ctx.fillRect(0, 0, this.vw, this.vh);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.55);
    for (let i = 0; i < 16; i++) {
      ctx.rotate((Math.PI * 2) / 16);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-28, -460);
      ctx.lineTo(28, -460);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    for (const c of this.coins) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(Math.cos(c.rot), 1);
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(-c.r * 0.2, -c.r * 0.2, c.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const pulse = 1 + Math.sin(this.time * 8) * 0.04;
    ctx.save();
    ctx.translate(cx, cy - 66);
    ctx.scale(pulse, pulse);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${this.isMobile ? 48 : 60}px "Arial Black", "Impact", system-ui, sans-serif`;
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#450A0A';
    ctx.strokeText(bw.title, 0, 4, this.vw - 48);
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 4.5;
    ctx.strokeText(bw.title, 0, 0, this.vw - 48);
    const tg = ctx.createLinearGradient(0, -34, 0, 34);
    tg.addColorStop(0, '#FFFBEB');
    tg.addColorStop(0.45, '#FACC15');
    tg.addColorStop(1, '#EF4444');
    ctx.fillStyle = tg;
    ctx.fillText(bw.title, 0, 0, this.vw - 48);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${this.isMobile ? 60 : 72}px "Arial Black", system-ui, sans-serif`;
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#052E16';
    const valStr = formatMoney(bw.currentAmount, st.currency);
    ctx.strokeText(valStr, cx, cy + 38, this.vw - 48);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(valStr, cx, cy + 38, this.vw - 48);

    ctx.fillStyle = 'rgba(3, 18, 36, 0.78)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 170, cy + 114, 340, 34, 17);
    ctx.fill();
    ctx.stroke();
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(t.clickToStart, cx, cy + 131.5);
    ctx.restore();

    this.hitboxes.push({ id: 'dismiss_bigwin', x: 0, y: 0, w: this.vw, h: this.vh });
  }

  // ---- LUXURY MODALS (FS INTRO, FS SUMMARY, BUY CONFIRM, 4-PAGE TABBED PAYTABLE/RULES) ----
  _drawModalPlaque(ctx, x, y, w, h, { topColor = '#0D3559', botColor = '#041224', border = '#FACC15', glow = 'rgba(250, 204, 21, 0.35)', radius = 24 } = {}) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 10;

    // Outer metallic gold bevel rim
    const rimGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    rimGrad.addColorStop(0, '#FEF9C3');
    rimGrad.addColorStop(0.35, border);
    rimGrad.addColorStop(0.75, '#B45309');
    rimGrad.addColorStop(1, '#FEF08A');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 4, w + 8, h + 8, radius + 3);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Inner deep luxury gradient fill
    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    bodyGrad.addColorStop(0, topColor);
    bodyGrad.addColorStop(0.55, '#061B33');
    bodyGrad.addColorStop(1, botColor);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();

    // Subtle radial upper-center light wash inside plaque
    const wash = ctx.createRadialGradient(x + w / 2, y + 30, 20, x + w / 2, y + 30, w * 0.65);
    wash.addColorStop(0, glow);
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();

    // Crisp recessed inner hairline + gold rivets
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 7, w - 14, h - 14, radius - 5);
    ctx.stroke();

    this._drawCornerRivets(ctx, x, y, w, h, 16, 3.2);
    ctx.restore();
  }

  _drawModal(ctx, st, t) {
    const m = st.modal;
    const cx = this.vw / 2;
    const cy = this.vh / 2;
    const animP = Math.min(1, this.modalAnimT);
    const scale = animP < 1 ? 0.88 + 0.12 * easeOutBack(animP) : 1;

    ctx.save();
    // Cinematic vignette backdrop
    const backdrop = ctx.createRadialGradient(cx, cy, 80, cx, cy, Math.max(this.vw, this.vh) * 0.72);
    backdrop.addColorStop(0, `rgba(6, 22, 44, ${0.78 * animP})`);
    backdrop.addColorStop(1, `rgba(1, 6, 15, ${0.92 * animP})`);
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, this.vw, this.vh);

    // Subtle drifting golden ambient bokeh orbs behind modal
    for (let i = 0; i < 12; i++) {
      const bx = (i * 119 + this.time * (14 + (i % 4) * 5)) % this.vw;
      const by = (i * 73 + Math.sin(this.time * 0.8 + i) * 36 + this.vh) % this.vh;
      const r = 10 + (i % 4) * 9;
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.04 + (i % 3) * 0.02) * animP})`;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spring-in modal transform
    ctx.globalAlpha = Math.min(1, animP * 1.4);
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    if (m.type === 'fs_intro') {
      this._drawFsIntroModal(ctx, st, m, t);
    } else if (m.type === 'fs_summary') {
      this._drawFsSummaryModal(ctx, st, m, t);
    } else if (m.type === 'buy_confirm') {
      this._drawBuyConfirmModal(ctx, st, m, t);
    } else if (m.type === 'info') {
      this._drawInfoPaytableModal(ctx, st, m, t);
    }
    ctx.restore();
  }

  _drawFsIntroModal(ctx, st, m, t) {
    const cx = this.vw / 2;
    const cy = this.vh / 2;
    const isSuper = !!m.isSuper;
    const mob = this.isMobile;
    const w = mob ? 656 : 720;
    const h = mob ? 640 : 500;
    const x = cx - w / 2;
    const y = cy - h / 2;

    ctx.save();
    ctx.translate(cx, cy - 30);
    ctx.rotate(this.time * 0.35);
    for (let i = 0; i < 14; i++) {
      ctx.rotate((Math.PI * 2) / 14);
      ctx.fillStyle = isSuper ? 'rgba(249, 115, 22, 0.11)' : 'rgba(250, 204, 21, 0.10)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-28, -460);
      ctx.lineTo(28, -460);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    this._drawModalPlaque(ctx, x, y, w, h, {
      topColor: isSuper ? '#7F1D1D' : '#0E3A63',
      botColor: '#030E1D',
      border: isSuper ? '#FB923C' : '#FACC15',
      glow: isSuper ? 'rgba(249, 115, 22, 0.36)' : 'rgba(56, 189, 248, 0.28)',
    });

    const tagW = mob ? 330 : 290;
    const tagBg = ctx.createLinearGradient(cx - tagW / 2, y - 16, cx + tagW / 2, y + 18);
    tagBg.addColorStop(0, isSuper ? '#EA580C' : '#DC2626');
    tagBg.addColorStop(1, '#991B1B');
    ctx.fillStyle = tagBg;
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(cx - tagW / 2, y - 18, tagW, 36, 18);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 13px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF9C3';
    ctx.fillText(isSuper ? 'SUPER HNL BONUS • 1,000x BOOST' : 'SUPERSPORT HNL FREE GAMES', cx, y);

    const portraitY = mob ? y + 122 : cy - 118;
    const pGlow = ctx.createRadialGradient(cx, portraitY, 18, cx, portraitY, 112);
    pGlow.addColorStop(0, 'rgba(254, 240, 138, 0.55)');
    pGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = pGlow;
    ctx.beginPath();
    ctx.arc(cx, portraitY, 112, 0, Math.PI * 2);
    ctx.fill();

    this.sprites.drawSymbol(
      ctx,
      { symbol: 'WILD' },
      cx - 88,
      portraitY - 88,
      176,
      176,
      { time: this.time, highlight: 0.75 }
    );

    const titleY = mob ? y + 244 : cy - 6;
    ctx.font = '900 26px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(isSuper ? t.superFsIntroTitle : t.fsIntroTitle, cx, titleY, w - 48);

    const spinsY = mob ? y + 304 : cy + 50;
    ctx.font = `900 ${mob ? 52 : 54}px "Arial Black", system-ui, sans-serif`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#041224';
    const spinsHeadline = `${m.spins} ${t.freeSpins}`;
    ctx.strokeText(spinsHeadline, cx, spinsY, w - 48);
    const spGrad = ctx.createLinearGradient(cx, spinsY - 28, cx, spinsY + 28);
    spGrad.addColorStop(0, '#FFFFFF');
    spGrad.addColorStop(0.55, '#FEF08A');
    spGrad.addColorStop(1, '#F59E0B');
    ctx.fillStyle = spGrad;
    ctx.fillText(spinsHeadline, cx, spinsY, w - 48);

    const perks = [
      { top: 'WILD COLLECTOR', sub: 'Livaja reels in all Money Fish', color: '#4ADE80' },
      { top: 'EVERY 4 WILDS', sub: '+10 Free Spins • 2× / 3× / 10×', color: '#FACC15' },
      { top: isSuper ? '1000× BOOSTED' : 'UP TO 1,000×', sub: 'Golden Crowned Adriatic Bass', color: '#FB923C' },
    ];
    if (mob) {
      for (let i = 0; i < 3; i++) {
        const py = y + 356 + i * 56;
        ctx.fillStyle = 'rgba(2, 12, 26, 0.74)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(x + 34, py, w - 68, 46, 12);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.font = '900 13px system-ui, sans-serif';
        ctx.fillStyle = perks[i].color;
        ctx.fillText(perks[i].top, x + 54, py + 23.5);
        ctx.textAlign = 'right';
        ctx.font = '700 13px system-ui, sans-serif';
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(perks[i].sub, x + w - 54, py + 23.5);
      }
    } else {
      const cardW = 204;
      const gap = 14;
      const startX = cx - (cardW * 3 + gap * 2) / 2;
      for (let i = 0; i < 3; i++) {
        const px = startX + i * (cardW + gap);
        const py = cy + 92;
        ctx.fillStyle = 'rgba(2, 12, 26, 0.72)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(px, py, cardW, 56, 12);
        ctx.fill();
        ctx.stroke();
        ctx.font = '900 11.5px system-ui, sans-serif';
        ctx.fillStyle = perks[i].color;
        ctx.fillText(perks[i].top, px + cardW / 2, py + 20);
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(perks[i].sub, px + cardW / 2, py + 39, cardW - 14);
      }
    }

    this._drawModalButton(ctx, {
      id: 'modal_confirm',
      x: cx - (mob ? 260 : 225),
      y: mob ? y + h - 86 : cy + 168,
      w: mob ? 520 : 450,
      h: mob ? 64 : 58,
      label: t.clickToStart,
      gradTop: '#22C55E',
      gradBot: '#15803D',
      sheen: true,
    });
  }

  _drawFsSummaryModal(ctx, st, m, t) {
    const cx = this.vw / 2;
    const cy = this.vh / 2;
    const mob = this.isMobile;
    const w = mob ? 656 : 700;
    const h = mob ? 540 : 468;
    const x = cx - w / 2;
    const y = cy - h / 2;

    ctx.save();
    ctx.translate(cx, cy - 20);
    ctx.rotate(this.time * 0.3);
    for (let i = 0; i < 12; i++) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.11)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-30, -450);
      ctx.lineTo(30, -450);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    this._drawModalPlaque(ctx, x, y, w, h, {
      topColor: m.maxWinReached ? '#7F1D1D' : '#0E3A63',
      botColor: '#030E1D',
      border: '#FACC15',
      glow: 'rgba(250, 204, 21, 0.35)',
    });

    ctx.fillStyle = '#15803D';
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(cx - 145, y - 18, 290, 34, 17);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 13px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF9C3';
    ctx.fillText(t.totalWin, cx, y - 0.5);

    ctx.font = '900 32px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = m.maxWinReached ? '#F87171' : '#FEF08A';
    ctx.fillText(m.maxWinReached ? t.maxWinTitle : t.fsTotalTitle, cx, y + 72, w - 50);

    const plateW = w - 88;
    const plateY = y + 114;
    ctx.fillStyle = 'rgba(2, 10, 22, 0.72)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - plateW / 2, plateY, plateW, 126, 18);
    ctx.fill();
    ctx.stroke();
    this._drawGlassSheen(ctx, cx - plateW / 2, plateY, plateW, 126, 18, 3.6, 0.5);

    ctx.font = `900 ${mob ? 58 : 64}px "Arial Black", system-ui, sans-serif`;
    ctx.lineWidth = 11;
    ctx.strokeStyle = '#451A03';
    const winStr = formatMoney(m.totalWin, st.currency);
    ctx.strokeText(winStr, cx, plateY + 54, plateW - 30);
    const wg = ctx.createLinearGradient(cx, plateY + 20, cx, plateY + 86);
    wg.addColorStop(0, '#FFFBEB');
    wg.addColorStop(0.5, '#FACC15');
    wg.addColorStop(1, '#EA580C');
    ctx.fillStyle = wg;
    ctx.fillText(winStr, cx, plateY + 54, plateW - 30);

    const multX = (m.totalWin / m.baseBet).toFixed(1);
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.fillStyle = '#86EFAC';
    ctx.fillText(`${multX}× BASE BET`, cx, plateY + 102);

    const stats = [
      { label: 'SPINS PLAYED', val: String(m.spinsPlayed), col: '#7DD3FC' },
      { label: 'LIVAJA WILDS', val: String(m.wildsCollected), col: '#FEF08A' },
      { label: 'MAX MULT', val: `${LEVEL_MULTIPLIERS[m.batchLevel]}×`, col: '#FDBA74' },
    ];
    const sw = (w - 96) / 3;
    const sgap = 14;
    const sx0 = cx - (sw * 3 + sgap * 2) / 2;
    const statY = plateY + 148;
    for (let i = 0; i < 3; i++) {
      const sx = sx0 + i * (sw + sgap);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(sx, statY, sw, 86, 13);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 11px system-ui, sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(stats[i].label, sx + sw / 2, statY + 26);
      ctx.font = '900 30px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = stats[i].col;
      ctx.fillText(stats[i].val, sx + sw / 2, statY + 58);
    }

    this._drawModalButton(ctx, {
      id: 'modal_confirm',
      x: cx - (mob ? 230 : 175),
      y: y + h - 86,
      w: mob ? 460 : 350,
      h: mob ? 64 : 58,
      label: 'COLLECT & CONTINUE',
      gradTop: '#22C55E',
      gradBot: '#15803D',
      sheen: true,
    });
  }

  _drawBuyConfirmModal(ctx, st, m, t) {
    const cx = this.vw / 2;
    const cy = this.vh / 2;
    const isSuper = m.buyMode === 'superFreeSpins';
    const price = st.baseBet * (isSuper ? BUY_SUPER_FS_MULTIPLIER : BUY_FS_MULTIPLIER);
    const mob = this.isMobile;
    const w = mob ? 632 : 590;
    const h = mob ? 470 : 416;
    const x = cx - w / 2;
    const y = cy - h / 2;

    this._drawModalPlaque(ctx, x, y, w, h, {
      topColor: isSuper ? '#7F1D1D' : '#0B3A5E',
      botColor: '#030E1D',
      border: isSuper ? '#FB923C' : '#4ADE80',
      glow: isSuper ? 'rgba(249, 115, 22, 0.35)' : 'rgba(34, 197, 94, 0.28)',
    });

    this._drawCircleBtn(ctx, {
      id: 'modal_close',
      cx: x + w - 28,
      cy: y + 28,
      r: 20,
      icon: 'close',
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: 'rgba(148, 163, 184, 0.55)',
      disabled: false,
    });

    this.sprites.drawSymbol(
      ctx,
      isSuper ? { symbol: 'FISH', moneyValue: 1000 } : { symbol: 'SCATTER' },
      cx - 68,
      y + 20,
      136,
      128,
      { baseBet: st.baseBet, currency: st.currency, time: this.time, highlight: 0.65 }
    );

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 28px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(isSuper ? t.buySuperFs : t.buyFs, cx, y + 178);

    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = isSuper ? '#FDBA74' : '#86EFAC';
    ctx.fillText(
      isSuper
        ? 'Guaranteed 3–5 Livaja Scatters + Boosted 1,000× Golden Bass!'
        : 'Guaranteed 3–5 Marko Livaja Fisherman Scatters (10–20 Free Spins)!',
      cx,
      y + 214,
      w - 56
    );

    const priceY = y + 244;
    ctx.fillStyle = 'rgba(2, 10, 22, 0.78)';
    ctx.strokeStyle = isSuper ? '#FACC15' : '#4ADE80';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 190, priceY, 380, 78, 15);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 11.5px system-ui, sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(isSuper ? '450× BASE BET' : '100× BASE BET', cx, priceY + 20);

    ctx.font = '900 38px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(formatMoney(price, st.currency), cx, priceY + 53);

    const bw = mob ? 250 : 204;
    const bh = mob ? 62 : 54;
    const by = y + h - (mob ? 86 : 78);

    this._drawModalButton(ctx, {
      id: 'modal_cancel',
      x: cx - bw - 16,
      y: by,
      w: bw,
      h: bh,
      label: t.cancel,
      gradTop: '#475569',
      gradBot: '#1E293B',
      border: '#94A3B8',
    });

    this._drawModalButton(ctx, {
      id: 'modal_confirm',
      x: cx + 16,
      y: by,
      w: bw,
      h: bh,
      label: t.confirm,
      gradTop: isSuper ? '#EA580C' : '#22C55E',
      gradBot: isSuper ? '#9A3412' : '#15803D',
      sheen: true,
    });
  }

  // ---- RESPONSIVE 4-PAGE INTERACTIVE TABBED PAYTABLE & RULES MODAL ----
  _drawInfoPaytableModal(ctx, st, m, t) {
    const mob = this.isMobile;
    const px = mob ? 22 : 64;
    const py = mob ? 26 : 28;
    const pw = this.vw - px * 2;
    const ph = this.vh - py * 2;
    const page = m.page || 1;
    const totalPages = 4;

    this._drawModalPlaque(ctx, px, py, pw, ph, {
      topColor: '#0A2746',
      botColor: '#030E1D',
      border: '#FACC15',
      glow: 'rgba(56, 189, 248, 0.16)',
      radius: 22,
    });

    this._drawCircleBtn(ctx, {
      id: 'modal_close',
      cx: px + pw - 32,
      cy: py + 32,
      r: 20,
      icon: 'close',
      bgTop: '#243752',
      bgBot: '#0F1B2E',
      border: 'rgba(148, 163, 184, 0.6)',
      disabled: false,
    });

    // Clickable Top Segmented Page Tabs
    const tabLabels = mob
      ? ['PAYTABLE', 'FREE SPINS', 'FEATURES', 'PAYLINES']
      : ['1. PAYTABLE', '2. FREE SPINS', '3. FEATURES', '4. PAYLINES'];
    const tabGap = mob ? 8 : 12;
    const tabW = mob ? 140 : 190;
    const tabsTotalW = tabW * 4 + tabGap * 3;
    const tabsX = mob ? px + 18 : px + (pw - tabsTotalW) / 2;
    const tabsY = mob ? py + 62 : py + 18;

    if (mob) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '900 18px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#FEF08A';
      ctx.fillText('GAME RULES & PAYTABLE', px + 24, py + 34);
    }

    for (let i = 0; i < 4; i++) {
      const idx = i + 1;
      const active = page === idx;
      const tx = tabsX + i * (tabW + tabGap);
      const id = `info_tab_${idx}`;
      const hover = this.hoverId === id;

      ctx.save();
      const tg = ctx.createLinearGradient(tx, tabsY, tx, tabsY + 36);
      if (active) {
        tg.addColorStop(0, '#F59E0B');
        tg.addColorStop(1, '#B45309');
      } else if (hover) {
        tg.addColorStop(0, '#1D4ED8');
        tg.addColorStop(1, '#1E3A8A');
      } else {
        tg.addColorStop(0, 'rgba(15, 38, 66, 0.9)');
        tg.addColorStop(1, 'rgba(7, 22, 42, 0.9)');
      }
      ctx.fillStyle = tg;
      ctx.strokeStyle = active ? '#FEF08A' : hover ? '#7DD3FC' : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = active ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.roundRect(tx, tabsY, tabW, 36, 18);
      ctx.fill();
      ctx.stroke();

      ctx.font = `900 ${mob ? 12 : 11.5}px system-ui, sans-serif`;
      ctx.fillStyle = active ? '#FFFFFF' : '#CBD5E1';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tabLabels[i], tx + tabW / 2, tabsY + 18.5);
      ctx.restore();

      this.hitboxes.push({ id, x: tx, y: tabsY, w: tabW, h: 36, disabled: false });
    }

    const cx = px + pw / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (page === 1) {
      if (mob) {
        // MOBILE PAGE 1: 2-Column x 5-Row BIG readable Symbol Cards + WILD & SCATTER cards!
        ctx.font = '800 13px system-ui, sans-serif';
        ctx.fillStyle = '#7DD3FC';
        ctx.fillText(`${t.bet}: ${formatMoney(st.baseBet, st.currency)} • ALL PAYS LEFT TO RIGHT`, cx, py + 118);

        const gridX = px + 22;
        const gridY = py + 138;
        const gap = 12;
        const cellW = (pw - 44 - gap) / 2;
        const cellH = 128;

        for (let i = 0; i < PAYTABLE_ORDER.length; i++) {
          const symId = PAYTABLE_ORDER[i];
          const sym = SYMBOLS[symId];
          const col = i % 2;
          const row = Math.floor(i / 2);
          const sx = gridX + col * (cellW + gap);
          const sy = gridY + row * (cellH + gap);

          ctx.fillStyle = i < 5 ? 'rgba(14, 42, 74, 0.76)' : 'rgba(8, 26, 48, 0.68)';
          ctx.strokeStyle = i < 5 ? 'rgba(250, 204, 21, 0.38)' : 'rgba(56, 189, 248, 0.24)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(sx, sy, cellW, cellH, 13);
          ctx.fill();
          ctx.stroke();

          this.sprites.drawSymbol(
            ctx,
            { symbol: symId, moneyValue: symId === 'FISH' ? 20 : null },
            sx + 10,
            sy + 14,
            100,
            100,
            { baseBet: st.baseBet, currency: st.currency, time: this.time }
          );

          const shortLabel = st.lang === 'hr' ? sym.shortHr : sym.shortEn;
          ctx.textAlign = 'left';
          if (shortLabel) {
            ctx.font = '900 11px system-ui, sans-serif';
            ctx.fillStyle = '#FEF08A';
            ctx.fillText(shortLabel, sx + 120, sy + 22);
          }

          const counts = Object.keys(sym.pays).map(Number).sort((a, b) => b - a);
          counts.forEach((cnt, idx) => {
            const val = formatMoney(sym.pays[cnt] * st.baseBet, st.currency);
            const ly = sy + (shortLabel ? 46 : 32) + idx * 21;
            ctx.font = '900 14px system-ui, sans-serif';
            ctx.fillStyle = '#FACC15';
            ctx.fillText(`${cnt}×`, sx + 120, ly);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(val, sx + 154, ly);
          });
        }

        // Stacked Hero WILD & SCATTER Cards at bottom
        const heroY = gridY + 5 * (cellH + gap) + 6;
        const heroW = pw - 44;
        const drawHero = (hy, sym, title, desc, borderCol, bgCol, titleCol) => {
          ctx.fillStyle = bgCol;
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.roundRect(px + 22, hy, heroW, 114, 14);
          ctx.fill();
          ctx.stroke();
          this.sprites.drawSymbol(ctx, { symbol: sym }, px + 30, hy + 6, 102, 102, { time: this.time });
          ctx.textAlign = 'left';
          ctx.font = '900 14px "Arial Black", system-ui, sans-serif';
          ctx.fillStyle = titleCol;
          ctx.fillText(title, px + 144, hy + 26);
          ctx.font = '600 13px system-ui, sans-serif';
          ctx.fillStyle = '#E2E8F0';
          this._wrapText(ctx, desc, px + 144, hy + 48, heroW - 140, 19);
        };
        drawHero(heroY, 'WILD', 'WILD — LIVAJA #10 CAPTAIN', t.wildDesc, 'rgba(250,204,21,0.58)', 'rgba(250,204,21,0.08)', '#FEF08A');
        drawHero(heroY + 126, 'SCATTER', 'SCATTER — MARKO LIVAJA FISHERMAN', t.scatterDesc, 'rgba(251,146,60,0.62)', 'rgba(249,115,22,0.10)', '#FDBA74');
      } else {
        // DESKTOP PAGE 1: 5-Column x 2-Row Symbol Showcase
        ctx.font = '800 13px system-ui, sans-serif';
        ctx.fillStyle = '#7DD3FC';
        ctx.fillText(`${t.paytableTitle}  •  ${t.bet}: ${formatMoney(st.baseBet, st.currency)}`, cx, py + 72);

        const gridX = px + 34;
        const gridY = py + 92;
        const gapX = 12;
        const gapY = 12;
        const cellW = (pw - 68 - gapX * 4) / 5;
        const cellH = 166;

        for (let i = 0; i < PAYTABLE_ORDER.length; i++) {
          const symId = PAYTABLE_ORDER[i];
          const sym = SYMBOLS[symId];
          const col = i % 5;
          const row = Math.floor(i / 5);
          const sx = gridX + col * (cellW + gapX);
          const sy = gridY + row * (cellH + gapY);

          ctx.fillStyle = row === 0 ? 'rgba(14, 42, 74, 0.72)' : 'rgba(8, 26, 48, 0.65)';
          ctx.strokeStyle = row === 0 ? 'rgba(250, 204, 21, 0.35)' : 'rgba(56, 189, 248, 0.22)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(sx, sy, cellW, cellH, 13);
          ctx.fill();
          ctx.stroke();

          const shortLabel = st.lang === 'hr' ? sym.shortHr : sym.shortEn;
          if (shortLabel) {
            ctx.textAlign = 'center';
            ctx.font = '900 9.5px system-ui, sans-serif';
            ctx.fillStyle = '#FEF08A';
            ctx.fillText(shortLabel, sx + cellW / 2, sy + 13);
          }

          this.sprites.drawSymbol(
            ctx,
            { symbol: symId, moneyValue: symId === 'FISH' ? 20 : null },
            sx + cellW / 2 - 42,
            sy + (shortLabel ? 16 : 6),
            84,
            76,
            { baseBet: st.baseBet, currency: st.currency, time: this.time }
          );

          const counts = Object.keys(sym.pays).map(Number).sort((a, b) => b - a);
          counts.forEach((cnt, idx) => {
            const val = formatMoney(sym.pays[cnt] * st.baseBet, st.currency);
            const ly = sy + 101 + idx * 16.5;
            ctx.textAlign = 'right';
            ctx.font = '800 12.5px system-ui, sans-serif';
            ctx.fillStyle = '#FACC15';
            ctx.fillText(`${cnt}×`, sx + cellW / 2 - 12, ly);
            ctx.textAlign = 'left';
            ctx.font = '800 12.5px system-ui, sans-serif';
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(val, sx + cellW / 2 - 4, ly);
          });
        }

        const botY = py + 452;
        const heroW = (pw - 82) / 2;
        const heroH = 122;

        ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(px + 34, botY, heroW, heroH, 14);
        ctx.fill();
        ctx.stroke();
        this.sprites.drawSymbol(ctx, { symbol: 'WILD' }, px + 46, botY + 8, 106, 106, { time: this.time });
        ctx.textAlign = 'left';
        ctx.font = '900 14px "Arial Black", system-ui, sans-serif';
        ctx.fillStyle = '#FEF08A';
        ctx.fillText('WILD — LIVAJA #10 CAPTAIN', px + 166, botY + 26);
        ctx.font = '600 12.5px system-ui, sans-serif';
        ctx.fillStyle = '#E2E8F0';
        this._wrapText(ctx, t.wildDesc, px + 166, botY + 48, heroW - 146, 18);

        const scX = px + 48 + heroW;
        ctx.fillStyle = 'rgba(249, 115, 22, 0.10)';
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.6)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(scX, botY, heroW, heroH, 14);
        ctx.fill();
        ctx.stroke();
        this.sprites.drawSymbol(ctx, { symbol: 'SCATTER' }, scX + 10, botY + 6, 112, 112, { time: this.time });
        ctx.font = '900 14px "Arial Black", system-ui, sans-serif';
        ctx.fillStyle = '#FDBA74';
        ctx.fillText('SCATTER — MARKO LIVAJA FISHERMAN', scX + 132, botY + 26);
        ctx.font = '600 12.5px system-ui, sans-serif';
        ctx.fillStyle = '#E2E8F0';
        this._wrapText(ctx, t.scatterDesc, scX + 132, botY + 48, heroW - 146, 18);
      }
    } else if (page === 2) {
      // PAGE 2: MONEY SYMBOL + RETRIGGER STEPPER + FREE SPINS RULES
      const boxX = px + (mob ? 24 : 44);
      const boxW = pw - (mob ? 48 : 88);
      const topY = mob ? py + 118 : py + 76;

      ctx.fillStyle = 'rgba(20, 83, 45, 0.28)';
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.5)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(boxX, topY, boxW, mob ? 148 : 114, 15);
      ctx.fill();
      ctx.stroke();

      this.sprites.drawSymbol(
        ctx,
        { symbol: 'FISH', moneyValue: 1000 },
        boxX + 14,
        topY + (mob ? 18 : 6),
        108,
        104,
        { baseBet: st.baseBet, currency: st.currency, time: this.time, inFreeSpins: true }
      );
      ctx.textAlign = 'left';
      ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
      ctx.fillStyle = '#86EFAC';
      ctx.fillText('MONEY SYMBOL — HNL ADRIATIC FISH', boxX + 136, topY + 28, boxW - 150);
      ctx.font = '600 13.5px system-ui, sans-serif';
      ctx.fillStyle = '#E2E8F0';
      this._wrapText(
        ctx,
        'Fish paying symbols carry random cash values won during FREE SPINS whenever collected by a Marko Livaja Captain WILD: 2x, 5x, 10x, 15x, 20x, 25x, 50x, or the legendary 1,000x Golden Crowned Adriatic Bass!',
        boxX + 136,
        topY + 54,
        boxW - 154,
        21
      );

      const steps = [
        { tag: '3–5 SCATTERS', val: '10–20 FS', mult: '1×', col: '#38BDF8' },
        { tag: '4 WILDS', val: '+10 SPINS', mult: '2×', col: '#4ADE80' },
        { tag: '8 WILDS', val: '+10 SPINS', mult: '3×', col: '#C084FC' },
        { tag: '12 WILDS', val: '+10 SPINS', mult: '10×', col: '#F87171' },
      ];
      const stepY = topY + (mob ? 168 : 134);
      if (mob) {
        const sw = (boxW - 16) / 2;
        for (let i = 0; i < 4; i++) {
          const sx = boxX + (i % 2) * (sw + 16);
          const sy = stepY + Math.floor(i / 2) * 98;
          ctx.fillStyle = 'rgba(6, 24, 46, 0.85)';
          ctx.strokeStyle = steps[i].col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(sx, sy, sw, 86, 13);
          ctx.fill();
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.font = '800 11.5px system-ui, sans-serif';
          ctx.fillStyle = steps[i].col;
          ctx.fillText(steps[i].tag, sx + sw / 2, sy + 20);
          ctx.font = '900 24px "Arial Black", system-ui, sans-serif';
          ctx.fillStyle = '#FEF08A';
          ctx.fillText(steps[i].mult, sx + sw / 2, sy + 48);
          ctx.font = '700 12px system-ui, sans-serif';
          ctx.fillStyle = '#CBD5E1';
          ctx.fillText(steps[i].val, sx + sw / 2, sy + 71);
        }
      } else {
        const sw = (boxW - 48) / 4;
        for (let i = 0; i < 4; i++) {
          const sx = boxX + i * (sw + 16);
          ctx.fillStyle = 'rgba(6, 24, 46, 0.85)';
          ctx.strokeStyle = steps[i].col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(sx, stepY, sw, 82, 13);
          ctx.fill();
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.font = '800 10.5px system-ui, sans-serif';
          ctx.fillStyle = steps[i].col;
          ctx.fillText(steps[i].tag, sx + sw / 2, stepY + 20);
          ctx.font = '900 22px "Arial Black", system-ui, sans-serif';
          ctx.fillStyle = '#FEF08A';
          ctx.fillText(steps[i].mult, sx + sw / 2, stepY + 46);
          ctx.font = '700 11px system-ui, sans-serif';
          ctx.fillStyle = '#CBD5E1';
          ctx.fillText(steps[i].val, sx + sw / 2, stepY + 68);
          if (i < 3) {
            ctx.fillStyle = '#FACC15';
            ctx.font = '900 16px system-ui, sans-serif';
            ctx.fillText('→', sx + sw + 8, stepY + 42);
          }
        }
      }

      const rules = [
        'Base Game 2-Scatter Rescues: If 2 Marko Livaja Scatters can move down 1 row, a Nudge Respin can trigger; or a Golden Fishing Hook pulls up a reel to reveal a 3rd Scatter!',
        'Multiple Livaja WILDs on the same Free Spin EACH collect every Money Fish on screen multiplied by the active batch multiplier.',
        'Retriggered +10 Free Spins play after the current batch finishes, with the upgraded multiplier active (max 3 retriggers).',
        'Random Free Spins Modifiers: HNL Bazooka transforms symbols into Fish when WILD lands with 0 Fish; Torcida Flare drops extra Fish; Golden Hook pulls reels up for WILD/Fish!',
      ];
      let ry = mob ? stepY + 216 : py + 314;
      const rh = mob ? 104 : 56;
      for (const rText of rules) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(boxX, ry, boxW, rh, 11);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(boxX + 20, ry + rh / 2, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.font = `600 ${mob ? 14.5 : 13}px system-ui, sans-serif`;
        ctx.fillStyle = '#F1F5F9';
        this._wrapText(ctx, rText, boxX + 36, ry + (mob ? 24 : 20), boxW - 54, mob ? 22 : 19);
        ry += rh + (mob ? 14 : 9);
      }
    } else if (page === 3) {
      // PAGE 3: SPECIAL FEATURES & BUY OPTIONS (2x2 Desktop OR Stacked 1x4 Mobile!)
      const boxX = px + (mob ? 24 : 44);
      const gap = mob ? 16 : 18;
      const cw = mob ? pw - 48 : (pw - 88 - gap) / 2;
      const ch = mob ? 222 : 224;
      const startY = mob ? py + 120 : py + 86;

      const cards = [
        {
          title: 'ANTE BET (+50% STAKE)',
          badge: `ACTIVE STAKE: ${formatMoney(st.baseBet * ANTE_BET_MULTIPLIER, st.currency)}`,
          color: '#38BDF8',
          sym: { symbol: 'SCATTER' },
          desc: 'Increases bet by 50% (1.5×) while keeping paytable values anchored to base bet. Extra Marko Livaja Fisherman SCATTERS are added to the reels, doubling natural Free Spins odds!',
        },
        {
          title: 'BUY FREE SPINS (100×)',
          badge: `COST: ${formatMoney(st.baseBet * BUY_FS_MULTIPLIER, st.currency)}`,
          color: '#4ADE80',
          sym: { symbol: 'WILD' },
          desc: 'Instantly launch a triggering spin guaranteed to land 3, 4, or 5 Marko Livaja Fisherman Scatters for 10, 15, or 20 Free Spins with Catch & Collect and progressive retrigger trail.',
        },
        {
          title: 'BUY SUPER FREE SPINS (450×)',
          badge: `COST: ${formatMoney(st.baseBet * BUY_SUPER_FS_MULTIPLIER, st.currency)}`,
          color: '#FB923C',
          sym: { symbol: 'FISH', moneyValue: 1000 },
          desc: 'Instantly enter SUPER FREE SPINS where the frequency of hitting the legendary 1,000× Golden Crowned Adriatic Bass Money Symbol is massively boosted!',
        },
        {
          title: 'MAX WIN CAP — 20,000×',
          badge: `MAX PAYOUT: ${formatMoney(st.baseBet * 20000, st.currency)}`,
          color: '#FACC15',
          sym: { symbol: 'TROPHY' },
          desc: 'Maximum total win per round is capped at 20,000× base bet. If reached during Free Spins, the round immediately completes and awards the full 20,000× prize.',
        },
      ];

      for (let i = 0; i < 4; i++) {
        const col = mob ? 0 : i % 2;
        const row = mob ? i : Math.floor(i / 2);
        const cxCard = boxX + col * (cw + gap);
        const cyCard = startY + row * (ch + gap);
        const c = cards[i];

        ctx.fillStyle = 'rgba(7, 25, 48, 0.84)';
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(cxCard, cyCard, cw, ch, 16);
        ctx.fill();
        ctx.stroke();

        this.sprites.drawSymbol(ctx, c.sym, cxCard + 16, cyCard + 18, 92, 92, {
          baseBet: st.baseBet,
          currency: st.currency,
          time: this.time,
        });

        ctx.textAlign = 'left';
        ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
        ctx.fillStyle = c.color;
        ctx.fillText(c.title, cxCard + 122, cyCard + 38, cw - 138);

        ctx.fillStyle = 'rgba(2, 10, 22, 0.72)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(cxCard + 122, cyCard + 54, cw - 142, 26, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = '800 11.5px system-ui, sans-serif';
        ctx.fillStyle = '#FEF08A';
        ctx.fillText(c.badge, cxCard + 132, cyCard + 67.5);

        ctx.font = `600 ${mob ? 14 : 13}px system-ui, sans-serif`;
        ctx.fillStyle = '#E2E8F0';
        this._wrapText(ctx, c.desc, cxCard + 22, cyCard + 124, cw - 44, mob ? 21 : 19);
      }
    } else {
      // PAGE 4: 10 FIXED PAYLINES MINI REEL CARDS (5x2 Desktop OR 2x5 Mobile!) + RTP SUMMARY
      ctx.font = `800 ${mob ? 13 : 14}px system-ui, sans-serif`;
      ctx.fillStyle = '#7DD3FC';
      ctx.fillText('10 FIXED PAYLINES — PAYS LEFT TO RIGHT • HIGHEST WIN PER LINE', cx, mob ? py + 118 : py + 76);

      const colsCount = mob ? 2 : 5;
      const gridX = px + (mob ? 24 : 44);
      const gapX = 14;
      const gapY = mob ? 12 : 16;
      const cardW = (pw - (mob ? 48 : 88) - gapX * (colsCount - 1)) / colsCount;
      const cardH = mob ? 136 : 136;
      const startY = mob ? py + 138 : py + 104;

      for (let i = 0; i < PAYLINES.length; i++) {
        const col = i % colsCount;
        const row = Math.floor(i / colsCount);
        const gx = gridX + col * (cardW + gapX);
        const gy = startY + row * (cardH + gapY);
        const pattern = PAYLINES[i];
        const color = PAYLINE_COLORS[i];

        ctx.fillStyle = 'rgba(7, 25, 48, 0.85)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(gx, gy, cardW, cardH, 13);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(gx + 10, gy + 10, 56, 20, 10);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.font = '900 10.5px system-ui, sans-serif';
        ctx.fillStyle = '#020617';
        ctx.fillText(`LINE ${i + 1}`, gx + 38, gy + 20.5);

        const cellS = mob ? 26 : 24;
        const cellGap = mob ? 5 : 4;
        const miniW = 5 * cellS + 4 * cellGap;
        const mx = gx + (cardW - miniW) / 2;
        const my = gy + 38;

        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 5; c++) {
            const active = pattern[c] === r;
            ctx.fillStyle = active ? color : 'rgba(148, 163, 184, 0.18)';
            ctx.beginPath();
            ctx.roundRect(mx + c * (cellS + cellGap), my + r * (cellS + cellGap), cellS, cellS, 5);
            ctx.fill();
          }
        }
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let c = 0; c < 5; c++) {
          const lx = mx + c * (cellS + cellGap) + cellS / 2;
          const ly = my + pattern[c] * (cellS + cellGap) + cellS / 2;
          if (c === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        ctx.stroke();
        ctx.restore();
      }

      const sumY = mob ? startY + 5 * (cardH + gapY) + 10 : py + 412;
      const sumW = pw - (mob ? 48 : 88);
      ctx.fillStyle = 'rgba(2, 12, 26, 0.78)';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(gridX, sumY, sumW, mob ? 196 : 150, 15);
      ctx.fill();
      ctx.stroke();

      const infoRows = [
        ['THEORETICAL RTP', '96.51% (Base, Ante Bet, Buy FS & Buy Super FS)'],
        ['BET LIMITS', 'Min €0.10 • Max €375.00 • Max Win 20,000× Base Bet'],
        ['CONTROLS', 'SPACE / ENTER Spin or Quick-Stop • I Rules • M Mute'],
        ['EMBED MODE', 'HTML5 Canvas Demo Credits — Ready for 3rd-Party Sites'],
      ];
      let iry = sumY + (mob ? 32 : 26);
      for (const [k, v] of infoRows) {
        ctx.textAlign = 'left';
        ctx.font = '900 11.5px system-ui, sans-serif';
        ctx.fillStyle = '#FACC15';
        ctx.fillText(k, gridX + 20, iry);
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(v, gridX + (mob ? 154 : 206), iry, sumW - (mob ? 174 : 226));
        iry += mob ? 42 : 32;
      }
    }

    // Bottom Emerald Vector Navigation Controls (<  X  >) + Page X/4
    this._drawCircleBtn(ctx, {
      id: 'info_prev',
      cx: px + 68,
      cy: py + ph - 38,
      r: 22,
      icon: 'prev',
      bgTop: '#22C55E',
      bgBot: '#15803D',
      border: '#FEF08A',
      disabled: false,
    });
    this._drawCircleBtn(ctx, {
      id: 'modal_close',
      cx: px + 124,
      cy: py + ph - 38,
      r: 22,
      icon: 'close',
      bgTop: '#166534',
      bgBot: '#052E16',
      border: '#86EFAC',
      disabled: false,
    });
    this._drawCircleBtn(ctx, {
      id: 'info_next',
      cx: px + 180,
      cy: py + ph - 38,
      r: 22,
      icon: 'next',
      bgTop: '#22C55E',
      bgBot: '#15803D',
      border: '#FEF08A',
      disabled: false,
    });

    ctx.textAlign = 'right';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`Page ${page} / ${totalPages}`, px + pw - 38, py + ph - 38);
  }

  _drawModalButton(ctx, { id, x, y, w, h, label, gradTop, gradBot, border = '#FEF08A', sheen = false }) {
    const hover = this.hoverId === id;
    const pressed = this.pressedId === id;
    ctx.save();
    if (pressed) {
      ctx.translate(0, 2);
    } else if (hover) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.scale(1.03, 1.03);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }

    ctx.shadowColor = hover ? border : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = hover ? 20 : 12;
    ctx.shadowOffsetY = 4;
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, gradTop);
    g.addColorStop(1, gradBot);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 15);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Upper gloss highlight
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h * 0.42, 11);
    ctx.fill();

    ctx.strokeStyle = hover ? '#FFFFFF' : border;
    ctx.lineWidth = hover ? 3.2 : 2.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 15);
    ctx.stroke();

    if (sheen) {
      this._drawGlassSheen(ctx, x, y, w, h, 15, 3.2, 0.2);
    }

    ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(2, 10, 22, 0.55)';
    ctx.strokeText(label, x + w / 2, y + h / 2 + 1, w - 28);
    ctx.fillText(label, x + w / 2, y + h / 2 + 1, w - 28);
    ctx.restore();

    this.hitboxes.push({ id, x, y, w, h, disabled: false });
  }

  _wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let curY = y;
    for (let n = 0; n < words.length; n++) {
      const test = line + words[n] + ' ';
      if (ctx.measureText(test).width > maxWidth && n > 0) {
        ctx.fillText(line.trim(), x, curY);
        line = words[n] + ' ';
        curY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line.trim()) ctx.fillText(line.trim(), x, curY);
    return curY + lineHeight;
  }
}
