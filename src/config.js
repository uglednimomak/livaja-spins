// Big Bass HNL (Croatian Football League x Big Bass Bonanza 1000)
// Core game rules, paytable, paylines, bets, and localization

export const GAME_VERSION = '1.0.0';
export const ROWS = 3;
export const COLS = 5;
export const MAX_WIN_MULTIPLIER = 20000;
export const ANTE_BET_MULTIPLIER = 1.5;
export const BUY_FS_MULTIPLIER = 100;
export const BUY_SUPER_FS_MULTIPLIER = 450;

export const RETRIGGER_WILDS_PER_LEVEL = 4;
export const MAX_RETRIGGERS = 3;
export const RETRIGGER_SPINS = 10;
export const LEVEL_MULTIPLIERS = [1, 2, 3, 10];

// Exact 10 fixed paylines from Big Bass Bonanza 1000 (Page 4/7)
// Row indices: 0 = top, 1 = middle, 2 = bottom
export const PAYLINES = [
  [1, 1, 1, 1, 1], // Line 1: Middle straight
  [0, 0, 0, 0, 0], // Line 2: Top straight
  [2, 2, 2, 2, 2], // Line 3: Bottom straight
  [1, 0, 0, 0, 1], // Line 4: Top arch
  [1, 2, 2, 2, 1], // Line 5: Bottom bowl
  [2, 1, 0, 1, 2], // Line 6: Mountain ^
  [0, 1, 2, 1, 0], // Line 7: Valley V
  [2, 2, 1, 0, 0], // Line 8: Rising stairs
  [0, 0, 1, 2, 2], // Line 9: Falling stairs
  [2, 1, 1, 1, 0], // Line 10: Diagonal flat rising
];

export const PAYLINE_COLORS = [
  '#FFD447',
  '#38BDF8',
  '#4ADE80',
  '#FB7185',
  '#C084FC',
  '#FB923C',
  '#2DD4BF',
  '#F472B6',
  '#A3E635',
  '#60A5FA',
];

// Bet ladder (€0.10 to €375.00 matching original game limits)
export const BET_LADDER = [
  0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.80,
  1.00, 1.50, 2.00, 3.00, 5.00, 10.00, 20.00,
  50.00, 100.00, 200.00, 375.00,
];

export const DEFAULT_BET_INDEX = 7; // €1.00

// Symbol definitions — payouts are TOTAL BASE BET multipliers (exact Page 1/7 values)
// e.g. at €0.50 bet: TROPHY 5x = 200 * 0.50 = €100.00, 2x = 0.5 * 0.50 = €0.25
export const SYMBOLS = {
  TROPHY: {
    id: 'TROPHY',
    nameEn: 'HNL Prvak Trophy',
    nameHr: 'HNL Prvak Trofej',
    shortEn: 'HNL TROPHY',
    shortHr: 'HNL TROFEJ',
    tier: 'premium',
    pays: { 2: 0.5, 3: 5, 4: 20, 5: 200 },
    color: '#F59E0B',
  },
  BALL: {
    id: 'BALL',
    nameEn: 'HNL Bakljada Flare',
    nameHr: 'HNL Bakljada',
    shortEn: 'BAKLJADA',
    shortHr: 'BAKLJADA',
    tier: 'premium',
    pays: { 3: 3, 4: 15, 5: 100 },
    color: '#EF4444',
  },
  ROD: {
    id: 'ROD',
    nameEn: 'Golden Boot Rod',
    nameHr: 'Zlatna Kopačka Štap',
    shortEn: 'GOLDEN BOOT',
    shortHr: 'KOPAČKA',
    tier: 'premium',
    pays: { 3: 2, 4: 10, 5: 50 },
    color: '#3B82F6',
  },
  KITBOX: {
    id: 'KITBOX',
    nameEn: 'Derby Whistle & Cards',
    nameHr: 'Sudac i Kartoni',
    shortEn: 'DERBY CARDS',
    shortHr: 'KARTONI',
    tier: 'premium',
    pays: { 3: 2, 4: 10, 5: 50 },
    color: '#FACC15',
  },
  FISH: {
    id: 'FISH',
    nameEn: 'HNL Adriatic Fish',
    nameHr: 'HNL Jadranska Riba',
    shortEn: 'HNL FISH',
    shortHr: 'HNL RIBA',
    tier: 'money',
    pays: { 3: 1, 4: 5, 5: 20 },
    color: '#22C55E',
  },
  A: {
    id: 'A',
    nameEn: 'Ace',
    nameHr: 'As',
    tier: 'royal',
    pays: { 3: 0.2, 4: 2.5, 5: 10 },
    color: '#C084FC',
  },
  K: {
    id: 'K',
    nameEn: 'King',
    nameHr: 'Kralj',
    tier: 'royal',
    pays: { 3: 0.2, 4: 2.5, 5: 10 },
    color: '#60A5FA',
  },
  Q: {
    id: 'Q',
    nameEn: 'Queen',
    nameHr: 'Dama',
    tier: 'royal',
    pays: { 3: 0.2, 4: 1, 5: 5 },
    color: '#FB7185',
  },
  J: {
    id: 'J',
    nameEn: 'Jack',
    nameHr: 'Dečko',
    tier: 'royal',
    pays: { 3: 0.2, 4: 1, 5: 5 },
    color: '#4ADE80',
  },
  '10': {
    id: '10',
    nameEn: 'Livaja #10',
    nameHr: 'Livaja #10',
    tier: 'royal',
    pays: { 3: 0.2, 4: 1, 5: 5 },
    color: '#FBBF24',
  },
  SCATTER: {
    id: 'SCATTER',
    nameEn: 'Marko Livaja Fisherman',
    nameHr: 'Marko Livaja Ribar',
    tier: 'scatter',
    pays: {},
    color: '#F97316',
  },
  WILD: {
    id: 'WILD',
    nameEn: 'Livaja #10 Captain WILD',
    nameHr: 'Livaja #10 Kapetan WILD',
    tier: 'wild',
    pays: { 2: 0.5, 3: 5, 4: 20, 5: 200 }, // Substitutes for highest symbol (TROPHY)
    color: '#FACC15',
  },
};

export const PAYTABLE_ORDER = [
  'TROPHY', 'BALL', 'ROD', 'KITBOX', 'FISH',
  'A', 'K', 'Q', 'J', '10',
];

// Possible Money Symbol values (multiples of base bet) from Page 2/7
export const MONEY_VALUES = [2, 5, 10, 15, 20, 25, 50, 1000];

// Free spins awarded by scatter count
export const SCATTER_FREE_SPINS = {
  3: 10,
  4: 15,
  5: 20,
};

// Localization dictionary (English & Croatian)
export const I18N = {
  en: {
    title: 'BIG BASS HNL',
    subtitle: '1000 EDITION',
    credit: 'CREDIT',
    bet: 'BET',
    win: 'WIN',
    freeSpins: 'FREE SPINS',
    superFreeSpins: 'SUPER FREE SPINS',
    spinsLeft: 'SPINS LEFT',
    multiplier: 'MULTIPLIER',
    anteBet: 'ANTE BET',
    anteDesc: '2x BONUS CHANCE',
    buyFs: 'BUY FREE SPINS',
    buySuperFs: 'BUY SUPER FS',
    superTag: 'MORE 1000x FISH!',
    auto: 'AUTO',
    turbo: 'TURBO',
    info: 'RULES',
    pressSpace: 'HOLD SPACE FOR TURBO • PRESS SPACE TO SPIN',
    goodLuck: 'GOOD LUCK ON THE ADRIATIC PITCH!',
    scatterDesc: 'Marko Livaja Fisherman SCATTER. Appears on all reels. Hit 3, 4, or 5 to trigger 10, 15, or 20 Free Spins!',
    wildDesc: 'Livaja #10 Captain WILD. Appears on all reels during FREE SPINS. Substitutes for all symbols except SCATTER and collects all Money Fish!',
    nudgeFeature: 'SCATTER NUDGE RESPIN!',
    hookScatterFeature: 'LIVAJA HOOKS A 3RD SCATTER!',
    bazookaFeature: 'HNL BAZOOKA BLAST!',
    flareFeature: 'TORCIDA FLARE FISH DROP!',
    hookWildFeature: 'GOLDEN HOOK CATCH!',
    retriggerTitle: 'RETRIGGER!',
    retriggerSub: '+10 FREE SPINS • MULTIPLIER',
    fsIntroTitle: 'FREE SPINS WON!',
    superFsIntroTitle: 'SUPER FREE SPINS!',
    fsIntroSub: 'MARKO LIVAJA COLLECTS ALL MONEY FISH',
    clickToStart: 'CLICK OR PRESS SPACE TO START',
    fsTotalTitle: 'FREE SPINS COMPLETE!',
    totalWin: 'TOTAL WIN',
    maxWinTitle: 'MAX WIN 20,000x!',
    bigWin: 'BIG WIN!',
    megaWin: 'MEGA WIN!',
    superWin: 'SUPER MEGA WIN!',
    sensationalWin: 'SENSATIONAL HNL CATCH!',
    insufficientFunds: 'INSUFFICIENT BALANCE — TOP UP DEMO',
    topUp: '+€1,000 DEMO',
    paytableTitle: 'PAYTABLE & SYMBOLS',
    moneyRulesTitle: 'MONEY SYMBOL & FREE SPINS',
    modifiersTitle: 'SPECIAL FEATURES & BUY BONUS',
    rulesTitle: 'GAME RULES & 10 PAYLINES',
    buyConfirmTitle: 'BUY BONUS FEATURE?',
    confirm: 'BUY NOW',
    cancel: 'CANCEL',
    demoReloaded: 'DEMO BALANCE RELOADED +€1,000',
  },
  hr: {
    title: 'BIG BASS HNL',
    subtitle: '1000 IZDANJE',
    credit: 'STANJE',
    bet: 'ULOG',
    win: 'DOBITAK',
    freeSpins: 'BESPLATNE VRTNJE',
    superFreeSpins: 'SUPER BESPLATNE VRTNJE',
    spinsLeft: 'PREOSTALO',
    multiplier: 'MNOŽITELJ',
    anteBet: 'ANTE ULOG',
    anteDesc: '2x ŠANSA ZA BONUS',
    buyFs: 'KUPI BESPLATNE',
    buySuperFs: 'KUPI SUPER FS',
    superTag: 'VIŠE 1000x RIBA!',
    auto: 'AUTO',
    turbo: 'TURBO',
    info: 'PRAVILA',
    pressSpace: 'PRITISNI RAZMAK ZA VRTNJU',
    goodLuck: 'SRETNO NA POLJUDU I JADRANU!',
    scatterDesc: 'Marko Livaja Ribar SCATTER. Pojavljuje se na svim valjcima. 3, 4 ili 5 pokreću 10, 15 ili 20 besplatnih vrtnji!',
    wildDesc: 'Livaja #10 Kapetan WILD. Pojavljuje se tijekom BESPLATNIH VRTNJI. Zamjenjuje sve osim SCATTERA i skuplja sve novčane ribe!',
    nudgeFeature: 'POMAK SCATTERA I RESPIN!',
    hookScatterFeature: 'LIVAJA VADI 3. SCATTER UDICOM!',
    bazookaFeature: 'HNL BAZOOKA EKSPLOZIJA!',
    flareFeature: 'BAKLJADA — RIBE PADAJU!',
    hookWildFeature: 'ZLATNA UDICA IZVLAČI ULOV!',
    retriggerTitle: 'PONOVNO POKRETANJE!',
    retriggerSub: '+10 VRTNJI • MNOŽITELJ',
    fsIntroTitle: 'OSVOJENE BESPLATNE VRTNJE!',
    superFsIntroTitle: 'SUPER BESPLATNE VRTNJE!',
    fsIntroSub: 'MARKO LIVAJA SKUPLJA SVE NOVČANE RIBE',
    clickToStart: 'KLIKNI ILI PRITISNI RAZMAK',
    fsTotalTitle: 'KRAJ BESPLATNIH VRTNJI!',
    totalWin: 'UKUPNI DOBITAK',
    maxWinTitle: 'MAKSIMALNI DOBITAK 20.000x!',
    bigWin: 'VELIKI DOBITAK!',
    megaWin: 'MEGA DOBITAK!',
    superWin: 'SUPER MEGA DOBITAK!',
    sensationalWin: 'SENZACIONALAN HNL ULOV!',
    insufficientFunds: 'NEDOVOLJNO STANJE — DOPUNI DEMO',
    topUp: '+€1.000 DEMO',
    paytableTitle: 'TABLICA ISPLATA I SIMBOLI',
    moneyRulesTitle: 'NOVČANI SIMBOL I BESPLATNE VRTNJE',
    modifiersTitle: 'POSEBNE ZNAČAJKE I KUPNJA BONUSA',
    rulesTitle: 'PRAVILA IGRE I 10 LINIJA',
    buyConfirmTitle: 'KUPITI BONUS ZNAČAJKU?',
    confirm: 'KUPI ODMAH',
    cancel: 'ODUSTANI',
    demoReloaded: 'DEMO STANJE DOPUNJENO +€1.000',
  },
};

export function formatMoney(amount, currency = '€') {
  const safe = Math.round((amount + Number.EPSILON) * 100) / 100;
  if (safe >= 1000) {
    return `${currency}${safe.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${currency}${safe.toFixed(2)}`;
}
