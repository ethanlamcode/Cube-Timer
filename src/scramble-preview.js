// Use the same puzzle definitions and notation as the scramble generator.
// Apply the entire scramble to the solved state, then render that exact state.
export async function createScrambleSVG(eventId, scramble) {
  const [{ puzzles, wcaEventInfo }, { ExperimentalSVGAnimator }] = await Promise.all([
    import('cubing/puzzles'), import('cubing/twisty'),
  ]);
  const info = wcaEventInfo(eventId);
  const loader = info && puzzles[info.puzzleID];
  if (!loader) throw new Error(`Unknown event: ${eventId}`);
  const [puzzle, source] = await Promise.all([loader.kpuzzle(), loader.svg()]);
  const pattern = puzzle.defaultPattern().applyAlg(scramble);
  const renderer = new ExperimentalSVGAnimator(puzzle, source);
  renderer.drawPattern(pattern);
  const svg = renderer.svgElement;
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${info.eventName} after the scramble: ${scramble}`);
  return svg;
}
