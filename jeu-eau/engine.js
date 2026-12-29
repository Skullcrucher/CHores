/* Moteur du jeu : règles pures, sans interface ni horloge.
   Une partie = une graine + la liste des décisions de l'équipe.
   Tout le reste (réseau, budget, scores) se recalcule, à l'identique partout. */
(() => {
  'use strict';

  // ---------- Territoire (identique pour toutes les équipes) ----------
  // M mer · C côte · P plaine · G grandes cultures · A alluvions · R rivière · L lac
  // W zone humide · F forêt/colline · K plateau calcaire · N montagne
  const COLS = 13, ROWS = 9;
  const TERRAIN = [
    'MMCFKKKFFNNNN',
    'MCPKKKFFNNLNN',
    'MCPPKKGFFRRNN',
    'MMCPGGGARAFFN',
    'MMCWPGAARAFFN',
    'MCWAAARRAPPFF',
    'MMRRRRRAPGGFF',
    'MMCAAAAPGGFKK',
    'MMCCPPGGFFKKK'].join('');
  const ALT = [
    '0002333345555',
    '0012333344355',
    '0011222332345',
    '0001122222345',
    '0000111111334',
    '0001111112233',
    '0000011122234',
    '0001111222333',
    '0000111233343'].join('').split('').map(Number);
  const id = (r, c) => r * COLS + c;
  const rc = i => [Math.floor(i / COLS), i % COLS];

  const TOWNS = [
    { id: 'montrive', at: id(5, 9), name: 'Montrive', kind: 'Ville-centre', need: 30 },
    { id: 'sablon', at: id(7, 2), name: 'Port-Sablon', kind: 'Station balnéaire', need: 19 },
    { id: 'valforge', at: id(3, 3), name: 'Valforge', kind: 'Pôle industriel', need: 17 },
    { id: 'marais', at: id(4, 4), name: 'Marais-le-Vieux', kind: 'Bourg', need: 10 },
    { id: 'essarts', at: id(7, 7), name: 'Les Essarts', kind: 'Bourg agricole', need: 11 },
    { id: 'aubrac', at: id(0, 3), name: 'Saint-Aubin', kind: 'Village de plateau', need: 7 },
    { id: 'roche', at: id(8, 9), name: 'Rochebrune', kind: 'Village de colline', need: 8 },
    { id: 'hautcombe', at: id(2, 8), name: 'Hautcombe', kind: 'Hameau de montagne', need: 4 }
  ];
  const townAt = Object.fromEntries(TOWNS.map(t => [t.at, t]));

  const TYPES = {
    nappe: { name: 'Nappe profonde', cost: 7, cap: 16, varc: .16, fix: .06, on: 'KG' },
    alluviale: { name: 'Nappe alluviale', cost: 6, cap: 17, varc: .10, fix: .06, on: 'A' },
    surface: { name: 'Eau de surface', cost: 9, cap: 26, varc: .17, fix: .10, on: 'RL' },
    dessalement: { name: 'Dessalement', cost: 15, cap: 28, varc: .42, fix: .06, on: 'C' }
  };
  const GRADE = ['', 'E', 'D', 'C', 'B', 'A'];
  const TREAT = [0, .85, .6, .38, .2, .08];
  const RIVER = [[1,10],[2,10],[2,9],[3,8],[4,8],[5,7],[5,6],[6,6],[6,5],[6,4],[6,3],[6,2]].map(x => id(...x));
  const RIVER_Q = [5, 4, 4, 4, 3, 3, 2, 2, 2, 2, 1, 1];
  const COST = { res: 4, prot: 3, leak: 4 };
  const WORKS = 3, GRANT = 9, START = 24, INCOME = .8;
  const TARIFFS = {
    bas: { name: 'Solidaire', k: .78, pts: 12 },
    moyen: { name: 'Équilibré', k: 1, pts: 0 },
    haut: { name: 'Investissement', k: 1.2, pts: -12 }
  };
  const WEIGHTS = { desserte: .30, continuite: .30, cout: .20, milieu: .20 };

  const EVENTS = {
    calme: { name: 'Année calme', text: 'Pluies normales, pas d’incident : le réseau tourne comme prévu.', hint: 'Rien à craindre.' },
    subvention: { name: 'Aide de l’Agence de l’eau', text: 'Votre dossier est retenu : 6 M€ de plus au budget.', hint: '6 M€ de budget en plus.' },
    secheresse: { name: 'Sécheresse', text: 'La rivière est au plus bas. Surface −65 %, alluviale −30 %, nappe profonde −10 % pendant la crise.', hint: 'Rivière et alluvions s’épuisent ; la mer et les nappes profondes tiennent.' },
    crue: { name: 'Crue de la rivière', text: 'La plaine est inondée : captages alluviaux −75 % et conduites traversant la rivière coupées.', hint: 'Captages alluviaux et traversées de rivière touchés.' },
    pollution: { name: 'Pollution diffuse', text: 'Pesticides détectés : les captages non protégés de qualité C ou moins s’arrêtent pendant la crise.', hint: 'Les captages non protégés de qualité C, D ou E s’arrêtent.' },
    canicule: { name: 'Canicule et afflux touristique', text: 'La demande grimpe : +60 % à Port-Sablon, +20 % ailleurs.', hint: 'Forte hausse de la demande, surtout à Port-Sablon.' },
    energie: { name: 'Flambée de l’énergie', text: 'Pompage et dessalement coûtent 70 % de plus toute l’année.', hint: 'Pompage et dessalement plus chers.' },
    panne: { name: 'Panne du plus gros captage', text: 'Votre captage principal est à l’arrêt le temps des réparations.', hint: 'Votre plus gros captage s’arrête.' }
  };

  // ---------- Géométrie ----------
  function neighbors(i) {
    const [r, c] = rc(i), o = r % 2;
    return [[r, c - 1], [r, c + 1], [r - 1, c - 1 + o], [r - 1, c + o], [r + 1, c - 1 + o], [r + 1, c + o]]
      .filter(([a, b]) => a >= 0 && a < ROWS && b >= 0 && b < COLS).map(x => id(...x));
  }
  function dist(a, b) {
    const cube = i => { const [r, c] = rc(i); const q = c - (r - (r & 1)) / 2; return [q, r, -q - r]; };
    const A = cube(a), B = cube(b);
    return Math.max(...A.map((v, k) => Math.abs(v - B[k])));
  }
  const edgeKey = (a, b) => a < b ? a + '-' + b : b + '-' + a;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round1 = v => Math.round(v * 10) / 10;

  function siteOk(type, i) { return !!TYPES[type] && TYPES[type].on.includes(TERRAIN[i]) && !townAt[i]; }
  function rawQuality(type, i) {
    if (type === 'dessalement') return 5;
    if (type === 'surface') return RIVER_Q[RIVER.indexOf(i)] || 3;
    let q = type === 'nappe' ? 5 : 4;
    if (TERRAIN[i] === 'G') q -= 2;
    else if (neighbors(i).some(n => TERRAIN[n] === 'G')) q -= 1;
    if (dist(i, TOWNS[2].at) <= 2) q -= 1;
    return clamp(q, 1, 5);
  }
  const quality = s => clamp(rawQuality(s.type, s.at) + (s.prot && s.type !== 'dessalement' ? 1 : 0), 1, 5);

  function edgeCost(a, b) {
    let c = .7 + .55 * Math.abs(ALT[a] - ALT[b]);
    for (const t of [TERRAIN[a], TERRAIN[b]]) c += t === 'R' || t === 'L' ? .45 : t === 'W' ? .25 : t === 'N' ? .4 : 0;
    return c;
  }
  function pathCost(state, path) {
    let c = 0;
    for (let k = 1; k < path.length; k++) if (!state.pipes.has(edgeKey(path[k - 1], path[k]))) c += edgeCost(path[k - 1], path[k]);
    return round1(c);
  }
  function route(state, from, to, weight) {
    const d = new Map([[from, 0]]), prev = new Map(), todo = new Set([from]);
    while (todo.size) {
      let u = null; for (const x of todo) if (u === null || d.get(x) < d.get(u)) u = x;
      todo.delete(u); if (u === to) break;
      for (const v of neighbors(u)) {
        if (TERRAIN[v] === 'M') continue;
        const n = d.get(u) + (state.pipes.has(edgeKey(u, v)) ? .01 : weight(u, v));
        if (n < (d.get(v) ?? Infinity) - 1e-9) { d.set(v, n); prev.set(v, u); todo.add(v); }
      }
    }
    if (!d.has(to)) return null;
    const p = [to]; while (p[0] !== from) p.unshift(prev.get(p[0]));
    return p;
  }
  function describePath(state, path) {
    const fresh = [];
    for (let k = 1; k < path.length; k++) if (!state.pipes.has(edgeKey(path[k - 1], path[k]))) fresh.push([path[k - 1], path[k]]);
    const inner = [...new Set(fresh.flat())];
    return {
      path, cost: pathCost(state, path), km: fresh.length * 4,
      climb: fresh.reduce((s, [a, b]) => s + Math.abs(ALT[a] - ALT[b]), 0),
      river: inner.filter(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === i)).length,
      wet: inner.filter(i => TERRAIN[i] === 'W').length
    };
  }
  // Jusqu'à trois tracés réellement différents.
  function routes(state, from, to) {
    if (from === to) return [];
    const fragile = i => i !== from && i !== to && 'RWL'.includes(TERRAIN[i]) ? 6 : 0;
    const list = [
      ['eco', 'Au moins cher', 'Épouse le relief pour réduire la facture.', edgeCost],
      ['direct', 'Le plus court', 'Moins de réseau à entretenir, mais il peut franchir des reliefs.', (a, b) => 1 + edgeCost(a, b) * .01],
      ['sur', 'Le plus sûr', 'Évite la rivière et les zones humides.', (a, b) => edgeCost(a, b) + fragile(a) + fragile(b)]
    ];
    const seen = new Set(), out = [];
    for (const [key, name, why, w] of list) {
      const p = route(state, from, to, w); if (!p) continue;
      const k = p.join(); if (seen.has(k)) continue; seen.add(k);
      const d = describePath(state, p); if (d.km) out.push({ key, name, why, ...d });
    }
    return out;
  }

  // ---------- État et chantiers ----------
  function initial() {
    const s = {
      money: START, leak: .2, tariff: 'moyen', works: 0, year: 0,
      sources: [{ type: 'surface', at: id(5, 7), prot: false, level: 1, old: true }],
      reservoirs: [], pipes: new Set(), prio: TOWNS.map(t => t.id)
    };
    s.pipes.add(edgeKey(id(5, 7), id(5, 8))); s.pipes.add(edgeKey(id(5, 8), id(5, 9)));
    return s;
  }
  const isTile = i => Number.isInteger(i) && i >= 0 && i < TERRAIN.length;
  function onNetwork(state, i) { return neighbors(i).some(n => state.pipes.has(edgeKey(i, n))); }

  // Renvoie {cost} ou {error}. Sert à l'interface ET à vérifier les parties importées.
  function check(state, a) {
    const no = error => ({ error });
    let cost = 0;
    if (!a || typeof a !== 'object') return no('Décision illisible.');
    const free = i => !state.sources.some(s => s.at === i) && !state.reservoirs.includes(i) && !townAt[i];
    if (a.t === 'src') {
      if (!Object.hasOwn(TYPES, a.k) || !isTile(a.at) || !siteOk(a.k, a.at)) return no('Cette ressource n’existe pas ici.');
      if (!free(a.at)) return no('La case est déjà occupée.');
      cost = TYPES[a.k].cost;
    } else if (a.t === 'pipe') {
      const p = a.p;
      if (!Array.isArray(p) || p.length < 2 || p.length > 60 || !p.every(isTile)) return no('Tracé invalide.');
      for (let k = 1; k < p.length; k++) if (!neighbors(p[k - 1]).includes(p[k])) return no('Tracé discontinu.');
      if (p.some(i => TERRAIN[i] === 'M')) return no('Pas de conduite en mer.');
      cost = pathCost(state, p); if (!cost) return no('Ces deux points sont déjà reliés.');
    } else if (a.t === 'res') {
      if (!isTile(a.at) || !free(a.at) || 'MRL'.includes(TERRAIN[a.at])) return no('Impossible de construire ici.');
      if (!onNetwork(state, a.at)) return no('Un réservoir se pose sur une conduite.');
      cost = COST.res;
    } else if (a.t === 'prot') {
      const s = state.sources.find(s => s.at === a.at);
      if (!s || s.type === 'dessalement') return no('Rien à protéger ici.');
      if (s.prot) return no('Ce captage est déjà protégé.');
      cost = COST.prot;
    } else if (a.t === 'leak') {
      if (state.leak <= .081) return no('Le réseau est déjà au meilleur niveau.');
      cost = COST.leak;
    } else return no('Décision inconnue.');
    if (state.works >= WORKS) return no(`Vos ${WORKS} chantiers de l’année sont lancés.`);
    if (cost > state.money + 1e-6) return no(`Budget insuffisant : il faut ${cost} M€.`);
    return { cost };
  }
  function apply(state, a) {
    const v = check(state, a); if (v.error) return v;
    state.money = round1(state.money - v.cost); state.works++;
    if (a.t === 'src') state.sources.push({ type: a.k, at: a.at, prot: false, level: 1 });
    if (a.t === 'pipe') for (let k = 1; k < a.p.length; k++) state.pipes.add(edgeKey(a.p[k - 1], a.p[k]));
    if (a.t === 'res') state.reservoirs.push(a.at);
    if (a.t === 'prot') state.sources.find(s => s.at === a.at).prot = true;
    if (a.t === 'leak') state.leak = Math.max(.08, round1(state.leak * 100 - 4) / 100);
    return v;
  }
  function applySettings(state, turn) {
    if (turn && Object.hasOwn(TARIFFS, turn.tariff)) state.tariff = turn.tariff;
    const ids = TOWNS.map(t => t.id);
    if (turn && Array.isArray(turn.prio) && turn.prio.length === ids.length && ids.every(x => turn.prio.includes(x))) state.prio = [...turn.prio];
  }

  // ---------- Fonctionnement du réseau ----------
  function crowded(state, s) {
    return (s.type === 'nappe' || s.type === 'alluviale') &&
      state.sources.some(o => o !== s && o.type === s.type && dist(o.at, s.at) <= (s.type === 'alluviale' ? 2 : 1));
  }
  function capacity(state, s) { return TYPES[s.type].cap * s.level * (crowded(state, s) ? .65 : 1); }
  const need = (t, state) => t.need * (1 + .015 * state.year);

  function components(pipes) {
    const adj = new Map();
    for (const k of pipes) { const [a, b] = k.split('-').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
    const comp = new Map(); let n = 0;
    for (const s of adj.keys()) if (!comp.has(s)) {
      const st = [s]; comp.set(s, n);
      while (st.length) for (const v of adj.get(st.pop())) if (!comp.has(v)) { comp.set(v, n); st.push(v); }
      n++;
    }
    return comp;
  }

  /* Une situation : modificateurs de capacité et de demande → qui a de l'eau, à quel coût. */
  function flow(state, { cap = () => 1, dem = () => 1, energy = 1, pipes = state.pipes, stock = false } = {}) {
    const comp = components(pipes), served = {}, used = new Map();
    let cost = 0, delivered = 0;
    for (const t of TOWNS) served[t.id] = 0;
    for (const g of new Set(comp.values())) {
      const towns = state.prio.map(p => TOWNS.find(t => t.id === p)).filter(t => comp.get(t.at) === g);
      if (!towns.length) continue;
      const D = towns.reduce((s, t) => s + need(t, state) * dem(t), 0);
      const mean = towns.reduce((s, t) => s + need(t, state) * ALT[t.at], 0) / towns.reduce((s, t) => s + need(t, state), 0);
      const res = state.reservoirs.filter(i => comp.get(i) === g);
      const gravity = res.some(i => ALT[i] >= 3) ? .7 : 1;
      const src = state.sources.filter(s => comp.get(s.at) === g).map(s => {
        const T = TYPES[s.type], lift = Math.max(0, mean - ALT[s.at]);
        const e = s.type === 'dessalement' ? T.varc : T.varc * .6;
        return { s, c: capacity(state, s) * cap(s), u: (T.varc - e) + (e + .13 * lift * gravity) * energy + TREAT[quality(s)] };
      }).sort((a, b) => a.u - b.u);
      let gross = D / (1 - state.leak), got = 0;
      for (const x of src) { const q = Math.min(x.c, gross); gross -= q; got += q; used.set(x.s, q); cost += q * x.u; }
      let net = got * (1 - state.leak);
      if (stock) net = Math.min(D, net + res.reduce((s, i) => s + (ALT[i] >= mean ? 7 : 4), 0));
      for (const t of towns) { const w = need(t, state) * dem(t), q = Math.min(w, net); net -= q; served[t.id] = w ? q / w : 0; delivered += q; }
    }
    const total = TOWNS.reduce((s, t) => s + need(t, state), 0);
    const share = TOWNS.reduce((s, t) => s + need(t, state) * served[t.id], 0) / total;
    return { served, used, cost, delivered, share };
  }
  function biggest(state) {
    const comp = components(state.pipes);
    return state.sources.filter(s => TOWNS.some(t => comp.has(s.at) && comp.get(t.at) === comp.get(s.at)))
      .sort((a, b) => capacity(state, b) - capacity(state, a))[0];
  }

  /* Bilan d'une année. Neuf mois normaux, trois mois sous l'aléa. */
  function evaluate(state, evId = 'calme') {
    const top = biggest(state);
    const energy = evId === 'energie' ? 1.7 : 1;
    const normal = flow(state, { energy });
    const opt = { energy, stock: true };
    const E = {
      secheresse: { cap: s => ({ surface: .35, alluviale: .7, nappe: .9, dessalement: 1 })[s.type] },
      crue: {
        cap: s => s.type === 'alluviale' ? .25 : 1,
        pipes: new Set([...state.pipes].filter(k => !k.split('-').some(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === +i))))
      },
      pollution: { cap: s => s.type !== 'dessalement' && !s.prot && quality(s) <= 3 ? 0 : 1 },
      canicule: { dem: t => t.id === 'sablon' ? 1.6 : 1.2 },
      panne: { cap: s => s === top ? 0 : 1 }
    }[evId] || {};
    const crisis = flow(state, { ...opt, ...E });
    const backup = flow(state, { stock: true, cap: s => s === top ? 0 : 1 });

    const delivered = normal.delivered * .75 + crisis.delivered * .25;
    let opex = normal.cost * .75 + crisis.cost * .25;
    for (const s of state.sources) opex += TYPES[s.type].cap * TYPES[s.type].fix;
    opex += state.pipes.size * .12 + state.reservoirs.length * .25;
    const unit = delivered > 0 ? opex / delivered : 9;
    const income = delivered * INCOME * TARIFFS[state.tariff].k;

    const tot = [...normal.used.values()].reduce((a, b) => a + b, 0) || 1;
    const by = k => [...normal.used].filter(([s]) => s.type === k).reduce((a, [, q]) => a + q, 0) / tot;
    const over = state.sources.filter(s => s.type === 'nappe' && s.level < .9).length;
    const wet = [...new Set([...state.pipes].flatMap(k => k.split('-')))].filter(i => TERRAIN[i] === 'W').length;
    const impacts = [
      ['Prélèvement en rivière', 42 * by('surface')],
      ['Énergie et saumures du dessalement', 44 * by('dessalement')],
      ['Pompage dans les alluvions', 16 * by('alluviale')],
      ['Pompage en nappe profonde', 14 * by('nappe')],
      ['Nappes surexploitées', Math.min(18, 5 * over)],
      ['Conduites en zone humide', 5 * wet],
      ['Fuites du réseau', (state.leak - .08) * 170]
    ].filter(x => x[1] >= .5);
    const scores = {
      desserte: 100 * normal.share,
      continuite: 100 * (crisis.share + backup.share) / 2,
      cout: clamp(100 * (1.5 - unit) / 1.05 + TARIFFS[state.tariff].pts, 0, 100),
      milieu: clamp(100 - impacts.reduce((s, x) => s + x[1], 0), 0, 100)
    };
    const score = Object.keys(WEIGHTS).reduce((s, k) => s + WEIGHTS[k] * scores[k], 0);
    return { event: evId, normal, crisis, backup, scores, score, unit, opex, income, impacts, delivered,
      grant: GRANT + (evId === 'subvention' ? 6 : 0) };
  }

  function endYear(state, evId) {
    const y = evaluate(state, evId);
    y.before = state.money;
    state.money = round1(state.money + y.income - y.opex + y.grant);
    y.after = state.money;
    for (const s of state.sources) if (s.type === 'nappe') {
      const ratio = (y.normal.used.get(s) || 0) / (capacity(state, s) || 1);
      s.level = clamp(s.level + (ratio > .85 ? -.04 : .04) - (evId === 'secheresse' ? .04 : 0), .5, 1);
    }
    state.works = 0; state.year++;
    return y;
  }

  // ---------- Aléas : tirés de la graine, donc communs à toutes les équipes ----------
  function rng(text) {
    let h = 2166136261; for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function schedule(seed, turns) {
    const r = rng(seed), out = [{ pair: ['calme', 'subvention'], hit: r() < .5 ? 'calme' : 'subvention' }];
    const hard = ['secheresse', 'crue', 'pollution', 'canicule', 'energie', 'panne'];
    let bag = [], last = '';
    const draw = () => {
      if (!bag.length) { bag = [...hard]; for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } }
      const k = bag.findIndex(x => x !== last); return bag.splice(Math.max(0, k), 1)[0];
    };
    for (let i = 1; i < turns; i++) {
      const a = draw(); last = a;
      const b = r() < .35 ? (r() < .5 ? 'calme' : 'subvention') : draw();
      out.push({ pair: r() < .5 ? [a, b] : [b, a], hit: r() < .6 ? a : b }); last = b;
    }
    return out;
  }

  /* Rejoue une partie. turns = [{actions, tariff, prio}], tour absent = aucune décision. */
  function play(seed, total, turns, upto = turns.length) {
    const cal = schedule(seed, total), state = initial(), years = [];
    for (let i = 0; i < Math.min(upto, total); i++) {
      const t = turns[i]; applySettings(state, t);
      for (const a of (t && Array.isArray(t.actions) ? t.actions.slice(0, WORKS) : [])) apply(state, a);
      years.push(endYear(state, cal[i].hit));
    }
    return { state, years, total: total1000(years) };
  }
  // Score de saison sur 1000 : les dernières années comptent davantage (héritage laissé au territoire).
  function total1000(years) {
    let s = 0, w = 0; years.forEach((y, i) => { const k = 1 + i * .25; s += y.score * k; w += k; });
    return w ? Math.round(10 * s / w) : 0;
  }
  function seasonScores(years) {
    const o = {}; for (const k in WEIGHTS) { let s = 0, w = 0; years.forEach((y, i) => { const f = 1 + i * .25; s += y.scores[k] * f; w += f; }); o[k] = w ? s / w : 0; }
    return o;
  }

  // ---------- Robots (entraînement et équilibrage) ----------
  const BOTS = {
    plateau: { name: 'Régie du Plateau', order: ['nappe', 'nappe', 'alluviale'], res: 2, prot: true },
    riviere: { name: 'Eaux de la Rivière', order: ['surface', 'alluviale', 'surface'], res: 1, prot: true },
    littoral: { name: 'Littoral Énergies', order: ['alluviale', 'dessalement', 'dessalement'], res: 1, prot: false },
    mixte: { name: 'Alliance des Vallées', order: ['nappe', 'alluviale', 'nappe', 'surface', 'dessalement'], res: 3, prot: true }
  };
  function botTurn(state, style) {
    const B = BOTS[style], actions = [];
    const st = { ...state, sources: state.sources.map(s => ({ ...s })), reservoirs: [...state.reservoirs], pipes: new Set(state.pipes), prio: [...state.prio] };
    const go = a => { const v = apply(st, a); if (!v.error) actions.push(a); return !v.error; };
    const main = () => { const c = components(st.pipes); return [...c.keys()].filter(i => c.get(i) === c.get(TOWNS[0].at)); };
    const link = to => { let best = null; for (const f of main()) { if (dist(f, to) > (best ? best.path.length + 1 : 99)) continue; const p = route(st, f, to, edgeCost); if (p) { const c = pathCost(st, p); if (!best || c < best.cost) best = { cost: c, path: p }; } } return best; };
    for (let guard = 0; guard < 6 && st.works < WORKS; guard++) {
      const net = new Set(main());
      const orphan = st.sources.find(s => !net.has(s.at));
      if (orphan) { const l = link(orphan.at); if (l && go({ t: 'pipe', p: l.path })) continue; break; }
      const conn = TOWNS.filter(t => net.has(t.at)), left = TOWNS.filter(t => !net.has(t.at));
      const D = conn.reduce((s, t) => s + need(t, st), 0) / (1 - st.leak), C = st.sources.reduce((s, x) => s + capacity(st, x), 0);
      const nexts = left.map(t => ({ t, l: link(t.at) })).sort((a, b) => a.l.cost / a.t.need - b.l.cost / b.t.need);
      if (nexts[0] && C > D + nexts[0].t.need * .5) { if (go({ t: 'pipe', p: nexts[0].l.path })) continue; break; }
      const big = Math.max(...st.sources.map(s => capacity(st, s)));
      if (C < D * 1.05 || (nexts[0] && C < D + nexts[0].t.need * .5) || (!nexts[0] && C - big < D * .8)) {
        const kinds = [B.order[(st.sources.length - 1) % B.order.length]];
        let best = null;
        for (const k of kinds) for (let i = 0; i < TERRAIN.length; i++) {
          if (!siteOk(k, i) || st.sources.some(s => s.at === i || (s.type === k && dist(s.at, i) <= 1)) || st.reservoirs.includes(i)) continue;
          const near = Math.min(...[...net].map(x => dist(x, i)));
          const v = near * 1.4 + (5 - rawQuality(k, i)) * 2.2;
          if (!best || v < best.v) best = { v, k, i };
        }
        if (best && st.money >= TYPES[best.k].cost + 1 && go({ t: 'src', k: best.k, at: best.i })) continue;
        break;
      }
      if (st.reservoirs.length < B.res) {
        const at = [...net].filter(i => !check(st, { t: 'res', at: i }).error).sort((a, b) => ALT[b] - ALT[a])[0];
        if (at !== undefined && go({ t: 'res', at })) continue;
      }
      const p = B.prot && st.sources.find(s => !s.prot && s.type !== 'dessalement' && quality(s) <= 4);
      if (p && go({ t: 'prot', at: p.at })) continue;
      if (go({ t: 'leak' })) continue;
      break;
    }
    return { actions, tariff: st.money > 45 ? 'bas' : 'moyen', prio: st.prio };
  }
  function botGame(seed, total, style, upto = total) {
    const cal = schedule(seed, total), st = initial(), turns = [];
    for (let i = 0; i < upto; i++) { const t = botTurn(st, style); turns.push(t); applySettings(st, t); t.actions.forEach(a => apply(st, a)); endYear(st, cal[i].hit); }
    return turns;
  }

  const api = { COLS, ROWS, TERRAIN, ALT, TOWNS, townAt, TYPES, GRADE, TREAT, COST, WORKS, GRANT, TARIFFS, WEIGHTS, EVENTS, BOTS, RIVER,
    id, rc, neighbors, dist, edgeKey, siteOk, rawQuality, quality, capacity, crowded, need, components, routes, route, pathCost, onNetwork, biggest,
    initial, check, apply, applySettings, evaluate, endYear, schedule, play, total1000, seasonScores, botTurn, botGame };
  globalThis.Eau = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
