/* Interface. Aucune règle ici : tout passe par engine.js. */
{
  'use strict';
  const E = globalThis.Eau, { ls, localStore, dbStore, cleanSeason, cleanTeam, encode, decode, dateOf, opened } = globalThis.EauStore;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf = (v, d = 1) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
  const eur = v => (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 ? nf(Math.abs(v) / 1000, 2) + ' M€' : nf(Math.abs(v), 0) + ' k€'), plus = (v, f = x => nf(x)) => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v)), pct = v => Math.round(v * 100) + ' %';
  const COLORS = ['#ff6a4d', '#f2b705', '#7a4fd0', '#1d9a5f', '#2b7de0', '#d6409f', '#8a5a2b', '#5b6b70'];
  const CRIT = {
    desserte: { name: 'Desserte', c: '#0f7f8c', long: 'Part des habitants alimentés, été compris.' },
    continuite: { name: 'Continuité', c: '#e9a800', long: 'Habitants servis pendant la crise, et si la plus grosse usine s’arrête.' },
    qualite: { name: 'Qualité', c: '#2b7de0', long: 'Classe de l’eau au robinet, de A à E, et part des captages protégés des pollutions agricoles.' },
    confiance: { name: 'Adhésion', c: '#7a4fd0', long: 'Humeur des communes, pondérée par leurs habitants. Sous 30, aides réduites ; sous 20, un seul chantier par an.' },
    finances: { name: 'Finances', c: '#e2563a', long: 'Années nécessaires pour rembourser la dette, marge dégagée et renouvellement du réseau.' },
    milieu: { name: 'Milieu', c: '#3f9a4a', long: 'Rivière en été, nappes, pollution des captages, électricité, zones humides et fuites.' }
  };
  const ICON = {
    src: '<path d="M16 3c5 7 8 11 8 16a8 8 0 0 1-16 0c0-5 3-9 8-16z" fill="#0f7f8c"/><path d="M12 19a4 4 0 0 0 4 4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>',
    plant: '<path d="M3 29V13l8 5v-5l8 5v-5l8 5v11z" fill="#0f7f8c"/><path d="M22 14V4h5v13z" fill="#0a5a66"/><path d="M15 20c2 3 3 4 3 5a3 3 0 0 1-6 0c0-1 1-2 3-5z" fill="#fff"/>',
    pipe: '<path d="M3 11h12a5 5 0 0 1 5 5v13" stroke="#0a5a66" stroke-width="8" fill="none"/><path d="M3 11h12a5 5 0 0 1 5 5v13" stroke="#8fe0e6" stroke-width="3" fill="none"/><path d="M4 5v12M14 25h12" stroke="#0a5a66" stroke-width="3"/>',
    res: '<path d="M10 15v14M22 15v14M10 23h12" stroke="#0a5a66" stroke-width="3"/><path d="M5 7h22v7a11 5 0 0 1-22 0z" fill="#0f7f8c"/><path d="M4 8 16 2l12 6z" fill="#b93419"/>',
    prot: '<path d="M16 3l11 4v8c0 8-5 12-11 14C10 27 5 23 5 15V7z" fill="#3f9a4a"/><path d="M11 16l4 4 7-8" stroke="#fff" stroke-width="3" fill="none"/>',
    leak: '<path d="M2 13h11l3 4 3-4h11" stroke="#0a5a66" stroke-width="7" fill="none"/><path d="M16 20c2 3 4 5 4 7a4 4 0 0 1-8 0c0-2 2-4 4-7z" fill="#b93419"/>'
  };
  const icon = k => `<svg viewBox="0 0 32 32" aria-hidden="true">${ICON[k]}</svg>`;

  // ---------- État ----------
  let store = null, storeState = { season: null, teams: {} }, storeMsg = '', storeReady = false;
  let mode = 'train', view = 'carte', me = null, visit = null;
  let train = ls.get('train6', null);
  if (!train || !Array.isArray(train.turns)) train = { seed: 'vallee-1', level: 'confirme', turns: [] };
  let draft = null, base = null, cur = null, startEval = null;   // brouillon de l'année, état avant et après brouillon
  const caps = Object.fromEntries(Object.entries(E.TYPES).map(([k, t]) => [k, t.def]));
  let tool = null, kind = 'alluviale', sel = null, from = null, to = null, size = 2, tank = 2, raw = 0, duct = null, pf = null, pcap = E.PLANT.def, up = null, loan = { m: 1500, y: 20 }, opts = [], pickRoute = 0, tab = 'conseil';
  let cal = [], wait = false;   // wait : une crise attend la riposte de l'équipe

  const TRAIN = () => ({ name: 'Entraînement ' + E.LEVELS[train.level].name.toLowerCase(), seed: train.seed, level: train.level, total: 10, pace: 'libre' });
  const season = () => mode === 'season' ? storeState.season : TRAIN();
  const myTeam = () => mode === 'season' ? storeState.teams[me] || null : { id: 'moi', name: 'Votre syndicat', color: COLORS[0], turns: train.turns };
  const shown = () => visit || myTeam();
  const over = () => { const s = season(), t = myTeam(); return !!t && t.turns.length >= s.total && !E.pending(s, t.turns); };
  const settled = (s, t) => E.pending(s, t.turns) ? t.turns.slice(0, -1) : t.turns;
  const canPlay = () => { const s = season(), t = myTeam(); return !visit && t && !wait && t.turns.length < Math.min(s.total, opened(s)); };
  const draftKey = () => 'draft6.' + (mode === 'train' ? 'train.' + train.seed : storeState.season.seed + '.' + me);

  const newDraft = year => ({ year, choice: [], accept: [], actions: [], modes: {}, price: base.state.price, renew: base.state.renew, staff: { ...base.state.staff }, prio: [...base.state.prio] });
  function rebuild() {
    const s = season(), t = shown(); if (!s || !t) { cur = null; return; }
    cal = E.schedule(s.seed, s.total); wait = E.pending(s, t.turns);
    base = E.play(s, settled(s, t));
    const saved = visit || wait ? null : ls.get(draftKey(), null), y = t.turns.length;
    draft = saved && saved.year === y && Array.isArray(saved.actions) && Array.isArray(saved.choice) && Array.isArray(saved.prio) ? { ...newDraft(y), ...saved } : newDraft(y);
    base.state.lastN = Object.values(base.state.staff).reduce((a, b) => a + b, 0);
    recompute();
  }
  function recompute() {
    const s = season(), t = shown(), y = base.years.length;
    cur = E.clone(base.state); if (y >= s.total) { startEval = E.evaluate(cur); return; }
    if (wait) { startEval = E.evaluate(cur); E.takeTurn(cur, cal[y], t.turns[y]); return; }
    const first = E.clone(cur); E.begin(first, cal[y], null); startEval = E.evaluate(first);
    if (visit) return;
    E.begin(cur, cal[y], draft); const n = draft.actions.length;
    draft.actions = draft.actions.filter(a => !E.apply(cur, a).error);
    if (draft.actions.length < n) toast('Un chantier ou un emprunt n’est plus possible : il a été retiré.');
    ls.set(draftKey(), draft);
  }
  function act(a) {
    const v = E.check(cur, a); if (v.error) return toast(v.error);
    draft.actions.push(a); recompute();
    const kept = duct; clearTool();
    if (a.t === 'pipe') duct = kept;
    if (a.t === 'src') { sel = a.at; if (!E.TYPES[a.k].raw && !E.supply(cur).to.get(srcAt(a.at)).length) toTank(a.at); }
    if (['plant', 'ext', 'up', 'prot', 'res'].includes(a.t)) sel = a.at;
    render();
  }
  const srcAt = i => cur.sources.find(s => s.at === i), plantAt = i => cur.plants.find(p => p.at === i), tankAt = i => cur.tanks.find(t => t.at === i);
  const isRaw = i => { const s = srcAt(i); return !!s && E.TYPES[s.type].raw; };
  const NET = ['Eau distribuée', 'Eau brute', 'Eau traitée'];
  // Réseaux qui peuvent partir d'une case : 0 distribution, 1 eau brute, 2 eau traitée vers les réservoirs.
  function layers(i) {
    const s = srcAt(i), p = plantAt(i); if (s && isRaw(i) && !p) return [1]; if (p) return [1, 2]; if (s) return [2]; if (tankAt(i)) return [0, 2]; if (E.townAt[i]) return [0];
    return [cur.pipes, cur.raw, cur.trt].flatMap((m, n) => E.components(m).has(i) ? [n] : []);
  }
  const between = (a, b) => { const A = layers(a), B = layers(b); return [0, 1, 2].find(n => A.includes(n) && B.includes(n)); };
  /* Conduites posées, regroupées par tronçon : on suit le même réseau et le même diamètre
     jusqu'à un ouvrage, une commune ou un embranchement. ev.summer.load donne le débit de chaque case à case. */
  function ducts(ev) {
    const built = i => E.townAt[i] || srcAt(i) || plantAt(i) || tankAt(i), out = [];
    [cur.pipes, cur.raw, cur.trt].forEach((m, b) => {
      const next = new Map(), seen = new Set(), pre = ['', 'b', 't'][b];
      for (const k of m.keys()) { const [x, y] = k.split('-').map(Number); for (const [u, v] of [[x, y], [y, x]]) next.set(u, [...(next.get(u) || []), v]); }
      for (const [k, d] of m) {
        if (seen.has(k)) continue; seen.add(k); const p = k.split('-').map(Number), keys = [pre + k];
        for (let side = 0; side < 2; side++) {
          for (;;) {
            const at = p.at(-1), n = next.get(at).find(x => x !== p.at(-2)); if (built(at) || next.get(at).length !== 2) break;
            const e = E.edgeKey(at, n); if (seen.has(e) || m.get(e) !== d) break; seen.add(e); keys.push(pre + e); p.push(n);
          }
          p.reverse();
        }
        const rank = i => b === 1 ? (isRaw(i) ? 0 : 1) : b === 2 ? (plantAt(i) || srcAt(i) ? 0 : tankAt(i) ? 2 : 1) : tankAt(i) ? 0 : E.townAt[i] ? 2 : 1;
        if (rank(p[0]) > rank(p.at(-1))) p.reverse();   // toujours nommée dans le sens de l'eau
        const top = f => Math.max(...keys.map(x => f.load.get(x) || 0));
        out.push({ b, d, p, keys, cap: E.SIZES[d].cap, q: top(ev.summer), w: top(ev.winter) });
      }
    });
    return out;
  }
  const isFull = o => o.q >= o.cap * .97, ductName = o => `${placeName(o.p[0])} – ${placeName(o.p.at(-1))}`;
  // Ce qui empêche un ouvrage de livrer, ou '' si tout va bien.
  function fault(o, L = E.links(cur)) {
    if ('v' in o) { const a = E.autonomy(cur).tanks.get(o); return !a.fed ? E.supply(cur).feeds.get(o).length ? '' : 'Aucune usine ne remplit ce réservoir' : a.demand ? '' : 'Ce réservoir ne dessert aucune commune'; }
    if (o.type && E.TYPES[o.type].raw) return L.to.get(o).length ? '' : 'Aucune usine ne traite cette eau';
    if (!o.type && !L.feeds.get(o).length) return 'Aucun captage n’alimente cette usine';
    return E.supply(cur).to.get(o).length ? '' : 'Pas relié à un réservoir';
  }
  const hrs = h => (h >= 72 ? 'plus de 72' : nf(h, h < 3 ? 1 : 0)) + ' h';
  // Commune au bout du réseau de distribution de ce réservoir ?
  const serves = i => { const c = E.components(cur.pipes); return c.has(i) && E.TOWNS.some(t => c.get(t.at) === c.get(i)); };

  // ---------- Carte ----------
  const S = 30, W = S * Math.sqrt(3), LIFT = 6;
  const ctr = i => { const [r, c] = E.rc(i); return [28 + c * W + (r % 2 ? W / 2 : 0), 62 + r * S * 1.5 - E.ALT[i] * LIFT]; };
  const hex = (x, y, k = S) => [[0, -k], [k * .866, -k / 2], [k * .866, k / 2], [0, k], [-k * .866, k / 2], [-k * .866, -k / 2]].map(p => (x + p[0]).toFixed(1) + ',' + (y + p[1]).toFixed(1)).join(' ');
  const FILL = { M: '#17909c', C: '#f6dfa0', P: '#bfd873', G: '#f0c94f', A: '#a5cf86', R: '#3fb7d1', L: '#3fb7d1', W: '#7fb79a', F: '#6fae5b', K: '#d8cfae', N: '#a9a8ae' };
  const SIDE = { C: '#c9a964', P: '#8aa646', G: '#bf9327', A: '#749d59', R: '#2487a0', L: '#2487a0', W: '#558a70', F: '#46803c', K: '#a69a74', N: '#77767f' };
  const TNAME = { M: 'Mer', C: 'Côte', P: 'Plaine', G: 'Grandes cultures', A: 'Plaine alluviale', R: 'Rivière', L: 'Lac de montagne', W: 'Zone humide', F: 'Colline boisée', K: 'Plateau calcaire', N: 'Montagne' };
  const tree = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="3" cy="1" rx="8" ry="3" fill="#0003"/><path d="M-1 0h3v-5h-3z" fill="#6b4a2c"/><circle cy="-10" r="7.5" fill="#3d7f3a"/><path d="M0-17.500a7.500 7.500 0 0 0-5 13 9 9 0 0 1 5-13z" fill="#5da24f"/></g>`;
  const DECO = {
    M: (x, y, n) => n % 3 ? '' : `<path d="M${x - 12} ${y + 2}q4-5 8 0t8 0 8 0" fill="none" stroke="#7fd3d8" stroke-width="2" stroke-linecap="round"/>`,
    F: (x, y, n) => tree(x - 10, y + 4, .95) + tree(x + 9, y + 1, .85) + tree(x + (n % 5) - 2, y + 16, 1),
    P: (x, y, n) => n % 3 === 0 ? tree(x + 9, y + 6, .7) : `<path d="M${x - 9} ${y + 6}l2-5 2 5m9-9l2-5 2 5" stroke="#8aa646" stroke-width="2" fill="none"/>`,
    G: (x, y) => [-15, -7, 1, 9].map((d, k) => `<path d="M${x - 17 + k * 2} ${y + d + 3}q17-6 ${34 - k * 4} 0" stroke="#c98f16" stroke-width="3" fill="none"/>`).join(''),
    A: (x, y) => `<g fill="#83b368"><ellipse cx="${x - 9}" cy="${y + 4}" rx="5" ry="2.500"/><ellipse cx="${x + 8}" cy="${y - 5}" rx="5" ry="2.500"/><ellipse cx="${x + 5}" cy="${y + 12}" rx="4" ry="2"/></g>`,
    W: (x, y) => `<ellipse cx="${x}" cy="${y + 7}" rx="17" ry="7" fill="#3fb7d1"/><path d="M${x - 9} ${y + 7}v-15M${x - 3} ${y + 9}v-19M${x + 6} ${y + 7}v-14" stroke="#3b6b4b" stroke-width="2"/><path d="M${x - 9} ${y - 8}v-5M${x - 3} ${y - 10}v-5M${x + 6} ${y - 7}v-5" stroke="#7a4b25" stroke-width="4" stroke-linecap="round"/>`,
    K: (x, y) => `<path d="M${x - 14} ${y + 8}l6-7 8 1 4 6z" fill="#b5a981"/><path d="M${x - 14} ${y + 8}l6-7 2 7z" fill="#f0e9cf"/><path d="M${x + 4} ${y - 5}l5-5 6 5z" fill="#b5a981"/>`,
    N: (x, y) => `<path d="M${x - 21} ${y + 14}L${x - 2} ${y - 23}l22 37z" fill="#7d7c88"/><path d="M${x - 21} ${y + 14}L${x - 2} ${y - 23}l3 37z" fill="#94939e"/><path d="M${x - 9} ${y - 9}l7-14 9 15-5-2-4 4-3-5z" fill="#fff"/>`,
    R: (x, y) => `<path d="M${x - 13} ${y - 3}q6-5 12 0t12 0M${x - 8} ${y + 9}q5-4 10 0t10 0" stroke="#b5ecf3" stroke-width="2" fill="none" stroke-linecap="round"/>`,
    C: (x, y, n) => n % 2 ? `<path d="M${x + 6} ${y + 9}q-1-9 2-15" stroke="#8a5a2b" stroke-width="2.500" fill="none"/><path d="M${x + 8} ${y - 6}q-9-5-12 2 7-3 12-2 6-6 12 1-7-3-12-1" fill="#3d7f3a"/>` : ''
  };
  DECO.L = DECO.R;
  const house = (x, y, k, roof) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-7 0h14v-9h-14z" fill="#fff8e8"/><path d="M0 0h7v-9h-7z" fill="#e4d8bd"/><path d="M-9-8l9-8 9 8z" fill="${roof}"/><path d="M-4 0v-5h3v5z" fill="#12333a"/></g>`;
  function townArt(t, x, y) {
    if (t.id === 'valforge') return `<path d="M${x - 18} ${y + 8}v-15l9 6v-6l9 6v-6l9 6v9z" fill="#8f2c18"/><path d="M${x + 11} ${y + 8}v-28h7v28z" fill="#6b2212"/><path d="M${x + 14} ${y - 22}q-6-6 1-10t-1-9" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".85"/>`;
    const n = t.need > 25 ? [[-14, 2, 1], [13, 1, 1], [-4, -5, 1.200], [6, 10, 1.100], [-10, 13, .95]] : t.need > 9 ? [[-9, 4, 1], [9, 3, .95], [0, 12, 1.050]] : [[-5, 3, .95], [7, 9, .85]];
    let s = n.map(([a, b, k], j) => house(x + a, y + b, k, j % 2 ? '#d9583b' : '#b93419')).join('');
    if (t.need > 25) s = `<path d="M${x - 2} ${y - 8}v-20l5-9 5 9v20z" fill="#fff8e8"/><path d="M${x - 3} ${y - 27}l6-13 6 13z" fill="#0a5a66"/>` + s;
    if (t.id === 'sablon') s += `<path d="M${x - 25} ${y - 2}h13l-3 5h-7z" fill="#8a5a2b"/><path d="M${x - 19} ${y - 3}v-15l9 12z" fill="#fff"/>`;
    return s;
  }
  function srcArt(s, x, y, on, why = '!') {
    const ring = s.acts && s.acts.length ? `<ellipse cx="${x}" cy="${y + 5}" rx="23" ry="16" fill="none" stroke="#1d7a4c" stroke-width="3" stroke-dasharray="5 4"/>` : '';
    const b = '#fffaf0', d = '#063d47';
    const art = {
      nappe: `<path d="M${x - 9} ${y + 11}l5-31h8l5 31" fill="none" stroke="${d}" stroke-width="3"/><path d="M${x - 7} ${y}h14M${x - 5} ${y - 10}h10" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y + 6}h26v8h-26z" fill="${b}" stroke="${d}" stroke-width="2"/>`,
      alluviale: `<path d="M${x - 12} ${y - 4}v13a12 5 0 0 0 24 0v-13" fill="${b}" stroke="${d}" stroke-width="2"/><ellipse cx="${x}" cy="${y - 4}" rx="12" ry="5" fill="#3fb7d1" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y - 13}l13-9 13 9z" fill="#b93419"/><path d="M${x - 10} ${y - 13}v9M${x + 10} ${y - 13}v9" stroke="${d}" stroke-width="2"/>`,
      surface: `<path d="M${x - 14} ${y + 10}v-20h28v20z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 17} ${y - 10}l17-10 17 10z" fill="#0a5a66"/><path d="M${x - 8} ${y + 10}a8 8 0 0 1 16 0z" fill="#3fb7d1" stroke="${d}" stroke-width="2"/>`,
      dessalement: `<path d="M${x - 17} ${y + 10}v-13h34v13z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 15} ${y - 3}a6 9 0 0 1 12 0zM${x + 2} ${y - 3}a6 9 0 0 1 12 0z" fill="#8fe0e6" stroke="${d}" stroke-width="2"/><path d="M${x - 12} ${y + 4}h24" stroke="#ff6a4d" stroke-width="3"/>`,
      achat: `<path d="M${x - 16} ${y + 10}v-16h32v16z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 11} ${y + 2}h20m-6-6 6 6-6 6" stroke="#b93419" stroke-width="4" fill="none"/>`
    }[s.type];
    return ring + art + (on ? '' : flag(x, y, why));
  }
  const plantArt = (p, x, y, why) => { const b = '#fffaf0', d = '#063d47'; return `<path d="M${x - 17} ${y + 12}v-18l11 6v-6l11 6v-6l12 6v12z" fill="${b}" stroke="${d}" stroke-width="2" stroke-linejoin="round"/><path d="M${x + 9} ${y - 4}v-15h7v19z" fill="#0f7f8c" stroke="${d}" stroke-width="2"/>${E.PLANTS[p.f].steps.map((_, n) => `<path d="M${x - 14 + n * 5} ${y + 5}h3v4h-3z" fill="#0f7f8c"/>`).join('')}` + flag(x, y, why); };
  const flag = (x, y, why) => why ? `<rect x="${x + 13 - why.length * 4}" y="${y - 23}" width="${why.length * 8 + 8}" height="17" rx="8.500" fill="${why === '!' ? '#b93419' : '#063d47'}" stroke="#fff" stroke-width="2"/><text x="${x + 17}" y="${y - 10}" font-size="12" fill="#fff">${why}</text>` : '';
  // Pastille de qualité : la même lettre et la même couleur partout, de A (excellente) à E (mauvaise).
  const QC = { A: '#1d7a4c', B: '#4f7d1f', C: '#a35c00', D: '#c2410c', E: '#9b1c1c' };
  const qdot = (q, x, y) => { const g = E.grade(q); return `<circle cx="${x}" cy="${y}" r="9" fill="${QC[g]}" stroke="#fff" stroke-width="2"/><text x="${x}" y="${y + 4.5}" font-size="12.5" fill="#fff">${g}</text>`; };
  const qtag = q => { if (q === null || q === undefined) return '<span class="q none">?</span>'; const g = E.grade(q); return `<span class="q" style="background:${QC[g]}">${g}</span>`; };
  const resArt = (x, y) => `<path d="M${x - 7} ${y - 6}v18M${x + 7} ${y - 6}v18M${x - 7} ${y + 5}h14" stroke="#063d47" stroke-width="3"/><path d="M${x - 13} ${y - 18}h26v9a13 5 0 0 1-26 0z" fill="#fffaf0" stroke="#063d47" stroke-width="2"/><path d="M${x - 12} ${y - 14}h24v4a12 4 0 0 1-24 0z" fill="#3fb7d1"/><path d="M${x - 15} ${y - 17}l15-9 15 9z" fill="#b93419"/>`;

  const wet = i => 'RLM'.includes(E.TERRAIN[i]);
  const order = [...E.TERRAIN].map((_, i) => i);
  let ground = '';
  function drawGround() {
    ground = order.map(i => {
      const [x, y] = ctr(i), T = E.TERRAIN[i], h = E.ALT[i] * LIFT;
      if (T === 'M') return `<g data-i="${i}" class="hx"><polygon class="top" points="${hex(x, y)}" fill="#0f7f8c"/>${DECO.M(x, y, i * 7)}</g>`;
      const d = S * .866, side = `<path d="M${x - d} ${y + S / 2}L${x} ${y + S}L${x + d} ${y + S / 2}v${h + 5}L${x} ${y + S + h + 5}L${x - d} ${y + S / 2 + h + 5}z" fill="${SIDE[T]}"/><path d="M${x} ${y + S}L${x + d} ${y + S / 2}v${h + 5}L${x} ${y + S + h + 5}z" fill="#0002"/>`;
      return `<g data-i="${i}" class="hx">${side}<polygon class="top" points="${hex(x, y)}" fill="${FILL[T]}" stroke="${SIDE[T]}" stroke-width="1"/>${E.townAt[i] ? '' : (DECO[T] ? DECO[T](x, y, i * 7) : '')}</g>`;
    }).join('');
  }
  const line = (p, off = 0) => 'M' + p.map(i => ctr(i).map(v => (v + off).toFixed(1)).join(' ')).join('L');

  const wet0 = i => E.TERRAIN[i] === 'M';
  function targets() {
    if (!canPlay()) return [];
    if (tool === 'src') return order.filter(i => E.siteOk(kind, i) && !srcAt(i) && !tankAt(i) && (!plantAt(i) || E.TYPES[kind].raw)).map(i => [i, E.grade(E.newWater(cur, kind, i))]);
    if (tool === 'plant') { const near = cur.sources.filter(s => E.TYPES[s.type].raw).map(s => s.at), net = E.components(cur.pipes); return order.filter(i => E.plantOk(i) && !tankAt(i) && !plantAt(i) && (!srcAt(i) || isRaw(i)) && (net.has(i) || near.some(n => E.dist(n, i) <= 2))).map(i => [i, isRaw(i) ? 'sur place' : '']); }
    if (tool === 'res') return order.filter(i => !wet(i) && !E.townAt[i] && !srcAt(i) && !plantAt(i) && !tankAt(i)).map(i => { const g = E.onNetwork(cur, i) ? tankGain(i).mean : 0; return [i, g > .5 ? '+' + nf(g, 0) + ' h' : '']; });
    if (tool === 'prot') return cur.sources.filter(s => isRaw(s.at)).map(s => [s.at, '']);
    if (tool === 'pipe') {
      return order.filter(i => i !== from && !wet0(i) && (from === null ? layers(i).length : between(from, i) !== undefined)).map(i => [i, '']);
    }
    return [];
  }
  function drawMap() {
    const ev = E.evaluate(cur), flow = ev.summer, L = E.links(cur), auto = ev.auto;
    let s = ground;
    const edges = [...[...cur.raw].map(x => [...x, 'b']), ...[...cur.trt].map(x => [...x, 't']), ...[...cur.pipes].map(x => [...x, ''])].map(([k, d, b]) => { const e = k.split('-').map(Number), q = flow.load.get(b + k) || 0; return { b, p: line(e, b === 'b' && (cur.pipes.has(k) || cur.trt.has(k)) ? 7 : b === 't' && cur.pipes.has(k) ? -7 : 0), w: [0, 4, 7, 10, 14][d], full: q >= E.SIZES[d].cap * .97, on: q > .01 }; });
    s += `<g fill="none" stroke-linecap="round" style="pointer-events:none">${edges.map(e => `<path d="${e.p}" stroke="#063d47" stroke-width="${e.w + 5}"/>`).join('')}${edges.map(e => `<path d="${e.p}" stroke="${e.full ? '#ff6a4d' : e.b === 'b' ? '#c9b46a' : e.b ? '#c3b1f5' : '#8fe0e6'}" stroke-width="${e.w}"/>`).join('')}<path class="flow" d="${edges.filter(e => e.on).map(e => e.p).join('')}" stroke="#0a5a66" stroke-width="2.500"/></g>`;
    opts.forEach((o, k) => { if (k !== pickRoute) s += `<path d="${line(o.path)}" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="2 8" stroke-linecap="round" style="pointer-events:none"/>`; });
    if (opts[pickRoute]) s += `<path d="${line(opts[pickRoute].path)}" fill="none" stroke="#b93419" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"/><path d="${line(opts[pickRoute].path)}" fill="none" stroke="#ffd45c" stroke-width="4" stroke-dasharray="8 7" style="pointer-events:none"/>`;
    s += '<g style="pointer-events:none">' + [...cur.tanks.map(t => [t.at, () => resArt(...ctr(t.at))]), ...cur.sources.map(o => [o.at, () => { const [x0, y] = ctr(o.at), x = plantAt(o.at) ? x0 - 13 : x0, why = o.ready > cur.year ? 'an ' + (o.ready + 1) : fault(o, L) ? '!' : ''; return srcArt(o, x, y, !why, why) + (isRaw(o.at) ? qdot(o.w, x - 15, y - 13) : ''); }]),
      ...cur.plants.map(p => [p.at + .5, () => { const [x0, y] = ctr(p.at), x = srcAt(p.at) ? x0 + 13 : x0, q = E.outflow(cur, p, L); return plantArt(p, x, y, p.ready > cur.year ? 'an ' + (p.ready + 1) : fault(p, L) ? '!' : '') + (q === null ? '' : qdot(q, x - 15, y - 13)); }]), ...E.TOWNS.map(t => [t.at, () => townArt(t, ...ctr(t.at))])]
      .sort((a, b) => a[0] - b[0]).map(x => x[1]()).join('') + '</g>';
    if (tool !== 'pipe' || to === null) s += targets().map(([i, l]) => {
      const [x, y] = ctr(i); const nm = E.townAt[i] ? E.townAt[i].name : TNAME[E.TERRAIN[i]];
      return `<g class="pick${tool === 'res' && !l ? ' dim' : ''}" data-i="${i}" tabindex="0" role="button" aria-label="${nm}, altitude ${E.ALT[i] * 60} m${tool === 'src' ? ', qualité ' + l : ''}"><polygon points="${hex(x, y, S - 3)}"/>${l ? `<text x="${x}" y="${y + 6}" font-size="${l.length > 6 ? 10.5 : l.length > 1 ? 13 : 20}" fill="#063d47">${l}</text>` : ''}</g>`;
    }).join('');
    if (!tool) for (const o of ducts(ev)) {   // le milieu de chaque conduite se touche ; les cases gardent leur centre
      if (o.keys.includes(duct)) s += `<path d="${line(o.p, o.b === 1 && o.keys.some(k => cur.pipes.has(k.slice(1)) || cur.trt.has(k.slice(1))) ? 7 : o.b === 2 && o.keys.some(k => cur.pipes.has(k.slice(1))) ? -7 : 0)}" fill="none" stroke="#b93419" stroke-width="4" stroke-dasharray="7 6" style="pointer-events:none"/>`;
      s += o.keys.map(k => { const [a, z] = k.replace(/^[bt]/, '').split('-').map(n => ctr(+n)), off = o.b === 1 && (cur.pipes.has(k.slice(1)) || cur.trt.has(k.slice(1))) ? 7 : o.b === 2 && cur.pipes.has(k.slice(1)) ? -7 : 0, at = t => [0, 1].map(n => (a[n] + (z[n] - a[n]) * t + off).toFixed(1)).join(' ');
        return `<path class="duct" data-duct="${k}" d="M${at(.27)}L${at(.73)}"><title>${E.SIZES[o.d].name} : ${nf(o.q, 0)} sur ${nf(o.cap, 0)} m³/jour l’été</title></path>`; }).join('');
    }
    if (sel !== null) s += `<polygon points="${hex(...ctr(sel), S - 1)}" fill="none" stroke="#b93419" stroke-width="4" style="pointer-events:none"/>`;
    s += E.TOWNS.map(t => {
      const [x, y] = ctr(t.at), v = ev.served[t.id], w = t.name.length * 7.3 + 48;
      const c = v > .995 ? '#1d7a4c' : v > 0 ? '#a35c00' : '#b93419', yy = y + 21;
      const cx = Math.max(w / 2 + 2, Math.min(718 - w / 2, x));
      return `<g style="pointer-events:none"><rect x="${cx - w / 2}" y="${yy}" width="${w}" height="18" rx="9" fill="#fffaf0" stroke="#063d47" stroke-width="1"/><text x="${cx - 16}" y="${yy + 13.5}" font-size="12.5" fill="#12333a">${t.name}</text><rect x="${cx + w / 2 - 35}" y="${yy + 1}" width="34" height="16" rx="8" fill="${c}"/><text x="${cx + w / 2 - 18}" y="${yy + 13}" font-size="11.5" fill="#fff">${Math.round(v * 100)}%</text>${ev.winter.tap[t.id] ? qdot(ev.winter.tap[t.id], cx - w / 2 - 6, yy + 9) : ''}</g>`;
    }).join('');
    s += `<g style="pointer-events:none">${cur.tanks.map(t => { const [x, y] = ctr(t.at); return flag(x, y - 4, fault(t) ? '!' : nf(auto.tanks.get(t).hours, 0) + ' h'); }).join('')}</g>`;   // les heures restent lisibles par-dessus les noms
    $('#map').innerHTML = s;
  }

  // ---------- Panneaux ----------
  const TOOLS = [['src', 'Captage', 'eau brute'], ['plant', 'Usine', 'eau potable'], ['pipe', 'Conduite', 'au mètre'], ['res', 'Réservoir', 'dès 450 k€'], ['prot', 'Protéger', 'le captage'], ['leak', 'Fuites', '140 k€']];
  const seg = (attr, all, on, dis = '') => `<div class="seg" style="grid-template-columns:repeat(${Object.keys(all).length},minmax(0,1fr))">${Object.entries(all).map(([k, t]) => `<button data-${attr}="${k}" aria-pressed="${String(on) === k}"${dis}>${t.name}</button>`).join('')}</div>`;
  // Diamètres, chacun avec ce qu'il laisse passer.
  const sizes = (attr, on, min = 1) => seg(attr, Object.fromEntries(Object.entries(E.SIZES).filter(([d]) => +d >= min).map(([d, S]) => [d, { name: `${S.name}<small>${nf(S.cap, 0)} m³/j</small>` }])), on);
  const meter = (v, m) => `<div class="bar"><i style="width:${Math.min(100, m ? v / m * 100 : 0)}%;background:${m && v / m > .97 ? '#e2563a' : '#0f7f8c'}"></i></div>`;
  // Réglage d'un débit, par pas de 250 et de 1 000 m³/jour.
  const stepper = (key, v, lo, hi) => `<div class="step cap" role="group" aria-label="Débit">${[-1000, -250].map(d => `<button data-cap="${key}" data-by="${d}"${v <= lo ? ' disabled' : ''}>−${nf(-d, 0)}</button>`).join('')}<b class="big">${nf(v, 0)}<small> m³/jour</small></b>${[250, 1000].map(d => `<button data-cap="${key}" data-by="${d}"${v >= hi ? ' disabled' : ''}>+${nf(d, 0)}</button>`).join('')}</div>`;
  const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const passes = q => q !== null && E.classOf(q) >= E.limit(cur) - 1e-9;
  // Fiche d'analyse : cinq polluants, leur limite légale au robinet et, pour un captage, où ils vont en cinq ans.
  const val = (k, v) => { const P = E.PARAMS[k]; return v > 0 && v < 10 ** -P.dec ? '< ' + nf(10 ** -P.dec, 3) : nf(v, P.dec); };
  const later = (s, n = 5, acts = s.acts) => { let w = s.w; for (let i = 0; i < n; i++) w = E.age({ ...s, acts }, w, { bio: cur.bio, staff: cur.staff.qualite }); return w; };
  // Trois visages : sous la limite, au-dessus, très au-dessus. Les chiffres restent disponibles, repliés.
  const mood = (k, w) => { const c = k === 'b' ? w.b < 1 ? 5 : Math.min(3, E.paramClass(k, w.b)) : E.paramClass(k, w[k], w.out); return c >= E.limit(cur) - 1e-9 ? 0 : c >= 2.5 ? 1 : 2; };
  const FACE = [['#1d7a4c', 'M10 19q6 6 12 0', 'Faible'], ['#c77700', 'M10.500 21h11', 'Élevé'], ['#b3261e', 'M10 23q6-7 12 0', 'Critique']];
  const face = (m, title = FACE[m][2]) => `<svg class="face" viewBox="0 0 32 32" role="img" aria-label="${title}"><title>${title}</title><circle cx="16" cy="16" r="15" fill="${FACE[m][0]}"/><circle cx="11" cy="12.500" r="2.200" fill="#fff"/><circle cx="21" cy="12.500" r="2.200" fill="#fff"/><path d="${FACE[m][1]}" fill="none" stroke="#fff" stroke-width="2.800" stroke-linecap="round"/></svg>`;
  const PIC = {
    n: '<path d="M9 28V12h14v16z" fill="#c98f16"/><path d="M9 12l3-5h8l3 5z" fill="#8a5a2b"/><path d="M16 25v-7m0 3q-4 0-4-4 4 0 4 4zm0-1q4 0 4-4-4 0-4 4z" stroke="#fff" stroke-width="1.500" fill="#fff"/>',
    p: '<ellipse cx="16" cy="19" rx="7" ry="9" fill="#7a4fd0"/><circle cx="16" cy="9" r="4" fill="#4b2c91"/><path d="M16 12v16M9 16l-5-3m5 7H3m6 4-5 3M23 16l5-3m-5 7h6m-6 4 5 3" stroke="#4b2c91" stroke-width="2"/>',
    f: '<path d="M13 4h6v8l8 14a2 2 0 0 1-2 3H7a2 2 0 0 1-2-3l8-14z" fill="#d6e9ee" stroke="#0a5a66" stroke-width="2"/><path d="M9.500 20h13l4 7H5.500z" fill="#d6409f"/>',
    t: '<path d="M3 24q2-7 8-6 3-8 10-4 8 1 8 10z" fill="#8a5a2b"/><path d="M8 24q2-3 5-3m4 1q3-4 7-2" stroke="#c49a6c" stroke-width="2" fill="none"/>',
    b: '<circle cx="16" cy="16" r="8" fill="#3f9a4a"/><path d="M16 8V3m0 26v-5M8 16H3m26 0h-5M10 10 7 7m18 18-3-3M22 10l3-3M7 25l3-3" stroke="#3f9a4a" stroke-width="3" stroke-linecap="round"/><circle cx="13" cy="15" r="1.800" fill="#fff"/><circle cx="19" cy="17" r="1.800" fill="#fff"/>'
  };
  const pic = k => `<svg class="pic" viewBox="0 0 32 32" aria-hidden="true">${PIC[k]}</svg>`;
  const figures = cols => `<details class="fig"><summary>Voir les chiffres</summary><table><thead><tr><th></th>${cols.map(c => `<th>${c[0]}</th>`).join('')}<th>Limite</th></tr></thead><tbody>${Object.entries(E.PARAMS).map(([k, P]) => `<tr><td>${P.name}</td>${cols.map(c => `<td>${val(k, c[1][k])}</td>`).join('')}<td>${nf(P.max, 2)} ${P.unit}</td></tr>`).join('')}</tbody></table></details>`;
  const rows = (f, sub) => `<ul class="kid">${Object.entries(E.PARAMS).map(([k, P]) => `<li>${pic(k)}<b>${P.name}${sub ? `<small>${sub(k)}</small>` : ''}</b>${f(k)}</li>`).join('')}</ul>`;
  const word = (k, w) => FACE[mood(k, w)][2];
  const duo = (k, a, b, A, B) => `<span class="flowio">${face(mood(k, a), A + ' : ' + word(k, a))}<i>→</i>${face(mood(k, b), B + ' : ' + word(k, b))}</span>`;
  const legend = `<p class="legend">${['sous la limite', 'au-dessus', 'très au-dessus'].map((t, m) => `<span>${face(m)}${t}</span>`).join('')}</p>`;
  const sheet = (w, next) => (next ? '<div class="io"><p><b>Aujourd’hui</b></p><i>→</i><p><b>Dans 5 ans</b></p></div>' : '') + rows(k => next ? duo(k, w, next, 'Aujourd’hui', 'Dans 5 ans') : `<span>${face(mood(k, w))}${word(k, w)}</span>`) + (next ? legend + nitro(w, next) : '') + figures([['Mesure', w], ...(next ? [['Dans 5 ans', next]] : [])]);
  const cutText = v => v < .001 ? '−99,9 %' : '−' + nf((1 - v) * 100, 0) + ' %', low = P => P.name === 'PFAS' ? P.name : P.name.toLowerCase();
  // Les nitrates ne se traitent pas : on prévient dès que la limite approche.
  const nitro = (w, next) => mood('n', next) ? `<p class="warn">Nitrates ${mood('n', w) ? 'au-dessus de la limite' : 'au-dessus de la limite d’ici 5 ans'}. Aucun traitement ne les retire : protégez le captage ou mélangez les eaux.</p>` : '';
  // Une usine : l'eau qui entre, l'eau qui sort, et quelles étapes agissent sur chaque polluant.
  const inout = (q, f) => {
    if (!q) return ''; const o = E.treat(q, f), S = E.PLANTS[f].steps, bad = Object.entries(E.PARAMS).filter(([k]) => mood(k, o)).map(([, P]) => low(P));
    return `<div class="io"><p><b>Entrée</b>${qtag(q)}</p><i>→</i><p><b>Sortie</b>${qtag(o)}</p></div>` + rows(k => duo(k, q, o, 'Entrée', 'Sortie'), k => { const by = S.filter(x => k in x.keep); return by.length ? `${cutText(o[k] / (q[k] || 1))} : ${by.map(x => x.short.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())).join(', ')}` : 'non traité'; }) + legend
      + (bad.length ? `<p class="warn">Eau non conforme : ${bad.join(', ')}.${S.some(x => x.id === 32) && !(f & 4) && o.b >= 1 && o.t > 1 ? ' L’eau est trop trouble pour les UV.' : ''}${mood('n', o) ? ' Aucun traitement ne retire les nitrates : protégez le captage, ou mélangez avec une eau moins chargée.' : ''}</p>` : '<p class="ok">Eau conforme à la sortie.</p>') + figures([['Entrée', q], ['Sortie', o]]);
  };
  // Choix des étapes. from : étapes déjà en place, qu'on ne retire pas.
  function stages(attr, f, cap, q, from = 0) {
    const best = q ? E.plantFor(cur, q, from) : 0;
    return `<div class="stages">${E.STAGES.filter(T => !(from & T.id)).map(T => { const n = E.STAGES.indexOf(T), on = !!(f & T.id);
      return `<button class="stage" data-${attr}="${T.id}" aria-pressed="${on}"><b><i>${on ? '✓' : n + 1}</i>${T.name}</b><em>${eur(T.base + T.per * cap)}</em>
        <span class="acts">${Object.entries(T.keep).map(([k, v]) => `<span>${pic(k)}${E.PARAMS[k].name} <b>${cutText(v)}</b></span>`).join('')}</span>
        <span>${T.why}</span>${best & T.id && !on ? '<span class="tip">Conseillé pour cette eau</span>' : ''}</button>`; }).join('')}</div>${best && best !== f && !passes(E.treat(q, f)) ? `<button data-${attr}all="${best}">Appliquer la filière conseillée</button>` : ''}`;
  }
  const PRESS = { crop: 'Cultures', indus: 'Industrie', town: 'Villes', nature: 'Forêts et zones humides' };
  const around = (type, i) => { const P = E.pressures(type, i); return `<div class="press">${Object.entries(PRESS).map(([k, n]) => `<div><small>${n}</small><div class="bar"><i style="width:${Math.round(P[k] * 100)}%;background:${k === 'nature' ? '#3f9a4a' : '#c2410c'}"></i></div></div>`).join('')}</div>`; };
  const measures = s => `<div class="opts">${Object.entries(E.MEASURES).map(([m, M]) => { const on = s.acts.includes(M.key), a = { t: 'prot', at: s.at, m: +m }, v = on ? {} : E.check(cur, a), g = later(s, 5, [...s.acts, M.key]), w5 = later(s), less = Object.entries(E.PARAMS).filter(([k]) => g[k] < w5[k] * .93).sort((a, b) => g[a[0]] / w5[a[0]] - g[b[0]] / w5[b[0]]).slice(0, 3); return opt(on ? '' : `data-do='${JSON.stringify(a)}'`, on, M.name, on ? 'en place' : eur(v.cost ?? M.cost), `${M.why} ${M.yr} k€ par an.${on || !less.length ? '' : `<br><b class="up">Effet à 5 ans, à la baisse : ${less.map(([, P]) => low(P)).join(', ')}.</b>`}${v.error ? ` <b class="down">${v.error}</b>` : ''}`, on || v.error ? ' disabled' : ''); }).join('')}</div>`;
  const TYPE_NOTE = {
    nappe: 'Pure et régulière. La nappe est partagée : trop de forages la vident.',
    alluviale: 'Rapide et bon marché. Craint les crues.',
    surface: 'Gros débit, moins d’eau l’été. Il faut au moins une filtration en usine.',
    dessalement: 'Insensible à la météo. Très gourmande en électricité, elle livre une eau déjà traitée.',
    achat: 'Eau déjà traitée, achetée 0,95 €/m³. Le voisin en vend 3 500 m³/jour au plus, et réduit en cas de sécheresse.'
  };
  const opt = (attrs, on, title, right, sub, extra = '') => `<button class="opt" ${attrs} aria-pressed="${on}"${extra}><b>${title}</b><em>${right}</em><span>${sub}</span></button>`;
  function placeName(i) {
    if (E.townAt[i]) return E.townAt[i].name;
    if (plantAt(i)) return isRaw(i) ? 'Usine et captage' : 'Usine';
    const s = cur.sources.find(s => s.at === i); if (s) return E.TYPES[s.type].short;
    return cur.tanks.some(t => t.at === i) ? 'Réservoir' : TNAME[E.TERRAIN[i]];
  }
  const cents = v => Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Autonomie, commune par commune, avec un réservoir de plus sur une case du réseau.
  function tankGain(at, v = tank) {
    const k = { at, v }, now = E.autonomy(cur), then = E.autonomy({ ...cur, tanks: [...cur.tanks, k] }), pop = E.TOWNS.filter(t => then.towns[t.id] > 0);
    return { hours: then.tanks.get(k).hours, towns: pop.map(t => ({ t, from: now.towns[t.id], to: then.towns[t.id] })), mean: pop.reduce((s, t) => s + t.pop * (then.towns[t.id] - now.towns[t.id]), 0) / Math.max(1, pop.reduce((s, t) => s + t.pop, 0)) };
  }
  function drawInspector() {
    const el = $('#inspector'), play = canPlay(); let h = '';
    const go = (a, label) => { const v = E.check(cur, a); return `${v.gross > 0 ? `<p class="small">Coût ${eur(v.gross)}${v.aid ? `, aide de l’Agence de l’eau ${eur(v.aid)}` : E.aidOk(cur) ? '' : '. Aucune aide : il faut un prix d’au moins 1,80 €/m³ et 0,6 % de renouvellement'}.</p>` : ''}${v.error ? `<p class="warn">${v.error}</p>` : `<button class="go" data-do='${JSON.stringify(a)}'>${label} : ${eur(v.cost)}</button>`}`; };
    if (tool === 'src') {
      const T = E.TYPES[kind], cap = caps[kind];
      h = `<h2>Nouvelle ressource</h2><div class="opts">${Object.entries(E.TYPES).map(([k, t]) => opt(`data-kind="${k}"`, k === kind, t.name, 'dès ' + eur(E.srcCost(k, t.min)), k === kind ? `${TYPE_NOTE[k]} ${t.delay ? `En service dans ${t.delay} an${t.delay > 1 ? 's' : ''}` : 'En service cette année'}.` : t.raw ? 'eau brute, à traiter' : 'eau déjà potable')).join('')}</div>`;
      h += `<h3>Débit</h3>${stepper('src', cap, T.min, T.max)}<p class="small">${eur(E.srcCost(kind, cap))}. De ${nf(T.min, 0)} à ${nf(T.max, 0)} m³/jour, à agrandir plus tard si besoin.</p>`;
      if (sel !== null && E.siteOk(kind, sel)) {
        const q = E.newWater(cur, kind, sel), aq = E.aquiferOf({ type: kind, at: sel }), ev = E.evaluate(cur);
        h += `<dl class="facts">${T.raw ? `<dt>Eau brute</dt><dd>${qtag(q)} surtout ${low(E.PARAMS[E.worst(q)])}</dd><dt>Traitement</dt><dd>${E.PLANTS[E.plantFor(cur, q)].name}, au minimum</dd>` : ''}${aq ? `<dt>${E.AQUIFERS[aq].name}</dt><dd class="${ev.draw[aq] + cap > ev.recharge[aq] ? 'down' : ''}">${nf(ev.draw[aq], 0)} m³/jour pompés, ${nf(cap, 0)} de plus ici, recharge ${nf(ev.recharge[aq], 0)}</dd>` : ''}</dl>`;
        if (T.raw) h += `<h3>Analyse de l’eau brute</h3>${sheet(q, later({ type: kind, at: sel, w: q, acts: [] }))}<h3>Autour du captage</h3>${around(kind, sel)}`;
        h += go({ t: 'src', k: kind, at: sel, cap }, 'Construire');
      } else h += `<p>${kind === 'achat' ? 'Le voisin est au sud : choisissez une case surlignée au bord de la carte.' : 'Choisissez une case surlignée. La lettre donne la qualité de l’eau brute, de A (excellente) à E.'}</p>`;
    } else if (tool === 'plant') {
      const near = sel === null ? null : srcAt(sel) || cur.sources.filter(s => isRaw(s.at) && !E.links(cur).to.get(s).length).sort((a, b) => E.dist(a.at, sel) - E.dist(b.at, sel))[0], q = near ? near.w : null, f = pf ?? (q === null ? 32 : E.plantFor(cur, q));
      h = `<h2>Nouvelle usine</h2><p>Elle rend potable l’eau brute des captages. Une grosse usine coûte moins cher au m³, deux usines protègent mieux d’une panne.</p><h3>Capacité</h3>${stepper('plant', pcap, E.PLANT.min, E.PLANT.max)}<h3>Étapes de traitement</h3>${q === null ? '' : `<p class="small">Eau à traiter : ${E.TYPES[near.type].name.toLowerCase()}.</p>`}${stages('pf', f, pcap, q)}<p class="small">Exploitation : ${cents(E.PLANTS[f].op)} €/m³ et ${E.PLANTS[f].fix} k€ par an. ${E.PLANT.delay(f) ? 'En service dans un an' : 'En service cette année'}.</p>`;
      h += sel === null ? '<p>Choisissez une case surlignée : sur un captage (« sur place »), à côté, ou sur le réseau. L’eau traitée partira ensuite vers un réservoir.</p>' : (q === null ? '' : `<h3>Résultat</h3>${inout(q, f)}`) + go({ t: 'plant', at: sel, f, cap: pcap }, 'Construire');
    } else if (tool === 'pipe') {
      h = `<h2>${to !== null ? 'Conduite : ' + NET[raw].toLowerCase() : 'Nouvelle conduite'}</h2>`;
      h += sizes('size', size) + `<p class="small">${E.SIZES[size].ml} € par mètre posé.</p>`;
      if (from === null) h += '<p>Touchez le point de départ. <b>Ocre</b> : eau brute, du captage à l’usine. <b>Violet</b> : eau traitée, de l’usine au réservoir. <b>Bleu</b> : du réservoir aux communes. <b>Corail</b> : saturée.</p>';
      else if (to === null) h += `<p>Départ : <b>${placeName(from)}</b>. ${{ 1: 'C’est de l’eau brute : touchez une usine.', 2: 'Cette eau doit rejoindre un réservoir.', '1,2': 'Touchez un réservoir pour y envoyer l’eau traitée, ou un captage pour amener son eau.', '0,2': 'Touchez une commune, ou l’usine qui le remplira.' }[layers(from)] || 'Touchez l’arrivée.'} Deux points déjà reliés ? Vous pourrez élargir ou créer une boucle.</p>`;
      else {
        h += `<p>De <b>${placeName(from)}</b> à <b>${placeName(to)}</b> :</p>`;
        h += opts.length ? `<div class="opts">${opts.map((o, k) => opt(`data-route="${k}"`, k === pickRoute, o.name, eur(o.cost),
          `${o.why} ${o.km} km de travaux, ${o.climb} m de dénivelé. ${o.river ? 'Franchit la rivière : coupée en cas de crue. ' : ''}${o.wet ? 'Abîme une zone humide. ' : ''}`)).join('')}</div>${go({ t: 'pipe', p: opts[pickRoute].path, d: size, ...(raw ? { b: raw } : {}) }, 'Lancer les travaux')}` : '<p class="warn">Rien à construire à ce diamètre : choisissez plus gros.</p>';
      }
    } else if (tool === 'res') {
      const on = sel !== null && E.onNetwork(cur, sel), M = E.TOWNS[0];
      h = `<h2>Nouveau réservoir</h2><p>Passage obligé entre l’usine et les communes. Son autonomie dépend de ce que boivent ses abonnés : plus il en dessert, moins il tient.</p><div class="opts">${Object.entries(E.TANKS).map(([v, T]) => opt(`data-tank="${v}"`, tank === +v, T.name, eur(T.cost), on && tankGain(sel, +v).hours ? `${hrs(tankGain(sel, +v).hours)} pour les communes qu’il desservirait` : `${hrs(T.vol * 24 / E.need(M, cur))} s’il alimentait seulement ${M.name}`)).join('')}</div>`;
      if (sel === null) h += `<p>Choisissez une case. Sur le réseau bleu, la carte affiche les heures gagnées en moyenne. Ailleurs, il faudra le relier à une usine et à une commune.</p><p class="small">Placez-le haut : sans électricité, il ne sert que les communes situées plus bas, à 60 m près.</p>`;
      else {
        const g = on ? tankGain(sel) : null, high = E.TOWNS.filter(t => E.ALT[sel] + 1 >= E.ALT[t.at]).length;
        h += `<dl class="facts"><dt>Altitude</dt><dd>${E.ALT[sel] * 60} m, domine ${high} commune${high > 1 ? 's' : ''} sur 8</dd>${g ? g.towns.map(x => `<dt>${x.t.name}</dt><dd>${hrs(x.from)} → ${hrs(x.to)}</dd>`).join('') : ''}</dl>${on ? '' : '<p class="small">Hors réseau : il restera à poser les conduites.</p>'}` + go({ t: 'res', at: sel, v: tank }, 'Construire');
      }
    } else if (tool === 'prot') {
      const s = sel === null ? null : srcAt(sel);
      h = `<h2>Protéger un captage</h2><p>Agir sur le terrain plutôt que traiter en usine. Ces actions ne prennent pas de chantier.</p>` + (s ? `<h3>${E.TYPES[s.type].short} ${qtag(s.w)}</h3>${around(s.type, s.at)}${measures(s)}` : '<p>Touchez un de vos captages.</p>');
    } else if (tool === 'leak') {
      h = `<h2>Chasse aux fuites</h2><p>Rendement actuel : <b>${nf(cur.rend)} %</b>, pour environ 80 % en moyenne en France. Une campagne regagne 1,8 point, jusqu’à 90 %.</p>${go({ t: 'leak' }, 'Lancer la campagne')}`;
    } else if (duct) {
      const o = ducts(E.evaluate(cur)).find(x => x.keys.includes(duct)), S = E.SIZES[o.d], left = Math.max(0, o.cap - o.q);
      h = `<h2>Conduite ${S.name}</h2><p>${NET[o.b]}, de <b>${placeName(o.p[0])}</b> à <b>${placeName(o.p.at(-1))}</b>.</p><dl class="facts"><dt>Capacité</dt><dd>${nf(o.cap, 0)} m³/jour</dd><dt>En été</dt><dd class="${isFull(o) ? 'down' : ''}">${nf(o.q, 0)} m³/jour, ${pct(o.q / o.cap)}</dd><dt>Hors été</dt><dd>${nf(o.w, 0)} m³/jour, ${pct(o.w / o.cap)}</dd><dt>Marge l’été</dt><dd>${nf(left, 0)} m³/jour</dd><dt>Longueur</dt><dd>${nf((o.p.length - 1) * E.KM)} km</dd></dl>${meter(o.q, o.cap)}`;
      h += isFull(o) ? '<p class="warn">Conduite saturée l’été : elle bloque l’eau en aval. Élargissez-la ou créez une boucle.</p>' : o.q < 1 ? '<p class="small">Aucune eau ne passe ici pour l’instant.</p>' : '';
      if (play && o.d < 4) { const d = Math.max(o.d + 1, up && up.duct || 0); h += `<h3>Élargir</h3>${sizes('wide', d, o.d + 1)}${go({ t: 'pipe', p: o.p, d, ...(o.b ? { b: o.b } : {}) }, 'Élargir')}`; }
    } else if (sel !== null) {
      const i = sel, t = E.townAt[i], s = srcAt(i), p = plantAt(i), v = tankAt(i), ev = E.evaluate(cur), comp = E.components(cur.pipes), L = E.links(cur);
      h = `<h2>${placeName(i)}</h2><dl class="facts">`;
      if (t) h += `<dt>Type</dt><dd>${t.kind}, ${nf(t.pop)} habitants</dd><dt>Besoin</dt><dd>${nf(E.need(t, cur), 0)} m³/jour, ${nf(E.need(t, cur) * t.ete, 0)} l’été</dd><dt>Servie</dt><dd>${pct(ev.winter.served[t.id])} l’hiver, ${pct(ev.summer.served[t.id])} l’été</dd><dt>Eau du robinet</dt><dd>${ev.winter.tap[t.id] ? qtag(ev.winter.tap[t.id]) : 'aucune'}</dd><dt>Réservoirs</dt><dd class="${ev.auto.towns[t.id] < 8 ? 'down' : ''}">${ev.auto.towns[t.id] ? hrs(ev.auto.towns[t.id]) + ' d’autonomie' : 'aucune réserve'}</dd><dt>Prix toléré</dt><dd>${cents(t.max)} €/m³</dd><dt>Adhésion</dt><dd>${Math.round(cur.mood[t.id])}${cur.gone[t.id] > cur.year ? `, a quitté le syndicat jusqu’à l’an ${cur.gone[t.id] + 1}` : ''}</dd>`;
      if (v) { const a = ev.auto.tanks.get(v); h += `<dt>Volume</dt><dd>${E.TANKS[v.v].name}</dd><dt>Dessert</dt><dd>${a.towns.map(tn).join(', ') || 'aucune commune'}</dd><dt>Consommation</dt><dd>${nf(a.demand, 0)} m³/jour</dd><dt>Autonomie</dt><dd class="${a.hours < 8 ? 'down' : ''}">${a.demand ? hrs(a.hours) : '–'}</dd><dt>Rempli par</dt><dd>${a.from.map(o => o.type ? E.TYPES[o.type].short.toLowerCase() : 'usine (' + E.PLANTS[o.f].name + ')').join(', ') || (a.fed ? 'le réseau' : 'rien')}</dd>`; }
      h += `<dt>Terrain</dt><dd>${TNAME[E.TERRAIN[i]]}, ${E.ALT[i] * 60} m</dd></dl>`;
      if (t && ev.winter.tap[t.id]) h += `<h3>Eau au robinet</h3>${sheet(ev.winter.tap[t.id])}`;
      if (v) {
        const f = fault(v), S = E.supply(cur).feeds.get(v);
        if (f) h += `<p class="warn">${f}.</p>`;
        if (play && !S.length && !ev.auto.tanks.get(v).fed) h += '<button class="go" data-tolink="fill">Amener l’eau d’une usine</button>';
        if (play && !serves(i)) h += '<button class="go" data-pipe>Raccorder aux communes</button>';
      }
      const late = o => o.ready > cur.year ? `En chantier, prêt l’an ${o.ready + 1}` : '', warn = o => { const w = late(o) ? '' : fault(o, L); return w ? `<p class="warn">${w}.</p>` : ''; };
      if (s) {
        const T = E.TYPES[s.type], to = L.to.get(s), u = up && up.at === i ? up : null, cap = clampN(u && u.src || s.cap + 1000, Math.min(T.max, s.cap + E.STEP), T.max);
        h += `${p ? `<h3>${T.name}</h3>` : ''}<dl class="facts">${T.raw ? `<dt>Eau brute</dt><dd>${qtag(s.w)} surtout ${low(E.PARAMS[E.worst(s.w)])}</dd>` : '<dt>Eau livrée</dt><dd>' + qtag(5) + ' déjà potable</dd>'}<dt>Débit installé</dt><dd>${nf(s.cap, 0)} m³/jour${s.old ? ', −5 % par an' : ''}</dd><dt>En été</dt><dd>${late(s) || `${nf(ev.summer.used.get(s) || 0, 0)} utilisés sur ${nf(E.capacity(cur, s, { summer: true }), 0)}`}</dd></dl>${warn(s)}`;
        if (play) {
          if (T.raw && !to.length) h += `<div class="row">${cur.plants.length ? '<button class="go" data-tolink="raw">Amener à l’usine la plus proche</button>' : ''}<button data-mkplant>Construire une usine</button></div>`;
          if (!T.raw && !E.supply(cur).to.get(s).length) h += '<button class="go" data-tolink="tank">Amener l’eau à un réservoir</button>';
        }
        if (T.raw) h += `<h3>Analyse de l’eau brute</h3>${sheet(s.w, later(s))}<h3>Autour du captage</h3>${around(s.type, i)}${s.type === 'surface' ? `<p class="small">Tous vos pompages prennent ${pct([...ev.summer.vol].filter(([o]) => o.type === 'surface').reduce((a, [, q]) => a + q, 0) / E.RIVER_LOW)} du débit d’été de la rivière.</p>` : ''}${s.acts.length ? `<p class="small">En place : ${s.acts.map(k => Object.values(E.MEASURES).find(m => m.key === k).name.toLowerCase()).join(', ')}.</p>` : ''}`;
        if (play) {
          if (T.raw && s.acts.length < 4) h += '<button data-tool="prot">Protéger ce captage</button>';
          if (s.cap < T.max) h += `<h3>Agrandir</h3>${stepper('src+', cap, s.cap + E.STEP, T.max)}${go({ t: 'ext', at: i, cap }, 'Agrandir')}`;
        }
      }
      if (p) {
        const q = E.inflow(cur, p, L), u = up && up.at === i ? up : null, cap = clampN(u && u.plant || p.cap, p.cap, E.PLANT.max), f = p.f | (u && u.f || 0), flow = ev.summer.plants.get(p) || 0;
        h += `${s ? '<h3>Usine</h3>' : ''}${inout(q, p.f)}<dl class="facts"><dt>Traitement</dt><dd>${E.PLANTS[p.f].name}</dd><dt>Capacité</dt><dd>${nf(p.cap, 0)} m³/jour</dd><dt>En été</dt><dd class="${flow > p.cap * .97 ? 'down' : ''}">${late(p) || `${nf(flow, 0)} produits${flow > p.cap * .97 ? ', à saturation' : ''}`}</dd>${L.feeds.get(p).length ? `<dt>Captages</dt><dd>${L.feeds.get(p).map(s => `${E.TYPES[s.type].short.toLowerCase()} ${qtag(s.w)}`).join(', ')}</dd>` : ''}</dl>${warn(p)}`;
        if (play) {
          if (!E.supply(cur).to.get(p).length) h += '<button class="go" data-tolink="tank">Amener l’eau à un réservoir</button><button data-tool="res">Construire un réservoir</button>';
          if (!L.feeds.get(p).length && cur.sources.some(s => isRaw(s.at))) h += '<button class="go" data-tolink="feed">Amener l’eau du captage le plus proche</button>';
          h += `<h3>Travaux sur l’usine</h3>${stepper('plant+', cap, p.cap, E.PLANT.max)}${p.f === E.ALL ? "" : "<h3>Ajouter une étape</h3>"}${stages('upf', f, cap, q, p.f)}`;
          if (f !== p.f && q !== null) h += `<h3>Résultat après travaux</h3>${inout(q, f)}`;
          h += cap > p.cap || f !== p.f ? go({ t: 'up', at: i, cap, f }, 'Lancer les travaux') : '<p class="small">Augmentez la capacité, ajoutez des étapes, ou les deux en un seul chantier.</p>';
        }
      }
      const near = ducts(ev).filter(o => o.p.includes(i));
      if (near.length) h += `<h3>Conduites ici</h3>${near.map(ductRow).join('')}`;
      if (play && t && !comp.has(i)) h += '<button class="go" data-pipe>Raccorder au réseau</button>';
    } else if (visit) h = `<h2>Réseau de ${esc(visit.name)}</h2><p>Vous regardez une autre équipe, en lecture seule. Touchez une case pour les détails.</p><button data-back>Revenir à mon réseau</button>`;
    else if (wait) h = `<h2>${cal[base.years.length].hit.map(k => E.EVENTS[k].name).join(' et ')}</h2><p>La crise est là. L’année ne sera close qu’après votre riposte.</p><button class="go" data-crisis>Ouvrir la cellule de crise</button>`;
    else if (over()) h = `<h2>Mandat terminé</h2><p>Votre score final : <b>${base.total} sur 1000</b>. Comparez vos réseaux depuis le classement.</p><button class="go" data-view="classement">Voir le classement</button>${mode === 'train' ? '<button data-askrestart>Nouvel entraînement</button>' : ''}`;
    else if (!play) h = `<h2>Année validée</h2><p>La suivante ouvre le <b>${dateFr(dateOf(season(), myTeam().turns.length))}</b>.</p><button data-view="classement">Voir le classement</button>`;
    else if (!base.years.length) h = `<h2>Votre premier mandat</h2><p>Montrive est la seule commune raccordée, par une vieille prise en rivière qui s’use et une seule usine. Sept autres attendent, et le budget ne suffira pas à tout.</p><p>Commencez par trancher les <b>dossiers du conseil</b>, sous la carte.</p>${mode === 'train' ? '<h3>Difficulté</h3>' + seg('level', E.LEVELS, train.level) : ''}`;
    else h = '<h2>À vous de jouer</h2><p>Choisissez un chantier sous la carte, ou touchez une case pour l’examiner.</p>';
    el.innerHTML = h;
  }
  const LABEL = a => a.t === 'src' ? `${E.TYPES[a.k].short}, ${nf(a.cap, 0)} m³/j` : a.t === 'plant' ? `Usine, ${E.PLANTS[a.f].name}, ${nf(a.cap, 0)} m³/j` : a.t === 'up' ? `Travaux d’usine, ${E.PLANTS[a.f].name}, ${nf(a.cap, 0)} m³/j` : a.t === 'ext' ? `Captage porté à ${nf(a.cap, 0)} m³/j` : a.t === 'pipe' ? `${NET[a.b || 0]} vers ${placeName(a.p.at(-1))}` : a.t === 'res' ? `Réservoir de ${E.TANKS[a.v].name}` : a.t === 'prot' ? E.MEASURES[a.m].name : a.t === 'loan' ? `Emprunt sur ${a.y} ans` : 'Chasse aux fuites';
  const undone = () => cal[draft.year].files.filter((_, i) => !Number.isInteger(draft.choice[i])).length;
  function drawTodo() {
    const el = $('#todo'); el.hidden = !canPlay(); if (el.hidden) return;
    const t = myTeam(), p = t.proposal && t.proposal.year === draft.year ? t.proposal : null, n = undone();
    const st = E.clone(base.state); E.begin(st, cal[draft.year], draft);
    const items = draft.actions.map(a => `<li><span>${LABEL(a)}</span><b>${eur(E.apply(st, a).cost).replace('−', '+')}</b></li>`).join('');
    el.innerHTML = `<h2>Chantiers de l’an ${draft.year + 1}</h2>${items ? `<ul>${items}</ul><div class="row"><button data-undo>Annuler le dernier</button></div>` : '<p>Aucun pour l’instant.</p>'}
      <p class="small">Aides encore disponibles cette année : ${E.aidOk(cur) ? eur(cur.aid) : 'aucune, conditions non remplies'}.</p>
      ${n ? `<button class="link warn" data-tab="conseil">${n} dossier${n > 1 ? 's' : ''} du conseil à trancher</button>` : ''}
      ${mode === 'season' ? `${p ? `<p>Proposition de <b>${esc(p.by || 'l’équipe')}</b> : ${p.actions.length} chantier${p.actions.length > 1 ? 's' : ''}${p.note ? `, « ${esc(p.note)} »` : ''} <button class="link" data-load>La charger</button></p>` : ''}<button data-propose>Proposer à l’équipe</button>` : ''}
      <button class="go big" data-end>Valider l’année ${draft.year + 1}</button>`;
  }
  function drawGauges() {
    const e = E.evaluate(cur);
    $('#gauges').innerHTML = `<h2>Prévision, année calme</h2>` + Object.entries(CRIT).map(([k, c]) => {
      const v = Math.round(e.scores[k]), d = v - Math.round(startEval.scores[k]);
      return `<div class="g"><p><b>${c.name}</b><b>${d ? `<span class="${d > 0 ? 'up' : 'down'}">${plus(d)}</span> ` : ''}${v}</b></p><div class="bar"><i style="width:${v}%;background:${c.c}"></i></div></div>`;
    }).join('');
  }
  const TABS = { conseil: 'Conseil', previsions: 'Prévisions', ressources: 'Production', nature: 'Captages et nature', communes: 'Communes', finances: 'Finances', agents: 'Agents' };
  function drawTabs() {
    const n = canPlay() ? undone() : 0, e = E.evaluate(cur), alert = {
      conseil: n, ressources: cur.plants.filter(p => { const q = E.outflow(cur, p); return p.ready <= cur.year && (q === null || !passes(q)); }).length + cur.sources.filter(s => fault(s)).length + cur.tanks.filter(k => fault(k)).length, nature: Object.values(cur.aquifers).filter(l => l < .6).length + cur.sources.filter(s => isRaw(s.at) && E.grade(s.w) > 'C').length,
      communes: E.TOWNS.filter(t => cur.member[t.id] && e.moods[t.id].after < 25).length, finances: cur.money + e.net < 0 ? 1 : 0, agents: E.crew(cur) < .85 ? 1 : 0 };
    $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${t}${alert[k] ? ` <i>${alert[k]}</i>` : ''}</button>`).join('');
    const dis = canPlay() ? '' : ' disabled'; $('#panel').innerHTML = { conseil: tabCouncil, previsions: tabForecast, ressources: tabSources, nature: tabNature, communes: tabTowns, finances: tabMoney, agents: tabStaff }[tab](e, dis);
  }
  const tn = k => k === 'all' ? 'tout le territoire' : E.TOWNS.find(t => t.id === k).name;
  const FX = e => [e.m && plus(e.m, eur), e.an && `${plus(e.an, eur)} par an`, e.tr && `adhésion de toutes les communes ${plus(e.tr)}`, ...Object.entries(e.tt || {}).map(([k, v]) => `${tn(k)} ${plus(v)} d’adhésion`),
    ...Object.entries(e.dem || {}).map(([k, v]) => `besoin de ${tn(k)} ${plus(Math.round((v - 1) * 100))} %`), e.all && `demande ${plus(Math.round((e.all - 1) * 100))} % partout`, e.lk && `rendement ${plus(e.lk)} point${Math.abs(e.lk) >= 2 ? 's' : ''}`, e.mi && `milieu ${plus(e.mi)}`,
    e.en && `électricité −${Math.round((1 - e.en) * 100)} %`, e.w && `${plus(e.w)} chantier${Math.abs(e.w) > 1 ? 's' : ''} cette année`, e.lvl && `nappe nord −${Math.round(-e.lvl * 100)} %`, e.bio && 'les captages proches des cultures cessent de se dégrader'].filter(Boolean).join(', ') || 'sans effet';
  function tabCouncil(e) {
    if (!canPlay()) return `<section><h2>Conseil</h2><p>${over() ? 'Le mandat est terminé.' : visit ? 'Réseau en lecture seule.' : 'Le conseil se réunira à la prochaine année.'}</p></section>`;
    const y = base.years.length, offers = cal[y].offers, mine = cur.contracts.filter(c => !offers.some(o => o.id === c.id));
    const st = E.clone(base.state); E.begin(st, cal[y], { ...draft, accept: [] }); const e0 = E.evaluate(st);
    return cal[y].files.map((f, n) => { const F = E.FILES[f]; return `<section><h2>${F.name}</h2><p>${F.text}</p><div class="opts">${F.o.map(([l, x], i) => opt(`data-choice="${n}.${i}"`, draft.choice[n] === i, l, '', FX(x))).join('')}</div></section>`; }).join('')
      + (mine.length || offers.length ? `<section><h2>Contrats d’objectifs</h2><p class="small">Tenu : la prime et 12 points. Raté : −20 points et −5 d’adhésion partout. Trois en cours au maximum.</p>${mine.map(c => `<div class="risk"><h3>${E.contractText(c)}</h3><b>${eur(c.m)}</b><p class="small">Avant la fin de l’an ${c.due + 1}. ${E.contractDone(cur, c, e) ? '<b class="up">En bonne voie</b>' : '<b class="down">Pas encore atteint</b>'}</p></div>`).join('')}
      <div class="opts">${offers.map(c => { const on = draft.accept.includes(c.id), already = E.contractDone(st, c, e0); return opt(`data-accept="${c.id}"`, on, E.contractText(c), '+' + eur(c.m), already ? 'Déjà atteint : non proposé.' : `Avant la fin de l’an ${c.due + 1}. ${on ? 'Accepté, touchez pour retirer.' : 'Touchez pour vous engager.'}`, already && !on ? ' disabled' : ''); }).join('')}</div></section>` : '');
  }
  // Heures sans eau, commune par commune, une fois les réservoirs vides.
  const dryList = e => { const l = E.TOWNS.filter(t => e.linked.includes(t.id) && e.crisis.out[t.id] >= .5); return l.length ? l.map(t => `${t.name} ${hrs(e.crisis.out[t.id])} sans eau`).join(', ') : 'vos réserves tiennent partout'; };
  function tabForecast() {
    const y = base.years.length, tot = season().total, c = cal[Math.min(y, tot - 1)];
    const risk = (k, name, hint) => { const e = E.evaluate(cur, k), d = Math.round(e.trustAfter - E.trust(cur)); return `<div class="risk"><h3>${name}</h3><b class="big">${pct(e.crisis.share)}</b><p class="small">${hint} ${e.crisis.hours ? `<b>Coupure d’environ ${e.crisis.hours} h</b> : ${dryList(e)}. ` : ''}${pct(e.crisis.share)} des habitants auraient de l’eau, adhésion ${plus(d) || 'stable'}, solde de l’année ${plus(e.net, eur)}.</p></div>`; };
    const items = cal.map((c, i) => c.rule && [i, E.RULES[c.rule].name, E.RULES[c.rule].text]).filter(Boolean); items.push([tot - 1, 'Double crise', 'Les deux aléas du dernier bulletin frappent en même temps.']);
    return (canPlay() ? `<section><h2>Bulletin de l’an ${y + 1}</h2>` + (c.double ? `<p class="warn">Dernière année : les deux crises frappent ensemble.</p>${risk(c.hit, c.pair.map(k => E.EVENTS[k].name).join(' + '), c.pair.map(k => E.EVENTS[k].hint).join(' '))}` : `<p>Un de ces deux scénarios se produira.</p>` + c.pair.map(k => risk(k, E.EVENTS[k].name, E.EVENTS[k].hint)).join('')) + '</section>' : '')
      + `<section><h2>À l’horizon</h2>${items.map(([i, n, t]) => `<div class="risk"><h3>${n}</h3><b>${i <= y ? 'En vigueur' : 'An ' + (i + 1)}</b><p class="small">${t}</p></div>`).join('')}<p class="small">Chaque année : besoins +1,2 %, rivière −1,5 %, recharge des nappes −1,2 %. L’ancienne prise d’eau perd 5 % de débit par an.</p></section>`;
  }
  const ductRow = o => `<div class="src"><button class="link" data-duct="${o.keys[0]}">${E.SIZES[o.d].name}</button><span class="small">${nf(o.q, 0)} / ${nf(o.cap, 0)} m³/j l’été</span>${meter(o.q, o.cap)}<span class="small full">${NET[o.b]}, ${ductName(o)}${isFull(o) ? ' <b class="warn">saturée</b>' : ''}</span></div>`;
  function tabSources(e, dis) {
    const L = E.links(cur), late = o => o.ready > cur.year ? `prêt l’an ${o.ready + 1}` : '', bar = meter;
    return `<section><h2>Captages</h2><p class="small">Réserve : rappelé en crise seulement. Forcé : +25 %.</p>${cur.sources.map(s => { const u = e.summer.used.get(s) || 0, c = E.capacity(cur, s, { summer: true }), w = fault(s, L);
      return `<div class="src">${qtag(isRaw(s.at) ? s.w : 5)}<button class="link" data-look="${s.at}">${E.TYPES[s.type].short}${s.old ? ' (ancienne)' : ''}</button><span class="small">${late(s) || `${nf(u, 0)} / ${nf(c, 0)} m³/j l’été`}${w ? ` <b class="warn">${w}</b>` : ''}</span>${bar(u, c)}${seg(`mode="${s.at}" data-to`, E.MODES, s.mode, dis)}</div>`; }).join('')}</section>
      <section><h2>Usines</h2><p class="small">À gauche l’eau qui entre, à droite l’eau qui sort. Pour être bue, elle doit avoir ${E.limit(cur) > 4 ? 'un A' : 'un A ou un B'}.</p>${cur.plants.map(p => { const u = e.summer.plants.get(p) || 0, q = E.inflow(cur, p, L), o = E.outflow(cur, p, L), w = fault(p, L);
      return `<div class="src"><button class="link" data-look="${p.at}">${E.PLANTS[p.f].name}</button><span class="small">${late(p) || `${nf(u, 0)} / ${nf(p.cap, 0)} m³/j l’été`}${w ? ` <b class="warn">${w}</b>` : ''}</span>${bar(u, p.cap)}${q ? `<div class="full">${inout(q, p.f)}</div>` : ''}</div>`; }).join('')}</section>
      <section><h2>Réservoirs</h2><p class="small">Autonomie au rythme d’un jour moyen. À partir de ${E.FULL} h, l’heure de pointe est absorbée. Visez 24 h pour passer la plupart des coupures.</p>${cur.tanks.map(k => { const a = e.auto.tanks.get(k), w = fault(k);
      return `<div class="src"><button class="link" data-look="${k.at}">${E.TANKS[k.v].name}</button><span class="small">${w ? `<b class="warn">${w}</b>` : `<b>${hrs(a.hours)}</b> pour ${a.towns.map(tn).join(', ')}`}</span><div class="bar"><i style="width:${Math.min(100, a.hours / 24 * 100)}%;background:${a.hours < E.FULL ? '#e2563a' : '#0f7f8c'}"></i></div></div>`; }).join('')}<h2>Conduites</h2><p class="small">De la plus chargée à la moins chargée. Touchez-en une pour la voir sur la carte.</p>${ducts(e).sort((a, b) => b.q / b.cap - a.q / a.cap).map(ductRow).join('')}</section>`;
  }
  function tabNature(e) {
    const raws = cur.sources.filter(s => isRaw(s.at));
    return raws.map(s => `<section><h2><button class="link" data-look="${s.at}">${E.TYPES[s.type].short}${s.old ? ' (ancienne)' : ''}</button> ${qtag(s.w)}</h2>${around(s.type, s.at)}${sheet(s.w, later(s))}<p class="small">${s.acts.length ? 'En place : ' + s.acts.map(k => Object.values(E.MEASURES).find(m => m.key === k).name.toLowerCase()).join(', ') + '.' : '<b class="warn">Aucune protection.</b>'}</p>${canPlay() && s.acts.length < 4 ? `<button data-care="${s.at}">Agir sur ce captage</button>` : ''}</section>`).join('')
      + `<section><h2>Nappes</h2>${Object.entries(E.AQUIFERS).map(([k, a]) => `<div class="g"><p><b>${a.name}</b><b>${pct(cur.aquifers[k])}</b></p><div class="bar"><i style="width:${cur.aquifers[k] * 100}%;background:#2b7de0"></i></div><small class="${e.draw[k] > e.recharge[k] ? 'down' : ''}">${nf(e.draw[k], 0)} m³/jour pompés, recharge ${nf(e.recharge[k], 0)}</small></div>`).join('')}<p class="small">Au-delà de la recharge, le niveau baisse. Sous 60 %, les captages perdent du débit.</p></section>
      <section><h2>Ce qui pèse sur le milieu</h2><table><tbody>${[...e.impacts].sort((a, b) => b[1] - a[1]).map(([n, v]) => `<tr><td>${n}</td><td class="${v > 0 ? 'down' : 'up'}">${plus(-Math.round(v))}</td></tr>`).join('')}<tr class="sum"><td>Note du milieu</td><td>${Math.round(e.scores.milieu)} sur 100</td></tr></tbody></table></section>`;
  }
  function tabTowns(e, dis) {
    return `<section class="wide"><h2>Communes</h2><p class="small">Quand l’eau ou le débit manque, le haut de la liste est servi d’abord. Une commune raccordée qui tombe sous 12 d’adhésion quitte le syndicat pour trois ans.</p><ol class="prio">${cur.prio.map((k, i) => { const t = E.TOWNS.find(t => t.id === k), m = e.moods[k], d = Math.round(m.after - cur.mood[k]), worst = m.parts.filter(x => x[0] !== 'Retour à la normale').sort((a, b) => a[1] - b[1])[0];
      return `<li><b>${i + 1}</b><span><button class="link" data-look="${t.at}">${t.name}</button><small>${nf(t.pop)} hab., servie à ${pct(e.served[k])}${e.winter.tap[k] ? `, eau ${E.grade(e.winter.tap[k])}` : ''}, réserve ${hrs(e.auto.towns[k])}, prix toléré ${cents(t.max)} €</small></span><span class="pc"><b class="${m.after < 25 ? 'down' : ''}">${Math.round(m.after)}</b> <small class="${d < 0 ? 'down' : 'up'}">${plus(d)}</small><small class="why">${worst && worst[1] < 0 ? worst[0].toLowerCase() : ''}</small></span><button data-up="${i}" aria-label="Monter ${t.name}"${i && !dis ? '' : ' disabled'}>▲</button><button data-down="${i}" aria-label="Descendre ${t.name}"${i < 7 && !dis ? '' : ' disabled'}>▼</button></li>`; }).join('')}</ol></section>`;
  }
  function tabMoney(e, dis) {
    const [lo, hi] = E.priceRange(cur), c = E.check(cur, { t: 'loan', ...loan }), an = E.annuity(loan.m, loan.y);
    return `<section><h2>Prix de l’eau</h2><div class="step"><button data-price="-5" aria-label="Baisser le prix"${dis || (cur.price <= lo + .001 ? ' disabled' : '')}>−</button><b class="big">${cents(cur.price)} €/m³</b><button data-price="5" aria-label="Augmenter le prix"${dis || (cur.price >= hi - .001 ? ' disabled' : '')}>+</button></div>
      <p class="small">Entre ${cents(lo)} et ${cents(hi)} € cette année. Un ménage paierait ${nf(cur.price * 120, 0)} € par an pour 120 m³. Moyenne française : 2,32 €/m³.</p>
      <h2>Renouvellement du réseau</h2>${seg('renew', E.RENEW, cur.renew, dis)}<p class="small">Part des ${nf(E.km(cur) + E.streets(cur), 0)} km remplacée chaque année. Moyenne française : environ 0,6 %. Il en faut plus pour que le rendement ne baisse pas.</p></section>
      <section><h2>Compte de l’année</h2><table><tbody>${e.lines.map(([n, v]) => `<tr><td>${n}</td><td>${plus(v, eur)}</td></tr>`).join('')}<tr class="sum"><td>Autofinancement</td><td>${plus(e.caf, eur)}</td></tr>${e.annuities ? `<tr><td>Annuités d’emprunt</td><td>${plus(-e.annuities, eur)}</td></tr>` : ''}<tr class="sum"><td>Trésorerie fin d’année</td><td class="${cur.money + e.net < 0 ? 'down' : ''}">${eur(cur.money + e.net)}</td></tr></tbody></table><p class="small">Année calme. Charges de ${cents(e.unit)} € par m³ vendu.</p></section>
      <section><h2>Emprunter</h2>${seg('loanm', { 500: { name: '0,5 M€' }, 1500: { name: '1,5 M€' }, 4000: { name: '4 M€' } }, loan.m, dis)}${seg('loany', { 10: { name: '10 ans' }, 20: { name: '20 ans' }, 30: { name: '30 ans' } }, loan.y, dis)}<p class="small">${nf(E.LOANS.rate[loan.y] * 100)} % l’an, soit ${eur(an)} par an.</p>${dis ? '' : c.error ? `<p class="warn">${c.error}</p>` : `<button data-do='${JSON.stringify({ t: 'loan', ...loan })}'>Emprunter ${eur(loan.m)}</button>`}
      <p>Dette : <b>${eur(e.debt)}</b>${e.debt ? `, soit <b>${e.years > 98 ? 'plus de 99' : nf(e.years)} ans</b> d’autofinancement` : ''}.</p></section>`;
  }
  function tabStaff(e, dis) {
    const n = Object.values(cur.staff).reduce((a, b) => a + b, 0), r = E.crew(cur);
    return `<section class="wide"><h2>${n} agents</h2><p class="small">${E.COST.staff} k€ par agent et par an. Effectif total : trois de plus ou de moins par an au maximum, répartition libre.</p>${Object.entries(E.TEAMS).map(([k, t]) => `<div class="crew"><div><h3>${t.name}</h3><p class="small">${t.why[0].toUpperCase() + t.why.slice(1)}.${k === 'exploitation' ? ` <b class="${r < 1 ? 'down' : 'up'}">Il en faudrait ${nf(E.crewNeed(cur), 0)}.</b>` : ''}</p></div><div class="step"><button data-crew="${k}" data-by="-1" aria-label="Un agent de moins, ${t.name}"${dis || (cur.staff[k] < 1 || n <= base.state.lastN - 3 ? ' disabled' : '')}>−</button><b class="big">${cur.staff[k]}</b><button data-crew="${k}" data-by="1" aria-label="Un agent de plus, ${t.name}"${dis || (n >= base.state.lastN + 3 ? ' disabled' : '')}>+</button></div></div>`).join('')}</section>`;
  }
  function drawStatus() {
    const s = season(), t = shown();
    $('#again').hidden = mode !== 'train' || !!visit;
    $('#who').innerHTML = `<i class="dot" style="background:${t.color}"></i><span>${esc(t.name)} · ${esc(s.name)}</span>`;
    $('#s-year').textContent = Math.min(base.years.length + 1, s.total) + ' / ' + s.total;
    $('#s-money').textContent = eur(cur.money); $('#s-works').textContent = Math.max(0, cur.maxWorks - cur.works) + ' / ' + Math.max(0, cur.maxWorks); $('#s-trust').textContent = Math.round(E.trust(cur));
    $('#s-score').textContent = base.years.length ? base.total : '–';
    $('#tools').innerHTML = TOOLS.map(([k, n, c]) => `<button data-tool="${k}" aria-pressed="${tool === k}"${canPlay() ? '' : ' disabled'}>${icon(k)}${n}<small>${c}</small></button>`).join('');
  }

  // ---------- Classement ----------
  let botCache = {};
  function bots() {
    const s = TRAIN(), key = s.seed + s.level;
    if (botCache.key !== key) {
      const job = botCache = { key, ready: false, list: Object.entries(E.BOTS).map(([k, b], i) => ({ id: k, name: b.name + ' (robot)', color: COLORS[i + 1], turns: [], run: E.botGame(s, k) })) };
      const step = () => { // une année de robot à la fois, pour ne pas figer la page
        if (botCache !== job) return; const b = job.list.find(b => !b.end);
        if (!b) { job.ready = true; if (view === 'classement') render(); return; }
        const r = b.run.next(); if (r.done) b.end = true; else b.turns = r.value; setTimeout(step, 15);
      };
      setTimeout(step, 300);
    }
    return botCache.list;
  }
  const finished = () => mode === 'train' ? over() : !!season() && (over() || !me) && opened(season()) >= season().total;
  function drawRanking() {
    const el = $('#classement'), s = season(), mine = myTeam();
    if (!s) { el.innerHTML = '<h2>Classement</h2><p>Aucune saison n’est lancée.</p><button class="go" data-view="saison">Créer ou rejoindre une saison</button>'; return; }
    const all = mode === 'train' ? [mine, ...bots()] : Object.values(storeState.teams);
    if (mode === 'train' && mine.turns.length && !botCache.ready) { el.innerHTML = '<h2>Classement</h2><p>Les quatre robots terminent leur saison, quelques secondes…</p>'; return; }
    const T = mine ? settled(s, mine).length : Math.max(0, ...all.map(t => settled(s, t).length));
    const rows = all.map(t => { const g = E.play(s, t.turns, T); return { t, g, late: t.turns.length < T, sc: E.seasonScores(g.years) }; }).sort((a, b) => b.g.total - a.g.total);
    el.innerHTML = `<h2>${T ? `Classement après l’an ${T}, niveau ${E.LEVELS[s.level].name.toLowerCase()}` : 'Classement'}</h2>${!T ? '<p>Validez votre première année pour ouvrir le classement.</p>' : `<p class="key">${Object.values(CRIT).map(c => `<span><i style="background:${c.c}"></i>${c.name}</span>`).join('')}</p><div>${rows.map((r, i) =>
      `<div class="team${mine && r.t.id === mine.id ? ' me' : ''}"><span class="rank">${i + 1}</span><span class="name"><i class="dot" style="background:${r.t.color}"></i>${esc(r.t.name)}</span><span class="pts">${r.g.total}</span>
      <div class="bar" role="img" aria-label="${Object.entries(CRIT).map(([k, c]) => c.name + ' ' + Math.round(r.sc[k])).join(', ')}">${Object.entries(CRIT).map(([k, c]) => `<i style="width:${E.WEIGHTS[k] * r.sc[k]}%;background:${c.c}"></i>`).join('')}</div>
      <span class="small">${Object.entries(CRIT).map(([k, c]) => `${c.name} ${Math.round(r.sc[k])}`).join(' · ')}${r.late ? ` <b class="warn">N’a pas encore joué l’an ${r.t.turns.length + 1} : score provisoire</b>` : ''}${finished() && (!mine || r.t.id !== mine.id) ? ` <button class="link" data-visit="${r.t.id}">Voir son réseau</button>` : ''}</span></div>`).join('')}</div>
      <p class="small">${mine ? 'Chaque équipe est comparée à la dernière année que vous avez validée, pour ne rien dévoiler de la suite.' : ''} ${finished() ? '' : 'Les réseaux des autres se découvrent une fois votre mandat terminé et la saison close.'}</p>`}`;
  }

  // ---------- Saison ----------
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateFr = d => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const rid = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  function drawSeason() {
    const el = $('#saison'), s = storeState.season, teams = Object.values(storeState.teams), local = store && store.kind === 'local';
    let h = `<h2>${s ? esc(s.name) : 'Jouer en équipes'}</h2>`;
    if (!storeReady) { el.innerHTML = h + `<p>${storeMsg || 'Connexion à la partie partagée…'}</p><p>En attendant, l’entraînement contre les robots est ouvert.</p><button data-train>Aller à l’entraînement</button><button class="link" data-codes>Jouer par codes d’équipe</button>`; return; }
    if (storeMsg) h += `<p class="warn">${esc(storeMsg)}</p>`;
    const form = () => `<form id="f-season"><div class="two"><label for="n-name">Nom de la saison<input id="n-name" maxlength="40" required value="Saison des eaux"></label>
      <label for="n-total">Durée<select id="n-total"><option value="5">5 années</option><option value="10" selected>10 années</option><option value="14">14 années</option></select></label>
      <label for="n-start">Premier jour<input id="n-start" type="date" required value="${iso(new Date())}"></label>
      <label for="n-pace">Rythme<select id="n-pace"><option value="jour">Une année par jour</option><option value="libre">Libre, tout est ouvert</option></select></label>
      <label for="n-level">Difficulté<select id="n-level"><option value="apprenti">Apprenti</option><option value="confirme" selected>Confirmé</option><option value="expert">Expert</option></select></label></div>
      <label class="ck" for="n-we"><input id="n-we" type="checkbox">Jouer aussi le week-end</label><button class="go">Lancer la saison</button></form>`;
    if (!s) h += `<p class="lead">Une saison de dix années dure deux semaines ouvrées. Chaque jour ouvre une année ; une équipe en retard peut la rattraper.</p>${form()}`;
    else {
      const n = opened(s), left = s.total - n;
      h += `<p class="lead">${s.pace === 'libre' ? `${s.total} années, rythme libre.` : `${n ? `L’an ${n} sur ${s.total} est ouvert.` : `Début le ${dateFr(dateOf(s, 0))}.`} ${left && n ? `Prochaine ouverture ${dateFr(dateOf(s, n))}. ` : ''}Dernière année le ${dateFr(dateOf(s, s.total - 1))}.`}</p>
        <h3>${teams.length ? 'Votre équipe' : 'Première équipe'}</h3>
        ${teams.length ? `<div class="join">${teams.map(t => `<button data-join="${t.id}" aria-pressed="${t.id === me}"><i class="dot" style="background:${t.color}"></i><span>${esc(t.name)}<br><small>${t.turns.length} année${t.turns.length > 1 ? 's' : ''} jouée${t.turns.length > 1 ? 's' : ''}</small></span></button>`).join('')}</div>` : ''}
        ${storeState.teams[me] ? `<button class="go" data-playseason>Jouer avec ${esc(storeState.teams[me].name)}</button>` : ''}
        <form id="f-team"><div class="row"><label for="t-name">Créer une équipe<input id="t-name" maxlength="28" required placeholder="Nom du syndicat"></label><label for="t-color" style="flex:0 0 auto">Couleur<input id="t-color" type="color" value="${COLORS[teams.length % COLORS.length]}"></label></div><button>Ajouter l’équipe</button></form>`;
    }
    h += `<h3>Codes d’équipe</h3><p>${local ? 'Cette saison est enregistrée sur cet appareil. ' : ''}Pour jouer sur des appareils séparés, l’organisateur envoie le code de saison ; chaque équipe renvoie son code après avoir joué. Les scores sont recalculés à l’import.</p>
      ${s ? `<div class="row"><button data-copy="season">Copier le code de saison</button>${storeState.teams[me] ? '<button data-copy="team">Copier le code de mon équipe</button>' : ''}</div>` : ''}
      <form id="f-code"><label for="c-code">Coller un code reçu<textarea id="c-code" required placeholder="EAU1.…"></textarea></label><button>Importer</button></form>`;
    if (s) h += `<details><summary>Lancer une nouvelle saison</summary><p class="warn">La saison en cours sera remplacée pour toutes les équipes.</p>${form()}</details>`;
    h += `<button class="link" data-train>Revenir à l’entraînement</button>`;
    // Ne pas effacer une saisie en cours quand une mise à jour arrive.
    const keep = {}; el.querySelectorAll('input,textarea,select').forEach(e => keep[e.id] = e.type === 'checkbox' ? e.checked : e.value);
    const foc = document.activeElement && el.contains(document.activeElement) ? document.activeElement.id : '';
    el.innerHTML = h;
    for (const k in keep) { const e = document.getElementById(k); if (e && k !== 't-color') e.type === 'checkbox' ? e.checked = keep[k] : e.value = keep[k]; }
    if (foc && document.getElementById(foc)) document.getElementById(foc).focus();
  }

  // ---------- Rendu général ----------
  function render() {
    document.querySelectorAll('main').forEach(m => m.hidden = m.id !== view);
    document.querySelectorAll('nav [data-view]').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    if (view === 'carte') {
      if (!cur) { mode = 'train'; rebuild(); }
      drawStatus(); drawMap(); drawInspector(); drawTodo(); drawGauges(); drawTabs();
    }
    if (view === 'classement') drawRanking();
    if (view === 'saison') drawSeason();
  }
  function show(v) { view = v; if (v !== 'carte') { tool = null; opts = []; } render(); scrollTo(0, 0); }
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500); }
  const dlg = $('#dlg');
  const clearTool = () => { up = null; duct = null; tool = null; sel = null; from = null; to = null; opts = []; };

  function startPipe(i) {
    tool = 'pipe'; from = i; to = null; opts = []; pickRoute = 0; sel = null;
  }
  function choosePipeEnd(i) {
    to = i; raw = between(from, i) ?? 0; opts = E.routes(cur, from, i, size, raw); pickRoute = 0; sel = null;
  }
  // Plus petit diamètre qui laisse passer tout le débit de l'ouvrage.
  const fit = c => +(Object.keys(E.SIZES).find(d => E.SIZES[d].cap >= c) || 4);
  function autoLink(i) { // du point isolé vers l'endroit du réseau le moins cher à atteindre
    const net = E.components(cur.pipes), g = net.get(E.TOWNS[0].at), p = E.route(i, n => net.get(n) === g || (!!tankAt(i) && !!E.townAt[n]), E.edgeCost);
    startPipe(i); if (p) choosePipeEnd(p.at(-1));
  }

  const dry0 = (a, b) => E.townAt[b] ? 1e6 : E.edgeCost(a, b);
  function linkRaw(i, feed) { // eau brute : du captage à l'usine la plus proche, ou l'inverse
    const p = E.route(i, n => feed ? isRaw(n) : !!plantAt(n), dry0); if (!p) return;
    size = fit(srcAt(feed ? p.at(-1) : i).cap); startPipe(feed ? p.at(-1) : i); choosePipeEnd(feed ? i : p.at(-1));
  }
  function toTank(i, fill) { // eau traitée : de l'usine au réservoir le plus proche, ou l'inverse
    const all = [...E.supply(cur).to], idle = all.filter(x => !x[1].length), makers = (idle.length ? idle : all).map(x => x[0].at);   // d'abord une usine qui attend un réservoir
    const p = E.route(i, n => fill ? makers.includes(n) : !!tankAt(n), dry0); if (!p) return;
    const a = fill ? p.at(-1) : i, o = plantAt(a) || srcAt(a); size = fit(o.cap); startPipe(a); choosePipeEnd(fill ? i : p.at(-1));
  }

  function tap(i) {
    duct = null;
    if (tool === 'pipe' && canPlay()) {
      const ok = targets().some(t => t[0] === i);
      if (from === null) { if (ok) from = i; else toast('Partez d’un captage, d’une usine, d’un réservoir, d’une commune ou d’une conduite.'); }
      else if (to !== null) startPipe(ok ? i : null);
      else if (i === from) from = null;
      else if (ok) choosePipeEnd(i); else toast(layers(from).includes(2) && E.townAt[i] ? 'L’eau traitée doit d’abord passer par un réservoir.' : 'Choisissez une case surlignée.');
    } else if (tool && tool !== 'leak') {
      if (targets().some(t => t[0] === i)) sel = i; else toast('Choisissez une case surlignée.');
    } else { tool = null; up = null; sel = sel === i ? null : i; }
    render();
    if (innerWidth <= 1020 && (sel !== null || opts.length)) $('#inspector').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }

  function askEnd() {
    if (undone()) { toast('Tranchez d’abord les dossiers du conseil.'); tab = 'conseil'; drawTabs(); return $('#tabs').scrollIntoView({ block: 'start' }); }
    const L = E.links(cur), idle = [...cur.sources, ...cur.plants, ...cur.tanks].filter(o => fault(o, L)), left = cur.maxWorks - cur.works;
    dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Valider l’an ${draft.year + 1} ?</h2><p>Cette décision est définitive${mode === 'season' ? ' pour toute l’équipe' : ''}.</p></div><form class="db" id="f-end" style="max-width:none">
      ${idle.length ? `<p class="warn">${idle.map(o => `${o.type ? E.TYPES[o.type].short : 'v' in o ? 'Réservoir' : 'Usine'} : ${fault(o, L)[0].toLowerCase()}${fault(o, L).slice(1)}.`).join('<br>')}</p>` : ''}${left > 0 ? `<p>Il vous reste ${left} chantier${left > 1 ? 's' : ''} possible${left > 1 ? 's' : ''} et ${eur(cur.money)}.</p>` : ''}
      ${mode === 'season' ? `<div class="two"><label for="e-by">Votre prénom<input id="e-by" maxlength="24" value="${esc(ls.get('by', ''))}"></label><label for="e-note">Mot pour l’équipe<input id="e-note" maxlength="140" placeholder="Pourquoi ce choix ?"></label></div>` : ''}
      <div class="row"><button type="button" data-close>Encore un instant</button><button class="go">Valider</button></div></form>`;
    dlg.showModal();
  }
  function advice(y) {
    const k = Object.keys(E.WEIGHTS).sort((a, b) => E.WEIGHTS[b] * (100 - y.scores[b]) - E.WEIGHTS[a] * (100 - y.scores[a]))[0];
    const why = { desserte: 'raccorder, produire plus, ou grossir les conduites saturées', continuite: 'plus d’heures de réserve, une deuxième usine ou une boucle', qualite: 'protéger vos captages et adapter les filières de vos usines', finances: 'dégager plus de marge, moins de dette et renouveler au moins 1,2 % du réseau', milieu: 'le milieu naturel, d’abord ' + (y.impacts.length ? [...y.impacts].sort((a, b) => b[1] - a[1])[0][0].toLowerCase() : 'aucune pression'), confiance: 'l’adhésion des communes, à regarder une par une' }[k];
    return `Là où il reste le plus de points à gagner : ${why}.`;
  }
  function crisis() {
    const y = base.years.length, c = cal[y], n = E.RESPONSES.length;
    const rows = Array.from({ length: n }, (_, k) => [k, E.evaluate(cur, c.hit, k)]);
    dlg.innerHTML = `<div class="dh bad"><p>Cellule de crise, an ${y + 1}</p><h2 id="dlg-t">${c.hit.map(k => E.EVENTS[k].name).join(' et ')}</h2>${c.hit.map(k => `<p>${E.EVENTS[k].text}</p>`).join('')}</div><div class="db">${rows[0][1].crisis.hours ? `<p><b>Coupure de ${rows[0][1].crisis.hours} h.</b> Sans mesure : ${dryList(rows[0][1])}.</p>` : ''}<p>${rows[0][1].crisis.hours ? 'En moyenne sur la coupure' : 'Sans mesure'}, <b>${pct(rows[0][1].crisis.share)}</b> des habitants du territoire auraient de l’eau. Que décidez-vous ?</p><div class="opts">${rows.map(([k, e]) => { const d = Math.round(e.trustAfter - E.trust(cur)); return opt(`data-resp="${k}"`, false, E.RESPONSES[k].name, e.respCost ? '−' + eur(e.respCost) : 'sans frais', `${E.RESPONSES[k].why}<br><b>${pct(e.crisis.share)} servis, adhésion ${plus(d) || 'stable'}, ${e.crisis.hours ? `jusqu’à ${hrs(Math.max(...e.linked.map(t => e.crisis.out[t]), 0))} sans eau, ` : ''}milieu ${Math.round(e.scores.milieu)}, trésorerie finale ${eur(cur.money + e.net)}</b>`); }).join('')}</div></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  }
  let answering = false;
  async function answer(k) {
    if (answering) return; answering = true;
    try {
      const year = base.years.length + 1;
      if (mode === 'train') { train.turns[year - 1].resp = k; ls.set('train6', train); }
      else {
        if (!await store.respond(me, year, k)) { dlg.close(); return toast('Un coéquipier vient de décider, ou est en train de le faire.'); }
        const t = storeState.teams[me]; if (t && t.turns.length === year) t.turns[year - 1].resp = k;
      }
      clearTool(); rebuild(); render(); const t = myTeam().turns[year - 1]; report(base.years[year - 1], year, t.note && t.by ? `${t.by} : « ${t.note} »` : '');
    } catch (e) { failed(e); } finally { answering = false; }
  }
  function report(y, n, note) {
    const evs = y.events.map(k => E.EVENTS[k]), good = !y.hit;
    const dry = E.TOWNS.filter(t => y.linked.includes(t.id) && y.crisis.served[t.id] < Math.min(.99, y.served[t.id]));
    const last = n >= season().total, g = base.total;
    dlg.innerHTML = `<div class="dh ${good ? 'good' : 'bad'}"><p>Bilan de l’an ${n}</p><h2 id="dlg-t">${evs.map(e => e.name).join(' et ')}</h2><p>${good ? evs[0].text : 'Riposte : ' + E.RESPONSES[y.resp].name.toLowerCase() + '.'}</p></div><div class="db">
      <p>${y.crisis.hours ? `La coupure a duré <b>${y.crisis.hours} h</b> : ${dryList(y)}.` : dry.length ? `Pendant la crise, l’eau a manqué à ${dry.map(t => `<b>${t.name}</b>`).join(', ')}.` : 'Aucune commune raccordée n’a manqué d’eau à cause de l’aléa.'}</p>
      ${Object.entries(CRIT).map(([k, c]) => `<div class="g"><p><b>${c.name}</b><b>${Math.round(y.scores[k])}</b></p><div class="bar"><i style="width:${y.scores[k]}%;background:${c.c}"></i></div></div>`).join('')}
      <dl class="facts"><dt>Score de l’année</dt><dd>${Math.round(y.score)} sur 100</dd><dt>Autofinancement</dt><dd>${plus(y.caf, eur)}</dd>${y.annuities ? `<dt>Annuités</dt><dd>−${eur(y.annuities)}</dd>` : ''}${y.incident + y.respCost ? `<dt>Aléa et riposte</dt><dd>${plus(-y.incident - y.respCost, eur)}</dd>` : ''}${y.contracts.some(c => c.ok) ? `<dt>Primes</dt><dd>+${eur(y.contracts.reduce((s, c) => s + (c.ok ? c.m : 0), 0))}</dd>` : ''}<dt>Trésorerie</dt><dd>${eur(y.after)}</dd></dl>
      ${y.contracts.map(c => `<p><b class="${c.ok ? 'up' : 'down'}">Contrat ${c.ok ? 'tenu' : 'raté'}</b> : ${E.contractText(c)} (${c.ok ? '+12' : '−20'} points).</p>`).join('')}
      ${y.left.length ? `<p class="warn">${y.left.map(tn).join(', ')} quitte${y.left.length > 1 ? 'nt' : ''} le syndicat pour trois ans.</p>` : ''}
      ${y.trustAfter < 20 ? '<p class="warn">Mise sous tutelle : un seul chantier par an tant que l’adhésion reste sous 20.</p>' : y.trustAfter < 30 ? '<p class="warn">Adhésion sous 30 : les aides sont divisées par deux.</p>' : ''}
      ${y.after < 0 ? '<p class="warn">Trésorerie négative : −5 d’adhésion partout.</p>' : ''}
      <p>${last ? `Mandat terminé : <b>${g} sur 1000</b>. ${g >= 760 ? 'Un syndicat exemplaire, que d’autres viendront visiter.' : g >= 660 ? 'Un réseau solide, bien transmis à vos successeurs.' : g >= 520 ? 'L’eau coule, mais le réseau reste fragile.' : 'Le territoire attend encore beaucoup de son syndicat.'}` : advice(y)}</p>
      ${note ? `<p class="small">${esc(note)}</p>` : ''}
      <div class="row"><button data-rank>Voir le classement</button><button class="go" data-close>${last ? 'Voir mon réseau' : canPlay() ? 'Année suivante' : 'À demain'}</button></div></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  }
  async function endYear(note, by) {
    const year = draft.year, turn = { choice: draft.choice, accept: draft.accept, actions: draft.actions, modes: draft.modes, price: cur.price, renew: draft.renew, staff: draft.staff, prio: draft.prio };
    if (mode === 'train') { train.turns.push(turn); ls.set('train6', train); }
    else {
      const ok = await store.addTurn(me, year, { ...turn, note, by });
      if (!ok) { dlg.close(); toast('Un coéquipier vient de valider cette année, ou est en train de le faire.'); return; }
      const t = storeState.teams[me]; if (t && t.turns.length === year) t.turns.push({ ...turn, note, by }); // sans attendre l'écho de la base
    }
    clearTool(); rebuild(); render(); if (wait) return crisis(); report(base.years[year], year + 1, note && by ? `${by} : « ${note} »` : '');
  }
  const failed = e => { console.warn(e); toast(e && e.code === 'invalid_argument' ? 'Vous êtes en lecture seule : demandez un accès en modification, ou jouez par codes d’équipe.' : 'Enregistrement impossible pour le moment. Réessayez.'); };
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Code copié.'); }
    catch { dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Copiez ce code</h2></div><div class="db"><textarea readonly aria-label="Code">${esc(text)}</textarea><button data-close>Fermer</button></div>`; dlg.showModal(); dlg.querySelector('textarea').select(); }
  }
  function joinTeam(id) { me = id; ls.set('me', id); mode = 'season'; ls.set('mode', mode); visit = null; clearTool(); rebuild(); }

  // ---------- Événements ----------
  document.addEventListener('click', async e => {
    const hexa = e.target.closest('#map [data-i]'); if (hexa) return tap(+hexa.dataset.i);
    const dl = e.target.closest('[data-duct]'); if (dl) { const list = dl.tagName === 'BUTTON'; clearTool(); duct = dl.dataset.duct; render(); return list && $('#map').scrollIntoView({ block: 'nearest' }); }
    const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.view) return show(d.view);
    if ('close' in d) return dlg.close();
    if ('rank' in d) { dlg.close(); return show('classement'); }
    if (d.tool) { if (d.tool === 'plant') pf = null; const on = tool === d.tool, keep = d.tool === 'prot' && !b.closest('#tools') ? sel : null; clearTool(); if (!on) { tool = d.tool; sel = keep; } return render(); }
    if (d.tab) { tab = d.tab; drawTabs(); if (!b.closest('#tabs')) $('#tabs').scrollIntoView({ block: 'start' }); const f = document.querySelector(`#tabs [data-tab="${tab}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.pf || d.pfall || d.upf || d.upfall) {
      const bit = +(d.pf || d.upf), all = +(d.pfall || d.upfall), p = plantAt(sel), near = document.querySelectorAll(`.stage[aria-pressed=true]`), now = [...near].reduce((a, x) => a | +(x.dataset.pf || x.dataset.upf), 0), f = all || now ^ bit;
      if (d.pf || d.pfall) pf = f; else { if (!up || up.at !== sel) up = { at: sel }; up.f = f | p.f; }
      render(); const again = bit && document.querySelector(`[data-${d.pf ? 'pf' : 'upf'}="${bit}"]`); return again && again.focus({ preventScroll: true });
    }
    if (d.cap) {
      const by = +d.by, T = E.TYPES[kind], s = srcAt(sel), p = plantAt(sel), add = (v, lo, hi) => clampN(v + by, lo, hi);
      if (d.cap === 'src') caps[kind] = add(caps[kind], T.min, T.max);
      if (d.cap === 'plant') pcap = add(pcap, E.PLANT.min, E.PLANT.max);
      if (d.cap.endsWith('+') && (!up || up.at !== sel)) up = { at: sel };
      if (d.cap === 'src+') { const hi = E.TYPES[s.type].max, lo = s.cap + E.STEP; up.src = add(up.src || clampN(s.cap + 1000, lo, hi), lo, hi); }
      if (d.cap === 'plant+') up.plant = add(up.plant || p.cap, p.cap, E.PLANT.max);
      render(); const f = document.querySelector(`[data-cap="${d.cap}"][data-by="${d.by}"]`); return f && f.focus({ preventScroll: true });
    }
    if (d.care) { clearTool(); tool = 'prot'; sel = +d.care; render(); return $('#inspector').scrollIntoView({ block: 'nearest' }); }
    if (d.tolink) { ({ raw: () => linkRaw(sel), feed: () => linkRaw(sel, true), tank: () => toTank(sel), fill: () => toTank(sel, true) })[d.tolink](); return render(); }
    if ('mkplant' in d) { const s = srcAt(sel), i = E.plantOk(sel) ? sel : null; clearTool(); tool = 'plant'; pf = null; pcap = clampN(s.cap, E.PLANT.min, E.PLANT.max); sel = i; return render(); }
    if (d.tank) { tank = +d.tank; return render(); }
    if (d.loanm) { loan.m = +d.loanm; return render(); }
    if (d.loany) { loan.y = +d.loany; return render(); }
    if (d.renew) { draft.renew = +d.renew; recompute(); return render(); }
    if (d.price) { const [lo, hi] = E.priceRange(cur); draft.price = Math.max(lo, Math.min(hi, Math.round(cur.price * 100 + +d.price) / 100)); recompute(); render(); const f = document.querySelector(`[data-price="${d.price}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.crew) { draft.staff[d.crew] += +d.by; recompute(); render(); const f = document.querySelector(`[data-crew="${d.crew}"][data-by="${d.by}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.wide) { up = { duct: +d.wide }; return render(); }
    if (d.size) { size = +d.size; if (to !== null) choosePipeEnd(to); return render(); }
    if (d.choice) { const [n, i] = d.choice.split('.').map(Number); draft.choice[n] = i; recompute(); return render(); }
    if (d.accept) { const i = draft.accept.indexOf(d.accept); if (i >= 0) draft.accept.splice(i, 1); else if (cur.contracts.length >= 3) return toast('Trois contrats en cours au maximum.'); else draft.accept.push(d.accept); recompute(); return render(); }
    if (d.mode) { draft.modes[d.mode] = d.to; recompute(); return render(); }
    if (d.look) { clearTool(); sel = +d.look; render(); return $('#map').scrollIntoView({ block: 'nearest' }); }
    if (d.level) { train = { ...train, level: d.level }; ls.set('train6', train); rebuild(); return render(); }
    if ('crisis' in d) return crisis();
    if (d.resp) return answer(+d.resp);
    if (d.kind) { kind = d.kind; sel = null; return render(); }
    if (d.route) { pickRoute = +d.route; return render(); }
    if (d.do) return act(JSON.parse(d.do));
    if ('pipe' in d) { autoLink(sel); return render(); }
    if ('undo' in d) { draft.actions.pop(); clearTool(); recompute(); return render(); }
    if ('end' in d) return askEnd();
    if (d.up || d.down) { const i = +(d.up ?? d.down), j = d.up ? i - 1 : i + 1; [draft.prio[i], draft.prio[j]] = [draft.prio[j], draft.prio[i]]; recompute(); render(); const f = document.querySelector(`[data-${d.up ? 'up' : 'down'}="${j}"]`); return f && f.focus(); }
    if (d.visit) { visit = (mode === 'train' ? bots() : Object.values(storeState.teams)).find(t => t.id === d.visit); clearTool(); rebuild(); return show('carte'); }
    if ('back' in d) { visit = null; clearTool(); rebuild(); if (!myTeam()) return show('classement'); return render(); }
    if ('askrestart' in d) {
      const again = (attr, l, why) => `<button data-restart="${attr}" class="${attr ? '' : 'go'}">${l}</button><p class="small">${why}</p>`;
      dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Recommencer l’entraînement ?</h2><p>La partie en cours sera effacée.</p></div><div class="db"><h3>Difficulté</h3>${seg('newlevel', E.LEVELS, train.level)}${again('same', 'Rejouer la même partie', 'Mêmes dossiers, mêmes crises : pour tester une autre stratégie.')}${again('', 'Nouvelle partie', 'Dossiers et crises retirés au sort.')}<button data-close>Continuer la partie en cours</button></div>`;
      return dlg.showModal();
    }
    if (d.newlevel) { for (const x of dlg.querySelectorAll('[data-newlevel]')) x.setAttribute('aria-pressed', x === b); return; }
    if ('restart' in d) { const pick = dlg.open && dlg.querySelector('[data-newlevel][aria-pressed=true]'); ls.set(draftKey(), null); train = { seed: d.restart === 'same' ? train.seed : 'vallee-' + rid(), level: pick ? pick.dataset.newlevel : train.level, turns: [] }; ls.set('train6', train); if (dlg.open) dlg.close(); visit = null; clearTool(); rebuild(); tab = 'conseil'; toast('Entraînement recommencé.'); return show('carte'); }
    if ('train' in d) { mode = 'train'; ls.set('mode', mode); visit = null; clearTool(); rebuild(); return show('carte'); }
    if ('codes' in d) { ls.set('codes', true); return openStore(localStore()); }
    if (d.join) { joinTeam(d.join); return render(); }
    if ('playseason' in d) { joinTeam(me); return show('carte'); }
    if (d.copy) { const t = storeState.teams[me]; return copy(encode(d.copy === 'team' ? { season: storeState.season, team: { id: t.id, name: t.name, color: t.color, turns: t.turns } } : { season: storeState.season })); }
    if ('load' in d) { const p = myTeam().proposal; draft = { year: draft.year, choice: [...p.choice], accept: [...p.accept], modes: { ...p.modes }, price: p.price ?? draft.price, renew: p.renew, staff: { ...p.staff }, actions: structuredClone(p.actions), prio: p.prio.length === 8 ? [...p.prio] : draft.prio }; clearTool(); recompute(); toast('Proposition chargée.'); return render(); }
    if ('propose' in d) {
      dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Proposer à l’équipe</h2><p>Vos coéquipiers pourront charger ces choix, les modifier ou les valider.</p></div><form class="db" id="f-prop" style="max-width:none"><label for="p-by">Votre prénom<input id="p-by" maxlength="24" required value="${esc(ls.get('by', ''))}"></label><label for="p-note">Votre argument<input id="p-note" maxlength="140"></label><div class="row"><button type="button" data-close>Annuler</button><button class="go">Proposer</button></div></form>`;
      return dlg.showModal();
    }
  });
  $('#map').addEventListener('keydown', e => { const g = e.target.closest('.pick'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(+g.dataset.i); const b = $('#inspector button.go'); if (b) b.focus(); } });
  let busy = false;
  document.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true; const v = id => document.getElementById(id).value.trim();
    try {
      if (e.target.id === 'f-end') { const by = mode === 'season' ? v('e-by') : '', note = mode === 'season' ? v('e-note') : ''; if (by) ls.set('by', by); await endYear(note, by); }
      if (e.target.id === 'f-prop') { ls.set('by', v('p-by')); await store.propose(me, { ...draft, by: v('p-by'), note: v('p-note') }); dlg.close(); toast('Proposition envoyée.'); }
      if (e.target.id === 'f-season') {
        const g = k => e.target.querySelector('#' + k);
        await store.createSeason(cleanSeason({ v: 6, level: g('n-level').value, name: g('n-name').value, total: g('n-total').value, start: g('n-start').value, pace: g('n-pace').value, weekends: g('n-we').checked, seed: 's' + rid() }));
        me = null; ls.set('me', null); toast('Saison lancée. Créez les équipes.');
      }
      if (e.target.id === 'f-team') {
        const id = 't' + rid(), t = { id, name: v('t-name'), color: v('t-color'), turns: [], proposal: null };
        await store.saveTeam(t); storeState.teams[id] = t; joinTeam(id); document.getElementById('t-name').value = ''; drawSeason();
      }
      if (e.target.id === 'f-code') {
        const o = decode(v('c-code'));
        if (!o) toast('Code illisible. Copiez-le en entier, de EAU6. jusqu’à la fin.');
        else if (storeState.season && storeState.season.seed !== o.season.seed) toast('Ce code vient d’une autre saison.');
        else {
          if (!storeState.season) await store.createSeason(o.season);
          if (o.team) { const old = storeState.teams[o.team.id]; if (!old || o.team.turns.length > old.turns.length || (o.team.turns.length === old.turns.length && E.pending(storeState.season, old.turns) && !E.pending(storeState.season, o.team.turns))) { await store.saveTeam(o.team); storeState.teams[o.team.id] = o.team; } }
          document.getElementById('c-code').value = ''; if (cur && mode === 'season') rebuild(); render(); toast(o.team ? `Équipe « ${o.team.name} » à jour.` : 'Saison importée.');
        }
      }
    } catch (err) { failed(err); } finally { busy = false; }
  });

  // ---------- Démarrage ----------
  function openStore(s) {
    store = s; storeState = { season: null, teams: {} }; storeMsg = '';
    s.watch(n => {
      if (store !== s) return;
      const before = me && storeState.teams[me] ? storeState.teams[me].turns.length : -1, seed = storeState.season && storeState.season.seed;
      storeState = n; storeMsg = ''; storeReady = true;
      if (mode === 'season' && (!n.season || (seed && n.season.seed !== seed))) { mode = 'train'; visit = null; clearTool(); rebuild(); if (view === 'carte') view = 'saison'; }
      const t = n.teams[me];
      if (t && ls.get('mode', '') === 'season' && mode !== 'season') { mode = 'season'; clearTool(); rebuild(); }
      else if (t && mode === 'season' && !visit && (t.turns.length !== (draft ? draft.year : before) || E.pending(n.season, t.turns) !== wait)) { clearTool(); rebuild(); }
      render();
    }, m => { if (store === s) { storeMsg = m; render(); } });
  }
  drawGround(); rebuild();
  $('#r-types').innerHTML = Object.entries(E.TYPES).map(([k, t]) => `<div><svg viewBox="-24 -30 48 50" aria-hidden="true">${srcArt({ type: k }, 0, 0, true)}</svg><h3>${t.name}</h3><p>${TYPE_NOTE[k]}</p><p class="small">${eur(E.srcCost(k, t.def))} pour ${nf(t.def, 0)} m³/jour, ${t.delay ? t.delay + ' an' + (t.delay > 1 ? 's' : '') + ' de travaux' : 'en service la même année'}</p></div>`).join('');
  const row = c => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`;
  $('#r-prices').innerHTML = [...Object.values(E.SIZES).map(d => [`Conduite ${d.name}`, `${d.ml} € par mètre posé`, `${nf(d.cap)} m³/jour`]), ...Object.values(E.TANKS).map(t => [`Réservoir ${t.name}`, eur(t.cost), `${nf(t.cost / t.vol * 1000, 0)} € par m³`]), ...E.STAGES.map(p => [`Usine : ${p.name}`, `${eur(p.base)} + ${nf(p.per * 1000, 0)} € par m³/jour`, `puis ${cents(p.op)} €/m³`]), ...Object.values(E.MEASURES).map(m => [m.name, eur(m.cost), `puis ${m.yr} k€ par an`]), ['Agent', `${E.COST.staff} k€ par an`, 'charges comprises'], ['Électricité', `${cents(E.COST.kwh)} € par kWh`, 'dessalement : 3,6 kWh/m³']].map(row).join('');
  $('#r-score').innerHTML = Object.entries(CRIT).map(([k, c]) => `<div style="border-top:8px solid ${c.c}"><h3>${c.name}, ${Math.round(E.WEIGHTS[k] * 100)} %</h3><p>${c.long}</p></div>`).join('');
  $('#r-events').innerHTML = Object.values(E.EVENTS).map(v => `<div><dt>${v.name}</dt><dd>${v.text}</dd></div>`).join('');

  me = ls.get('me', null);
  bots();
  function boot(d) {
    if (d && d.view && document.getElementById(d.view)) view = d.view;
    render();
    const ms = $('#mapscroll'); ms.scrollLeft = (ms.scrollWidth - ms.clientWidth) * .8; // sur mobile, cadrer Montrive
    const cl = globalThis.claude;
    if (cl && cl.use && !ls.get('codes', false)) cl.use('db').then(db => { if (!store) openStore(db ? dbStore(db) : localStore()); }).catch(() => { if (!store) openStore(localStore()); });
    else openStore(localStore());
  }
  const hot = globalThis.claude && globalThis.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ view }));
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
}
