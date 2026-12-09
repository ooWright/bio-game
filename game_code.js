/* =====================================================================
   GENE POOL (single player) — you vs. a simple bot
   Static site: no server, no API key, no libraries, no multiplayer code.
   ===================================================================== */
'use strict';

/* ------------------------------ CONFIG ------------------------------ */
const CONFIG = {
  STARTING_LIVES: 3,
  HAND_SIZE: 5,            // regulator cards drawn once your chromatin is open
  COPIES_PER_REG: 3,       // copies of each regulator card in the Regulator Deck
  PROTEIN_TO_WIN: 3,       // functional protein copies needed to win the round
  MRNA_TO_WIN: 3,          // mRNA copies needed (the gene must stay ON across turns) to make protein
  GO_AGAIN_ON_HIT: false,  // true = a "yes" lets the asker ask again
  BOT_NAME: 'Helix',
  BOT_BLUFF_CHANCE: 0.2,   // chance the bot asks for a card it does not need
  STEP_DELAY: 900          // ms pause between bot steps
};

/* ------------------------------- DATA ------------------------------- */
const YOU = 'you', BOT = 'bot';

// Regulator cards = the things a gene needs, plus a Silencer (DNA site) + Repressor (protein) pair that can turn a gene down.
// kind: dna (DNA sequence) | basal (core machinery) | act (cell-specific activator) | off (OFF switch)
const REGS = {
  promoter:  { name: 'Promoter', kind: 'dna', icon: '🏁', c: '#3b82f6', role: 'DNA landing pad at the start of the gene' },
  enhancer:  { name: 'Enhancer', kind: 'dna', icon: '📣', c: '#3b82f6', role: 'DNA stretch that boosts transcription when activators bind it' },
  basal:     { name: 'Pol II + GTFs', kind: 'basal', icon: '⚙️', c: '#8b8df0', role: 'General transcription factors position RNA polymerase II on the promoter, and Pol II reads the gene' },
  coact:     { name: 'Coactivator (Mediator)', kind: 'basal', icon: '🤝', c: '#8b8df0', role: 'Bridge between activators at the enhancer and Pol II at the promoter. Also recruits enzymes like HATs' },
  actLiver:  { name: 'Liver activator', kind: 'act', icon: '🔑', c: '#c9803a', cell: 'liver', role: 'Activator protein found in liver cells' },
  actMuscle: { name: 'Muscle activator', kind: 'act', icon: '🔑', c: '#e5484d', cell: 'muscle', role: 'Activator protein found in muscle cells' },
  actSkin:   { name: 'Skin activator', kind: 'act', icon: '🔑', c: '#f0a98a', cell: 'skin', role: 'Activator protein found in skin cells' },
  actBeta:   { name: 'Pancreas activator', kind: 'act', icon: '🔑', c: '#f2c01e', cell: 'beta', role: 'Activator protein found in pancreas beta cells' },
  actBlood:  { name: 'Blood activator', kind: 'act', icon: '🔑', c: '#d6336c', cell: 'blood', role: 'Activator protein found in red blood cell precursors' },
  actNeuron: { name: 'Neuron activator', kind: 'act', icon: '🔑', c: '#2fa968', cell: 'neuron', role: 'Activator protein found in nerve cells' },
  silencer:  { name: 'Silencer', kind: 'dna', icon: '🔇', c: '#ff5fa2', role: 'A DNA site. Alone it does nothing. It only turns the gene down when a repressor is bound to it' },
  repressor: { name: 'Repressor', kind: 'off', icon: '🛑', c: '#ff5fa2', role: 'Protein that binds a silencer and lowers transcription. It needs the silencer site to work' }
};
const TYPES = Object.keys(REGS);                       // every regulator card id
const isOff = t => t === 'repressor';
const KIND_TAG = { dna: 'DNA element', basal: 'Machinery', act: 'Activator', off: 'Repressor protein' };

// Cell cards: the cell you are, the gene it needs to switch ON, and its 4 required regulators.
const CELLS = {
  liver:  { name: 'Liver cell', gene: 'Albumin gene', c: '#c9803a', need: ['actLiver', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Liver cells make albumin, a blood protein.' },
  muscle: { name: 'Muscle cell', gene: 'Myosin gene', c: '#e5484d', need: ['actMuscle', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Muscle cells make myosin, the protein that contracts.' },
  skin:   { name: 'Skin cell', gene: 'Keratin gene', c: '#f0a98a', need: ['actSkin', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Skin cells make keratin, the tough protein in skin.' },
  beta:   { name: 'Pancreas cell', gene: 'Insulin gene', c: '#f2c01e', need: ['actBeta', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Pancreas beta cells make insulin to control blood sugar.' },
  blood:  { name: 'Red blood cell', gene: 'Globin gene', c: '#d6336c', need: ['actBlood', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Developing red blood cells make globin to carry oxygen.' },
  neuron: { name: 'Nerve cell', gene: 'Neurofilament gene', c: '#2fa968', need: ['actNeuron', 'enhancer', 'coact', 'promoter', 'basal'],
            why: 'Nerve cells make neurofilaments that give them structure.' }
};
const CELL_IDS = Object.keys(CELLS);
// Simple cell silhouettes (viewBox 100x100). The nucleus is drawn on top.
const CELL_SVG = {
  liver:  '<polygon points="50,8 87,28 87,72 50,92 13,72 13,28"/>',
  muscle: '<rect x="6" y="30" width="88" height="40" rx="20"/>',
  skin:   '<rect x="14" y="14" width="72" height="72" rx="10"/>',
  beta:   '<circle cx="50" cy="50" r="40"/><circle cx="26" cy="68" r="4" class="dots"/><circle cx="72" cy="30" r="4" class="dots"/><circle cx="72" cy="70" r="4" class="dots"/>',
  blood:  '<circle cx="50" cy="50" r="40"/><ellipse cx="50" cy="50" rx="14" ry="9" class="dimple"/>',
  neuron: '<path d="M50 30 L50 6 M30 40 L8 24 M70 40 L92 24 M34 62 L12 88 M66 62 L88 88" stroke-width="7" stroke-linecap="round" class="arms"/><circle cx="50" cy="50" r="24"/>'
};

/* ------------------------------ HELPERS ----------------------------- */
const $ = sel => document.querySelector(sel);
const rnd = n => Math.floor(Math.random() * n);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const typeLabel = t => REGS[t].name;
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
let baseCards = { you: null, bot: null };   // each side's secret list of 4 required regulators
let cells = { you: null, bot: null };       // each side's cell card (id from CELLS)
let epoch = 0;                              // bumps on every new round/game so stale timers do nothing
const ui = { reg: null, showRules: false, showGuide: false, intel: [], confirmConcede: false };

function log(msg) { G.log.push(msg); if (G.log.length > 60) G.log.shift(); }
function say(text, cls = 'wait') { G.msg = text; G.cls = cls; }
function later(fn, ms = CONFIG.STEP_DELAY) {
  const e = epoch;
  setTimeout(() => { if (e === epoch) fn(); }, ms);
}
const blockers = id => (G && G.repressed ? G.repressed[id] : []);   // OFF cards bound to this player's gene
const isOpen = id => !!G.chrom && G.chrom[id] === 'open';
// The gene turns ON only if chromatin is open, all 4 regulators are ATTACHED, and no repressor is bound to the gene.
const geneOn = id => !!baseCards[id] && isOpen(id) && baseCards[id].every(t => G.bound[id].includes(t)) && !blockers(id).length;
const hasWon = id => !!G.mrna && G.prot[id] >= CONFIG.PROTEIN_TO_WIN;
const needsFix = id => !isOpen(id) || blockers(id).length > 0;
const canAsk = () => !!G && G.status === 'play' && G.turn === YOU && !G.resolving;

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
  G.deck = shuffle(TYPES.flatMap(t => Array(CONFIG.COPIES_PER_REG).fill(t)));
  G.cells = shuffle(CELL_IDS.slice());
  G.chrom = { you: 'closed', bot: 'closed' };
  G.mrna = { you: 0, bot: 0 };           // transcripts made; protein is made at MRNA_TO_WIN
  G.prot = { you: 0, bot: 0 };           // proteins made by translation
  G.bound = { you: [], bot: [] };       // regulators attached to each gene (safe from asks and steals)
  G.repressed = { you: [], bot: [] };   // silencers/repressors bound to each gene
  G.tokens = {};
  G.first = first;
  G.turn = null;
  G.result = null;
  G.resolving = false;
  G.botDenied = null;
  hands = { you: [], bot: [] };
  baseCards = { you: null, bot: null };
  cells = { you: null, bot: null };
  ui.reg = null; ui.intel = []; ui.confirmConcede = false;
  log(`Round ${G.round} begins.`);
  say('The DNA is packed tight (heterochromatin). Add an acetyl to loosen the histones and open the chromatin.', 'go');
  render();
}

function deal(id) {
  cells[id] = G.cells.shift();
  baseCards[id] = sortTypes(CELLS[cells[id]].need);
  drawCards(id, CONFIG.HAND_SIZE);
}

function placeToken() {
  if (!G || G.status !== 'setup' || G.tokens.you) return;
  G.tokens.you = true; G.chrom.you = 'open';
  deal(YOU);
  log(`You add an acetyl. Histones loosen: heterochromatin becomes euchromatin. You are a ${CELLS[cells.you].name}.`);
  say(`Chromatin open! ${botName()} is adding an acetyl too.`, 'wait');
  render();
  later(() => {
    G.tokens.bot = true; G.chrom.bot = 'open';
    deal(BOT);
    log(`${botName()} adds an acetyl and opens chromatin. ${botName()} is a ${CELLS[cells.bot].name}.`);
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
  G.turn = null; G.resolving = false;
  G.status = G.lives[loser] <= 0 ? 'gameOver' : 'roundOver';
  G.result = { winner, loser, conceded, base: conceded ? null : sortTypes(baseCards[winner]), cell: cells[winner] };
  log(S(winner, `Your protein is made! ${botName()} loses a life.`, `${botName()} makes its protein! You lose a life.`));
  render();
}

// If anybody has completed their base card, end the round. `pref` is checked first.
function settleWin(pref) {
  botPlace();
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
  produce(G.turn);
  if (settleWin(G.turn)) return;
  if (G.turn === BOT) {
    G.resolving = true;
    botBind();
    if (needsFix(BOT)) { say(`${botName()} is fixing a problem with its gene.`, 'wait'); render(); return later(() => fixProblem(BOT)); }
    say(`${botName()} is choosing a regulator to ask for.`, 'wait');
    render();
    later(botTurn);
  } else {
    say(needsFix(YOU) ? 'Your gene is stuck OFF. Fix the problem below, or keep asking.' : 'Your turn. Pick a regulator, then ask.', 'go');
    render();
  }
}

// Start of each turn: an ON gene makes mRNA; an OFF gene makes none and its mRNA degrades.
function produce(who) {
  botPlace();
  if (!baseCards[who]) return;
  const nm = botName();
  if (geneOn(who)) {
    G.mrna[who] = Math.min(CONFIG.MRNA_TO_WIN, G.mrna[who] + 1);
    log(S(who, `Transcription: your gene is ON, so mRNA is made (${G.mrna.you}).`, `${nm}'s gene is ON and makes mRNA (${G.mrna.bot}).`));
  } else if (G.mrna[who] > 0) {
    G.mrna[who]--;
    log(S(who, 'Your gene is OFF. No new mRNA, and one transcript degrades.', `${nm}'s gene is OFF and one transcript degrades.`));
  }
  if (G.mrna[who] > 0) {
    G.prot[who]++;
    log(S(who, `Translation: ribosomes make protein (${G.prot.you}/${CONFIG.PROTEIN_TO_WIN}).`, `${nm}'s ribosomes make protein (${G.prot.bot}/${CONFIG.PROTEIN_TO_WIN}).`));
  } else if (G.prot[who] > 0) {
    G.prot[who]--;
    log(S(who, 'No mRNA left, so a protein is degraded.', `${nm} has no mRNA left, so a protein is degraded.`));
  }
}

// Spend your turn to repair your gene: re-open chromatin first, then release one OFF switch.
function fixProblem(who) {
  if (G.status !== 'play' || G.turn !== who) return;
  if (!isOpen(who)) {
    G.chrom[who] = 'open';
    log(S(who, 'You add a new acetyl. Chromatin is open again (euchromatin).', `${botName()} adds a new acetyl and reopens its chromatin.`));
  } else {
    const off = blockers(who);
    if (!off.length) return endTurn(who, false);
    G.deck.push(...off.splice(0)); shuffle(G.deck);
    log(S(who, 'You pull the repressor and its silencer site off your gene. Both cards go back to the Regulator Deck.', `${botName()} pulls the repressor off its gene and shuffles the cards back.`));
  }
  if (settleWin(who)) return;
  endTurn(who, false);
}

function endTurn(who, wasHit) {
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

// You pressed "Ask".
function submitAsk() {
  if (!canAsk() || !ui.reg) return;
  const card = ui.reg;
  ui.reg = null;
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
    if (asker === YOU) say(hit ? `${botName()} had it!` : 'No luck. Drawing from the Regulator Deck.', hit ? 'good' : 'bad');
    else say(hit ? 'You had it, so it goes across the table.' : 'You said no.', 'wait');
    render();
    later(() => afterAsk(asker, card, hit));
  });
}

function afterAsk(asker, card, hit) {
  if (hit) {
    hands[asker].push(card);
    log(S(asker, `You receive a ${typeLabel(card)}.`, `${botName()} receives a ${typeLabel(card)}.`));
    if (settleWin(asker)) return;
    return endTurn(asker, true);
  }
  const got = drawCards(asker, 1);
  log(got.length
    ? S(asker, 'You draw from the Regulator Deck.', `${botName()} draws from the Regulator Deck.`)
    : 'The Regulator Deck is empty, so nothing is drawn.');
  if (settleWin(asker)) return;
  endTurn(asker, false);
}

/* --------------------------------- BOT ------------------------------ */
function botChooseCard() {
  const missing = baseCards.bot.filter(t => !hands.bot.includes(t) && !G.bound.bot.includes(t));
  if (!missing.length) return TYPES[rnd(TYPES.length)];
  if (Math.random() < CONFIG.BOT_BLUFF_CHANCE) {            // bluff: ask for something it doesn't need
    const decoys = TYPES.filter(t => !missing.includes(t));
    return decoys[rnd(decoys.length)];
  }
  let pool = missing.filter(t => t !== G.botDenied);        // don't repeat the card you just said no to
  if (!pool.length) pool = missing;
  return pool[rnd(pool.length)];
}

// Attach a regulator from your hand to your gene. Free, but chromatin must be open and the card must fit a slot.
function attachCard(t) {
  if (!canAsk() || !baseCards.you) return;
  if (!isOpen(YOU)) return toast('Chromatin is closed. Add an acetyl first, then attach.');
  const i = hands.you.indexOf(t);
  if (i < 0 || !baseCards.you.includes(t) || G.bound.you.includes(t)) return;
  hands.you.splice(i, 1); G.bound.you.push(t);
  log(`You attach the ${typeLabel(t)} to your gene. ${botName()} can't touch it.`);
  if (settleWin(YOU)) return;
  render();
}

// Bind a Silencer (DNA site) + Repressor (protein) pair to the opponent's gene. Neither works without the other.
const hasPair = id => hands[id].includes('silencer') && hands[id].includes('repressor');
function repressFoe() {
  if (!canAsk() || !hasPair(YOU)) return;
  for (const k of ['silencer', 'repressor']) { hands.you.splice(hands.you.indexOf(k), 1); G.repressed.bot.push(k); }
  log(`You bind a repressor to a silencer site on ${botName()}'s gene. Their gene is turned down until they pull it off.`);
  render();
}

// Bot: attach needed cards (face down for you), and aim any OFF cards at your gene.
function botPlace() {
  if (!baseCards.bot || !isOpen(BOT)) return;
  for (const t of baseCards.bot) {
    const i = hands.bot.indexOf(t);
    if (i >= 0 && !G.bound.bot.includes(t)) {
      hands.bot.splice(i, 1); G.bound.bot.push(t);
      log(`${botName()} attaches a face-down card to its gene.`);
    }
  }
}
function botBind() {
  if (!hasPair(BOT)) return;
  for (const k of ['silencer', 'repressor']) { hands.bot.splice(hands.bot.indexOf(k), 1); G.repressed.you.push(k); }
  log(`${botName()} binds a repressor to a silencer site on YOUR gene! It stays turned down until you pull it off.`);
  toast(`${botName()} bound a repressor to your gene. Spend a turn to remove it.`, 5000);
}

function botTurn() {
  if (G.status !== 'play' || G.turn !== BOT) return;
  if (needsFix(BOT)) return fixProblem(BOT);
  doAsk(BOT, botChooseCard());
}

/* ------------------------------ RENDERING --------------------------- */
function cardHTML(t, cls = '') {
  const r = REGS[t];
  return `<div class="card type ${cls}" style="--c:${r.c}" role="img" aria-label="${esc(r.name)}: ${esc(r.role)}" title="${esc(r.role)}">
    <span class="ricon" aria-hidden="true">${r.icon}</span><span class="clabel">${esc(r.name)}</span><span class="ktag">${KIND_TAG[r.kind]}</span></div>`;
}

function cellCardHTML(id, cls = '') {
  const c = CELLS[id];
  return `<div class="card cell ${cls}" style="--c:${c.c}" role="img" aria-label="${esc(c.name)}">
    <svg class="cellsvg" viewBox="0 0 100 100" aria-hidden="true">${CELL_SVG[id]}<circle class="nuc" cx="50" cy="50" r="11"/></svg>
    <b>${esc(c.name)}</b><span>${esc(c.gene)}</span></div>`;
}

function heartsHTML(id) {
  return Array.from({ length: CONFIG.STARTING_LIVES }, (_, i) =>
    `<span class="heart ${i < G.lives[id] ? 'on' : 'off'}" aria-hidden="true">♥</span>`).join('') +
    `<span class="sr">${G.lives[id]} lives</span>`;
}

function chromHTML(id) {
  const open = isOpen(id);
  return `<div class="meta chrom ${open ? 'open' : 'shut'}" title="${open ? 'Euchromatin: loose DNA that proteins can reach' : 'Heterochromatin: tightly packed DNA, gene stays OFF'}">
    <span>${open ? '🧬 Euchromatin (open)' : '🔒 Heterochromatin (closed)'}</span></div>`;
}

function panelHTML(id) {
  const mine = id === YOU;
  const active = G.status === 'play' && G.turn === id;
  const count = hands[id].length;
  const backs = mine ? '' : Array.from({ length: Math.min(count, 12) }, () => '<i></i>').join('');
  return `<div class="panel ${mine ? 'me' : 'them'} ${active ? 'active' : ''}">
    <div class="who"><span class="dot"></span><b>${mine ? 'You' : esc(botName())}</b>${active ? `<em>${mine ? 'your' : 'their'} turn</em>` : ''}</div>
    <div class="hearts">${heartsHTML(id)}</div>
    ${chromHTML(id)}
    ${G.repressed[id].length ? `<div class="meta chrom shut">🛑 Bound to gene: ${esc(G.repressed[id].map(typeLabel).join(', '))}</div>` : ''}
    <div class="meta" title="mRNA copies. ${CONFIG.MRNA_TO_WIN} makes protein."><span class="pips">${Array.from({ length: CONFIG.MRNA_TO_WIN }, (_, i) => `<span class="pip mrna ${i < G.mrna[id] ? 'on' : ''}"></span>`).join('')}</span><span>mRNA</span></div>
    <div class="meta" title="Proteins made. ${CONFIG.PROTEIN_TO_WIN} wins the round."><span class="pips">${Array.from({ length: CONFIG.PROTEIN_TO_WIN }, (_, i) => `<span class="pip prot ${i < G.prot[id] ? 'on' : ''}"></span>`).join('')}</span><span>protein</span></div>
    <div class="meta"><span class="backs bound" title="Attached to the gene">${Array.from({ length: G.bound[id].length }, () => '<i></i>').join('')}</span><span>${G.bound[id].length} attached${mine ? '' : ' (face down)'}</span></div>
    <div class="meta">${mine ? '' : `<span class="backs" title="${count} cards in hand">${backs}</span>`}<span>${count} in hand</span></div>
  </div>`;
}

function pilesHTML() {
  const tokens = [[YOU, 'me', 'Your acetyl'], [BOT, 'them', botName() + '\'s acetyl']]
    .map(([id, cls, title]) => G.tokens[id] ? `<span class="token ${cls}" title="${esc(title)}">Ac</span>` : '').join('');
  const canPlace = G.status === 'setup' && !G.tokens.you;
  return `<div class="piles">
    <div class="pile cell ${canPlace ? 'glow' : ''}">
      <div class="stack"><div class="back"><span>Cell</span></div><div class="tokens">${tokens}</div></div>
      <div class="plabel">Cell Deck <small>${G.cells.length} left</small></div>
      ${canPlace ? '<button class="primary" data-act="token">Add your acetyl (Ac)</button>' : ''}
    </div>
    <div class="pile reg">
      <div class="stack"><div class="back"><span>Regulators</span></div></div>
      <div class="plabel">Regulator Deck <small>${G.deck.length} left</small></div>
    </div>
  </div>`;
}

function baseHTML() {
  const base = baseCards.you;
  if (!base) {
    return `<div class="basecard empty"><h3>Your cell</h3><p>Add an acetyl to open your chromatin. You will be dealt a cell and the 5 regulators its gene needs. ${esc(botName())} can't see them.</p></div>`;
  }
  const c = CELLS[cells.you];
  const slots = base.map(t => {
    if (G.bound.you.includes(t)) return `<div class="slot have" title="Attached. Face down for ${esc(botName())}.">${cardHTML(t, 'mini')}<span class="mark">✓ attached</span></div>`;
    if (hands.you.includes(t)) return `<button class="slot ready" data-act="attach" data-t="${t}" title="Click to attach">${cardHTML(t, 'mini')}<span class="mark">attach it</span></button>`;
    return `<button class="slot need" data-act="pick" data-t="${t}" title="Click to ask for this">${cardHTML(t, 'mini')}<span class="mark">need</span></button>`;
  }).join('');
  const got = base.filter(t => G.bound.you.includes(t)).length;
  const off = blockers(YOU);
  const open = isOpen(YOU);
  const on = geneOn(YOU);
  const chk = (ok, text) => `<li class="${ok ? 'ok' : 'no'}"><b>${ok ? '✓' : '✗'}</b> ${text}</li>`;
  return `<div class="basecard"><div class="bchead"><h3>Your cell: ${esc(c.name)}</h3><span>Goal: turn the ${esc(c.gene)} ON · secret</span></div>
    <div class="cellrow">${cellCardHTML(cells.you)}
      <div class="cellinfo"><p class="muted">${esc(c.why)}</p>
        <div class="gene ${on ? 'on' : 'off'}">Gene: ${on ? 'ON, making mRNA' : 'OFF'}</div>
        <ul class="checks">
          ${chk(open, open ? 'Chromatin open (euchromatin)' : 'Chromatin closed (heterochromatin)')}
          ${chk(got === base.length, `${got} of ${base.length} regulators attached`)}
          ${chk(G.prot.you >= CONFIG.PROTEIN_TO_WIN, `${G.mrna.you} mRNA · ${G.prot.you} of ${CONFIG.PROTEIN_TO_WIN} protein made`)}
          ${chk(!off.length, off.length ? `Repressed by: ${off.map(typeLabel).join(', ')}` : 'No repressor bound to your gene')}
        </ul></div></div>
    <div class="slots">${slots}</div></div>`;
}

function askHTML() {
  const ok = canAsk();
  const groups = [['dna', 'DNA'], ['basal', 'Machinery'], ['act', 'Activators'], ['off', 'Repressor']];
  const rows = groups.map(([k, label]) => `<div class="row"><span class="rl">${label}</span><div class="opts">${
    TYPES.filter(t => REGS[t].kind === k).map(t => `<button class="sw ${ui.reg === t ? 'sel' : ''}" style="--c:${REGS[t].c}" data-act="reg" data-v="${t}" ${ok ? '' : 'disabled'}
      aria-pressed="${ui.reg === t}" title="${esc(REGS[t].role)}"><span class="ic" aria-hidden="true">${REGS[t].icon}</span>${esc(REGS[t].name)}</button>`).join('')}</div></div>`).join('');
  const ready = ok && ui.reg;
  const label = ready ? `Ask for a ${typeLabel(ui.reg)}` : 'Ask for a regulator';
  const fixes = [];
  if (ok && baseCards.you && !isOpen(YOU)) fixes.push('<button class="primary alt" data-act="fix">Add a new acetyl (reopen chromatin, uses your turn)</button>');
  else if (ok && blockers(YOU).length) fixes.push(`<button class="primary alt" data-act="fix">Remove ${esc(typeLabel(blockers(YOU)[0]))} (uses your turn)</button>`);
  const concede = ok ? (ui.confirmConcede
    ? `<button class="danger" data-act="concede">Yes, give up this round</button><button class="ghost" data-act="cancelconcede">Keep playing</button>`
    : `<button class="ghost" data-act="askconcede">Give up round</button>`) : '';
  return `<div class="ask ${ok ? '' : 'off'}">
    ${rows}
    <div class="row actions"><button class="primary" data-act="ask" ${ready ? '' : 'disabled'}>${label}</button>${fixes.join('')}${concede}</div>
  </div>`;
}

function handHTML() {
  const need = baseCards.you || [], ok = canAsk();
  const cards = sortTypes(hands.you).map(t => {
    const dup = G.bound.you.includes(t);
    if (t === 'silencer' || t === 'repressor') {
      if (hasPair(YOU)) return `<button class="hc act" ${ok ? '' : 'disabled'} data-act="repress" data-t="${t}" title="Bind the Silencer + Repressor pair to ${esc(botName())}'s gene">${cardHTML(t)}<span>Bind pair</span></button>`;
      return `<div class="hc dim" title="${t === 'silencer' ? 'A silencer is only a DNA site. It does nothing without a repressor.' : 'A repressor needs a silencer site to bind.'}">${cardHTML(t)}<span>Needs ${t === 'silencer' ? 'repressor' : 'silencer'}</span></div>`;
    }
    if (need.includes(t) && !dup) return `<button class="hc act" ${ok ? '' : 'disabled'} data-act="attach" data-t="${t}" title="Attach to your gene">${cardHTML(t, 'target')}<span>Attach</span></button>`;
    return `<div class="hc dim" title="Your gene has no site for this card">${cardHTML(t)}<span>${dup ? 'Spare' : 'Not needed'}</span></div>`;
  }).join('');
  const intel = ui.intel.length ? `<ul class="intel">${ui.intel.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  return `<div class="handwrap"><div class="hhead"><h3>Your hand</h3><span>${hands.you.length} cards · attach the outlined ones to your gene. Only cards in your hand can be asked for.</span></div>
    <div class="hand">${cards || '<p class="muted">No regulators in hand. Add your acetyl first.</p>'}</div>${intel}</div>`;
}

function logHTML() {
  const lines = G.log.slice(-14).reverse().map(l => `<li>${esc(l)}</li>`).join('');
  return `<aside class="logbox"><h3>Table talk</h3><ul>${lines}</ul></aside>`;
}

function overlay(inner, cls = '') { return `<div class="overlay"><div class="modal ${cls}" role="dialog" aria-modal="true">${inner}</div></div>`; }

function rulesHTML() {
  return overlay(`<h2>How to play</h2>
    <ol class="rules">
      <li><b>The idea.</b> Every cell holds the same DNA, but each cell type turns on different genes. A gene is OFF until the right regulators are all in place. Your job is to switch yours ON.</li>
      <li><b>Lives.</b> You and ${esc(botName())} each have ${CONFIG.STARTING_LIVES}. Lose a round, lose a life. At 0 you're out.</li>
      <li><b>Start: open the chromatin.</b> DNA starts wrapped tightly around histones (heterochromatin), and no gene can be read. Add an <b>acetyl (Ac)</b> to loosen the histones. The DNA becomes euchromatin, and everything else can begin. You are dealt a <b>cell card</b> (liver, muscle, skin...) and ${CONFIG.HAND_SIZE} regulator cards.</li>
      <li><b>Goal.</b> Your cell's gene needs 5 specific regulators: a cell-specific activator and the enhancer it binds, a coactivator, the promoter, and the Pol II machinery. <b>Attach</b> all 5 to your gene (free, any time on your turn, chromatin must be open) and the gene turns ON, as long as nothing is repressing it. At the start of each of your turns an ON gene makes mRNA (transcription), mRNA makes protein (translation), and you win with ${CONFIG.PROTEIN_TO_WIN} proteins. An OFF gene makes nothing and your mRNA and protein break down, so you must keep it ON.</li>
      <li><b>Attached cards are safe.</b> Only cards in your hand can be asked for. Your attached cards are face up for you and face down for ${esc(botName())}. Cards in your hand that your gene has no site for are just trade bait.</li>
      <li><b>Your turn.</b> Ask ${esc(botName())} for one regulator. If they have it, they hand it over. If not, you draw from the Regulator Deck.</li>
      <li><b>Silencers and repressors.</b> A silencer is just a DNA site, and it does nothing alone. A repressor protein does nothing without a site to bind. Hold both and you can <b>bind the pair</b> to your opponent's gene to turn it down. They must spend a turn pulling it off. ${esc(botName())} can do the same to you.</li>
      <li><b>Turns alternate</b>${CONFIG.GO_AGAIN_ON_HIT ? ', but a hit lets you ask again' : ' after every ask'}.</li>
    </ol>
    <p class="muted">Simplified on purpose: real genes need many more than five factors, but the ON/OFF logic is the same. Every ask also hints at your cell type, and ${esc(botName())} sometimes bluffs.</p>
    <button class="primary" data-act="closerules">Got it</button>`, 'wide');
}

function guideHTML() {
  return overlay(`<h2>Biology guide</h2>
    <p class="muted">Organized by the stages in the Amoeba Sisters' Gene Expression and Regulation video. The game covers transcription and translation. <b>Gene expression</b> is using a gene's information to make a functional product, usually a protein. <b>Gene regulation</b> controls whether, when and how much. Every cell has the same DNA, and most genes are OFF most of the time.</p>
    <ol class="rules">
      <li><b>Transcription level: is the gene being read?</b>
        <i>Chromatin:</i> histone acetyltransferases add acetyl groups to histone tails, so DNA loosens from tight heterochromatin into open euchromatin. HDACs remove acetyls and DNA methylation tags DNA for silencing, so chromatin closes. <i>Game: the acetyl (Ac) that opens your chromatin to start the round.</i><br>
        <i>Transcription factors:</i> the promoter is where general transcription factors and RNA polymerase II assemble. An enhancer is only DNA, often far from the gene. It works when activator proteins bind it, so an enhancer and its activator are a pair, and neither does much alone. Activators differ by cell type, so different cells turn on different genes. Coactivators do not bind DNA themselves. They attach to activators and help the gene turn on, for example by recruiting HATs and linking to the machinery. Mediator is a large coactivator complex that bridges the activators at the enhancer to Pol II at the promoter as DNA loops, which is how a faraway enhancer reaches the gene. A silencer is a DNA site that a repressor protein binds to lower transcription. A silencer alone does nothing, and a repressor can act in several ways, so it is often a dimmer, not a switch. <i>Game: regulator cards, attaching, silencer and repressor pair, and the mRNA meter (transcription makes mRNA, and an OFF gene lets its mRNA break down).</i></li>
      <li><b>Translation level: do ribosomes make protein?</b> Cells can control translation initiation. For example, under stress, initiation factors such as eIF-2 can be modified so most translation shuts down. <i>Game: translation block, initiation complex.</i></li>
    </ol>
    <p class="muted">Eukaryotes have many chances to regulate expression. Prokaryotes mostly regulate transcription, often with operons. The game does not include operons.</p>
    <h3>Where the game simplifies</h3>
    <ol class="rules">
      <li>Promoters and enhancers are DNA sequences that are always in the gene. The cards stand for the right proteins being bound there.</li>
      <li>Real genes use dozens of factors. Here every gene needs the same 4 cards plus its own activator, which is the cell-specific part. Mediator is folded into the Coactivator card, and Pol II and the general TFs share a card.</li>
      <li>One acetyl does not open a whole genome. Histone marks are many, local and gradual.</li>
      <li>Repressors are a cell's own regulators, not attacks from a rival cell, and cells do not compete over factors. The game also never closes chromatin again, but real cells do it with HDACs and DNA methylation.</li>
      <li>Real regulation is continuous and simultaneous, not turn by turn, and expression does not stop at 3 proteins. The game also skips regulation after translation, such as protein folding and breakdown.</li>
    </ol>
    <button class="primary" data-act="closeguide">Got it</button>`, 'wide');
}

function resultHTML() {
  const r = G.result, iWon = r.winner === YOU, over = G.status === 'gameOver';
  const title = over ? (iWon ? 'You win the game!' : `${botName()} wins the game`) : (iWon ? 'Your gene is expressed!' : `${botName()} expressed its gene`);
  const reveal = r.base
    ? `<p>${iWon ? 'Your' : esc(botName()) + '\'s'} ${esc(CELLS[r.cell].gene)} switched ON in a ${esc(CELLS[r.cell].name)}:</p><div class="revealrow">${r.base.map(t => cardHTML(t, 'mini')).join('')}</div><p class="muted">Every cell carries every gene. This ${esc(CELLS[r.cell].name)} could read ${esc(CELLS[r.cell].gene)} because it had its own activator (${esc(typeLabel(CELLS[r.cell].need[0]))}). A cell without that activator would leave the gene OFF.</p>`
    : `<p class="muted">You gave up the round.</p>`;
  const lives = [YOU, BOT].map(id => `<div class="lr"><b>${id === YOU ? 'You' : esc(botName())}</b><span class="hearts">${heartsHTML(id)}</span></div>`).join('');
  return overlay(`<h2>${title}</h2>${reveal}<div class="livesrow">${lives}</div>
    <button class="primary" data-act="next">${over ? 'Play again' : `Start round ${G.round + 1}`}</button>`);
}

function modalHTML() {
  if (ui.showGuide) return guideHTML();
  if (ui.showRules) return rulesHTML();
  if (G.status === 'roundOver' || G.status === 'gameOver') return resultHTML();
  return '';
}

function gameHTML() {
  const msg = canAsk() ? { t: needsFix(YOU) && baseCards.you ? 'Your gene is stuck OFF. Fix the problem below, or keep asking.' : 'Your turn. Pick a regulator, then ask.', c: 'go' } : { t: G.msg || '', c: G.cls || '' };
  return `<div class="shell">
    <header class="topbar">
      <div class="logo">Gene<span>Pool</span></div>
      <div class="topmeta">Round ${G.round} · vs ${esc(botName())}</div>
      <div class="topbtns"><button class="ghost" data-act="restart">New game</button><button class="ghost" data-act="guide">Biology guide</button><button class="ghost" data-act="rules">Rules</button></div>
    </header>
    <section class="duel">${panelHTML(BOT)}${panelHTML(YOU)}</section>
    <div class="banner ${msg.c}" role="status">${esc(msg.t)}</div>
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

/* ------------------------------- CLICKS ----------------------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  switch (d.act) {
    case 'reg': ui.reg = ui.reg === d.v ? null : d.v; render(); break;
    case 'attach': attachCard(d.t); break;
    case 'repress': repressFoe(d.t); break;
    case 'fix': if (canAsk() && baseCards.you) fixProblem(YOU); break;
    case 'pick':
      if (canAsk()) { ui.reg = d.t; render(); }
      else toast('Wait for your turn, then click a card to ask for it.');
      break;
    case 'ask': submitAsk(); break;
    case 'token': placeToken(); break;
    case 'askconcede': ui.confirmConcede = true; render(); break;
    case 'cancelconcede': ui.confirmConcede = false; render(); break;
    case 'concede': ui.confirmConcede = false; concede(); break;
    case 'next': startNext(); break;
    case 'restart': if (window.confirm('Start a brand new game? Current progress will be lost.')) newGame(); break;
    case 'guide': ui.showGuide = true; render(); break;
    case 'closeguide': ui.showGuide = false; render(); break;
    case 'rules': ui.showRules = true; render(); break;
    case 'closerules': ui.showRules = false; render(); break;
  }
});

newGame();
