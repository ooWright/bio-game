/* =====================================================================
   net.js: free, account-less 2-player networking for Gene Pool.

   Uses PeerJS (WebRTC) so the two browsers talk directly to each other.
   PeerJS's free public broker only introduces them; it stores nothing.
   No sign-up, no API key, no credit card, no usage limits to manage.

   It exposes the small slice of the "Playroom" API that game.js uses
   (insertCoin, onPlayerJoin, myPlayer, isHost, getState, setState,
   getRoomCode), so game.js did not need to change.

   Notes
   - The host's tab and the guest's tab each keep a full copy of the shared
     board. If either tab is refreshed it rejoins and the copy is re-synced.
   - Private hands never travel through here. game.js keeps them local.
   ===================================================================== */
(function () {
  'use strict';

  const PREFIX = 'genepool-';
  const GRACE_MS = 10000;        // how long a dropped player has to come back
  const CONNECT_TIMEOUT = 20000;
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const PEER_FALLBACK = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

  // STUN helps most home/school networks connect. The free public TURN relay is a
  // last resort for strict firewalls; if it ever disappears the game still works
  // on most networks.
  const ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' },
      { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'],
        username: 'openrelayproject', credential: 'openrelayproject' }
    ]
  };

  const store = {};
  const players = new Map();
  const joinCbs = [];
  const quitCbs = new Map();
  const quitTimers = new Map();
  let selfId = null, myName = 'Player', roomCode = null;
  let isHostFlag = false, peer = null, conn = null, guestId = null, remoteId = null;
  let stopped = false, reconnecting = false, firstHello = null, firstFail = null;

  const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const rand = (n, a) => Array.from({ length: n }, () => a[Math.floor(Math.random() * a.length)]).join('');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

  /* ------------------------------ players ----------------------------- */
  function addPlayer(id, name) {
    clearTimeout(quitTimers.get(id)); quitTimers.delete(id);
    let p = players.get(id);
    if (p) { if (name) p.name = name; return p; }
    p = {
      id, name: name || 'Player',
      getProfile() { return { name: this.name }; },
      onQuit(cb) { if (!quitCbs.has(id)) quitCbs.set(id, []); quitCbs.get(id).push(cb); }
    };
    players.set(id, p);
    joinCbs.forEach(cb => { try { cb(p); } catch (e) { console.error(e); } });
    return p;
  }

  function dropLater(id) {
    if (!id || id === selfId || quitTimers.has(id)) return;
    quitTimers.set(id, setTimeout(() => {
      quitTimers.delete(id);
      if (!players.has(id)) return;
      players.delete(id);
      const cbs = quitCbs.get(id) || [];
      quitCbs.delete(id);
      cbs.forEach(cb => { try { cb(); } catch (e) { console.error(e); } });
    }, GRACE_MS));
  }

  /* ------------------------------ messaging --------------------------- */
  function send(msg) {
    if (conn && conn.open) { try { conn.send(msg); } catch (e) { console.error(e); } }
  }

  function applyRemote(k, v) {
    if (k === 'G' && store.G && v && store.G.v > v.v) return;   // never go backwards
    store[k] = clone(v);
  }

  function onData(c, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      if (isHostFlag) {
        if (guestId && msg.id !== guestId) {                      // room is full
          try { c.send({ t: 'full' }); } catch (e) { /* ignore */ }
          setTimeout(() => { try { c.close(); } catch (e) { /* ignore */ } }, 300);
          return;
        }
        guestId = msg.id;
        const old = conn;
        conn = c;
        if (old && old !== c) { try { old.close(); } catch (e) { /* ignore */ } }
        send({ t: 'hello', id: selfId, name: myName });
      }
      remoteId = msg.id;
      addPlayer(msg.id, msg.name);
      send({ t: 'dump', s: clone(store) });
      if (firstHello) { const f = firstHello; firstHello = null; f(); }
    } else if (msg.t === 'full') {
      if (firstFail) firstFail(new Error('This game already has two players.'));
    } else if (msg.t === 'dump') {
      Object.keys(msg.s || {}).forEach(k => applyRemote(k, msg.s[k]));
    } else if (msg.t === 'state') {
      applyRemote(msg.k, msg.v);
    }
  }

  function wire(c) {
    c.on('data', d => onData(c, d));
    c.on('close', () => {
      if (conn === c) { conn = null; dropLater(remoteId); }
      if (!isHostFlag && !stopped) scheduleReconnect();
    });
    c.on('error', e => console.warn('connection error', e));
  }

  /* ------------------------------ peer setup -------------------------- */
  function ensurePeerLib() {
    if (typeof Peer !== 'undefined') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PEER_FALLBACK;
      s.onload = () => (typeof Peer !== 'undefined' ? resolve() : reject(new Error('Networking library failed to load.')));
      s.onerror = () => reject(new Error('Could not load the networking library (PeerJS). Check your connection or school filter and reload.'));
      document.head.appendChild(s);
    });
  }

  function openPeer(id) {
    return new Promise((resolve, reject) => {
      const p = id ? new Peer(id, { config: ICE }) : new Peer({ config: ICE });
      p.on('open', () => resolve(p));
      p.on('error', reject);
    });
  }

  async function hostRoom(code, fixed) {
    for (let i = 0; i < 10; i++) {
      try { peer = await openPeer(PREFIX + code); break; }
      catch (e) {
        if (e && e.type === 'unavailable-id') {
          if (fixed) { await sleep(1500); continue; }       // our own old id may still be releasing
          code = rand(5, ALPHA); continue;                  // someone else has it: pick another
        }
        throw e;
      }
    }
    if (!peer) throw new Error('Could not create a room. Please reload and try again.');
    peer.on('connection', c => { wire(c); });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
    peer.on('error', e => console.warn('peer error', e));
    return code;
  }

  function connectToHost() {
    if (stopped || !peer || peer.destroyed) return;
    const c = peer.connect(PREFIX + roomCode, { serialization: 'json', reliable: true });
    c.on('open', () => { conn = c; reconnecting = false; c.send({ t: 'hello', id: selfId, name: myName }); });
    wire(c);
  }

  function scheduleReconnect() {
    if (reconnecting) return;
    reconnecting = true;
    setTimeout(() => {
      reconnecting = false;
      if (stopped || (conn && conn.open)) return;
      if (peer && peer.disconnected) { try { peer.reconnect(); } catch (e) { /* ignore */ } }
      connectToHost();
    }, 2000);
  }

  /* ------------------------------ public API -------------------------- */
  async function insertCoin() {
    await ensurePeerLib();
    const m = /[#&]r=([A-Za-z0-9]+)/.exec(location.hash || '');
    const wanted = m ? m[1].toUpperCase() : null;

    let saved = '';
    try { saved = localStorage.getItem('gp-name') || ''; } catch (e) { /* ignore */ }
    let nm = typeof prompt === 'function' ? prompt('Your name for this game?', saved) : saved;
    myName = (nm && nm.trim().slice(0, 20)) || saved || 'Player';
    try { localStorage.setItem('gp-name', myName); } catch (e) { /* ignore */ }

    if (wanted && ss.get('gp-host-' + wanted)) {            // I created this room earlier: take it back
      isHostFlag = true; roomCode = await hostRoom(wanted, true);
    } else if (wanted) {                                     // joining someone else's room
      isHostFlag = false; roomCode = wanted;
    } else {                                                 // brand-new room
      isHostFlag = true; roomCode = await hostRoom(rand(5, ALPHA), false);
      ss.set('gp-host-' + roomCode, '1');
      try { history.replaceState(null, '', location.pathname + location.search + '#r=' + roomCode); } catch (e) { /* ignore */ }
    }

    selfId = ss.get('gp-id-' + roomCode) || rand(10, 'abcdefghijklmnopqrstuvwxyz0123456789');
    ss.set('gp-id-' + roomCode, selfId);
    addPlayer(selfId, myName);
    if (isHostFlag) return;

    // guest: connect and wait until the host says hello
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not reach the host. Make sure they keep their game tab open, then reload.')), CONNECT_TIMEOUT);
      firstHello = () => { clearTimeout(timer); firstFail = null; resolve(); };
      firstFail = err => { clearTimeout(timer); firstHello = null; firstFail = null; reject(err); };
      openPeer(null).then(p => {
        peer = p;
        p.on('error', e => {
          if (firstHello) {
            clearTimeout(timer); firstHello = null;
            reject(new Error(e && e.type === 'peer-unavailable'
              ? 'Room not found. Check the link, and make sure the host still has the game open.'
              : 'Connection problem: ' + ((e && (e.message || e.type)) || 'unknown')));
          } else { scheduleReconnect(); }
        });
        p.on('disconnected', () => { try { p.reconnect(); } catch (e) { /* ignore */ } });
        connectToHost();
      }, err => { clearTimeout(timer); reject(err); });
    });
  }

  window.Playroom = {
    insertCoin,
    onPlayerJoin(cb) { joinCbs.push(cb); Array.from(players.values()).forEach(p => { try { cb(p); } catch (e) { console.error(e); } }); },
    myPlayer: () => players.get(selfId),
    isHost: () => isHostFlag,
    getState: k => clone(store[k]),
    setState(k, v) { store[k] = clone(v); send({ t: 'state', k, v }); },
    getRoomCode: () => roomCode,
    leave() { stopped = true; try { if (peer) peer.destroy(); } catch (e) { /* ignore */ } }
  };
})();
