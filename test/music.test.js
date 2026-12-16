// -----------------------------------------------------------------------------
// The artwork download rules (src/music.js), and the position published for
// live streams and tracks without a position.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_PLAYBACK_STATE } from '@gladysassistant/integration-sdk';
import { downloadArtwork, isLanHost, isLocalHost } from '../src/music.js';
import { hegelData } from './helpers/fakeStreamer.js';
import { HEGEL_IP, ST5, defaultStreamers, setup } from './helpers/setup.js';

/** A transport answering from a table of URL → answer, recording the options. */
function transport(table) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, ...options });
    const answer = table[url];
    if (!answer) {
      throw new Error(`unexpected ${url}`);
    }
    return { location: null, body: Buffer.from('image'), status: 200, ...answer };
  };
  return { request, calls };
}

test('LAN and local hosts, IPv4-mapped forms included', () => {
  for (const host of [
    '192.168.1.20',
    '10.0.0.1',
    '172.20.1.1',
    '100.100.1.1',
    'st5.local',
    '[fe80::1]',
  ]) {
    assert.equal(isLanHost(host), true, host);
  }
  assert.equal(isLanHost(new URL('http://[::ffff:192.168.1.20]/').hostname), true);
  for (const host of ['i.scdn.co', '8.8.8.8', '172.32.0.1', '100.128.0.1']) {
    assert.equal(isLanHost(host), false, host);
  }
  for (const host of ['localhost', '127.0.0.1', '127.9.9.9', '0.0.0.0', '[::1]', '[::]']) {
    assert.equal(isLocalHost(host), true, host);
  }
  assert.equal(isLocalHost(new URL('http://[::ffff:127.0.0.1]/').hostname), true);
  assert.equal(isLocalHost('192.168.1.20'), false);
});

test('a CDN image keeps its certificate checked; a LAN one is accepted self-signed', async () => {
  const { request, calls } = transport({
    'https://i.scdn.co/image/abc': {},
    'https://192.168.1.20/art.jpg': {},
    'https://streamer-name/art.jpg': {},
  });
  await downloadArtwork('https://i.scdn.co/image/abc', { request });
  await downloadArtwork('https://192.168.1.20/art.jpg', { request });
  await downloadArtwork('https://streamer-name/art.jpg', {
    request,
    trusted: (host) => host === 'streamer-name',
  });
  assert.deepEqual(
    calls.map((call) => call.insecure),
    [false, true, true],
  );
  assert.ok(calls.every((call) => call.maxBytes === 10 * 1024 * 1024));
});

test('redirects are followed, but never from the Internet into the LAN', async () => {
  const { request } = transport({
    'https://cdn.example/a.jpg': { status: 302, location: '/b.jpg' },
    'https://cdn.example/b.jpg': {},
    'https://cdn.example/evil.jpg': { status: 301, location: 'http://192.168.1.1/admin' },
    'http://192.168.1.20/art.jpg': { status: 302, location: 'https://cdn.example/b.jpg' },
    'https://cdn.example/loop.jpg': { status: 302, location: '/loop.jpg' },
  });
  assert.equal(
    (await downloadArtwork('https://cdn.example/a.jpg', { request })).toString(),
    'image',
  );
  await assert.rejects(
    downloadArtwork('https://cdn.example/evil.jpg', { request }),
    /local network/,
  );
  // LAN → Internet is fine.
  await downloadArtwork('http://192.168.1.20/art.jpg', { request });
  await assert.rejects(downloadArtwork('https://cdn.example/loop.jpg', { request }), /too many/);
});

test('loopback, other schemes and HTTP errors are refused', async () => {
  const { request, calls } = transport({ 'https://cdn.example/404.jpg': { status: 404 } });
  for (const url of [
    'http://127.0.0.1/x.jpg',
    'http://[::ffff:127.0.0.1]/x.jpg',
    'http://localhost/x',
  ]) {
    await assert.rejects(downloadArtwork(url, { request }), /local address/, url);
  }
  await assert.rejects(downloadArtwork('file:///etc/passwd', { request }), /http\(s\)/);
  await assert.rejects(downloadArtwork('https://cdn.example/404.jpg', { request }), /HTTP 404/);
  assert.equal(calls.length, 1);
});

// --- Position -------------------------------------------------------------------

test('a live stream: position counted while playing, 0 while loading', async () => {
  const streamers = defaultStreamers();
  streamers[HEGEL_IP].data = hegelData('radioLoading');
  const { gladys, hub, idOf } = await setup({ streamers });
  const player = hub.players.get('02FE6C0000AA');
  assert.equal(
    gladys.fake.lastState(idOf(HEGEL_IP, 'playback_state')),
    MUSIC_PLAYBACK_STATE.BUFFERING,
  );
  assert.equal(hub.nowPlayingOf(player, 42).position, 0);
  streamers[HEGEL_IP].data = hegelData('radioPlaying');
  await hub.pollDue({ force: true });
  assert.equal(hub.nowPlayingOf(player, 42).position, 42);
});

test('a track whose position the device does not give: the position is left alone', async () => {
  const streamers = defaultStreamers();
  streamers[ST5].playTimeMs = null;
  const { hub } = await setup({ streamers });
  const nowPlaying = hub.nowPlayingOf(hub.players.get('ST5A0042C0FFEE'), 9);
  assert.equal(nowPlaying.duration, 228);
  assert.equal('position' in nowPlaying, false);
});
