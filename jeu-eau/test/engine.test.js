const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), S = require('../store.js');
const SE = (seed, o) => ({ v: 6, name: 'Été', seed, total: 10, start: '2027-01-04', weekends: false, pace: 'jour', level: 'confirme', ...o });
const bot = (s, b, n = 10) => { let t = [], i = 0; for (t of E.botGame(s, b)) if (++i >= n) break; return t; };
const rich = (s = E.initial()) => { s.money = 1e5; s.maxWorks = 99; return s; };
const at = n => E.TOWNS.find(t => t.id === n).at, OLD = E.id(5, 7), FAB = E.id(5, 8), TANK = E.id(4, 10), sum = o => Object.values(o).reduce((a, b) => a + b, 0);
const site = k => [...E.TERRAIN].findIndex((_, i) => E.siteOk(k, i));

test('même graine et mêmes décisions donnent le même score', () => {
  const s = SE('x'), t = bot(s, 'mixte'); assert.equal(E.play(s, t).total, E.play(s, JSON.parse(JSON.stringify(t))).total);
});
test('calendrier cohérent, double crise finale annoncée', () => {
  for (let i = 0; i < 150; i++) for (const n of [5, 10, 14]) {
    const c = E.schedule('g' + i, n), files = c.flatMap(y => y.files);
    c.forEach((y, k) => { assert.ok(y.hit.every(h => y.pair.includes(h))); assert.notEqual(y.pair[0], y.pair[1]); assert.ok(y.files.length && y.files.every(f => E.FILES[f])); assert.ok(y.offers.every(o => o.due < n && o.due >= k && E.contractText(o))); });
    assert.equal(new Set(files).size, files.length); assert.equal(c.at(-1).hit.filter(E.isHard).length, 2); assert.equal(c.filter(y => y.rule).length, 3);
  }
});
test('décisions illégales refusées', () => {
  const s = rich(), bad = [null, { t: 'src', k: 'dessalement', at: 30, cap: 3000 }, { t: 'src', k: '__proto__', at: 5, cap: 1000 }, { t: 'src', k: 'nappe', at: site('nappe') }, { t: 'src', k: 'nappe', at: site('nappe'), cap: 9000 }, { t: 'src', k: 'nappe', at: site('nappe'), cap: 1001 }, { t: 'plant', at: OLD, f: 2, cap: 2000 }, { t: 'plant', at: FAB, f: 2, cap: 2000 }, { t: 'plant', at: site('nappe'), f: 64, cap: 2000 }, { t: 'plant', at: at('roche'), f: 2, cap: 2000 }, { t: 'ext', at: OLD, cap: 4000 }, { t: 'ext', at: FAB, cap: 5000 }, { t: 'pipe', p: [E.id(5, 8), at('montrive')], d: 2, b: 1 }, { t: 'pipe', p: [1, 80], d: 2 },
    { t: 'pipe', p: [30, 31], d: 9 }, { t: 'pipe', p: [30, 31] }, { t: 'res', at: 0, v: 1 }, { t: 'res', at: E.id(5, 8), v: 7 }, { t: 'prot', at: 5 }, { t: 'up', at: FAB, f: 1, cap: 5000 }, { t: 'up', at: FAB, f: 7, cap: 4000 }, { t: 'up', at: FAB, f: 15, cap: 3000 }, { t: 'up', at: FAB, f: 8, cap: 4000 }, { t: 'loan', m: 1e9, y: 10 }, { t: 'zz' }];
  for (const a of bad) assert.ok(E.apply(s, a).error, JSON.stringify(a));
  assert.equal(s.money, 1e5);
});
test('chantiers et trésorerie limités', () => {
  const s = rich(); s.maxWorks = 2; E.apply(s, { t: 'leak' }); E.apply(s, { t: 'leak' }); assert.match(E.apply(s, { t: 'leak' }).error, /travaux/);
  const p = E.initial(); p.money = 1; assert.match(E.apply(p, { t: 'leak' }).error, /Trésorerie/);
});
test('emprunt : annuité, extinction, refus au-delà de la capacité de remboursement', () => {
  const s = E.initial(), m = s.money; assert.ok(!E.apply(s, { t: 'loan', m: 500, y: 10 }).error); assert.equal(s.money, m + 500); assert.ok(Math.abs(E.debt(s) - 500) < 4);
  assert.ok(s.loans[0].pay > 55 && s.loans[0].pay < 62); for (let i = 0; i < 10; i++) E.endYear(s, ['calme'], 0); assert.equal(E.debt(s), 0);
  const d = E.initial(); E.apply(d, { t: 'loan', m: 4000, y: 30 }); assert.match(E.check(d, { t: 'loan', m: 4000, y: 30 }).error, /banque/);
});
test('aides : perdues sous 1,80 €/m³ ou sans renouvellement, plafonnées', () => {
  const s = rich(), a = { t: 'prot', at: OLD, m: 1 }; assert.equal(E.check(s, a).aid, Math.round(E.MEASURES[1].cost * E.MEASURES[1].aid));
  s.price = 1.7; assert.equal(E.check(s, a).aid, 0); s.price = 2; s.renew = 0; assert.equal(E.check(s, a).aid, 0); s.renew = 1; s.aid = 10; assert.equal(E.check(s, a).aid, 10);
});
test('prix ordre de grandeur : un service moyen coûte entre 1 et 3 €/m³', () => {
  for (const b in E.BOTS) for (const y of E.play(SE('p1'), bot(SE('p1'), b)).years) assert.ok(y.unit > 1 && y.unit < 3, b + ' ' + y.unit);
  const k = E.edgeCost(E.id(5, 8), E.id(5, 9), 2) / E.KM; assert.ok(k >= 200 && k <= 450, 'k€/km ' + k);
});
test('un goulot limite la commune ; élargir la conduite le lève', () => {
  const s = rich(); s.pipes.set(E.edgeKey(TANK, at('montrive')), 1);
  const a = E.flow(s); assert.ok(a.served.montrive < .5); for (const q of a.load.values()) assert.ok(q <= 1000.01);
  E.apply(s, { t: 'pipe', p: [TANK, at('montrive')], d: 4 }); assert.ok(E.flow(s).served.montrive > a.served.montrive * 2);
});
test('conservation de l’eau et capacités respectées', () => {
  for (const b in E.BOTS) { const s = SE('c'), { state } = E.play(s, bot(s, b)), f = E.flow(state);
    let q = 0; for (const v of f.vol.values()) q += v; for (const [o, v] of f.used) { assert.ok(v <= E.capacity(state, o) + 1e-6); }
    assert.ok(Math.abs(q * state.rend / 100 - f.delivered) < 20 + q * .005); for (const [k, v] of f.load) assert.ok(v <= E.SIZES[k[0] === 'b' ? state.raw.get(k.slice(1)) : k[0] === 't' ? state.trt.get(k.slice(1)) : state.pipes.get(k)].cap + 1e-6);
    for (const [p, v] of f.plants) assert.ok(v <= p.cap + 1e-6); const raw = [...f.used].filter(([o]) => E.TYPES[o.type].raw).reduce((a, [, v]) => a + v, 0), out = [...f.plants.values()].reduce((a, b) => a + b, 0); assert.ok(Math.abs(raw - out) < 1, `${raw} brute, ${out} traitée`); }
});
test('l’été tend le réseau', () => { const y = E.evaluate(rich()); assert.ok(y.summer.served.montrive < y.winter.served.montrive); });
test('une boucle protège de la rupture', () => {
  const s = rich(), before = E.evaluate(s, 'rupture').crisis.share, r = E.routes(s, FAB, TANK, 3, 2).find(r => r.key === 'boucle');
  assert.ok(!E.apply(s, { t: 'pipe', p: r.path, d: 3, b: 2 }).error); assert.ok(E.evaluate(s, 'rupture').crisis.share > before + .05);
});
test('captage en chantier : rien avant l’année prévue', () => {
  const s = rich(); assert.ok(!E.apply(s, { t: 'src', k: 'dessalement', at: site('dessalement'), cap: 3000 }).error);
  assert.equal(E.capacity(s, s.sources[1]), 0); s.year = 2; assert.ok(E.capacity(s, s.sources[1]) > 0);
});
test('traitement insuffisant : eau non conforme, corrigée par la modernisation', () => {
  const s = rich(); s.sources[0].w.p = 1.5; const a = E.evaluate(s); assert.ok(a.scores.qualite < 40 && a.winter.tap.montrive.p > .5 && E.classOf(a.winter.tap.montrive) < E.limit(s));
  assert.ok(!E.apply(s, { t: 'up', at: FAB, f: 15, cap: 4000 }).error); assert.ok(E.evaluate(s).scores.qualite > a.scores.qualite + 30);
});
test('protéger arrête la dégradation, une nappe trop pompée baisse', () => {
  const s = rich(), t = rich(); for (const m of [1, 2, 3]) assert.ok(!E.apply(t, { t: 'prot', at: OLD, m }).error); for (const x of [s, t]) for (let i = 0; i < 5; i++) E.endYear(x, ['calme'], 0);
  const w0 = rich().sources[0].w; for (const k of ['n', 'p']) assert.ok(s.sources[0].w[k] > w0[k] && t.sources[0].w[k] < w0[k], k);
  const n = rich(); for (const [i] of [...E.TERRAIN].map((_, i) => [i]).filter(([i]) => E.siteOk('nappe', i) && E.rc(i)[0] > 4).slice(0, 3)) n.sources.push({ type: 'nappe', at: i, acts: [], w: E.rawWater('dessalement', 0), cap: 1500, ready: 0, mode: 'force' });
  const y = E.evaluate(n); assert.ok(y.draw.sud >= 0 && y.recharge.sud > 0);
});
test('ripostes : citernes payantes et plus d’habitants servis', () => {
  const s = E.initial(), a = E.evaluate(s, 'panne', 0), b = E.evaluate(s, 'panne', 1); assert.ok(b.respCost > 0 && b.crisis.share > a.crisis.share && b.trustAfter > a.trustAfter);
});
test('contrat : prime si tenu, points perdus si raté', () => {
  const run = v => { const s = E.initial(); s.contracts = [{ id: 'a', k: 'leak', v, m: 300, due: 0 }]; E.endYear(s, ['calme'], 0); return s.bonus; };
  assert.equal(run(60), 12); assert.equal(run(90), -20);
});
test('une commune excédée quitte le syndicat, puis revient', () => {
  const s = rich(); s.pipes.set(E.edgeKey(at('montrive'), E.neighbors(at('montrive')).find(i => E.dist(i, at('roche')) < E.dist(at('montrive'), at('roche')))), 2);
  const r = E.routes(s, at('roche'), at('montrive'), 2)[0]; E.apply(s, { t: 'pipe', p: r.path, d: 2 }); s.member.roche = true; s.mood.roche = 0; s.prio = ['montrive', ...s.prio.filter(x => x !== 'montrive')]; s.price = 3.6;
  const y = E.endYear(s, ['panne'], 0); assert.deepEqual(y.left, ['roche']); assert.equal(E.flow(s).served.roche, 0); s.year = s.gone.roche; assert.ok(E.evaluate(s).linked.includes('roche'));
});
test('prix et effectifs bornés d’une année à l’autre', () => {
  const s = E.initial(), y = E.schedule('z', 10)[0]; E.begin(s, y, { choice: [2, 2], price: 9, staff: { exploitation: 30, travaux: 30, qualite: 0, usagers: 0 } });
  assert.equal(s.price, 2.6); assert.equal(sum(s.staff), 10);
});
test('scores toujours entre 0 et 100', () => {
  for (const b in E.BOTS) { const s = SE('b', { level: 'expert' }); for (const y of E.play(s, bot(s, b)).years) for (const k in y.scores) assert.ok(y.scores[k] >= 0 && y.scores[k] <= 100.0001); }
});
test('équilibre : le jeu punit l’inaction et ne se gagne pas tout seul', () => {
  let m = 0; for (const x of ['e1', 'e2', 'e3']) { const s = SE(x), t = E.play(s, bot(s, 'mixte')).total; m += t / 3; assert.ok(t < 850); assert.ok(E.play(s, [], 10).total < 330); }
  assert.ok(m > 500);
});
test('codes d’équipe : aller-retour, code abîmé, contenu hostile', () => {
  const season = SE('abc'), team = { id: 'tabcd', name: 'Équipe <b>', color: '#112233', turns: bot(season, 'mixte', 6) }, o = S.decode(S.encode({ season, team }));
  assert.equal(o.season.name, 'Été'); assert.equal(E.play(o.season, o.team.turns).total, E.play(season, team.turns).total);
  assert.equal(S.decode('EAU6.abc'), null); assert.equal(S.decode('rien'), null); assert.equal(S.cleanTeam('tabcd', { name: 'x', color: '"><script>' }).color, '#ff6a4d');
  const bad = S.cleanTeam('tabcd', { name: 'x', turns: [{ actions: [{ t: 'pipe', p: [{}, 'a'], d: 'x' }, { t: 'src', k: 'nappe', at: 3, cap: 'constructor' }, { t: 'plant', at: 58, f: {}, cap: 1e12 }, { t: 'up', at: 73, f: -1, cap: -5 }, 5], prio: [1], price: 'NaN', renew: 'toString', staff: { travaux: -5 }, modes: { 72: 'valueOf' }, accept: [{}], choice: [1e9, null], resp: 77 }, null, 4] });
  assert.doesNotThrow(() => E.play(season, bad.turns));
});
test('la crise reste en attente jusqu’à la riposte', () => {
  const s = SE('p'), i = E.schedule('p', 10).findIndex(y => y.hit.some(E.isHard)), t = Array.from({ length: i + 1 }, () => ({ choice: [0, 0] }));
  assert.ok(E.pending(s, t)); t[i].resp = 0; assert.ok(!E.pending(s, t));
});
test('dix jours ouvrés tiennent en deux semaines', () => {
  const s = SE('d'); assert.equal(S.dateOf(s, 9).getDate(), 15); assert.equal(S.opened(s, new Date(2027, 0, 3)), 0); assert.equal(S.opened(s, new Date(2027, 0, 10)), 5); assert.equal(S.opened(s, new Date(2027, 5, 1)), 10);
});
test('réservoir obligatoire : l’eau traitée ne va pas droit aux communes', () => {
  const s = rich(), none = { ...rich(), tanks: [] }; assert.ok(E.flow(s).served.montrive > .8); assert.equal(E.flow(none).served.montrive, 0); assert.deepEqual(E.evaluate(none).linked, []);
  assert.match(E.check(s, { t: 'pipe', p: [FAB, at('montrive')], d: 2, b: 2 }).error, /réservoir/); s.pipes.set(E.edgeKey(FAB, at('montrive')), 4); s.trt.clear(); assert.equal(E.flow(s).served.montrive, 0);
});
test('autonomie : volume divisé par la consommation des abonnés', () => {
  const s = rich(), h = E.autonomy(s).towns.montrive; assert.ok(Math.abs(h - 1000 * 24 / E.need(E.TOWNS[0], s)) < 1e-6);
  s.tanks[0].v = 3; assert.ok(Math.abs(E.autonomy(s).towns.montrive - 2 * h) < 1e-6);
  const r = E.routes(s, at('essarts'), at('montrive'), 3)[0]; E.apply(s, { t: 'pipe', p: r.path, d: 3 }); const a = E.autonomy(s); assert.ok(a.towns.montrive < 2 * h && Math.abs(a.towns.montrive - a.towns.essarts) < 1e-6); assert.equal(a.tanks.get(s.tanks[0]).towns.length, 2);
  s.year = 0; s.trt.clear(); assert.equal(E.autonomy(s).towns.montrive, 0, 'réservoir jamais rempli');
});
test('coupure de x heures : les réserves tiennent, puis l’eau manque', () => {
  const s = rich(), D = E.duration(s, 'panne'), h = E.autonomy(s).towns.montrive, c = E.evaluate(s, 'panne').crisis; assert.equal(c.hours, D); assert.ok(D > h);
  const b = E.flow(s, { recall: true }).served.montrive; assert.ok(Math.abs(c.out.montrive - (D - h)) < 1e-6 && b < 1);
  s.tanks[0].v = 4; assert.equal(E.evaluate(s, 'panne').crisis.out.montrive, 0); assert.equal(E.evaluate(s, 'secheresse').crisis.hours, 0);
  s.staff.exploitation = 0; assert.ok(E.duration(s, 'panne') > D);
});
test('sans électricité, un réservoir trop bas ne sert plus', () => {
  const s = rich(), low = [...E.TERRAIN].findIndex((x, i) => !E.townAt[i] && !'MRL'.includes(x) && E.ALT[i] === 0 && i > 40), h = at('hautcombe'); s.tanks = [{ at: low, v: 4 }]; s.trt.clear(); s.pipes.clear();
  const p = E.route(FAB, i => i === low, () => 1), q = E.route(low, i => i === h, () => 1); for (let n = 1; n < p.length; n++) s.trt.set(E.edgeKey(p[n - 1], p[n]), 3); for (let n = 1; n < q.length; n++) s.pipes.set(E.edgeKey(q[n - 1], q[n]), 3);
  assert.ok(E.autonomy(s).towns.hautcombe > 0); assert.equal(E.autonomy(s, { gravity: true }).towns.hautcombe, 0); assert.ok(E.evaluate(s, 'courant').crisis.out.hautcombe > 5); assert.equal(E.evaluate(s, 'courant', 3).crisis.out.hautcombe, 0);
});
test('la station d’alerte limite la pollution accidentelle', () => {
  const s = rich(), a = E.evaluate(s, 'toxique').crisis.out.montrive; assert.ok(a > 10); const w = s.works; assert.ok(!E.apply(s, { t: 'prot', at: OLD, m: 4 }).error); assert.equal(s.works, w, 'aucun chantier utilisé');
  assert.ok(E.evaluate(s, 'toxique').crisis.out.montrive < a / 2); assert.ok(E.check(s, { t: 'prot', at: OLD, m: 4 }).error); assert.ok(E.check(s, { t: 'prot', at: OLD, m: 'key' }).error);
});
test('polluants : limites légales au bord de la classe B, chaque filière a son rôle', () => {
  for (const [k, P] of Object.entries(E.PARAMS)) if (k !== 'b') assert.equal(E.paramClass(k, P.max), 3.5);
  const w = { n: 80, p: .9, f: .2, t: 20, b: 3000 }, st = rich(), T = f => E.treat(w, f), low = { n: 10, p: .05, f: .01, t: .6, b: 90 };
  assert.ok(T(1).t > 1 && T(2).t > 1 && T(3).t < 1, 'floculation et sable vont ensemble'); assert.ok(T(4).b < 1 && T(35).b < 1 && T(32).b > 1, 'UV inefficaces dans une eau trouble'); assert.ok(T(8).p < .5 && T(8).f < .1 && T(8).b === 3000 && T(47).n === 80);
  assert.ok(E.classOf(T(3)) < 3.5, 'sans désinfection, non conforme'); assert.equal(E.plantFor(st, w) & 11, 11); assert.equal(E.plantFor(st, low), 32); assert.equal(E.plantFor(st, low, 7), 7);
  for (let f = 1; f <= E.ALL; f++) if (E.PLANTS[f]) assert.equal(E.PLANTS[f].steps.reduce((a, x) => a + x.id, 0), f);
  assert.ok(E.STAGES.every(x => !('n' in x.keep))); assert.ok(E.check(st, { t: 'up', at: FAB, f: 23, cap: 4000 }).error);
});
test('sans usine, un captage ne livre rien ; une usine sur place ou une conduite d’eau brute suffit', () => {
  const s = rich(), i = E.id(4, 9), before = E.flow(s).served.montrive; assert.ok(before < 1);
  assert.ok(!E.apply(s, { t: 'src', k: 'alluviale', at: i, cap: 2000 }).error); assert.equal(E.flow(s).served.montrive, before);
  const a = E.clone(s), b = E.clone(s); assert.ok(!E.apply(a, { t: 'plant', at: i, f: 32, cap: 2000 }).error); assert.ok(E.flow(a).served.montrive > before);
  assert.ok(!E.apply(b, { t: 'pipe', p: [i, FAB], d: 3, b: 1 }).error); assert.equal(E.links(b).to.get(b.sources[1]).length, 1);
  assert.ok(Math.abs(E.flow(b).served.montrive - before) < .01, 'usine déjà à saturation'); assert.ok(!E.apply(b, { t: 'up', at: FAB, f: 7, cap: 6000 }).error); assert.ok(E.flow(b).served.montrive > before);
});
test('agrandir coûte plus cher que voir grand dès le départ, mais reste possible', () => {
  const s = rich(), i = site('nappe'); E.apply(s, { t: 'src', k: 'nappe', at: i, cap: 1000 }); const e = E.check(s, { t: 'ext', at: i, cap: 2000 }).gross;
  assert.ok(E.srcCost('nappe', 1000) + e > E.srcCost('nappe', 2000)); assert.ok(!E.apply(s, { t: 'ext', at: i, cap: 3000 }).error); assert.equal(s.sources[1].cap, 3000); assert.ok(E.check(s, { t: 'ext', at: i, cap: 3250 }).error);
});
test('mélange : l’eau d’un bon captage améliore l’eau qui entre dans l’usine', () => {
  const s = rich(), q = E.inflow(s, s.plants[0]).n; s.sources.push({ type: 'nappe', at: FAB, acts: [], w: E.rawWater('dessalement', 0), cap: 4000, ready: 0, mode: 'normal' }); assert.ok(Math.abs(E.inflow(s, s.plants[0]).n - (q + 3) / 2) < 1e-9);
});
