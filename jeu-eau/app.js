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
    continuite: { name: 'Continuité', c: '#e9a800', long: 'Habitants servis pendant la crise, et si le plus gros captage s’arrête.' },
    qualite: { name: 'Qualité', c: '#2b7de0', long: 'Eau conforme, issue de captages protégés.' },
    confiance: { name: 'Adhésion', c: '#7a4fd0', long: 'Humeur des communes, pondérée par leurs habitants. Sous 30, aides réduites ; sous 20, un seul chantier par an.' },
    finances: { name: 'Finances', c: '#e2563a', long: 'Années nécessaires pour rembourser la dette, marge dégagée et renouvellement du réseau.' },
    milieu: { name: 'Milieu', c: '#3f9a4a', long: 'Rivière en été, nappes, électricité, zones humides et fuites.' }
  };
  const ICON = {
    src: '<path d="M16 3c5 7 8 11 8 16a8 8 0 0 1-16 0c0-5 3-9 8-16z" fill="#0f7f8c"/><path d="M12 19a4 4 0 0 0 4 4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>',
    pipe: '<path d="M3 11h12a5 5 0 0 1 5 5v13" stroke="#0a5a66" stroke-width="8" fill="none"/><path d="M3 11h12a5 5 0 0 1 5 5v13" stroke="#8fe0e6" stroke-width="3" fill="none"/><path d="M4 5v12M14 25h12" stroke="#0a5a66" stroke-width="3"/>',
    res: '<path d="M10 15v14M22 15v14M10 23h12" stroke="#0a5a66" stroke-width="3"/><path d="M5 7h22v7a11 5 0 0 1-22 0z" fill="#0f7f8c"/><path d="M4 8 16 2l12 6z" fill="#b93419"/>',
    prot: '<path d="M16 3l11 4v8c0 8-5 12-11 14C10 27 5 23 5 15V7z" fill="#3f9a4a"/><path d="M11 16l4 4 7-8" stroke="#fff" stroke-width="3" fill="none"/>',
    leak: '<path d="M2 13h11l3 4 3-4h11" stroke="#0a5a66" stroke-width="7" fill="none"/><path d="M16 20c2 3 4 5 4 7a4 4 0 0 1-8 0c0-2 2-4 4-7z" fill="#b93419"/>'
  };
  const icon = k => `<svg viewBox="0 0 32 32" aria-hidden="true">${ICON[k]}</svg>`;

  // ---------- État ----------
  let store = null, storeState = { season: null, teams: {} }, storeMsg = '', storeReady = false;
  let mode = 'train', view = 'carte', me = null, visit = null;
  let train = ls.get('train3', null);
  if (!train || !Array.isArray(train.turns)) train = { seed: 'vallee-1', level: 'confirme', turns: [] };
  let draft = null, base = null, cur = null, startEval = null;   // brouillon de l'année, état avant et après brouillon
  let tool = null, kind = 'alluviale', sel = null, from = null, to = null, size = 2, plant = 0, tank = 2, loan = { m: 1500, y: 20 }, opts = [], pickRoute = 0, tab = 'conseil';
  let cal = [], wait = false;   // wait : une crise attend la riposte de l'équipe

  const TRAIN = () => ({ name: 'Entraînement ' + E.LEVELS[train.level].name.toLowerCase(), seed: train.seed, level: train.level, total: 10, pace: 'libre' });
  const season = () => mode === 'season' ? storeState.season : TRAIN();
  const myTeam = () => mode === 'season' ? storeState.teams[me] || null : { id: 'moi', name: 'Votre syndicat', color: COLORS[0], turns: train.turns };
  const shown = () => visit || myTeam();
  const over = () => { const s = season(), t = myTeam(); return !!t && t.turns.length >= s.total && !E.pending(s, t.turns); };
  const settled = (s, t) => E.pending(s, t.turns) ? t.turns.slice(0, -1) : t.turns;
  const canPlay = () => { const s = season(), t = myTeam(); return !visit && t && !wait && t.turns.length < Math.min(s.total, opened(s)); };
  const draftKey = () => 'draft3.' + (mode === 'train' ? 'train.' + train.seed : storeState.season.seed + '.' + me);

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
    clearTool();
    if (a.t === 'src') { sel = a.at; const near = E.components(cur.pipes).has(a.at); if (!near) autoLink(a.at); }
    render();
  }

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
    const ring = s.prot ? `<ellipse cx="${x}" cy="${y + 5}" rx="23" ry="16" fill="none" stroke="#1d7a4c" stroke-width="3" stroke-dasharray="5 4"/>` : '';
    const b = '#fffaf0', d = '#063d47';
    const art = {
      nappe: `<path d="M${x - 9} ${y + 11}l5-31h8l5 31" fill="none" stroke="${d}" stroke-width="3"/><path d="M${x - 7} ${y}h14M${x - 5} ${y - 10}h10" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y + 6}h26v8h-26z" fill="${b}" stroke="${d}" stroke-width="2"/>`,
      alluviale: `<path d="M${x - 12} ${y - 4}v13a12 5 0 0 0 24 0v-13" fill="${b}" stroke="${d}" stroke-width="2"/><ellipse cx="${x}" cy="${y - 4}" rx="12" ry="5" fill="#3fb7d1" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y - 13}l13-9 13 9z" fill="#b93419"/><path d="M${x - 10} ${y - 13}v9M${x + 10} ${y - 13}v9" stroke="${d}" stroke-width="2"/>`,
      surface: `<path d="M${x - 14} ${y + 10}v-20h28v20z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 17} ${y - 10}l17-10 17 10z" fill="#0a5a66"/><path d="M${x - 8} ${y + 10}a8 8 0 0 1 16 0z" fill="#3fb7d1" stroke="${d}" stroke-width="2"/>`,
      dessalement: `<path d="M${x - 17} ${y + 10}v-13h34v13z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 15} ${y - 3}a6 9 0 0 1 12 0zM${x + 2} ${y - 3}a6 9 0 0 1 12 0z" fill="#8fe0e6" stroke="${d}" stroke-width="2"/><path d="M${x - 12} ${y + 4}h24" stroke="#ff6a4d" stroke-width="3"/>`,
      achat: `<path d="M${x - 16} ${y + 10}v-16h32v16z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 11} ${y + 2}h20m-6-6 6 6-6 6" stroke="#b93419" stroke-width="4" fill="none"/>`
    }[s.type];
    return ring + art + (on ? '' : `<rect x="${x + 13 - why.length * 4}" y="${y - 23}" width="${why.length * 8 + 8}" height="17" rx="8.500" fill="${why === '!' ? '#b93419' : '#063d47'}" stroke="#fff" stroke-width="2"/><text x="${x + 17}" y="${y - 10}" font-size="12" fill="#fff">${why}</text>`);
  }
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
  const line = p => 'M' + p.map(i => ctr(i).map(v => v.toFixed(1)).join(' ')).join('L');

  function targets() {
    if (!canPlay()) return [];
    if (tool === 'src') return order.filter(i => E.siteOk(kind, i) && !cur.sources.some(s => s.at === i) && !cur.tanks.some(t => t.at === i)).map(i => [i, E.grade(E.rawQuality(kind, i, cur.bio ? 0 : cur.year))]);
    if (tool === 'res') return order.filter(i => E.onNetwork(cur, i) && !wet(i) && !E.townAt[i] && !cur.sources.some(s => s.at === i) && !cur.tanks.some(t => t.at === i)).map(i => [i, '+' + nf(tankGain(i).total, 0)]);
    if (tool === 'prot') return cur.sources.filter(s => !s.prot && s.f).map(s => [s.at, '']);
    if (tool === 'pipe') {
      const net = E.components(cur.pipes);
      return order.filter(i => i !== from && (E.townAt[i] || cur.sources.some(s => s.at === i) || net.has(i))).map(i => [i, '']);
    }
    return [];
  }
  function drawMap() {
    const ev = E.evaluate(cur), flow = ev.summer, comp = E.components(cur.pipes);
    let s = ground;
    const edges = [...cur.pipes].map(([k, d]) => { const e = k.split('-').map(Number), q = flow.load.get(k) || 0; return { p: line(e), w: [0, 4, 7, 10, 14][d], full: q >= E.SIZES[d].cap * .97, on: q > .01 }; });
    s += `<g fill="none" stroke-linecap="round" style="pointer-events:none">${edges.map(e => `<path d="${e.p}" stroke="#063d47" stroke-width="${e.w + 5}"/>`).join('')}${edges.map(e => `<path d="${e.p}" stroke="${e.full ? '#ff6a4d' : '#8fe0e6'}" stroke-width="${e.w}"/>`).join('')}<path class="flow" d="${edges.filter(e => e.on).map(e => e.p).join('')}" stroke="#0a5a66" stroke-width="2.500"/></g>`;
    opts.forEach((o, k) => { if (k !== pickRoute) s += `<path d="${line(o.path)}" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="2 8" stroke-linecap="round" style="pointer-events:none"/>`; });
    if (opts[pickRoute]) s += `<path d="${line(opts[pickRoute].path)}" fill="none" stroke="#b93419" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"/><path d="${line(opts[pickRoute].path)}" fill="none" stroke="#ffd45c" stroke-width="4" stroke-dasharray="8 7" style="pointer-events:none"/>`;
    s += '<g style="pointer-events:none">' + [...cur.tanks.map(t => [t.at, () => resArt(...ctr(t.at))]), ...cur.sources.map(o => [o.at, () => srcArt(o, ...ctr(o.at), comp.has(o.at) && o.ready <= cur.year, o.ready > cur.year ? 'an ' + (o.ready + 1) : '!')]), ...E.TOWNS.map(t => [t.at, () => townArt(t, ...ctr(t.at))])]
      .sort((a, b) => a[0] - b[0]).map(x => x[1]()).join('') + '</g>';
    if (tool !== 'pipe' || to === null) s += targets().map(([i, l]) => {
      const [x, y] = ctr(i); const nm = E.townAt[i] ? E.townAt[i].name : TNAME[E.TERRAIN[i]];
      return `<g class="pick" data-i="${i}" tabindex="0" role="button" aria-label="${nm}, altitude ${E.ALT[i] * 60} m${tool === 'src' ? ', qualité ' + l : ''}"><polygon points="${hex(x, y, S - 3)}"/>${l ? `<text x="${x}" y="${y + 6}" font-size="${l.length > 1 ? 13 : 20}" fill="#063d47">${l}</text>` : ''}</g>`;
    }).join('');
    if (sel !== null) s += `<polygon points="${hex(...ctr(sel), S - 1)}" fill="none" stroke="#b93419" stroke-width="4" style="pointer-events:none"/>`;
    s += E.TOWNS.map(t => {
      const [x, y] = ctr(t.at), v = ev.served[t.id], w = t.name.length * 7.3 + 48;
      const c = v > .995 ? '#1d7a4c' : v > 0 ? '#a35c00' : '#b93419', yy = y + 21;
      const cx = Math.max(w / 2 + 2, Math.min(718 - w / 2, x));
      return `<g style="pointer-events:none"><rect x="${cx - w / 2}" y="${yy}" width="${w}" height="18" rx="9" fill="#fffaf0" stroke="#063d47" stroke-width="1"/><text x="${cx - 16}" y="${yy + 13.5}" font-size="12.5" fill="#12333a">${t.name}</text><rect x="${cx + w / 2 - 35}" y="${yy + 1}" width="34" height="16" rx="8" fill="${c}"/><text x="${cx + w / 2 - 18}" y="${yy + 13}" font-size="11.5" fill="#fff">${Math.round(v * 100)}%</text></g>`;
    }).join('');
    $('#map').innerHTML = s;
  }

  // ---------- Panneaux ----------
  const TOOLS = [['src', 'Captage', 'dès 0,5 M€'], ['pipe', 'Conduite', 'au mètre'], ['res', 'Réservoir', 'dès 450 k€'], ['prot', 'Protéger', '180 k€'], ['leak', 'Fuites', '140 k€']];
  const seg = (attr, all, on, dis = '') => `<div class="seg" style="grid-template-columns:repeat(${Object.keys(all).length},minmax(0,1fr))">${Object.entries(all).map(([k, t]) => `<button data-${attr}="${k}" aria-pressed="${String(on) === k}"${dis}>${t.name}</button>`).join('')}</div>`;
  const TYPE_NOTE = {
    nappe: 'Pure et régulière. La nappe est partagée : trop de forages la vident.',
    alluviale: 'Rapide et bon marché. Craint les crues.',
    surface: 'Gros débit, moins d’eau l’été. Filtration obligatoire.',
    dessalement: 'Insensible à la météo. Très gourmande en électricité, elle livre une eau déjà traitée.',
    achat: 'Eau déjà traitée, achetée 0,95 €/m³. Le voisin en vend 3 500 m³/jour au plus, et réduit en cas de sécheresse.'
  };
  const opt = (attrs, on, title, right, sub, extra = '') => `<button class="opt" ${attrs} aria-pressed="${on}"${extra}><b>${title}</b><em>${right}</em><span>${sub}</span></button>`;
  function placeName(i) {
    if (E.townAt[i]) return E.townAt[i].name;
    const s = cur.sources.find(s => s.at === i); if (s) return E.TYPES[s.type].short;
    return cur.tanks.some(t => t.at === i) ? 'Réservoir' : TNAME[E.TERRAIN[i]];
  }
  const cents = v => Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Besoin quotidien qu'un nouveau réservoir couvrirait, commune par commune.
  function tankGain(at) {
    const now = E.cover(cur), then = E.cover({ ...cur, tanks: [...cur.tanks, { at, v: tank }] });
    const towns = E.TOWNS.map(t => ({ t, from: now[t.id], to: then[t.id], q: (then[t.id] - now[t.id]) * E.need(t, cur) })).filter(x => x.q > 1);
    return { towns, total: towns.reduce((s, x) => s + x.q, 0) };
  }
  function drawInspector() {
    const el = $('#inspector'), play = canPlay(); let h = '';
    const go = (a, label) => { const v = E.check(cur, a); return `${v.gross > 0 ? `<p class="small">Coût ${eur(v.gross)}${v.aid ? `, aide de l’Agence de l’eau ${eur(v.aid)}` : E.aidOk(cur) ? '' : '. Aucune aide : il faut un prix d’au moins 1,80 €/m³ et 0,6 % de renouvellement'}.</p>` : ''}${v.error ? `<p class="warn">${v.error}</p>` : `<button class="go" data-do='${JSON.stringify(a)}'>${label} : ${eur(v.cost)}</button>`}`; };
    if (tool === 'src') {
      const T = E.TYPES[kind];
      h = `<h2>Nouvelle ressource</h2><div class="opts">${Object.entries(E.TYPES).map(([k, t]) => opt(`data-kind="${k}"`, k === kind, t.name, eur(t.cost), k === kind ? `${TYPE_NOTE[k]} ${nf(t.cap)} m³/jour, ${t.delay ? `en service dans ${t.delay} an${t.delay > 1 ? 's' : ''}` : 'en service cette année'}.` : `${nf(t.cap)} m³/jour`)).join('')}</div>`;
      if (sel !== null && E.siteOk(kind, sel)) {
        const q = E.rawQuality(kind, sel, cur.bio ? 0 : cur.year), min = E.plantFor(cur, kind, q), aq = E.aquiferOf({ type: kind, at: sel }), f = min ? (plant || min) : 0;
        h += `<dl class="facts">${min ? `<dt>Eau brute</dt><dd>classe ${E.grade(q)}</dd>` : ''}<dt>Altitude</dt><dd>${E.ALT[sel] * 60} m</dd>${aq ? `<dt>Ressource</dt><dd>${E.AQUIFERS[aq].name}, niveau ${pct(cur.aquifers[aq])}</dd>` : ''}</dl>`;
        if (min) h += `<h3>Traitement</h3>${seg('plant', { 1: E.PLANTS[1], 2: E.PLANTS[2], 3: E.PLANTS[3], 4: E.PLANTS[4] }, f)}<p class="small">${eur(E.plantCost(kind, f))}, puis ${cents(E.PLANTS[f].op)} €/m³.</p>${f < min ? `<p class="warn">Insuffisant : l’eau serait non conforme. Il faut au moins ${E.PLANTS[min].name.toLowerCase()}.</p>` : ''}`;
        h += go(min ? { t: 'src', k: kind, at: sel, f } : { t: 'src', k: kind, at: sel }, 'Construire');
      } else h += `<p>${kind === 'achat' ? 'Le voisin est au sud : choisissez une case surlignée au bord de la carte.' : 'Choisissez une case surlignée. La lettre donne la classe de l’eau brute, de A à E.'}</p>`;
    } else if (tool === 'pipe') {
      h = '<h2>Nouvelle conduite</h2>';
      h += seg('size', E.SIZES, size) + `<p class="small">Jusqu’à ${nf(E.SIZES[size].cap)} m³/jour, ${E.SIZES[size].ml} € par mètre posé.</p>`;
      if (from === null) h += '<p>Touchez le point de départ : captage, commune ou conduite. Une conduite corail est saturée.</p>';
      else if (to === null) h += `<p>Départ : <b>${placeName(from)}</b>. Touchez l’arrivée. Deux points déjà reliés ? Vous pourrez élargir ou créer une boucle.</p>`;
      else {
        h += `<p>De <b>${placeName(from)}</b> à <b>${placeName(to)}</b> :</p>`;
        h += opts.length ? `<div class="opts">${opts.map((o, k) => opt(`data-route="${k}"`, k === pickRoute, o.name, eur(o.cost),
          `${o.why} ${o.km} km de travaux, ${o.climb} m de dénivelé. ${o.river ? 'Franchit la rivière : coupée en cas de crue. ' : ''}${o.wet ? 'Abîme une zone humide. ' : ''}`)).join('')}</div>${go({ t: 'pipe', p: opts[pickRoute].path, d: size }, 'Lancer les travaux')}` : '<p class="warn">Rien à construire à ce diamètre : choisissez plus gros.</p>';
      }
    } else if (tool === 'res') {
      h = `<h2>Réservoir</h2>${seg('tank', E.TANKS, tank)}<p>Il se remplit la nuit et sert les communes à l’heure de pointe. Sans lui, vos captages et vos conduites doivent fournir <b>35 % de débit en plus</b>. Pendant une panne, une rupture ou une crue, il tient 70 % du besoin couvert.</p><p class="small">Il couvre ${nf(E.TANKS[tank].vol * E.TURN, 0)} m³/jour de besoin, pour les communes à 8 km de conduite au plus et 60 m plus hautes que lui au plus. Les chiffres de la carte donnent le besoin nouvellement couvert.</p>`;
      if (sel !== null && E.onNetwork(cur, sel)) { const g = tankGain(sel); h += g.towns.length ? `<dl class="facts">${g.towns.map(x => `<dt>${x.t.name}</dt><dd>couverte de ${pct(x.from)} à ${pct(x.to)}</dd>`).join('')}</dl>` : '<p class="warn">Aucune commune à couvrir d’ici : trop loin, trop haute ou déjà couverte.</p>'; }
      if (sel !== null && E.onNetwork(cur, sel)) h += go({ t: 'res', at: sel, v: tank }, 'Construire');
    } else if (tool === 'prot') {
      h = '<h2>Protéger un captage</h2><p>Périmètre de protection et contrats avec les agriculteurs, puis 15 k€ par an. L’eau brute cesse de se dégrader et les pesticides ne ferment plus le captage.</p>';
      if (sel !== null && cur.sources.some(s => s.at === sel)) h += go({ t: 'prot', at: sel }, 'Protéger ce captage');
    } else if (tool === 'leak') {
      h = `<h2>Chasse aux fuites</h2><p>Rendement actuel : <b>${nf(cur.rend)} %</b>, pour environ 80 % en moyenne en France. Une campagne regagne 1,8 point, jusqu’à 90 %.</p>${go({ t: 'leak' }, 'Lancer la campagne')}`;
    } else if (sel !== null) {
      const i = sel, t = E.townAt[i], s = cur.sources.find(s => s.at === i), v = cur.tanks.find(t => t.at === i), ev = E.evaluate(cur), comp = E.components(cur.pipes);
      h = `<h2>${placeName(i)}</h2><dl class="facts">`;
      if (t) h += `<dt>Type</dt><dd>${t.kind}, ${nf(t.pop)} habitants</dd><dt>Besoin</dt><dd>${nf(E.need(t, cur), 0)} m³/jour, ${nf(E.need(t, cur) * t.ete, 0)} l’été</dd><dt>Servie</dt><dd>${pct(ev.winter.served[t.id])} l’hiver, ${pct(ev.summer.served[t.id])} l’été</dd><dt>Réservoir</dt><dd>couvre ${pct(ev.cover[t.id])} du besoin</dd><dt>Prix toléré</dt><dd>${cents(t.max)} €/m³</dd><dt>Adhésion</dt><dd>${Math.round(cur.mood[t.id])}${cur.gone[t.id] > cur.year ? `, a quitté le syndicat jusqu’à l’an ${cur.gone[t.id] + 1}` : ''}</dd>`;
      if (s) { const need = E.plantFor(cur, s.type, s.q); h += `<dt>Débit d’été</dt><dd>${s.ready > cur.year ? `en chantier, prêt l’an ${s.ready + 1}` : `${nf(ev.summer.used.get(s) || 0, 0)} sur ${nf(E.capacity(cur, s, { summer: true }), 0)} m³/jour`}</dd>${s.f ? `<dt>Eau brute</dt><dd>classe ${E.grade(s.q)}${s.prot ? ', protégée' : ', se dégrade'}</dd><dt>Traitement</dt><dd class="${s.f < need ? 'down' : ''}">${E.PLANTS[s.f].name}${s.f < need ? ', insuffisant' : ''}</dd>` : ''}`; }
      if (v) h += `<dt>Volume</dt><dd>${E.TANKS[v.v].name}</dd>`;
      h += `<dt>Terrain</dt><dd>${TNAME[E.TERRAIN[i]]}, ${E.ALT[i] * 60} m</dd></dl>`;
      if (play && s && s.f && s.f < 4) h += `<h3>Moderniser le traitement</h3>` + [1, 2, 3, 4].filter(f => f > s.f).map(f => { const c = E.check(cur, { t: 'treat', at: i, f }); return `<button data-do='${JSON.stringify({ t: 'treat', at: i, f })}'${c.error ? ' disabled' : ''}>${E.PLANTS[f].name} : ${eur(c.cost ?? E.plantCost(s.type, f))}</button>`; }).join('');
      if (play && (t || s)) h += `<div class="row">${!comp.has(i) ? '<button class="go" data-pipe>Raccorder au réseau</button>' : ''}${s && !s.prot && s.f ? '<button data-tool="prot">Protéger</button>' : ''}</div>`;
    } else if (visit) h = `<h2>Réseau de ${esc(visit.name)}</h2><p>Vous regardez une autre équipe, en lecture seule. Touchez une case pour les détails.</p><button data-back>Revenir à mon réseau</button>`;
    else if (wait) h = `<h2>${cal[base.years.length].hit.map(k => E.EVENTS[k].name).join(' et ')}</h2><p>La crise est là. L’année ne sera close qu’après votre riposte.</p><button class="go" data-crisis>Ouvrir la cellule de crise</button>`;
    else if (over()) h = `<h2>Mandat terminé</h2><p>Votre score final : <b>${base.total} sur 1000</b>. Comparez vos réseaux depuis le classement.</p><button class="go" data-view="classement">Voir le classement</button>${mode === 'train' ? '<button data-askrestart>Nouvel entraînement</button>' : ''}`;
    else if (!play) h = `<h2>Année validée</h2><p>La suivante ouvre le <b>${dateFr(dateOf(season(), myTeam().turns.length))}</b>.</p><button data-view="classement">Voir le classement</button>`;
    else if (!base.years.length) h = `<h2>Votre premier mandat</h2><p>Montrive est la seule commune raccordée, par une vieille prise d’eau qui s’use. Sept autres attendent, et le budget ne suffira pas à tout.</p><p>Commencez par trancher les <b>dossiers du conseil</b>, sous la carte.</p>${mode === 'train' ? '<h3>Difficulté</h3>' + seg('level', E.LEVELS, train.level) : ''}`;
    else h = '<h2>À vous de jouer</h2><p>Choisissez un chantier sous la carte, ou touchez une case pour l’examiner.</p>';
    el.innerHTML = h;
  }
  const LABEL = a => a.t === 'src' ? E.TYPES[a.k].name : a.t === 'treat' ? `Traitement : ${E.PLANTS[a.f].name.toLowerCase()}` : a.t === 'pipe' ? `Conduite vers ${placeName(a.p.at(-1))}` : a.t === 'res' ? 'Réservoir' : a.t === 'prot' ? 'Périmètre de protection' : a.t === 'loan' ? `Emprunt sur ${a.y} ans` : 'Chasse aux fuites';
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
  const TABS = { conseil: 'Conseil', previsions: 'Prévisions', ressources: 'Ressources', communes: 'Communes', finances: 'Finances', agents: 'Agents' };
  function drawTabs() {
    const n = canPlay() ? undone() : 0, e = E.evaluate(cur), alert = {
      conseil: n, ressources: cur.sources.filter(s => s.ready <= cur.year && !E.conform(cur, s)).length + Object.values(cur.aquifers).filter(l => l < .6).length,
      communes: E.TOWNS.filter(t => cur.member[t.id] && e.moods[t.id].after < 25).length, finances: cur.money + e.net < 0 ? 1 : 0, agents: E.crew(cur) < .85 ? 1 : 0 };
    $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${t}${alert[k] ? ` <i>${alert[k]}</i>` : ''}</button>`).join('');
    const dis = canPlay() ? '' : ' disabled'; $('#panel').innerHTML = { conseil: tabCouncil, previsions: tabForecast, ressources: tabSources, communes: tabTowns, finances: tabMoney, agents: tabStaff }[tab](e, dis);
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
  function tabForecast() {
    const y = base.years.length, tot = season().total, c = cal[Math.min(y, tot - 1)];
    const risk = (k, name, hint) => { const e = E.evaluate(cur, k), d = Math.round(e.trustAfter - E.trust(cur)); return `<div class="risk"><h3>${name}</h3><b class="big">${pct(e.crisis.share)}</b><p class="small">${hint} ${pct(e.crisis.share)} des habitants auraient de l’eau, adhésion ${plus(d) || 'stable'}, solde de l’année ${plus(e.net, eur)}.</p></div>`; };
    const items = cal.map((c, i) => c.rule && [i, E.RULES[c.rule].name, E.RULES[c.rule].text]).filter(Boolean); items.push([tot - 1, 'Double crise', 'Les deux aléas du dernier bulletin frappent en même temps.']);
    return (canPlay() ? `<section><h2>Bulletin de l’an ${y + 1}</h2>` + (c.double ? `<p class="warn">Dernière année : les deux crises frappent ensemble.</p>${risk(c.hit, c.pair.map(k => E.EVENTS[k].name).join(' + '), c.pair.map(k => E.EVENTS[k].hint).join(' '))}` : `<p>Un de ces deux scénarios se produira.</p>` + c.pair.map(k => risk(k, E.EVENTS[k].name, E.EVENTS[k].hint)).join('')) + '</section>' : '')
      + `<section><h2>À l’horizon</h2>${items.map(([i, n, t]) => `<div class="risk"><h3>${n}</h3><b>${i <= y ? 'En vigueur' : 'An ' + (i + 1)}</b><p class="small">${t}</p></div>`).join('')}<p class="small">Chaque année : besoins +1,2 %, rivière −1,5 %, recharge des nappes −1,2 %. L’ancienne prise d’eau perd 5 % de débit par an.</p></section>`;
  }
  function tabSources(e, dis) {
    return `<section class="wide"><h2>Captages</h2><p class="small">Réserve : rappelé en crise seulement. Forcé : +25 %.</p>${cur.sources.map(s => { const need = E.plantFor(cur, s.type, s.q), late = s.ready > cur.year;
      return `<div class="src"><button class="link" data-look="${s.at}">${E.TYPES[s.type].short}${s.old ? ' (ancienne)' : ''}</button><span class="small">${late ? `prêt l’an ${s.ready + 1}` : `${nf(e.summer.used.get(s) || 0, 0)} sur ${nf(E.capacity(cur, s, { summer: true }), 0)} m³/j l’été`}${s.f ? `, eau brute ${E.grade(s.q)}, ${E.PLANTS[s.f].name.toLowerCase()}` : ''}${s.prot ? ', protégé' : ''}${s.f < need ? ' <b class="warn">Non conforme</b>' : ''}</span>${seg(`mode="${s.at}" data-to`, E.MODES, s.mode, dis)}</div>`; }).join('')}</section>
      <section><h2>Nappes</h2>${Object.entries(E.AQUIFERS).map(([k, a]) => `<div class="g"><p><b>${a.name}</b><b>${pct(cur.aquifers[k])}</b></p><div class="bar"><i style="width:${cur.aquifers[k] * 100}%;background:#2b7de0"></i></div><small class="${e.draw[k] > e.recharge[k] ? 'down' : ''}">${nf(e.draw[k], 0)} m³/jour pompés, recharge ${nf(e.recharge[k], 0)}</small></div>`).join('')}<p class="small">Au-delà de la recharge, le niveau baisse. Sous 60 %, les captages perdent du débit.</p></section>`;
  }
  function tabTowns(e, dis) {
    return `<section class="wide"><h2>Communes</h2><p class="small">Quand l’eau ou le débit manque, le haut de la liste est servi d’abord. Une commune raccordée qui tombe sous 12 d’adhésion quitte le syndicat pour trois ans.</p><ol class="prio">${cur.prio.map((k, i) => { const t = E.TOWNS.find(t => t.id === k), m = e.moods[k], d = Math.round(m.after - cur.mood[k]), worst = m.parts.filter(x => x[0] !== 'Retour à la normale').sort((a, b) => a[1] - b[1])[0];
      return `<li><b>${i + 1}</b><span><button class="link" data-look="${t.at}">${t.name}</button><small>${nf(t.pop)} hab., servie à ${pct(e.served[k])}, réservoir ${pct(e.cover[k])}, prix toléré ${cents(t.max)} €</small></span><span class="pc"><b class="${m.after < 25 ? 'down' : ''}">${Math.round(m.after)}</b> <small class="${d < 0 ? 'down' : 'up'}">${plus(d)}</small><small class="why">${worst && worst[1] < 0 ? worst[0].toLowerCase() : ''}</small></span><button data-up="${i}" aria-label="Monter ${t.name}"${i && !dis ? '' : ' disabled'}>▲</button><button data-down="${i}" aria-label="Descendre ${t.name}"${i < 7 && !dis ? '' : ' disabled'}>▼</button></li>`; }).join('')}</ol></section>`;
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
  const clearTool = () => { tool = null; sel = null; from = null; to = null; opts = []; };

  function startPipe(i) {
    tool = 'pipe'; from = i; to = null; opts = []; pickRoute = 0; sel = null;
  }
  function choosePipeEnd(i) {
    to = i; opts = E.routes(cur, from, i, size); pickRoute = 0; sel = null;
  }
  function autoLink(i) { // du point isolé vers l'endroit du réseau le moins cher à atteindre
    const net = E.components(cur.pipes), g = net.get(E.TOWNS[0].at), p = E.route(i, n => net.get(n) === g, E.edgeCost);
    startPipe(i); if (p) choosePipeEnd(p.at(-1));
  }

  function tap(i) {
    if (tool === 'pipe' && canPlay()) {
      const ok = targets().some(t => t[0] === i);
      if (from === null) { if (ok) from = i; else toast('Partez d’un captage, d’une commune ou d’une conduite.'); }
      else if (to !== null) startPipe(ok ? i : null);
      else if (i === from) from = null;
      else if (ok) choosePipeEnd(i); else toast('Choisissez une case surlignée.');
    } else if (tool && tool !== 'leak') {
      if (targets().some(t => t[0] === i)) sel = i; else toast('Choisissez une case surlignée.');
    } else { tool = null; sel = sel === i ? null : i; }
    render();
    if (innerWidth <= 1020 && (sel !== null || opts.length)) $('#inspector').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }

  function askEnd() {
    if (undone()) { toast('Tranchez d’abord les dossiers du conseil.'); tab = 'conseil'; drawTabs(); return $('#tabs').scrollIntoView({ block: 'start' }); }
    const idle = cur.sources.filter(s => !E.components(cur.pipes).has(s.at)).length, left = cur.maxWorks - cur.works;
    dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Valider l’an ${draft.year + 1} ?</h2><p>Cette décision est définitive${mode === 'season' ? ' pour toute l’équipe' : ''}.</p></div><form class="db" id="f-end" style="max-width:none">
      ${idle ? '<p class="warn">Un captage n’est pas raccordé : il coûtera sans rien livrer.</p>' : ''}${left > 0 ? `<p>Il vous reste ${left} chantier${left > 1 ? 's' : ''} possible${left > 1 ? 's' : ''} et ${eur(cur.money)}.</p>` : ''}
      ${mode === 'season' ? `<div class="two"><label for="e-by">Votre prénom<input id="e-by" maxlength="24" value="${esc(ls.get('by', ''))}"></label><label for="e-note">Mot pour l’équipe<input id="e-note" maxlength="140" placeholder="Pourquoi ce choix ?"></label></div>` : ''}
      <div class="row"><button type="button" data-close>Encore un instant</button><button class="go">Valider</button></div></form>`;
    dlg.showModal();
  }
  function advice(y) {
    const k = Object.keys(E.WEIGHTS).sort((a, b) => E.WEIGHTS[b] * (100 - y.scores[b]) - E.WEIGHTS[a] * (100 - y.scores[a]))[0];
    const why = { desserte: 'raccorder, produire plus, ou grossir les conduites saturées', continuite: 'une ressource d’un autre type, un réservoir près des communes ou une boucle', qualite: 'protéger vos captages et adapter les traitements', finances: 'dégager plus de marge, moins de dette et renouveler au moins 1,2 % du réseau', milieu: 'le milieu naturel, d’abord ' + (y.impacts.length ? [...y.impacts].sort((a, b) => b[1] - a[1])[0][0].toLowerCase() : 'aucune pression'), confiance: 'l’adhésion des communes, à regarder une par une' }[k];
    return `Là où il reste le plus de points à gagner : ${why}.`;
  }
  function crisis() {
    const y = base.years.length, c = cal[y], n = E.RESPONSES.length;
    const rows = Array.from({ length: n }, (_, k) => [k, E.evaluate(cur, c.hit, k)]);
    dlg.innerHTML = `<div class="dh bad"><p>Cellule de crise, an ${y + 1}</p><h2 id="dlg-t">${c.hit.map(k => E.EVENTS[k].name).join(' et ')}</h2>${c.hit.map(k => `<p>${E.EVENTS[k].text}</p>`).join('')}</div><div class="db"><p>Sans mesure, <b>${pct(rows[0][1].crisis.share)}</b> des habitants auraient de l’eau. Que décidez-vous ?</p><div class="opts">${rows.map(([k, e]) => { const d = Math.round(e.trustAfter - E.trust(cur)); return opt(`data-resp="${k}"`, false, E.RESPONSES[k].name, e.respCost ? '−' + eur(e.respCost) : 'sans frais', `${E.RESPONSES[k].why}<br><b>${pct(e.crisis.share)} servis, adhésion ${plus(d) || 'stable'}, milieu ${Math.round(e.scores.milieu)}, trésorerie finale ${eur(cur.money + e.net)}</b>`); }).join('')}</div></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  }
  let answering = false;
  async function answer(k) {
    if (answering) return; answering = true;
    try {
      const year = base.years.length + 1;
      if (mode === 'train') { train.turns[year - 1].resp = k; ls.set('train3', train); }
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
      <p>${dry.length ? `Pendant la crise, l’eau a manqué à ${dry.map(t => `<b>${t.name}</b>`).join(', ')}.` : 'Aucune commune raccordée n’a manqué d’eau à cause de l’aléa.'}</p>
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
    if (mode === 'train') { train.turns.push(turn); ls.set('train3', train); }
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
    const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.view) return show(d.view);
    if ('close' in d) return dlg.close();
    if ('rank' in d) { dlg.close(); return show('classement'); }
    if (d.tool) { const on = tool === d.tool, keep = d.tool === 'prot' && !b.closest('#tools') ? sel : null; clearTool(); if (!on) { tool = d.tool; sel = keep; } return render(); }
    if (d.tab) { tab = d.tab; drawTabs(); if (!b.closest('#tabs')) $('#tabs').scrollIntoView({ block: 'start' }); const f = document.querySelector(`#tabs [data-tab="${tab}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.plant) { plant = +d.plant; return render(); }
    if (d.tank) { tank = +d.tank; return render(); }
    if (d.loanm) { loan.m = +d.loanm; return render(); }
    if (d.loany) { loan.y = +d.loany; return render(); }
    if (d.renew) { draft.renew = +d.renew; recompute(); return render(); }
    if (d.price) { const [lo, hi] = E.priceRange(cur); draft.price = Math.max(lo, Math.min(hi, Math.round(cur.price * 100 + +d.price) / 100)); recompute(); render(); const f = document.querySelector(`[data-price="${d.price}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.crew) { draft.staff[d.crew] += +d.by; recompute(); render(); const f = document.querySelector(`[data-crew="${d.crew}"][data-by="${d.by}"]`); return f && f.focus({ preventScroll: true }); }
    if (d.size) { size = +d.size; if (to !== null) choosePipeEnd(to); return render(); }
    if (d.choice) { const [n, i] = d.choice.split('.').map(Number); draft.choice[n] = i; recompute(); return render(); }
    if (d.accept) { const i = draft.accept.indexOf(d.accept); if (i >= 0) draft.accept.splice(i, 1); else if (cur.contracts.length >= 3) return toast('Trois contrats en cours au maximum.'); else draft.accept.push(d.accept); recompute(); return render(); }
    if (d.mode) { draft.modes[d.mode] = d.to; recompute(); return render(); }
    if (d.look) { clearTool(); sel = +d.look; render(); return $('#map').scrollIntoView({ block: 'nearest' }); }
    if (d.level) { train = { ...train, level: d.level }; ls.set('train3', train); rebuild(); return render(); }
    if ('crisis' in d) return crisis();
    if (d.resp) return answer(+d.resp);
    if (d.kind) { kind = d.kind; sel = null; plant = 0; return render(); }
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
    if ('restart' in d) { const pick = dlg.open && dlg.querySelector('[data-newlevel][aria-pressed=true]'); ls.set(draftKey(), null); train = { seed: d.restart === 'same' ? train.seed : 'vallee-' + rid(), level: pick ? pick.dataset.newlevel : train.level, turns: [] }; ls.set('train3', train); if (dlg.open) dlg.close(); visit = null; clearTool(); rebuild(); tab = 'conseil'; toast('Entraînement recommencé.'); return show('carte'); }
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
        await store.createSeason(cleanSeason({ v: 3, level: g('n-level').value, name: g('n-name').value, total: g('n-total').value, start: g('n-start').value, pace: g('n-pace').value, weekends: g('n-we').checked, seed: 's' + rid() }));
        me = null; ls.set('me', null); toast('Saison lancée. Créez les équipes.');
      }
      if (e.target.id === 'f-team') {
        const id = 't' + rid(), t = { id, name: v('t-name'), color: v('t-color'), turns: [], proposal: null };
        await store.saveTeam(t); storeState.teams[id] = t; joinTeam(id); document.getElementById('t-name').value = ''; drawSeason();
      }
      if (e.target.id === 'f-code') {
        const o = decode(v('c-code'));
        if (!o) toast('Code illisible. Copiez-le en entier, de EAU1. jusqu’à la fin.');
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
  $('#r-types').innerHTML = Object.entries(E.TYPES).map(([k, t]) => `<div><svg viewBox="-24 -30 48 50" aria-hidden="true">${srcArt({ type: k }, 0, 0, true)}</svg><h3>${t.name}</h3><p>${TYPE_NOTE[k]}</p><p class="small">${eur(t.cost)} hors traitement, ${nf(t.cap)} m³/jour, ${t.delay ? t.delay + ' an' + (t.delay > 1 ? 's' : '') + ' de travaux' : 'en service la même année'}</p></div>`).join('');
  const row = c => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`;
  $('#r-prices').innerHTML = [...Object.values(E.SIZES).map(d => [`Conduite ${d.name}`, `${d.ml} € par mètre posé`, `${nf(d.cap)} m³/jour`]), ...Object.values(E.TANKS).map(t => [`Réservoir ${t.name}`, eur(t.cost), `${nf(t.cost / t.vol * 1000, 0)} € par m³`]), ...E.PLANTS.slice(1).map(p => [`Traitement : ${p.name.toLowerCase()}`, `${p.inv} € par m³/jour`, `puis ${cents(p.op)} €/m³`]), ['Agent', `${E.COST.staff} k€ par an`, 'charges comprises'], ['Électricité', `${cents(E.COST.kwh)} € par kWh`, 'dessalement : 3,6 kWh/m³']].map(row).join('');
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
