// Pure Slot Math Engine for Big Bass HNL (Big Bass Bonanza 1000 Rules)
// Zero DOM dependencies — runs identically in browser and Node.js simulator

import {
  ROWS,
  COLS,
  PAYLINES,
  SYMBOLS,
  SCATTER_FREE_SPINS,
  LEVEL_MULTIPLIERS,
  RETRIGGER_WILDS_PER_LEVEL,
  MAX_RETRIGGERS,
  RETRIGGER_SPINS,
  MAX_WIN_MULTIPLIER,
  ANTE_BET_MULTIPLIER,
  BUY_FS_MULTIPLIER,
  BUY_SUPER_FS_MULTIPLIER,
} from './config.js';

// Seedable PRNG (Mulberry32) with crypto/Math.random fallback
export function createRng(seed = null) {
  if (seed === null || seed === undefined) {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      return () => {
        crypto.getRandomValues(buf);
        return buf[0] / 4294967296;
      };
    }
    return () => Math.random();
  }
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Weighted table helper
function pickWeighted(entries, rng) {
  let total = 0;
  for (let i = 0; i < entries.length; i++) total += entries[i][1];
  let r = rng() * total;
  for (let i = 0; i < entries.length; i++) {
    r -= entries[i][1];
    if (r <= 0) return entries[i][0];
  }
  return entries[entries.length - 1][0];
}

// Money Symbol value distributions (exact Page 2/7 possible values: 2, 5, 10, 15, 20, 25, 50, 1000)
export const MONEY_WEIGHTS_BASE = [
  [2, 460],
  [5, 290],
  [10, 130],
  [15, 55],
  [20, 35],
  [25, 18],
  [50, 10],
  [1000, 2],
];

// Standard Free Spins fish value weights (calibrated to ~96.5% Buy FS RTP, with rare 1000x dream catch!)
export const MONEY_WEIGHTS_FS = [
  [2, 1050],
  [5, 580],
  [10, 215],
  [15, 75],
  [20, 40],
  [25, 23],
  [50, 14],
  [1000, 3],
];

// Super Free Spins fish value weights — significantly boosted 1000x Golden Trophy Bass (~96.5% RTP!)
export const MONEY_WEIGHTS_SUPER_FS = [
  [2, 489],
  [5, 280],
  [10, 118],
  [15, 42],
  [20, 22],
  [25, 14],
  [50, 10],
  [1000, 25],
];

// Authentic Pragmatic-style stacked reel strips (base game) — 3-high stacks create exciting
// multi-payline clusters and ~47.5% Base Line RTP (combined with ~49% FS RTP = ~96.5% total RTP!)
export const BASE_REEL_STRIPS = [
  // Reel 0 (51 stops, 7 TROPHY)
  [
    'TROPHY','TROPHY','TROPHY','10','10','10','BALL','BALL','BALL',
    'FISH','FISH','FISH','K','K','K','ROD','ROD','ROD',
    'Q','Q','Q','KITBOX','KITBOX','KITBOX','A','A','A',
    'FISH','FISH','J','J','TROPHY','TROPHY','TROPHY','TROPHY',
    'BALL','BALL','BALL','ROD','ROD','ROD','10','10',
    'KITBOX','KITBOX','KITBOX','K','K','Q','Q','A',
  ],
  // Reel 1 (51 stops, 7 TROPHY)
  [
    '10','10','10','TROPHY','TROPHY','TROPHY','Q','Q','Q',
    'BALL','BALL','BALL','A','A','A','FISH','FISH','FISH',
    'ROD','ROD','ROD','J','J','KITBOX','KITBOX','KITBOX',
    'K','K','K','TROPHY','TROPHY','TROPHY','TROPHY','FISH','FISH',
    'BALL','BALL','BALL','ROD','ROD','ROD','Q','Q',
    'KITBOX','KITBOX','KITBOX','10','10','A','J','K',
  ],
  // Reel 2 (51 stops, 6 TROPHY)
  [
    'Q','Q','Q','FISH','FISH','FISH','TROPHY','TROPHY','TROPHY',
    'J','J','J','BALL','BALL','BALL','10','10','10',
    'ROD','ROD','ROD','K','K','K','KITBOX','KITBOX','KITBOX',
    'A','A','A','FISH','FISH','TROPHY','TROPHY','TROPHY',
    'BALL','BALL','BALL','ROD','ROD','ROD','Q','Q',
    'KITBOX','KITBOX','KITBOX','10','10','J','K','A',
  ],
  // Reel 3 (51 stops)
  [
    'J','J','J','BALL','BALL','BALL','K','K','K',
    'FISH','FISH','FISH','TROPHY','TROPHY','TROPHY','10','10','10',
    'KITBOX','KITBOX','KITBOX','Q','Q','Q','ROD','ROD','ROD',
    'A','A','A','FISH','FISH','BALL','BALL','BALL','TROPHY','TROPHY','TROPHY',
    'ROD','ROD','ROD','KITBOX','KITBOX','KITBOX','J','J',
    '10','10','Q','K','A','FISH',
  ],
  // Reel 4 (51 stops)
  [
    'K','K','K','ROD','ROD','ROD','A','A','A',
    'FISH','FISH','FISH','TROPHY','TROPHY','TROPHY','Q','Q','Q',
    'BALL','BALL','BALL','10','10','10','KITBOX','KITBOX','KITBOX',
    'J','J','J','FISH','FISH','TROPHY','TROPHY','TROPHY',
    'ROD','ROD','ROD','BALL','BALL','BALL','KITBOX','KITBOX','KITBOX',
    'K','K','A','Q','10','J','FISH',
  ],
];

// Free Spins special reel strips (richer fish stacks, balanced paylines)
export const FS_REEL_STRIPS = [
  [
    'FISH','FISH','10','10','10','K','K','TROPHY','Q','Q','Q',
    'FISH','FISH','A','A','BALL','J','J','J','ROD','KITBOX',
    'FISH','10','10','K','K','Q','Q','FISH','FISH','A','A',
    'J','J','ROD','KITBOX','BALL','10','10','K','Q','J','FISH',
  ],
  [
    '10','10','FISH','FISH','Q','Q','Q','A','A','TROPHY','J','J','J',
    'FISH','FISH','K','K','BALL','10','10','ROD','KITBOX','FISH',
    'Q','Q','A','A','J','J','FISH','FISH','K','K','10','10',
    'ROD','KITBOX','BALL','Q','J','A','K','FISH',
  ],
  [
    'Q','Q','FISH','FISH','J','J','J','10','10','TROPHY','K','K',
    'FISH','FISH','A','A','BALL','Q','Q','ROD','KITBOX','FISH',
    'J','J','10','10','K','K','FISH','FISH','A','A','Q','Q',
    'ROD','KITBOX','BALL','10','K','J','A','FISH',
  ],
  [
    'J','J','FISH','FISH','K','K','10','10','TROPHY','Q','Q',
    'FISH','A','A','BALL','J','J','ROD','KITBOX','FISH','FISH',
    '10','10','K','K','Q','Q','FISH','A','A','J','J',
    'ROD','KITBOX','BALL','10','Q','K','A','FISH',
  ],
  [
    'K','K','FISH','FISH','A','A','Q','Q','TROPHY','10','10',
    'FISH','J','J','BALL','K','K','ROD','KITBOX','FISH','FISH',
    'Q','Q','A','A','10','10','FISH','J','J','K','K',
    'ROD','KITBOX','BALL','A','10','Q','J','FISH',
  ],
];

// Tunable math parameters (calibrated by verify-math.mjs)
export const MATH_TUNING = {
  // Base game scatter chance per reel (max 1 scatter per reel)
  scatterPerReelNormal: 0.0578,
  scatterPerReelAnte: 0.0698,
  // 2-scatter rescue probabilities
  nudgeRespinChanceNormal: 0.29,
  hookScatterChanceNormal: 0.14,
  nudgeRespinChanceAnte: 0.34,
  hookScatterChanceAnte: 0.17,
  // Free Spins WILD chance per reel (max 1 wild per reel)
  wildPerReelFS: 0.0418,
  wildPerReelSuperFS: 0.0424,
  // Free Spins random modifiers
  bazookaChance: 0.22,           // when >=1 WILD and 0 FISH
  flareDropChance: 0.08,         // when >=1 WILD and >=1 FISH
  hookWildWithFishChance: 0.032, // when 0 WILD and >=2 FISH
  hookWildEmptyChance: 0.008,    // when 0 WILD and 0 FISH
};

export function makeCell(symbol, moneyValue = null) {
  return { symbol, moneyValue };
}

export function cloneGrid(grid) {
  return grid.map((row) => row.map((cell) => ({ ...cell })));
}

export function rollMoneyValue(mode, rng) {
  const table =
    mode === 'super'
      ? MONEY_WEIGHTS_SUPER_FS
      : mode === 'fs'
        ? MONEY_WEIGHTS_FS
        : MONEY_WEIGHTS_BASE;
  return pickWeighted(table, rng);
}

// Generate a single column of 3 consecutive cells from the physical reel strip
function generateColumn(colIndex, { isFreeSpins, isSuper, anteBet, forceScatter, forbidScatter, rng }) {
  const strip = isFreeSpins ? FS_REEL_STRIPS[colIndex] : BASE_REEL_STRIPS[colIndex];
  const moneyMode = isFreeSpins ? (isSuper ? 'super' : 'fs') : 'base';
  const start = Math.floor(rng() * strip.length);
  const col = [];

  for (let r = 0; r < ROWS; r++) {
    const sym = strip[(start + r) % strip.length];
    col.push(makeCell(sym, sym === 'FISH' ? rollMoneyValue(moneyMode, rng) : null));
  }

  if (!isFreeSpins) {
    const pScatter = anteBet ? MATH_TUNING.scatterPerReelAnte : MATH_TUNING.scatterPerReelNormal;
    if (forceScatter || (!forbidScatter && rng() < pScatter)) {
      const targetRow = Math.floor(rng() * ROWS);
      col[targetRow] = makeCell('SCATTER', null);
    }
  } else {
    const pWild = isSuper ? MATH_TUNING.wildPerReelSuperFS : MATH_TUNING.wildPerReelFS;
    if (rng() < pWild) {
      const targetRow = Math.floor(rng() * ROWS);
      col[targetRow] = makeCell('WILD', null);
    }
  }

  return col;
}

export function generateGrid(opts) {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (let c = 0; c < COLS; c++) {
    const col = generateColumn(c, {
      ...opts,
      forceScatter: opts.forcedScatterCols ? opts.forcedScatterCols.has(c) : false,
      forbidScatter: opts.forbidScatterCols ? opts.forbidScatterCols.has(c) : false,
    });
    for (let r = 0; r < ROWS; r++) {
      grid[r][c] = col[r];
    }
  }
  return grid;
}

export function findSymbols(grid, symbolId) {
  const found = [];
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (grid[r][c].symbol === symbolId) {
        found.push({ row: r, col: c, cell: grid[r][c] });
      }
    }
  }
  return found;
}

// Evaluate all 10 paylines left-to-right; only highest win paid per line
export function evaluatePaylines(grid, baseBet) {
  const lineWins = [];
  let totalLineWin = 0;

  for (let lineIdx = 0; lineIdx < PAYLINES.length; lineIdx++) {
    const pattern = PAYLINES[lineIdx];
    const lineSyms = pattern.map((r, c) => grid[r][c].symbol);

    // Scatter breaks payline combinations immediately if at reel 0
    if (lineSyms[0] === 'SCATTER') continue;

    // Candidate 1: Leading pure WILDs (substituting for highest paying symbol = TROPHY)
    let pureWildCount = 0;
    while (pureWildCount < COLS && lineSyms[pureWildCount] === 'WILD') {
      pureWildCount++;
    }
    const pureWildMult = SYMBOLS.WILD.pays[pureWildCount] || 0;

    // Candidate 2: First non-wild symbol (if any) matched left-to-right with WILD substitution
    let targetSym = null;
    for (let c = 0; c < COLS; c++) {
      if (lineSyms[c] === 'SCATTER') break;
      if (lineSyms[c] !== 'WILD') {
        targetSym = lineSyms[c];
        break;
      }
    }

    let subCount = 0;
    let subMult = 0;
    if (targetSym) {
      for (let c = 0; c < COLS; c++) {
        if (lineSyms[c] === targetSym || lineSyms[c] === 'WILD') {
          subCount++;
        } else {
          break;
        }
      }
      subMult = (SYMBOLS[targetSym] && SYMBOLS[targetSym].pays[subCount]) || 0;
    }

    // Highest win per line only
    let winMult = 0;
    let winCount = 0;
    let winSym = null;

    if (pureWildMult > subMult) {
      winMult = pureWildMult;
      winCount = pureWildCount;
      winSym = 'WILD';
    } else if (subMult > 0) {
      winMult = subMult;
      winCount = subCount;
      winSym = targetSym;
    }

    if (winMult > 0) {
      const amount = roundMoney(winMult * baseBet);
      const positions = [];
      for (let c = 0; c < winCount; c++) {
        positions.push({ row: pattern[c], col: c });
      }
      lineWins.push({
        lineIndex: lineIdx,
        symbol: winSym,
        count: winCount,
        multiplier: winMult,
        amount,
        positions,
      });
      totalLineWin = roundMoney(totalLineWin + amount);
    }
  }

  return { lineWins, totalLineWin };
}

export function roundMoney(v) {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

// Compute cost of a spin/buy
export function getSpinCost(baseBet, { anteBet = false, buyMode = null } = {}) {
  if (buyMode === 'freeSpins') return roundMoney(baseBet * BUY_FS_MULTIPLIER);
  if (buyMode === 'superFreeSpins') return roundMoney(baseBet * BUY_SUPER_FS_MULTIPLIER);
  if (anteBet) return roundMoney(baseBet * ANTE_BET_MULTIPLIER);
  return roundMoney(baseBet);
}

// Create initial Free Spins state when 3, 4, or 5 scatters hit
export function createFreeSpinsState(scatterCount, baseBet, isSuper = false) {
  const clamped = Math.min(5, Math.max(3, scatterCount));
  const initialSpins = SCATTER_FREE_SPINS[clamped] || 10;
  return {
    active: true,
    isSuper,
    baseBet,
    initialScatterCount: clamped,
    initialSpins,
    batchLevel: 0, // 0 -> 1x, 1 -> 2x, 2 -> 3x, 3 -> 10x
    spinsRemainingInBatch: initialSpins,
    spinsPlayed: 0,
    wildsCollected: 0,
    retriggersEarned: 0, // 0..3
    totalWin: 0,
    maxWinReached: false,
    maxWinCap: roundMoney(baseBet * MAX_WIN_MULTIPLIER),
  };
}

// Pick distinct random column indices
function pickRandomCols(count, rng) {
  const pool = [0, 1, 2, 3, 4];
  const chosen = new Set();
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(rng() * pool.length);
    chosen.add(pool.splice(idx, 1)[0]);
  }
  return chosen;
}

// Execute a single BASE GAME spin (including Buy Bonus & 2-Scatter Nudge/Hook rescues)
export function spinBaseGame({ baseBet, anteBet = false, buyMode = null, rng = createRng() }) {
  const cost = getSpinCost(baseBet, { anteBet, buyMode });
  const isBuy = buyMode === 'freeSpins' || buyMode === 'superFreeSpins';

  let initialGrid;
  if (isBuy) {
    // Guaranteed 3 (88%), 4 (10%), or 5 (2%) Scatters
    const r = rng();
    const scatterCount = r < 0.88 ? 3 : r < 0.98 ? 4 : 5;
    const forcedCols = pickRandomCols(scatterCount, rng);
    const forbidCols = new Set([0, 1, 2, 3, 4].filter((c) => !forcedCols.has(c)));
    initialGrid = generateGrid({
      isFreeSpins: false,
      isSuper: false,
      anteBet: false,
      forcedScatterCols: forcedCols,
      forbidScatterCols: forbidCols,
      rng,
    });
  } else {
    initialGrid = generateGrid({
      isFreeSpins: false,
      isSuper: false,
      anteBet,
      rng,
    });
  }

  let finalGrid = cloneGrid(initialGrid);
  let scatters = findSymbols(finalGrid, 'SCATTER');
  let rescueFeature = null;

  // 2-Scatter Base Game Random Rescues (exact Page 2/7 rules)
  if (!isBuy && scatters.length === 2) {
    const canNudgeDown = scatters.every((s) => s.row < ROWS - 1);
    const pNudge = anteBet ? MATH_TUNING.nudgeRespinChanceAnte : MATH_TUNING.nudgeRespinChanceNormal;
    const pHook = anteBet ? MATH_TUNING.hookScatterChanceAnte : MATH_TUNING.hookScatterChanceNormal;

    if (canNudgeDown && rng() < pNudge) {
      // Nudge scatter reels 1 position down, respin all other reels
      const scatterCols = new Set(scatters.map((s) => s.col));
      const nextGrid = cloneGrid(finalGrid);

      for (let c = 0; c < COLS; c++) {
        if (scatterCols.has(c)) {
          // Shift column down by 1 row; top row gets fresh non-scatter symbol
          nextGrid[2][c] = finalGrid[1][c];
          nextGrid[1][c] = finalGrid[0][c];
          const strip = BASE_REEL_STRIPS[c];
          const sym = strip[Math.floor(rng() * strip.length)];
          nextGrid[0][c] = makeCell(sym, sym === 'FISH' ? rollMoneyValue('base', rng) : null);
        } else {
          // Respin reel with boosted excitement scatter chance
          const newCol = generateColumn(c, {
            isFreeSpins: false,
            isSuper: false,
            anteBet,
            rng,
          });
          for (let r = 0; r < ROWS; r++) nextGrid[r][c] = newCol[r];
        }
      }

      rescueFeature = {
        type: 'nudge_respin',
        nudgedCols: Array.from(scatterCols),
        respunCols: [0, 1, 2, 3, 4].filter((c) => !scatterCols.has(c)),
        beforeGrid: cloneGrid(finalGrid),
        afterGrid: cloneGrid(nextGrid),
      };
      finalGrid = nextGrid;
      scatters = findSymbols(finalGrid, 'SCATTER');
    } else if (rng() < pHook) {
      // Fishing hook pulls up one non-scatter reel to reveal a 3rd SCATTER!
      const scatterCols = new Set(scatters.map((s) => s.col));
      const candidates = [0, 1, 2, 3, 4].filter((c) => !scatterCols.has(c));
      const targetCol = candidates[Math.floor(rng() * candidates.length)];
      const targetRow = Math.floor(rng() * ROWS);
      const nextGrid = cloneGrid(finalGrid);
      // Shift column up by 1 and place SCATTER at targetRow
      nextGrid[0][targetCol] = finalGrid[1][targetCol];
      nextGrid[1][targetCol] = finalGrid[2][targetCol];
      const strip = BASE_REEL_STRIPS[targetCol];
      const fillSym = strip[Math.floor(rng() * strip.length)];
      nextGrid[2][targetCol] = makeCell(fillSym, fillSym === 'FISH' ? rollMoneyValue('base', rng) : null);
      nextGrid[targetRow][targetCol] = makeCell('SCATTER', null);

      rescueFeature = {
        type: 'hook_scatter',
        targetCol,
        targetRow,
        beforeGrid: cloneGrid(finalGrid),
        afterGrid: cloneGrid(nextGrid),
      };
      finalGrid = nextGrid;
      scatters = findSymbols(finalGrid, 'SCATTER');
    }
  }

  const { lineWins, totalLineWin } = evaluatePaylines(finalGrid, baseBet);
  const triggeredFreeSpins = scatters.length >= 3;
  const freeSpinsAwarded = triggeredFreeSpins
    ? SCATTER_FREE_SPINS[Math.min(5, scatters.length)]
    : 0;
  const isSuper = buyMode === 'superFreeSpins';

  // Cap single base spin at max win just in case
  const maxCap = roundMoney(baseBet * MAX_WIN_MULTIPLIER);
  const totalWin = Math.min(totalLineWin, maxCap);

  return {
    cost,
    baseBet,
    anteBet,
    buyMode,
    initialGrid,
    finalGrid,
    rescueFeature,
    scatters,
    lineWins,
    totalWin,
    triggeredFreeSpins,
    freeSpinsAwarded,
    isSuper,
    freeSpinsState: triggeredFreeSpins
      ? createFreeSpinsState(scatters.length, baseBet, isSuper)
      : null,
  };
}

// Execute a single FREE SPIN and return updated state + full animation blueprint
export function spinFreeSpin(prevState, rng = createRng()) {
  const state = { ...prevState };
  const baseBet = state.baseBet;
  const currentMultiplier = LEVEL_MULTIPLIERS[state.batchLevel];
  const moneyMode = state.isSuper ? 'super' : 'fs';

  const initialGrid = generateGrid({
    isFreeSpins: true,
    isSuper: state.isSuper,
    anteBet: false,
    rng,
  });

  const finalGrid = cloneGrid(initialGrid);
  let wilds = findSymbols(finalGrid, 'WILD');
  let fishes = findSymbols(finalGrid, 'FISH');
  let modifier = null;

  // Free Spins Random Modifiers (all 3 from Page 2/7)
  if (wilds.length > 0 && fishes.length === 0) {
    // 1. Bazooka animation: when WILD(s) present but NO Money symbols
    if (rng() < MATH_TUNING.bazookaChance) {
      const candidates = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (finalGrid[r][c].symbol !== 'WILD') {
            candidates.push({ row: r, col: c });
          }
        }
      }
      const addCount = Math.min(candidates.length, 3 + Math.floor(rng() * 4)); // 3–6 fish
      const addedFish = [];
      for (let i = 0; i < addCount; i++) {
        const pick = candidates.splice(Math.floor(rng() * candidates.length), 1)[0];
        const val = rollMoneyValue(moneyMode, rng);
        finalGrid[pick.row][pick.col] = makeCell('FISH', val);
        addedFish.push({ row: pick.row, col: pick.col, moneyValue: val });
      }
      modifier = { type: 'bazooka', addedFish };
    }
  } else if (wilds.length > 0 && fishes.length > 0) {
    // 2. Random fish appearance (Torcida Flare / Dynamite): at least 1 WILD on screen
    if (rng() < MATH_TUNING.flareDropChance) {
      const candidates = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const sym = finalGrid[r][c].symbol;
          if (sym !== 'WILD' && sym !== 'FISH') {
            candidates.push({ row: r, col: c });
          }
        }
      }
      if (candidates.length > 0) {
        const addCount = Math.min(candidates.length, 2 + Math.floor(rng() * 3)); // 2–4 extra fish
        const addedFish = [];
        for (let i = 0; i < addCount; i++) {
          const pick = candidates.splice(Math.floor(rng() * candidates.length), 1)[0];
          const val = rollMoneyValue(moneyMode, rng);
          finalGrid[pick.row][pick.col] = makeCell('FISH', val);
          addedFish.push({ row: pick.row, col: pick.col, moneyValue: val });
        }
        modifier = { type: 'flare', addedFish };
      }
    }
  } else if (wilds.length === 0) {
    // 3. Hook animation: pulls up reel(s) to bring in WILD (and FISH if none on screen)
    const hookProb =
      fishes.length >= 2
        ? MATH_TUNING.hookWildWithFishChance
        : fishes.length === 0
          ? MATH_TUNING.hookWildEmptyChance
          : 0;

    if (hookProb > 0 && rng() < hookProb) {
      // Pick 1 reel (prefer one without fish so we don't overwrite fish)
      const noFishCols = [0, 1, 2, 3, 4].filter(
        (c) => ![0, 1, 2].some((r) => finalGrid[r][c].symbol === 'FISH')
      );
      const colPool = noFishCols.length > 0 ? noFishCols : [0, 1, 2, 3, 4];
      const wildCol = colPool[Math.floor(rng() * colPool.length)];
      const wildRow = Math.floor(rng() * ROWS);
      finalGrid[wildRow][wildCol] = makeCell('WILD', null);

      const addedWilds = [{ row: wildRow, col: wildCol }];
      const addedFish = [];
      const hookedCols = [wildCol];

      // If there were no fish on screen, hook pulls up a 2nd reel with 2–3 Money Fish too!
      if (fishes.length === 0) {
        const otherCols = [0, 1, 2, 3, 4].filter((c) => c !== wildCol);
        const fishCol = otherCols[Math.floor(rng() * otherCols.length)];
        hookedCols.push(fishCol);
        const fishRows = [0, 1, 2];
        const count = 2 + (rng() < 0.4 ? 1 : 0);
        for (let i = 0; i < count; i++) {
          const r = fishRows.splice(Math.floor(rng() * fishRows.length), 1)[0];
          const val = rollMoneyValue(moneyMode, rng);
          finalGrid[r][fishCol] = makeCell('FISH', val);
          addedFish.push({ row: r, col: fishCol, moneyValue: val });
        }
      }

      modifier = { type: 'hook_wild', hookedCols, addedWilds, addedFish };
    }
  }

  // Re-scan final grid after modifiers
  wilds = findSymbols(finalGrid, 'WILD');
  fishes = findSymbols(finalGrid, 'FISH');

  // Paylines
  const { lineWins, totalLineWin } = evaluatePaylines(finalGrid, baseBet);

  // Money Symbol Collection (each WILD collects EVERY Money Fish on screen × current batch multiplier)
  let fishTotalMultiplier = 0;
  let moneyCollectWin = 0;
  const collections = [];

  if (wilds.length > 0 && fishes.length > 0) {
    for (const f of fishes) {
      fishTotalMultiplier += f.cell.moneyValue;
    }
    const perWildCollect = roundMoney(fishTotalMultiplier * currentMultiplier * baseBet);
    for (const w of wilds) {
      collections.push({
        wildPos: { row: w.row, col: w.col },
        fishTargets: fishes.map((f) => ({
          row: f.row,
          col: f.col,
          moneyValue: f.cell.moneyValue,
          cash: roundMoney(f.cell.moneyValue * currentMultiplier * baseBet),
        })),
        amount: perWildCollect,
      });
    }
    moneyCollectWin = roundMoney(perWildCollect * wilds.length);
  }

  // Update Wild Retrigger Trail (every 4th wild up to 12)
  const prevWilds = state.wildsCollected;
  const prevRetriggers = state.retriggersEarned;
  state.wildsCollected = prevWilds + wilds.length;
  state.retriggersEarned = Math.min(
    MAX_RETRIGGERS,
    Math.floor(state.wildsCollected / RETRIGGER_WILDS_PER_LEVEL)
  );
  const newlyEarnedRetriggers = state.retriggersEarned - prevRetriggers;

  // Enforce 20,000x Max Win Cap
  let spinWin = roundMoney(totalLineWin + moneyCollectWin);
  let maxWinReached = false;
  if (state.totalWin + spinWin >= state.maxWinCap) {
    spinWin = roundMoney(Math.max(0, state.maxWinCap - state.totalWin));
    state.totalWin = state.maxWinCap;
    state.maxWinReached = true;
    maxWinReached = true;
  } else {
    state.totalWin = roundMoney(state.totalWin + spinWin);
  }

  state.spinsPlayed += 1;
  state.spinsRemainingInBatch -= 1;

  // Check transition to next retriggered batch or end of Free Spins
  let enteringNextBatch = false;
  let nextBatchMultiplier = currentMultiplier;
  let featureComplete = false;

  if (maxWinReached) {
    state.spinsRemainingInBatch = 0;
    state.active = false;
    featureComplete = true;
  } else if (state.spinsRemainingInBatch <= 0) {
    if (state.batchLevel < state.retriggersEarned) {
      state.batchLevel += 1;
      state.spinsRemainingInBatch = RETRIGGER_SPINS;
      enteringNextBatch = true;
      nextBatchMultiplier = LEVEL_MULTIPLIERS[state.batchLevel];
    } else {
      state.active = false;
      featureComplete = true;
    }
  }

  return {
    initialGrid,
    finalGrid,
    modifier,
    wilds,
    fishes,
    lineWins,
    totalLineWin,
    collections,
    moneyCollectWin,
    spinWin,
    currentMultiplier,
    prevWilds,
    newWilds: state.wildsCollected,
    newlyEarnedRetriggers,
    enteringNextBatch,
    nextBatchMultiplier,
    maxWinReached,
    featureComplete,
    nextState: state,
  };
}
