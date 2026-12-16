// -----------------------------------------------------------------------------
// What a StreamSDK streamer says, as plain objects: its identity, and a
// snapshot of what it does. Formats: sbesh91/aioharmanluxury (Arcam ST5) and
// the session Elpea-byte/ha-hegel-connect recorded on a Hegel H150 (Spotify,
// internet radio, stop, network standby), see test/fixtures/streamsdk/.
// -----------------------------------------------------------------------------

import { PATHS, StreamSdkClient } from './client.js';
import { StreamSdkError } from './http.js';

export const POWER = { ONLINE: 'online', STANDBY: 'networkStandby' };

/** playLogicData.state values. */
export const PLAYBACK = {
  PLAYING: 'playing',
  PAUSED: 'paused',
  STOPPED: 'stopped',
  // Loading a track or a station (Hegel: "transitioning").
  LOADING: 'loading',
};

const LOADING_STATES = new Set(['transitioning', 'buffering', 'loading', 'connecting']);

// The aioharmanluxury volume range when the device does not say its own.
export const DEFAULT_VOLUME_MAX = 99;

/** Play modes as the StreamSDK names them: shuffle x repeat (0 off, 1 all, 2 one). */
export const PLAY_MODES = {
  normal: { shuffle: false, repeat: 0 },
  shuffle: { shuffle: true, repeat: 0 },
  repeatAll: { shuffle: false, repeat: 1 },
  shuffleRepeatAll: { shuffle: true, repeat: 1 },
  repeatOne: { shuffle: false, repeat: 2 },
  shuffleRepeatOne: { shuffle: true, repeat: 2 },
};

/** The play mode name of a shuffle / repeat pair. */
export function playModeOf(shuffle, repeat) {
  return Object.keys(PLAY_MODES).find(
    (name) => PLAY_MODES[name].shuffle === shuffle && PLAY_MODES[name].repeat === repeat,
  );
}

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const dig = (data, ...keys) =>
  keys.reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), data);

/** A usable unique id: the serial, else the MAC address (normalized). */
export function platformIdOf({ serial, mac }) {
  const clean = str(serial).replace(/[^A-Za-z0-9._-]/g, '');
  if (clean) {
    return clean;
  }
  const hex = str(mac)
    .replace(/[^0-9a-f]/gi, '')
    .toUpperCase();
  return hex.length === 12 ? hex : null;
}

/**
 * The player data node (`playLogicData`) as what Gladys shows.
 * @returns {{ playback: string, title: string, artist: string, album: string,
 *   artworkUrl: string | null, duration: number, service: string, controls: object,
 *   live: boolean }}
 */
export function parsePlayerData(raw) {
  let data = raw && typeof raw === 'object' ? raw : {};
  if (data.playLogicData && typeof data.playLogicData === 'object') {
    data = data.playLogicData;
  }
  const state = str(data.state);
  const playback =
    state === 'playing'
      ? PLAYBACK.PLAYING
      : state === 'paused'
        ? PLAYBACK.PAUSED
        : LOADING_STATES.has(state)
          ? PLAYBACK.LOADING
          : PLAYBACK.STOPPED;
  const track = dig(data, 'trackRoles') ?? {};
  const meta = dig(track, 'mediaData', 'metaData') ?? {};
  const icon = [track.icon, dig(data, 'mediaRoles', 'icon')].find(
    (value) => typeof value === 'string' && /^https?:\/\//i.test(value),
  );
  const durationMs = [
    dig(track, 'mediaData', 'activeResource', 'duration'),
    dig(data, 'status', 'duration'),
  ].find((value) => Number.isFinite(value) && value > 0);
  const controls = data.controls && typeof data.controls === 'object' ? data.controls : {};
  return {
    playback,
    title: str(track.title),
    artist: str(meta.artist),
    album: str(meta.album),
    artworkUrl: icon ?? null,
    // 0: a live stream, or nothing known (the dashboard shows "live").
    duration: durationMs ? Math.round(durationMs / 1000) : 0,
    service: str(meta.serviceName),
    controls,
    live: meta.live === true && !durationMs,
    // An internet radio station: no pause, the web client stops it.
    radio: meta.radioStation === true,
  };
}

/** Whether the current source allows a transport control (absent: no, like Spotify). */
export function controlAllowed(controls, name) {
  return Boolean(controls?.[name]);
}

/** Whether the current source allows a play mode (normal always). */
export function playModeAllowed(controls, mode) {
  return mode === 'normal' || Boolean(controls?.playMode?.[mode]);
}

/** A StreamSdkClient for one streamer, with what it reads. */
export class Streamer {
  /**
   * @param {string | object} address
   * @param {object} [options] request (transport), timeoutMs
   */
  constructor(address, options = {}) {
    this.client =
      address instanceof StreamSdkClient ? address : new StreamSdkClient(address, options);
    this.dataPath = PATHS.PLAYER_DATA;
  }

  /** A node that may be missing on some firmware: null then (an HTTP error). */
  async optional(path) {
    try {
      return await this.client.get(path);
    } catch (err) {
      if (err instanceof StreamSdkError && (err.code === 'http' || err.code === 'invalid')) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Who the device is. Throws when it is not a StreamSDK device (no serial,
   * no MAC address).
   */
  async readInfo() {
    // The serial identifies a Harman streamer; another StreamSDK brand may
    // only have its MAC address. Anything else (a TV answering SSDP) has
    // neither, or no /api at all.
    const serial = str(await this.optional(PATHS.SERIAL));
    const mac = str(await this.optional(PATHS.MAC));
    const id = platformIdOf({ serial, mac });
    if (!id) {
      throw new StreamSdkError('invalid', 'not a StreamSDK device (no serial number)');
    }
    const model = str(await this.optional(PATHS.MODEL)) || str(await this.optional(PATHS.PRODUCT));
    const name = str(await this.optional(PATHS.NAME));
    const manufacturer = str(await this.optional(PATHS.MANUFACTURER));
    const firmware = await this.optional(PATHS.FIRMWARE);
    let volumeMax = DEFAULT_VOLUME_MAX;
    try {
      const max = Number(dig(await this.client.getRaw(PATHS.VOLUME, '@all'), 'edit', 'max'));
      if (Number.isInteger(max) && max >= 10 && max <= 1000) {
        volumeMax = max;
      }
    } catch {
      // the aioharmanluxury range
    }
    return {
      id,
      serial,
      mac,
      model: model || 'StreamSDK',
      name: name || model || id,
      manufacturer: manufacturer || 'Harman Luxury Audio',
      firmware: typeof firmware === 'string' ? firmware.trim() : '',
      volumeMax,
    };
  }

  /** The player data, on whichever node this firmware has it. */
  async readPlayerData() {
    try {
      return await this.client.get(this.dataPath);
    } catch (err) {
      if (
        this.dataPath === PATHS.PLAYER_DATA &&
        err instanceof StreamSdkError &&
        err.code === 'http'
      ) {
        this.dataPath = PATHS.PLAYER_DATA_ALT;
        return this.client.get(this.dataPath);
      }
      throw err;
    }
  }

  /**
   * A snapshot of the device now. In network standby the player data is not
   * valid (Hegel): it is not read.
   */
  async readState() {
    const power = await this.client.get(PATHS.POWER);
    const target = str(dig(power, 'target') ?? power);
    const volume = Number(await this.client.get(PATHS.VOLUME));
    const muted = (await this.optional(PATHS.MUTE)) === true;
    const online = target === POWER.ONLINE;
    const snapshot = {
      online,
      power: target || 'unknown',
      volume: Number.isFinite(volume) ? volume : null,
      muted,
      playback: PLAYBACK.STOPPED,
      title: '',
      artist: '',
      album: '',
      artworkUrl: null,
      duration: 0,
      position: null,
      service: '',
      controls: {},
      live: false,
      radio: false,
      playMode: null,
    };
    if (!online) {
      return snapshot;
    }
    Object.assign(snapshot, parsePlayerData(await this.readPlayerData()));
    if (snapshot.duration > 0) {
      const ms = Number(await this.optional(PATHS.PLAY_TIME));
      snapshot.position = Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
    }
    const mode = await this.optional(PATHS.PLAY_MODE);
    snapshot.playMode = typeof mode === 'string' && mode in PLAY_MODES ? mode : null;
    return snapshot;
  }
}
