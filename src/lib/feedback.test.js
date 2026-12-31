import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prFor, weeklyMuscleSets, fmtSetCount, sessionSummary, fmtChange, summaryText } from './feedback.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 10, 21); // Wednesday
let n = 0;
const set = (o) => ({ id: `s${++n}`, sessionId: 'x', sessionExerciseId: 'se', exerciseId: 'bench', type: 'top', weightKg: 100, reps: 5, completedAt: NOW, ...o });

test('prFor: beats every earlier top set of the same lift', () => {
  const old = [set({ weightKg: 100, reps: 5, completedAt: at(2026, 10, 1) }), set({ weightKg: 105, reps: 3, completedAt: at(2026, 10, 8) })];
  const pr = prFor(set({ weightKg: 102.5, reps: 5 }), old);
  assert.ok(pr);
  assert.equal(Math.round(pr.previous * 10) / 10, 116.7); // 105 × 3 beats 100 × 5
  assert.equal(Math.round(pr.gain * 10) / 10, 2.9); // 102.5 × 5 = 119.6
});

test('prFor: ties, warm-ups, other lifts and first sets are not PRs', () => {
  const old = [set({ weightKg: 100, reps: 5, completedAt: at(2026, 10, 1) })];
  assert.equal(prFor(set({ weightKg: 100, reps: 5 }), old), null);
  assert.equal(prFor(set({ type: 'backoff', weightKg: 200 }), old), null);
  assert.equal(prFor(set({ exerciseId: 'squat', weightKg: 200 }), old), null);
  assert.equal(prFor(set({ weightKg: 200 }), []), null);
  // A later set doesn't count against an earlier one.
  assert.ok(prFor(set({ weightKg: 110, completedAt: at(2026, 10, 2) }), [...old, set({ weightKg: 150, completedAt: at(2026, 10, 9) })]));
});

test('weeklyMuscleSets: primary counts 1, others ½, only work sets this week', () => {
  const exercises = new Map([
    ['bench', { muscles: ['chest', 'arms'] }],
    ['dip', { muscles: ['arms'] }],
    ['curl', {}],
  ]);
  const sets = [
    set({ exerciseId: 'bench' }), set({ exerciseId: 'bench', type: 'backoff' }), set({ exerciseId: 'bench', type: 'warmup' }),
    set({ exerciseId: 'dip' }),
    set({ exerciseId: 'curl' }),
    set({ exerciseId: 'dip', completedAt: at(2026, 10, 18) }), // last Sunday
  ];
  const { rows, unassigned } = weeklyMuscleSets(sets, exercises, NOW);
  assert.deepEqual(rows.map((r) => [r.label, r.sets]), [['Arms', 2], ['Chest', 2]]);
  assert.equal(unassigned, 1);
});

test('fmtSetCount', () => {
  assert.equal(fmtSetCount(4), '4');
  assert.equal(fmtSetCount(4.5), '4½');
  assert.equal(fmtSetCount(0.5), '½');
});

test('sessionSummary: change vs the last session before it, PRs and totals', () => {
  const s1 = at(2026, 10, 14, 10);
  const s2 = at(2026, 10, 21, 10);
  const prior = [
    set({ sessionId: 'old', weightKg: 100, reps: 5, completedAt: s1 + 60000 }),
    set({ sessionId: 'old', exerciseId: 'row', weightKg: 80, reps: 8, completedAt: s1 + 120000 }),
  ];
  const benchSets = [
    set({ sessionId: 'new', type: 'warmup', weightKg: 60, reps: 8, completedAt: s2 + 60000 }),
    set({ sessionId: 'new', weightKg: 105, reps: 5, completedAt: s2 + 120000 }),
    set({ sessionId: 'new', type: 'backoff', weightKg: 90, reps: 8, completedAt: s2 + 180000 }),
  ];
  const rowSets = [set({ sessionId: 'new', exerciseId: 'row', weightKg: 75, reps: 8, completedAt: s2 + 240000 })];
  const sum = sessionSummary(
    { startedAt: s2, endedAt: s2 + 64 * 60000 },
    [{ exercise: { name: 'Bench' }, sets: benchSets }, { exercise: { name: 'Row' }, sets: rowSets }, { exercise: { name: 'Empty' }, sets: [] }],
    [...prior, ...benchSets, ...rowSets],
  );
  assert.deepEqual(sum.lifts.map((l) => [l.name, l.e1rm, l.change, l.pr]), [['Bench', 123, 6, true], ['Row', 95, -6, false]]);
  assert.equal(sum.sets, 4);
  assert.equal(sum.workSets, 3);
  assert.equal(sum.volumeKg, 105 * 5 + 90 * 8 + 75 * 8);
  assert.equal(sum.prCount, 1);
  assert.equal(summaryText(sum), [
    'Gym Log · Wed 21 Oct · 1h 04',
    '',
    'Bench: 105 × 5 (e1RM 123 +6) PR',
    'Row: 75 × 8 (e1RM 95 −6)',
    '',
    '4 sets · 1,845 kg moved · 1 PR',
  ].join('\n'));
});

test('fmtChange', () => {
  assert.equal(fmtChange(null), '');
  assert.equal(fmtChange(0), 'same');
  assert.equal(fmtChange(3), '+3');
  assert.equal(fmtChange(-2), '−2');
});

import { volumeChange, workoutVolumes, fmtVolumeChange } from './feedback.js';

test('volumeChange is a whole percentage against the last time', () => {
  assert.equal(volumeChange(5400, 5000), 8);
  assert.equal(volumeChange(4500, 5000), -10);
  assert.equal(volumeChange(5000, 5000), 0);
  assert.equal(volumeChange(5000, 0), null);
  assert.equal(volumeChange(5000, undefined), null);
});

test('fmtVolumeChange and the share text carry the volume change', () => {
  assert.equal(fmtVolumeChange(8), '+8%');
  assert.equal(fmtVolumeChange(-10), '−10%');
  assert.equal(fmtVolumeChange(0), 'same');
  const base = { startedAt: Date.UTC(2026, 9, 28), durationMs: 3600000, lifts: [], sets: 12, volumeKg: 5400, prCount: 0 };
  assert.ok(!summaryText(base).includes('vs last'));
  assert.ok(summaryText({ ...base, volumeVs: { pct: 8, name: 'Push' } }).endsWith('+8% volume vs last Push'));
});

test('workoutVolumes: last sessions of one saved workout, oldest first', () => {
  const finished = [1, 2, 3, 4].map((n) => ({ id: `s${n}`, workoutId: n === 3 ? 'other' : 'w', startedAt: n * 1000 })).reverse();
  const out = workoutVolumes(finished, 'w', (s) => Number(s.id.slice(1)) * 100, 2);
  assert.deepEqual(out.map((o) => [o.id, o.volumeKg]), [['s2', 200], ['s4', 400]]);
  assert.deepEqual(workoutVolumes(finished, null, () => 0), []);
});
