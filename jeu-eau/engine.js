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
    nappe: { name: 'Nappe profonde', cost: 10, cap: 14, varc: .18, fix: .08, delay: 1, on: 'KG' },
    alluviale: { name: 'Nappe alluviale', cost: 7, cap: 15, varc: .10, fix: .07, delay: 0, on: 'A' },
    surface: { name: 'Eau de surface', cost: 11, cap: 26, varc: .17, fix: .10, delay: 1, on: 'RL' },
    dessalement: { name: 'Dessalement', cost: 19, cap: 30, varc: .42, fix: .07, delay: 2, on: 'C' }
  };
  const GRADE = ['', 'E', 'D', 'C', 'B', 'A'];
  const TREAT = [0, .85, .6, .38, .2, .08];
  const RIVER = [[1,10],[2,10],[2,9],[3,8],[4,8],[5,7],[5,6],[6,6],[6,5],[6,4],[6,3],[6,2]].map(x => id(...x));
  const RIVER_Q = [5, 4, 4, 4, 3, 3, 2, 2, 2, 2, 1, 1];
  const SIZES = { 1: { name: 'Petite', cap: 14, k: 1 }, 2: { name: 'Moyenne', cap: 30, k: 1.45 }, 3: { name: 'Grosse', cap: 60, k: 2.1 } };
  const COST = { res: 5, prot: 4, leak: 5 };
  const LOAN = { sum: 15, pay: 2.6, years: 8, max: 3 };
  const WORKS = 4, INCOME = .72;
  const LEVELS = {
    apprenti: { name: 'Apprenti', start: 34, grant: 13, k: .75 },
    confirme: { name: 'Confirmé', start: 27, grant: 9, k: 1 },
    expert: { name: 'Expert', start: 23, grant: 7, k: 1.25 }
  };
  const TARIFFS = {
    bas: { name: 'Solidaire', k: .8, pts: 10, tr: 3 },
    moyen: { name: 'Équilibré', k: 1, pts: 0, tr: 0 },
    haut: { name: 'Investissement', k: 1.25, pts: -14, tr: -6 }
  };
  const MAINT = {
    mini: { name: 'Minimal', base: 0, k: 0, leak: .025 },
    normal: { name: 'Courant', base: 1, k: .06, leak: .008 },
    fort: { name: 'Renforcé', base: 3, k: .11, leak: -.01 }
  };
  const MODES = { reserve: { name: 'Réserve', k: 0 }, normal: { name: 'Normal', k: 1 }, force: { name: 'Forcé', k: 1.3 } };
  const WEIGHTS = { desserte: .25, continuite: .25, cout: .15, milieu: .15, confiance: .20 };

  const EVENTS = {
    calme: { name: 'Année calme', text: 'Pluies normales, pas d’incident : le réseau tourne comme prévu.', hint: 'Rien à craindre.' },
    subvention: { name: 'Aide de l’Agence de l’eau', text: 'Votre dossier est retenu : 6 M€ de plus au budget.', hint: '6 M€ de budget en plus.' },
    secheresse: { name: 'Sécheresse', text: 'La rivière est au plus bas. Les alluvions suivent, les nappes profondes résistent mieux.', hint: 'Rivière et alluvions s’épuisent ; la mer et les nappes profondes tiennent.' },
    crue: { name: 'Crue de la rivière', text: 'La plaine est inondée : captages alluviaux noyés, conduites traversant la rivière coupées.', hint: 'Captages alluviaux et traversées de rivière touchés.' },
    pollution: { name: 'Pollution diffuse', text: 'Pesticides détectés : les captages non protégés de qualité C ou moins sont fermés.', hint: 'Les captages non protégés de qualité C, D ou E s’arrêtent.' },
    canicule: { name: 'Canicule et afflux touristique', text: 'La demande s’envole, surtout à Port-Sablon.', hint: 'Forte hausse de la demande, surtout à Port-Sablon.' },
    energie: { name: 'Flambée de l’énergie', text: 'Pompage et dessalement coûtent bien plus cher toute l’année.', hint: 'Pompage et dessalement plus chers.' },
    panne: { name: 'Panne du plus gros captage', text: 'Votre captage principal est à l’arrêt le temps des réparations.', hint: 'Votre plus gros captage s’arrête.' },
    rupture: { name: 'Rupture de la conduite maîtresse', text: 'Le tronçon le plus chargé du réseau a cédé.', hint: 'Le tronçon le plus chargé casse. Seul un réseau maillé contourne la coupure.' }
  };
  const isHard = k => k !== 'calme' && k !== 'subvention';

  const RESPONSES = [
    { name: 'Tenir sans mesure', why: 'Aucune dépense. Les coupures entament la confiance.' },
    { name: 'Camions-citernes', why: 'Couvrent 60 % du manque, à 0,6 M€ par volume.' },
    { name: 'Restrictions d’usage', why: 'La demande baisse de 20 %, mais les habitants le vivent mal : −4 de confiance.' },
    { name: 'Pompage d’urgence', why: 'Captages poussés de 25 %. Milieu naturel −15 cette année, nappes entamées.' }
  ];

  // Règles qui durcissent la partie : deux sont tirées par saison et annoncées dès le premier jour.
  const RULES = {
    norme: { name: 'Nouvelle norme sanitaire', text: 'Les captages de qualité D ou E sont fermés, sauf s’ils remontent d’un cran.' },
    quota: { name: 'Quota sur la rivière', text: 'Tous vos captages en rivière réunis ne peuvent plus dépasser 28 volumes.' },
    carbone: { name: 'Taxe carbone', text: 'Pompage et dessalement coûtent 40 % de plus, pour toujours.' },
    nappes: { name: 'Arrêté de sauvegarde des nappes', text: 'Nappes profondes limitées à 80 % de leur volume, régime forcé interdit.' }
  };

  /* Dossiers du conseil : un par an, chaque choix a un prix.
     m budget · tr confiance · lk fuites · an budget par an · dem demande · mi milieu · en énergie · w chantiers · lvl niveau des nappes · bio cultures propres */
  const FILES = {
    usine: { name: 'Valforge veut s’agrandir', text: 'L’industriel finance votre budget s’il obtient plus d’eau.', o: [['Accepter', { m: 11, dem: { valforge: 1.45 }, tr: -2 }], ['Accepter avec recyclage imposé', { m: 4, dem: { valforge: 1.15 }, mi: 2 }], ['Refuser', { tr: -4 }]] },
    bio: { name: 'Nitrates dans les cultures', text: 'Les captages voisins des grandes cultures se dégradent.', o: [['Payer la conversion en bio', { m: -8, bio: 1, tr: 2 }], ['Imposer un arrêté', { bio: 1, tr: -11 }], ['Laisser faire', { mi: -5 }]] },
    camping: { name: 'Un village de vacances à Port-Sablon', text: 'Mille lits en bord de mer, et autant de douches.', o: [['Autoriser', { m: 8, dem: { sablon: 1.35 } }], ['Autoriser une version réduite', { m: 3, dem: { sablon: 1.12 } }], ['S’opposer', { tr: -5, mi: 2 }]] },
    marais: { name: 'L’avenir du marais', text: 'Un promoteur le convoite, les naturalistes aussi.', o: [['Le restaurer', { m: -6, mi: 7, tr: 2 }], ['Le vendre', { m: 9, mi: -9, tr: -3 }], ['Ne rien décider', { mi: -2 }]] },
    compteurs: { name: 'Compteurs connectés', text: 'Repérer les fuites en direct, à condition d’équiper les foyers.', o: [['Équiper tout le territoire', { m: -8, lk: -.045, tr: -2 }], ['Équiper les zones sensibles', { m: -4, lk: -.02 }], ['Renoncer', { lk: .01 }]] },
    greve: { name: 'Les agents menacent de faire grève', text: 'Ils demandent des embauches.', o: [['Embaucher', { an: -1.6, tr: 3 }], ['Verser une prime', { m: -5 }], ['Tenir bon', { w: -2, tr: -5 }]] },
    voisin: { name: 'Le syndicat voisin manque d’eau', text: 'Il propose un achat régulier, pris sur vos ressources.', o: [['Signer', { an: 3, dem: { roche: 2.2 }, mi: -2 }], ['Aider une seule fois', { m: 3, tr: 1, lvl: -.05 }], ['Refuser', { tr: -3 }]] },
    golf: { name: 'Un golf sur le plateau', text: 'Une belle recette, un arrosage qui fait jaser.', o: [['Autoriser', { m: 10, lvl: -.12, tr: -6, mi: -3 }], ['Autoriser aux eaux usées recyclées', { m: 3, tr: -1 }], ['Refuser', { m: -1, tr: 2 }]] },
    solaire: { name: 'Une centrale solaire pour les pompes', text: 'Un investissement lourd, amorti en quelques années.', o: [['Construire', { m: -10, en: .62, mi: 2 }], ['Projet citoyen réduit', { m: -4, en: .85, tr: 2 }], ['Attendre', { tr: -1 }]] },
    pirate: { name: 'Cyberattaque', text: 'La télégestion est bloquée, une rançon est exigée.', o: [['Payer', { m: -7 }], ['Tout reconstruire', { m: -2, w: -2 }], ['Passer en manuel', { lk: .04, tr: -3 }]] },
    lotissement: { name: 'Un nouveau quartier à Montrive', text: 'La ville grandit, avec ou sans vous.', o: [['Raccorder 2 000 logements', { m: 10, dem: { montrive: 1.25 } }], ['Exiger un quartier sobre', { m: 3, dem: { montrive: 1.1 }, tr: 1 }], ['Bloquer le projet', { tr: -7 }]] },
    prive: { name: 'Offre d’un groupe privé', text: 'Un gros chèque aujourd’hui contre une part des recettes.', o: [['Accepter', { m: 16, an: -2.8, tr: -5 }], ['Négocier un partenariat limité', { m: 7, an: -1.2, tr: -2 }], ['Rester en régie', { tr: 2 }]] },
    bouteille: { name: 'Une usine d’embouteillage', text: 'Elle vise la nappe du plateau.', o: [['Accorder la licence', { an: 2.5, lvl: -.18, tr: -5 }], ['Licence plafonnée', { an: 1.2, lvl: -.07, tr: -2 }], ['Refuser', { tr: 2, m: -1 }]] },
    social: { name: 'Factures impayées', text: 'Des familles ne suivent plus.', o: [['Créer un tarif social', { an: -1.5, tr: 9 }], ['Verser une aide unique', { m: -5, tr: 4 }], ['Relancer les impayés', { m: 3, tr: -8 }]] }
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

  function siteOk(type, i) { return Object.hasOwn(TYPES, type) && TYPES[type].on.includes(TERRAIN[i]) && !townAt[i]; }
  function rawQuality(type, i, state) {
    if (type === 'dessalement') return 5;
    if (type === 'surface') return RIVER_Q[RIVER.indexOf(i)] || 3;
    let q = type === 'nappe' ? 5 : 4;
    const bio = state && state.bio ? 1 : 0;
    if (TERRAIN[i] === 'G') q -= 2 - bio;
    else if (neighbors(i).some(n => TERRAIN[n] === 'G')) q -= 1 - bio;
    if (dist(i, TOWNS[2].at) <= 2) q -= 1;
    return clamp(q, 1, 5);
  }
  const quality = (s, state) => clamp(rawQuality(s.type, s.at, state) + (s.prot && s.type !== 'dessalement' ? 1 : 0), 1, 5);

  // ---------- Conduites ----------
  function edgeCost(a, b) {
    let c = .7 + .55 * Math.abs(ALT[a] - ALT[b]);
    for (const t of [TERRAIN[a], TERRAIN[b]]) c += t === 'R' || t === 'L' ? .45 : t === 'W' ? .25 : t === 'N' ? .4 : 0;
    return c;
  }
  // Poser, ou élargir une conduite existante : on paie la différence de diamètre.
  function laying(state, a, b, d) { const has = state.pipes.get(edgeKey(a, b)); return has >= d ? 0 : edgeCost(a, b) * (SIZES[d].k - (has ? SIZES[has].k * .75 : 0)); }
  function pathCost(state, path, d = 2) {
    let c = 0; const seen = new Set();
    for (let k = 1; k < path.length; k++) { const e = edgeKey(path[k - 1], path[k]); if (!seen.has(e)) { seen.add(e); c += laying(state, path[k - 1], path[k], d); } }
    return round1(c);
  }
  function route(from, goal, weight) {
    const d = new Map([[from, 0]]), prev = new Map(), todo = new Set([from]); let to = null;
    while (todo.size) {
      let u = null; for (const x of todo) if (u === null || d.get(x) < d.get(u)) u = x;
      todo.delete(u); if (u !== from && goal(u)) { to = u; break; }
      for (const v of neighbors(u)) {
        if (TERRAIN[v] === 'M') continue;
        const n = d.get(u) + weight(u, v);
        if (n < (d.get(v) ?? Infinity) - 1e-9) { d.set(v, n); prev.set(v, u); todo.add(v); }
      }
    }
    if (to === null) return null;
    const p = [to]; while (p[0] !== from) p.unshift(prev.get(p[0]));
    return p;
  }
  function describePath(state, path, d) {
    const fresh = [];
    for (let k = 1; k < path.length; k++) if (laying(state, path[k - 1], path[k], d)) fresh.push([path[k - 1], path[k]]);
    const inner = [...new Set(fresh.flat())];
    return {
      path, cost: pathCost(state, path, d), km: fresh.length * 4,
      climb: fresh.reduce((s, [a, b]) => s + Math.abs(ALT[a] - ALT[b]), 0),
      river: inner.filter(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === i)).length,
      wet: inner.filter(i => TERRAIN[i] === 'W').length
    };
  }
  function routes(state, from, to, d = 2) {
    if (from === to) return [];
    const comp = components(state.pipes), same = comp.has(from) && comp.get(from) === comp.get(to);
    const fragile = i => i !== from && i !== to && 'RWL'.includes(TERRAIN[i]) ? 6 : 0;
    const has = (a, b) => state.pipes.has(edgeKey(a, b)), reuse = w => (a, b) => has(a, b) ? .01 + laying(state, a, b, d) : w(a, b);
    const cost = (a, b) => edgeCost(a, b) * SIZES[d].k;
    const list = same ? [
      ['renfort', 'Élargir l’existant', 'Plus de débit, même tracé.', (a, b) => has(a, b) ? 1 : 99],
      ['boucle', 'Créer une boucle', 'Second chemin en cas de rupture.', (a, b) => has(a, b) ? 40 : cost(a, b)]
    ] : [
      ['eco', 'Au moins cher', 'Épouse le relief.', reuse(cost)],
      ['direct', 'Le plus court', 'Moins de réseau à entretenir.', reuse((a, b) => 1 + edgeCost(a, b) * .01)],
      ['sur', 'Le plus sûr', 'Évite rivière et zones humides.', reuse((a, b) => cost(a, b) + fragile(a) + fragile(b))]
    ];
    const seen = new Set(), out = [];
    for (const [key, name, why, w] of list) {
      const p = route(from, i => i === to, w); if (!p) continue;
      const k = p.join(); if (seen.has(k)) continue; seen.add(k);
      const x = describePath(state, p, d); if (x.km) out.push({ key, name, why, ...x });
    }
    return out;
  }
  function components(pipes) {
    const adj = new Map();
    for (const k of pipes.keys()) { const [a, b] = k.split('-').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
    const comp = new Map(); let n = 0;
    for (const s of adj.keys()) if (!comp.has(s)) {
      const st = [s]; comp.set(s, n);
      while (st.length) for (const v of adj.get(st.pop())) if (!comp.has(v)) { comp.set(v, n); st.push(v); }
      n++;
    }
    return comp;
  }

  // ---------- État et chantiers ----------
  const levelOf = season => LEVELS[season && Object.hasOwn(LEVELS, season.level) ? season.level : 'confirme'];
  function initial(season) {
    const L = levelOf(season);
    const s = {
      money: L.start, trust: 60, leak: .2, tariff: 'moyen', maint: 'normal', works: 0, maxWorks: WORKS, year: 0, hard: L.k, grant: L.grant,
      total: season ? season.total : 10, loans: [], borrowed: false, share: .2, bonus: 0, milieu: 0, energy: 1, bio: false, dem: {}, rules: [], contracts: [], done: [],
      sources: [{ type: 'surface', at: id(5, 7), prot: false, level: 1, old: true, ready: 0, mode: 'normal' }],
      reservoirs: [], pipes: new Map(), prio: TOWNS.map(t => t.id)
    };
    s.pipes.set(edgeKey(id(5, 7), id(5, 8)), 2); s.pipes.set(edgeKey(id(5, 8), id(5, 9)), 2);
    return s;
  }
  const clone = s => ({ ...s, dem: { ...s.dem }, rules: [...s.rules], loans: s.loans.map(x => ({ ...x })), contracts: s.contracts.map(x => ({ ...x })), done: [...s.done], sources: s.sources.map(x => ({ ...x })), reservoirs: [...s.reservoirs], pipes: new Map(s.pipes), prio: [...s.prio] });
  const isTile = i => Number.isInteger(i) && i >= 0 && i < TERRAIN.length;
  function onNetwork(state, i) { return neighbors(i).some(n => state.pipes.has(edgeKey(i, n))); }
  const debt = state => round1(state.loans.reduce((s, l) => s + l.left * LOAN.pay, 0));

  function check(state, a) {
    const no = error => ({ error }); let cost = 0;
    if (!a || typeof a !== 'object') return no('Décision illisible.');
    const free = i => !state.sources.some(s => s.at === i) && !state.reservoirs.includes(i) && !townAt[i];
    if (a.t === 'loan') {
      if (state.borrowed) return no('Un seul emprunt par an.');
      if (state.loans.length >= LOAN.max) return no('Les banques ne vous suivent plus.');
      return { cost: -LOAN.sum };
    }
    if (a.t === 'src') {
      if (!isTile(a.at) || !siteOk(a.k, a.at)) return no('Cette ressource n’existe pas ici.');
      if (!free(a.at)) return no('La case est déjà occupée.');
      cost = TYPES[a.k].cost;
    } else if (a.t === 'pipe') {
      const p = a.p;
      if (!Object.hasOwn(SIZES, a.d)) return no('Diamètre inconnu.');
      if (!Array.isArray(p) || p.length < 2 || p.length > 60 || !p.every(isTile)) return no('Tracé invalide.');
      for (let k = 1; k < p.length; k++) if (!neighbors(p[k - 1]).includes(p[k])) return no('Tracé discontinu.');
      if (p.some(i => TERRAIN[i] === 'M')) return no('Pas de conduite en mer.');
      cost = pathCost(state, p, a.d); if (!cost) return no('Cette conduite existe déjà à ce diamètre.');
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
      if (state.leak <= .061) return no('Le réseau est déjà au meilleur niveau.');
      cost = COST.leak;
    } else return no('Décision inconnue.');
    if (state.works >= state.maxWorks) return no('Vos chantiers de l’année sont tous lancés.');
    if (cost > state.money + 1e-6) return no(`Budget insuffisant : il faut ${String(cost).replace('.', ',')} M€.`);
    return { cost };
  }
  function apply(state, a) {
    const v = check(state, a); if (v.error) return v;
    state.money = round1(state.money - v.cost);
    if (a.t === 'loan') { state.loans.push({ left: LOAN.years }); state.borrowed = true; return v; }
    state.works++;
    if (a.t === 'src') state.sources.push({ type: a.k, at: a.at, prot: false, level: 1, ready: state.year + TYPES[a.k].delay, mode: 'normal' });
    if (a.t === 'pipe') for (let k = 1; k < a.p.length; k++) { const e = edgeKey(a.p[k - 1], a.p[k]); state.pipes.set(e, Math.max(+a.d, state.pipes.get(e) || 0)); }
    if (a.t === 'res') state.reservoirs.push(a.at);
    if (a.t === 'prot') state.sources.find(s => s.at === a.at).prot = true;
    if (a.t === 'leak') state.leak = Math.max(.06, state.leak - .04);
    return v;
  }

  // ---------- Fonctionnement du réseau ----------
  function crowded(state, s) {
    return (s.type === 'nappe' || s.type === 'alluviale') &&
      state.sources.some(o => o !== s && o.type === s.type && dist(o.at, s.at) <= (s.type === 'alluviale' ? 2 : 1));
  }
  // Volume disponible hors aléa. crisis : les captages en réserve sont rappelés.
  function capacity(state, s, crisis = false) {
    if (s.ready > state.year) return 0;
    if (state.rules.includes('norme') && s.type !== 'dessalement' && quality(s, state) <= 2) return 0;
    let mode = MODES[s.mode].k; if (crisis && s.mode === 'reserve') mode = 1;
    let c = TYPES[s.type].cap * s.level * (crowded(state, s) ? .65 : 1);
    if (s.type === 'nappe' && state.rules.includes('nappes')) { c *= .8; mode = Math.min(1, mode); }
    if (s.type === 'surface') {
      c *= (1 - .025 * state.year) * (s.old ? .94 ** state.year : 1);
      if (state.rules.includes('quota')) { const all = state.sources.filter(o => o.type === 'surface' && o.ready <= state.year).length * 24; c *= Math.min(1, 28 / all); }
    }
    return c * mode;
  }
  const need = (t, state) => t.need * (1 + .022 * state.year) * (state.dem[t.id] || 1);

  /* Débits : chaque commune, dans l'ordre de priorité, tire l'eau la moins chère
     que les conduites peuvent encore acheminer (chemins augmentants). */
  function flow(state, { cap = () => 1, dem = () => 1, energy = 1, cut = null, stock = false, push = 1 } = {}) {
    const adj = new Map(), load = new Map(), room = new Map();
    for (const [k, d] of state.pipes) {
      if (cut && cut(k)) continue;
      const [a, b] = k.split('-').map(Number), c = SIZES[d].cap;
      (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a);
      room.set(a * 1000 + b, c); room.set(b * 1000 + a, c);
    }
    const left = new Map(), used = new Map(), at = new Map(), served = {};
    for (const s of state.sources) { const c = capacity(state, s, stock) * cap(s) * push; if (c > 0) { left.set(s, c); at.set(s.at, s); } }
    if (stock) for (const i of state.reservoirs) { const r = { type: 'res', at: i }; left.set(r, 8); at.set(i, r); }
    const high = state.reservoirs.filter(i => ALT[i] >= 3);
    let cost = 0, delivered = 0;
    for (const pid of state.prio) {
      const t = TOWNS.find(t => t.id === pid), want = need(t, state) * dem(t) / (1 - state.leak); let miss = want;
      while (miss > .01 && adj.has(t.at)) {
        const prev = new Map([[t.at, -1]]), queue = [t.at]; let best = null;
        for (let q = 0; q < queue.length; q++) {
          const u = queue[q], s = at.get(u);
          if (s && left.get(s) > .01) {
            const c = s.type === 'res' ? 9 : (() => {
              const T = TYPES[s.type], e = s.type === 'dessalement' ? T.varc : T.varc * .6, lift = Math.max(0, ALT[t.at] - ALT[s.at]) * (high.some(i => adj.has(i)) ? .7 : 1);
              return T.varc - e + (e + .13 * lift) * energy + TREAT[quality(s, state)];
            })();
            if (!best || c < best.c - 1e-9) best = { s, c };
          }
          for (const v of adj.get(u) || []) if (!prev.has(v) && room.get(v * 1000 + u) > .01) { prev.set(v, u); queue.push(v); }
        }
        if (!best) break;
        let q = Math.min(miss, left.get(best.s));
        for (let v = best.s.at; prev.get(v) !== -1; v = prev.get(v)) q = Math.min(q, room.get(v * 1000 + prev.get(v)));
        for (let v = best.s.at; prev.get(v) !== -1; v = prev.get(v)) { const u = prev.get(v); room.set(v * 1000 + u, room.get(v * 1000 + u) - q); room.set(u * 1000 + v, room.get(u * 1000 + v) + q); }
        left.set(best.s, left.get(best.s) - q); used.set(best.s, (used.get(best.s) || 0) + q);
        if (best.s.type !== 'res') cost += q * best.c;
        miss -= q;
      }
      served[t.id] = clamp(1 - miss / want, 0, 1); if (served[t.id] > .999) served[t.id] = 1;
      delivered += served[t.id] * want * (1 - state.leak);
    }
    for (const [k, d] of state.pipes) { const [a, b] = k.split('-').map(Number), r = room.get(a * 1000 + b); if (r !== undefined) load.set(k, Math.abs(SIZES[d].cap - r)); }
    const total = TOWNS.reduce((s, t) => s + need(t, state), 0);
    const share = TOWNS.reduce((s, t) => s + need(t, state) * served[t.id], 0) / total;
    return { served, used, cost, delivered, share, load };
  }

  const list = ev => Array.isArray(ev) ? ev : [ev];
  /* Bilan d'une année : neuf mois normaux, trois mois sous l'aléa. */
  function evaluate(state, event = 'calme', resp = 0) {
    const evs = list(event), hit = evs.some(isHard), k = state.hard * (.85 + .04 * state.year);
    const loss = (x) => 1 - clamp(x * k, 0, .95);
    const energy = state.energy * (state.rules.includes('carbone') ? 1.4 : 1) * (evs.includes('energie') ? 1 + .8 * k : 1);
    const normal = flow(state, { energy });
    const top = [...normal.used].sort((a, b) => b[1] - a[1])[0]?.[0];
    const main = [...normal.load].sort((a, b) => b[1] - a[1])[0]?.[0];
    const crosses = key => key.split('-').some(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === +i));
    if (!hit) resp = 0;
    const crisis = flow(state, {
      energy, stock: true, push: resp === 3 ? 1.25 : 1,
      cap: s => {
        let c = 1;
        if (evs.includes('secheresse')) c *= loss({ surface: .65, alluviale: .35, nappe: .12, dessalement: 0 }[s.type]);
        if (evs.includes('crue') && s.type === 'alluviale') c *= loss(.75);
        if (evs.includes('pollution') && s.type !== 'dessalement' && !s.prot && quality(s, state) <= 3) c = 0;
        if (evs.includes('panne') && s === top) c = 0;
        return c;
      },
      dem: t => (evs.includes('canicule') ? 1 + (t.id === 'sablon' ? .6 : .22) * k : 1) * (resp === 2 ? .8 : 1),
      cut: evs.includes('crue') || evs.includes('rupture') ? key => (evs.includes('crue') && crosses(key)) || (evs.includes('rupture') && key === main) : null
    });
    const backup = flow(state, { stock: true, cap: s => s === top ? 0 : 1 });
    const comp = components(state.pipes), live = new Set(state.sources.filter(s => s.ready <= state.year).map(s => comp.get(s.at)));
    const linked = TOWNS.filter(t => comp.has(t.at) && live.has(comp.get(t.at)));
    const all = TOWNS.reduce((s, t) => s + need(t, state), 0);
    let missing = linked.reduce((s, t) => s + need(t, state) * (1 - crisis.served[t.id]), 0), respCost = 0;
    if (resp === 1) {
      respCost = round1(missing * .6 * .6); missing *= .4;
      for (const t of linked) crisis.served[t.id] = 1 - (1 - crisis.served[t.id]) * .4;
      crisis.share = TOWNS.reduce((s, t) => s + need(t, state) * crisis.served[t.id], 0) / all;
    }

    const delivered = normal.delivered * .75 + crisis.delivered * .25;
    let opex = normal.cost * .75 + crisis.cost * .25;
    for (const s of state.sources) if (s.ready <= state.year) opex += TYPES[s.type].cap * TYPES[s.type].fix * (s.mode === 'reserve' ? .5 : 1);
    const M = MAINT[state.maint], metres = [...state.pipes.values()].reduce((s, d) => s + SIZES[d].k, 0);
    opex += M.base + M.k * metres + state.reservoirs.length * .25;
    const unit = delivered > 0 ? opex / delivered : 9;
    const income = delivered * INCOME * TARIFFS[state.tariff].k;
    const loan = state.loans.length * LOAN.pay;

    const sum = [...normal.used.values()].reduce((a, b) => a + b, 0) || 1;
    const by = x => [...normal.used].filter(([s]) => s.type === x).reduce((a, [, q]) => a + q, 0) / sum;
    const wet = [...new Set([...state.pipes.keys()].flatMap(k => k.split('-')))].filter(i => TERRAIN[i] === 'W').length;
    const impacts = [
      ['Prélèvement en rivière', 40 * by('surface')], ['Énergie et saumures du dessalement', 42 * by('dessalement')],
      ['Pompage dans les alluvions', 16 * by('alluviale')], ['Pompage en nappe profonde', 14 * by('nappe')],
      ['Nappes surexploitées', Math.min(24, 70 * state.sources.filter(s => s.type === 'nappe').reduce((a, s) => a + Math.max(0, .95 - s.level), 0))],
      ['Conduites en zone humide', 5 * wet], ['Fuites du réseau', Math.max(0, state.leak - .06) * 170],
      ['Pompage d’urgence', resp === 3 ? 15 : 0], ['Décisions du conseil', -state.milieu]
    ].filter(x => Math.abs(x[1]) >= .5);

    const trust = [
      ['Coupures pendant la crise', -Math.min(12, 28 * missing / all)],
      ['Communes mal servies en temps normal', -Math.min(7, 26 * linked.reduce((s, t) => s + need(t, state) * (1 - normal.served[t.id]), 0) / all)],
      ['Nouveaux habitants desservis', 32 * Math.max(0, normal.share - state.share)],
      ['Impatience des communes oubliées', state.year >= 3 ? -7 * (1 - linked.reduce((s, t) => s + need(t, state), 0) / all) : 0],
      ['Service sans accroc', missing / all < .02 ? 5 : 0],
      ['Retour au calme', (50 - state.trust) * .1],
      ['Tarif', TARIFFS[state.tariff].tr], ['Restrictions', resp === 2 ? -4 : 0]
    ].filter(x => Math.abs(x[1]) >= .3);
    const trustAfter = clamp(state.trust + trust.reduce((s, x) => s + x[1], 0), 0, 100);
    const scores = {
      desserte: 100 * normal.share, continuite: 100 * (crisis.share + backup.share) / 2,
      cout: clamp(100 * (1.15 - unit) / .75 + TARIFFS[state.tariff].pts, 0, 100),
      milieu: clamp(100 - impacts.reduce((s, x) => s + x[1], 0), 0, 100), confiance: trustAfter
    };
    const score = Object.keys(WEIGHTS).reduce((s, k) => s + WEIGHTS[k] * scores[k], 0);
    return { events: evs, hit, resp, respCost, normal, crisis, backup, scores, score, unit, opex, income, loan, impacts, trust, trustAfter, missing, delivered,
      surface: by('surface'), grant: round1(state.grant * (state.trust < 30 ? .5 : 1)) + (evs.includes('subvention') ? 6 : 0) };
  }

  // ---------- Contrats ----------
  function contractDone(state, c, y) {
    if (c.k === 'town') return y.normal.served[c.v] >= .95;
    if (c.k === 'backup') return y.backup.share * 100 >= c.v;
    if (c.k === 'leak') return state.leak * 100 <= c.v + .01;
    if (c.k === 'river') return y.surface * 100 <= c.v && y.normal.share >= .45;
    return y.trustAfter >= c.v;
  }
  function contractText(c) {
    return { town: () => `Desservir ${TOWNS.find(t => t.id === c.v).name} à 95 %`, backup: () => `Garder ${c.v} % d’habitants servis sans votre plus gros captage`, leak: () => `Ramener les fuites à ${c.v} %`,
      river: () => `Moins de ${c.v} % d’eau tirée de la rivière, avec 45 % de desserte`, trust: () => `Atteindre ${c.v} de confiance` }[c.k]();
  }

  function endYear(state, event, resp) {
    const y = evaluate(state, event, resp);
    y.before = state.money; y.contracts = [];
    for (const c of state.contracts) {
      if (contractDone(state, c, y)) { y.contracts.push({ ...c, ok: true }); state.money += c.m; state.bonus += 15; }
      else if (c.due <= state.year) { y.contracts.push({ ...c, ok: false }); state.bonus -= 25; y.trustAfter = clamp(y.trustAfter - 7, 0, 100); }
    }
    state.contracts = state.contracts.filter(c => !y.contracts.some(d => d.id === c.id)); state.done.push(...y.contracts.map(c => c.id));
    state.money = round1(state.money + y.income + y.grant - y.opex - y.loan - y.respCost);
    if (state.money < 0) { y.trustAfter = clamp(y.trustAfter - 6, 0, 100); y.broke = true; }
    y.after = state.money; state.trust = y.trustAfter; state.share = Math.max(state.share, y.normal.share);
    for (const s of state.sources) if (s.type === 'nappe' && s.ready <= state.year) {
      const ratio = (y.normal.used.get(s) || 0) / (TYPES.nappe.cap * s.level * (crowded(state, s) ? .65 : 1) || 1);
      s.level = clamp(s.level + (ratio > 1.02 ? -.11 : ratio > .8 ? -.035 : .05) - (y.events.includes('secheresse') ? .04 : 0) - (resp === 3 ? .08 : 0), .4, 1);
    }
    state.leak = clamp(state.leak + MAINT[state.maint].leak, .06, .45);
    state.loans = state.loans.map(l => ({ left: l.left - 1 })).filter(l => l.left > 0);
    state.year++;
    return y;
  }

  // ---------- Calendrier de saison, tiré de la graine ----------
  function rng(text) {
    let h = 2166136261; for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const cache = new Map();
  function schedule(seed, turns) {
    const key = turns + '|' + seed; if (cache.has(key)) return cache.get(key);
    const r = rng(seed), hard = Object.keys(EVENTS).filter(isHard), files = shuffle(Object.keys(FILES), r), rules = shuffle(Object.keys(RULES), r);
    const when = [Math.round(turns * .35), Math.round(turns * .65)], out = []; let bag = [], last = '';
    const draw = no => { if (bag.length < 2) bag = [...bag, ...shuffle(hard, r)]; const k = bag.findIndex(x => x !== last && x !== no); return bag.splice(k, 1)[0]; };
    for (let i = 0; i < turns; i++) {
      const a = draw(''), end = i === turns - 1, soft = !end && r() < (i === 0 ? 1 : .2), b = soft ? (r() < .5 ? 'calme' : 'subvention') : draw(a);
      const hit = r() < .6 ? a : b; last = end ? '' : hit;
      const offers = [];
      if (i % 2 === 0 && i < turns - 2) {
        const towns = shuffle(TOWNS.slice(1), r), due = d => Math.min(turns - 1, i + d);
        offers.push({ k: 'town', v: towns[0].id, m: Math.round(4 + towns[0].need * .35), due: due(i ? 1 : 2) }, ...shuffle([
          { k: 'town', v: towns[1].id, m: Math.round(4 + towns[1].need * .35), due: due(2) }, { k: 'backup', v: Math.min(80, 25 + i * 8), m: 9, due: due(2) },
          { k: 'leak', v: Math.max(9, 14 - i), m: 6, due: due(2) }, { k: 'river', v: 35, m: 8, due: due(3) }, { k: 'trust', v: 65, m: 7, due: due(2) }], r).slice(0, 2));
        offers.forEach((o, n) => o.id = i + '.' + n);
      }
      out.push({ pair: r() < .5 ? [a, b] : [b, a], hit: end ? [a, b] : [hit], double: end, file: files[i % files.length], offers, rule: when.includes(i) ? rules[when.indexOf(i)] : null });
    }
    cache.set(key, out); return out;
  }

  // ---------- Déroulé ----------
  function applyFile(state, fid, choice) {
    const o = FILES[fid].o, e = (o[choice] || o[o.length - 1])[1];
    state.money = round1(state.money + (e.m || 0)); state.trust = clamp(state.trust + (e.tr || 0), 0, 100);
    state.leak = clamp(state.leak + (e.lk || 0), .06, .45); state.grant += e.an || 0; state.milieu += e.mi || 0; state.energy *= e.en || 1;
    state.maxWorks += e.w || 0; if (e.bio) state.bio = true;
    for (const k in e.dem || {}) state.dem[k] = (state.dem[k] || 1) * e.dem[k];
    if (e.lvl) state.lvlHit = (state.lvlHit || 0) + e.lvl;
    if (e.lvl) for (const s of state.sources) if (s.type === 'nappe') s.level = clamp(s.level + e.lvl, .4, 1);
  }
  // Début d'année : règles nouvelles, dossier du conseil, contrats, réglages.
  function begin(state, y, turn) {
    const t = turn || {};
    state.works = 0; state.borrowed = false; state.maxWorks = state.trust < 15 ? 1 : WORKS;
    if (y.rule) state.rules.push(y.rule);
    applyFile(state, y.file, Number.isInteger(t.choice) ? t.choice : 9);
    if (Object.hasOwn(TARIFFS, t.tariff)) state.tariff = t.tariff;
    if (Object.hasOwn(MAINT, t.maint)) state.maint = t.maint;
    const ids = TOWNS.map(t => t.id);
    if (Array.isArray(t.prio) && t.prio.length === ids.length && ids.every(x => t.prio.includes(x))) state.prio = [...t.prio];
    if (t.modes && typeof t.modes === 'object') for (const s of state.sources) if (Object.hasOwn(t.modes, s.at) && Object.hasOwn(MODES, t.modes[s.at])) s.mode = t.modes[s.at];
    const picks = Array.isArray(t.accept) ? y.offers.filter(o => t.accept.includes(o.id)) : [];
    if (picks.length) { const now = evaluate(state); for (const o of picks) if (state.contracts.length < 3 && !contractDone(state, o, now)) state.contracts.push({ ...o }); }
  }
  function takeTurn(state, y, turn) { begin(state, y, turn); for (const a of (turn && Array.isArray(turn.actions) ? turn.actions.slice(0, 8) : [])) apply(state, a); }
  const pending = (season, turns) => { const n = turns.length; return n > 0 && n <= season.total && schedule(season.seed, season.total)[n - 1].hit.some(isHard) && !Number.isInteger(turns[n - 1].resp); };

  function play(season, turns, upto = turns.length) {
    const cal = schedule(season.seed, season.total), state = initial(season), years = [];
    for (let i = 0; i < Math.min(upto, season.total); i++) {
      const t = turns[i]; takeTurn(state, cal[i], t);
      years.push(endYear(state, cal[i].hit, t && [0, 1, 2, 3].includes(t.resp) ? t.resp : 0));
    }
    return { state, years, total: finalScore(state, years) };
  }
  const mean = (years, f) => { let s = 0, w = 0; years.forEach((y, i) => { const k = 1 + i * .25; s += f(y) * k; w += k; }); return w ? s / w : 0; };
  function finalScore(state, years) { return Math.max(0, Math.round(10 * mean(years, y => y.score) + state.bonus - debt(state) * (years.length >= state.total ? 1.5 : 0))); }
  function seasonScores(years) { return Object.fromEntries(Object.keys(WEIGHTS).map(k => [k, mean(years, y => y.scores[k])])); }

  // ---------- Robots : cherchent chaque année le chantier au meilleur rapport gain/prix ----------
  const BOTS = {
    plateau: { name: 'Régie du Plateau', kinds: ['nappe', 'alluviale'] },
    riviere: { name: 'Eaux de la Rivière', kinds: ['surface', 'alluviale'] },
    littoral: { name: 'Littoral Énergies', kinds: ['dessalement', 'alluviale'] },
    mixte: { name: 'Alliance des Vallées', kinds: ['nappe', 'alluviale', 'surface', 'dessalement'] }
  };
  function worth(state, evs) {
    const s = { ...state, sources: state.sources.map(x => ({ ...x, ready: Math.min(x.ready, state.year) })) };
    let v = 0; for (const e of evs) { const y = evaluate(s, e); v += (y.score + Math.min(0, y.income + y.grant - y.opex - y.loan) * .5) / evs.length; }
    return v;
  }
  function botTurn(state0, y, style, noise = () => 1) {
    const kinds = BOTS[style].kinds, evs = [...new Set([...y.pair, 'panne'])].slice(0, 3), final = state0.total - state0.year <= 2;
    let best = null;
    FILES[y.file].o.forEach((o, i) => { const s = clone(state0); applyFile(s, y.file, i); const v = worth(s, ['panne']) + s.money * (final ? .1 : .35) + (s.grant - state0.grant) * (s.total - s.year) * .3 + (s.lvlHit || 0) * 10; if (!best || v > best.v) best = { v, i }; });
    const turn = { choice: best.i, accept: [], actions: [], tariff: state0.money < 6 && state0.trust > 45 ? 'haut' : state0.money > 32 || final ? 'bas' : 'moyen', maint: 'normal', prio: state0.prio, modes: {} };
    for (const o of y.offers) if (o.k === 'town' && need(TOWNS.find(t => t.id === o.v), state0) < 14 && !turn.accept.length) turn.accept.push(o.id);
    const st = clone(state0); begin(st, y, turn);
    const link = (s, at) => { const net = components(s.pipes), g = net.get(TOWNS[0].at); return route(at, i => net.get(i) === g, (a, b) => edgeCost(a, b) + ('W'.includes(TERRAIN[b]) ? 1 : 0)); };
    for (let step = 0; step < 4; step++) {
      const base = worth(st, evs), net = components(st.pipes), g = net.get(TOWNS[0].at), plans = [], waiting = new Set(st.contracts.map(c => c.v));
      for (const t of TOWNS) if (net.get(t.at) !== g) { const p = link(st, t.at); if (p) plans.push([{ t: 'pipe', p, d: 2 }]); }
      for (const s of st.sources) if (net.get(s.at) !== g) { const p = link(st, s.at); if (p) plans.push([{ t: 'pipe', p, d: 2 }]); }
      for (const k of kinds) {
        const sites = [...TERRAIN].map((_, i) => i).filter(i => siteOk(k, i) && !check({ ...st, money: 99, works: 0 }, { t: 'src', k, at: i }).error && !st.sources.some(s => s.type === k && dist(s.at, i) <= (k === 'alluviale' ? 2 : 1)))
          .map(i => [Math.min(...[...net.keys()].filter(x => net.get(x) === g).map(x => dist(x, i))) * 1.3 + (5 - rawQuality(k, i, st)) * 2, i]).sort((a, b) => a[0] - b[0]).slice(0, 2);
        for (const [, i] of sites) { const p = net.get(i) === g ? null : link(st, i), a = { t: 'src', k, at: i }; plans.push(p ? [a, { t: 'pipe', p, d: 2 }] : [a]); }
      }
      const tight = [...flow(st).load].filter(([k, q]) => q > SIZES[st.pipes.get(k)].cap * .97 && st.pipes.get(k) < 3).slice(0, 3);
      for (const [k] of tight) plans.push([{ t: 'pipe', p: k.split('-').map(Number), d: 3 }]);
      if (tight.length > 1) { const p = tight.map(([k]) => k.split('-').map(Number)); for (const q of p) plans.push([{ t: 'pipe', p: q, d: 3 }]); }
      const top = [...net.keys()].filter(i => !check(st, { t: 'res', at: i }).error).sort((a, b) => ALT[b] - ALT[a])[0];
      if (top !== undefined && st.reservoirs.length < 5) plans.push([{ t: 'res', at: top }]);
      plans.push([{ t: 'leak' }]);
      for (const s of st.sources) if (!s.prot && s.type !== 'dessalement') plans.push([{ t: 'prot', at: s.at }]);
      let win = null;
      for (const p of plans) {
        const s = clone(st), m = s.money; if (p.some(a => apply(s, a).error)) continue;
        // Raccorder ne rapporte parfois rien tant que l'eau manque : on crédite un peu la demande reliée.
        const town = p[0].t === 'pipe' && townAt[p[0].p[0]] && TOWNS.find(t => t.at === p[0].p[0]);
        const v = (worth(s, evs) - base + (town ? .4 + (waiting.has(town.id) ? 4 : 0) : 0)) / (m - s.money + 1.5) * noise();
        if (v > .04 && (!win || v > win.v)) win = { v, s, p };
      }
      if (!win) { if (!st.borrowed && st.loans.length < 2 && st.year < 4 && !apply(st, { t: 'loan' }).error) { turn.actions.push({ t: 'loan' }); continue; } break; }
      Object.assign(st, win.s); turn.actions.push(...win.p);
    }
    let r = null; if (y.hit.some(isHard)) for (let k = 0; k < 4; k++) { const v = evaluate(st, y.hit, k), w = v.score - v.respCost * .3; if (!r || w > r.w) r = { w, k }; }
    turn.resp = r ? r.k : 0;
    return turn;
  }
  function* botGame(season, style, noise) {
    const cal = schedule(season.seed, season.total), st = initial(season), turns = [];
    for (const y of cal) { const t = botTurn(st, y, style, noise); turns.push(t); takeTurn(st, y, t); endYear(st, y.hit, t.resp); yield turns; }
  }

  const api = { COLS, ROWS, TERRAIN, ALT, TOWNS, townAt, TYPES, GRADE, TREAT, COST, SIZES, LOAN, LEVELS, WORKS, TARIFFS, MAINT, MODES, WEIGHTS, EVENTS, RESPONSES, RULES, FILES, BOTS, RIVER,
    id, rc, neighbors, dist, edgeKey, siteOk, rawQuality, quality, capacity, crowded, need, components, routes, route, pathCost, edgeCost, onNetwork, isHard, debt, clone,
    initial, check, apply, begin, applyFile, takeTurn, evaluate, flow, endYear, schedule, pending, play, seasonScores, contractText, contractDone, botTurn, botGame };
  globalThis.Eau = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
