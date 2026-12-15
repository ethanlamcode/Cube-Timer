export const EVENTS = [
  { id: '222', name: '2×2×2', short: '2×2', size: 2, group: 'Cubes' },
  { id: '333', name: '3×3×3', short: '3×3', size: 3, group: 'Cubes' },
  { id: '444', name: '4×4×4', short: '4×4', size: 4, group: 'Cubes' },
  { id: '555', name: '5×5×5', short: '5×5', size: 5, group: 'Cubes' },
  { id: '666', name: '6×6×6', short: '6×6', size: 6, group: 'Cubes' },
  { id: '777', name: '7×7×7', short: '7×7', size: 7, group: 'Cubes' },
  { id: 'pyram', name: 'Pyraminx', group: 'More puzzles' },
  { id: 'minx', name: 'Megaminx', group: 'More puzzles' },
  { id: 'skewb', name: 'Skewb', group: 'More puzzles' },
  { id: 'sq1', name: 'Square-1', group: 'More puzzles' },
  { id: 'clock', name: 'Clock', group: 'More puzzles' },
  { id: '333oh', name: '3×3 One-handed', group: 'Specialty' },
  { id: '333bf', name: '3×3 Blindfolded', group: 'Specialty', noInspection: true },
  { id: '444bf', name: '4×4 Blindfolded', group: 'Specialty', noInspection: true },
  { id: '555bf', name: '5×5 Blindfolded', group: 'Specialty', noInspection: true },
  { id: '333mbf', name: '3×3 Multi-blind', group: 'Specialty', noInspection: true, practice: true },
  { id: '333fm', name: '3×3 Fewest moves', group: 'Specialty', noInspection: true, practice: true },
];
export function inspectionPenalty(ms) { return ms >= 17000 ? 'DNF' : ms >= 15000 ? '+2' : null; }
export function resultValue(solve) { return solve.penalty === 'DNF' ? Infinity : solve.time + (solve.penalty === '+2' ? 2000 : 0); }
export function formatTime(ms) {
  if (ms == null) return '—';
  if (!Number.isFinite(ms)) return 'DNF';
  const cs = Math.floor(ms / 10);
  const seconds = Math.floor(cs / 100);
  return `${seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : seconds}.${String(cs % 100).padStart(2, '0')}`;
}
export function average(solves, count) {
  if (solves.length < count) return null;
  const times = solves.slice(-count).map(resultValue).sort((a, b) => a - b).slice(1, -1);
  return times.reduce((a, b) => a + b, 0) / times.length;
}
export function averageDetails(solves, count, end = solves.length) {
  if (count < 3 || end < count || end > solves.length) return null;
  const start = end - count;
  const entries = solves.slice(start, end).map((solve, i) => ({ solve, number: start + i + 1 }));
  const ranked = [...entries].sort((a, b) => resultValue(a.solve) - resultValue(b.solve) || a.number - b.number);
  const excluded = new Set([ranked[0].number, ranked.at(-1).number]);
  const value = ranked.slice(1, -1).reduce((sum, entry) => sum + resultValue(entry.solve), 0) / (count - 2);
  return { value, start, end, entries: entries.map(entry => ({ ...entry, excluded: excluded.has(entry.number) })) };
}
export function bestAverage(solves, count) {
  let best = null;
  for (let end = count; end <= solves.length; end++) {
    const candidate = averageDetails(solves, count, end);
    // Keep the earliest window when averages tie, including all-DNF sessions.
    if (!best || candidate.value < best.value) best = candidate;
  }
  return best;
}
export function readSaved(storage) {
  try {
    const value = JSON.parse(storage.getItem('split-v1'));
    return { event: EVENTS.some(e => e.id === value?.event) ? value.event : '333', inspection: value?.inspection === true,
      solves: Array.isArray(value?.solves) ? value.solves.filter(s => s && typeof s.id === 'string' && EVENTS.some(e => e.id === s.event) && Number.isFinite(s.time) && s.time >= 0 && [null, '+2', 'DNF'].includes(s.penalty) && typeof s.scramble === 'string') : [] };
  } catch { return { event: '333', inspection: false, solves: [] }; }
}
