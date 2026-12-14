// High-DPI Offscreen-Cached Canvas 2D Sprite & Asset Engine for Big Bass HNL
// Combines bespoke Marko Livaja Fisherman & Poljud Stadium artwork with crisp layered vector Canvas 2D sprites

import { formatMoney } from './config.js';

const SPRITE_SIZE = 220; // High-DPI internal sprite cache resolution

function createOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx && typeof ctx.roundRect !== 'function') {
    ctx.roundRect = function roundRectPolyfill(x, y, rw, rh, radii = 0) {
      const r = Math.min(typeof radii === 'number' ? radii : radii[0] || 0, Math.abs(rw) / 2, Math.abs(rh) / 2);
      this.moveTo(x + r, y);
      this.arcTo(x + rw, y, x + rw, y + rh, r);
      this.arcTo(x + rw, y + rh, x, y + rh, r);
      this.arcTo(x, y + rh, x, y, r);
      this.arcTo(x, y, x + rw, y, r);
      this.closePath();
      return this;
    };
  }
  return c;
}

// Fast corner flood-fill chroma key for painted icons on clean deep midnight-navy (#041b2d)
// Preserves dark interior details while giving crisp feathered alpha around silhouettes & water ripples!
function keyDarkBorderToAlpha(img, tolerance = 46) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = createOffscreen(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Sample average border background color from the 4 corners
  const corners = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4,
  ];
  let bgR = 0, bgG = 0, bgB = 0;
  for (const idx of corners) {
    bgR += d[idx];
    bgG += d[idx + 1];
    bgB += d[idx + 2];
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  const isBg = (p) => {
    const i = p * 4;
    const dr = d[i] - bgR;
    const dg = d[i + 1] - bgG;
    const db = d[i + 2] - bgB;
    return dr * dr + dg * dg + db * db < tolerance * tolerance;
  };

  const visited = new Uint8Array(w * h);
  const mask = new Uint8Array(w * h);
  const stack = [];

  const pushIfBg = (x, y) => {
    const p = y * w + x;
    if (!visited[p] && isBg(p)) {
      visited[p] = 1;
      mask[p] = 1;
      stack.push(p);
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(0, y);
    pushIfBg(w - 1, y);
  }

  while (stack.length > 0) {
    const p = stack.pop();
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) pushIfBg(x - 1, y);
    if (x < w - 1) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y < h - 1) pushIfBg(x, y + 1);
  }

  // Zero alpha on flood-filled background, soft 2px feather on boundary pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p]) {
        d[p * 4 + 3] = 0;
      } else {
        let nearBg = false;
        for (let oy = -2; oy <= 2 && !nearBg; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= h) continue;
          for (let ox = -2; ox <= 2; ox++) {
            const nx = x + ox;
            if (nx < 0 || nx >= w) continue;
            if (mask[ny * w + nx]) {
              nearBg = true;
              break;
            }
          }
        }
        if (nearBg) {
          const i = p * 4;
          const dr = d[i] - bgR;
          const dg = d[i + 1] - bgG;
          const db = d[i + 2] - bgB;
          const dist = Math.sqrt(dr * dr + dg * dg + db * db);
          if (dist < tolerance + 38) {
            d[i + 3] = Math.min(255, Math.max(0, Math.round(((dist - (tolerance - 6)) / 44) * 255)));
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export class SpriteBank {
  constructor(assetSources = {}) {
    this.assetSources = assetSources;
    this.images = {
      bg: null,
      scatter: null,
      scatterKeyed: null,
      wild: null,
      painted: {}, // Keyed painted symbol sprites: TROPHY, BALL, ROD, KITBOX, FISH_4
    };
    this.cache = new Map();
    this._buildProceduralCache();
  }

  async loadAssets(onUpdate) {
    const loadOne = (src) =>
      new Promise((resolve) => {
        if (!src) return resolve(null);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });

    const [bg, scatter, wild, trophy, flare, rod, referee, fishSchool, fishGold] = await Promise.all([
      loadOne(this.assetSources.bg),
      loadOne(this.assetSources.scatter),
      loadOne(this.assetSources.wild),
      loadOne(this.assetSources.trophy),
      loadOne(this.assetSources.flare),
      loadOne(this.assetSources.rod),
      loadOne(this.assetSources.referee),
      loadOne(this.assetSources.fishSchool),
      loadOne(this.assetSources.fishGold),
    ]);

    const tryKey = (img, tol = 46) => {
      if (!img) return null;
      try {
        return keyDarkBorderToAlpha(img, tol);
      } catch {
        return img;
      }
    };

    this.images.bg = bg;
    this.images.scatter = scatter;
    this.images.scatterKeyed = tryKey(scatter, 44);
    this.images.wild = wild;
    if (trophy) this.images.painted.TROPHY = tryKey(trophy, 46);
    if (flare) this.images.painted.BALL = tryKey(flare, 38);
    if (rod) this.images.painted.ROD = tryKey(rod, 44);
    if (referee) this.images.painted.KITBOX = tryKey(referee, 44);
    if (fishSchool) this.images.painted.FISH_SCHOOL = tryKey(fishSchool, 46);
    if (fishGold) this.images.painted.FISH_5 = tryKey(fishGold, 48);

    if (onUpdate) onUpdate();
  }

  // Distinct species & escalating size per value tier:
  // 0 (2x) tiny silver-aqua -> 1 (5x) emerald bass -> 2 (10x/15x) cobalt šahovnica derby bass ->
  // 3 (20x/25x) big coral-gold trophy -> 4 (50x) HUGE purple-gold monster -> 5 (1000x) Painted Golden Crowned King!
  getFishDrawable(tier) {
    if (tier >= 5 && this.images.painted.FISH_5) return this.images.painted.FISH_5;
    return this.cache.get(`FISH_${Math.min(5, Math.max(0, tier))}`);
  }

  _buildProceduralCache() {
    this.cache.set('TROPHY', this._makeTrophyFloat());
    this.cache.set('BALL', this._makeHnlBall());
    this.cache.set('ROD', this._makeGoldenBootRod());
    this.cache.set('KITBOX', this._makeCaptainKitBox());
    this.cache.set('A', this._makeRoyal('A', '#E879F9', '#9333EA', '#4C1D95'));
    this.cache.set('K', this._makeRoyal('K', '#60A5FA', '#2563EB', '#1E3A8A'));
    this.cache.set('Q', this._makeRoyal('Q', '#FB7185', '#E11D48', '#881337'));
    this.cache.set('J', this._makeRoyal('J', '#4ADE80', '#16A34A', '#14532D'));
    this.cache.set('10', this._makeRoyal('10', '#FDE047', '#EA580C', '#7C2D12', true));
    // 6 dramatically distinct Money Fish tiers (0: 2x, 1: 5x, 2: 10x/15x, 3: 20x/25x, 4: 50x Monster, 5: 1000x King)
    for (let t = 0; t <= 5; t++) {
      this.cache.set(`FISH_${t}`, this._makeFishTier(t));
    }
  }

  // ---- SYMBOL 1: HNL CHAMPIONSHIP TROPHY FLOAT (Top 200x symbol) ----
  _makeTrophyFloat() {
    const c = createOffscreen(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');
    const cx = SPRITE_SIZE / 2;
    const cy = SPRITE_SIZE / 2;

    // Concentric Adriatic water ripples
    for (let i = 3; i >= 1; i--) {
      ctx.save();
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.18 + (3 - i) * 0.14})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 16, 36 + i * 21, 13 + i * 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Tilted iconic Big Bass float + HNL Golden Cup top!
    ctx.save();
    ctx.translate(cx, cy - 4);
    ctx.rotate(0.28);

    // Lower float stem
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(0, 74);
    ctx.stroke();

    // Bottom red tip
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, 74, 7, 0, Math.PI * 2);
    ctx.fill();

    // Main glossy bobber body (emerald/red/Croatian šahovnica belly!)
    const bodyGrad = ctx.createRadialGradient(-12, -10, 6, 0, 0, 48);
    bodyGrad.addColorStop(0, '#FEF08A');
    bodyGrad.addColorStop(0.35, '#22C55E');
    bodyGrad.addColorStop(0.75, '#15803D');
    bodyGrad.addColorStop(1, '#064E3B');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 4, 34, 44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Croatian red-white šahovnica band across middle of float!
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 4, 32, 42, 0, 0, Math.PI * 2);
    ctx.clip();
    const sq = 10;
    for (let r = 0; r < 2; r++) {
      for (let col = -4; col <= 4; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#DC2626' : '#FFFFFF';
        ctx.fillRect(col * sq, -6 + r * sq, sq, sq);
      }
    }
    // Lower glossy red dome
    const lowGrad = ctx.createLinearGradient(0, 14, 0, 48);
    lowGrad.addColorStop(0, '#EF4444');
    lowGrad.addColorStop(1, '#991B1B');
    ctx.fillStyle = lowGrad;
    ctx.fillRect(-36, 14, 72, 36);
    ctx.restore();

    // Specular highlight curve on float
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(-13, -12, 9, 22, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Golden HNL Championship Cup finial on top of the float!
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 3.5;
    // Cup stem
    ctx.fillRect(-6, -54, 12, 16);
    ctx.strokeRect(-6, -54, 12, 16);
    // Cup bowl
    const cupGrad = ctx.createLinearGradient(-22, -84, 22, -52);
    cupGrad.addColorStop(0, '#FEF9C3');
    cupGrad.addColorStop(0.5, '#FACC15');
    cupGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = cupGrad;
    ctx.beginPath();
    ctx.moveTo(-22, -84);
    ctx.lineTo(22, -84);
    ctx.quadraticCurveTo(18, -52, 0, -50);
    ctx.quadraticCurveTo(-18, -52, -22, -84);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Trophy handles
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(-20, -72, 9, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(20, -72, 9, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();

    // Star sparkle on trophy
    this._drawSparkle(ctx, 16, -78, 12, '#FFFFFF');
    ctx.restore();

    return c;
  }

  // ---- SYMBOL 2: HNL WINGED MATCH BALL (100x symbol — football x dragonfly!) ----
  _makeHnlBall() {
    const c = createOffscreen(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');
    const cx = SPRITE_SIZE / 2;
    const cy = SPRITE_SIZE / 2;

    // Iridescent turquoise dragonfly/seagull wings behind the ball
    const drawWing = (side, angle, scale) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(side, 1);
      ctx.rotate(angle);
      const wg = ctx.createLinearGradient(0, 0, 88 * scale, -18 * scale);
      wg.addColorStop(0, 'rgba(56, 189, 248, 0.92)');
      wg.addColorStop(0.55, 'rgba(186, 230, 253, 0.78)');
      wg.addColorStop(1, 'rgba(244, 114, 182, 0.72)');
      ctx.fillStyle = wg;
      ctx.strokeStyle = '#0C4A6E';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.quadraticCurveTo(58 * scale, -30 * scale, 92 * scale, -10 * scale);
      ctx.quadraticCurveTo(78 * scale, 18 * scale, 14, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Wing veins
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(20, 2);
      ctx.lineTo(80 * scale, -7 * scale);
      ctx.stroke();
      ctx.restore();
    };
    drawWing(-1, -0.35, 1.0);
    drawWing(1, -0.35, 1.0);
    drawWing(-1, 0.28, 0.82);
    drawWing(1, 0.28, 0.82);

    // Glossy 3D HNL Match Ball
    const R = 52;
    const ballGrad = ctx.createRadialGradient(cx - 18, cy - 20, 6, cx, cy, R);
    ballGrad.addColorStop(0, '#FFFFFF');
    ballGrad.addColorStop(0.65, '#E2E8F0');
    ballGrad.addColorStop(1, '#94A3B8');
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = ballGrad;
    ctx.fill();
    ctx.clip();

    // Central Croatian crimson pentagon + outer navy pentagons
    const drawPent = (px, py, rad, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const x = px + Math.cos(a) * rad;
        const y = py + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Seam lines
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
      drawPent(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46, 17, i % 2 === 0 ? '#1D4ED8' : '#DC2626');
    }
    drawPent(cx, cy, 20, '#DC2626');

    // Subtle checker accents inside center pentagon
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - 8, cy - 8, 8, 8);
    ctx.fillRect(cx, cy, 8, 8);

    // Specular shine
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx - 18, cy - 22, 16, 9, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ball outer rim
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    this._drawSparkle(ctx, cx + 36, cy - 36, 14, '#FEF08A');
    return c;
  }

  // ---- SYMBOL 3: GOLDEN BOOT FISHING ROD (50x symbol) ----
  _makeGoldenBootRod() {
    const c = createOffscreen(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');

    // Curved fishing rod arc
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(175, 165);
    ctx.quadraticCurveTo(132, 34, 34, 48);
    ctx.stroke();

    const rodGrad = ctx.createLinearGradient(34, 48, 175, 165);
    rodGrad.addColorStop(0, '#FDE68A');
    rodGrad.addColorStop(0.5, '#B45309');
    rodGrad.addColorStop(1, '#78350F');
    ctx.strokeStyle = rodGrad;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(175, 165);
    ctx.quadraticCurveTo(132, 34, 34, 48);
    ctx.stroke();

    // Blue & white Hajduk grip bands on handle
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(162, 134);
    ctx.lineTo(174, 163);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(166, 144);
    ctx.lineTo(170, 154);
    ctx.stroke();

    // Fishing line hanging down from rod tip
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(34, 48);
    ctx.lineTo(34, 138);
    ctx.stroke();

    // Shiny Golden Football Boot charm hanging on the hook!
    ctx.save();
    ctx.translate(48, 148);
    ctx.rotate(-0.18);
    const bootGrad = ctx.createLinearGradient(-22, -16, 28, 22);
    bootGrad.addColorStop(0, '#FEF08A');
    bootGrad.addColorStop(0.5, '#F59E0B');
    bootGrad.addColorStop(1, '#92400E');
    ctx.fillStyle = bootGrad;
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-22, -20);
    ctx.lineTo(-2, -20);
    ctx.lineTo(4, 0);
    ctx.lineTo(34, 8);
    ctx.quadraticCurveTo(38, 22, 22, 22);
    ctx.lineTo(-22, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cleat studs
    ctx.fillStyle = '#F8FAFC';
    for (const sx of [-15, -3, 9, 21]) {
      ctx.fillRect(sx, 21, 5, 6);
    }
    ctx.restore();

    // Golden spinning reel mounted on rod
    const reelGrad = ctx.createRadialGradient(118, 108, 4, 126, 118, 30);
    reelGrad.addColorStop(0, '#FEF08A');
    reelGrad.addColorStop(0.55, '#F59E0B');
    reelGrad.addColorStop(1, '#92400E');
    ctx.fillStyle = reelGrad;
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(124, 118, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner cyan spool
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.arc(124, 118, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crank handle
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(124, 118);
    ctx.lineTo(96, 134);
    ctx.stroke();
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.arc(93, 136, 8, 0, Math.PI * 2);
    ctx.fill();

    this._drawSparkle(ctx, 134, 96, 11, '#FFFFFF');
    ctx.restore();

    return c;
  }

  // ---- SYMBOL 4: CAPTAIN'S HNL TACKLE & KIT BOX (50x symbol) ----
  _makeCaptainKitBox() {
    const c = createOffscreen(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');

    ctx.save();
    ctx.translate(110, 118);

    // Open crimson lid
    const lidGrad = ctx.createLinearGradient(-72, -88, 35, -18);
    lidGrad.addColorStop(0, '#F87171');
    lidGrad.addColorStop(0.6, '#DC2626');
    lidGrad.addColorStop(1, '#991B1B');
    ctx.fillStyle = lidGrad;
    ctx.strokeStyle = '#450A0A';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-66, -16);
    ctx.lineTo(-78, -74);
    ctx.quadraticCurveTo(-80, -86, -64, -88);
    ctx.lineTo(14, -76);
    ctx.quadraticCurveTo(26, -74, 24, -60);
    ctx.lineTo(14, -8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Croatian checkerboard emblem on open lid
    for (let r = 0; r < 2; r++) {
      for (let col = 0; col < 4; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#FFFFFF' : '#B91C1C';
        ctx.fillRect(-62 + col * 15, -72 + r * 14, 15, 14);
      }
    }

    // Main dark navy/slate tackle box body
    const boxGrad = ctx.createLinearGradient(-64, -8, 68, 62);
    boxGrad.addColorStop(0, '#334155');
    boxGrad.addColorStop(0.5, '#1E293B');
    boxGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = boxGrad;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-64, -10);
    ctx.lineTo(66, 2);
    ctx.lineTo(60, 56);
    ctx.quadraticCurveTo(58, 66, 44, 66);
    ctx.lineTo(-48, 56);
    ctx.quadraticCurveTo(-60, 54, -62, 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner golden tray brimming with captain's armband, whistle, and lures!
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.moveTo(-54, -8);
    ctx.lineTo(58, 2);
    ctx.lineTo(44, -22);
    ctx.lineTo(-44, -30);
    ctx.closePath();
    ctx.fill();

    // Bright Yellow Captain Armband with 'C' peeking out!
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#854D0E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-42, -32, 34, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1E293B';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C', -25, -19);

    // Emerald & orange fishing lures
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.ellipse(14, -16, 18, 9, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.ellipse(34, -8, 15, 8, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gold front latch clasp
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-8, 12, 22, 20, 5);
    ctx.fill();
    ctx.stroke();

    this._drawSparkle(ctx, 48, -22, 12, '#FEF08A');
    ctx.restore();
    return c;
  }

  // ---- SYMBOL 5: 6 DRAMATICALLY DISTINCT PAINTERLY HNL MONEY FISH TIERS ----
  // Bigger cash amounts = visibly much larger body, richer species silhouette, detailed scales, glowing fins & crown!
  _makeFishTier(tier) {
    const S = 260;
    const c = createOffscreen(S, S);
    const ctx = c.getContext('2d');
    const cx = S / 2;
    const cy = S * 0.44; // Positioned cleanly above the cash pill!

    // Tier visual profiles: dramatic progression in size, fatness, palette, armor scales & prestige!
    const profiles = [
      // Tier 0 (2x): Tiny, slim, humble silver-aqua baby sardine
      {
        scale: 0.56,
        bodyH: 22,
        bodyTop: '#E0F2FE',
        bodyMid: '#38BDF8',
        bodyBot: '#0369A1',
        belly: '#F8FAFC',
        finTop: '#BAE6FD',
        finBot: '#0284C7',
        outline: '#082F49',
        scaleColor: 'rgba(255,255,255,0.28)',
        stripeColor: 'rgba(224,242,254,0.45)',
        spikyFins: false,
        checkerDorsal: false,
        goldArmor: false,
        crowned: false,
        bubbles: 1,
        sparkles: 0,
      },
      // Tier 1 (5x): Lively plump bright lime-emerald Adriatic Brancin
      {
        scale: 0.74,
        bodyH: 28,
        bodyTop: '#D9F99D',
        bodyMid: '#22C55E',
        bodyBot: '#15803D',
        belly: '#FEF9C3',
        finTop: '#FEF08A',
        finBot: '#EAB308',
        outline: '#052E16',
        scaleColor: 'rgba(254,249,195,0.34)',
        stripeColor: 'rgba(20,83,45,0.45)',
        spikyFins: false,
        checkerDorsal: false,
        goldArmor: false,
        crowned: false,
        bubbles: 2,
        sparkles: 1,
      },
      // Tier 2 (10x / 15x): Strong medium-large Cobalt & Croatian Šahovnica-finned Derby Bass
      {
        scale: 0.90,
        bodyH: 32,
        bodyTop: '#67E8F9',
        bodyMid: '#2563EB',
        bodyBot: '#1E3A8A',
        belly: '#E0F2FE',
        finTop: '#FDBA74',
        finBot: '#EA580C',
        outline: '#0F172A',
        scaleColor: 'rgba(186,230,253,0.42)',
        stripeColor: 'rgba(255,255,255,0.52)',
        spikyFins: true,
        checkerDorsal: true,
        goldArmor: false,
        crowned: false,
        bubbles: 2,
        sparkles: 2,
      },
      // Tier 3 (20x / 25x): BIG chunky muscular Crimson-Coral & Blazing Gold HNL Trophy Snapper
      {
        scale: 1.06,
        bodyH: 37,
        bodyTop: '#FCA5A5',
        bodyMid: '#EF4444',
        bodyBot: '#991B1B',
        belly: '#FEF08A',
        finTop: '#FEF08A',
        finBot: '#D97706',
        outline: '#450A0A',
        scaleColor: 'rgba(254,240,138,0.52)',
        stripeColor: 'rgba(254,240,138,0.68)',
        spikyFins: true,
        checkerDorsal: true,
        goldArmor: true,
        crowned: false,
        bubbles: 3,
        sparkles: 3,
      },
      // Tier 4 (50x): MASSIVE Royal-Purple & Molten-Gold Adriatic Monster Trophy Bass!
      {
        scale: 1.21,
        bodyH: 41,
        bodyTop: '#F5D0FE',
        bodyMid: '#A855F7',
        bodyBot: '#581C87',
        belly: '#FEF08A',
        finTop: '#FEF9C3',
        finBot: '#F59E0B',
        outline: '#2E1065',
        scaleColor: 'rgba(254,240,138,0.62)',
        stripeColor: 'rgba(250,204,21,0.78)',
        spikyFins: true,
        checkerDorsal: false,
        goldArmor: true,
        crowned: false,
        monsterCrest: true,
        bubbles: 3,
        sparkles: 4,
      },
      // Tier 5 (1000x fallback if painted sym-fish-gold fails): Pure Molten Gold Crowned King Bass
      {
        scale: 1.26,
        bodyH: 42,
        bodyTop: '#FFFBEB',
        bodyMid: '#FACC15',
        bodyBot: '#B45309',
        belly: '#FEF9C3',
        finTop: '#FCA5A5',
        finBot: '#DC2626',
        outline: '#451A03',
        scaleColor: 'rgba(255,255,255,0.68)',
        stripeColor: 'rgba(255,255,255,0.72)',
        spikyFins: true,
        checkerDorsal: false,
        goldArmor: true,
        crowned: true,
        monsterCrest: true,
        bubbles: 4,
        sparkles: 5,
      },
    ];

    const pf = profiles[Math.min(5, Math.max(0, tier))];
    const bh = pf.bodyH;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pf.scale, pf.scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Wide sculpted forked tail fin with ribbed rays
    const tailGrad = ctx.createLinearGradient(36, -bh * 0.9, 82, bh * 0.9);
    tailGrad.addColorStop(0, pf.finTop);
    tailGrad.addColorStop(0.65, pf.finBot);
    tailGrad.addColorStop(1, pf.outline);
    ctx.fillStyle = tailGrad;
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(40, -6);
    ctx.quadraticCurveTo(64, -bh * 0.95, 84, -bh * 0.92);
    ctx.quadraticCurveTo(66, 0, 84, bh * 0.92);
    ctx.quadraticCurveTo(64, bh * 0.95, 40, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fin rays on tail
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.6;
    for (let a = -3; a <= 3; a++) {
      ctx.beginPath();
      ctx.moveTo(46, a * 2);
      ctx.lineTo(76, a * (bh * 0.25));
      ctx.stroke();
    }

    // 2. Top Dorsal Fin (smooth for small fry, dramatic spiny or Croatian Šahovnica crest for big tiers!)
    const dorGrad = ctx.createLinearGradient(-22, -bh - 28, 36, -bh + 4);
    dorGrad.addColorStop(0, pf.finTop);
    dorGrad.addColorStop(1, pf.finBot);
    ctx.fillStyle = dorGrad;
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-22, -bh * 0.72);
    if (pf.spikyFins) {
      const spikes = pf.monsterCrest ? 5 : 4;
      for (let i = 0; i < spikes; i++) {
        const sx = -16 + i * (52 / spikes);
        const peakY = -bh - (pf.monsterCrest ? 24 : 18) + Math.abs(i - 1.5) * 3;
        ctx.lineTo(sx + 5, peakY);
        ctx.lineTo(sx + 52 / spikes, -bh * 0.85);
      }
      ctx.lineTo(36, -bh * 0.45);
    } else {
      ctx.quadraticCurveTo(8, -bh - 18, 34, -bh * 0.48);
    }
    ctx.closePath();
    ctx.fill();

    // Croatian red-white šahovnica checkerboard pattern clipped right onto dorsal fin for Tier 2 & 3!
    if (pf.checkerDorsal) {
      ctx.save();
      ctx.clip();
      const sq = 8;
      for (let r = -8; r <= 2; r++) {
        for (let col = -4; col <= 6; col++) {
          ctx.fillStyle = (r + col) % 2 === 0 ? '#DC2626' : '#FFFFFF';
          ctx.fillRect(col * sq, -bh - 20 + r * sq, sq, sq);
        }
      }
      ctx.restore();
    }
    ctx.stroke();

    // Bottom pelvic & anal fins
    ctx.fillStyle = dorGrad;
    ctx.beginPath();
    ctx.moveTo(-4, bh * 0.76);
    ctx.quadraticCurveTo(10, bh + 18, 28, bh * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Sculpted Fish Body Silhouette (with crisp warm rim glow for high-value tiers)
    const drawBodyPath = () => {
      ctx.beginPath();
      ctx.moveTo(-64, 2);
      ctx.quadraticCurveTo(-40, -bh * 1.12, 16, -bh * 0.82);
      ctx.quadraticCurveTo(46, -bh * 0.56, 52, 0);
      ctx.quadraticCurveTo(46, bh * 0.60, 14, bh * 0.86);
      ctx.quadraticCurveTo(-38, bh * 1.10, -64, 2);
      ctx.closePath();
    };

    ctx.save();
    if (pf.goldArmor) {
      ctx.shadowColor = tier >= 4 ? '#FEF08A' : '#F59E0B';
      ctx.shadowBlur = 14;
    }
    const bodyGrad = ctx.createLinearGradient(0, -bh, 0, bh);
    bodyGrad.addColorStop(0, pf.bodyTop);
    bodyGrad.addColorStop(0.45, pf.bodyMid);
    bodyGrad.addColorStop(0.78, pf.bodyBot);
    bodyGrad.addColorStop(1, pf.belly);
    ctx.fillStyle = bodyGrad;
    drawBodyPath();
    ctx.fill();
    ctx.shadowBlur = 0;

    // 4. Painterly Overlapping Iridescent Fish Scales clipped cleanly inside body!
    ctx.save();
    drawBodyPath();
    ctx.clip();

    // Overlapping scalloped scale rows
    const scaleR = tier >= 3 ? 11 : 9;
    ctx.strokeStyle = pf.scaleColor;
    ctx.lineWidth = tier >= 3 ? 2.2 : 1.6;
    for (let row = -3; row <= 3; row++) {
      for (let col = -2; col <= 4; col++) {
        const sx = -10 + col * (scaleR * 1.35) + (row % 2 ? scaleR * 0.65 : 0);
        const sy = row * (scaleR * 0.95);
        ctx.beginPath();
        ctx.arc(sx, sy, scaleR, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
      }
    }

    // Tiger/club vertical accent bars on upper flank
    ctx.strokeStyle = pf.stripeColor;
    ctx.lineWidth = tier >= 3 ? 4.5 : 3.2;
    for (const sx of [-10, 6, 22]) {
      ctx.beginPath();
      ctx.moveTo(sx, -bh * 0.85);
      ctx.quadraticCurveTo(sx - 5, -bh * 0.15, sx + 2, bh * 0.32);
      ctx.stroke();
    }

    // Golden armor shoulder shimmer for Big Trophy / Monster tiers!
    if (pf.goldArmor) {
      const shimmer = ctx.createLinearGradient(-45, -bh, 30, bh * 0.5);
      shimmer.addColorStop(0, 'rgba(254, 249, 195, 0.35)');
      shimmer.addColorStop(0.5, 'rgba(250, 204, 21, 0.12)');
      shimmer.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = shimmer;
      ctx.fillRect(-70, -bh - 10, 130, bh * 2 + 20);
    }

    // Wet specular top-back gloss highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.beginPath();
    ctx.ellipse(-8, -bh * 0.48, 30, bh * 0.22, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted curved gill plate
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(-20, 2, bh * 0.52, -Math.PI * 0.4, Math.PI * 0.44);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(-17, 2, bh * 0.48, -Math.PI * 0.36, Math.PI * 0.38);
    ctx.stroke();
    ctx.restore();

    // Outer crisp dark contour
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 4.5;
    drawBodyPath();
    ctx.stroke();
    ctx.restore();

    // 5. Pectoral side fin overlapping gill with fin rays
    ctx.fillStyle = dorGrad;
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.quadraticCurveTo(6, 4, 18, 22);
    ctx.quadraticCurveTo(-2, 30, -14, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 6. Expressive Glossy Cartoon Eye (scales cleanly with fish stature!)
    const eyeX = -38;
    const eyeY = -bh * 0.22;
    const eyeR = tier === 0 ? 9 : tier >= 3 ? 11.5 : 10;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Colored iris + deep pupil + twin catchlights
    ctx.fillStyle = tier >= 4 ? '#FACC15' : tier === 3 ? '#FB923C' : '#38BDF8';
    ctx.beginPath();
    ctx.arc(eyeX - 1.5, eyeY, eyeR * 0.66, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.arc(eyeX - 2.2, eyeY, eyeR * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(eyeX - 4.2, eyeY - 3, eyeR * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(eyeX + 1.5, eyeY + 2.5, eyeR * 0.12, 0, Math.PI * 2);
    ctx.fill();

    // Confident sculpted mouth / grin (bigger open trophy grin for monster tiers!)
    ctx.strokeStyle = pf.outline;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    if (tier >= 3) {
      ctx.fillStyle = '#7F1D1D';
      ctx.moveTo(-62, 2);
      ctx.quadraticCurveTo(-48, 12, -38, 12);
      ctx.quadraticCurveTo(-46, 20, -60, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.arc(-50, 7, 10, 0.1, Math.PI * 0.58);
      ctx.stroke();
    }

    // 7. Crown for Tier 5 fallback
    if (pf.crowned) {
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-40, -bh * 0.78);
      ctx.lineTo(-46, -bh - 22);
      ctx.lineTo(-30, -bh - 10);
      ctx.lineTo(-18, -bh - 28);
      ctx.lineTo(-6, -bh - 10);
      ctx.lineTo(8, -bh - 22);
      ctx.lineTo(2, -bh * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // 8. Surrounding water bubbles & tier sparkles
    const bubbleSpots = [
      [cx - 72, cy - 18, 6],
      [cx - 84, cy - 38, 4.5],
      [cx + 68, cy - 34, 5.5],
      [cx - 58, cy + 28, 4],
    ];
    for (let i = 0; i < pf.bubbles; i++) {
      const [bx, by, br] = bubbleSpots[i];
      ctx.fillStyle = 'rgba(224, 242, 254, 0.42)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const sparkleSpots = [
      [cx + 58, cy - 52, 13, '#FEF08A'],
      [cx - 64, cy - 50, 11, '#FFFFFF'],
      [cx + 76, cy + 16, 10, '#FEF08A'],
      [cx - 78, cy + 14, 12, '#F0ABFC'],
      [cx + 12, cy - 76, 15, '#FFFFFF'],
    ];
    for (let i = 0; i < pf.sparkles; i++) {
      const [sx, sy, sr, sc] = sparkleSpots[i];
      this._drawSparkle(ctx, sx, sy, sr, sc);
    }

    return c;
  }

  // ---- GLOSSY 3D BUBBLE ROYALS (A, K, Q, J, 10 — authentic Image 1 look!) ----
  _makeRoyal(label, colorTop, colorMid, colorBot, isTen = false) {
    const c = createOffscreen(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');
    const cx = SPRITE_SIZE / 2;
    const cy = SPRITE_SIZE / 2 + 4;

    ctx.save();
    ctx.font = `900 ${isTen ? 114 : 138}px "Arial Black", "Impact", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // Deep outer shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 8;
    ctx.strokeStyle = colorBot;
    ctx.lineWidth = 22;
    ctx.strokeText(label, cx, cy);
    ctx.restore();

    // Inner bright outline
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 10;
    ctx.strokeText(label, cx, cy);

    // Rich 3D inflated fill gradient
    const grad = ctx.createLinearGradient(cx, cy - 64, cx, cy + 64);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.22, colorTop);
    grad.addColorStop(0.75, colorMid);
    grad.addColorStop(1, colorBot);
    ctx.fillStyle = grad;
    ctx.fillText(label, cx, cy);

    // Glossy top-left shine band clipped onto text
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const gloss = ctx.createLinearGradient(cx - 50, cy - 65, cx + 10, cy + 10);
    gloss.addColorStop(0, 'rgba(255,255,255,0.68)');
    gloss.addColorStop(0.45, 'rgba(255,255,255,0.16)');
    gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    ctx.restore();

    if (isTen) {
      // Subtle star glint for Marko Livaja's iconic #10!
      this._drawSparkle(ctx, cx + 56, cy - 48, 13, '#FEF9C3');
    }

    ctx.restore();
    return c;
  }

  _drawSparkle(ctx, x, y, r, color = '#FFFFFF') {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : r * 0.28;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  getFishTier(moneyValue) {
    if (moneyValue >= 1000) return 5; // Legendary Painted Golden Crowned Bass
    if (moneyValue >= 50) return 4;   // HUGE Royal Purple & Gold Monster
    if (moneyValue >= 20) return 3;   // Big Crimson & Gold HNL Trophy Snapper
    if (moneyValue >= 10) return 2;   // Medium-Large Cobalt & Šahovnica Derby Bass
    if (moneyValue >= 5) return 1;    // Small-Med Bright Lime-Emerald Brancin
    return 0;                         // Tiny Silver-Aqua Baby Sardine (2x)
  }

  // Draw any symbol centered inside (x, y, w, h) with optional pulse/highlight, FS spotlight & money badge
  drawSymbol(
    ctx,
    cell,
    x,
    y,
    w,
    h,
    { baseBet = 1, currency = '€', time = 0, highlight = 0, dim = false, inFreeSpins = false, collectState = null } = {}
  ) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const sym = cell.symbol;
    const size = Math.min(w, h) * 0.94;

    ctx.save();
    if (dim) ctx.globalAlpha = typeof dim === 'number' ? dim : 0.34;

    // Gentle win/excitement bounce scale (stronger pop when actively being collected!)
    const activePop = collectState === 'active' ? 1.13 + Math.sin(time * 18) * 0.04 : 1;
    const winPulse = highlight > 0 ? 1 + Math.sin(time * 9) * 0.055 * highlight : 1;
    const totalScale = activePop * winPulse;
    if (totalScale !== 1) {
      ctx.translate(cx, cy);
      ctx.scale(totalScale, totalScale);
      ctx.translate(-cx, -cy);
    }

    if (sym === 'SCATTER') {
      this._drawLivajaScatter(ctx, cx, cy, size, time, highlight);
    } else if (sym === 'WILD') {
      this._drawLivajaWild(ctx, cx, cy, size, time, highlight);
    } else if (sym === 'FISH') {
      const mv = cell.moneyValue || 2;
      const tier = this.getFishTier(mv);
      const sprite = this.getFishDrawable(tier);
      const isJackpot = mv >= 1000;
      const isActive = collectState === 'active';
      const isReeling = collectState === 'reeling';
      const isQueued = collectState === 'queued';
      const isCollected = collectState === 'collected';

      // Glowing tile frame behind Money Fish so they stand out immediately in Free Spins & Collection!
      if (inFreeSpins || isActive || isReeling || isQueued || isCollected || isJackpot) {
        const pad = 6;
        const pulse = 0.55 + 0.45 * Math.sin(time * (isActive ? 14 : 4.5) + x * 0.02);

        ctx.save();
        // Translucent emerald-gold card backing
        const tileBg = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.65);
        if (isActive || isReeling) {
          tileBg.addColorStop(0, 'rgba(254, 240, 138, 0.56)');
          tileBg.addColorStop(0.65, 'rgba(56, 189, 248, 0.28)');
          tileBg.addColorStop(1, 'rgba(20, 83, 45, 0.08)');
        } else if (isJackpot) {
          tileBg.addColorStop(0, 'rgba(250, 204, 21, 0.36)');
          tileBg.addColorStop(1, 'rgba(180, 83, 9, 0.08)');
        } else if (isCollected) {
          tileBg.addColorStop(0, 'rgba(74, 222, 128, 0.30)');
          tileBg.addColorStop(1, 'rgba(6, 78, 59, 0.08)');
        } else {
          tileBg.addColorStop(0, `rgba(74, 222, 128, ${0.18 + pulse * 0.1})`);
          tileBg.addColorStop(1, 'rgba(6, 78, 59, 0.05)');
        }
        ctx.fillStyle = tileBg;
        ctx.beginPath();
        ctx.roundRect(x + pad, y + pad, w - pad * 2, h - pad * 2, 14);
        ctx.fill();

        // Crisp luminous border (blazing gold when actively being hooked!)
        ctx.strokeStyle = isActive || isReeling
          ? '#FEF08A'
          : isJackpot
            ? '#FACC15'
            : isCollected
              ? '#4ADE80'
              : isQueued
                ? `rgba(250, 204, 21, ${0.65 + pulse * 0.35})`
                : `rgba(134, 239, 172, ${0.42 + pulse * 0.28})`;
        ctx.lineWidth = isActive || isReeling ? 4.5 : isQueued || isJackpot ? 3 : 2;
        if (isActive || isReeling || isJackpot) {
          ctx.shadowColor = isActive || isReeling ? '#FEF08A' : '#F59E0B';
          ctx.shadowBlur = isActive || isReeling ? 22 : 14;
        }
        ctx.stroke();
        ctx.restore();
      }

      // Gentle underwater swim bobbing (fades softly inside cell while the leaping fish sprite is airborne!)
      const bob = Math.sin(time * (isActive ? 14 : 3.8) + x * 0.03 + y * 0.02) * (isActive ? 4.5 : 2.5);
      // Distinct escalating presence from tiny 2x sardine up to monumental 1,000x Golden Crowned King!
      const tierDrawScales = [0.88, 0.96, 1.04, 1.11, 1.17, 1.22];
      const fishDrawSize = size * (tierDrawScales[tier] || 1.04);
      ctx.save();
      if (isReeling) ctx.globalAlpha *= 0.28;

      // Live rotating golden sunrays behind Legendary 1,000x Golden Crowned King Bass!
      if (isJackpot) {
        ctx.save();
        ctx.translate(cx, cy - size * 0.08);
        ctx.rotate(time * 0.9);
        for (let i = 0; i < 10; i++) {
          ctx.rotate((Math.PI * 2) / 10);
          ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(-8, -size * 0.56);
          ctx.lineTo(8, -size * 0.56);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Tier-specific luminous aura (subtle for 2x, rich purple-gold for 50x, blazing gold for 1,000x!)
      const auraR = size * (isJackpot ? 0.58 : tier >= 4 ? 0.54 : tier >= 3 ? 0.48 : 0.38);
      const fishAura = ctx.createRadialGradient(cx, cy - size * 0.06, 6, cx, cy - size * 0.06, auraR);
      if (isJackpot) {
        fishAura.addColorStop(0, 'rgba(254, 240, 138, 0.72)');
        fishAura.addColorStop(0.55, 'rgba(245, 158, 11, 0.32)');
        fishAura.addColorStop(1, 'rgba(245, 158, 11, 0)');
      } else if (tier === 4) {
        fishAura.addColorStop(0, 'rgba(232, 121, 249, 0.56)');
        fishAura.addColorStop(0.6, 'rgba(250, 204, 21, 0.22)');
        fishAura.addColorStop(1, 'rgba(168, 85, 247, 0)');
      } else if (tier === 3) {
        fishAura.addColorStop(0, 'rgba(251, 146, 60, 0.46)');
        fishAura.addColorStop(1, 'rgba(234, 88, 12, 0)');
      } else if (tier === 2) {
        fishAura.addColorStop(0, 'rgba(56, 189, 248, 0.38)');
        fishAura.addColorStop(1, 'rgba(2, 132, 199, 0)');
      } else if (tier === 1) {
        fishAura.addColorStop(0, 'rgba(74, 222, 128, 0.32)');
        fishAura.addColorStop(1, 'rgba(34, 197, 94, 0)');
      } else {
        fishAura.addColorStop(0, 'rgba(186, 230, 253, 0.18)');
        fishAura.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      ctx.fillStyle = fishAura;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.06, auraR, 0, Math.PI * 2);
      ctx.fill();

      const yOffset = isJackpot ? 0.58 : 0.52;
      ctx.drawImage(sprite, cx - fishDrawSize * 0.5, cy - fishDrawSize * yOffset + bob, fishDrawSize, fishDrawSize);
      ctx.restore();

      // Tier-Escalating High-Contrast Cash Money Value Pill directly under the fish!
      const cash = mv * baseBet;
      const label = formatMoney(cash, currency);

      ctx.save();
      const pillY = cy + size * 0.32;
      const fontRatio = isJackpot ? 0.23 : isActive ? 0.22 : tier >= 4 ? 0.21 : tier >= 3 ? 0.20 : tier >= 2 ? 0.188 : tier === 1 ? 0.178 : 0.165;
      ctx.font = `900 ${Math.round(size * fontRatio)}px "Arial Black", system-ui, sans-serif`;
      const textW = ctx.measureText(label).width;
      const pillW = Math.min(w * 0.94, textW + size * 0.22);
      const pillH = size * (isJackpot || isActive ? 0.285 : tier >= 4 ? 0.265 : tier >= 3 ? 0.25 : 0.23);

      const bgGrad = ctx.createLinearGradient(cx, pillY - pillH / 2, cx, pillY + pillH / 2);
      if (isActive || isJackpot) {
        bgGrad.addColorStop(0, '#FEF9C3');
        bgGrad.addColorStop(0.45, '#FACC15');
        bgGrad.addColorStop(1, '#B45309');
      } else if (isCollected) {
        bgGrad.addColorStop(0, '#4ADE80');
        bgGrad.addColorStop(0.55, '#16A34A');
        bgGrad.addColorStop(1, '#14532D');
      } else if (tier === 4) {
        // 50x Monster: Royal Purple & Gold!
        bgGrad.addColorStop(0, '#C026D3');
        bgGrad.addColorStop(0.55, '#7E22CE');
        bgGrad.addColorStop(1, '#3B0764');
      } else if (tier === 3) {
        // 20x/25x Big Trophy: Fiery Crimson-Amber!
        bgGrad.addColorStop(0, '#EA580C');
        bgGrad.addColorStop(0.55, '#B91C1C');
        bgGrad.addColorStop(1, '#450A0A');
      } else if (tier === 2 || inFreeSpins || isQueued) {
        // 10x/15x Derby Bass: Rich Emerald!
        bgGrad.addColorStop(0, '#16A34A');
        bgGrad.addColorStop(0.55, '#065F46');
        bgGrad.addColorStop(1, '#022C22');
      } else {
        // 2x/5x Small Fry: Clean Navy-Teal!
        bgGrad.addColorStop(0, '#0F3D5E');
        bgGrad.addColorStop(1, '#051E34');
      }

      if (isActive || isJackpot || tier >= 3 || inFreeSpins) {
        ctx.shadowColor = isActive || isJackpot
          ? 'rgba(250, 204, 21, 0.92)'
          : tier === 4
            ? 'rgba(217, 70, 239, 0.85)'
            : tier === 3
              ? 'rgba(249, 115, 22, 0.78)'
              : 'rgba(74, 222, 128, 0.5)';
        ctx.shadowBlur = isActive || isJackpot ? 16 : tier >= 3 ? 11 : 7;
      }

      ctx.fillStyle = bgGrad;
      ctx.strokeStyle = isActive || isJackpot ? '#FFFFFF' : tier >= 3 ? '#FEF08A' : inFreeSpins || isQueued ? '#86EFAC' : '#94A3B8';
      ctx.lineWidth = isActive || isJackpot ? 3.2 : tier >= 3 ? 2.6 : 1.9;
      ctx.beginPath();
      ctx.roundRect(cx - pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = isActive || isJackpot ? '#78350F' : '#020617';
      ctx.strokeText(label, cx, pillY + 1, pillW - 12);
      ctx.fillStyle = isActive || isJackpot ? '#FFFFFF' : '#FEF9C3';
      ctx.fillText(label, cx, pillY + 1, pillW - 12);

      // Tiny crisp checkmark pill in top-right corner once collected by Livaja WILD
      if (isCollected) {
        const bx = x + w - 20;
        const by = y + 20;
        ctx.fillStyle = '#22C55E';
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(bx, by, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 13px system-ui, sans-serif';
        ctx.fillText('✓', bx, by + 1);
      }

      ctx.restore();
    } else {
      const painted = this.images.painted[sym];
      const sprite = painted || this.cache.get(sym);
      if (sprite) {
        const drawS = painted ? size * 1.08 : size;
        ctx.drawImage(sprite, cx - drawS / 2, cy - drawS / 2, drawS, drawS);
      }
    }

    ctx.restore();
  }

  // ---- MARKO LIVAJA FISHERMAN SCATTER ----
  _drawLivajaScatter(ctx, cx, cy, size, time, highlight) {
    const r = size * 0.45;
    ctx.save();

    // Pulsing golden Adriatic sun halo behind Scatter
    const glow = ctx.createRadialGradient(cx, cy - size * 0.04, r * 0.25, cx, cy - size * 0.04, r * 1.25);
    glow.addColorStop(0, `rgba(251, 146, 60, ${0.42 + 0.16 * Math.sin(time * 5)})`);
    glow.addColorStop(0.7, 'rgba(250, 204, 21, 0.18)');
    glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy - size * 0.04, r * 1.25, 0, Math.PI * 2);
    ctx.fill();

    const img = this.images.scatterKeyed || this.images.scatter;
    if (img) {
      const drawS = size * 1.04;
      ctx.drawImage(img, cx - drawS / 2, cy - drawS / 2 - size * 0.04, drawS, drawS);
    } else {
      // Crisp fallback medallion if image blocked/loading
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.7, '#F97316');
      g.addColorStop(1, '#9A3412');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.04, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(size * 0.22)}px "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LIVAJA #10', cx, cy - size * 0.06);
    }

    // Iconic fiery Big Bass "SCATTER" ribbon at the bottom!
    const bannerY = cy + size * 0.35;
    const bannerW = size * 0.88;
    const bannerH = size * 0.23;

    const bGrad = ctx.createLinearGradient(cx, bannerY - bannerH / 2, cx, bannerY + bannerH / 2);
    bGrad.addColorStop(0, '#FEF08A');
    bGrad.addColorStop(0.45, '#F97316');
    bGrad.addColorStop(1, '#B91C1C');
    ctx.fillStyle = bGrad;
    ctx.strokeStyle = '#450A0A';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx - bannerW / 2, bannerY - bannerH / 2, bannerW, bannerH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${Math.round(size * 0.165)}px "Arial Black", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#450A0A';
    ctx.lineWidth = 4;
    ctx.strokeText('SCATTER', cx, bannerY + 1);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('SCATTER', cx, bannerY + 1);

    if (highlight > 0) {
      this._drawSparkle(ctx, cx - r * 0.8, cy - r * 0.65, 11, '#FFFFFF');
      this._drawSparkle(ctx, cx + r * 0.82, cy - r * 0.55, 10, '#FEF08A');
    }
    ctx.restore();
  }

  // ---- MARKO LIVAJA CAPTAIN #10 WILD (Free Spins Collector!) ----
  _drawLivajaWild(ctx, cx, cy, size, time, highlight) {
    const fw = size * 0.90;
    const fh = size * 0.90;
    const fx = cx - fw / 2;
    const fy = cy - fh / 2;
    const rad = size * 0.11;

    ctx.save();
    // Golden aura glow
    ctx.shadowColor = highlight > 0 ? '#FEF08A' : 'rgba(250, 204, 21, 0.75)';
    ctx.shadowBlur = highlight > 0 ? 22 : 12;

    // Clipped full-bleed sunset portrait (exact Image 1 framed Fisherman WILD silhouette!)
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, rad);
    ctx.clip();

    if (this.images.wild) {
      ctx.drawImage(this.images.wild, fx, fy, fw, fh);
    } else {
      const g = ctx.createLinearGradient(fx, fy, fx, fy + fh);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.55, '#F59E0B');
      g.addColorStop(1, '#1D4ED8');
      ctx.fillStyle = g;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(size * 0.2)}px "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('#10', cx, cy - size * 0.06);
    }
    ctx.restore();

    // Gleaming metallic gold outer border
    const frameGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
    frameGrad.addColorStop(0, '#FEF9C3');
    frameGrad.addColorStop(0.45, '#FACC15');
    frameGrad.addColorStop(1, '#B45309');
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = Math.max(3.5, size * 0.032);
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, rad);
    ctx.stroke();

    // Vibrant emerald-gold "WILD" badge along bottom
    ctx.shadowBlur = 0;
    const bw = size * 0.78;
    const bh = size * 0.22;
    const by = fy + fh - bh * 0.35;
    const wg = ctx.createLinearGradient(cx, by - bh / 2, cx, by + bh / 2);
    wg.addColorStop(0, '#86EFAC');
    wg.addColorStop(0.5, '#16A34A');
    wg.addColorStop(1, '#14532D');
    ctx.fillStyle = wg;
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, by - bh / 2, bw, bh, 7);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${Math.round(size * 0.165)}px "Arial Black", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 4;
    ctx.strokeText('WILD', cx, by + 1);
    ctx.fillStyle = '#FEF08A';
    ctx.fillText('WILD', cx, by + 1);

    if (highlight > 0 || Math.sin(time * 4) > 0.7) {
      this._drawSparkle(ctx, fx + fw - 8, fy + 10, 10, '#FFFFFF');
    }

    ctx.restore();
  }
}
