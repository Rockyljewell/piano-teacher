// Song library: graded arrangements, local favorites, piano previews and MIDI import.
import { $, $$, S, app, audio, coach, esc, screen, sfx, toast, rise, openOverlay, closeOverlay, fillRange } from './core.js';
import { SONGS, CATEGORIES, FREE_SOURCES, getSong, songPiece, songsForLevel } from '../music/songs.js';
import { demoNotes } from '../audio/audio.js';
import { midiToPiece } from '../music/midi.js';
import { levelInfo, STAGES } from '../music/curriculum.js';
import { icon, pip } from './brand.js';
import { cover } from './songart.js';
import { updateRails } from './home.js';

const defaults = { category: 'All', playable: false, saved: false, query: '' };
const filters = { ...defaults };
const heart = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C-8 9 5-3 12 6c7-9 20 3 0 15Z" fill="currentColor" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
const stopIcon = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="2" y="2" width="14" height="14" rx="3" fill="currentColor"/></svg>';
const grid = $('#song-grid');
const sheet = $('#song-sheet');
const search = $('#song-search');
const categories = $('#song-cats');
const tools = $('#song-tools');
const pickEl = $('#song-pick');
const sheetPreview = $('#sheet-preview');
const shortName = (song) => song.composer.replace(/\s*\(.*\)\s*$/, '');
const level = () => coach.s.placed ? coach.level : 1;
const tempo = () => level() <= 8 ? 0.8 : 1;
const suggested = (song) => song.arrangements.filter((a) => a.level <= level() + 1).pop() || song.arrangements[0];

function starsHtml(n, size = 16) {
  return `<span class="mini-stars" role="img" aria-label="${n} of 3 stars">${[0, 1, 2].map((i) => icon(i < n ? 'star' : 'starOff', size)).join('')}</span>`;
}

function bestFor(song, key) {
  return Math.max(...song.arrangements.map((a) => coach.songRecord(song.id, a.id)?.[key] || 0));
}

function card(song, saved) {
  const lv = level();
  const levels = [...new Set(song.arrangements.map((a) => a.level))];
  const chips = levels.map((n) => `<span class="lv ${n <= lv ? 'ok' : n <= lv + 4 ? 'soon' : 'later'}">${n}</span>`).join('');
  const stars = bestFor(song, 'stars');
  const title = esc(song.title);
  const composer = shortName(song);
  const id = esc(song.id);
  return `<article class="song-card">
    <button class="song" data-song="${id}" aria-haspopup="dialog">
      <span class="cover">${cover(song)}${stars ? starsHtml(stars, 19) : ''}</span>
      <span class="song-title">${title}</span>
      <span class="by">${esc(composer)}${song.year ? `<span class="${composer.length > 14 ? 'year' : ''}"> ·&nbsp;${song.year}</span>` : ''}</span>
      <span class="lvs"><small>Lv</small>${chips}</span>
    </button>
    <button class="save-song" data-save="${id}" aria-pressed="${saved}" aria-label="Save ${title}">${heart}</button>
    <button class="song-preview" data-preview="${id}" aria-pressed="false" aria-label="Preview ${title}" title="Preview ${title}">${icon('speaker', 18)} Preview</button>
  </article>`;
}

// Keep the tools mounted. Filtering should preserve keyboard focus and chip scroll position.
categories.innerHTML = ['All', ...CATEGORIES].map((c) => `<button class="chip" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
tools.innerHTML = `<h2 id="song-count" role="status"></h2>
  <button id="song-clear" class="hidden">Clear filters</button>
  <button class="library-toggle" data-playable="1"></button>
  <button class="library-toggle" data-saved="1">${heart} Saved <span id="saved-count"></span></button>
  <select id="song-sort" aria-label="Sort songs">
    <option value="level">Easiest first</option><option value="name">Title A–Z</option><option value="last">Recent plays</option>
  </select>`;
$('#free-sources').innerHTML = FREE_SOURCES.map(
  (f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.name)}</a> <small>${esc(f.description)}${f.midi ? ' · MIDI you can import' : ''}</small></li>`,
).join('');

function showPick() {
  const pick = coach.s.placed && songsForLevel(level())[0];
  pickEl.classList.toggle('hidden', !pick);
  if (!pick) return;
  const a = pick.recommended;
  pickEl.innerHTML = `<button class="pick-detail" data-song="${esc(pick.id)}" aria-haspopup="dialog">
      <span class="art">${cover(pick)}</span>
      <span><span class="eyebrow">Pip's pick<span class="pick-target"> for Level&nbsp;${level()}</span></span><strong>${esc(pick.title)}</strong>
      <span><span class="pick-composer">${esc(shortName(pick))} · </span>${esc(a.name)} · Level&nbsp;${a.level}</span></span></button>
    <button class="btn btn-white" data-pick-play="${esc(pick.id)}" data-arr="${esc(a.id)}">${icon('play', 22)} Play</button>
    ${pip('conduct', 110)}`;
}

function savedIds() {
  return new Set(Array.isArray(coach.s.savedSongs) ? coach.s.savedSongs : []);
}

function toggleSaved(btn) {
  const id = btn.dataset.save;
  const saved = savedIds();
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  coach.s.savedSongs = [...saved];
  coach.save();
  sfx('select');
  btn.setAttribute('aria-pressed', saved.has(id));
  $('#saved-count').textContent = saved.size || '';
  if (filters.saved) {
    const i = $$('.save-song', grid).indexOf(btn);
    render();
    const rest = $$('.save-song', grid);
    (rest[i] || rest[i - 1] || $('[data-saved]', tools)).focus({ preventScroll: true });
  }
}

// Let "fur elise", "elise beethoven" and "Für Elise" all find the same song.
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const songText = new Map(SONGS.map((s) => [s.id, fold(`${s.title} ${s.composer}`)]));
function matchingSongs(saved) {
  const words = fold(filters.query).split(' ');
  const list = SONGS.filter((s) =>
    (filters.category === 'All' || s.category === filters.category)
    && (!filters.playable || s.arrangements[0].level <= level() + 1)
    && (!filters.saved || saved.has(s.id))
    && words.every((word) => songText.get(s.id).includes(word)));
  const sort = $('#song-sort').value;
  return list.sort((a, b) => {
    const diff = sort === 'last' ? bestFor(b, 'last') - bestFor(a, 'last')
      : sort === 'level' ? a.arrangements[0].level - b.arrangements[0].level : 0;
    return diff || a.title.localeCompare(b.title);
  });
}

function render(animate = false) {
  stopPreview();
  const saved = savedIds();
  const list = matchingSongs(saved);
  const filtering = filters.query.trim() || filters.playable || filters.category !== 'All' || filters.saved;
  for (const b of $$('[data-cat]', categories)) {
    const on = filters.category === b.dataset.cat;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  }
  const near = $('[data-playable]', tools);
  near.innerHTML = `${icon('target', 18)} Near level ${level()}`;
  near.setAttribute('aria-pressed', filters.playable);
  $('[data-saved]', tools).setAttribute('aria-pressed', filters.saved);
  $('#saved-count').textContent = saved.size || '';
  $('#song-count').textContent = `${list.length} song${list.length === 1 ? '' : 's'}`;
  $('#song-clear').classList.toggle('hidden', !filtering);
  if (filtering) pickEl.classList.add('hidden');
  else showPick();
  const empty = filters.saved && !saved.size ? 'Tap the heart on a song to save it here.' : 'No matches. Try a different title or composer.';
  grid.innerHTML = list.length
    ? list.map((s) => card(s, saved.has(s.id))).join('')
    : `<div class="song-empty">${pip('think', 98)}<div><p>${empty}</p><button class="link">Show all songs</button></div></div>`;
  if (animate === 'enter') rise([$('#screen-songs .page-head'), categories, pickEl, tools], { delay: 20, step: 25, y: 6 });
  if (animate) rise(grid.children, { delay: animate === 'enter' ? 100 : 0, step: 18, max: 6, y: 8, dur: 240 });
}

function clearFilters() {
  Object.assign(filters, defaults);
  search.value = '';
  categories.scrollLeft = 0;
  render('filter');
  categories.firstElementChild.focus({ preventScroll: true });
}

screen('songs', {
  enter() {
    updateRails();
    render('enter');
  },
  leave() {
    stopPreview();
    closeOverlay(sheet);
  },
});

categories.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  sfx('select');
  filters.category = b.dataset.cat;
  render('filter');
});
tools.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  sfx('select');
  if (b.id === 'song-clear') return clearFilters();
  if (b.dataset.playable) filters.playable = !filters.playable;
  if (b.dataset.saved) filters.saved = !filters.saved;
  render('filter');
});
$('#song-sort').addEventListener('change', () => render('filter'));
search.addEventListener('input', () => {
  filters.query = search.value;
  render();
});
pickEl.addEventListener('click', (e) => {
  const play = e.target.closest('[data-pick-play]');
  if (play) {
    sfx('tap');
    const song = getSong(play.dataset.pickPlay);
    const arr = song.arrangements.find((a) => a.id === play.dataset.arr);
    return launch(song, arr, 'both', tempo(), 'tempo');
  }
  const detail = $('[data-pick-play]', pickEl);
  openSong(detail.dataset.pickPlay, detail.dataset.arr);
});

// ---- Piano excerpts -----------------------------------------------------------------------
// Skip leading rests, including the rests that pad pickup bars. The sheet's little piano roll
// and its audio share the exact same notes, hand selection and tempo.
function excerpt(song, arrangement, hands = 'both', tempoScale = 1) {
  const piece = songPiece(song.id, arrangement.id, { hands, tempoScale });
  const notes = demoNotes(piece);
  const start = Math.min(...notes.map((n) => n.time));
  // Keep a complete phrase where possible. End on a bar line even at practice speed.
  const bar = piece.beatsPer * 60 / piece.bpm;
  const first = Math.max(piece.pickup ? 1 : 0, Math.floor(start / bar + 1e-6));
  const bars = bar * 4 <= 14 ? 4 : bar * 2 <= 14 ? 2 : 1;
  const end = (first + bars) * bar;
  return notes.filter((n) => n.time < end - 1e-6)
    .map((n) => ({ ...n, time: n.time - start, dur: Math.min(n.dur, end - n.time) }));
}

function pianoRoll(notes) {
  const end = Math.max(...notes.map((n) => n.time + n.dur));
  const lo = Math.min(...notes.map((n) => n.midi));
  const range = Math.max(6, Math.max(...notes.map((n) => n.midi)) - lo);
  const bars = notes.map((n) => {
    const x = 300 * n.time / end, y = 25 - 24 * (n.midi - lo) / range;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(2, 300 * n.dur / end - 2).toFixed(1)}" height="5" rx="2.5"/>`;
  });
  return `<svg viewBox="0 0 300 31" preserveAspectRatio="none" aria-hidden="true" fill="currentColor" style="--duration:${end}s">${bars.join('')}<path class="preview-cursor" d="M0 0v31"/></svg>`;
}

let preview = null;
function previewLabel(btn, active) {
  const target = btn === sheetPreview ? $('.preview-label', btn) : btn;
  target.innerHTML = active ? `${stopIcon} Stop` : `${icon('speaker', 18)} Preview`;
  btn.setAttribute('aria-pressed', active);
}

function stopPreview() {
  if (!preview) return;
  preview.handle?.stop();
  previewLabel(preview.btn, false);
  preview = null;
}

async function togglePreview(btn, notes) {
  const wasPlaying = preview?.btn === btn;
  stopPreview();
  if (wasPlaying) return;
  const current = { btn };
  preview = current;
  previewLabel(btn, true);
  try {
    const ctx = await audio.ensureContext();
    if (current !== preview) return; // navigated or stopped while iOS was waking up
    if (ctx.state !== 'running') throw new Error('Audio unavailable');
    current.handle = audio.playNotes(notes);
    await current.handle.done;
  } catch {
    if (preview === current) toast('Could not play this preview. Tap Preview to try again.');
  }
  if (preview === current) stopPreview();
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); });
grid.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.save) return toggleSaved(b);
  if (b.dataset.preview) {
    const song = getSong(b.dataset.preview);
    return togglePreview(b, excerpt(song, suggested(song), 'both', tempo()));
  }
  if (b.dataset.song) openSong(b.dataset.song);
  else clearFilters();
});

// ---- Song detail sheet --------------------------------------------------------------------
const D = { song: null, arr: null, hands: 'both', tempo: 1, preview: [] };

function openSong(id, arrangementId) {
  const song = getSong(id);
  if (!song) return;
  stopPreview();
  D.song = song;
  D.arr = song.arrangements.find((a) => a.id === arrangementId) || suggested(song);
  D.hands = 'both';
  D.tempo = tempo();
  $('#sheet-cover').innerHTML = cover(song);
  $('#sheet-title').textContent = song.title;
  $('#sheet-composer').textContent = `${song.composer}${song.year ? ` · ${song.year}` : ''} · ${song.category}`;
  $('#sheet-about').textContent = song.about || '';
  $('#sheet-license').textContent = song.license || '';
  $('#sheet-play').innerHTML = `${icon('play', 22)} Play`;
  $('#sheet-tempo').value = String(Math.round(D.tempo * 100));
  fillRange($('#sheet-tempo'));
  $('#sheet-arrs').innerHTML = song.arrangements.map((a) => {
    const r = coach.songRecord(song.id, a.id);
    const lv = levelInfo(a.level);
    const best = r ? `<span class="arr-best">${starsHtml(r.stars, 18)}<span>Best ${r.best}%</span></span>` : '';
    const k = STAGES.findIndex((st) => a.level >= st.from && a.level <= st.to) + 1;
    return `<button class="arr" data-arr="${esc(a.id)}">
      <span class="arr-lv" style="--sc:var(--stage-${k}-soft);--sci:var(--stage-${k}-ink)">${a.level}</span>
      <b>${esc(a.name)}</b><small>${esc(lv.stage)} · ${esc(a.key.name)} · ${a.time} · ${a.measures - (a.pickup ? 1 : 0)} bars</small>${best}</button>`;
  }).join('');
  $('#sheet-hands').innerHTML = ['both', 'R', 'L'].map((h) => `<button class="chip" data-hands="${h}">${{ both: 'Both hands', R: 'Right hand', L: 'Left hand' }[h]}</button>`).join('');
  renderSheet();
  openOverlay(sheet);
  $('.sheet-card', sheet).scrollTop = 0;
  sfx('tap');
}

function renderSheet() {
  stopPreview();
  for (const button of $$('#sheet-arrs button, #sheet-hands button')) {
    const on = button.dataset.arr === D.arr.id || button.dataset.hands === D.hands;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', on);
  }
  $('#sheet-hands').classList.toggle('hidden', D.arr.hands !== 'both');
  const speed = `${Math.round(D.arr.bpm * D.tempo)} bpm (${Math.round(D.tempo * 100)}%)`;
  $('#sheet-tempo-val').textContent = speed;
  $('#sheet-tempo').setAttribute('aria-valuetext', speed);
  D.preview = excerpt(D.song, D.arr, D.hands, D.tempo);
  sheetPreview.innerHTML = `<span class="preview-label"></span>${pianoRoll(D.preview)}`;
  previewLabel(sheetPreview, false);
}

$('#sheet-arrs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-arr]');
  if (!b) return;
  D.arr = D.song.arrangements.find((a) => a.id === b.dataset.arr);
  if (D.arr.hands !== 'both') D.hands = 'both';
  sfx('select');
  renderSheet();
});
$('#sheet-hands').addEventListener('click', (e) => {
  const b = e.target.closest('[data-hands]');
  if (!b) return;
  D.hands = b.dataset.hands;
  sfx('select');
  renderSheet();
});
$('#sheet-tempo').addEventListener('input', (e) => {
  D.tempo = +e.target.value / 100;
  renderSheet();
});
sheetPreview.addEventListener('click', () => togglePreview(sheetPreview, D.preview));

function closeSong() {
  stopPreview();
  closeOverlay(sheet);
}
$('#sheet-close').addEventListener('click', () => {
  sfx('tap');
  closeSong();
});
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) closeSong();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.screen === 'songs' && (preview || !sheet.classList.contains('hidden'))) closeSong();
});
function launch(s, a, hands, tempo, mode) {
  closeSong();
  app.withListening(() => app.runActivity({ kind: 'song', songId: s.id, arrangementId: a.id, hands, tempoScale: tempo, level: a.level, mode, free: true, label: s.title }));
}
$('#sheet-play').addEventListener('click', () => launch(D.song, D.arr, D.hands, D.tempo, 'tempo'));
$('#sheet-learn').addEventListener('click', () => launch(D.song, D.arr, D.hands, D.tempo, 'wait'));

// ---- MIDI import --------------------------------------------------------------------------
$('#btn-import').addEventListener('click', () => { stopPreview(); $('#midi-file').click(); });
$('#midi-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const piece = midiToPiece(await file.arrayBuffer(), { title: file.name.replace(/\.midi?$/i, '') });
    toast(`Imported "${piece.title}": ${piece.measures} bars, about level ${piece.level}`);
    app.withListening(() => app.runActivity({ kind: 'import', piece, level: piece.level, mode: 'wait', free: true, label: piece.title }));
  } catch (err) {
    console.warn(err);
    toast(err.message || 'That file could not be read as MIDI.');
    sfx('error');
  }
});

export { cover, openSong };
S.openSong = openSong;
