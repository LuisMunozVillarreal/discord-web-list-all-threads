import test from 'node:test';
import assert from 'node:assert/strict';
import { listThreads } from '../extension/threads.js';

const sender = { url: 'https://discord.com/channels/@me', frameId: 0, tab: {url: 'https://discord.com/channels/123/456'} };
const msg = { type: 'list', guild: '123' };
const thread = { id: (2n ** 53n + 1n).toString(), name: 'Roadmap', parent_id: '456', parent_name: 'Plans' };

test('the worker uses the fixed guild endpoint and returns only display fields', async () => {
  const requests = [];
  const reply = await listThreads(msg, sender, async () => 'sample', async (url, init) => {
    requests.push({ url, init });
    return Response.json({ threads: [{ ...thread, extra: 'private' }] });
  });
  assert.deepEqual(reply, { threads: [thread] });
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, 'http://127.0.0.1:8766/v1/guilds/123/threads');
  assert.equal(init.method, 'GET');
  assert.equal(init.headers.Authorization, 'Bearer sample');
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
});

test('only a numeric current-server request from a top-level Discord document can read storage', async () => {
  let reads = 0;
  for (const [m, s] of [
    [{ ...msg, guild: '789' }, sender], [{ ...msg, guild: '../123' }, sender],
    [{ type: 'pair', guild: '123' }, sender], [msg, { ...sender, frameId: 1 }],
    [msg, { ...sender, url: 'https://discord.com.example/channels/123' }],
    [msg, { ...sender, tab: {url: 'https://discord.com/channels/@me'} }],
  ]) {
    assert.deepEqual(await listThreads(m, s, () => ++reads, () => Response.json({ threads: [] })), { error: 'route' });
  }
  assert.equal(reads, 0);
});

test('an unpaired session makes no request; failures return safe error codes, never response text', async () => {
  let requests = 0;
  assert.deepEqual(await listThreads(msg, sender, () => undefined, () => ++requests), { error: 'pair' });
  assert.equal(requests, 0);
  for (const [request, error] of [
    [() => new Response('private detail', {status: 403}), 'auth'],
    [() => new Response('private detail', {status: 503}), 'unavailable'],
    [() => { throw Error('private detail'); }, 'unavailable'],
    [() => new Response('bad json'), 'invalid'],
    [() => Response.json([]), 'invalid'],
    [() => Response.json({ threads: [{ ...thread, id: '../456' }] }), 'invalid'],
    [() => Response.json({ threads: [{ ...thread, parent_id: 456 }] }), 'invalid'],
    [() => Response.json({ threads: [{ ...thread, name: {} }] }), 'invalid'],
  ]) assert.deepEqual(await listThreads(msg, sender, () => 'sample', request), { error });
});
