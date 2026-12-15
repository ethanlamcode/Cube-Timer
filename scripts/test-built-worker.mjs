import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { Alg } from 'cubing/alg';
import { puzzles } from 'cubing/puzzles';
import { EVENTS } from '../src/timer.js';

// Find the worker URL used by the page, not an unused emitted library asset.
const assets = new URL('../dist/assets/', import.meta.url);
const files = await readdir(assets);
const sources = await Promise.all(files.filter(f => f.endsWith('.js')).map(f => readFile(new URL(f, assets), 'utf8')));
const entries = new Set(sources.flatMap(s => [...s.matchAll(/"(?:\/Cube-Timer)?\/assets\/(search-worker-entry-[\w-]+\.js)"/g)].map(m => m[1])));
assert.equal(entries.size, 1, 'Page must reference one explicitly bundled worker');
const worker = new Worker(new URL('./worker-test-host.mjs', import.meta.url), { workerData: { entry: new URL([...entries][0], assets).href } });
const deadline = setTimeout(() => { console.error('Built worker timed out'); worker.terminate(); process.exitCode = 1; }, 120000);
let nextId = 0;
async function call(method, ...args) {
  const id = String(++nextId);
  const response = once(worker, 'message');
  worker.postMessage({ id, type: 'APPLY', path: [method], argumentList: args.map(value => ({ type: 'RAW', value })) });
  const [message] = await response;
  assert.equal(message.id, id);
  assert.equal(message.type, 'RAW', JSON.stringify(message));
  return message.value;
}
try {
  const [ready] = await once(worker, 'message');
  assert.equal(ready, 'comlink-exposed');
  await call('setDebugMeasurePerf', false);
  await call('setScramblePrefetchLevel', 'none');
  for (const event of EVENTS) {
    const scramble = await call('randomScrambleStringForEvent', event.id === '333mbf' ? '333bf' : event.id);
    assert.ok(new Alg(scramble).toString().length > 0, event.id);
    console.log(`Built worker: ${event.id} scramble OK`);
  }
  const cube = await puzzles['3x3x3'].kpuzzle();
  const state = cube.defaultPattern().applyAlg("R U F2 L D'");
  const solution = await call('solve333ToString', state.patternData);
  assert.ok(state.applyAlg(solution).experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true }));
  console.log('Built worker: camera 3×3 solver OK');
} finally {
  clearTimeout(deadline);
  await worker.terminate();
}
