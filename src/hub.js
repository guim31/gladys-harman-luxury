// -----------------------------------------------------------------------------
// The hub: the streamers known to the integration, their polling, what is
// published to Gladys, and the orders sent to them.
//
// The StreamSDK pushes events through a long-poll queue, but the Harman
// models are only known through aioharmanluxury, which polls (every 10 s in
// Home Assistant): the container polls too, every 5 s while something plays,
// 15 s otherwise, 30 s in network standby, 60 s while unreachable — and twice
// right after an order, to show its effect. Only the streamers added to
// Gladys are polled.
// -----------------------------------------------------------------------------

import { MUSIC_PLAYBACK_STATE, createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { DEVICE_TYPE, FEATURES, buildDevice, featureKeyOf, idOf, paramOf } from './devices.js';
import { Discovery } from './discovery.js';
import { ERRORS, textsOf } from './i18n.js';
import { createIssueLog } from './issues.js';
import { PATHS, parseAddress } from './streamsdk/client.js';
import { StreamSdkError } from './streamsdk/http.js';
import {
  PLAYBACK,
  PLAY_MODES,
  Streamer,
  controlAllowed,
  playModeAllowed,
  playModeOf,
} from './streamsdk/state.js';

const logger = createLogger({ name: 'harman-luxury' });

export const TIMINGS = {
  tick: 1000,
  playing: 5000,
  idle: 15000,
  standby: 30000,
  lost: 60000,
  // right after an order, to show its effect
  soon: 700,
  followUp: 2000,
  info: 10 * 60 * 1000,
  rediscover: 5 * 60 * 1000,
  heartbeat: 6 * 60 * 60 * 1000,
};

// Failed polls in a row before a streamer is said lost.
const LOST_AFTER = 2;

export const WIDGET_KEY = 'player';
export const SCENE_TRIGGER_KEYS = ['track_changed', 'source_changed'];

/** The longest volume fade a scene can ask (its timeout is 120 s, requests and the first reading included). */
export const MAX_FADE_SECONDS = 90;

const STATES = {
  [PLAYBACK.PLAYING]: MUSIC_PLAYBACK_STATE.PLAYING,
  [PLAYBACK.LOADING]: MUSIC_PLAYBACK_STATE.BUFFERING,
  [PLAYBACK.PAUSED]: MUSIC_PLAYBACK_STATE.PAUSED,
  [PLAYBACK.STOPPED]: MUSIC_PLAYBACK_STATE.IDLE,
};

const isActive = (snapshot) =>
  snapshot?.online &&
  (snapshot.playback === PLAYBACK.PLAYING || snapshot.playback === PLAYBACK.LOADING);

/** A binary state written (0/1, booleans); throws a user message otherwise. */
function binary(value, texts) {
  if (value === true || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 0 || value === '0') {
    return false;
  }
  throw new Error(texts.invalidValue);
}

/** A streamer known to the integration. */
class Player {
  constructor({ id, streamer }) {
    this.id = id;
    this.streamer = streamer;
    this.info = null;
    this.label = null;
    this.snapshot = null;
    this.lost = false;
    this.failures = 0;
    this.polling = null;
    this.polledAt = null;
    this.nextPollAt = 0;
    this.followUps = 0;
    this.fade = 0;
  }

  get client() {
    return this.streamer.client;
  }

  get address() {
    return this.client.address.key;
  }

  get volumeMax() {
    return this.info?.volumeMax ?? 99;
  }

  /** The device volume as a percentage (the Music box of Gladys is 0-100). */
  toPercent(volume) {
    return Math.max(0, Math.min(100, Math.round((volume * 100) / this.volumeMax)));
  }

  fromPercent(percent) {
    return Math.max(0, Math.min(this.volumeMax, Math.round((percent * this.volumeMax) / 100)));
  }
}

export class Hub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.request] HTTP transport (tests)
   * @param {boolean} [options.timers] run the polling timer (tests may drive it)
   * @param {object} [options.timings] overrides of TIMINGS
   * @param {() => number} [options.now]
   * @param {(ms: number) => Promise<void>} [options.wait]
   */
  constructor({ gladys, request, timers = true, timings = {}, now = () => Date.now(), wait }) {
    this.gladys = gladys;
    this.request = request;
    this.timers = timers;
    this.timings = { ...TIMINGS, ...timings };
    this.now = now;
    this.wait = wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.config = normalizeConfig();
    /** @type {Map<string, Player>} by platform id */
    this.players = new Map();
    this.discovery = new Discovery({ gladys, request, now });
    this.issues = createIssueLog(logger);
    this.timer = null;
    this.stopped = true;
    this.discovering = null;
    this.lastDiscoveryAt = null;
    this.lastSummary = null;
  }

  get texts() {
    return textsOf(ERRORS, this.config.language);
  }

  setConfig(raw) {
    this.config = normalizeConfig(raw);
    return this.config;
  }

  // --- Streamers and devices ---------------------------------------------------

  /** The devices the user added to Gladys, by platform id. */
  createdDevices() {
    const devices = new Map();
    for (const device of this.gladys.devices ?? []) {
      const id = idOf(this.gladys, device.external_id);
      if (id) {
        devices.set(id, device);
      }
    }
    return devices;
  }

  /** Know every added streamer, at the address Gladys keeps for it. */
  syncCreated(extra = []) {
    const devices = this.createdDevices();
    for (const device of extra) {
      const id = idOf(this.gladys, device?.external_id);
      if (id) {
        devices.set(id, device);
      }
    }
    for (const [id, device] of devices) {
      const known = this.players.get(id);
      if (known) {
        known.label = device.name;
        continue;
      }
      try {
        const address = parseAddress(paramOf(device, 'IP_ADDRESS'));
        const player = new Player({
          id,
          streamer: new Streamer(address, { request: this.request }),
        });
        player.label = device.name;
        this.players.set(id, player);
      } catch {
        logger.debug(`${device.name}: no usable address yet, waiting for the discovery`);
      }
    }
    return devices;
  }

  /** The player behind a device (or feature) external id; throws a user message. */
  playerOf(externalId) {
    const player = this.players.get(idOf(this.gladys, externalId));
    if (!player) {
      throw new Error(this.texts.unknownDevice);
    }
    return player;
  }

  /** Whether a host name is the address of a known streamer (its artwork). */
  isPlayerHost(host) {
    return [...this.players.values()].some((player) => player.client.hostname === host);
  }

  /** The name given in Gladys, else the one of the device. */
  nameOf(player) {
    return player.label ?? player.info?.name ?? player.address;
  }

  // --- Discovery ----------------------------------------------------------------

  /** Find the streamers, adopt them, publish the Discovery list. One run at a time. */
  discover() {
    if (!this.discovering) {
      this.discovering = this.#discover().finally(() => {
        this.discovering = null;
      });
    }
    return this.discovering;
  }

  async #discover() {
    this.lastDiscoveryAt = this.now();
    const addresses = [...this.config.hosts];
    // A known streamer is asked through its own client: one request at a
    // time per device, polls included.
    const streamers = new Map();
    for (const player of this.players.values()) {
      addresses.push(player.client.address);
      streamers.set(player.address, player.streamer);
    }
    const result = await this.discovery.run({ addresses, streamers });
    if (result.mdns === 'unavailable' && result.ssdp === 'unavailable') {
      this.issues.fail(
        'scan',
        'Automatic discovery through Gladys is unavailable: only the configured addresses are asked',
      );
    } else {
      this.issues.ok('scan', 'Automatic discovery through Gladys works again');
    }
    for (const [id, { streamer, info }] of result.found) {
      let player = this.players.get(id);
      if (!player) {
        player = new Player({ id, streamer });
        this.players.set(id, player);
      } else if (player.address !== streamer.client.address.key) {
        logger.info(`${info.name}: now at ${streamer.client.address.key}`);
        player.streamer = streamer;
      }
      player.info = info;
      player.infoAt = this.now();
    }
    await this.publishDiscovered();
    const summary = [...this.players.values()]
      .filter((player) => player.info)
      .map((player) => `${player.info.name} (${player.info.model})`)
      .sort()
      .join(', ');
    if (summary !== this.lastSummary) {
      this.lastSummary = summary;
      logger.info(summary ? `Streamers found: ${summary}` : 'No StreamSDK streamer found');
    }
    return result;
  }

  /** The Discover tab: every streamer read at least once. */
  async publishDiscovered() {
    const devices = [...this.players.values()]
      .filter((player) => player.info)
      .map((player) =>
        buildDevice(this.gladys, { ...player.info, address: player.address }, this.config),
      );
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.issues.ok('discovered', 'Gladys accepts the discovered streamers again');
    } catch (err) {
      this.issues.fail('discovered', `Gladys refused the discovered streamers (${err.message})`);
    }
    return devices;
  }

  // --- Polling ------------------------------------------------------------------

  async start() {
    this.stopped = false;
    this.syncCreated();
    this.schedule();
    try {
      await this.discover();
    } catch (err) {
      logger.warn(`Discovery failed (${err.message})`);
    }
    await this.pollDue({ force: true });
  }

  stop() {
    this.stopped = true;
    for (const player of this.players.values()) {
      player.fade += 1; // a fade in progress ends
    }
    clearTimeout(this.timer);
    this.timer = null;
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.timers || this.stopped) {
      return;
    }
    this.timer = setTimeout(async () => {
      this.timer = null;
      try {
        await this.pollDue();
      } catch (err) {
        logger.error(`Polling cycle failed (${err.message})`);
      } finally {
        this.schedule();
      }
    }, this.timings.tick);
  }

  /** Poll the added streamers whose time has come (all of them when forced). */
  async pollDue({ force = false } = {}) {
    if (this.gladys.connected === false) {
      logger.debug('Gladys unreachable: polling skipped');
      return;
    }
    const devices = this.syncCreated();
    const now = this.now();
    const due = [...devices.keys()]
      .map((id) => this.players.get(id))
      .filter((player) => player && !player.polling && (force || now >= player.nextPollAt));
    await Promise.all(due.map((player) => this.pollPlayer(player)));
    // An added streamer the network lost (DHCP): look for it again, now and then.
    const missing = [...devices.keys()].some((id) => {
      const player = this.players.get(id);
      return !player || player.lost;
    });
    if (
      missing &&
      !this.discovering &&
      (this.lastDiscoveryAt === null || now - this.lastDiscoveryAt >= this.timings.rediscover)
    ) {
      this.discover().catch((err) => logger.debug(`Background discovery failed (${err.message})`));
    }
  }

  /** The core's onPoll (fallback): poll unless the timer just did. */
  async pollFromCore(device) {
    const player = this.players.get(idOf(this.gladys, device.external_id));
    if (!player || player.polling) {
      return;
    }
    const since = this.now() - (player.polledAt ?? -Infinity);
    if (since < this.cadence(player) / 2) {
      logger.debug(`${this.nameOf(player)}: polled ${since} ms ago, core poll skipped`);
      return;
    }
    await this.pollPlayer(player);
  }

  /** How long until the next poll of a streamer. */
  cadence(player) {
    if (player.followUps > 0) {
      return this.timings.followUp;
    }
    if (player.lost) {
      return this.timings.lost;
    }
    if (player.snapshot && !player.snapshot.online) {
      return this.timings.standby;
    }
    return isActive(player.snapshot) ? this.timings.playing : this.timings.idle;
  }

  /** Poll one streamer now, publish what changed. Never throws. */
  pollPlayer(player) {
    if (!player.polling) {
      player.polling = this.#poll(player).finally(() => {
        player.polling = null;
      });
    }
    return player.polling;
  }

  async #poll(player) {
    const now = this.now();
    player.polledAt = now;
    const previous = player.snapshot;
    try {
      if (!player.info || player.lost || now - (player.infoAt ?? -Infinity) >= this.timings.info) {
        player.info = await player.streamer.readInfo();
        player.infoAt = now;
      }
      player.snapshot = await player.streamer.readState();
      if (player.lost) {
        logger.info(`${this.nameOf(player)}: reachable again`);
      }
      player.failures = 0;
      player.lost = false;
    } catch (err) {
      player.failures += 1;
      if (player.failures === LOST_AFTER) {
        player.lost = true;
        logger.info(`${this.nameOf(player)}: unreachable at ${player.address} (${err.message})`);
        // Nothing plays any more as far as Gladys can tell.
        await this.publishStates(player);
        this.#refreshWidget();
      } else {
        logger.debug(`${this.nameOf(player)}: poll failed (${err.message})`);
      }
      player.nextPollAt = this.now() + this.cadence(player);
      return;
    }
    if (previous?.online !== player.snapshot.online && previous) {
      logger.info(
        `${this.nameOf(player)}: ${player.snapshot.online ? 'on' : `in ${player.snapshot.power}`}`,
      );
    }
    const following = player.followUps > 0;
    if (following) {
      player.followUps -= 1;
      // After an order, the whole state again, even unchanged: the dashboard
      // shows the order's effect until a state confirms or contradicts it.
      this.gladys.forgetPublishedStates(this.gladys.externalIds(DEVICE_TYPE, player.id).device);
    }
    await this.publishStates(player);
    this.#fireTriggers(player);
    if (this.#shown(previous) !== this.#shown(player.snapshot)) {
      this.#refreshWidget();
    }
    player.nextPollAt = this.now() + this.cadence(player);
  }

  /** Poll again shortly, to show the effect of an order. */
  pollSoon(player) {
    player.followUps = 2;
    player.nextPollAt = this.now() + this.timings.soon;
  }

  /**
   * What publishNowPlaying gets. In standby, unreachable or stopped, nothing
   * is loaded: the texts are emptied explicitly. A live stream has no
   * duration; its position is the time since it started (`elapsed`): a 0
   * published while playing would be republished at every reading, the SDK
   * extrapolating it without a duration to stop at.
   */
  nowPlayingOf(player, elapsed = 0) {
    const snapshot = player.snapshot;
    const nowPlaying = {
      playback_state: MUSIC_PLAYBACK_STATE.IDLE,
      title: '',
      artist: '',
      album: '',
      artwork_url: null,
      duration: 0,
      position: 0,
    };
    if (snapshot && snapshot.volume !== null) {
      nowPlaying.volume = player.toPercent(snapshot.volume);
      nowPlaying.mute = snapshot.muted;
    }
    if (!snapshot || player.lost || !snapshot.online) {
      return nowPlaying;
    }
    const mode = PLAY_MODES[snapshot.playMode] ?? PLAY_MODES.normal;
    const loaded = snapshot.playback !== PLAYBACK.STOPPED;
    // The position: the device's for a track (absent when it gives none:
    // unchanged), the time it has played for a live stream, 0 while it loads
    // (the SDK extrapolates in PLAYING only).
    let position = 0;
    if (loaded && snapshot.duration > 0) {
      position =
        snapshot.position === null ? undefined : Math.min(snapshot.position, snapshot.duration);
    } else if (snapshot.playback === PLAYBACK.PLAYING) {
      position = elapsed;
    }
    const result = {
      ...nowPlaying,
      playback_state: STATES[snapshot.playback] ?? MUSIC_PLAYBACK_STATE.IDLE,
      title: loaded ? snapshot.title : '',
      artist: loaded ? snapshot.artist : '',
      album: loaded ? snapshot.album : '',
      artwork_url: loaded ? snapshot.artworkUrl : null,
      duration: loaded ? snapshot.duration : 0,
      position,
      shuffle: mode.shuffle,
      repeat: mode.repeat,
    };
    if (position === undefined) {
      delete result.position;
    }
    return result;
  }

  async publishStates(player) {
    if (!this.createdDevices().has(player.id)) {
      return;
    }
    const ids = this.gladys.externalIds(DEVICE_TYPE, player.id);
    const snapshot = player.snapshot;
    const track = snapshot ? [snapshot.service, snapshot.title, snapshot.artist].join('|') : '';
    if (player.track !== track) {
      // The real clock: the one the SDK extrapolates the position with.
      player.track = track;
      player.trackStart = Date.now();
    }
    // publishNowPlaying has no heartbeat: everything again every 6 hours.
    if (player.forgottenAt === undefined) {
      player.forgottenAt = this.now();
    } else if (this.now() - player.forgottenAt >= this.timings.heartbeat) {
      player.forgottenAt = this.now();
      this.gladys.forgetPublishedStates(ids.device);
    }
    try {
      const elapsed = Math.max(0, Math.floor((Date.now() - player.trackStart) / 1000));
      const { count: music } = await this.gladys.publishNowPlaying(
        ids.device,
        this.nowPlayingOf(player, elapsed),
      );
      const states = [];
      if (snapshot && !player.lost) {
        states.push({
          device_feature_external_id: ids.feature(FEATURES.POWER),
          state: snapshot.online ? 1 : 0,
        });
        if (snapshot.online && snapshot.service) {
          states.push({
            device_feature_external_id: ids.feature(FEATURES.SERVICE),
            text: snapshot.service,
          });
        }
      }
      const { count } =
        states.length > 0
          ? await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeat })
          : { count: 0 };
      if (music + count > 0) {
        logger.debug(`${this.nameOf(player)}: ${music + count} state(s) published`);
      }
      this.issues.ok('states', 'Gladys accepts the states again');
    } catch (err) {
      this.issues.fail('states', `Gladys refused the states (${err.message})`);
    }
  }

  // --- Scene triggers and widget ----------------------------------------------------

  #fireTriggers(player) {
    const snapshot = player.snapshot;
    if (!snapshot?.online || !this.createdDevices().has(player.id)) {
      return;
    }
    const device = this.gladys.externalIds(DEVICE_TYPE, player.id).device;
    const publish = (key, data) =>
      this.gladys
        .publishSceneEvent(key, { device, player: this.nameOf(player), ...data })
        .catch((err) => logger.warn(`Scene trigger ${key} refused (${err.message})`));

    // A new track: one event per title, the first one seen after a start only
    // remembered (it is not new).
    if (isActive(snapshot) && snapshot.title) {
      const key = `${snapshot.title}|${snapshot.artist}`;
      if (player.lastTrack !== undefined && player.lastTrack !== key) {
        publish('track_changed', {
          title: snapshot.title,
          artist: snapshot.artist,
          album: snapshot.album,
          source: snapshot.service,
        });
      }
      player.lastTrack = key;
    }

    // Another source: Spotify after AirPlay, the radio after Spotify...
    // The first source seen after a start is only remembered.
    if (!snapshot.service) {
      // nothing plays: the source did not change
    } else if (player.lastService === undefined) {
      player.lastService = snapshot.service;
    } else if (snapshot.service !== player.lastService) {
      publish('source_changed', {
        source: snapshot.service,
        previous_source: player.lastService,
      });
      player.lastService = snapshot.service;
    }
  }

  #shown(snapshot) {
    return snapshot
      ? [
          snapshot.online,
          snapshot.playback,
          snapshot.title,
          snapshot.artist,
          snapshot.service,
          snapshot.muted,
        ].join('|')
      : '';
  }

  #refreshWidget() {
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh not requested (${err.message})`);
    }
  }

  // --- Orders ---------------------------------------------------------------------

  /** A user message for a failed order. */
  explain(err, player) {
    if (!(err instanceof StreamSdkError)) {
      return err;
    }
    const name = this.nameOf(player);
    return new Error(
      err.code === 'http' || err.code === 'invalid'
        ? this.texts.refused(name)
        : this.texts.unreachable(name),
    );
  }

  /**
   * Run an order: one info line, a user message on failure, a quick poll after.
   * @param {Player} player
   * @param {string} what for the log line
   * @param {() => Promise<unknown>} order
   */
  async order(player, what, order) {
    logger.info(`${this.nameOf(player)}: ${what}`);
    try {
      await order();
    } catch (err) {
      logger.warn(`${this.nameOf(player)}: ${what} failed (${err.message})`);
      throw this.explain(err, player);
    }
    this.pollSoon(player);
  }

  /** The current snapshot, read now when there is none yet; throws in standby. */
  async onlineSnapshot(player) {
    if (!player.snapshot || player.lost) {
      await this.pollPlayer(player);
    }
    if (!player.snapshot || player.lost) {
      throw new Error(this.texts.unreachable(this.nameOf(player)));
    }
    if (!player.snapshot.online) {
      throw new Error(this.texts.standby(this.nameOf(player)));
    }
    return player.snapshot;
  }

  /** The core's commands on the features (onSetValue). Resolves nothing. */
  async setValue(device, feature, value) {
    const player = this.playerOf(device.external_id);
    switch (featureKeyOf(feature.external_id)) {
      case FEATURES.POWER:
        return this.setPower(player, binary(value, this.texts));
      case FEATURES.PLAYBACK_STATE:
        return this.setPlaybackState(player, value);
      case FEATURES.PLAY:
        return this.transport(player, 'play');
      case FEATURES.PAUSE:
        return this.transport(player, 'pause');
      case FEATURES.PREVIOUS:
        return this.transport(player, 'previous');
      case FEATURES.NEXT:
        return this.transport(player, 'next');
      case FEATURES.VOLUME:
        return this.setVolume(player, value);
      case FEATURES.MUTE:
        return this.setMute(player, binary(value, this.texts));
      case FEATURES.POSITION:
        return this.seek(player, value);
      case FEATURES.SHUFFLE:
        return this.setPlayMode(player, { shuffle: binary(value, this.texts) });
      case FEATURES.REPEAT: {
        const repeat = Number(value);
        if (![0, 1, 2].includes(repeat)) {
          throw new Error(this.texts.invalidValue);
        }
        return this.setPlayMode(player, { repeat });
      }
      default:
        throw new Error(this.texts.invalidValue);
    }
  }

  /** On or network standby. Not every firmware accepts it (aioharmanluxury). */
  async setPower(player, on) {
    const name = this.nameOf(player);
    logger.info(`${name}: ${on ? 'turn on' : 'standby'}`);
    try {
      await player.client.activate(on ? PATHS.GO_ONLINE : PATHS.GO_STANDBY);
    } catch (err) {
      logger.warn(`${name}: ${on ? 'turn on' : 'standby'} failed (${err.message})`);
      if (err instanceof StreamSdkError && err.code === 'http') {
        throw new Error(this.texts.powerRefused(name), { cause: err });
      }
      throw this.explain(err, player);
    }
    this.pollSoon(player);
  }

  /** playback_state written: 0 pause, 1 play, 2 stop. */
  setPlaybackState(player, value) {
    const state = Number(value);
    const control =
      state === MUSIC_PLAYBACK_STATE.PAUSED
        ? 'pause'
        : state === MUSIC_PLAYBACK_STATE.PLAYING
          ? 'play'
          : state === MUSIC_PLAYBACK_STATE.IDLE
            ? 'stop'
            : null;
    if (!control) {
      throw new Error(this.texts.invalidValue);
    }
    return this.transport(player, control);
  }

  /**
   * play, pause, stop, next, previous, the way the StreamSDK web client does
   * (recorded on a Hegel, ha-hegel-connect): stop is always offered; a live
   * radio without pause stops; a paused stream resumes by "pause" again (a
   * toggle: a bare "play" without a track empties the session), Spotify
   * Connect by its own resume action; an order already satisfied does
   * nothing. The rest only when the source allows it (`controls`).
   */
  async transport(player, control) {
    const snapshot = await this.onlineSnapshot(player);
    const { controls, playback, service } = snapshot;
    const name = this.nameOf(player);
    // The snapshot follows the order at once (the next poll confirms): a
    // second order right after the first one sees its effect.
    const send = async (what, run, next) => {
      await this.order(player, what, run);
      if (next && player.snapshot === snapshot) {
        player.snapshot = { ...snapshot, playback: next };
        // The next poll compares with this snapshot and sees no change: the
        // widget is asked to show the new state now.
        this.#refreshWidget();
      }
    };
    const active = playback === PLAYBACK.PLAYING || playback === PLAYBACK.LOADING;
    switch (control) {
      case 'stop':
        if (playback === PLAYBACK.STOPPED) {
          return;
        }
        return send('stop', () => player.client.control('stop'), PLAYBACK.STOPPED);
      case 'pause':
        if (!active) {
          return;
        }
        if (controlAllowed(controls, 'pause')) {
          return send('pause', () => player.client.control('pause'), PLAYBACK.PAUSED);
        }
        if (snapshot.radio) {
          return send('stop (live stream)', () => player.client.control('stop'), PLAYBACK.STOPPED);
        }
        break;
      case 'play':
        if (active) {
          return;
        }
        if (/^spotify$/i.test(service) && !controlAllowed(controls, 'play')) {
          return send(
            'resume Spotify',
            () => player.client.activate(PATHS.SPOTIFY_RESUME),
            PLAYBACK.PLAYING,
          );
        }
        if (controlAllowed(controls, 'play')) {
          return send('play', () => player.client.control('play'), PLAYBACK.PLAYING);
        }
        if (playback === PLAYBACK.PAUSED && controlAllowed(controls, 'pause')) {
          return send('resume', () => player.client.control('pause'), PLAYBACK.PLAYING);
        }
        if (playback === PLAYBACK.STOPPED) {
          throw new Error(this.texts.nothingToResume(name));
        }
        break;
      default:
        if (controlAllowed(controls, control === 'next' ? 'next_' : control)) {
          return send(control, () => player.client.control(control));
        }
    }
    throw new Error(this.texts.notAllowed(name, service));
  }

  /** Play or pause, whichever applies (widget). */
  async togglePlayback(player) {
    const snapshot = await this.onlineSnapshot(player);
    const active = snapshot.playback === PLAYBACK.PLAYING || snapshot.playback === PLAYBACK.LOADING;
    return this.transport(player, active ? 'pause' : 'play');
  }

  /** The volume in percent (0-100), converted to the device range. */
  async setVolume(player, value) {
    const percent = Number(value);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error(this.texts.invalidVolume);
    }
    await this.onlineSnapshot(player);
    player.fade += 1; // a volume set by hand ends a fade
    const volume = player.fromPercent(percent);
    await this.order(player, `volume ${Math.round(percent)} %`, () =>
      player.client.set(PATHS.VOLUME, 'i32_', volume),
    );
  }

  async setMute(player, muted) {
    await this.onlineSnapshot(player);
    await this.order(player, muted ? 'mute' : 'unmute', () =>
      player.client.set(PATHS.MUTE, 'bool_', muted),
    );
  }

  /** position written: a seek, in seconds, when the source allows it. */
  async seek(player, value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new Error(this.texts.invalidValue);
    }
    const snapshot = await this.onlineSnapshot(player);
    if (!controlAllowed(snapshot.controls, 'seekTime') || snapshot.duration <= 0) {
      throw new Error(this.texts.notAllowed(this.nameOf(player), snapshot.service));
    }
    const ms = Math.round(Math.min(seconds, snapshot.duration) * 1000);
    await this.order(player, `seek to ${Math.round(ms / 1000)} s`, () =>
      player.client.control('seekTime', { time: ms }),
    );
  }

  /** Shuffle or repeat changed, the other one kept. */
  async setPlayMode(player, change) {
    const snapshot = await this.onlineSnapshot(player);
    const current = PLAY_MODES[snapshot.playMode] ?? PLAY_MODES.normal;
    const mode = playModeOf(change.shuffle ?? current.shuffle, change.repeat ?? current.repeat);
    if (!playModeAllowed(snapshot.controls, mode)) {
      throw new Error(this.texts.notAllowed(this.nameOf(player), snapshot.service));
    }
    await this.order(player, `play mode ${mode}`, () =>
      player.client.control('changePlayMode', { playMode: mode }),
    );
  }

  /**
   * Bring the volume to `target` percent over `seconds`, one device step at a
   * time (two per second at most). Unmutes first when the target is not 0. A
   * newer fade, or a volume set by hand, stops this one.
   */
  async fadeVolume(player, target, seconds) {
    const percent = Number(target);
    const duration = Number(seconds ?? 0);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error(this.texts.invalidVolume);
    }
    if (!Number.isFinite(duration) || duration < 0 || duration > MAX_FADE_SECONDS) {
      throw new Error(this.texts.invalidValue);
    }
    // A fresh reading: the volume may have moved since the last poll.
    await this.pollPlayer(player);
    const snapshot = await this.onlineSnapshot(player);
    player.fade += 1;
    const token = player.fade;
    const name = this.nameOf(player);
    const from = snapshot.volume ?? 0;
    const to = player.fromPercent(percent);
    logger.info(`${name}: volume fade to ${Math.round(percent)} % over ${duration} s`);
    try {
      if (snapshot.muted && percent > 0) {
        await player.client.set(PATHS.MUTE, 'bool_', false);
      }
      const steps = Math.max(1, Math.min(Math.abs(to - from), Math.floor(duration * 2)));
      const interval = steps > 1 ? (duration * 1000) / steps : 0;
      const start = this.now();
      for (let step = 1; step <= steps; step += 1) {
        if (player.fade !== token) {
          logger.info(`${name}: volume fade interrupted`);
          return;
        }
        await player.client.set(
          PATHS.VOLUME,
          'i32_',
          Math.round(from + ((to - from) * step) / steps),
        );
        if (step < steps) {
          // An absolute schedule: the time each request takes is not added up.
          await this.wait(Math.max(0, start + step * interval - this.now()));
        }
      }
    } catch (err) {
      logger.warn(`${name}: volume fade failed (${err.message})`);
      throw this.explain(err, player);
    } finally {
      this.pollSoon(player);
    }
  }
}
