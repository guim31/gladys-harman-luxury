// -----------------------------------------------------------------------------
// Discovery, the container's own polling (GladysAssistant/Gladys#3198: the
// core does not poll reliably), the states published, the commands, the scene
// triggers and quiet logs — the real wiring of src/app.js on the SDK's fake
// Gladys and fake streamers.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_PLAYBACK_STATE } from '@gladysassistant/integration-sdk';
import { TIMINGS } from '../src/hub.js';
import { hegelData } from './helpers/fakeStreamer.js';
import { HEGEL_IP, ST5, ST60, TV, captureLogs, defaultStreamers, setup } from './helpers/setup.js';

const until = async (check, timeoutMs = 2000) => {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('condition not met in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

test('streamers are found by SSDP, mDNS and the configuration; a TV is asked once', async () => {
  const { gladys, hub, network } = await setup({ create: [] });
  assert.deepEqual(gladys.fake.discoveredDevices.map((device) => device.name).sort(), [
    'Bureau',
    'Dining Room',
    'Salon',
  ]);
  assert.deepEqual(
    gladys.fake.scans.map((scan) => scan.type),
    ['ssdp', 'mdns'],
  );
  const asked = () => network.log.filter(({ url }) => url.includes(TV)).length;
  const first = asked();
  assert.ok(first > 0);
  await hub.discover();
  assert.equal(asked(), first);
  // Nothing added to Gladys: nothing polled, nothing published.
  assert.equal(gladys.fake.states.length, 0);
});

test('without mediated discovery the configured address is still asked, said once', async (t) => {
  const lines = captureLogs(t);
  const { gladys, hub } = await setup({
    create: [],
    prepare: (client) =>
      t.mock.method(client, 'scanNetwork', async () => {
        throw new Error('403');
      }),
  });
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Bureau'],
  );
  await hub.discover();
  assert.equal(
    lines.filter((line) => line.includes('discovery through Gladys is unavailable')).length,
    1,
  );
});

test('what plays is published as the Music widget of Gladys 5.3 reads it', async () => {
  const { gladys, idOf, streamers } = await setup();
  const last = (ip, key) => gladys.fake.lastState(idOf(ip, key));
  assert.equal(last(ST5, 'playback_state'), MUSIC_PLAYBACK_STATE.PLAYING);
  assert.equal(last(ST5, 'title'), 'Necessary Evil');
  assert.equal(last(ST5, 'album'), 'Graveyard Shift');
  assert.equal(last(ST5, 'duration'), 228);
  assert.equal(last(ST5, 'position'), 42);
  assert.equal(last(ST5, 'volume'), 45); // 45 / 99 → 45 %
  assert.equal(last(ST5, 'mute'), 0);
  assert.equal(last(ST5, 'power'), 1);
  assert.match(last(ST5, 'artwork'), /^art-[0-9a-f]{12}$/);
  assert.equal(gladys.artworkUrls.get(last(ST5, 'artwork')), 'http://192.0.2.20/art.jpg');
  assert.equal(last(ST60, 'service'), 'Spotify');
  assert.equal(last(ST60, 'volume'), 30); // 30 / 99 → 30 %
  assert.equal(last(HEGEL_IP, 'volume'), 17); // its own 0-100 range
  assert.equal(last(HEGEL_IP, 'duration'), 0); // a radio: live
  assert.equal(streamers[ST5].writes.length, 0);
});

test('stopped or in standby: nothing loaded, the texts emptied', async () => {
  const { gladys, hub, idOf, streamers } = await setup();
  const last = (key) => gladys.fake.lastState(idOf(ST5, key));
  streamers[ST5].data = hegelData('stopped');
  await hub.pollDue({ force: true });
  assert.equal(last('playback_state'), MUSIC_PLAYBACK_STATE.IDLE);
  assert.equal(last('title'), '');
  assert.equal(last('artwork'), '');
  assert.equal(last('power'), 1);
  streamers[ST5].data = hegelData('spotifyPlaying');
  await hub.pollDue({ force: true });
  assert.equal(last('title'), 'Marido Dansa');
  streamers[ST5].power = 'networkStandby';
  await hub.pollDue({ force: true });
  assert.equal(last('power'), 0);
  assert.equal(last('playback_state'), MUSIC_PLAYBACK_STATE.IDLE);
  assert.equal(last('title'), '');
});

test('the container polls by itself, without onPoll, at its own pace', async () => {
  const { gladys, hub, idOf, streamers, clock } = await setup();
  const calls = [];
  hub.pollFromCore = (device) => calls.push(device);
  streamers[ST5].volume = 60;
  clock.now += TIMINGS.playing - 1;
  await hub.pollDue();
  assert.notEqual(gladys.fake.lastState(idOf(ST5, 'volume')), 61);
  clock.now += 1;
  await hub.pollDue();
  assert.equal(gladys.fake.lastState(idOf(ST5, 'volume')), 61); // 60 / 99
  assert.equal(calls.length, 0);
  // With the real timer too.
  hub.timings.tick = 5;
  hub.now = () => Date.now() + 10 * TIMINGS.lost;
  streamers[ST5].volume = 20;
  hub.timers = true;
  hub.stopped = false;
  hub.schedule();
  await until(() => gladys.fake.lastState(idOf(ST5, 'volume')) === 20);
  hub.stop();
});

test('a core poll right after the container polled is skipped', async () => {
  const { gladys, hub, network, deviceOf } = await setup();
  const before = network.log.length;
  assert.deepEqual(await gladys.fake.poll(deviceOf(ST5)), { success: true });
  assert.equal(network.log.length, before);
  hub.players.get('ST5A0042C0FFEE').polledAt -= TIMINGS.playing;
  await gladys.fake.poll(deviceOf(ST5));
  assert.ok(network.log.length > before);
});

test('an unreachable streamer: one line when lost, one when back, IDLE meanwhile', async (t) => {
  const { gladys, hub, idOf, streamers } = await setup();
  const lines = captureLogs(t);
  streamers[ST5].down = true;
  await hub.pollDue({ force: true });
  await hub.pollDue({ force: true });
  await hub.pollDue({ force: true });
  assert.equal(lines.filter((line) => line.includes('unreachable')).length, 1);
  assert.equal(gladys.fake.lastState(idOf(ST5, 'playback_state')), MUSIC_PLAYBACK_STATE.IDLE);
  assert.equal(hub.cadence(hub.players.get('ST5A0042C0FFEE')), TIMINGS.lost);
  streamers[ST5].down = false;
  await hub.pollDue({ force: true });
  assert.equal(lines.filter((line) => line.includes('reachable again')).length, 1);
  assert.equal(gladys.fake.lastState(idOf(ST5, 'playback_state')), MUSIC_PLAYBACK_STATE.PLAYING);
});

test('a normal polling cycle writes nothing at info level', async (t) => {
  const { hub, streamers } = await setup();
  const lines = captureLogs(t);
  streamers[ST5].playTimeMs += 5000;
  streamers[ST5].volume = 50;
  await hub.pollDue({ force: true });
  await hub.pollDue({ force: true });
  assert.deepEqual(
    lines.filter((line) => /\[(INFO|WARN|ERROR)\]/.test(line)),
    [],
  );
});

test('a streamer added in Gladys gets its whole state at once', async () => {
  const { gladys, idOf, deviceOf } = await setup({ create: [ST5] });
  assert.equal(gladys.fake.lastState(idOf(ST60, 'title')), undefined);
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === idOf(ST60));
  const refreshes = gladys.fake.widgetRefreshes.length;
  await gladys.fake.deviceCreated(device);
  assert.equal(gladys.fake.lastState(idOf(ST60, 'title')), 'Marido Dansa');
  assert.ok(deviceOf(ST60));
  assert.ok(gladys.fake.widgetRefreshes.length > refreshes);
});

// --- Commands -----------------------------------------------------------------

test('volume, mute and transport from the dashboard', async () => {
  const { gladys, deviceOf, featureOf, streamers, hub } = await setup();
  const set = (key, value) => gladys.fake.setValue(deviceOf(ST5), featureOf(ST5, key), value);
  assert.equal((await set('volume', 50)).success, true);
  assert.equal(streamers[ST5].volume, 50); // 50 % of 99 → 49.5 → 50
  assert.equal((await set('volume', 100)).success, true);
  assert.equal(streamers[ST5].volume, 99);
  assert.equal((await set('mute', 1)).success, true);
  assert.equal(streamers[ST5].muted, true);
  assert.equal((await set('playback_state', 0)).success, true);
  assert.equal(streamers[ST5].data.state, 'paused');
  assert.equal((await set('play', 1)).success, true);
  assert.equal(streamers[ST5].data.state, 'playing');
  assert.equal((await set('next', 1)).success, true);
  assert.equal(streamers[ST5].data.trackRoles.title, 'Next track');
  assert.equal((await set('playback_state', 2)).success, true);
  assert.equal(streamers[ST5].data.state, 'stopped');
  // The order is shown at once: two quick polls follow it.
  const player = hub.players.get('ST5A0042C0FFEE');
  assert.equal(player.followUps, 2);
  // On a 0-100 device, the percentage is the volume.
  const hegel = (key, value) =>
    gladys.fake.setValue(deviceOf(HEGEL_IP), featureOf(HEGEL_IP, key), value);
  await hegel('volume', 33);
  assert.equal(streamers[HEGEL_IP].volume, 33);
  const bad = await set('volume', 150);
  assert.equal(bad.success, false);
});

test('seek and play modes, when the source allows them', async () => {
  const { gladys, deviceOf, featureOf, streamers, hub } = await setup();
  const set = (key, value) => gladys.fake.setValue(deviceOf(ST5), featureOf(ST5, key), value);
  // The aioharmanluxury data does not say seekTime nor play modes: refused.
  let ack = await set('position', 100);
  assert.equal(ack.success, false);
  assert.match(String(ack.error?.message ?? ack.error), /ne permet pas cette commande/);
  streamers[ST5].data.controls.seekTime = true;
  streamers[ST5].data.controls.playMode = {
    shuffle: true,
    repeatAll: true,
    shuffleRepeatAll: true,
  };
  await hub.pollDue({ force: true });
  ack = await set('position', 100);
  assert.equal(ack.success, true);
  assert.equal(streamers[ST5].playTimeMs, 100000);
  assert.equal((await set('shuffle', 1)).success, true);
  assert.equal(streamers[ST5].playMode, 'shuffle');
  await hub.pollDue({ force: true });
  assert.equal((await set('repeat', 1)).success, true);
  assert.equal(streamers[ST5].playMode, 'shuffleRepeatAll');
  await hub.pollDue({ force: true });
  assert.equal((await set('repeat', 2)).success, false); // shuffleRepeatOne not offered
});

test('Spotify Connect: pause, resume by its own action; skipping refused clearly', async () => {
  const { gladys, deviceOf, featureOf, streamers } = await setup();
  const set = (key, value) => gladys.fake.setValue(deviceOf(ST60), featureOf(ST60, key), value);
  const ack = await set('next', 1);
  assert.equal(ack.success, false);
  assert.match(JSON.stringify(ack.error), /Spotify ne permet pas cette commande sur Salon/);
  assert.equal(streamers[ST60].writes.length, 0);
  assert.equal((await set('playback_state', 0)).success, true);
  assert.equal(streamers[ST60].data.state, 'paused');
  // No "play" control: Spotify resumes by spotify:/ui/resume.
  assert.equal((await set('playback_state', 1)).success, true);
  assert.equal(streamers[ST60].data.state, 'playing');
  assert.deepEqual(streamers[ST60].writes.at(-1), {
    path: 'spotify:/ui/resume',
    role: 'activate',
    value: {},
  });
  // Already playing: nothing sent, a success.
  const before = streamers[ST60].writes.length;
  assert.equal((await set('play', 1)).success, true);
  assert.equal(streamers[ST60].writes.length, before);
});

test('live radio: pause stops; stopped, play has nothing to resume; stop always works', async () => {
  const { gladys, deviceOf, featureOf, streamers, hub } = await setup();
  const set = (key, value) =>
    gladys.fake.setValue(deviceOf(HEGEL_IP), featureOf(HEGEL_IP, key), value);
  assert.equal((await set('playback_state', 0)).success, true);
  assert.equal(streamers[HEGEL_IP].data.state, 'stopped');
  assert.deepEqual(streamers[HEGEL_IP].writes.at(-1).value, { control: 'stop' });
  await hub.pollDue({ force: true });
  // Stopped again: nothing to do, a success.
  const before = streamers[HEGEL_IP].writes.length;
  assert.equal((await set('playback_state', 2)).success, true);
  assert.equal(streamers[HEGEL_IP].writes.length, before);
  const ack = await set('playback_state', 1);
  assert.equal(ack.success, false);
  assert.match(JSON.stringify(ack.error), /Rien à reprendre sur Bureau/);
});

test('a widget refresh follows a pause, and a live source that is not a radio is not stopped', async (t) => {
  const streamers = defaultStreamers();
  const { gladys, deviceOf, featureOf, hub } = await setup({ streamers });
  // The SDK throttles the real refreshes (one per 10 s): count the requests.
  const refresh = t.mock.method(gladys, 'requestWidgetRefresh', () => {});
  await gladys.fake.setValue(deviceOf(ST60), featureOf(ST60, 'playback_state'), 0);
  await hub.pollDue({ force: true });
  assert.ok(refresh.mock.callCount() > 0);
  // An AirPlay stream without pause nor duration: refused, not stopped.
  const data = hegelData('radioPlaying');
  data.trackRoles.mediaData.metaData.radioStation = false;
  data.trackRoles.mediaData.metaData.serviceName = 'AirPlay';
  streamers[HEGEL_IP].data = data;
  await hub.pollDue({ force: true });
  const ack = await gladys.fake.setValue(deviceOf(HEGEL_IP), featureOf(HEGEL_IP, 'pause'), 1);
  assert.equal(ack.success, false);
  assert.equal(streamers[HEGEL_IP].data.state, 'playing');
});

test('a paused stream without "play" resumes by "pause" again (a toggle)', async () => {
  const streamers = defaultStreamers();
  streamers[ST5].data = hegelData('spotifyPaused');
  streamers[ST5].data.trackRoles.mediaData.metaData.serviceName = 'TIDAL';
  const { gladys, deviceOf, featureOf } = await setup({ streamers });
  const ack = await gladys.fake.setValue(deviceOf(ST5), featureOf(ST5, 'playback_state'), 1);
  assert.equal(ack.success, true);
  assert.equal(streamers[ST5].data.state, 'playing');
  assert.deepEqual(streamers[ST5].writes.at(-1).value, { control: 'pause' });
});

test('on and standby; a firmware that refuses it says so', async () => {
  const streamers = defaultStreamers();
  streamers[HEGEL_IP].powerControl = false;
  const { gladys, deviceOf, featureOf, idOf, hub } = await setup({ streamers });
  const power = (ip, value) => gladys.fake.setValue(deviceOf(ip), featureOf(ip, 'power'), value);
  assert.equal((await power(ST5, 0)).success, true);
  assert.equal(streamers[ST5].power, 'networkStandby');
  await hub.pollDue({ force: true });
  assert.equal(gladys.fake.lastState(idOf(ST5, 'power')), 0);
  // In standby, playback commands are refused, power works.
  const ack = await gladys.fake.setValue(deviceOf(ST5), featureOf(ST5, 'play'), 1);
  assert.equal(ack.success, false);
  assert.match(JSON.stringify(ack.error), /en veille/);
  assert.equal((await power(ST5, 1)).success, true);
  assert.equal(streamers[ST5].power, 'online');
  const refused = await power(HEGEL_IP, 0);
  assert.equal(refused.success, false);
  assert.match(JSON.stringify(refused.error), /télécommande/);
});

test('a command to an unreachable streamer fails with a message', async () => {
  const { gladys, deviceOf, featureOf, streamers, hub } = await setup();
  streamers[ST5].down = true;
  await hub.pollDue({ force: true });
  await hub.pollDue({ force: true });
  const ack = await gladys.fake.setValue(deviceOf(ST5), featureOf(ST5, 'volume'), 10);
  assert.equal(ack.success, false);
  assert.match(JSON.stringify(ack.error), /ne répond pas/);
});

// --- Scene triggers -----------------------------------------------------------

test('a new track and another source fire their triggers, once each', async () => {
  const { gladys, hub, streamers, idOf } = await setup();
  assert.equal(gladys.fake.sceneEvents.length, 0); // what played at start is not new
  streamers[ST60].data.trackRoles.title = 'Another one';
  await hub.pollDue({ force: true });
  await hub.pollDue({ force: true });
  const tracks = gladys.fake.sceneEvents.filter((event) => event.key === 'track_changed');
  assert.equal(tracks.length, 1);
  assert.deepEqual(tracks[0].data, {
    device: idOf(ST60),
    player: 'Salon',
    title: 'Another one',
    artist: 'Franky Rizardo',
    album: 'Marido Dansa EP',
    source: 'Spotify',
  });
  // Pause and resume: the same track, nothing.
  streamers[ST60].data.state = 'paused';
  await hub.pollDue({ force: true });
  streamers[ST60].data.state = 'playing';
  await hub.pollDue({ force: true });
  assert.equal(gladys.fake.sceneEvents.filter((e) => e.key === 'track_changed').length, 1);
  // Spotify → radio: another source (and another track).
  streamers[ST60].data = hegelData('radioPlaying');
  await hub.pollDue({ force: true });
  const sources = gladys.fake.sceneEvents.filter((event) => event.key === 'source_changed');
  assert.deepEqual(
    sources.map((event) => event.data),
    [{ device: idOf(ST60), player: 'Salon', source: 'airable Radio', previous_source: 'Spotify' }],
  );
  // Stopped, then the radio again: the source did not change.
  streamers[ST60].data = hegelData('stopped');
  await hub.pollDue({ force: true });
  streamers[ST60].data = hegelData('radioPlaying');
  await hub.pollDue({ force: true });
  assert.equal(gladys.fake.sceneEvents.filter((e) => e.key === 'source_changed').length, 1);
});

test('a streamer stopped at start: its first source and track are not "changes"', async () => {
  const streamers = defaultStreamers();
  streamers[ST60].data = hegelData('stopped');
  const { gladys, hub } = await setup({ streamers });
  streamers[ST60].data = hegelData('spotifyPlaying');
  await hub.pollDue({ force: true });
  assert.equal(gladys.fake.sceneEvents.length, 0);
  streamers[ST60].data = hegelData('radioPlaying');
  await hub.pollDue({ force: true });
  assert.deepEqual(gladys.fake.sceneEvents.map((event) => event.key).sort(), [
    'source_changed',
    'track_changed',
  ]);
});

test('discovery asks a known streamer through its own client (one request at a time)', async () => {
  const { hub } = await setup();
  const player = hub.players.get('ST5A0042C0FFEE');
  const client = player.client;
  await hub.discover();
  assert.equal(hub.players.get('ST5A0042C0FFEE').client, client);
});
