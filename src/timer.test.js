import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectionPenalty, average, averageDetails, bestAverage, formatTime, readSaved, EVENTS } from './timer.js';
test('inspection penalties apply at the precise WCA boundaries', () => {
  assert.equal(inspectionPenalty(14999), null);
  assert.equal(inspectionPenalty(15000), '+2');
  assert.equal(inspectionPenalty(16999), '+2');
  assert.equal(inspectionPenalty(17000), 'DNF');
});
test('averages trim best and worst and handle DNF and penalties', () => {
  const solves = [10, 11, 12, 13, 14].map(n => ({ time: n * 1000, penalty: null }));
  assert.equal(average(solves, 5), 12000);
  solves[4].penalty = 'DNF';
  assert.equal(average(solves, 5), 12000);
  solves[3].penalty = 'DNF';
  assert.equal(average(solves, 5), Infinity);
  assert.equal(average(solves.slice(0, 4), 5), null);
  assert.equal(average([{ time: 10000, penalty: '+2' }, ...solves.slice(0, 4).map(s => ({ ...s, penalty: null }))], 5), 11666.666666666666);
});
test('time formatting preserves centiseconds and minutes', () => {
  assert.equal(formatTime(61029), '1:01.02');
  assert.equal(formatTime(0), '0.00');
  assert.equal(formatTime(Infinity), 'DNF');
});
test('session best averages use consecutive windows and retain their exact solves', () => {
  const solves = [50, 14, 13, 12, 11, 10, 50].map((n, i) => ({ id: String(i), time: n * 1000, penalty: null, scramble: `scramble ${i}` }));
  const best = bestAverage(solves, 5);
  assert.equal(best.value, 12000);
  assert.equal(best.start, 1); assert.equal(best.end, 6);
  assert.deepEqual(best.entries.map(e => e.solve.scramble), solves.slice(1, 6).map(s => s.scramble));
  assert.deepEqual(best.entries.filter(e => e.excluded).map(e => e.number), [2, 6]);
  assert.equal(bestAverage(solves, 12), null);
  const twelve = Array.from({ length: 14 }, (_, i) => ({ time: (30 - i) * 1000, penalty: null }));
  assert.equal(bestAverage(twelve, 12).start, 2);
  assert.equal(bestAverage(twelve, 12).value, 22500);
});
test('best averages handle penalties, DNFs, and ties without losing a window', () => {
  const solves = Array.from({ length: 6 }, (_, i) => ({ time: (10 + i) * 1000, penalty: null }));
  solves[0].penalty = 'DNF'; solves[1].penalty = 'DNF';
  assert.equal(bestAverage(solves, 5).start, 1);
  assert.equal(bestAverage(solves, 5).value, 14000);
  solves[2].penalty = '+2';
  assert.equal(bestAverage(solves, 5).value, 43000 / 3);
  const tied = Array.from({ length: 7 }, () => ({ time: 10000, penalty: null }));
  assert.equal(bestAverage(tied, 5).start, 0);
  assert.deepEqual(averageDetails(tied, 5).entries.filter(e => e.excluded).map(e => e.number), [3, 7]);
  assert.equal(bestAverage(tied.map(s => ({ ...s, penalty: 'DNF' })), 5).value, Infinity);
});
test('saved data is validated and all 17 current events are available', () => {
  assert.equal(EVENTS.length, 17);
  assert.equal(new Set(EVENTS.map(e => e.id)).size, 17);
  assert.deepEqual(readSaved({ getItem: () => '{broken' }).solves, []);
  assert.equal(readSaved({ getItem: () => '{"event":"invalid","solves":[null]}' }).event, '333');
  assert.deepEqual(readSaved({ getItem: () => '{"solves":[null]}' }).solves, []);
});
