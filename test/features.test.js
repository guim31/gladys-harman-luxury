// -----------------------------------------------------------------------------
// The configuration actions, the scene action, the widget and the artwork,
// through the fake Gladys of the SDK (what the core sends and receives).
// Every action: a success is returned (green), a failure thrown (red).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { buildDevice } from '../src/devices.js';
import { hegelData } from './helpers/fakeStreamer.js';
import { HEGEL_IP, ST5, ST60, defaultStreamers, setup } from './helpers/setup.js';

// --- Configuration actions ------------------------------------------------------

test('search: the streamers found, in every language', async () => {
  const { gladys } = await setup({ create: [ST5] });
  const ack = await gladys.fake.action('search', {});
  assert.equal(ack.success, true);
  assert.match(
    ack.data.message.fr,
    /^3 streamer\(s\) : Bureau \(H150, 192\.0\.2\.22\), Dining Room/,
  );
  assert.match(ack.data.message.fr, /Ajoutez les nouveaux/);
  assert.match(ack.data.message.de, /3 Streamer:/);
});

test('search: nothing found, or a configured address silent, is a failure', async (t) => {
  const { gladys } = await setup({
    streamers: {},
    config: { hosts: '192.0.2.99, bad/address', language: 'fr' },
    create: [],
    prepare: (client) =>
      t.mock.method(client, 'scanNetwork', async () => {
        throw new Error('403');
      }),
  });
  const ack = await gladys.fake.action('search', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun streamer Harman Luxury trouvé/);
  assert.match(ack.error.fr, /Pas de réponse de : 192\.0\.2\.99/);
  assert.match(ack.error.fr, /Adresses ignorées : bad\/address/);
  assert.match(ack.error.es, /introduzca las direcciones/);
});

test('test an address: who answers, or why not', async () => {
  const { gladys } = await setup({ create: [] });
  let ack = await gladys.fake.action('test_address', { address: ST5 });
  assert.equal(ack.success, true);
  assert.equal(ack.data.message.en, 'Dining Room: ARCAM ST5, answers on https://192.0.2.20.');
  ack = await gladys.fake.action('test_address', { address: HEGEL_IP });
  assert.equal(ack.data.message.fr, 'Bureau : H150, répond sur http://192.0.2.22.');
  ack = await gladys.fake.action('test_address', { address: '192.0.2.50' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /aucun streamer StreamSDK ne répond/);
  ack = await gladys.fake.action('test_address', { address: 'not an address' });
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /ist keine Adresse/);
});

// --- Scene action -----------------------------------------------------------------

test('fade the volume: step by step to the target, unmuted first', async () => {
  const streamers = defaultStreamers();
  streamers[ST5].muted = true;
  streamers[ST5].volume = 10;
  const { gladys, idOf, waits } = await setup({ streamers });
  const volumes = [];
  const write = streamers[ST5].write.bind(streamers[ST5]);
  streamers[ST5].write = (body) => {
    if (body.path === 'player:volume') {
      volumes.push(body.value.i32_);
    }
    return write(body);
  };
  const ack = await gladys.fake.sceneAction('fade_volume', {
    device: idOf(ST5),
    volume: 20,
    duration: 4,
  });
  assert.equal(ack.success, true);
  assert.equal(streamers[ST5].muted, false);
  // 20 % of 99 = 20: 10 steps of one, over 4 s (8 at most: two per second).
  assert.deepEqual(volumes, [11, 13, 14, 15, 16, 18, 19, 20]);
  assert.equal(waits.length, 7);
  assert.equal(waits[0], 500);
  // At once with no duration.
  volumes.length = 0;
  await gladys.fake.sceneAction('fade_volume', { device: idOf(ST5), volume: 0, duration: 0 });
  assert.deepEqual(volumes, [0]);
});

test('fade the volume: refused in standby, for an unknown device, out of range', async () => {
  const streamers = defaultStreamers();
  streamers[ST5].power = 'networkStandby';
  const { gladys, idOf } = await setup({ streamers });
  let ack = await gladys.fake.sceneAction('fade_volume', {
    device: idOf(ST5),
    volume: 30,
    duration: 5,
  });
  assert.equal(ack.success, false);
  ack = await gladys.fake.sceneAction('fade_volume', {
    device: 'ext:test-integration:streamer:X',
    volume: 3,
    duration: 1,
  });
  assert.equal(ack.success, false);
  ack = await gladys.fake.sceneAction('fade_volume', {
    device: idOf(ST60),
    volume: 30,
    duration: 500,
  });
  assert.equal(ack.success, false);
});

test('a volume set by hand stops a fade', async () => {
  const { hub, streamers } = await setup();
  const player = hub.players.get('ST5A0042C0FFEE');
  hub.wait = async () => {
    await hub.setVolume(player, 80);
  };
  streamers[ST5].volume = 10;
  await hub.fadeVolume(player, 50, 10);
  assert.equal(streamers[ST5].volume, 79); // 80 % of 99, the fade stopped after one step
});

// --- Widget -------------------------------------------------------------------------

const widget = (gladys, settings, language = 'fr') =>
  gladys.fake.widgetGet('player', { settings, language }).then((ack) => ({
    ...ack,
    data: ack.data?.content,
  }));

test('the widget: what plays, its source, volume and buttons, within the core budget', async () => {
  const { gladys, idOf } = await setup();
  const ack = await widget(gladys, { device: idOf(ST60) });
  assert.equal(ack.success, true);
  const content = ack.data;
  assert.deepEqual(validateWidgetContent(content), []);
  assert.ok(content.components.length <= 8);
  assert.equal(content.components[0].text, 'Marido Dansa');
  assert.equal(content.components[1].text, 'Franky Rizardo — Marido Dansa EP');
  assert.deepEqual(content.components[3].items, [
    { label: 'État', value: 'En lecture', color: 'success' },
    { label: 'Source', value: 'Spotify' },
  ]);
  // The tile is bound to a feature the device really has.
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === idOf(ST60));
  const features = new Set(device.features.map((f) => f.external_id));
  for (const component of content.components) {
    if (component.device_feature) {
      assert.ok(features.has(component.device_feature));
    }
  }
  const keys = content.components.filter((c) => c.type === 'button').map((c) => c.action.key);
  assert.deepEqual(keys, ['previous', 'toggle', 'next', 'mute']);
  assert.equal(new Set(keys).size, keys.length);
});

test('the widget hides its buttons on demand, shows standby and the Gladys name', async () => {
  const streamers = defaultStreamers();
  streamers[ST5].power = 'networkStandby';
  const { gladys, idOf, deviceOf } = await setup({ streamers });
  let content = (
    await widget(gladys, { device: idOf(ST60), show_transport: false, show_mute: false }, 'en')
  ).data;
  assert.equal(content.components.filter((c) => c.type === 'button').length, 0);
  // Renamed in Gladys: the widget follows.
  const renamed = { ...deviceOf(ST5), name: 'Salle à manger' };
  await gladys.fake.deviceUpdated(renamed);
  content = (await widget(gladys, { device: idOf(ST5) })).data;
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].text, 'Salle à manger');
  assert.equal(content.components[1].text, 'En veille');
  assert.equal(content.components[2].action.key, 'power_on');
  // No device chosen, an unknown one.
  content = (await widget(gladys, {}, 'de')).data;
  assert.match(content.components[0].text, /Wähle einen Harman-Luxury-Streamer/);
  content = (await widget(gladys, { device: 'ext:test-integration:streamer:GONE' }, 'es')).data;
  assert.match(content.components[0].text, /ya no está en Gladys/);
});

test('the widget buttons act; a refused one is an error', async () => {
  const { gladys, idOf, streamers } = await setup();
  const press = (ip, key) =>
    gladys.fake.widgetAction('player', key, {}, { settings: { device: idOf(ip) } });
  assert.equal((await press(ST5, 'toggle')).success, true);
  assert.equal(streamers[ST5].data.state, 'paused');
  assert.equal((await press(ST5, 'mute')).success, true);
  assert.equal(streamers[ST5].muted, true);
  assert.equal((await press(ST5, 'previous')).success, true);
  const refused = await press(ST60, 'next');
  assert.equal(refused.success, false);
});

// --- Artwork ------------------------------------------------------------------------

test('the artwork is served from the streamer (self-signed LAN) and sized for the core', async () => {
  const jpeg = readFileSync(new URL('./fixtures/artwork/baseline-420.jpg', import.meta.url));
  const { gladys, idOf, network } = await setup({
    artwork: { 'http://192.0.2.20/art.jpg': jpeg },
  });
  const key = gladys.fake.lastState(idOf(ST5, 'artwork'));
  const ack = await gladys.fake.musicGetArtwork(key);
  assert.equal(ack.success, true);
  const bytes = Buffer.from(ack.data.image, 'base64');
  assert.equal(bytes[0], 0xff); // a JPEG
  assert.ok(bytes.length <= 300 * 1024);
  assert.ok(network.log.some(({ url }) => url === 'http://192.0.2.20/art.jpg'));
  const unknown = await gladys.fake.musicGetArtwork('art-000000000000');
  assert.equal(unknown.success, false);
});

test('a streamer with nothing but its MAC address still gets a stable device', async () => {
  const { gladys } = await setup();
  const device = buildDevice(
    gladys,
    {
      id: '02FE6C0000AA',
      name: 'Bureau',
      model: 'H150',
      manufacturer: 'Hegel',
      firmware: '',
      address: '192.0.2.22',
    },
    { language: 'en' },
  );
  assert.equal(device.external_id, 'ext:test-integration:streamer:02FE6C0000AA');
  assert.ok(!device.params.some((param) => param.name === 'FIRMWARE'));
  assert.equal(hegelData('stopped').state, 'stopped');
});
