const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), S = require('../store.js');
const SE = (seed, o) => ({ v: 2, name: 'Été', seed, total: 10, start: '2027-01-04', weekends: false, pace: 'jour', level: 'confirme', ...o });
const bot = (s, b, n = 10) => { let t = [], i = 0; for (t of E.botGame(s, b)) if (++i >= n) break; return t; };
const rich = s => { s.money = 500; s.maxWorks = 99; return s; };
const at = n => E.TOWNS.find(t => t.id === n).at;

test('même graine et mêmes décisions donnent le même score', () => {
  const s = SE('x'), t = bot(s, 'mixte'); assert.equal(E.play(s, t).total, E.play(s, JSON.parse(JSON.stringify(t))).total);
});
test('calendrier de saison cohérent, double crise finale annoncée', () => {
  for (let i = 0; i < 150; i++) for (const n of [5, 10, 14]) {
    const c = E.schedule('g' + i, n);
    c.forEach((y, k) => { assert.ok(y.hit.every(h => y.pair.includes(h))); assert.notEqual(y.pair[0], y.pair[1]); assert.ok(E.FILES[y.file]); assert.ok(y.offers.every(o => o.due < n && o.due >= k)); });
    assert.equal(new Set(c.map(y => y.file)).size, n); assert.equal(c.at(-1).hit.filter(E.isHard).length, 2); assert.equal(c.filter(y => y.rule).length, 2);
  }
});
test('décisions illégales refusées', () => {
  const s = E.initial(), bad = [null, { t: 'src', k: 'dessalement', at: 30 }, { t: 'src', k: '__proto__', at: 5 }, { t: 'pipe', p: [1, 80], d: 2 }, { t: 'pipe', p: [30, 31], d: 9 }, { t: 'pipe', p: [30, 31] }, { t: 'res', at: 5 }, { t: 'prot', at: 5 }, { t: 'zz' }];
  for (const a of bad) assert.ok(E.apply(s, a).error, JSON.stringify(a));
  assert.equal(s.money, E.initial().money);
});
test('chantiers, budget et emprunt limités', () => {
  const s = rich(E.initial()); s.maxWorks = 2; E.apply(s, { t: 'leak' }); E.apply(s, { t: 'leak' }); assert.match(E.apply(s, { t: 'leak' }).error, /chantiers/);
  const p = E.initial(); p.money = 1; assert.match(E.apply(p, { t: 'leak' }).error, /Budget/);
  assert.ok(!E.apply(p, { t: 'loan' }).error); assert.equal(p.money, 16); assert.ok(E.apply(p, { t: 'loan' }).error);
});
test('un goulot limite la commune ; élargir la conduite le lève', () => {
  const s = rich(E.initial()); s.sources[0].level = 3;
  for (const k of s.pipes.keys()) s.pipes.set(k, 1);
  const a = E.flow(s); assert.ok(a.served.montrive < .5); for (const q of a.load.values()) assert.ok(q <= 14.001);
  E.apply(s, { t: 'pipe', p: [E.id(5, 7), E.id(5, 8), E.id(5, 9)], d: 3 }); assert.ok(E.flow(s).served.montrive > .99);
});
test('conservation de l’eau et capacités respectées', () => {
  for (const b in E.BOTS) { const s = SE('c'), { state } = E.play(s, bot(s, b)), f = E.flow(state);
    let q = 0; for (const [o, v] of f.used) { q += v; assert.ok(v <= E.capacity(state, o) + 1e-6); }
    assert.ok(Math.abs(q * (1 - state.leak) - f.delivered) < .1 + q * .002); for (const [k, v] of f.load) assert.ok(v <= E.SIZES[state.pipes.get(k)].cap + 1e-6); }
});
test('une boucle protège de la rupture', () => {
  const s = rich(E.initial()), before = E.evaluate(s, 'rupture').crisis.share, r = E.routes(s, E.id(5, 7), at('montrive'), 2).find(r => r.key === 'boucle');
  assert.ok(!E.apply(s, { t: 'pipe', p: r.path, d: 2 }).error); assert.equal(before, 0); assert.ok(E.evaluate(s, 'rupture').crisis.share > .1);
});
test('captage en chantier : rien avant l’année prévue', () => {
  const s = rich(E.initial()), i = [...E.TERRAIN].findIndex((_, i) => E.siteOk('dessalement', i)); E.apply(s, { t: 'src', k: 'dessalement', at: i });
  assert.equal(E.capacity(s, s.sources[1]), 0); s.year = 2; assert.ok(E.capacity(s, s.sources[1]) > 0);
});
test('ripostes : citernes payantes et plus d’habitants servis', () => {
  const s = E.initial(), a = E.evaluate(s, 'panne', 0), b = E.evaluate(s, 'panne', 1); assert.ok(b.respCost > 0 && b.crisis.share > a.crisis.share && b.trustAfter > a.trustAfter);
});
test('contrat : prime si tenu, points perdus si raté', () => {
  const run = v => { const s = E.initial(); s.contracts = [{ id: 'a', k: 'leak', v, m: 6, due: 0 }]; E.endYear(s, ['calme'], 0); return s.bonus; };
  assert.equal(run(30), 15); assert.equal(run(5), -25);
});
test('scores toujours entre 0 et 100', () => {
  for (const b in E.BOTS) { const s = SE('b', { level: 'expert' }); for (const y of E.play(s, bot(s, b)).years) for (const k in y.scores) assert.ok(y.scores[k] >= 0 && y.scores[k] <= 100.0001); }
});
test('équilibre : le jeu punit l’inaction et ne se gagne pas tout seul', () => {
  let m = 0; for (const x of ['e1', 'e2', 'e3']) { const s = SE(x), t = E.play(s, bot(s, 'mixte')).total; m += t / 3; assert.ok(t < 800); assert.ok(E.play(s, [], 10).total < 200); }
  assert.ok(m > 450);
});
test('codes d’équipe : aller-retour, code abîmé, contenu hostile', () => {
  const season = SE('abc'), team = { id: 'tabcd', name: 'Équipe <b>', color: '#112233', turns: bot(season, 'mixte', 4) }, o = S.decode(S.encode({ season, team }));
  assert.equal(o.season.name, 'Été'); assert.equal(E.play(o.season, o.team.turns).total, E.play(season, team.turns).total);
  assert.equal(S.decode('EAU2.abc'), null); assert.equal(S.decode('rien'), null); assert.equal(S.cleanTeam('tabcd', { name: 'x', color: '"><script>' }).color, '#ff6a4d');
  const bad = S.cleanTeam('tabcd', { name: 'x', turns: [{ actions: [{ t: 'pipe', p: [{}, 'a'], d: 'x' }, 5], prio: [1], tariff: 'constructor', maint: 'toString', modes: { 72: 'valueOf' }, accept: [{}], choice: 1e9, resp: 77 }, null, 4] });
  assert.doesNotThrow(() => E.play(season, bad.turns));
});
test('la crise reste en attente jusqu’à la riposte', () => {
  const s = SE('p'), i = E.schedule('p', 10).findIndex(y => y.hit.some(E.isHard)), t = Array.from({ length: i + 1 }, () => ({ choice: 0 }));
  assert.ok(E.pending(s, t)); t[i].resp = 0; assert.ok(!E.pending(s, t));
});
test('dix jours ouvrés tiennent en deux semaines', () => {
  const s = SE('d'); assert.equal(S.dateOf(s, 9).getDate(), 15); assert.equal(S.opened(s, new Date(2027, 0, 3)), 0); assert.equal(S.opened(s, new Date(2027, 0, 10)), 5); assert.equal(S.opened(s, new Date(2027, 5, 1)), 10);
});
