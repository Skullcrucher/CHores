const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), S = require('../store.js');

test('même graine et mêmes décisions donnent le même score', () => {
  const t = E.botGame('x', 10, 'mixte');
  assert.equal(E.play('x', 10, t).total, E.play('x', 10, JSON.parse(JSON.stringify(t))).total);
  assert.deepEqual(E.schedule('x', 10), E.schedule('x', 10));
});
test('l’aléa fait toujours partie du bulletin', () => {
  for (let i = 0; i < 200; i++) for (const y of E.schedule('g' + i, 14)) { assert.ok(y.pair.includes(y.hit)); assert.notEqual(y.pair[0], y.pair[1]); }
});
test('décisions illégales refusées', () => {
  const s = E.initial(), bad = [null, { t: 'src', k: 'dessalement', at: 30 }, { t: 'src', k: '__proto__', at: 5 }, { t: 'pipe', p: [1, 80] }, { t: 'pipe', p: [2, 1] }, { t: 'res', at: 5 }, { t: 'prot', at: 5 }, { t: 'zz' }];
  for (const a of bad) assert.ok(E.apply(s, a).error, JSON.stringify(a));
  assert.equal(s.money, E.initial().money);
});
test('pas plus de trois chantiers, ni au-delà du budget', () => {
  const s = E.initial(); for (let i = 0; i < 3; i++) assert.ok(!E.apply(s, { t: 'leak' }).error);
  assert.match(E.apply(s, { t: 'prot', at: s.sources[0].at }).error, /chantiers/);
  const p = E.initial(); p.money = 1; assert.match(E.apply(p, { t: 'leak' }).error, /Budget/);
});
test('les scores restent entre 0 et 100, quel que soit l’aléa', () => {
  for (const b in E.BOTS) for (const y of E.play('b', 10, E.botGame('b', 10, b)).years) for (const k in y.scores) assert.ok(y.scores[k] >= 0 && y.scores[k] <= 100.0001);
});
test('distance et relief renchérissent les conduites', () => {
  const s = E.initial(), m = E.TOWNS[0].at, c = n => E.routes(s, m, E.TOWNS.find(t => t.id === n).at)[0].cost;
  assert.ok(c('essarts') < c('sablon'));
  const flat = E.pathCost(s, [E.id(4, 5), E.id(4, 6)]), steep = E.pathCost(s, [E.id(4, 9), E.id(4, 10)]);
  assert.ok(steep > flat);
});
test('réservoir et protection améliorent la crise', () => {
  const s = E.initial(); s.money = 99; const a = E.evaluate(s, 'secheresse').crisis.share;
  E.apply(s, { t: 'res', at: E.id(5, 8) }); assert.ok(E.evaluate(s, 'secheresse').crisis.share > a);
  const p = E.initial(), before = E.evaluate(p, 'pollution').crisis.share; E.apply(p, { t: 'prot', at: p.sources[0].at });
  assert.ok(E.evaluate(p, 'pollution').crisis.share > before);
});
test('équilibre : jouer paie, un mix bat le tout-dessalement', () => {
  const avg = b => [1, 2, 3, 4].reduce((s, i) => s + E.play('e' + i, 10, E.botGame('e' + i, 10, b)).total, 0) / 4;
  const none = E.play('e1', 10, [], 10).total;
  assert.ok(avg('mixte') > avg('littoral')); assert.ok(avg('littoral') > none + 100);
});
test('codes d’équipe : aller-retour, accents, code abîmé, contenu hostile', () => {
  const season = { name: 'Été', seed: 'abc', total: 10, start: '2027-01-04', weekends: false, pace: 'jour' };
  const team = { id: 'tabcd', name: 'Équipe <b>', color: '#112233', turns: E.botGame('abc', 10, 'mixte', 3) };
  const o = S.decode(S.encode({ season, team }));
  assert.equal(o.season.name, 'Été'); assert.equal(E.play('abc', 10, o.team.turns).total, E.play('abc', 10, team.turns).total);
  assert.equal(S.decode('EAU1.abc'), null); assert.equal(S.decode('rien'), null);
  assert.equal(S.cleanTeam('tabcd', { name: 'x', color: '"><script>' }).color, '#ff6a4d');
  assert.doesNotThrow(() => E.play('abc', 10, S.cleanTeam('tabcd', { name: 'x', turns: [{ actions: [{ t: 'pipe', p: [{}, 'a'] }, 5], prio: [1], tariff: 'constructor' }, null, 4] }).turns));
});
test('calendrier : dix jours ouvrés tiennent en deux semaines', () => {
  const s = { start: '2027-01-04', total: 10, weekends: false, pace: 'jour' };
  assert.equal(S.dateOf(s, 9).getDate(), 15); assert.equal(S.opened(s, new Date(2027, 0, 3)), 0);
  assert.equal(S.opened(s, new Date(2027, 0, 4, 9)), 1); assert.equal(S.opened(s, new Date(2027, 0, 10)), 5); assert.equal(S.opened(s, new Date(2027, 5, 1)), 10);
});
