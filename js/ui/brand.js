// Maestro brand assets as inline SVG: line icons, experience bars and the wordmark. Ink on
// paper; the one accent colour (CSS --accent) is applied by the caller, never here.

// Pip, the penguin coach, has been retired: coaching is set as type (and spoken). These stubs
// keep older call sites harmless.
export const POSES = {};
export function pip() {
  return '';
}
export function pipFace() {
  return '';
}
export function setPose() {}

// ---- icons (24 x 24 line drawings: one 1.75 px ink stroke, square ends) -------------------
const LINE = {
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="M20 12H5M11 5l-7 7 7 7"/>',
  fwd: '<path d="M4 12h15M13 5l7 7-7 7"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  up: '<path d="M12 20V5M5 11l7-7 7 7"/>',
  down: '<path d="M12 4v15M5 13l7 7 7-7"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M4 15v5h16v-5"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  retry: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4v5h5"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  note: '<ellipse cx="8" cy="17.5" rx="3.5" ry="2.6" transform="rotate(-20 8 17.5)" fill="currentColor" stroke="none"/><path d="M11.2 16.5V4l6 2.5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.6" fill="currentColor"/>',
  chart: '<path d="M4 20h16M6.5 20v-6M11.5 20V8M16.5 20V4"/>',
  home: '<path d="M4 20V10l8-6 8 6v10z"/><path d="M10 20v-6h4v6"/>',
  sparkle: '<path d="M12 3v18M3 12h18M6 6l12 12M18 6 6 18"/>',
  metronome: '<path d="M9 3.5h6l4 17H5z"/><path d="M12 15l5-9M7 15.5h10"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.5M16 3.5c0 5-8 5-8 8.5s8 3.5 8 8.5"/>',
  levels: '<path d="M4 6h16M4 12h11M4 18h6"/>',
  ear: '<path d="M7 9.5a5 5 0 0 1 10 0c0 3.5-3 4-3 7a2.5 2.5 0 0 1-5 .5"/>',
  flame: '<path d="M12 3.5c1 3 4.5 5 4.5 9.5a4.5 4.5 0 0 1-9 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 0-3-.5-5.5.5-8z"/>',
  flameOff: '<path d="M12 3.5c1 3 4.5 5 4.5 9.5a4.5 4.5 0 0 1-9 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 0-3-.5-5.5.5-8z" stroke-dasharray="2 2"/>',
  bolt: '<path d="M13.5 3 5.5 13.5h6l-1 7.5 8-10.5h-6z"/>',
  star: '<ellipse cx="12" cy="12" rx="6.5" ry="4.8" transform="rotate(-22 12 12)" fill="currentColor" stroke="none"/>',
  starOff: '<ellipse cx="12" cy="12" rx="6.5" ry="4.8" transform="rotate(-22 12 12)"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 20.5h8"/>',
  crown: '<path d="M4 18.5h16M4.5 16 3.5 7l5 4 3.5-6 3.5 6 5-4-1 9z"/>',
  pianokeys: '<rect x="3.5" y="5" width="17" height="14"/><path d="M9.2 5v14M14.8 5v14"/><path d="M7.4 5h3.6v8H7.4zM13 5h3.6v8H13z" fill="currentColor"/>',
};

export function icon(name, size = 24, cls = '') {
  const body = LINE[name] || LINE.note;
  return `<svg class="ic ic-${name} ${cls}" aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter">${body}</svg>`;
}

/** Experience level 1..4 as four rising hairline bars (filled up to the level). */
export function bars(level, size = 34) {
  const hs = [7, 12, 17, 22];
  return `<svg class="bars" aria-hidden="true" viewBox="0 0 28 26" width="${size}" height="${Math.round((size * 26) / 28)}">${hs
    .map((h, i) => `<rect x="${1.5 + i * 7}" y="${24.5 - h}" width="4" height="${h}" fill="${i < level ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.2"/>`)
    .join('')}</svg>`;
}

/** The wordmark: MAESTRO in Archivo, heavy and condensed. */
export function wordmark(size = 40) {
  return `<span class="wordmark" style="font-size:${size}px" role="img" aria-label="Maestro"><span aria-hidden="true">Maestro</span></span>`;
}

export const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Retired: celebrations are drawn in ink where they happen (see results.js and placement.js). */
export function confetti() {
  return () => {};
}

