/* =====================================================================
   GENE POOL (single player) — you vs. a simple bot
   Static site: no server, no API key, no libraries, no multiplayer code.
   ===================================================================== */
'use strict';

/* ------------------------------ CONFIG ------------------------------ */
const CONFIG = {
  STARTING_LIVES: 3,
  HAND_SIZE: 5,            // type cards drawn after your base card
  COPIES_PER_TYPE: 3,      // 12 types x 3 copies = 36 cards in the Type Deck
  BASE_DECK_SIZE: 12,      // base cards generated each round
  MISSES_FOR_EVENT: 3,     // "no"s in a row before the asker draws an Event card
  GO_AGAIN_ON_HIT: false,  // true = a "yes" lets the asker ask again (Go Fish style)
  BOT_NAME: 'Helix',
  BOT_BLUFF_CHANCE: 0.2,   // 0 = bot only asks for cards it needs, 1 = always bluffs
  STEP_DELAY: 900          // ms pause between bot steps so you can follow along
};

/* ------------------------------- DATA ------------------------------- */
const YOU = 'you', BOT = 'bot';
const COLORS = ['red', 'blue', 'green', 'yellow'];
const SHAPES = ['circle', 'triangle', 'square'];
const COLOR_HEX = { red: '#e5484d', blue: '#3b82f6', green: '#2fa968', yellow: '#f2c01e' };
const TYPES = COLORS.flatMap(c => SHAPES.map(s => `${c}-${s}`));
const SHAPE_SVG = {
  circle: '<circle cx="50" cy="50" r="35"/>',
  triangle: '<polygon points="50,13 90,84 10,84" stroke-linejoin="round"/>',
  square: '<rect x="17" y="17" width="66" height="66" rx="8"/>'
};

// Event Deck. n = copies in the deck. fx.type decides what happens (see runEvent).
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

/* ------------------------------ HELPERS ----------------------------- */
const $ = sel => document.querySelector(sel);
const rnd = n => Math.floor(Math.random() * n);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const typeLabel = t => { const [c, s] = t.split('-'); return `${cap(c)} ${cap(s)}`; };
const sortTypes = arr => arr.slice().sort((a, b) => TYPES.indexOf(a) - TYPES.indexOf(b));
const other = id => (id === YOU ? BOT : YOU);
const S = (id, forYou, forBot) => (id === YOU ? forYou : forBot);   // pick wording by who is acting
const botName = () => CONFIG.BOT_NAME;
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ------------------------------- STATE ------------------------------ */
let G = null;                               // public board: decks, lives, turn, log...
let hands = { you: [], bot: [] };           // each side's type cards
let baseCards = { you: null, bot: null };   // each side's secret base card
let epoch = 0;                              // bumps on every new round/game so stale timers do nothing
const ui = { color: null, shape: null, tutor: null, showRules: false, intel: [], confirmConcede: false };

function log(msg) { G.log.push(msg); if (G.log.length > 60) G.log.shift(); }
function say(text, cls = 'wait') { G.msg = text; G.cls = cls; }
function later(fn, ms = CONFIG.STEP_DELAY) {
  const e = epoch;
  setTimeout(() => { if (e === epoch) fn(); }, ms);
}
const hasWon = id => !!baseCards[id] && baseCards[id].every(t => hands[id].includes(t));
const canAsk = () => !!G && G.status === 'play' && G.turn === YOU && !G.pending && !G.resolving;

/* --------------------------- ROUND LIFECYCLE ------------------------ */
function newGame() {
  epoch++;
  G = { round: 0, lives: { you: CONFIG.STARTING_LIVES, bot: CONFIG.STARTING_LIVES }, log: [], first: BOT };
  log(`New game! Everyone starts with ${CONFIG.STARTING_LIVES} lives.`);
  startRound(YOU);
}

function startRound(first) {
  epoch++;
  G.round++;
  G.status = 'setup';
  G.deck = shuffle(TYPES.flatMap(t => Array(CONFIG.COPIES_PER_TYPE).fill(t)));
  G.events = shuffle(Object.entries(EVENTS).flatMap(([id, e]) => Array(e.n || 1).fill(id)));
  G.eventsUsed = [];
  G.bases = Array.from({ length: CONFIG.BASE_DECK_SIZE }, () => shuffle(TYPES.slice()).slice(0, 4));
  G.tokens = {};
  G.streak = { you: 0, bot: 0 };
  G.first = first;
  G.turn = null;
  G.pending = null;
  G.result = null;
  G.lastEvent = null;
  G.resolving = false;
  G.botDenied = null;
  hands = { you: [], bot: [] };
  baseCards = { you: null, bot: null };
  ui.color = ui.shape = null; ui.tutor = null; ui.intel = []; ui.confirmConcede = false;
  log(`Round ${G.round} begins.`);
  say('Place your token on the Base Deck. You will get a base card and ' + CONFIG.HAND_SIZE + ' type cards.', 'go');
  render();
}

function deal(id) {
  baseCards[id] = sortTypes(G.bases.shift());
  drawCards(id, CONFIG.HAND_SIZE);
}

function placeToken() {
  if (!G || G.status !== 'setup' || G.tokens.you) return;
  G.tokens.you = true;
  deal(YOU);
  log('You place a token on the Base Deck and are dealt in.');
  say(`Token placed. ${botName()} is placing theirs.`, 'wait');
  render();
  later(() => {
    G.tokens.bot = true;
    deal(BOT);
    log(`${botName()} places a token and is dealt in.`);
    G.status = 'play';
    G.turn = G.first;
    log(S(G.first, 'You ask first.', `${botName()} asks first.`));
    render();
    later(beginTurn, 500);
  });
}

function endRound(winner, conceded = false) {
  const loser = other(winner);
  G.lives[loser] = Math.max(0, G.lives[loser] - 1);
  G.pending = null; G.turn = null; G.resolving = false;
  G.status = G.lives[loser] <= 0 ? 'gameOver' : 'roundOver';
  G.result = { winner, loser, conceded, base: conceded ? null : sortTypes(baseCards[winner]) };
  log(S(winner, `You win the round! ${botName()} loses a life.`, `${botName()} wins the round! You lose a life.`));
  render();
}

// If anybody has completed their base card, end the round. `pref` is checked first.
function settleWin(pref) {
  for (const id of [pref, other(pref)]) {
    if (hasWon(id)) { endRound(id); return true; }
  }
  return false;
}

function startNext() {
  if (!G) return;
  if (G.status === 'gameOver') return newGame();
  if (G.status === 'roundOver') startRound(other(G.first));
}

function concede() {
  if (!canAsk()) return;
  endRound(BOT, true);
}

/* ------------------------------ TURN FLOW --------------------------- */
function beginTurn() {
  if (G.status !== 'play') return;
  G.resolving = false;
  if (settleWin(G.turn)) return;
  if (G.turn === BOT) {
    G.resolving = true;
    say(`${botName()} is choosing a card to ask for.`, 'wait');
    render();
    later(botTurn);
  } else {
    say('Your turn. Pick a color and a shape, then ask.', 'go');
    render();
  }
}

function endTurn(who, wasHit) {
  G.pending = null;
  G.turn = (wasHit && CONFIG.GO_AGAIN_ON_HIT) ? who : other(who);
  beginTurn();
}

function drawCards(id, n) {
  const got = [];
  for (let i = 0; i < n; i++) {
    const c = G.deck.shift();
    if (!c) break;
    hands[id].push(c); got.push(c);
  }
  return got;
}

function drawEvent() {
  if (!G.events.length) G.events = shuffle(G.eventsUsed.splice(0));
  const id = G.events.shift() || Object.keys(EVENTS)[rnd(Object.keys(EVENTS).length)];
  G.eventsUsed.push(id);
  G.lastEvent = id;
  return id;
}

// You pressed "Ask".
function submitAsk() {
  if (!canAsk() || !ui.color || !ui.shape) return;
  const card = `${ui.color}-${ui.shape}`;
  ui.color = ui.shape = null;
  doAsk(YOU, card);
}

// Works for both sides: ask, answer from the other side's hand, then resolve.
function doAsk(asker, card) {
  const target = other(asker);
  G.resolving = true;
  log(S(asker, `You ask ${botName()}: do you have a ${typeLabel(card)}?`, `${botName()} asks you: do you have a ${typeLabel(card)}?`));
  say(S(asker, `You asked for a ${typeLabel(card)}…`, `${botName()} asks: do you have a ${typeLabel(card)}? Checking your hand…`), 'wait');
  render();
  later(() => {
    const i = hands[target].indexOf(card);
    const hit = i >= 0;
    if (hit) hands[target].splice(i, 1);
    if (asker === BOT) G.botDenied = hit ? null : card;
    log(S(target,
      hit ? 'You: "Yes. Here you go."' : 'You: "No."',
      hit ? `${botName()}: "Yes. Here you go."` : `${botName()}: "No."`));
    if (asker === YOU) say(hit ? `${botName()} had it!` : 'No luck. Drawing from the Type Deck.', hit ? 'good' : 'bad');
    else say(hit ? 'You had it, so it goes across the table.' : 'You said no.', 'wait');
    render();
    later(() => afterAsk(asker, card, hit));
  });
}

function afterAsk(asker, card, hit) {
  if (hit) {
    hands[asker].push(card);
    G.streak[asker] = 0;
    log(S(asker, `You receive a ${typeLabel(card)}.`, `${botName()} receives a ${typeLabel(card)}.`));
    if (settleWin(asker)) return;
    return endTurn(asker, true);
  }
  G.streak[asker]++;
  const got = drawCards(asker, 1);
  const misses = `${G.streak[asker]}/${CONFIG.MISSES_FOR_EVENT} misses`;
  log(got.length
    ? S(asker, `You draw from the Type Deck (${misses}).`, `${botName()} draws from the Type Deck (${misses}).`)
    : `The Type Deck is empty, so nothing is drawn (${misses}).`);
  if (settleWin(asker)) return;
  if (G.streak[asker] >= CONFIG.MISSES_FOR_EVENT) {
    G.streak[asker] = 0;
    const ev = drawEvent();
    G.pending = { event: ev, from: asker };
    log(`${CONFIG.MISSES_FOR_EVENT} misses in a row! ${S(asker, 'You draw', botName() + ' draws')} an Event card: ${EVENTS[ev].title}.`);
    say(S(asker, 'Event card! Read it, then resolve it.', `${botName()} drew an Event card.`), asker === YOU ? 'go' : 'wait');
    render();
    return;       // waits for a click on "Resolve event" / "Continue"
  }
  endTurn(asker, false);
}

/* --------------------------------- BOT ------------------------------ */
function botChooseCard() {
  const missing = baseCards.bot.filter(t => !hands.bot.includes(t));
  if (!missing.length) return TYPES[rnd(TYPES.length)];
  if (Math.random() < CONFIG.BOT_BLUFF_CHANCE) {            // bluff: ask for something it doesn't need
    const decoys = TYPES.filter(t => !missing.includes(t));
    return decoys[rnd(decoys.length)];
  }
  let pool = missing.filter(t => t !== G.botDenied);        // don't repeat the card you just said no to
  if (!pool.length) pool = missing;
  return pool[rnd(pool.length)];
}

function botTurn() {
  if (G.status !== 'play' || G.turn !== BOT) return;
  doAsk(BOT, botChooseCard());
}

function botPickTutor(options) {
  const missing = baseCards.bot.filter(t => !hands.bot.includes(t));
  const wanted = options.filter(t => missing.includes(t));
  const pool = wanted.length ? wanted : options;
  return pool[rnd(pool.length)];
}

/* ------------------------------ EVENT CARDS ------------------------- */
// Called when you click "Resolve event" (your card) or "Continue" (the bot's card).
function resolveEvent() {
  if (!G || !G.pending) return;
  runEvent(G.pending.from);
}

function finishEvent(who) {
  G.pending = null;
  ui.tutor = null;
  if (settleWin(who)) return;
  endTurn(who, false);
}

function runEvent(who) {
  const ev = EVENTS[G.pending.event], fx = ev.fx, foe = other(who);
  const nm = S(who, 'You', botName());
  const foeName = S(foe, 'you', botName());

  switch (fx.type) {
    case 'tutor': {
      if (fx.fixed) return takeFromDeck(who, fx.fixed, true);
      const options = sortTypes([...new Set(G.deck)].filter(t => {
        const [c, s] = t.split('-');
        return (!fx.color || c === fx.color) && (!fx.shape || s === fx.shape);
      }));
      if (!options.length) return takeFromDeck(who, null, false);
      if (who === BOT) return takeFromDeck(BOT, botPickTutor(options), false);
      ui.tutor = { options };
      return render();
    }
    case 'draw': {
      const got = drawCards(who, fx.n);
      log(`${nm} ${S(who, 'draw', 'draws')} ${got.length} card${got.length === 1 ? '' : 's'}.`);
      break;
    }
    case 'dump': {
      const k = Math.min(fx.n, hands[who].length);
      for (let i = 0; i < k; i++) G.deck.push(hands[who].splice(rnd(hands[who].length), 1)[0]);
      shuffle(G.deck);
      const d = drawCards(who, fx.redraw || 0);
      log(`${nm} ${S(who, 'return', 'returns')} ${k} random card${k === 1 ? '' : 's'} to the Type Deck, ${S(who, 'shuffle', 'shuffles')}${fx.redraw ? ` and ${S(who, 'draw', 'draws')} ${d.length}` : ''}.`);
      break;
    }
    case 'discardOpp': {
      if (hands[foe].length) {
        G.deck.push(hands[foe].splice(rnd(hands[foe].length), 1)[0]);
        shuffle(G.deck);
        drawCards(foe, 1);
      }
      log(`${nm} ${S(who, 'silence', 'silences')} one of ${S(foe, 'your', botName() + '\'s')} cards. ${S(foe, 'You', botName())} ${S(foe, 'draw', 'draws')} a replacement.`);
      break;
    }
    case 'steal': {
      if (hands[foe].length) hands[who].push(hands[foe].splice(rnd(hands[foe].length), 1)[0]);
      log(`${nm} ${S(who, 'take', 'takes')} a random card from ${foeName === 'you' ? 'your' : botName() + '\'s'} hand.`);
      break;
    }
    case 'swap': {
      if (hands[who].length && hands[foe].length) {
        const mine = hands[who].splice(rnd(hands[who].length), 1)[0];
        const theirs = hands[foe].splice(rnd(hands[foe].length), 1)[0];
        hands[who].push(theirs); hands[foe].push(mine);
      }
      log(`${nm} and ${foeName} swap a random card.`);
      break;
    }
    case 'peek': {
      if (who === YOU) {
        const c = hands.bot.length ? hands.bot[rnd(hands.bot.length)] : null;
        const msg = c ? `Round ${G.round} peek: ${botName()} is holding a ${typeLabel(c)}.` : `${botName()}'s hand is empty.`;
        ui.intel.push(msg);
        toast(msg, 7000);
        log('You peek at one of ' + botName() + '\'s cards.');
      } else {
        log(`${botName()} peeks at one of your cards.`);
      }
      break;
    }
    case 'gift': {
      drawCards(foe, 1);
      log(`${S(foe, 'You', botName())} ${S(foe, 'draw', 'draws')} an extra card.`);
      break;
    }
  }
  finishEvent(who);
}

function takeFromDeck(who, card, publicCard) {
  const nm = S(who, 'You', botName());
  let got = null;
  if (card) {
    const i = G.deck.indexOf(card);
    if (i >= 0) got = G.deck.splice(i, 1)[0];
  }
  if (got) {
    hands[who].push(got);
    log(publicCard
      ? `${nm} ${S(who, 'search', 'searches')} the Type Deck, ${S(who, 'take', 'takes')} the ${typeLabel(got)}, and ${S(who, 'shuffle', 'shuffles')}.`
      : `${nm} ${S(who, 'search', 'searches')} the Type Deck, ${S(who, 'take', 'takes')} a card, and ${S(who, 'shuffle', 'shuffles')}.`);
  } else {
    const d = drawCards(who, 1);
    log(`${nm} ${S(who, 'find', 'finds')} nothing to take and ${d.length ? S(who, 'draw 1 card instead', 'draws 1 card instead') : S(who, 'draw nothing (deck is empty)', 'draws nothing (deck is empty)')}.`);
  }
  shuffle(G.deck);
  finishEvent(who);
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

function panelHTML(id) {
  const mine = id === YOU;
  const active = G.status === 'play' && G.turn === id;
  const count = hands[id].length;
  const backs = mine ? '' : Array.from({ length: Math.min(count, 12) }, () => '<i></i>').join('');
  const pips = Array.from({ length: CONFIG.MISSES_FOR_EVENT }, (_, i) =>
    `<span class="pip ${i < (G.streak[id] || 0) ? 'on' : ''}"></span>`).join('');
  return `<div class="panel ${mine ? 'me' : 'them'} ${active ? 'active' : ''}">
    <div class="who"><span class="dot"></span><b>${mine ? 'You' : esc(botName())}</b>${active ? `<em>${mine ? 'your' : 'their'} turn</em>` : ''}</div>
    <div class="hearts">${heartsHTML(id)}</div>
    <div class="meta">${mine ? '' : `<span class="backs" title="${count} cards in hand">${backs}</span>`}<span>${count} in hand</span></div>
    <div class="meta" title="Consecutive misses. Reach ${CONFIG.MISSES_FOR_EVENT} and you draw an Event card."><span class="pips">${pips}</span><span>misses in a row</span></div>
  </div>`;
}

function pilesHTML() {
  const tokens = [[YOU, 'me', 'Your token'], [BOT, 'them', botName() + '\'s token']]
    .map(([id, cls, title]) => G.tokens[id] ? `<span class="token ${cls}" title="${esc(title)}"></span>` : '').join('');
  const canPlace = G.status === 'setup' && !G.tokens.you;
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

function baseHTML() {
  const base = baseCards.you;
  if (!base) {
    return `<div class="basecard empty"><h3>Your base card</h3><p>Place your token on the Base Deck to get one. ${esc(botName())} can't see it.</p></div>`;
  }
  const slots = base.map(t => {
    const have = hands.you.includes(t);
    return `<button class="slot ${have ? 'have' : 'need'}" ${have ? 'disabled' : `data-act="pick" data-t="${t}"`}
      title="${have ? 'You hold this' : 'Click to ask for this'}">
      ${cardHTML(t, 'mini')}<span class="mark">${have ? '✓ held' : 'need'}</span></button>`;
  }).join('');
  const got = base.filter(t => hands.you.includes(t)).length;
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
  const targets = new Set(baseCards.you || []);
  const cards = sortTypes(hands.you).map(t => cardHTML(t, targets.has(t) ? 'target' : '')).join('');
  const intel = ui.intel.length ? `<ul class="intel">${ui.intel.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  return `<div class="handwrap"><div class="hhead"><h3>Your hand</h3><span>${hands.you.length} cards · outlined cards are on your base card</span></div>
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
      <li><b>Lives.</b> You and ${esc(botName())} each have ${CONFIG.STARTING_LIVES}. Lose a round, lose a life. At 0 you're out.</li>
      <li><b>Setup.</b> Each round, place your token on the Base Deck. You get one secret base card listing 4 type cards, then draw ${CONFIG.HAND_SIZE} type cards.</li>
      <li><b>Goal.</b> Be first to hold all 4 type cards on your base card.</li>
      <li><b>Your turn.</b> Ask for one specific type card (a color and a shape). If ${esc(botName())} has it, they must hand it over. If not, you draw a card from the Type Deck.</li>
      <li><b>Events.</b> Miss ${CONFIG.MISSES_FOR_EVENT} times in a row and you also draw an Event card. Some help you, some hurt you, some mess with your opponent. The same goes for ${esc(botName())}.</li>
      <li><b>Turns alternate</b>${CONFIG.GO_AGAIN_ON_HIT ? ', but a hit lets you ask again' : ' after every ask'}.</li>
    </ol>
    <p class="muted">Tip: asking is also bluffing. Every question tells ${esc(botName())} a little about your base card, and ${esc(botName())} sometimes asks for cards it doesn't need.</p>
    <button class="primary" data-act="closerules">Got it</button>`, 'wide');
}

function tutorHTML() {
  return overlay(`<h2>Search the Type Deck</h2><p>Pick the card you want. The deck is shuffled afterward.</p>
    <div class="choices">${ui.tutor.options.map(t => `<button class="choice" data-act="tutorpick" data-t="${t}">${cardHTML(t)}</button>`).join('')}</div>`, 'wide');
}

function eventModalHTML() {
  const p = G.pending, mineEv = p.from === YOU;
  return overlay(`<h2>${mineEv ? 'You drew an Event card' : esc(botName()) + ' drew an Event card'}</h2>
    ${eventCardHTML(p.event)}
    <button class="primary" data-act="resolve">${mineEv ? 'Resolve event' : 'Continue'}</button>`);
}

function resultHTML() {
  const r = G.result, iWon = r.winner === YOU, over = G.status === 'gameOver';
  const title = over ? (iWon ? 'You win the game!' : `${botName()} wins the game`) : (iWon ? 'You won the round!' : 'You lost the round');
  const reveal = r.base
    ? `<p>${iWon ? 'Your' : esc(botName()) + '\'s'} base card:</p><div class="revealrow">${r.base.map(t => cardHTML(t, 'mini')).join('')}</div>`
    : `<p class="muted">You gave up the round.</p>`;
  const lives = [YOU, BOT].map(id => `<div class="lr"><b>${id === YOU ? 'You' : esc(botName())}</b><span class="hearts">${heartsHTML(id)}</span></div>`).join('');
  return overlay(`<h2>${title}</h2>${reveal}<div class="livesrow">${lives}</div>
    <button class="primary" data-act="next">${over ? 'Play again' : `Start round ${G.round + 1}`}</button>`);
}

function modalHTML() {
  if (ui.showRules) return rulesHTML();
  if (G.status === 'roundOver' || G.status === 'gameOver') return resultHTML();
  if (ui.tutor) return tutorHTML();
  if (G.pending) return eventModalHTML();
  return '';
}

function gameHTML() {
  const msg = canAsk() ? { t: 'Your turn. Pick a color and a shape, then ask.', c: 'go' } : { t: G.msg || '', c: G.cls || '' };
  return `<div class="shell">
    <header class="topbar">
      <div class="logo">Gene<span>Pool</span></div>
      <div class="topmeta">Round ${G.round} · vs ${esc(botName())}</div>
      <div class="topbtns"><button class="ghost" data-act="restart">New game</button><button class="ghost" data-act="rules">Rules</button></div>
    </header>
    <section class="duel">${panelHTML(BOT)}${panelHTML(YOU)}</section>
    <div class="banner ${msg.c}" role="status">${esc(msg.t)}${lastEventHTML()}</div>
    <section class="board">${pilesHTML()}${logHTML()}</section>
    <section class="mine">${baseHTML()}${askHTML()}${handHTML()}</section>
  </div>${modalHTML()}`;
}

function render() {
  const root = $('#app');
  if (root && G) root.innerHTML = gameHTML();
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
    case 'pick':
      if (canAsk()) { const [c, s] = d.t.split('-'); ui.color = c; ui.shape = s; render(); }
      else toast('Wait for your turn, then click a card to ask for it.');
      break;
    case 'ask': submitAsk(); break;
    case 'token': placeToken(); break;
    case 'resolve': resolveEvent(); break;
    case 'tutorpick': takeFromDeck(YOU, d.t, false); break;
    case 'askconcede': ui.confirmConcede = true; render(); break;
    case 'cancelconcede': ui.confirmConcede = false; render(); break;
    case 'concede': ui.confirmConcede = false; concede(); break;
    case 'next': startNext(); break;
    case 'restart': if (window.confirm('Start a brand new game? Current progress will be lost.')) newGame(); break;
    case 'rules': ui.showRules = true; render(); break;
    case 'closerules': ui.showRules = false; render(); break;
  }
});

newGame();
