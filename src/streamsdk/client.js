// -----------------------------------------------------------------------------
// Client of the local JSON API of the StreamUnlimited StreamSDK, the platform
// of the Harman Luxury Audio streamers (Arcam Radia ST5 / ST60, JBL Synthesis,
// Mark Levinson). Routes and formats follow sbesh91/aioharmanluxury (the
// library of the Home Assistant `harman_luxury` integration), completed by
// what Elpea-byte/ha-hegel-connect recorded on another StreamSDK device:
//
//   GET  /api/getData?path=<node>&roles=value   read a node
//   POST /api/setData {path, role, value}       write a node (role "value")
//                                               or run an action ("activate")
//
// The API is unauthenticated on the LAN, in HTTPS with a self-signed
// certificate (src/streamsdk/http.js). A device that only answers in HTTP
// (another StreamSDK brand) is reached there: the scheme is found once.
//
// The device serializes control on a single session (aioharmanluxury): one
// request at a time per device, whoever calls.
// -----------------------------------------------------------------------------

import { StreamSdkError, httpRequest } from './http.js';

// StreamSDK nodes.
export const PATHS = {
  POWER: 'powermanager:target',
  GO_ONLINE: 'powermanager:goOnline',
  GO_STANDBY: 'powermanager:goNetworkStandby',
  VOLUME: 'player:volume',
  MUTE: 'settings:/mediaPlayer/mute',
  PLAYER_DATA: 'player:player/data/value',
  // The node another StreamSDK firmware (Hegel) reads the same data from.
  PLAYER_DATA_ALT: 'player:player/data',
  PLAY_TIME: 'player:player/data/playTime',
  PLAY_MODE: 'player:player/data/playMode',
  CONTROL: 'player:player/control',
  // Spotify Connect resumes by its own action (the web client of a Hegel).
  SPOTIFY_RESUME: 'spotify:/ui/resume',
  SERIAL: 'settings:/system/serialNumber',
  MODEL: 'settings:/system/modelName',
  PRODUCT: 'settings:/system/productName',
  MANUFACTURER: 'settings:/system/manufacturer',
  NAME: 'settings:/deviceName',
  MAC: 'settings:/system/primaryMacAddress',
  FIRMWARE: 'settings:/version',
};

const HOSTNAME =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0)$/i;

/**
 * An address typed by the user or found by the discovery: `192.0.2.10`,
 * `arcam-st5.local`, `https://192.0.2.10:8443`.
 * @returns {{ hostname: string, scheme?: string, port?: number, key: string }}
 */
export function parseAddress(input) {
  const text = String(input ?? '').trim();
  const match = text.match(/^(?:(https?):\/\/)?([^/:?#@\s]+)(?::(\d{1,5}))?\/?$/i);
  if (!match || !HOSTNAME.test(match[2])) {
    throw new StreamSdkError('invalid', `invalid address "${text}"`);
  }
  const hostname = match[2].toLowerCase();
  if (LOOPBACK.test(hostname)) {
    throw new StreamSdkError('invalid', `"${text}" is the integration container itself`);
  }
  const scheme = match[1]?.toLowerCase();
  const port = match[3] ? Number(match[3]) : undefined;
  if (port !== undefined && (port < 1 || port > 65535)) {
    throw new StreamSdkError('invalid', `invalid port in "${text}"`);
  }
  const key = `${scheme ? `${scheme}://` : ''}${hostname}${port ? `:${port}` : ''}`;
  return { hostname, scheme, port, key };
}

/**
 * A typed StreamSDK value as a plain one. The API wraps values:
 * `[{"type":"i32_","i32_":45}]` → 45, `{"type":"powerTarget","powerTarget":{…}}`
 * → `{…}`, `[{"type":"playLogicData","playLogicData":{…}}]` → `{…}`; a full
 * answer (`{"value": …, "type": "value", "path": …}`, roles @all or another
 * firmware) is unwrapped first. A value without a type marker is kept.
 */
export function unwrap(data) {
  let value = Array.isArray(data) ? data[0] : data;
  if (
    value &&
    typeof value === 'object' &&
    'value' in value &&
    (value.type === 'value' || value.type === undefined)
  ) {
    value = value.value;
    if (Array.isArray(value)) {
      value = value[0];
    }
  }
  if (value && typeof value === 'object' && typeof value.type === 'string' && value.type in value) {
    return value[value.type];
  }
  return value ?? null;
}

const isConnectionError = (err) =>
  err instanceof StreamSdkError && (err.code === 'refused' || err.code === 'unreachable');

export class StreamSdkClient {
  /**
   * @param {string | object} address what parseAddress accepts, or its result
   * @param {object} [options]
   * @param {typeof httpRequest} [options.request] the transport (tests)
   * @param {number} [options.timeoutMs]
   */
  constructor(address, { request = httpRequest, timeoutMs = 5000 } = {}) {
    this.address = typeof address === 'string' ? parseAddress(address) : address;
    this.request = request;
    this.timeoutMs = timeoutMs;
    /** The scheme that answered; unknown until the first exchange. */
    this.scheme = this.address.scheme ?? null;
    this.queue = Promise.resolve();
  }

  get hostname() {
    return this.address.hostname;
  }

  /** The origin the device answers on (its default scheme until known). */
  get origin() {
    return this.#origin(this.scheme ?? 'https');
  }

  #origin(scheme) {
    const host = this.address.hostname.includes(':')
      ? `[${this.address.hostname}]`
      : this.address.hostname;
    return `${scheme}://${host}${this.address.port ? `:${this.address.port}` : ''}`;
  }

  /** One request at a time per device. */
  #serialized(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async #exchange(pathAndQuery, options) {
    if (this.scheme) {
      try {
        return await this.request(`${this.#origin(this.scheme)}${pathAndQuery}`, options);
      } catch (err) {
        // A scheme found (not typed by the user) is found again after a
        // connection failure: a streamer still starting, a transient reset.
        if (!this.address.scheme && isConnectionError(err)) {
          this.scheme = null;
        }
        throw err;
      }
    }
    try {
      const answer = await this.request(`${this.#origin('https')}${pathAndQuery}`, options);
      this.scheme = 'https';
      return answer;
    } catch (err) {
      // Nothing on 443 (or no TLS there): a StreamSDK firmware in plain HTTP.
      if (!isConnectionError(err)) {
        throw err;
      }
      const answer = await this.request(`${this.#origin('http')}${pathAndQuery}`, options);
      // Adopted on a real answer only (not a redirect to HTTPS, not an error page).
      if (answer.status >= 200 && answer.status < 300) {
        this.scheme = 'http';
      }
      return answer;
    }
  }

  async #call(pathAndQuery, options) {
    const answer = await this.#serialized(() =>
      this.#exchange(pathAndQuery, { timeoutMs: this.timeoutMs, ...options }),
    );
    const text = answer.body.toString('utf8');
    if (answer.status < 200 || answer.status >= 300) {
      throw new StreamSdkError(
        'http',
        `HTTP ${answer.status} ${text.slice(0, 120)}`.trim(),
        answer.status,
      );
    }
    if (text.trim() === '') {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new StreamSdkError('invalid', 'not a StreamSDK answer (invalid JSON)');
    }
  }

  /** The raw answer of getData. */
  getRaw(path, roles = 'value') {
    const query = new URLSearchParams({ path, roles, _nocache: '1' });
    return this.#call(`/api/getData?${query}`, { method: 'GET' });
  }

  /** The plain value of a node. */
  async get(path) {
    return unwrap(await this.getRaw(path));
  }

  /** A typed value written to a node (role "value"). */
  async set(path, type, value) {
    await this.#call('/api/setData', {
      method: 'POST',
      body: JSON.stringify({ path, role: 'value', value: { type, [type]: value } }),
    });
  }

  /** An action (role "activate"). */
  async activate(path, value = {}) {
    await this.#call('/api/setData', {
      method: 'POST',
      body: JSON.stringify({ path, role: 'activate', value }),
    });
  }

  /** A transport command: play, pause, stop, next, previous, seekTime... */
  control(control, extra = {}) {
    return this.activate(PATHS.CONTROL, { control, ...extra });
  }
}
