/* Où vit la saison : base partagée de l'artifact si disponible, sinon cet appareil + codes d'équipe. */
(() => {
  'use strict';
  const mem = {};
  const ls = {
    get(k, d) { try { const v = localStorage.getItem('eau.' + k); return v === null ? (k in mem ? mem[k] : d) : JSON.parse(v); } catch { return k in mem ? mem[k] : d; } },
    set(k, v) { mem[k] = v; try { localStorage.setItem('eau.' + k, JSON.stringify(v)); } catch { /* stockage indisponible : on garde en mémoire */ } }
  };
  const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const int = i => Number.isInteger(i) ? i : -1;

  // Tout ce qui vient d'ailleurs (base, code collé) passe par ces deux filtres.
  function cleanSeason(s) {
    if (!s || typeof s !== 'object' || s.v !== 5) return null;
    const total = Math.round(Number(s.total)), start = String(s.start || '');
    if (!(total >= 5 && total <= 14) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !s.seed) return null;
    return { v: 5, level: ['apprenti', 'confirme', 'expert'].includes(s.level) ? s.level : 'confirme', name: text(s.name, 40) || 'Saison', seed: text(s.seed, 40), total, start, weekends: !!s.weekends, pace: s.pace === 'libre' ? 'libre' : 'jour' };
  }
  function cleanTurn(t) {
    t = t && typeof t === 'object' ? t : {};
    const actions = (Array.isArray(t.actions) ? t.actions : []).slice(0, 14).filter(a => a && typeof a === 'object').map(a => {
      const o = { t: text(a.t, 5) };
      if ('k' in a) o.k = text(a.k, 12);
      if ('at' in a) o.at = int(a.at);
      for (const n of ['d', 'f', 'v', 'm', 'y', 'cap', 'b']) if (n in a) o[n] = int(a[n]);
      if (Array.isArray(a.p)) o.p = a.p.slice(0, 60).map(int);
      return o;
    });
    const modes = {}; if (t.modes && typeof t.modes === 'object') for (const [k, v] of Object.entries(t.modes).slice(0, 60)) if (/^\d{1,3}$/.test(k)) modes[k] = text(v, 8);
    const o = { actions, choice: (Array.isArray(t.choice) ? t.choice : []).slice(0, 2).map(int), accept: (Array.isArray(t.accept) ? t.accept : []).slice(0, 4).map(x => text(x, 6)), price: Number.isFinite(t.price) ? t.price : null, renew: int(t.renew), staff: Object.fromEntries(['exploitation', 'travaux', 'qualite', 'usagers'].map(k => [k, int(t.staff && t.staff[k])])), modes, prio: Array.isArray(t.prio) ? t.prio.slice(0, 8).map(x => text(x, 12)) : [], note: text(t.note, 140), by: text(t.by, 24) };
    if ([0, 1, 2, 3].includes(t.resp)) o.resp = t.resp; // riposte à la crise, choisie après la révélation de l'aléa
    return o;
  }
  function cleanTeam(id, t) {
    if (!t || typeof t !== 'object' || !/^[a-z0-9]{4,20}$/.test(id) || !text(t.name, 28)) return null;
    const p = t.proposal;
    return {
      id, name: text(t.name, 28), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#ff6a4d',
      turns: (Array.isArray(t.turns) ? t.turns : []).slice(0, 14).map(cleanTurn),
      proposal: p && typeof p === 'object' ? { ...cleanTurn(p), year: int(p.year) } : null
    };
  }

  const PRE = 'EAU5.';
  const encode = o => PRE + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function decode(code) {
    const m = String(code).replace(/\s+/g, '').match(/EAU5\.([\w-]+)/); if (!m) return null;
    try {
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
      const season = cleanSeason(o.season); return season ? { season, team: o.team ? cleanTeam(String(o.team.id), o.team) : null } : null;
    } catch { return null; }
  }

  // ---------- Sur cet appareil ----------
  function localStore() {
    let cb = () => {};
    const read = () => { const d = ls.get('season5', null) || {}; const teams = {}; for (const [k, t] of Object.entries(d.teams || {})) { const c = cleanTeam(k, t); if (c) teams[k] = c; } return { season: cleanSeason(d.season), teams }; };
    const write = d => { ls.set('season5', d); cb(read()); };
    return {
      kind: 'local',
      watch(f) { cb = f; f(read()); },
      async createSeason(season) { write({ season, teams: {} }); },
      async saveTeam(t) { const d = read(); d.teams[t.id] = t; write(d); },
      async addTurn(id, year, turn) { const d = read(), t = d.teams[id]; if (!t || t.turns.length !== year) return false; t.turns.push(turn); t.proposal = null; write(d); return true; },
      async respond(id, year, resp) { const d = read(), t = d.teams[id]; if (!t || t.turns.length !== year || 'resp' in t.turns[year - 1]) return false; t.turns[year - 1].resp = resp; write(d); return true; },
      async propose(id, proposal) { const d = read(); if (d.teams[id]) { d.teams[id].proposal = proposal; write(d); } }
    };
  }

  // ---------- Base partagée ----------
  function dbStore(db) {
    const holder = Math.random().toString(36).slice(2);
    const sref = db.doc('seasons/courante'), teamsOf = s => db.collection('seasons/courante/equipes-' + s.seed.replace(/[^\w-]/g, '-'));
    let season = null, teams = {}, off = null, seed = null, cb = () => {};
    const plain = o => JSON.parse(JSON.stringify(o));
    const body = ({ id, ...t }) => plain(t);
    return {
      kind: 'db',
      watch(f, fail) {
        cb = f;
        const timer = setTimeout(() => fail('La partie partagée met du temps à répondre.'), 10000);
        const lost = () => { clearTimeout(timer); fail('La partie partagée n’est plus accessible.'); };
        sref.onSnapshot(s => {
          if (!s.metadata.fromCache || s.exists) clearTimeout(timer);
          if (!s.exists && s.metadata.fromCache) return;
          season = s.exists ? cleanSeason(s.data()) : null;
          if (season && season.seed !== seed) {
            seed = season.seed; teams = {}; if (off) off();
            off = teamsOf(season).onSnapshot(q => { teams = {}; for (const d of q.docs) { const t = cleanTeam(d.id, d.data()); if (t) teams[t.id] = t; } cb({ season, teams }); }, lost);
          }
          cb({ season, teams });
        }, lost);
      },
      async createSeason(s) { await sref.set(plain(s)); },
      async saveTeam(t) { await teamsOf(season).doc(t.id).set(body(t)); },
      // Verrou court : si deux coéquipiers valident en même temps, un seul passe.
      async locked(id, change) {
        const ref = teamsOf(season).doc(id);
        const lock = await ref.acquire({ holder, ttlMs: 8000 }); if (!lock.acquired) return false;
        const snap = await ref.get(), t = snap.exists && cleanTeam(id, snap.data()), next = t && change(t);
        if (!next) return false;
        await ref.update(plain(next)); return true;
      },
      addTurn(id, year, turn) { return this.locked(id, t => t.turns.length === year && { turns: [...t.turns, turn], proposal: null }); },
      respond(id, year, resp) { return this.locked(id, t => t.turns.length === year && !('resp' in t.turns[year - 1]) && { turns: t.turns.map((x, i) => i === year - 1 ? { ...x, resp } : x) }); },
      async propose(id, proposal) { await teamsOf(season).doc(id).update({ proposal: plain(proposal) }); }
    };
  }

  // ---------- Calendrier : une année de jeu s'ouvre chaque jour (ouvré) ----------
  const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  function dateOf(season, n) { const d = day(season.start); for (;;) { const we = d.getDay() % 6 === 0; if (season.weekends || !we) { if (n-- === 0) return d; } d.setDate(d.getDate() + 1); } }
  function opened(season, now = new Date()) { if (season.pace === 'libre') return season.total; let n = 0; while (n < season.total && dateOf(season, n) <= now) n++; return n; }

  globalThis.EauStore = { ls, localStore, dbStore, cleanSeason, cleanTeam, encode, decode, dateOf, opened };
  if (typeof module !== 'undefined') module.exports = globalThis.EauStore;
})();
