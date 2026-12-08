/* =====================================================================
   GENE POOL — a 1v1 card game
   Static site. Multiplayer through Playroom Kit (no backend, no build).

   HOW THE NETWORKING WORKS (read this if you want to change the rules)
   ---------------------------------------------------------------------
   • Public board  -> ONE shared object stored with setState('G', ...).
                      Decks, lives, whose turn it is, the log, etc.
   • Private cards -> `hand` and `base` live only in this browser's memory.
                      They are never written to shared state. Only the hand
                      SIZE is public (G.counts) so the UI can show card backs.
   • Only ONE player is allowed to write G at any moment: the "actor"
     (G.actor). When you need something from your opponent's hidden hand
     ("do you have a Blue Square?"), you write a `pending` request and hand
     the actor role to them. Their browser answers from their private hand
     and hands the actor role back. No two players ever write at once.
   ===================================================================== */
'use strict';

/* ------------------------------ CONFIG ------------------------------ */
const CONFIG = {
  GAME_ID: '',            // Optional: paste your free gameId from https://joinplayroom.com
  STARTING_LIVES: 3,
  HAND_SIZE: 5,           // type cards drawn after your base card
  COPIES_PER_TYPE: 3,     // 12 types x 3 copies = 36 cards in the Type Deck
  BASE_DECK_SIZE: 12,     // how many base cards are generated each round
  MISSES_FOR_EVENT: 3,    // "no"s in a row before you draw an Event card
  GO_AGAIN_ON_HIT: false, // true = Go-Fish style (a "yes" lets you ask again)
  STEP_DELAY: 700,        // ms pause before automatic replies (so people can follow along)
  TICK_MS: 250,           // how often we check for new shared state
  PLAYROOM_FALLBACKS: [   // tried only if the <script> tag in index.html failed
    'https://unpkg.com/playroomkit/multiplayer.full.umd.js',
    'https://cdn.jsdelivr.net/npm/playroomkit/multiplayer.full.js',
    'https://cdn.jsdelivr.net/npm/playroomkit/multiplayer.full.umd.js'
  ]
};

/* ------------------------------- DATA ------------------------------- */
const COLORS = ['red', 'blue', 'green', 'yellow'];
const SHAPES = ['circle', 'triangle', 'square'];
const COLOR_HEX = { red: '#e5484d', blue: '#3b82f6', green: '#2fa968', yellow: '#f2c01e' };
const TYPES = COLORS.flatMap(c => SHAPES.map(s => `${c}-${s}`));
const SHAPE_SVG = {
  circle: '<circle cx="50" cy="50" r="35"/>',
  triangle: '<polygon points="50,13 90,84 10,84" stroke-linejoin="round"/>',
  square: '<rect x="17" y="17" width="66" height="66" rx="8"/>'
};

// Event Deck. n = copies in the deck. tone only changes the card's look.
// fx.type decides what happens (see resolveEvent / applyEffect).
const EVENTS = {
  tutorAny:    { n: 2, tone: 'boost',  icon: '🔎', title: 'Gene search',
                 text: 'Find ANY type card in the Type Deck and add it to your hand. Then shuffle the deck.',
                 fx: { type: 'tutor' } },
  tutorBlueSq: { n: 1, tone: 'boost',  icon: '🟦', title: 'Targeted splice',
                 text: 'Find the BLUE SQUARE in the Type Deck and add it to your hand. Then shuffle. (None left? Draw 1 instead.)',
                 fx: { type: 'tutor', fixed: 'blue-square' } },
  tutorRed:    { n: 1, tone: 'boost',  icon: '🔴', title: 'Red shift',
                 text: 'Find any RED card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', color: 'red' } },
  tutorBlue:   { n: 1, tone: 'boost',  icon: '🔵', title: 'Blue shift',
                 text: 'Find any BLUE card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', color: 'blue' } },
  tutorGreen:  { n: 1, tone: 'boost',  icon: '🟢', title: 'Green shift',
                 text: 'Find any GREEN card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', color: 'green' } },
  tutorYellow: { n: 1, tone: 'boost',  icon: '🟡', title: 'Yellow shift',
                 text: 'Find any YELLOW card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', color: 'yellow' } },
  tutorCircle: { n: 1, tone: 'boost',  icon: '⚪', title: 'Circle sweep',
                 text: 'Find any CIRCLE card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', shape: 'circle' } },
  tutorTri:    { n: 1, tone: 'boost',  icon: '🔺', title: 'Triangle sweep',
                 text: 'Find any TRIANGLE card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', shape: 'triangle' } },
  tutorSquare: { n: 1, tone: 'boost',  icon: '⬛', title: 'Square sweep',
                 text: 'Find any SQUARE card in the Type Deck and add it to your hand. Then shuffle.',
                 fx: { type: 'tutor', shape: 'square' } },
  draw2:       { n: 1, tone: 'boost',  icon: '⚡', title: 'Transcription burst',
                 text: 'Draw 2 type cards.',
                 fx: { type: 'draw', n: 2 } },
  discardOpp:  { n: 2, tone: 'attack', icon: '🧪', title: 'Epigenetic silencing',
                 text: 'A random type card from your opponent\'s hand goes back into the Type Deck. Shuffle, then they draw a new one.',
                 fx: { type: 'discardOpp' } },
  steal:       { n: 1, tone: 'attack', icon: '🦠', title: 'Horizontal transfer',
                 text: 'Take a random card from your opponent\'s hand.',
                 fx: { type: 'steal' } },
  swap:        { n: 1, tone: 'attack', icon: '🔀', title: 'Crossing over',
                 text: 'Swap a random card from your hand with a random card from your opponent\'s hand.',
                 fx: { type: 'swap' } },
  peek:        { n: 1, tone: 'attack', icon: '👁️', title: 'Gel electrophoresis',
                 text: 'Secretly look at one random card in your opponent\'s hand.',
                 fx: { type: 'peek' } },
  gift:        { n: 1, tone: 'hazard', icon: '🎁', title: 'Gene duplication',
                 text: 'Oops. Your opponent draws 1 extra type card.',
                 fx: { type: 'gift' } },
  mutate:      { n: 2, tone: 'hazard', icon: '☢️', title: 'Point mutation',
                 text: 'Return a random card from your hand to the Type Deck. Shuffle, then draw 1.',
                 fx: { type: 'dump', n: 1, redraw: 1 } },
  nonsense:    { n: 1, tone: 'hazard', icon: '💥', title: 'Nonsense mutation',
                 text: 'Return 2 random cards from your hand to the Type Deck and shuffle. No replacement.',
                 fx: { type: 'dump', n: 2, redraw: 0 } }
};
const OPP_EFFECTS = ['discardOpp', 'steal', 'swap', 'peek', 'gift'];

/* ------------------------------ HELPERS ----------------------------- */
const $ = sel => document.querySelector(sel);
const clone = o => JSON.parse(JSON.stringify(o));
const rnd = n => Math.floor(Math.random() * n);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const typeLabel = t => { const [c, s] = t.split('-'); return `${cap(c)} ${cap(s)}`; };
const sortTypes = arr => arr.slice().sort((a, b) => TYPES.indexOf(a) - TYPES.indexOf(b));
const otherOf = (g, id) => g.order.find(i => i !== id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function log(g, msg) { g.log.push(msg); g.logN = (g.logN || 0) + 1; }

/* ------------------------------- STATE ------------------------------ */
let G = null;            // latest shared board state
let me = null;           // my Playroom player id
let hand = [];           // PRIVATE: my type cards (only lives in this browser)
let base = null;         // PRIVATE: my base card (array of 4 type ids)
let localRid = null;     // which round my private cards belong to
let reactedKey = null;   // makes sure each shared-state version is handled once
let lastLogN = null;
let lastWaitKey = null;
const roster = new Map(); // id -> { id, player, name }
const ui = { color: null, shape: null, tutor: null, showRules: false, intel: [], confirmConcede: false, disconnected: false };

const opp = () => (G ? otherOf(G, me) : null);

// Private cards survive a page refresh (stored only in THIS browser tab, never shared).
const saveKey = () => `genepool:${roomCode()}:${me}`;
function roomCode() { try { return Playroom.getRoomCode ? Playroom.getRoomCode() : 'room'; } catch (e) { return 'room'; } }
function persist() {
  try { sessionStorage.setItem(saveKey(), JSON.stringify({ rid: localRid, hand, base })); } catch (e) { /* ignore */ }
}
function restore(rid) {
  try {
    const s = JSON.parse(sessionStorage.getItem(saveKey()) || 'null');
    if (s && s.rid === rid && Array.isArray(s.hand)) { hand = s.hand; base = s.base || null; return true; }
  } catch (e) { /* ignore */ }
  return false;
}
const hasWon = () => !!base && base.every(t => hand.includes(t));

/* --------------------------- GAME SETUP ----------------------------- */
function startRound(g, first) {
  g.rid = (g.rid || 0) + 1;
  g.round = (g.round || 0) + 1;
  g.status = 'setup';
  g.deck = shuffle(TYPES.flatMap(t => Array(CONFIG.COPIES_PER_TYPE).fill(t)));
  g.events = shuffle(Object.entries(EVENTS).flatMap(([id, e]) => Array(e.n || 1).fill(id)));
  g.eventsUsed = [];
  g.bases = Array.from({ length: CONFIG.BASE_DECK_SIZE }, () => shuffle(TYPES.slice()).slice(0, 4));
  g.tokens = {};
  g.streak = {};
  g.counts = {};
  g.order.forEach(id => { g.streak[id] = 0; g.counts[id] = 0; });
  g.first = first;
  g.turn = null;
  g.actor = first;
  g.pending = null;
  g.result = null;
  g.lastEvent = null;
}

function maybeCreateGame() {
  if (G || !me || roster.size < 2) return;
  if (!Playroom.isHost()) return;
  const other = [...roster.keys()].find(id => id !== me);
  const g = {
    v: 1, w: me, rid: 0, round: 0, logN: 0, log: [],
    order: [me, other],
    names: { [me]: (roster.get(me) || {}).name || 'Player 1', [other]: (roster.get(other) || {}).name || 'Player 2' },
    lives: { [me]: CONFIG.STARTING_LIVES, [other]: CONFIG.STARTING_LIVES }
  };
  if (g.names[me] === g.names[other]) g.names[other] += ' (2)';
  startRound(g, me);
  log(g, `Game on! Everyone starts with ${CONFIG.STARTING_LIVES} lives.`);
  Playroom.setState('G', g, true);
  applyState(g);
}

/* ------------------------ SHARED-STATE PLUMBING --------------------- */
// Write a new version of the board. `mut` edits a copy; only the actor may call this.
function commit(mut) {
  const g = clone(G);
  mut(g);
  g.v = G.v + 1;
  g.w = me;
  if (g.counts) g.counts[me] = hand.length;
  if (g.log.length > 60) g.log = g.log.slice(-60);
  Playroom.setState('G', g, true);
  applyState(g);
}

function applyState(g) {
  G = g;
  if (g.rid !== localRid) {          // new round -> wipe my private cards
    localRid = g.rid;
    hand = []; base = null;
    restore(g.rid);
    ui.color = ui.shape = null; ui.tutor = null; ui.intel = []; ui.confirmConcede = false;
  }
  if (lastLogN !== null && g.logN > lastLogN && g.w !== me && g.log.length) toast(g.log[g.log.length - 1]);
  lastLogN = g.logN;
  persist();
  render();
  react();
}

function tick() {
  try {
    const s = Playroom.getState('G');
    if (s) { if (!G || s.v > G.v) applyState(clone(s)); }
    else if (!G) { maybeCreateGame(); renderWaiting(); }
  } catch (err) { console.error(err); }
}

/* --------------------- AUTOMATIC REACTIONS (actor) ------------------- */
// When the shared state says "it's my job to respond", do it once.
function react() {
  if (!G || G.actor !== me) return;
  const key = `${G.v}|${G.w}`;
  if (key === reactedKey) return;
  reactedKey = key;
  if (G.status !== 'play') return;

  const v = G.v;
  const run = fn => setTimeout(() => { if (G && G.v === v && G.actor === me) fn(); }, CONFIG.STEP_DELAY);

  if (hasWon()) return run(declareWin);
  const p = G.pending;
  if (!p) return;                                  // waiting for me to click something
  if (p.kind === 'ask') run(respondToAsk);
  else if (p.kind === 'askResult') run(processAskResult);
  else if (p.kind === 'effect') run(applyEffect);
  else if (p.kind === 'effectDone') run(finishEffect);
  // 'eventReveal' waits for a click (see resolveEvent)
}

/* ----------------------------- GAME ACTIONS ------------------------- */
function drawCards(g, n) {
  const got = [];
  for (let i = 0; i < n; i++) {
    const c = g.deck.shift();
    if (!c) break;
    hand.push(c); got.push(c);
  }
  return got;
}

function drawEvent(g) {
  if (!g.events.length) g.events = shuffle(g.eventsUsed.splice(0));
  const id = g.events.shift() || Object.keys(EVENTS)[rnd(Object.keys(EVENTS).length)];
  g.eventsUsed.push(id);
  g.lastEvent = id;
  return id;
}

function endTurn(g, wasHit) {
  g.pending = null;
  const next = (wasHit && CONFIG.GO_AGAIN_ON_HIT) ? me : otherOf(g, me);
  g.turn = next;
  g.actor = next;
}

function applyWin(g, winner, revealBase) {
  const loser = otherOf(g, winner);
  g.lives[loser] = Math.max(0, g.lives[loser] - 1);
  g.pending = null; g.actor = null; g.turn = null;
  g.status = g.lives[loser] <= 0 ? 'gameOver' : 'roundOver';
  g.result = { winner, loser, base: revealBase ? sortTypes(revealBase) : null };
  log(g, `${g.names[winner]} wins the round! ${g.names[loser]} loses a life.`);
}

function finishSelf(g) {           // after any effect that only touched my own hand
  if (hasWon()) applyWin(g, me, base);
  else endTurn(g, false);
}

// 1) Setup: put your token on the Base Deck and get dealt in.
function placeToken() {
  if (!G || G.status !== 'setup' || G.actor !== me || G.tokens[me]) return;
  commit(g => {
    g.tokens[me] = true;
    base = sortTypes(g.bases.shift());
    hand = [];
    drawCards(g, CONFIG.HAND_SIZE);
    log(g, `${g.names[me]} places a token on the Base Deck and is dealt in.`);
    const other = otherOf(g, me);
    if (g.tokens[other]) {
      g.status = 'play'; g.turn = g.first; g.actor = g.first;
      log(g, `${g.names[g.first]} asks first.`);
    } else {
      g.actor = other;
    }
  });
}

// 2) My turn: ask the opponent for a specific type card.
function submitAsk() {
  if (!canAsk() || !ui.color || !ui.shape) return;
  const card = `${ui.color}-${ui.shape}`;
  ui.color = ui.shape = null;
  commit(g => {
    const o = otherOf(g, me);
    g.pending = { kind: 'ask', from: me, to: o, card };
    g.actor = o;
    log(g, `${g.names[me]} asks ${g.names[o]}: do you have a ${typeLabel(card)}?`);
  });
}

// 3) Opponent's browser answers from its private hand.
function respondToAsk() {
  const p = G.pending;
  const i = hand.indexOf(p.card);
  const hit = i >= 0;
  if (hit) hand.splice(i, 1);
  commit(g => {
    g.pending = { kind: 'askResult', from: p.from, to: p.to, card: p.card, hit };
    g.actor = p.from;
    log(g, hit ? `${g.names[me]}: "Yes. Here you go."` : `${g.names[me]}: "No."`);
  });
}

// 4) Asker's browser applies the answer: take the card, or draw from the deck.
function processAskResult() {
  const p = G.pending;
  commit(g => {
    const n = g.names;
    if (p.hit) {
      hand.push(p.card);
      g.streak[me] = 0;
      log(g, `${n[me]} receives a ${typeLabel(p.card)}.`);
      if (hasWon()) return applyWin(g, me, base);
      return endTurn(g, true);
    }
    g.streak[me] = (g.streak[me] || 0) + 1;
    const got = drawCards(g, 1);
    log(g, got.length
      ? `${n[me]} draws from the Type Deck (${g.streak[me]}/${CONFIG.MISSES_FOR_EVENT} misses).`
      : `The Type Deck is empty, so ${n[me]} draws nothing (${g.streak[me]}/${CONFIG.MISSES_FOR_EVENT} misses).`);
    if (hasWon()) return applyWin(g, me, base);
    if (g.streak[me] >= CONFIG.MISSES_FOR_EVENT) {
      g.streak[me] = 0;
      const ev = drawEvent(g);
      g.pending = { kind: 'eventReveal', from: me, event: ev };
      log(g, `${CONFIG.MISSES_FOR_EVENT} misses in a row! ${n[me]} draws an Event card: ${EVENTS[ev].title}.`);
      return;
    }
    endTurn(g, false);
  });
}

// 5) Event cards ---------------------------------------------------------
function resolveEvent() {
  const p = G && G.pending;
  if (!p || p.kind !== 'eventReveal' || G.actor !== me) return;
  const ev = EVENTS[p.event];
  const fx = ev.fx;

  if (fx.type === 'tutor') return startTutor(fx);

  if (fx.type === 'draw') {
    return commit(g => {
      const got = drawCards(g, fx.n);
      log(g, `${g.names[me]} draws ${got.length} card${got.length === 1 ? '' : 's'}.`);
      finishSelf(g);
    });
  }

  if (fx.type === 'dump') {
    return commit(g => {
      const k = Math.min(fx.n, hand.length);
      for (let i = 0; i < k; i++) g.deck.push(hand.splice(rnd(hand.length), 1)[0]);
      shuffle(g.deck);
      const d = drawCards(g, fx.redraw || 0);
      log(g, `${g.names[me]} returns ${k} random card${k === 1 ? '' : 's'} to the Type Deck, shuffles${fx.redraw ? ` and draws ${d.length}` : ''}.`);
      finishSelf(g);
    });
  }

  if (OPP_EFFECTS.includes(fx.type)) return sendEffect(fx.type);
}

function startTutor(fx) {
  if (fx.fixed) return takeFromDeck(fx.fixed, true);
  const avail = [...new Set(G.deck)].filter(t => {
    const [c, s] = t.split('-');
    return (!fx.color || c === fx.color) && (!fx.shape || s === fx.shape);
  });
  if (!avail.length) return takeFromDeck(null, false);
  ui.tutor = { options: sortTypes(avail) };
  render();
}

function takeFromDeck(card, publicCard) {
  commit(g => {
    const n = g.names[me];
    let got = null;
    if (card) {
      const i = g.deck.indexOf(card);
      if (i >= 0) got = g.deck.splice(i, 1)[0];
    }
    if (got) {
      hand.push(got);
      log(g, publicCard
        ? `${n} searches the Type Deck, takes the ${typeLabel(got)}, and shuffles.`
        : `${n} searches the Type Deck, takes a card, and shuffles.`);
    } else {
      const d = drawCards(g, 1);
      log(g, `${n} finds nothing to take and ${d.length ? 'draws 1 card instead' : 'draws nothing (deck is empty)'}.`);
    }
    shuffle(g.deck);
    ui.tutor = null;
    finishSelf(g);
  });
}

function sendEffect(kind) {
  commit(g => {
    const o = otherOf(g, me);
    let give = null;
    if (kind === 'swap' && hand.length) give = hand.splice(rnd(hand.length), 1)[0];
    g.pending = { kind: 'effect', fx: kind, from: me, to: o, give };
    g.actor = o;
    const n = g.names;
    log(g, {
      discardOpp: `${n[me]} silences one of ${n[o]}'s cards.`,
      steal: `${n[me]} reaches into ${n[o]}'s hand.`,
      swap: `${n[me]} and ${n[o]} swap a random card.`,
      peek: `${n[me]} peeks at one of ${n[o]}'s cards.`,
      gift: `${n[o]} will draw an extra card.`
    }[kind]);
  });
}

// Opponent's browser applies an event effect to its own private hand.
function applyEffect() {
  const p = G.pending;
  commit(g => {
    const out = { kind: 'effectDone', fx: p.fx, from: p.from, to: p.to, got: null, reveal: null };
    switch (p.fx) {
      case 'discardOpp':
        if (hand.length) {
          g.deck.push(hand.splice(rnd(hand.length), 1)[0]);
          shuffle(g.deck);
          drawCards(g, 1);
        }
        break;
      case 'steal':
        if (hand.length) out.got = hand.splice(rnd(hand.length), 1)[0];
        break;
      case 'swap':
        if (p.give && hand.length) out.got = hand.splice(rnd(hand.length), 1)[0];
        if (p.give) hand.push(p.give);
        break;
      case 'peek':
        out.reveal = hand.length ? hand[rnd(hand.length)] : null;
        break;
      case 'gift':
        drawCards(g, 1);
        break;
    }
    if (hasWon()) return applyWin(g, me, base);   // an effect can finish MY set, too
    g.pending = out;
    g.actor = p.from;
  });
}

// Event player's browser collects whatever the opponent handed back.
function finishEffect() {
  const p = G.pending;
  commit(g => {
    if (p.got) hand.push(p.got);
    if (p.fx === 'peek') {
      const msg = p.reveal
        ? `Round ${g.round} peek: ${g.names[p.to]} is holding a ${typeLabel(p.reveal)}.`
        : `${g.names[p.to]}'s hand is empty.`;
      ui.intel.push(msg);
      toast(msg, 7000);
    }
    finishSelf(g);
  });
}

// 6) Ending rounds --------------------------------------------------------
function declareWin() { commit(g => applyWin(g, me, base)); }

function concede() {
  if (!(G && G.status === 'play' && G.actor === me && !G.pending)) return;
  commit(g => applyWin(g, otherOf(g, me), null));
}

function startNext() {
  if (!G || !(G.status === 'roundOver' || G.status === 'gameOver')) return;
  if (G.result.loser !== me) return;      // the player who lost starts the next round
  hand = []; base = null;
  commit(g => {
    if (g.status === 'gameOver') {
      g.order.forEach(id => { g.lives[id] = CONFIG.STARTING_LIVES; });
      g.round = 0;
    }
    startRound(g, otherOf(g, g.first));
    log(g, `Round ${g.round} begins.`);
  });
}

function canAsk() {
  return !!G && G.status === 'play' && G.turn === me && G.actor === me && !G.pending;
}

/* ------------------------------ RENDERING --------------------------- */
function shapeSvg(shape) {
  return `<svg class="shape" viewBox="0 0 100 100" aria-hidden="true">${SHAPE_SVG[shape]}</svg>`;
}

function cardHTML(t, cls = '') {
  const [c, s] = t.split('-');
  return `<div class="card type ${cls}" style="--c:${COLOR_HEX[c]}" role="img" aria-label="${typeLabel(t)}">
    ${shapeSvg(s)}<span class="clabel">${cap(c)} ${cap(s)}</span></div>`;
}

function eventCardHTML(id) {
  const e = EVENTS[id];
  const tag = { boost: 'Boost', attack: 'Attack', hazard: 'Hazard' }[e.tone];
  return `<div class="card event ${e.tone}">
    <div class="etag">${tag}</div><div class="eicon">${e.icon}</div>
    <h3>${esc(e.title)}</h3><p>${esc(e.text)}</p></div>`;
}

function heartsHTML(id) {
  return Array.from({ length: CONFIG.STARTING_LIVES }, (_, i) =>
    `<span class="heart ${i < G.lives[id] ? 'on' : 'off'}" aria-hidden="true">♥</span>`).join('') +
    `<span class="sr">${G.lives[id]} lives</span>`;
}

function panelHTML(id, mine) {
  const active = G.status === 'play' && G.turn === id;
  const count = mine ? hand.length : (G.counts[id] || 0);
  const backs = Array.from({ length: Math.min(count, 12) }, () => '<i></i>').join('');
  const pips = Array.from({ length: CONFIG.MISSES_FOR_EVENT }, (_, i) =>
    `<span class="pip ${i < (G.streak[id] || 0) ? 'on' : ''}"></span>`).join('');
  return `<div class="panel ${mine ? 'me' : 'them'} ${active ? 'active' : ''}">
    <div class="who"><span class="dot"></span><b>${mine ? 'You' : esc(G.names[id])}</b>${active ? '<em>their turn</em>'.replace('their', mine ? 'your' : 'their') : ''}</div>
    <div class="hearts">${heartsHTML(id)}</div>
    <div class="meta"><span class="backs" title="${count} cards in hand">${backs}</span><span>${count} in hand</span></div>
    <div class="meta" title="Consecutive misses. Reach ${CONFIG.MISSES_FOR_EVENT} and you draw an Event card."><span class="pips">${pips}</span><span>misses in a row</span></div>
  </div>`;
}

function pilesHTML() {
  const o = opp();
  const tokens = ['me', 'them'].map(w => {
    const id = w === 'me' ? me : o;
    return G.tokens[id] ? `<span class="token ${w}" title="${w === 'me' ? 'Your' : esc(G.names[o]) + '\'s'} token"></span>` : '';
  }).join('');
  const canPlace = G.status === 'setup' && G.actor === me && !G.tokens[me];
  return `<div class="piles">
    <div class="pile base ${canPlace ? 'glow' : ''}">
      <div class="stack"><div class="back"><span>Base</span></div><div class="tokens">${tokens}</div></div>
      <div class="plabel">Base Deck <small>${G.bases.length} left</small></div>
      ${canPlace ? '<button class="primary" data-act="token">Place your token</button>' : ''}
    </div>
    <div class="pile type">
      <div class="stack"><div class="back"><span>Type</span></div></div>
      <div class="plabel">Type Deck <small>${G.deck.length} left</small></div>
    </div>
    <div class="pile event">
      <div class="stack"><div class="back"><span>Event</span></div></div>
      <div class="plabel">Event Deck <small>${G.events.length} left</small></div>
    </div>
  </div>`;
}

function statusInfo() {
  const o = opp(), n = id => esc(G.names[id]);
  if (G.status === 'setup') {
    if (G.tokens[me]) return { t: `Token placed. Waiting for ${n(o)} to place theirs.`, c: 'wait' };
    if (G.actor === me) return { t: `Place your token on the Base Deck. You'll get a base card and ${CONFIG.HAND_SIZE} type cards.`, c: 'go' };
    return { t: `Waiting for ${n(o)} to place their token.`, c: 'wait' };
  }
  if (G.status !== 'play') return { t: '', c: '' };
  const p = G.pending;
  if (!p) {
    return G.turn === me
      ? { t: 'Your turn. Pick a color and a shape, then ask.', c: 'go' }
      : { t: `${n(o)} is choosing a card to ask for.`, c: 'wait' };
  }
  const mineReq = p.from === me;
  switch (p.kind) {
    case 'ask':
      return mineReq ? { t: `You asked for a ${typeLabel(p.card)}. Waiting for ${n(o)}.`, c: 'wait' }
                     : { t: `${n(o)} asks for a ${typeLabel(p.card)}. Checking your hand.`, c: 'wait' };
    case 'askResult':
      if (mineReq) return p.hit ? { t: `${n(o)} had it!`, c: 'good' } : { t: 'No luck. Drawing from the Type Deck.', c: 'bad' };
      return p.hit ? { t: 'You had it, so it goes across the table.', c: 'wait' } : { t: 'You said no.', c: 'wait' };
    case 'eventReveal':
      return mineReq ? { t: 'Event card! Read it, then resolve it.', c: 'go' } : { t: `${n(o)} drew an Event card.`, c: 'wait' };
    case 'effect':
    case 'effectDone':
      return { t: 'The event is resolving.', c: 'wait' };
  }
  return { t: '', c: '' };
}

function baseHTML() {
  if (!base) {
    return `<div class="basecard empty"><h3>Your base card</h3><p>Place your token on the Base Deck to get one. Only you can see it.</p></div>`;
  }
  const slots = base.map(t => {
    const have = hand.includes(t);
    return `<button class="slot ${have ? 'have' : 'need'}" ${have ? 'disabled' : `data-act="pick" data-t="${t}"`}
      title="${have ? 'You hold this' : 'Click to ask for this'}">
      ${cardHTML(t, 'mini')}<span class="mark">${have ? '✓ held' : 'need'}</span></button>`;
  }).join('');
  const got = base.filter(t => hand.includes(t)).length;
  return `<div class="basecard"><div class="bchead"><h3>Your base card</h3><span>${got} of 4 collected · secret</span></div>
    <div class="slots">${slots}</div></div>`;
}

function askHTML() {
  const ok = canAsk();
  const cb = COLORS.map(c => `<button class="sw ${ui.color === c ? 'sel' : ''}" style="--c:${COLOR_HEX[c]}" data-act="color" data-v="${c}" ${ok ? '' : 'disabled'}
    aria-pressed="${ui.color === c}"><i></i>${cap(c)}</button>`).join('');
  const sb = SHAPES.map(s => `<button class="sh ${ui.shape === s ? 'sel' : ''}" data-act="shape" data-v="${s}" ${ok ? '' : 'disabled'}
    aria-pressed="${ui.shape === s}">${shapeSvg(s)}${cap(s)}</button>`).join('');
  const ready = ok && ui.color && ui.shape;
  const label = ready ? `Ask for a ${cap(ui.color)} ${cap(ui.shape)}` : 'Ask for a card';
  const concede = ok ? (ui.confirmConcede
    ? `<button class="danger" data-act="concede">Yes, give up this round</button><button class="ghost" data-act="cancelconcede">Keep playing</button>`
    : `<button class="ghost" data-act="askconcede">Give up round</button>`) : '';
  return `<div class="ask ${ok ? '' : 'off'}">
    <div class="row"><span class="rl">Color</span><div class="opts">${cb}</div></div>
    <div class="row"><span class="rl">Shape</span><div class="opts">${sb}</div></div>
    <div class="row actions"><button class="primary" data-act="ask" ${ready ? '' : 'disabled'}>${label}</button>${concede}</div>
  </div>`;
}

function handHTML() {
  const sorted = sortTypes(hand);
  const targets = new Set(base || []);
  const cards = sorted.map(t => cardHTML(t, targets.has(t) ? 'target' : '')).join('');
  const intel = ui.intel.length ? `<ul class="intel">${ui.intel.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  return `<div class="handwrap"><div class="hhead"><h3>Your hand</h3><span>${hand.length} cards · outlined cards are on your base card</span></div>
    <div class="hand">${cards || '<p class="muted">No cards yet.</p>'}</div>${intel}</div>`;
}

function logHTML() {
  const lines = G.log.slice(-14).reverse().map(l => `<li>${esc(l)}</li>`).join('');
  return `<aside class="logbox"><h3>Table talk</h3><ul>${lines}</ul></aside>`;
}

function lastEventHTML() {
  if (!G.lastEvent) return '';
  const e = EVENTS[G.lastEvent];
  return `<div class="lastevent ${e.tone}" title="${esc(e.text)}"><span>${e.icon}</span> Last event: <b>${esc(e.title)}</b></div>`;
}

function overlay(inner, cls = '') { return `<div class="overlay"><div class="modal ${cls}" role="dialog" aria-modal="true">${inner}</div></div>`; }

function rulesHTML() {
  return overlay(`<h2>How to play</h2>
    <ol class="rules">
      <li><b>Lives.</b> Each player has ${CONFIG.STARTING_LIVES}. Lose a round, lose a life. At 0 you're out.</li>
      <li><b>Setup.</b> Each round, place your token on the Base Deck. You get one secret base card listing 4 type cards, then draw ${CONFIG.HAND_SIZE} type cards.</li>
      <li><b>Goal.</b> Be first to hold all 4 type cards on your base card.</li>
      <li><b>Your turn.</b> Ask your opponent for one specific type card (a color and a shape). If they have it, they must hand it over. If not, you draw a card from the Type Deck.</li>
      <li><b>Events.</b> Miss ${CONFIG.MISSES_FOR_EVENT} times in a row and you also draw an Event card. Some help you, some hurt you, some mess with your opponent.</li>
      <li><b>Turns alternate</b>${CONFIG.GO_AGAIN_ON_HIT ? ', but a hit lets you ask again' : ' after every ask'}.</li>
    </ol>
    <p class="muted">Tip: asking is also bluffing. Every question tells your opponent a little about your base card.</p>
    <button class="primary" data-act="closerules">Got it</button>`, 'wide');
}

function tutorHTML() {
  return overlay(`<h2>Search the Type Deck</h2><p>Pick the card you want. The deck is shuffled afterward.</p>
    <div class="choices">${ui.tutor.options.map(t => `<button class="choice" data-act="tutorpick" data-t="${t}">${cardHTML(t)}</button>`).join('')}</div>`, 'wide');
}

function eventModalHTML() {
  const p = G.pending, mineEv = p.from === me;
  return overlay(`<h2>${mineEv ? 'You drew an Event card' : esc(G.names[p.from]) + ' drew an Event card'}</h2>
    ${eventCardHTML(p.event)}
    ${mineEv ? '<button class="primary" data-act="resolve">Resolve event</button>' : '<p class="muted">Waiting for them to resolve it.</p>'}`);
}

function resultHTML() {
  const r = G.result, iWon = r.winner === me, over = G.status === 'gameOver';
  const title = over ? (iWon ? 'You win the game!' : 'You lost the game') : (iWon ? 'You won the round!' : 'You lost the round');
  const reveal = r.base
    ? `<p>${iWon ? 'Your' : esc(G.names[r.winner]) + '\'s'} base card:</p><div class="revealrow">${r.base.map(t => cardHTML(t, 'mini')).join('')}</div>`
    : `<p class="muted">${iWon ? esc(G.names[r.loser]) + ' gave up the round.' : 'You gave up the round.'}</p>`;
  const lives = G.order.map(id => `<div class="lr"><b>${id === me ? 'You' : esc(G.names[id])}</b><span class="hearts">${heartsHTML(id)}</span></div>`).join('');
  const action = r.loser === me
    ? `<button class="primary" data-act="next">${over ? 'Start a rematch' : `Start round ${G.round + 1}`}</button>`
    : `<p class="muted">Waiting for ${esc(G.names[r.loser])} to ${over ? 'start a rematch' : 'start the next round'}.</p>`;
  return overlay(`<h2>${title}</h2>${reveal}<div class="livesrow">${lives}</div>${action}`);
}

function modalHTML() {
  if (ui.disconnected) return overlay(`<h2>Your opponent left</h2><p>The room can't continue without them.</p><button class="primary" data-act="leave">Start a new room</button>`);
  if (ui.showRules) return rulesHTML();
  if (G.status === 'roundOver' || G.status === 'gameOver') return resultHTML();
  if (ui.tutor) return tutorHTML();
  if (G.pending && G.pending.kind === 'eventReveal') return eventModalHTML();
  return '';
}

function gameHTML() {
  const o = opp();
  const st = statusInfo();
  return `<div class="shell">
    <header class="topbar">
      <div class="logo">Gene<span>Pool</span></div>
      <div class="topmeta">Round ${G.round}</div>
      <div class="topbtns"><button class="ghost" data-act="copy">Copy invite link</button><button class="ghost" data-act="rules">Rules</button></div>
    </header>
    <section class="duel">${panelHTML(o, false)}${panelHTML(me, true)}</section>
    <div class="banner ${st.c}" role="status">${st.t}${lastEventHTML()}</div>
    <section class="board">${pilesHTML()}${logHTML()}</section>
    <section class="mine">${baseHTML()}${askHTML()}${handHTML()}</section>
  </div>${modalHTML()}`;
}

function inviteUrl() {
  const c = roomCode();
  return (c && c !== 'room' && !/[#&]r=/.test(location.hash)) ? `${location.origin}${location.pathname}#r=${c}` : location.href;
}

function waitingHTML() {
  let code = '';
  try { code = Playroom.getRoomCode ? Playroom.getRoomCode() : ''; } catch (e) { /* ignore */ }
  const both = roster.size >= 2;
  return `<div class="center"><div class="logo big">Gene<span>Pool</span></div>
    <h2>${both ? 'Opponent connected. Setting up the table…' : 'Waiting for your opponent…'}</h2>
    <p>${both ? 'One moment.' : 'Send this link to a classmate. The game starts as soon as they open it.'}</p>
    <div class="linkrow"><input id="inviteLink" readonly value="${esc(inviteUrl())}" aria-label="Invite link"><button class="primary" data-act="copy">Copy</button></div>
    ${code ? `<p class="muted">Room code: <b>${esc(code)}</b></p>` : ''}</div>`;
}

function render() {
  const root = $('#app');
  if (!root) return;
  if (!G) { root.innerHTML = waitingHTML(); return; }
  if (!G.order.includes(me)) {
    root.innerHTML = `<div class="center"><div class="logo big">Gene<span>Pool</span></div><h2>This game is already in progress</h2>
      <p>Gene Pool is 1v1 and both seats are taken. If you were playing, reopen the original invite link in the same tab.</p>
      <button class="primary" data-act="leave">Start a new room</button></div>`;
    return;
  }
  root.innerHTML = gameHTML();
}

function renderWaiting() {
  const key = `${roster.size}`;
  if (key === lastWaitKey) return;
  lastWaitKey = key;
  render();
}

function toast(msg, ms = 3800) {
  const box = $('#toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/* ------------------------------- EVENTS ----------------------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  switch (d.act) {
    case 'color': ui.color = ui.color === d.v ? null : d.v; render(); break;
    case 'shape': ui.shape = ui.shape === d.v ? null : d.v; render(); break;
    case 'pick': if (canAsk()) { const [c, s] = d.t.split('-'); ui.color = c; ui.shape = s; render(); } else toast('Wait for your turn, then click a card to ask for it.'); break;
    case 'ask': submitAsk(); break;
    case 'token': placeToken(); break;
    case 'resolve': resolveEvent(); break;
    case 'tutorpick': takeFromDeck(d.t, false); break;
    case 'askconcede': ui.confirmConcede = true; render(); break;
    case 'cancelconcede': ui.confirmConcede = false; render(); break;
    case 'concede': ui.confirmConcede = false; concede(); break;
    case 'next': startNext(); break;
    case 'rules': ui.showRules = true; render(); break;
    case 'closerules': ui.showRules = false; render(); break;
    case 'leave': location.href = location.pathname; break;
    case 'copy':
      if (navigator.clipboard) navigator.clipboard.writeText(inviteUrl()).then(() => toast('Invite link copied'), () => toast('Copy the link from the address bar'));
      else toast('Copy the link from the address bar');
      break;
  }
});

/* ------------------------------- BOOT ------------------------------- */
function ensurePlayroom() {
  return new Promise((resolve, reject) => {
    const have = () => window.Playroom || window.PlayroomKit;
    if (have()) { window.Playroom = have(); return resolve(); }
    const urls = CONFIG.PLAYROOM_FALLBACKS.slice();
    const next = () => {
      const u = urls.shift();
      if (!u) return reject(new Error('Could not load Playroom Kit from the CDN.'));
      const s = document.createElement('script');
      s.src = u;
      s.onload = () => { if (have()) { window.Playroom = have(); resolve(); } else next(); };
      s.onerror = next;
      document.head.appendChild(s);
    };
    next();
  });
}

function onJoin(player) {
  if (roster.has(player.id)) return;
  let nm = 'Player';
  try { nm = (player.getProfile() || {}).name || nm; } catch (e) { /* ignore */ }
  roster.set(player.id, { id: player.id, player, name: nm });
  player.onQuit(() => {
    roster.delete(player.id);
    if (G && G.status !== 'gameOver' && player.id !== me) { ui.disconnected = true; render(); }
  });
  if (!G) { lastWaitKey = null; renderWaiting(); }
}

async function boot() {
  try {
    await ensurePlayroom();
    try { Playroom.onPlayerJoin(onJoin); } catch (e) { /* some builds need insertCoin first */ }
    const opts = { maxPlayersPerRoom: 2, skipLobby: false };
    if (CONFIG.GAME_ID) opts.gameId = CONFIG.GAME_ID;
    await Playroom.insertCoin(opts);
    me = Playroom.myPlayer().id;
    Playroom.onPlayerJoin(onJoin);       // safe to call twice; onJoin ignores repeats
    render();
    setInterval(tick, CONFIG.TICK_MS);
    tick();
  } catch (err) {
    console.error(err);
    $('#app').innerHTML = `<div class="center"><div class="logo big">Gene<span>Pool</span></div>
      <h2>Couldn't connect</h2><p>${esc(err && err.message ? err.message : err)}</p>
      <p class="muted">Check your internet connection and reload. If it keeps happening, the Playroom CDN link in index.html may have changed.</p></div>`;
  }
}

boot();
