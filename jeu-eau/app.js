/* Interface. Aucune règle ici : tout passe par engine.js. */
{
  'use strict';
  const E = globalThis.Eau, { ls, localStore, dbStore, cleanSeason, cleanTeam, encode, decode, dateOf, opened } = globalThis.EauStore;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf = (v, d = 1) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
  const eur = v => nf(v) + ' M€', pct = v => Math.round(v * 100) + ' %';
  const COLORS = ['#ff6a4d', '#f2b705', '#7a4fd0', '#1d9a5f', '#2b7de0', '#d6409f', '#8a5a2b', '#5b6b70'];
  const CRIT = {
    desserte: { name: 'Desserte', c: '#0f7f8c', sub: 'habitants alimentés en année normale', long: 'Part des habitants alimentés en année normale.' },
    continuite: { name: 'Continuité', c: '#e9a800', sub: 'habitants servis en cas de crise', long: 'Part des habitants qui gardent l’eau pendant l’aléa, et si votre plus gros captage s’arrête.' },
    cout: { name: 'Coût de l’eau', c: '#e2563a', sub: 'exploitation et tarif', long: 'Coût d’exploitation par volume livré, corrigé par le tarif choisi.' },
    milieu: { name: 'Milieu naturel', c: '#3f9a4a', sub: 'pression sur les ressources', long: 'Prélèvements, énergie, zones humides, nappes surexploitées et fuites.' }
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
  let train = ls.get('train', null);
  if (!train || !Array.isArray(train.turns)) train = { seed: 'vallee-1', turns: [] };
  let draft = null, base = null, cur = null, startEval = null;   // brouillon de l'année, état avant et après brouillon
  let tool = null, kind = 'alluviale', sel = null, from = null, opts = [], pickRoute = 0;

  const TRAIN = () => ({ name: 'Entraînement', seed: train.seed, total: 10, pace: 'libre' });
  const season = () => mode === 'season' ? storeState.season : TRAIN();
  const myTeam = () => mode === 'season' ? storeState.teams[me] || null : { id: 'moi', name: 'Votre syndicat', color: COLORS[0], turns: train.turns };
  const shown = () => visit || myTeam();
  const over = () => { const s = season(), t = myTeam(); return !!t && t.turns.length >= s.total; };
  const canPlay = () => { const s = season(), t = myTeam(); return !visit && t && t.turns.length < Math.min(s.total, opened(s)); };
  const draftKey = () => 'draft.' + (mode === 'train' ? 'train.' + train.seed : storeState.season.seed + '.' + me);

  function newDraft(year) { return { year, actions: [], tariff: base.state.tariff, prio: [...base.state.prio] }; }
  function rebuild() {
    const s = season(), t = shown(); if (!s || !t) { cur = null; return; }
    base = E.play(s.seed, s.total, t.turns);
    startEval = E.evaluate(base.state);
    const saved = visit ? null : ls.get(draftKey(), null);
    draft = saved && saved.year === t.turns.length && Array.isArray(saved.actions) ? saved : newDraft(t.turns.length);
    recompute();
  }
  function recompute() {
    const s = season(), st = E.play(s.seed, s.total, shown().turns).state;
    E.applySettings(st, draft); draft.actions = draft.actions.filter(a => !E.apply(st, a).error);
    cur = st;
    if (!visit) ls.set(draftKey(), draft);
  }
  function act(a) {
    const v = E.check(cur, a); if (v.error) return toast(v.error);
    draft.actions.push(a); recompute();
    tool = null; opts = []; from = null;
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
  function srcArt(s, x, y, on) {
    const ring = s.prot ? `<ellipse cx="${x}" cy="${y + 5}" rx="23" ry="16" fill="none" stroke="#1d7a4c" stroke-width="3" stroke-dasharray="5 4"/>` : '';
    const b = '#fffaf0', d = '#063d47';
    const art = {
      nappe: `<path d="M${x - 9} ${y + 11}l5-31h8l5 31" fill="none" stroke="${d}" stroke-width="3"/><path d="M${x - 7} ${y}h14M${x - 5} ${y - 10}h10" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y + 6}h26v8h-26z" fill="${b}" stroke="${d}" stroke-width="2"/>`,
      alluviale: `<path d="M${x - 12} ${y - 4}v13a12 5 0 0 0 24 0v-13" fill="${b}" stroke="${d}" stroke-width="2"/><ellipse cx="${x}" cy="${y - 4}" rx="12" ry="5" fill="#3fb7d1" stroke="${d}" stroke-width="2"/><path d="M${x - 13} ${y - 13}l13-9 13 9z" fill="#b93419"/><path d="M${x - 10} ${y - 13}v9M${x + 10} ${y - 13}v9" stroke="${d}" stroke-width="2"/>`,
      surface: `<path d="M${x - 14} ${y + 10}v-20h28v20z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 17} ${y - 10}l17-10 17 10z" fill="#0a5a66"/><path d="M${x - 8} ${y + 10}a8 8 0 0 1 16 0z" fill="#3fb7d1" stroke="${d}" stroke-width="2"/>`,
      dessalement: `<path d="M${x - 17} ${y + 10}v-13h34v13z" fill="${b}" stroke="${d}" stroke-width="2"/><path d="M${x - 15} ${y - 3}a6 9 0 0 1 12 0zM${x + 2} ${y - 3}a6 9 0 0 1 12 0z" fill="#8fe0e6" stroke="${d}" stroke-width="2"/><path d="M${x - 12} ${y + 4}h24" stroke="#ff6a4d" stroke-width="3"/>`
    }[s.type];
    return ring + art + (on ? '' : `<circle cx="${x + 15}" cy="${y - 14}" r="8" fill="#b93419" stroke="#fff" stroke-width="2"/><text x="${x + 15}" y="${y - 9.5}" font-size="13" fill="#fff">!</text>`);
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
    if (tool === 'src') return order.filter(i => E.siteOk(kind, i) && !cur.sources.some(s => s.at === i) && !cur.reservoirs.includes(i)).map(i => [i, E.GRADE[E.rawQuality(kind, i)]]);
    if (tool === 'res') return order.filter(i => E.onNetwork(cur, i) && !wet(i) && !E.townAt[i] && !cur.sources.some(s => s.at === i) && !cur.reservoirs.includes(i)).map(i => [i, 'alt. ' + E.ALT[i]]);
    if (tool === 'prot') return cur.sources.filter(s => !s.prot && s.type !== 'dessalement').map(s => [s.at, '']);
    if (tool === 'pipe') {
      const net = E.components(cur.pipes);
      return order.filter(i => i !== from && (E.townAt[i] || cur.sources.some(s => s.at === i) || net.has(i))
        && (from === null || !net.has(from) || net.get(i) !== net.get(from))).map(i => [i, '']);
    }
    return [];
  }
  function drawMap() {
    const flow = E.evaluate(cur).normal, comp = E.components(cur.pipes);
    const live = new Set(cur.sources.filter(s => comp.has(s.at)).map(s => comp.get(s.at)));
    let s = ground;
    const edges = [...cur.pipes].map(k => k.split('-').map(Number));
    s += `<g fill="none" stroke-linecap="round" style="pointer-events:none"><path d="${edges.map(line).join('')}" stroke="#063d47" stroke-width="10"/><path d="${edges.map(line).join('')}" stroke="#8fe0e6" stroke-width="5"/><path class="flow" d="${edges.filter(e => live.has(comp.get(e[0]))).map(line).join('')}" stroke="#0f7f8c" stroke-width="3"/></g>`;
    opts.forEach((o, k) => { if (k !== pickRoute) s += `<path d="${line(o.path)}" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="2 8" stroke-linecap="round" style="pointer-events:none"/>`; });
    if (opts[pickRoute]) s += `<path d="${line(opts[pickRoute].path)}" fill="none" stroke="#b93419" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"/><path d="${line(opts[pickRoute].path)}" fill="none" stroke="#ffd45c" stroke-width="4" stroke-dasharray="8 7" style="pointer-events:none"/>`;
    s += '<g style="pointer-events:none">' + [...cur.reservoirs.map(i => [i, () => resArt(...ctr(i))]), ...cur.sources.map(o => [o.at, () => srcArt(o, ...ctr(o.at), comp.has(o.at))]), ...E.TOWNS.map(t => [t.at, () => townArt(t, ...ctr(t.at))])]
      .sort((a, b) => a[0] - b[0]).map(x => x[1]()).join('') + '</g>';
    if (tool !== 'pipe' || !opts.length) s += targets().map(([i, l]) => {
      const [x, y] = ctr(i); const nm = E.townAt[i] ? E.townAt[i].name : TNAME[E.TERRAIN[i]];
      return `<g class="pick" data-i="${i}" tabindex="0" role="button" aria-label="${nm}, altitude ${E.ALT[i]}${tool === 'src' ? ', qualité ' + l : ''}"><polygon points="${hex(x, y, S - 3)}"/>${l ? `<text x="${x}" y="${y + 6}" font-size="${l.length > 1 ? 13 : 20}" fill="#063d47">${l}</text>` : ''}</g>`;
    }).join('');
    if (sel !== null) s += `<polygon points="${hex(...ctr(sel), S - 1)}" fill="none" stroke="#b93419" stroke-width="4" style="pointer-events:none"/>`;
    s += E.TOWNS.map(t => {
      const [x, y] = ctr(t.at), v = flow.served[t.id], w = t.name.length * 7.3 + 48;
      const c = v > .995 ? '#1d7a4c' : v > 0 ? '#a35c00' : '#b93419', yy = y + 21;
      const cx = Math.max(w / 2 + 2, Math.min(718 - w / 2, x));
      return `<g style="pointer-events:none"><rect x="${cx - w / 2}" y="${yy}" width="${w}" height="18" rx="9" fill="#fffaf0" stroke="#063d47" stroke-width="1"/><text x="${cx - 16}" y="${yy + 13.5}" font-size="12.5" fill="#12333a">${t.name}</text><rect x="${cx + w / 2 - 35}" y="${yy + 1}" width="34" height="16" rx="8" fill="${c}"/><text x="${cx + w / 2 - 18}" y="${yy + 13}" font-size="11.5" fill="#fff">${Math.round(v * 100)}%</text></g>`;
    }).join('');
    $('#map').innerHTML = s;
  }

  // ---------- Panneaux ----------
  const TOOLS = [['src', 'Captage', 'dès 6 M€'], ['pipe', 'Conduite', 'selon tracé'], ['res', 'Réservoir', E.COST.res + ' M€'], ['prot', 'Protéger', E.COST.prot + ' M€'], ['leak', 'Fuites', E.COST.leak + ' M€']];
  const TYPE_NOTE = {
    nappe: 'Pure et régulière. S’épuise si on pompe à fond ; polluée sous les cultures.',
    alluviale: 'Bon marché, près de la rivière. Sensible aux crues, captages à espacer.',
    surface: 'Gros débit. Fond en cas de sécheresse, plus sale vers l’aval.',
    dessalement: 'Ne dépend pas de la météo. Chère, énergivore, loin des hauteurs.'
  };
  const opt = (attrs, on, title, right, sub, extra = '') => `<button class="opt" ${attrs} aria-pressed="${on}"${extra}><b>${title}</b><em>${right}</em><span>${sub}</span></button>`;
  function placeName(i) {
    if (E.townAt[i]) return E.townAt[i].name;
    const s = cur.sources.find(s => s.at === i); if (s) return E.TYPES[s.type].name;
    return cur.reservoirs.includes(i) ? 'Réservoir' : TNAME[E.TERRAIN[i]];
  }
  function drawInspector() {
    const el = $('#inspector'), play = canPlay(); let h = '';
    const go = (a, label) => { const v = E.check(cur, a); return v.error ? `<p class="warn">${v.error}</p>` : `<button class="go" data-do='${JSON.stringify(a)}'>${label} — ${eur(v.cost)}</button>`; };
    if (tool === 'src') {
      h = `<h2>Nouveau captage</h2><div class="opts">${Object.entries(E.TYPES).map(([k, t]) => opt(`data-kind="${k}"`, k === kind, t.name, eur(t.cost), `${TYPE_NOTE[k]} Volume : ${t.cap}.`)).join('')}</div>`;
      if (sel !== null && E.siteOk(kind, sel)) {
        const q = E.rawQuality(kind, sel), a = { t: 'src', k: kind, at: sel };
        const near = (kind === 'nappe' || kind === 'alluviale') && cur.sources.some(s => s.type === kind && E.dist(s.at, sel) <= (kind === 'alluviale' ? 2 : 1));
        h += `<dl class="facts"><dt>Qualité brute</dt><dd>${E.GRADE[q]}, traitement ${nf(E.TREAT[q], 2)} par volume</dd><dt>Altitude</dt><dd>${E.ALT[sel]}</dd></dl>${near ? '<p class="warn">Trop près d’un captage du même type : les deux perdent 35 % de volume.</p>' : ''}${go(a, 'Construire')}`;
      } else h += '<p>Choisissez une case surlignée. La lettre donne la qualité de l’eau, de A à E.</p>';
    } else if (tool === 'pipe') {
      h = '<h2>Nouvelle conduite</h2>';
      if (from === null) h += '<p>Touchez le point de départ : un captage, une commune ou une conduite existante.</p>';
      else if (!opts.length) h += `<p>Départ : <b>${placeName(from)}</b>. Touchez l’arrivée sur une case surlignée.</p>`;
      else {
        h += `<p>De <b>${placeName(from)}</b> à <b>${placeName(opts[0].path.at(-1))}</b> :</p><div class="opts">${opts.map((o, k) => opt(`data-route="${k}"`, k === pickRoute, o.name, eur(o.cost),
          `${o.km} km, dénivelé ${o.climb}. ${o.river ? `Franchit la rivière : coupée en cas de crue. ` : ''}${o.wet ? 'Abîme une zone humide. ' : ''}${!o.river && !o.wet ? 'Aucune zone fragile. ' : ''}`)).join('')}</div>${go({ t: 'pipe', p: opts[pickRoute].path }, 'Poser la conduite')}`;
      }
    } else if (tool === 'res') {
      h = `<h2>Réservoir</h2><p>Touchez une case de conduite surlignée. En hauteur, il soutient mieux le réseau ; à partir de l’altitude 3, il réduit le pompage.</p>`;
      if (sel !== null && E.onNetwork(cur, sel)) h += go({ t: 'res', at: sel }, `Construire à l’altitude ${E.ALT[sel]}`);
    } else if (tool === 'prot') {
      h = '<h2>Protéger un captage</h2><p>La qualité gagne un cran et la pollution diffuse ne l’arrête plus. Touchez un captage surligné.</p>';
      if (sel !== null && cur.sources.some(s => s.at === sel)) h += go({ t: 'prot', at: sel }, 'Protéger ce captage');
    } else if (tool === 'leak') {
      h = `<h2>Chasse aux fuites</h2><p>Votre réseau perd <b>${pct(cur.leak)}</b> de l’eau produite. Chaque campagne récupère 4 points, jusqu’à 8 % de pertes.</p>${go({ t: 'leak' }, 'Lancer la campagne')}`;
    } else if (sel !== null) {
      const i = sel, t = E.townAt[i], s = cur.sources.find(s => s.at === i), ev = E.evaluate(cur).normal, comp = E.components(cur.pipes);
      h = `<h2>${placeName(i)}</h2><dl class="facts">`;
      if (t) h += `<dt>Type</dt><dd>${t.kind}</dd><dt>Besoin</dt><dd>${nf(E.need(t, cur))} volumes</dd><dt>Servie à</dt><dd>${pct(ev.served[t.id])}</dd>`;
      if (s) h += `<dt>Volume</dt><dd>${nf(ev.used.get(s) || 0)} utilisés sur ${nf(E.capacity(cur, s))}</dd><dt>Qualité</dt><dd>${E.GRADE[E.quality(s)]}${s.prot ? ', protégé' : ''}</dd>${s.type === 'nappe' ? `<dt>Niveau</dt><dd>${pct(s.level)}</dd>` : ''}`;
      h += `<dt>Terrain</dt><dd>${TNAME[E.TERRAIN[i]]}</dd><dt>Altitude</dt><dd>${E.ALT[i]}</dd></dl>`;
      if (play && (t || s)) h += `<div class="row">${!comp.has(i) ? '<button class="go" data-pipe>Raccorder au réseau</button>' : ''}${s && !s.prot && s.type !== 'dessalement' ? '<button data-tool="prot">Protéger</button>' : ''}</div>`;
    } else if (visit) h = `<h2>Réseau de ${esc(visit.name)}</h2><p>Vous regardez une autre équipe, en lecture seule. Touchez une case pour les détails.</p><button data-back>Revenir à mon réseau</button>`;
    else if (over()) h = `<h2>Mandat terminé</h2><p>Votre score final : <b>${base.total} sur 1000</b>. Comparez vos réseaux depuis le classement.</p><button class="go" data-view="classement">Voir le classement</button>${mode === 'train' ? '<button data-restart>Nouvel entraînement</button>' : ''}`;
    else if (!play) h = `<h2>Année validée</h2><p>La suivante ouvre le <b>${dateFr(dateOf(season(), myTeam().turns.length))}</b>.</p><button data-view="classement">Voir le classement</button>`;
    else if (!base.years.length) h = `<h2>Votre premier mandat</h2><p>Montrive est la seule commune raccordée, par une vieille prise d’eau en rivière. Sept autres attendent.</p><p>Pour commencer, ajoutez un <b>captage</b>, puis reliez-le et raccordez une commune voisine.</p>`;
    else h = '<h2>À vous de jouer</h2><p>Choisissez un chantier sous la carte, ou touchez une case pour l’examiner.</p>';
    el.innerHTML = h;
  }
  const LABEL = a => a.t === 'src' ? `Captage : ${E.TYPES[a.k].name.toLowerCase()}` : a.t === 'pipe' ? `Conduite vers ${placeName(a.p.at(-1))}` : a.t === 'res' ? 'Réservoir' : a.t === 'prot' ? 'Périmètre de protection' : 'Chasse aux fuites';
  function drawTodo() {
    const el = $('#todo'); el.hidden = !canPlay(); if (el.hidden) return;
    const t = myTeam(), p = t.proposal && t.proposal.year === draft.year ? t.proposal : null;
    const st = E.play(season().seed, season().total, t.turns).state;
    const items = draft.actions.map(a => `<li><span>${LABEL(a)}</span><b>${eur(E.apply(st, a).cost)}</b></li>`).join('');
    el.innerHTML = `<h2>Chantiers de l’an ${draft.year + 1}</h2>${items ? `<ul>${items}</ul><div class="row"><button data-undo>Annuler le dernier</button></div>` : '<p>Aucun pour l’instant. Vous pouvez aussi épargner cette année.</p>'}
      ${mode === 'season' ? `${p ? `<p>Proposition de <b>${esc(p.by || 'l’équipe')}</b> : ${p.actions.length} chantier${p.actions.length > 1 ? 's' : ''}${p.note ? `, « ${esc(p.note)} »` : ''} <button class="link" data-load>La charger</button></p>` : ''}<button data-propose>Proposer à l’équipe</button>` : ''}
      <button class="go big" data-end>Valider l’année ${draft.year + 1}</button>`;
  }
  function drawBulletin() {
    const s = season(), y = shown().turns.length, el = $('#bulletin'); el.hidden = y >= s.total; if (el.hidden) return;
    const pair = E.schedule(s.seed, s.total)[y].pair;
    el.innerHTML = `<h2>Bulletin de l’an ${y + 1}</h2><p>Un de ces deux scénarios se produira.</p>` + pair.map(k => {
      const v = E.evaluate(cur, k).crisis.share;
      return `<div class="risk"><h3>${E.EVENTS[k].name}</h3><b class="big">${pct(v)}</b><p class="small">${E.EVENTS[k].hint} ${pct(v)} des habitants auraient de l’eau.</p></div>`;
    }).join('');
  }
  function drawGauges() {
    const e = E.evaluate(cur);
    $('#gauges').innerHTML = `<h2>Si l’année est calme</h2>` + Object.entries(CRIT).map(([k, c]) => {
      const v = Math.round(e.scores[k]), d = v - Math.round(startEval.scores[k]);
      return `<div class="g"><p><b>${c.name}</b><b>${d ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span> ` : ''}${v}</b></p><div class="bar"><i style="width:${v}%;background:${c.c}"></i></div><small>${c.sub}</small></div>`;
    }).join('') + `<p class="small">Recettes ${eur(e.income + e.grant)}, dépenses ${eur(e.opex)}. ${e.impacts.length ? 'Première pression sur le milieu : ' + [...e.impacts].sort((a, b) => b[1] - a[1])[0][0].toLowerCase() + '.' : ''}</p>`;
  }
  function drawSettings() {
    const f = E.evaluate(cur).normal.served, dis = canPlay() ? '' : ' disabled';
    $('#settings').innerHTML = `<h2>Tarif de l’eau</h2><div class="seg">${Object.entries(E.TARIFFS).map(([k, t]) => `<button data-tarif="${k}" aria-pressed="${cur.tariff === k}"${dis}>${t.name}</button>`).join('')}</div>
      <p class="small">${{ bas: 'Recettes −22 %, coût de l’eau mieux noté.', moyen: 'Ni bonus ni pénalité.', haut: 'Recettes +20 %, coût de l’eau moins bien noté.' }[cur.tariff]}</p>
      <h2>Servies en priorité</h2><ol class="prio">${cur.prio.map((k, i) => { const t = E.TOWNS.find(t => t.id === k); return `<li><b>${i + 1}</b><span>${t.name}</span><span class="pc" style="color:${f[k] > .995 ? '#1d7a4c' : f[k] > 0 ? '#8a4d00' : '#b93419'}">${pct(f[k])}</span><button data-up="${i}" aria-label="Monter ${t.name}"${i && !dis ? '' : ' disabled'}>▲</button><button data-down="${i}" aria-label="Descendre ${t.name}"${i < 7 && !dis ? '' : ' disabled'}>▼</button></li>`; }).join('')}</ol>`;
  }
  function drawStatus() {
    const s = season(), t = shown();
    $('#who').innerHTML = `<i class="dot" style="background:${t.color}"></i><span>${esc(t.name)} · ${esc(s.name)}</span>`;
    $('#s-year').textContent = Math.min(t.turns.length + 1, s.total) + ' / ' + s.total;
    $('#s-money').textContent = eur(cur.money); $('#s-works').textContent = (E.WORKS - cur.works) + ' / ' + E.WORKS;
    $('#s-score').textContent = base.years.length ? base.total : '–';
    $('#tools').innerHTML = TOOLS.map(([k, n, c]) => `<button data-tool="${k}" aria-pressed="${tool === k}"${canPlay() ? '' : ' disabled'}>${icon(k)}${n}<small>${c}</small></button>`).join('');
  }

  // ---------- Classement ----------
  let botCache = {};
  function bots() {
    if (botCache.seed !== train.seed) botCache = { seed: train.seed, list: Object.entries(E.BOTS).map(([k, b], i) => ({ id: k, name: b.name + ' (robot)', color: COLORS[i + 1], turns: E.botGame(train.seed, 10, k) })) };
    return botCache.list;
  }
  const finished = () => mode === 'train' ? over() : !!season() && (over() || !me) && opened(season()) >= season().total;
  function drawRanking() {
    const el = $('#classement'), s = season(), mine = myTeam();
    if (!s) { el.innerHTML = '<h2>Classement</h2><p>Aucune saison n’est lancée.</p><button class="go" data-view="saison">Créer ou rejoindre une saison</button>'; return; }
    const all = mode === 'train' ? [mine, ...bots()] : Object.values(storeState.teams);
    const T = mine ? mine.turns.length : Math.max(0, ...all.map(t => t.turns.length));
    const rows = all.map(t => { const g = E.play(s.seed, s.total, t.turns, T); return { t, g, late: t.turns.length < T, sc: E.seasonScores(g.years) }; }).sort((a, b) => b.g.total - a.g.total);
    el.innerHTML = `<h2>${T ? `Classement après l’an ${T}` : 'Classement'}</h2>${!T ? '<p>Validez votre première année pour ouvrir le classement.</p>' : `<p class="key">${Object.values(CRIT).map(c => `<span><i style="background:${c.c}"></i>${c.name}</span>`).join('')}</p><div>${rows.map((r, i) =>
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
      <label for="n-pace">Rythme<select id="n-pace"><option value="jour">Une année par jour</option><option value="libre">Libre, tout est ouvert</option></select></label></div>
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
      drawStatus(); drawMap(); drawInspector(); drawTodo(); drawBulletin(); drawGauges(); drawSettings();
    }
    if (view === 'classement') drawRanking();
    if (view === 'saison') drawSeason();
  }
  function show(v) { view = v; if (v !== 'carte') { tool = null; opts = []; } render(); scrollTo(0, 0); }
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500); }
  const dlg = $('#dlg');
  const clearTool = () => { tool = null; sel = null; from = null; opts = []; };

  function startPipe(i) {
    tool = 'pipe'; from = i; opts = []; pickRoute = 0; sel = null;
  }
  function choosePipeEnd(i) {
    opts = E.routes(cur, from, i); pickRoute = 0; sel = null;
    if (!opts.length) { toast('Ces deux points sont déjà reliés.'); from = null; }
  }
  function autoLink(i) { // du point isolé vers la conduite la moins chère à atteindre
    const net = E.components(cur.pipes); let best = null;
    for (const n of net.keys()) if (net.get(n) === net.get(E.TOWNS[0].at)) { const p = E.route(cur, i, n, (a, b) => .7 + .55 * Math.abs(E.ALT[a] - E.ALT[b])), c = p && E.pathCost(cur, p); if (p && (!best || c < best[0])) best = [c, n]; }
    startPipe(i); if (best) choosePipeEnd(best[1]);
  }

  function tap(i) {
    if (tool === 'pipe' && canPlay()) {
      const ok = targets().some(t => t[0] === i);
      if (from === null) { if (ok) from = i; else toast('Partez d’un captage, d’une commune ou d’une conduite.'); }
      else if (opts.length) { opts = []; from = null; }
      else if (i === from) from = null;
      else if (ok) choosePipeEnd(i); else toast('Choisissez une case surlignée.');
    } else if (tool && tool !== 'leak') {
      if (targets().some(t => t[0] === i)) sel = i; else toast('Choisissez une case surlignée.');
    } else { tool = null; sel = sel === i ? null : i; }
    render();
    if (innerWidth <= 1020 && (sel !== null || opts.length)) $('#inspector').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }

  function askEnd() {
    const idle = cur.sources.filter(s => !E.components(cur.pipes).has(s.at)).length, left = E.WORKS - cur.works;
    dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">Valider l’an ${draft.year + 1} ?</h2><p>Cette décision est définitive${mode === 'season' ? ' pour toute l’équipe' : ''}.</p></div><form class="db" id="f-end" style="max-width:none">
      ${idle ? '<p class="warn">Un captage n’est pas raccordé : il coûtera sans rien livrer.</p>' : ''}${left ? `<p>Il vous reste ${left} chantier${left > 1 ? 's' : ''} possible${left > 1 ? 's' : ''} et ${eur(cur.money)}.</p>` : ''}
      ${mode === 'season' ? `<div class="two"><label for="e-by">Votre prénom<input id="e-by" maxlength="24" value="${esc(ls.get('by', ''))}"></label><label for="e-note">Mot pour l’équipe<input id="e-note" maxlength="140" placeholder="Pourquoi ce choix ?"></label></div>` : ''}
      <div class="row"><button type="button" data-close>Encore un instant</button><button class="go">Valider</button></div></form>`;
    dlg.showModal();
  }
  function advice(y) {
    const k = Object.keys(E.WEIGHTS).sort((a, b) => E.WEIGHTS[b] * (100 - y.scores[b]) - E.WEIGHTS[a] * (100 - y.scores[a]))[0];
    const imp = [...y.impacts].sort((a, b) => b[1] - a[1])[0];
    return { desserte: 'Votre plus grand gisement de points : raccorder d’autres communes, ou ajouter du volume si elles sont mal servies.', continuite: 'Votre plus grand gisement de points : un captage d’un autre type, ou un réservoir, pour tenir quand le principal s’arrête.',
      cout: 'Votre plus grand gisement de points : une eau plus propre, moins de dénivelé, ou un tarif plus bas si le budget le permet.', milieu: `Votre plus grand gisement de points : le milieu naturel. Première pression : ${imp ? imp[0].toLowerCase() : 'aucune'}.` }[k];
  }
  function report(y, n, note) {
    const ev = E.EVENTS[y.event], good = ['calme', 'subvention'].includes(y.event);
    const dry = E.TOWNS.filter(t => y.normal.served[t.id] > 0 && y.crisis.served[t.id] < Math.min(.995, y.normal.served[t.id]));
    const last = n >= season().total, g = base.total;
    dlg.innerHTML = `<div class="dh ${good ? 'good' : 'bad'}"><p>Bilan de l’an ${n}</p><h2 id="dlg-t">${ev.name}</h2><p>${ev.text}</p></div><div class="db">
      <p>${dry.length ? `Pendant la crise, l’eau a manqué à ${dry.map(t => `<b>${t.name}</b>`).join(', ')}.` : 'Aucune commune raccordée n’a manqué d’eau à cause de l’aléa.'}</p>
      ${Object.entries(CRIT).map(([k, c]) => `<div class="g"><p><b>${c.name}</b><b>${Math.round(y.scores[k])}</b></p><div class="bar"><i style="width:${y.scores[k]}%;background:${c.c}"></i></div></div>`).join('')}
      <dl class="facts"><dt>Score de l’année</dt><dd>${Math.round(y.score)} sur 100</dd><dt>Budget</dt><dd>${eur(y.before)} + ${eur(y.income + y.grant)} − ${eur(y.opex)} = ${eur(y.after)}</dd></dl>
      ${y.after < 0 ? '<p class="warn">Budget négatif : aucun chantier possible tant qu’il n’est pas redressé. Le tarif Investissement peut aider.</p>' : ''}
      <p>${last ? `Mandat terminé : <b>${g} sur 1000</b>. ${g >= 780 ? 'Un syndicat exemplaire, que d’autres viendront visiter.' : g >= 680 ? 'Un réseau solide, bien transmis à vos successeurs.' : g >= 550 ? 'L’eau coule, mais le réseau reste fragile.' : 'Le territoire attend encore beaucoup de son syndicat.'}` : advice(y)}</p>
      ${note ? `<p class="small">${esc(note)}</p>` : ''}
      <div class="row"><button data-rank>Voir le classement</button><button class="go" data-close>${last ? 'Voir mon réseau' : canPlay() ? 'Année suivante' : 'À demain'}</button></div></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  }
  async function endYear(note, by) {
    const year = draft.year, turn = { actions: draft.actions, tariff: draft.tariff, prio: draft.prio };
    if (mode === 'train') { train.turns.push(turn); ls.set('train', train); }
    else {
      const ok = await store.addTurn(me, year, { ...turn, note, by });
      if (!ok) { dlg.close(); toast('Un coéquipier vient de valider cette année, ou est en train de le faire.'); return; }
      const t = storeState.teams[me]; if (t && t.turns.length === year) t.turns.push({ ...turn, note, by }); // sans attendre l'écho de la base
    }
    clearTool(); rebuild(); render(); report(base.years[year], year + 1, note && by ? `${by} : « ${note} »` : '');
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
    if (d.kind) { kind = d.kind; sel = null; return render(); }
    if (d.route) { pickRoute = +d.route; return render(); }
    if (d.do) return act(JSON.parse(d.do));
    if ('pipe' in d) { autoLink(sel); return render(); }
    if ('undo' in d) { draft.actions.pop(); clearTool(); recompute(); return render(); }
    if ('end' in d) return askEnd();
    if (d.tarif) { draft.tariff = d.tarif; recompute(); return render(); }
    if (d.up || d.down) { const i = +(d.up ?? d.down), j = d.up ? i - 1 : i + 1; [draft.prio[i], draft.prio[j]] = [draft.prio[j], draft.prio[i]]; recompute(); render(); const f = document.querySelector(`[data-${d.up ? 'up' : 'down'}="${j}"]`); return f && f.focus(); }
    if (d.visit) { visit = (mode === 'train' ? bots() : Object.values(storeState.teams)).find(t => t.id === d.visit); clearTool(); rebuild(); return show('carte'); }
    if ('back' in d) { visit = null; clearTool(); rebuild(); if (!myTeam()) return show('classement'); return render(); }
    if ('restart' in d) { train = { seed: 'vallee-' + rid(), turns: [] }; ls.set('train', train); clearTool(); rebuild(); return render(); }
    if ('train' in d) { mode = 'train'; ls.set('mode', mode); visit = null; clearTool(); rebuild(); return show('carte'); }
    if ('codes' in d) { ls.set('codes', true); return openStore(localStore()); }
    if (d.join) { joinTeam(d.join); return render(); }
    if ('playseason' in d) { joinTeam(me); return show('carte'); }
    if (d.copy) { const t = storeState.teams[me]; return copy(encode(d.copy === 'team' ? { season: storeState.season, team: { id: t.id, name: t.name, color: t.color, turns: t.turns } } : { season: storeState.season })); }
    if ('load' in d) { const p = myTeam().proposal; draft = { year: draft.year, actions: structuredClone(p.actions), tariff: p.tariff, prio: p.prio.length === 8 ? [...p.prio] : draft.prio }; clearTool(); recompute(); toast('Proposition chargée.'); return render(); }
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
      if (e.target.id === 'f-prop') { ls.set('by', v('p-by')); await store.propose(me, { year: draft.year, actions: draft.actions, tariff: draft.tariff, prio: draft.prio, by: v('p-by'), note: v('p-note') }); dlg.close(); toast('Proposition envoyée.'); }
      if (e.target.id === 'f-season') {
        const g = k => e.target.querySelector('#' + k);
        await store.createSeason(cleanSeason({ name: g('n-name').value, total: g('n-total').value, start: g('n-start').value, pace: g('n-pace').value, weekends: g('n-we').checked, seed: 's' + rid() }));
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
          if (o.team) { const old = storeState.teams[o.team.id]; if (!old || o.team.turns.length > old.turns.length) { await store.saveTeam(o.team); storeState.teams[o.team.id] = o.team; } }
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
      else if (t && mode === 'season' && !visit && t.turns.length !== (draft ? draft.year : before)) { clearTool(); rebuild(); }
      render();
    }, m => { if (store === s) { storeMsg = m; render(); } });
  }
  drawGround(); rebuild();
  $('#r-types').innerHTML = Object.entries(E.TYPES).map(([k, t]) => `<div><svg viewBox="-24 -30 48 50" aria-hidden="true">${srcArt({ type: k }, 0, 0, true)}</svg><h3>${t.name}</h3><p>${TYPE_NOTE[k]}</p><p class="small">${eur(t.cost)}, volume ${t.cap}</p></div>`).join('');
  $('#r-score').innerHTML = Object.entries(CRIT).map(([k, c]) => `<div style="border-top:8px solid ${c.c}"><h3>${c.name}, ${E.WEIGHTS[k] * 100} %</h3><p>${c.long}</p></div>`).join('');
  $('#r-events').innerHTML = Object.values(E.EVENTS).map(v => `<div><dt>${v.name}</dt><dd>${v.text}</dd></div>`).join('');

  me = ls.get('me', null);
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
