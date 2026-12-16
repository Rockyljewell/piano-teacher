// One continuous keyboard ribbon. Both the white keys and the shorter black keys
// sample the same two curves so the keyboard can bend through the clouds.
import { pip } from './brand.js';

function keys() {
  const point = (n, depth) => {
    const x = 56 + n * 20 + depth * (n - 14) * 2.2;
    const y = 220 + 24 * Math.cos(x / 78 + 2) + depth * 59;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  function key(n, width, depth, side, top) {
    const face = [point(n, 0), point(n + width, 0), point(n + width, depth), point(n, depth)];
    return `<g fill="${side}" stroke="${side}" stroke-linejoin="round" stroke-width="3">
      <path d="M${face.join(' L')} Z" transform="translate(0 6)"/>
      <path d="M${face.join(' L')} Z" fill="${top}" stroke="${top}"/></g>`;
  }
  const octaves = Array.from({ length: 30 }, (_, i) => i);
  return `<g transform="translate(0 8)">
    ${octaves.map(i => key(i, .85, 1, '#afa7ed', 'url(#ivory)')).join('')}
    ${octaves.filter(i => ![2,6].includes(i % 7)).map(i => key(i + .64, .52, .55, '#16153b', 'url(#ebony)')).join('')}
  </g>`;
}

export function concert() {
  const stars = [[80,46,6],[135,150,9],[234,48,12],[276,98,4],[206,177,5],[503,138,9],[558,115,4],[421,45,6],[528,24,5],[456,173,4],[41,172,4]];
  const notes = [[101,110,-16,1,'#ffca53'],[169,62,12,.7,'#ffc0dc'],[503,102,15,1.2,'#ffda69'],[549,170,-13,.8,'#72f1ea']];
  return `<svg viewBox="0 0 600 300" preserveAspectRatio="xMaxYMax meet" width="100%" height="100%" overflow="visible">
    <defs>
      <linearGradient id="ivory" x2="0" y2="1"><stop stop-color="#dedbff"/><stop offset=".38" stop-color="#fff"/><stop offset="1" stop-color="#fbfaff"/></linearGradient>
      <linearGradient id="ebony" x2="0" y2="1"><stop stop-color="#251f58"/><stop offset="1" stop-color="#4c447d"/></linearGradient>
      <linearGradient id="clouds" x2="0" y2="1"><stop stop-color="#e4cdff"/><stop offset="1" stop-color="#866afa"/></linearGradient>
      <radialGradient id="moon-glow"><stop stop-color="#ffdea7" stop-opacity=".6"/><stop offset="1" stop-color="#ffdead" stop-opacity="0"/></radialGradient>
      <linearGradient id="staff"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".26" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>
    </defs>
    <ellipse cx="495" cy="116" rx="174" ry="116" fill="url(#moon-glow)"/>
    <g fill="none" stroke="url(#staff)" stroke-width="2">
      ${[0,1,2,3,4].map(i=>`<path transform="translate(0 ${i*12})" d="M-60 190 C90 242 107 34 278 111 S543 114 667 0"/>`).join('')}
    </g>
    <g fill="#fff">
      ${stars.map(([x,y,s]) => `<path transform="translate(${x} ${y}) scale(${s/10})" d="M0-12 Q1-1 10 0 Q1 1 0 12 Q-1 1-10 0 Q-1-1 0-12"/>`).join('')}
      ${Array.from({length: 24},(_,i)=>`<circle cx="${54+i*23}" cy="${15+((i*89)%197)}" r="${i%3+0.7}" opacity=".62"/>`).join('')}
    </g>
    <g fill="#fff4bb"><path d="M561 21a26 26 0 1 0 23 36 25 25 0 0 1-23-36"/></g>
    ${notes.map(([x,y,a,s,c],i)=>`<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})" fill="${c}">
      <g class="sky-note" style="--delay:-${i*1.5}s">
        <ellipse rx="9" ry="7" transform="rotate(-22)"/>
        ${i%2 ? '<path d="M5 0v-30q0-3 3-4l20-5q4-1 4 3v30h-5v-23l-17 4V0z"/><ellipse rx="9" ry="7" transform="translate(23 -6) rotate(-22)"/>' : '<path d="M5 0v-32q0-6 5-3c6 6 16 9 12 21-2-7-8-8-12-9V0z"/>'}
      </g></g>`).join('')}
    <path fill="url(#clouds)" opacity=".52" d="M-18 316q8-78 89-76a53 53 0 0 1 100-14q54-78 105-22l115 6q44-52 105-4a44 44 0 0 1 78-5q18-41 69-30v145z"/>
    <g transform="translate(164 12) rotate(-7 145 145)">${pip('conduct', 290, 'maestro-pip')}</g>
    ${keys()}
    <path fill="url(#clouds)" d="M-56 336q-4-75 63-62a53 53 0 0 1 100-13q67-34 91 30q32-1 55 45zm509 0q-2-52 58-55q12-52 70-39q32-35 72-22v116z"/>
  </svg>`;
}

// Distinct emblems are reused in the stage header and stage selector.
const emblems = [
  '<path d="M23 37q2-10-7-17M24 35q0-13 10-18" fill="none" stroke="#14815e" stroke-width="3" stroke-linecap="round"/><path fill="#16bd87" d="M23 27Q6 29 6 12q18-1 17 15"/><path fill="#47d599" d="M25 23Q23 6 42 6q1 18-17 17"/><path fill="#14815e" d="M9 40q13-14 30 0z"/>',
  '<path fill="#7650ee" d="M17 30V14q0-2 3-3l17-4v23h-5V16l-10 2v13z"/><ellipse cx="15" cy="32" rx="7" ry="6" fill="#936dff"/><ellipse cx="30" cy="30" rx="7" ry="6" fill="#7650ee"/>',
  '<path fill="#3292ed" d="M3 38 21 7q2-3 4 0l18 31Z"/><path fill="#fff" d="M14 19l7-12q2-3 4 0l7 12-6-2-4 6-4-6z"/><path fill="#63bdfa" d="M20 38 34 17l12 21Z"/>',
  '<path fill="#ff8235" d="m24 3 6 13 15 2-11 10 3 15-13-7-13 7 3-15L3 18l15-2z"/><path fill="#ffc348" d="m24 3 6 13 15 2-21 6L3 18l15-2z"/>',
  '<path fill="#ec527f" d="M5 13 16 21 24 7 32 21 43 13 39 38H9z"/><path stroke="#a73360" stroke-width="4" d="M9 36h30"/><path fill="#ffe48d" d="m24 18 5 6-5 6-5-6z"/>',
];
export function stageBadge(index) {
  return `<svg class="stage-badge" viewBox="0 0 48 48" aria-hidden="true">${emblems[index]}</svg>`;
}
