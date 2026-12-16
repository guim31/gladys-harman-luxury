// -----------------------------------------------------------------------------
// A fake StreamSDK streamer, faithful to what aioharmanluxury reads and writes
// (getData roles=value, setData role value / activate) and to the answers a
// real StreamSDK device recorded (test/fixtures/streamsdk/). Every unit test
// talks to it through `fakeNetwork` instead of the network; the Docker bench
// serves the very same object on a real HTTPS socket.
//
// Two dialects:
//   - 'harman' (Arcam ST5, aioharmanluxury): HTTPS, `[typed]` answers, the
//     player data on `player:player/data/value`, a serial number;
//   - 'hegel' (another StreamSDK brand): HTTP only, `{ value, type, path }`
//     answers, the player data on `player:player/data`, no serial number.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { StreamSdkError } from '../../src/streamsdk/http.js';

const FIXTURES = new URL('../fixtures/streamsdk/', import.meta.url);

export const ARCAM = JSON.parse(readFileSync(new URL('arcam-st5.json', FIXTURES), 'utf8'));
export const HEGEL = JSON.parse(readFileSync(new URL('hegel-h150.json', FIXTURES), 'utf8'));

const clone = (value) => structuredClone(value);
const unwrapData = (value) => (value?.playLogicData ? value.playLogicData : value);

/** The Arcam ST5 player data of aioharmanluxury (Necessary Evil, 3:48). */
export const arcamPlaying = () => unwrapData(clone(ARCAM['player:player/data/value'][0]));
/** Real Hegel H150 player data: spotifyPlaying, spotifyPaused, radioPlaying, stopped... */
export const hegelData = (name) => {
  const value = clone(HEGEL[name]);
  return unwrapData(value.value ?? value);
};

export class FakeStreamer {
  /**
   * @param {object} [options]
   * @param {'harman' | 'hegel'} [options.dialect]
   * @param {object} [options.info] serial, model, name, mac, manufacturer, firmware
   * @param {object} [options.data] playLogicData
   * @param {number} [options.volume]
   * @param {number} [options.volumeMax]
   * @param {boolean} [options.muted]
   * @param {string} [options.power] online | networkStandby
   * @param {number | null} [options.playTimeMs]
   * @param {string} [options.playMode]
   * @param {boolean} [options.powerControl] goOnline / goNetworkStandby accepted
   */
  constructor({
    dialect = 'harman',
    info = {},
    data = arcamPlaying(),
    volume = 45,
    volumeMax = 99,
    muted = false,
    power = 'online',
    playTimeMs = 42000,
    playMode = 'normal',
    powerControl = true,
  } = {}) {
    this.dialect = dialect;
    this.https = dialect === 'harman';
    this.info = {
      serial: dialect === 'harman' ? 'ST5A0042C0FFEE' : '',
      model: dialect === 'harman' ? 'ARCAM ST5' : '',
      product: dialect === 'harman' ? '' : 'H150',
      name: 'Dining Room',
      mac: '02:FE:6C:00:00:01',
      manufacturer: dialect === 'harman' ? '' : 'Hegel',
      firmware: '',
      ...info,
    };
    this.data = data;
    this.volume = volume;
    this.volumeMax = volumeMax;
    this.muted = muted;
    this.power = power;
    this.playTimeMs = playTimeMs;
    this.playMode = playMode;
    this.powerControl = powerControl;
    /** Every setData body received. */
    this.writes = [];
    this.reads = 0;
  }

  /** The typed value of a node, undefined when the node does not exist. */
  node(path) {
    const string = (value) => (value ? { type: 'string_', string_: value } : undefined);
    switch (path) {
      case 'settings:/system/serialNumber':
        return string(this.info.serial);
      case 'settings:/system/modelName':
        return string(this.info.model);
      case 'settings:/system/productName':
        return string(this.info.product);
      case 'settings:/deviceName':
        return string(this.info.name);
      case 'settings:/system/primaryMacAddress':
        return string(this.info.mac);
      case 'settings:/system/manufacturer':
        return string(this.info.manufacturer);
      case 'settings:/version':
        return string(this.info.firmware);
      case 'powermanager:target':
        return { type: 'powerTarget', powerTarget: { target: this.power } };
      case 'player:volume':
        return { type: 'i32_', i32_: this.volume };
      case 'settings:/mediaPlayer/mute':
        return { type: 'bool_', bool_: this.muted };
      case 'player:player/data/playTime':
        return this.playTimeMs === null
          ? { type: 'i64_' }
          : { type: 'i64_', i64_: this.playTimeMs };
      case 'player:player/data/playMode':
        return { type: 'playerPlayMode', playerPlayMode: this.playMode };
      case 'player:player/data/value':
        return this.dialect === 'harman'
          ? { type: 'playLogicData', playLogicData: this.data }
          : undefined;
      case 'player:player/data':
        return this.dialect === 'hegel' ? this.data : undefined;
      default:
        return undefined;
    }
  }

  answer(status, value) {
    return {
      status,
      location: null,
      body: Buffer.from(value === undefined ? '' : JSON.stringify(value), 'utf8'),
    };
  }

  /** One HTTP exchange: `/api/getData?…` or `POST /api/setData`. */
  handle(method, pathAndQuery, bodyText) {
    const url = new URL(pathAndQuery, 'http://streamer');
    if (method === 'GET' && url.pathname === '/api/getData') {
      this.reads += 1;
      const path = url.searchParams.get('path');
      const roles = url.searchParams.get('roles');
      const value = this.node(path);
      if (value === undefined) {
        return this.answer(500, { error: { message: `Path ${path} not found` } });
      }
      if (roles === '@all') {
        const full = { value, type: 'value', path };
        if (path === 'player:volume') {
          full.edit = { min: '0', max: String(this.volumeMax), step: '1', type: 'slider' };
        }
        return this.answer(200, full);
      }
      return this.answer(200, this.dialect === 'harman' ? [value] : { value, type: 'value', path });
    }
    if (method === 'POST' && url.pathname === '/api/setData') {
      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        return this.answer(400, { error: 'bad request' });
      }
      this.writes.push(body);
      return this.write(body);
    }
    return this.answer(404, { error: 'not found' });
  }

  write({ path, role, value }) {
    const refuse = (message) => this.answer(500, { error: { message } });
    if (role === 'value' && path === 'player:volume' && value?.type === 'i32_') {
      this.volume = Math.max(0, Math.min(this.volumeMax, value.i32_));
      return this.answer(200, true);
    }
    if (role === 'value' && path === 'settings:/mediaPlayer/mute' && value?.type === 'bool_') {
      this.muted = value.bool_;
      return this.answer(200, true);
    }
    if (role === 'activate' && path === 'powermanager:goOnline') {
      if (!this.powerControl) {
        return refuse('Not supported');
      }
      this.power = 'online';
      return this.answer(200, true);
    }
    if (role === 'activate' && path === 'powermanager:goNetworkStandby') {
      if (!this.powerControl) {
        return refuse('Not supported');
      }
      this.power = 'networkStandby';
      return this.answer(200, true);
    }
    if (role === 'activate' && path === 'spotify:/ui/resume') {
      this.data.state = 'playing';
      return this.answer(200, true);
    }
    if (role === 'activate' && path === 'player:player/control') {
      return this.control(value ?? {});
    }
    // powermanager:target and the others: read-only (aioharmanluxury).
    return refuse(`Path ${path} is not writable`);
  }

  control({ control, time, playMode }) {
    const controls = this.data?.controls ?? {};
    const allowed = (flag) => Boolean(controls[flag]);
    const notSupported = () => this.answer(500, { error: { message: 'Control is not supported' } });
    switch (control) {
      case 'play':
      case 'stop':
        // stop is always accepted (the web client of the Hegel sends it blind).
        if (control === 'play' && !allowed('play')) {
          return notSupported();
        }
        this.data.state = control === 'play' ? 'playing' : 'stopped';
        return this.answer(200, true);
      case 'pause':
        // A toggle: "pause" again resumes (the web client resumes so).
        if (!allowed('pause')) {
          return notSupported();
        }
        this.data.state = this.data.state === 'paused' ? 'playing' : 'paused';
        return this.answer(200, true);
      case 'next':
      case 'previous':
        if (!allowed(control === 'next' ? 'next_' : 'previous')) {
          return notSupported();
        }
        this.data.trackRoles.title = `${control === 'next' ? 'Next' : 'Previous'} track`;
        this.playTimeMs = 0;
        return this.answer(200, true);
      case 'seekTime':
        if (!allowed('seekTime')) {
          return notSupported();
        }
        this.playTimeMs = time;
        return this.answer(200, true);
      case 'changePlayMode':
        if (playMode !== 'normal' && !controls.playMode?.[playMode]) {
          return notSupported();
        }
        this.playMode = playMode;
        return this.answer(200, true);
      default:
        return notSupported();
    }
  }
}

/**
 * The HTTP transport of the integration, over fake streamers by host name.
 * A host without streamer, or a streamer `down`, times out; a scheme the
 * streamer does not serve is refused (nothing listens there).
 * @param {Record<string, FakeStreamer>} streamers
 * @param {{ artwork?: Record<string, Buffer> }} [extra] artwork bytes by URL
 */
export function fakeNetwork(streamers, { artwork = {} } = {}) {
  const request = async (url, { method = 'GET', body } = {}) => {
    request.log.push({ method, url });
    const target = new URL(url);
    if (artwork[target.href]) {
      return { status: 200, location: null, body: artwork[target.href] };
    }
    const streamer = streamers[target.hostname];
    if (streamer?.notStreamer) {
      // A TV answering SSDP: a web server, no StreamSDK API.
      return { status: 404, location: null, body: Buffer.from('<html>Not found</html>') };
    }
    if (!streamer || streamer.down) {
      throw new StreamSdkError('timeout', 'no answer within 5000 ms');
    }
    if ((target.protocol === 'https:') !== streamer.https) {
      throw new StreamSdkError('refused', 'ECONNREFUSED');
    }
    return streamer.handle(method, `${target.pathname}${target.search}`, body);
  };
  request.log = [];
  return request;
}
