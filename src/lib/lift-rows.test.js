import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liftRows, sparkline } from './progress.js';

const DAY = 86400000;
const NOW = new Date(2026, 11, 31, 18).getTime();
let n = 0;
const top = (exerciseId, daysAgo, weightKg, reps, type = 'top') => (
  { id: `s${++n}`, sessionId: `d${daysAgo}`, exerciseId, type, weightKg, reps, completedAt: NOW - daysAgo * DAY });

const bench = { id: 'bench', name: 'Bench press', equipment: 'barbell' };
const row = { id: 'row', name: 'Row', equipment: 'cable' };
const pull = { id: 'pull', name: 'Pull-up', equipment: 'bodyweight' };

test('liftRows: newest session first, with the change over the last 3 months', () => {
  const rows = liftRows([row, bench], [
    top('row', 20, 50, 10), top('row', 9, 52.5, 10),
    top('bench', 200, 60, 5), top('bench', 30, 85, 5), top('bench', 2, 90, 5),
  ], NOW);
  assert.deepEqual(rows.map((r) => r.id), ['bench', 'row']);
  assert.equal(rows[0].points.length, 2); // the one from 200 days ago is outside the 3 months
  assert.equal(rows[0].change.text, '+6 kg in 3 months');
  assert.equal(rows[0].latest.set.weightKg, 90);
  assert.equal(rows[0].stall, null);
});

test('liftRows: a stalled lift carries its session count', () => {
  const sets = [top('bench', 30, 90, 5), top('bench', 20, 85, 5), top('bench', 10, 85, 5), top('bench', 3, 85, 5)];
  assert.equal(liftRows([bench], sets, NOW)[0].stall.sessions, 3);
});

test('liftRows: a lift not trained for months stays listed, without a trend', () => {
  const [r] = liftRows([bench], [top('bench', 200, 80, 5), top('bench', 190, 82.5, 5)], NOW);
  assert.equal(r.points.length, 0);
  assert.equal(r.change, null);
  assert.equal(r.latest.t, NOW - 190 * DAY);
});

test('liftRows: lifts with only warm-ups, or no sets, have no row', () => {
  assert.deepEqual(liftRows([bench, row], [top('bench', 1, 40, 8, 'warmup')], NOW), []);
});

test('liftRows: bodyweight at 0 kg is never stalled and has no e1RM trend', () => {
  const [r] = liftRows([pull], [9, 7, 5, 3, 1].map((d) => top('pull', d, 0, 12 - d)), NOW);
  assert.equal(r.stall, null);
  assert.equal(r.change, null);
  assert.deepEqual(r.points, []);
  assert.equal(r.latest.set.completedAt, NOW - DAY);
});

test('sparkline spans the box, highest value on top', () => {
  const pts = [{ t: 0, e1rm: 100 }, { t: 5, e1rm: 110 }, { t: 10, e1rm: 105 }];
  assert.equal(sparkline(pts, 80, 24), '2,22 40,2 78,12');
  assert.equal(sparkline([{ t: 0, e1rm: 90 }, { t: 9, e1rm: 90 }], 80, 24), '2,12 78,12'); // flat: centred
  assert.equal(sparkline(pts.slice(0, 1), 80, 24), '');
});
