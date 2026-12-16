// Exercise the worker's events in Node so a missing JS module (including an audio
// worker import that isn't used at startup) fails CI before GitHub Pages deploys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const scope = 'https://example.org/piano-teacher/';
const source = readFileSync(new URL('sw.js', root), 'utf8');

function worker(fetch = () => Promise.reject(new Error('Offline'))) {
  const events = {};
  const files = new Map();
  const removed = [];
  const cache = {
    async addAll(paths) {
      for (const path of paths) files.set(path, new Response(path));
    },
    async match(path) { return files.get(path)?.clone(); },
    async put(path, response) { files.set(path, response); },
  };
  const caches = {
    async open() { return cache; },
    async keys() { return ['other-site', 'maestro-v4', 'maestro:' + scope + 'v1', 'maestro:' + scope + 'nested/v1']; },
    async delete(name) { removed.push(name); },
  };
  const self = {
    registration: { scope },
    addEventListener(name, fn) { events[name] = fn; },
    skipWaiting() {},
    clients: { claim() {} },
  };
  runInNewContext(source, { self, caches, fetch });
  async function dispatch(name, path = '', init) {
    const tasks = [];
    let response;
    events[name]({
      request: new Request(new URL(path, scope), init),
      waitUntil(task) { tasks.push(task); },
      respondWith(task) { response = task; },
    });
    const result = await response;
    await Promise.all(tasks);
    return result;
  }
  return { dispatch, files, removed };
}

test('one install caches the complete offline app, without preloading samples', async () => {
  const { dispatch, files } = worker();
  await dispatch('install');
  const expected = ['index.html', 'manifest.webmanifest'];
  for (const dir of ['js', 'css', 'icons', 'assets']) {
    for (const file of readdirSync(new URL(dir, root), { recursive: true })) {
      if (/\.(js|css|woff2|svg|png|webp|bin)$/.test(file)) expected.push(dir + '/' + file.replaceAll('\\', '/'));
    }
  }
  assert.deepEqual([...files.keys()].sort(), expected.sort(), 'Update the offline shell in sw.js');
  for (const url of ['', '?home', 'index.html']) assert.equal(await (await dispatch('fetch', url)).text(), 'index.html');
});

test('cache cleanup and interception respect app boundaries', async () => {
  const { dispatch, removed } = worker();
  await dispatch('activate');
  assert.deepEqual(removed, ['maestro:' + scope + 'v1']);
  for (const url of ['/other-app/js/app.js', 'https://example.net/index.html', 'private/data']) {
    assert.equal(await dispatch('fetch', url), undefined);
  }
  assert.equal(await dispatch('fetch', 'js/app.js', { method: 'POST' }), undefined);
  assert.equal(await dispatch('fetch', 'assets/piano/C4.mp3', { headers: { Range: 'bytes=100-' } }), undefined);
});

test('samples are reused and a failed update never replaces working code', async () => {
  let requests = 0;
  const { dispatch } = worker(async () => {
    requests++;
    return requests <= 2 ? new Response('new') : new Response('failure', { status: 503 });
  });
  await dispatch('install');
  for (const path of ['assets/piano/C4.mp3', 'assets/piano/C4.mp3', 'js/app.js', 'js/app.js']) {
    assert.equal(await (await dispatch('fetch', path)).text(), 'new');
  }
  assert.equal(requests, 3);
});
