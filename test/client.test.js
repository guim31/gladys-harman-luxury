// -----------------------------------------------------------------------------
// The StreamSDK client and what it reads, against the real answers of
// test/fixtures/streamsdk/ (aioharmanluxury, Hegel H150 recording).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamSdkClient, parseAddress, unwrap } from '../src/streamsdk/client.js';
import { StreamSdkError } from '../src/streamsdk/http.js';
import {
  PLAYBACK,
  Streamer,
  controlAllowed,
  parsePlayerData,
  platformIdOf,
  playModeAllowed,
  playModeOf,
} from '../src/streamsdk/state.js';
import { ARCAM, FakeStreamer, HEGEL, fakeNetwork, hegelData } from './helpers/fakeStreamer.js';

test('unwrap reads both answer shapes and every typed value', () => {
  assert.equal(unwrap(ARCAM['player:volume']), 45);
  assert.equal(unwrap(ARCAM['settings:/mediaPlayer/mute']), false);
  assert.equal(unwrap(ARCAM['settings:/system/modelName']), 'ARCAM ST5');
  assert.deepEqual(unwrap(ARCAM['powermanager:target']), { target: 'online' });
  assert.equal(unwrap(ARCAM['player:player/data/value']).state, 'playing');
  // Full answers (roles @all, the Hegel firmware).
  assert.equal(unwrap(HEGEL.volumeAll), 17);
  assert.equal(unwrap(HEGEL.powerOnline).target, 'online');
  assert.equal(unwrap(HEGEL.playMode), 'normal');
  assert.equal(unwrap(HEGEL.spotifyPlaying).state, 'playing');
  // A value without its typed field (no position): nothing.
  assert.equal(unwrap([{ type: 'i64_' }]).type, 'i64_');
  assert.equal(unwrap([]), null);
});

test('addresses: IP, host name, scheme and port; nothing else', () => {
  assert.deepEqual(parseAddress(' 192.0.2.20 '), {
    hostname: '192.0.2.20',
    scheme: undefined,
    port: undefined,
    key: '192.0.2.20',
  });
  assert.equal(parseAddress('https://Arcam-ST5.local:8443/').key, 'https://arcam-st5.local:8443');
  for (const bad of ['', 'a b', 'ftp://x', 'localhost', '127.0.0.1', 'x:99999', 'user@host']) {
    assert.throws(() => parseAddress(bad), StreamSdkError, bad);
  }
});

test('the real player data: Spotify, radio, loading, stopped', () => {
  const arcam = parsePlayerData(unwrap(ARCAM['player:player/data/value']));
  assert.deepEqual(
    { ...arcam, controls: undefined },
    {
      playback: PLAYBACK.PLAYING,
      title: 'Necessary Evil',
      artist: 'Motionless In White',
      album: 'Graveyard Shift',
      artworkUrl: 'http://192.0.2.20/art.jpg',
      duration: 228,
      service: '',
      controls: undefined,
      live: false,
      radio: false,
    },
  );
  const spotify = parsePlayerData(hegelData('spotifyPlaying'));
  assert.equal(spotify.title, 'Marido Dansa');
  assert.equal(spotify.artist, 'Franky Rizardo');
  assert.equal(spotify.album, 'Marido Dansa EP');
  assert.equal(spotify.service, 'Spotify');
  assert.equal(spotify.duration, 154);
  assert.match(spotify.artworkUrl, /^https:\/\/i\.scdn\.co\//);
  // Spotify Connect only lets the device pause.
  assert.equal(controlAllowed(spotify.controls, 'pause'), true);
  assert.equal(controlAllowed(spotify.controls, 'play'), false);
  assert.equal(controlAllowed(spotify.controls, 'next_'), false);

  const radio = parsePlayerData(hegelData('radioPlaying'));
  assert.equal(radio.title, 'Qmusic');
  assert.equal(radio.service, 'airable Radio');
  assert.equal(radio.duration, 0);
  assert.equal(radio.live, true);
  assert.equal(radio.radio, true);
  assert.equal(controlAllowed(radio.controls, 'seekTime'), false);
  assert.equal(playModeAllowed(radio.controls, 'shuffle'), false);
  assert.equal(playModeAllowed(radio.controls, 'normal'), true);

  assert.equal(parsePlayerData(hegelData('spotifyLoading')).playback, PLAYBACK.LOADING);
  assert.equal(parsePlayerData(hegelData('spotifyPaused')).playback, PLAYBACK.PAUSED);
  const stopped = parsePlayerData(hegelData('stopped'));
  assert.equal(stopped.playback, PLAYBACK.STOPPED);
  assert.equal(stopped.title, '');
  assert.equal(stopped.artworkUrl, null);
  // Partial or absent answers do not throw.
  assert.equal(parsePlayerData(null).playback, PLAYBACK.STOPPED);
  assert.equal(parsePlayerData({ state: 'playing', trackRoles: null }).title, '');
});

test('play modes are the six StreamSDK names', () => {
  assert.equal(playModeOf(false, 0), 'normal');
  assert.equal(playModeOf(true, 1), 'shuffleRepeatAll');
  assert.equal(playModeOf(false, 2), 'repeatOne');
});

test('the platform id is the serial, else the MAC address', () => {
  assert.equal(platformIdOf({ serial: ' ST5A0042 ', mac: '02:FE:6C:00:00:01' }), 'ST5A0042');
  assert.equal(platformIdOf({ serial: '', mac: '02:fe:6c:00:00:01' }), '02FE6C000001');
  assert.equal(platformIdOf({ serial: '', mac: 'x' }), null);
});

test('a Harman streamer is read in HTTPS, a plain-HTTP StreamSDK device in HTTP', async () => {
  const request = fakeNetwork({
    '192.0.2.20': new FakeStreamer(),
    '192.0.2.22': new FakeStreamer({
      dialect: 'hegel',
      data: hegelData('stopped'),
      volumeMax: 100,
    }),
  });
  const arcam = new Streamer('192.0.2.20', { request });
  const info = await arcam.readInfo();
  assert.deepEqual(info, {
    id: 'ST5A0042C0FFEE',
    serial: 'ST5A0042C0FFEE',
    mac: '02:FE:6C:00:00:01',
    model: 'ARCAM ST5',
    name: 'Dining Room',
    manufacturer: 'Harman Luxury Audio',
    firmware: '',
    volumeMax: 99,
  });
  assert.equal(arcam.client.origin, 'https://192.0.2.20');
  const state = await arcam.readState();
  assert.equal(state.online, true);
  assert.equal(state.position, 42);
  assert.equal(state.playMode, 'normal');
  // aioharmanluxury's request: roles=value, _nocache.
  assert.match(
    request.log[0].url,
    /^https:\/\/192\.0\.2\.20\/api\/getData\?path=settings%3A%2Fsystem%2FserialNumber&roles=value&_nocache=1$/,
  );

  const hegel = new Streamer('192.0.2.22', { request });
  const hegelInfo = await hegel.readInfo();
  assert.equal(hegel.client.origin, 'http://192.0.2.22');
  assert.equal(hegelInfo.id, '02FE6C000001');
  assert.equal(hegelInfo.model, 'H150');
  assert.equal(hegelInfo.manufacturer, 'Hegel');
  assert.equal(hegelInfo.volumeMax, 100);
  const hegelState = await hegel.readState();
  assert.equal(hegelState.playback, PLAYBACK.STOPPED);
  assert.equal(hegel.dataPath, 'player:player/data');
});

test('network standby: the player data is not read', async () => {
  const streamer = new FakeStreamer({ power: 'networkStandby' });
  const request = fakeNetwork({ '192.0.2.20': streamer });
  const state = await new Streamer('192.0.2.20', { request }).readState();
  assert.equal(state.online, false);
  assert.equal(state.power, 'networkStandby');
  assert.equal(state.title, '');
  assert.ok(!request.log.some(({ url }) => url.includes('player%2Fdata')));
});

test('a missing position (i64_ without value) is unknown, not 0', async () => {
  const request = fakeNetwork({ '192.0.2.20': new FakeStreamer({ playTimeMs: null }) });
  const state = await new Streamer('192.0.2.20', { request }).readState();
  assert.equal(state.position, null);
});

test('not a StreamSDK device, not reachable, not JSON: clear errors', async () => {
  const request = async (url) => {
    if (url.includes('192.0.2.50')) {
      return { status: 404, location: null, body: Buffer.from('<html>Not found</html>') };
    }
    if (url.includes('192.0.2.51')) {
      return { status: 200, location: null, body: Buffer.from('<html>hello</html>') };
    }
    throw new StreamSdkError('timeout', 'no answer within 2500 ms');
  };
  await assert.rejects(
    new Streamer('192.0.2.50', { request }).readInfo(),
    /not a StreamSDK device/,
  );
  await assert.rejects(
    new Streamer('192.0.2.51', { request }).readInfo(),
    /not a StreamSDK device/,
  );
  await assert.rejects(new Streamer('192.0.2.52', { request }).readInfo(), { code: 'timeout' });
});

test('one request at a time per device, whoever calls', async () => {
  let active = 0;
  let max = 0;
  const request = async () => {
    active += 1;
    max = Math.max(max, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { status: 200, location: null, body: Buffer.from('[{"type":"i32_","i32_":1}]') };
  };
  const client = new StreamSdkClient('https://192.0.2.20', { request });
  await Promise.all([
    client.get('a'),
    client.get('b'),
    client.set('c', 'i32_', 2),
    client.get('d'),
  ]);
  assert.equal(max, 1);
});

test('writes use aioharmanluxury payloads', async () => {
  const bodies = [];
  const request = async (url, { body }) => {
    bodies.push(JSON.parse(body));
    return { status: 200, location: null, body: Buffer.from('') };
  };
  const client = new StreamSdkClient('https://192.0.2.20', { request });
  await client.set('player:volume', 'i32_', 40);
  await client.set('settings:/mediaPlayer/mute', 'bool_', true);
  await client.control('pause');
  await client.control('seekTime', { time: 30000 });
  assert.deepEqual(bodies, [
    { path: 'player:volume', role: 'value', value: { type: 'i32_', i32_: 40 } },
    { path: 'settings:/mediaPlayer/mute', role: 'value', value: { type: 'bool_', bool_: true } },
    { path: 'player:player/control', role: 'activate', value: { control: 'pause' } },
    {
      path: 'player:player/control',
      role: 'activate',
      value: { control: 'seekTime', time: 30000 },
    },
  ]);
});

test('the HTTP fallback: adopted on a real answer only, found again after a failure', async () => {
  let httpsUp = false;
  let redirect = true;
  const seen = [];
  const request = async (url) => {
    seen.push(url.split('/api')[0]);
    if (url.startsWith('https:')) {
      if (!httpsUp) {
        throw new StreamSdkError('unreachable', 'ECONNRESET');
      }
      return { status: 200, location: null, body: Buffer.from('[{"type":"i32_","i32_":1}]') };
    }
    if (redirect) {
      return { status: 301, location: 'https://192.0.2.20/', body: Buffer.from('') };
    }
    return { status: 200, location: null, body: Buffer.from('[{"type":"i32_","i32_":2}]') };
  };
  const client = new StreamSdkClient('192.0.2.20', { request });
  // HTTPS not ready, port 80 redirects: an error, no scheme adopted.
  await assert.rejects(client.get('player:volume'), { code: 'http' });
  assert.equal(client.scheme, null);
  // A plain-HTTP firmware: adopted.
  redirect = false;
  assert.equal(await client.get('player:volume'), 2);
  assert.equal(client.scheme, 'http');
  // It fails (restart): the scheme is looked for again, HTTPS first.
  const failing = client.request;
  client.request = async () => {
    throw new StreamSdkError('refused', 'ECONNREFUSED');
  };
  await assert.rejects(client.get('player:volume'), { code: 'refused' });
  assert.equal(client.scheme, null);
  client.request = failing;
  httpsUp = true;
  assert.equal(await client.get('player:volume'), 1);
  assert.equal(client.scheme, 'https');
  assert.ok(seen.includes('http://192.0.2.20'));
});
