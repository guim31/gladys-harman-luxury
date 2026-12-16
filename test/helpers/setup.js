// -----------------------------------------------------------------------------
// A whole integration under test: the SDK's fake Gladys, the real wiring of
// src/app.js, and fake streamers on a fake network:
//   192.0.2.20 Arcam ST5 "Dining Room" (HTTPS, aioharmanluxury answers), SSDP
//   192.0.2.21 Arcam ST60 "Salon" (HTTPS), mDNS, playing the real Hegel
//              recording of Spotify Connect (pause only)
//   192.0.2.22 a Hegel H150 "Bureau" (HTTP only, other dialect), configured
//   192.0.2.50 a TV answering SSDP, not a StreamSDK device
// The clock is manual; the polling timer is off unless asked.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FakeStreamer, fakeNetwork, hegelData } from './fakeStreamer.js';

export const ST5 = '192.0.2.20';
export const ST60 = '192.0.2.21';
export const HEGEL_IP = '192.0.2.22';
export const TV = '192.0.2.50';

export const IDS = {
  [ST5]: 'ST5A0042C0FFEE',
  [ST60]: 'ST60B0017BEEF0',
  [HEGEL_IP]: '02FE6C0000AA',
};

export function defaultStreamers() {
  return {
    [ST5]: new FakeStreamer(),
    [ST60]: new FakeStreamer({
      info: { serial: IDS[ST60], model: 'ARCAM ST60', name: 'Salon', mac: '02:FE:6C:00:00:02' },
      data: hegelData('spotifyPlaying'),
      playTimeMs: 61000,
      volume: 30,
    }),
    [HEGEL_IP]: new FakeStreamer({
      dialect: 'hegel',
      info: { name: 'Bureau', mac: '02:FE:6C:00:00:AA' },
      data: hegelData('radioPlaying'),
      volume: 17,
      volumeMax: 100,
      playTimeMs: null,
    }),
    [TV]: { notStreamer: true },
  };
}

export const SCAN_RESULTS = {
  ssdp: [
    {
      source_ip: ST5,
      source_port: 49152,
      headers: 'ST: urn:schemas-upnp-org:device:MediaRenderer:1',
    },
    {
      source_ip: TV,
      source_port: 9197,
      headers: 'ST: urn:schemas-upnp-org:device:MediaRenderer:1',
    },
  ],
  mdns: [
    {
      name: 'Salon._sues800device._tcp.local',
      host: 'arcam-st60.local',
      addresses: [ST60, 'fe80::1'],
      port: 80,
      txt: ['uuid=arcamst60-00000000-0000-0000-0000-000000000000'],
    },
  ],
};

/**
 * @param {object} [options]
 * @param {object} [options.streamers] fake streamers by IP
 * @param {object} [options.config] stored configuration
 * @param {object} [options.scanResults]
 * @param {string[]} [options.create] add these discovered streamers (by IP) to Gladys
 * @param {object} [options.timings]
 * @param {boolean} [options.timers]
 * @param {(gladys) => void} [options.prepare] called before connect()
 * @param {object} [options.artwork] artwork bytes by URL
 */
export async function setup({
  streamers = defaultStreamers(),
  config = { hosts: HEGEL_IP, language: 'fr' },
  scanResults = SCAN_RESULTS,
  create = [ST5, ST60, HEGEL_IP],
  timings,
  timers = false,
  prepare,
  artwork,
} = {}) {
  const network = fakeNetwork(streamers, { artwork });
  const clock = { now: 1_000_000 };
  const waits = [];
  const gladys = createFakeGladys({ config, scanResults });
  const hub = registerHandlers(gladys, {
    request: network,
    artworkRequest: network,
    timers,
    timings,
    now: () => clock.now,
    wait: async (ms) => {
      waits.push(ms);
    },
  });
  prepare?.(gladys);
  await gladys.connect();
  const idOf = (ip, key) => {
    const ids = gladys.externalIds('streamer', IDS[ip]);
    return key ? ids.feature(key) : ids.device;
  };
  for (const ip of create) {
    const device = gladys.fake.discoveredDevices.find((d) => d.external_id === idOf(ip));
    if (device) {
      await gladys.fake.deviceCreated(device);
    }
  }
  const deviceOf = (ip) => gladys.devices.find((device) => device.external_id === idOf(ip));
  const featureOf = (ip, key) => deviceOf(ip).features.find((f) => f.external_id === idOf(ip, key));
  return { gladys, hub, network, streamers, clock, idOf, deviceOf, featureOf, waits };
}

/** Capture the console lines of the SDK logger. */
export function captureLogs(t) {
  const lines = [];
  for (const stream of ['log', 'error', 'warn', 'info']) {
    t.mock.method(console, stream, (...args) => lines.push(args.join(' ')));
  }
  return lines;
}
