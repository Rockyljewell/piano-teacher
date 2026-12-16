// Opt-in, on-device lesson recordings. Arming is deliberately limited to this
// tab's current visit. Only saved takes survive a reload.
import { $, S, app, audio, coach, sfx, toast } from './core.js';
import { icon } from './brand.js';
import { LessonTake } from '../audio/lesson-take.js';
import { MAX_LESSON_TAKES as LIMIT, buildLessonBundle, loadLessonTakes, saveLessonTake, clearLessonTakes } from '../audio/lesson-files.js';

const toggle = $('#record-lessons');
const badge = $('#lesson-recording');
const pausedStop = $('#recording-stop-paused');
const download = $('#download-lessons');
const share = $('#share-lessons');
const retry = $('#retry-lessons');
const remove = $('#delete-lessons');
const size = $('#recording-size');
const link = $('#recording-link');
const clips = $('#lesson-clips');
const show = (el, visible) => el.classList.toggle('hidden', !visible);
let armed = false;
let busy = true;
let pending = 0;
let current = null;
let takes = [];
let bundle = null;
let version = 0;
const unsaved = new Set();
const remaining = () => Math.max(0, LIMIT - takes.length - pending);

$('#recording-icon').innerHTML = icon('mic', 25);
function message(text) {
  $('#recording-message').textContent = text;
  show($('#recording-message'), !!text);
}

function render() {
  const left = remaining();
  toggle.checked = armed;
  toggle.disabled = busy || !left;
  $('#recording-label').textContent = !left ? 'Recording off' : left === 1 ? 'Record next lesson' : 'Record next 2 lessons';
  const summary = takes.length + ' of 2 saved';
  $('#recording-status').textContent = pending ? 'Saving lesson…' : !left ? summary + ' · Delete to record more' :
    armed && !audio.micOn ? 'Waiting for microphone · ' + summary :
    (armed ? 'Ready · ' : 'Off · ') + summary;
  show($('#recording-options'), armed);
  show($('#recording-setup'), armed && !audio.micOn);
  $('#recording-guide').textContent = (audio.micOn ? '' : 'Set up your mic first. ') +
    'Start a lesson in Learn or Practice. Pauses and demos are skipped. Tap REC to save early and stop.';
  show(link, armed || takes.length > 0 || pending > 0);
  link.textContent = pending ? 'Saving lesson…' : armed ? 'Recording enabled · ' + summary + ' ›' : 'Lesson recordings · ' + summary + ' ›';
  show($('#recording-export'), takes.length > 0);
  remove.disabled = busy || pending > 0;
  const recording = !!current?.active;
  show(badge, recording);
  show(pausedStop, !!current && !recording);
  if (recording) badge.textContent = 'REC ' + (LIMIT - left + 1) + '/2';
}

// Prepare the File before a tap. iPad Safari needs navigator.share() called
// synchronously during the gesture. A regular download always remains available.
function clearFiles() {
  version++;
  bundle = null;
  if (download.hasAttribute('href')) URL.revokeObjectURL(download.href);
  download.removeAttribute('href');
  for (const el of clips.querySelectorAll('audio')) {
    el.pause();
    URL.revokeObjectURL(el.src);
    el.removeAttribute('src');
  }
  clips.replaceChildren();
  for (const el of [clips, download, share, retry]) show(el, false);
}

async function prepareFiles() {
  clearFiles();
  if (!takes.length) return;
  const request = version;
  for (const [i, take] of takes.entries()) {
    const row = document.createElement('div');
    const caption = document.createElement('b');
    const sec = Math.round(take.duration);
    const short = take.log.recording?.reason !== 'complete';
    caption.textContent = (i + 1) + '. ' + take.title + ' · ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + (short ? ' · Partial' : '');
    const clip = document.createElement('audio');
    clip.controls = true;
    clip.preload = 'none';
    clip.setAttribute('aria-label', 'Listen to ' + caption.textContent);
    clip.src = URL.createObjectURL(take.audio);
    clip.onplay = () => {
      for (const other of clips.querySelectorAll('audio')) if (other !== clip) other.pause();
    };
    row.append(caption, clip);
    clips.append(row);
  }
  show(clips, true);
  size.textContent = 'Preparing your ZIP…';
  try {
    const file = await buildLessonBundle(takes.slice());
    if (request !== version) return;
    bundle = file;
    download.href = URL.createObjectURL(file);
    download.download = file.name;
    show(download, true);
    size.textContent = 'Audio + logs · ' + (file.size / 1e6).toFixed(1) + ' MB. Attach this ZIP in chat.';
  } catch {
    if (request === version) {
      size.textContent = 'Could not prepare the ZIP. Your audio is still here.';
      show(retry, true);
    }
    return;
  }
  // File sharing can be blocked by browser policy even when downloads work.
  try {
    if (navigator.share && navigator.canShare?.({ files: [bundle] })) show(share, true);
  } catch { /* keep the download link */ }
}

share.onclick = async () => {
  if (!bundle) return;
  try {
    await navigator.share({ files: [bundle], title: 'Maestro lesson recordings' });
  } catch (err) {
    if (err.name !== 'AbortError') toast('Sharing is unavailable. Tap Download ZIP instead.');
  }
};
retry.onclick = prepareFiles;
remove.onclick = async () => {
  if (busy || pending || !confirm('Delete the saved lesson audio and logs from this browser? Your progress will stay the same.')) return;
  busy = true;
  armed = false;
  render();
  try {
    await clearLessonTakes();
    takes = [];
    message('');
  } catch {
    takes = takes.filter(take => !unsaved.has(take.id));
    message('Could not clear browser storage. ' + (takes.length ? 'Try deleting again before closing Maestro.' : 'Recordings in this tab were cleared.'));
  } finally {
    unsaved.clear();
    prepareFiles();
    busy = false;
    render();
  }
};

toggle.onchange = () => {
  armed = toggle.checked && remaining() > 0;
  sfx('toggle', { on: armed });
  render();
};
$('#recording-setup').onclick = () => {
  S.pendingAfterSetup = () => {
    if (S.listenSkipped) armed = false;
    app.show('settings');
  };
  app.openSetup();
};
app.refreshRecordings = () => {
  if (armed || takes.length || pending) $('#screen-settings .scroller').scrollTop = 0;
  render();
  if (takes.length && !clips.childElementCount) prepareFiles();
};
loadLessonTakes().then(saved => {
  takes = saved;
  if (S.screen === 'settings') prepareFiles();
}).catch(() => {
  message('Browser storage is unavailable. Download your ZIP before leaving Maestro.');
}).finally(() => {
  busy = false;
  render();
});

// Reserve a slot while the worker flushes its last samples. Auto-advance can
// start a new piece before the previous one has reached IndexedDB.
async function finish(reason, result) {
  const take = current;
  if (!take) return;
  current = null;
  const discard = reason === 'discard';
  if (!discard) pending++;
  if (!remaining() || (!discard && reason !== 'complete' && reason !== 'limit')) armed = false;
  const saved = take.finish(reason, result);
  render();
  try {
    const entry = await saved;
    if (discard) return;
    if (!entry) throw new Error('No microphone audio');
    try {
      await saveLessonTake(entry);
    } catch {
      unsaved.add(entry.id);
      message('Not saved to browser storage. Download the ZIP before closing or reloading this tab.');
    }
    takes.push(entry);
    takes.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    clearFiles();
    if (S.screen === 'settings') prepareFiles();
    const label = reason === 'complete' ? 'Lesson recorded.' : reason === 'limit' ? 'First 3 minutes saved.' : 'Partial lesson saved.';
    toast(unsaved.size ? 'Download your recording in Settings before leaving Maestro.' :
      label + (armed ? ' One more to go.' : ' Open Settings for your ZIP.'), 4200);
  } catch {
    armed = false;
    toast('No recording saved. Check the microphone and turn recording back on in Settings.', 4500);
  } finally {
    if (!discard) pending--;
    render();
  }
}

badge.onclick = pausedStop.onclick = () => finish('stopped');

function sync() {
  if (!current) return;
  const s = current.session;
  if (S.listenSkipped || !audio.micWanted) return finish('mic-off');
  const canRecord = S.screen === 'play' && !document.hidden && !s.paused && !s.held &&
    !s.finished && !S.demo && !S.barDemo && audio.health.mic === 'live' && audio.health.ok;
  if (canRecord === !!current.active) return;
  if (canRecord) current.resume();
  else current.pause(document.hidden ? 'background' : 'pause');
  render();
}

export const recorder = {
  start(session, activity) {
    if (!armed || !remaining() || !activity || activity.listenTest || activity.placement) return;
    if (S.listenSkipped || !audio.micWanted) {
      armed = false;
      render();
      toast('Recording is off. Set up your microphone in Settings to record lessons.', 4000);
      return;
    }
    current = new LessonTake(audio, session, activity, coach.settings, reason => {
      if (current?.session !== session) return;
      if (reason === 'interrupted') render(); // sync resumes when the mic is healthy again
      else finish(reason);
    });
    sync();
  },
  sync,
  event(ev) {
    if (!current) return;
    if (ev.type === 'finish') finish('complete', ev.result);
    else current.grade(ev);
  },
  discard() {
    if (current) finish('discard');
  },
};
document.addEventListener('visibilitychange', sync);
window.addEventListener('pagehide', () => {
  armed = false;
  recorder.discard();
  render();
});
