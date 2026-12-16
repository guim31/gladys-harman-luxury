// -----------------------------------------------------------------------------
// Conformity with the Gladys core, for EVERY device built from realistic
// fixtures (the Arcam ST5 answers of aioharmanluxury's tests, and the session
// recorded on a Hegel H150, another StreamSDK device), in the four feature
// languages. The table comes from the core code (test/fixtures/
// gladys-feature-table.json). Do not loosen this test: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { LANGUAGES } from '../src/config.js';
import { buildDevice } from '../src/devices.js';
import { Streamer } from '../src/streamsdk/state.js';
import { fakeNetwork } from './helpers/fakeStreamer.js';
import { HEGEL_IP, ST5, ST60, defaultStreamers, setup } from './helpers/setup.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const ADDRESSES = [ST5, ST60, HEGEL_IP];

async function devicesIn(language) {
  const gladys = createFakeGladys();
  const request = fakeNetwork(defaultStreamers());
  return Promise.all(
    ADDRESSES.map(async (address) => {
      const info = await new Streamer(address, { request }).readInfo();
      return buildDevice(gladys, { ...info, address }, { language });
    }),
  );
}

test('the fixtures give streamers of both dialects', async () => {
  const devices = await devicesIn('en');
  assert.deepEqual(
    devices.map((device) => device.name),
    ['Dining Room', 'Salon', 'Bureau'],
  );
});

for (const language of LANGUAGES) {
  const devices = await devicesIn(language);

  for (const device of devices) {
    test(`${device.name} follows the core rules (${language})`, () => {
      assert.equal(typeof device.name, 'string');
      assert.ok(device.name.length > 0);

      // should_poll true if and only if a poll_frequency is given, in ms.
      assert.equal(typeof device.should_poll, 'boolean');
      assert.equal(device.should_poll, device.poll_frequency !== undefined);
      if (device.poll_frequency !== undefined) {
        assert.ok(table.poll_frequencies_ms.includes(device.poll_frequency));
      }

      for (const param of device.params ?? []) {
        assert.equal(typeof param.value, 'string', `param ${param.name}`);
        assert.ok(param.value.length > 0, `param ${param.name} is empty`);
        assert.ok(!param.name.toUpperCase().startsWith('GLADYS_'), 'GLADYS_* params are reserved');
      }

      const ids = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const pair = `${feature.category}/${feature.type}`;
        const entry = table.pairs[pair];
        assert.ok(entry, `${pair} is not a couple the core knows`);
        assert.ok(entry.label_en && entry.label_fr && entry.icon, `${pair} has labels and an icon`);

        assert.equal(typeof feature.min, 'number', `${feature.external_id}: min`);
        assert.equal(typeof feature.max, 'number', `${feature.external_id}: max`);
        assert.ok(feature.min <= feature.max, `${feature.external_id}: min <= max`);
        assert.equal(typeof feature.read_only, 'boolean', `${feature.external_id}: read_only`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${feature.external_id}: has_feedback`,
        );
        assert.equal(
          typeof feature.keep_history,
          'boolean',
          `${feature.external_id}: keep_history`,
        );
        if (feature.unit !== undefined && feature.unit !== null) {
          assert.ok(table.units.includes(feature.unit), `${feature.external_id}: unit`);
        }
        // A writable music feature is confirmed by the player (capabilities/music.md).
        if (feature.category === 'music' && !feature.read_only && feature.max > 1) {
          assert.equal(feature.has_feedback, true, `${feature.external_id}: has_feedback`);
        }

        assert.ok(feature.external_id.startsWith(`${device.external_id}:`));
        assert.ok(!ids.has(feature.external_id), `duplicate ${feature.external_id}`);
        ids.add(feature.external_id);
        assert.ok(!names.has(feature.name), `duplicate name "${feature.name}"`);
        names.add(feature.name);
      }
    });
  }

  test(`device external ids are unique across the streamers (${language})`, () => {
    const ids = devices.map((device) => device.external_id);
    assert.equal(new Set(ids).size, ids.length);
  });
}

test('the external ids are the serial (else the MAC), never the name or the address', async () => {
  const [st5, , hegel] = await devicesIn('fr');
  assert.equal(st5.external_id, 'ext:test-integration:streamer:ST5A0042C0FFEE');
  assert.equal(hegel.external_id, 'ext:test-integration:streamer:02FE6C0000AA');
  assert.deepEqual(
    st5.features.map((feature) => feature.external_id.split(':').pop()),
    [
      'power',
      'playback_state',
      'play',
      'pause',
      'previous',
      'next',
      'volume',
      'mute',
      'title',
      'artist',
      'album',
      'artwork',
      'duration',
      'position',
      'shuffle',
      'repeat',
      'service',
    ],
  );
});

test('every state the integration publishes goes to a feature of a published device', async () => {
  const { gladys } = await setup();
  const features = new Set(
    gladys.fake.discoveredDevices.flatMap((device) => device.features.map((f) => f.external_id)),
  );
  assert.ok(gladys.fake.states.length > 20);
  for (const state of gladys.fake.states) {
    assert.ok(features.has(state.device_feature_external_id), state.device_feature_external_id);
    // A text/text state is never empty (the core ignores it); the music
    // strings are emptied on purpose when nothing is loaded.
    const music = /:(title|artist|album|artwork)$/.test(state.device_feature_external_id);
    if (state.text !== undefined && !music) {
      assert.ok(state.text.length > 0, 'a text state is never empty');
    }
  }
});
