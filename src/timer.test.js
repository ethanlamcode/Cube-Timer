import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectionPenalty, average, formatTime, readSaved, EVENTS } from './timer.js';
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
test('saved data is validated and all 17 current events are available', () => {
  assert.equal(EVENTS.length, 17);
  assert.equal(new Set(EVENTS.map(e => e.id)).size, 17);
  assert.deepEqual(readSaved({ getItem: () => '{broken' }).solves, []);
  assert.equal(readSaved({ getItem: () => '{"event":"invalid","solves":[null]}' }).event, '333');
  assert.deepEqual(readSaved({ getItem: () => '{"solves":[null]}' }).solves, []);
});
