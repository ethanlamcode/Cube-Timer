import { describe, it, expect } from 'vitest';
import { createScrambleSVG } from './scramble-preview';
import { EVENTS } from './timer';

// JSDOM does not implement constructable stylesheets used by cubing's custom
// elements. The static SVG renderer needs no stylesheet or WebGL simulation.
CSSStyleSheet.prototype.replaceSync ??= function () {};

const samples = { clock: 'UR3+ DR2- y2 U1+', sq1: '(1, 0) / (0, -3)', minx: 'R++ D-- U', pyram: "R U' r", skewb: "R U' B" };
function colors(svg) {
  const visibleGradientIds = new Set([...svg.querySelectorAll('[style]')].map(el => el.style.fill.match(/url\(#(.*?)\)/)?.[1]).filter(Boolean));
  return [...svg.querySelectorAll('radialGradient')].filter(g => visibleGradientIds.has(g.id)).map(g => g.querySelector('stop').getAttribute('stop-color'));
}

describe('real scramble diagrams', () => {
  it.each(EVENTS)('renders all faces for $id using its actual puzzle state', async event => {
    const scramble = samples[event.id] || (['444', '555', '666', '777', '444bf', '555bf'].includes(event.id) ? 'Rw U2 F' : "R U R'");
    const svg = await createScrambleSVG(event.id, scramble);
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('aria-label')).toContain(scramble);
    const renderedColors = colors(svg).flat();
    expect(renderedColors.length).toBeGreaterThan(0);
    expect(renderedColors).not.toContain('undefined');
    expect(renderedColors).not.toContain(null);
  });
  it('shows the scrambled state, and restores the solved colors after the inverse', async () => {
    const solved = await createScrambleSVG('333', '');
    const scrambled = await createScrambleSVG('333', 'R U');
    const restored = await createScrambleSVG('333', "R U U' R'");
    expect(colors(scrambled)).not.toEqual(colors(solved));
    expect(colors(restored)).toEqual(colors(solved));
  });
  it('fails explicitly for invalid puzzle or notation instead of showing a solved puzzle', async () => {
    await expect(createScrambleSVG('not-an-event', 'R')).rejects.toThrow();
    await expect(createScrambleSVG('333', 'INVALID')).rejects.toThrow();
  });
});
