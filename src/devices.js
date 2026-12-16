// -----------------------------------------------------------------------------
// The Gladys device of a Harman Luxury streamer.
//
// The playback features follow the `music` category of Gladys 5.3
// (capabilities/music.md): its Music widget reads the playback state
// (writable: 0 pause, 1 play, 2 stop), title, artist, album, artwork,
// duration, position (writable: seek), shuffle, repeat, mute and volume.
// The feature keys ARE the music types: publishNowPlaying finds them by its
// default `${device}:${type}` ids. Next to them: on / network standby
// (switch), the four transport buttons scenes like, and the source in use
// (Spotify, AirPlay, internet radio...: text).
//
// Published with `should_poll: false`: the container polls the streamers
// itself, faster while they play (src/hub.js); the core scheduler only knows
// fixed paces and does not poll reliably (GladysAssistant/Gladys#3198).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { NAMES, textsOf } from './i18n.js';

/** The device type in the external ids: `ext:<selector>:streamer:<serial>`. */
export const DEVICE_TYPE = 'streamer';

// Feature keys: part of the external ids, frozen once published.
export const FEATURES = {
  POWER: 'power',
  PLAYBACK_STATE: 'playback_state',
  PLAY: 'play',
  PAUSE: 'pause',
  PREVIOUS: 'previous',
  NEXT: 'next',
  VOLUME: 'volume',
  MUTE: 'mute',
  TITLE: 'title',
  ARTIST: 'artist',
  ALBUM: 'album',
  ARTWORK: 'artwork',
  DURATION: 'duration',
  POSITION: 'position',
  SHUFFLE: 'shuffle',
  REPEAT: 'repeat',
  SERVICE: 'service',
};

const { MUSIC, SWITCH, TEXT } = DEVICE_FEATURE_CATEGORIES;
const TYPES = DEVICE_FEATURE_TYPES;
// Bound of the duration and the position (24 h: a long mix, an audiobook).
const LONG = 24 * 60 * 60;
const { SECONDS } = DEVICE_FEATURE_UNITS;

// key → [category, type, read_only, min, max, has_feedback, unit]
const DEFINITIONS = {
  [FEATURES.POWER]: [SWITCH, TYPES.SWITCH.BINARY, false, 0, 1, true],
  [FEATURES.PLAYBACK_STATE]: [MUSIC, TYPES.MUSIC.PLAYBACK_STATE, false, 0, 2, true],
  [FEATURES.PLAY]: [MUSIC, TYPES.MUSIC.PLAY, false, 0, 1, false],
  [FEATURES.PAUSE]: [MUSIC, TYPES.MUSIC.PAUSE, false, 0, 1, false],
  [FEATURES.PREVIOUS]: [MUSIC, TYPES.MUSIC.PREVIOUS, false, 0, 1, false],
  [FEATURES.NEXT]: [MUSIC, TYPES.MUSIC.NEXT, false, 0, 1, false],
  [FEATURES.VOLUME]: [MUSIC, TYPES.MUSIC.VOLUME, false, 0, 100, true],
  [FEATURES.MUTE]: [MUSIC, TYPES.MUSIC.MUTE, false, 0, 1, true],
  [FEATURES.TITLE]: [MUSIC, TYPES.MUSIC.TITLE, true, 0, 0, false],
  [FEATURES.ARTIST]: [MUSIC, TYPES.MUSIC.ARTIST, true, 0, 0, false],
  [FEATURES.ALBUM]: [MUSIC, TYPES.MUSIC.ALBUM, true, 0, 0, false],
  [FEATURES.ARTWORK]: [MUSIC, TYPES.MUSIC.ARTWORK, true, 0, 0, false],
  [FEATURES.DURATION]: [MUSIC, TYPES.MUSIC.DURATION, true, 0, LONG, false, SECONDS],
  [FEATURES.POSITION]: [MUSIC, TYPES.MUSIC.POSITION, false, 0, LONG, true, SECONDS],
  [FEATURES.SHUFFLE]: [MUSIC, TYPES.MUSIC.SHUFFLE, false, 0, 1, true],
  [FEATURES.REPEAT]: [MUSIC, TYPES.MUSIC.REPEAT, false, 0, 2, true],
  [FEATURES.SERVICE]: [TEXT, TYPES.TEXT.TEXT, true, 0, 0, false],
};

/**
 * The discovery payload of a streamer.
 * @param {object} gladys GladysIntegration
 * @param {object} info Streamer.readInfo() plus `address`
 * @param {{ language: string }} config
 */
export function buildDevice(gladys, info, config) {
  const ids = gladys.externalIds(DEVICE_TYPE, info.id);
  const names = textsOf(NAMES, config.language);
  const params = [
    { name: 'IP_ADDRESS', value: info.address },
    { name: 'MANUFACTURER', value: info.manufacturer },
    { name: 'MODEL', value: info.model },
  ];
  if (info.firmware) {
    params.push({ name: 'FIRMWARE', value: info.firmware });
  }
  return {
    name: info.name,
    external_id: ids.device,
    should_poll: false,
    params,
    features: Object.values(FEATURES).map((key) => {
      const [category, type, readOnly, min, max, hasFeedback, unit] = DEFINITIONS[key];
      const feature = {
        name: names[key],
        external_id: ids.feature(key),
        category,
        type,
        read_only: readOnly,
        has_feedback: hasFeedback,
        keep_history: key === FEATURES.POWER,
        min,
        max,
      };
      if (unit) {
        feature.unit = unit;
      }
      return feature;
    }),
  };
}

/** The platform id of one of our external ids (device or feature), else null. */
export function idOf(gladys, externalId) {
  const prefix = gladys.externalId(`${DEVICE_TYPE}:`);
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  return externalId.slice(prefix.length).split(':')[0] || null;
}

/** The feature key of one of our feature external ids, else null. */
export function featureKeyOf(externalId) {
  const key = String(externalId ?? '')
    .split(':')
    .pop();
  return Object.values(FEATURES).includes(key) ? key : null;
}

/** The value of a device param, null when absent. */
export function paramOf(device, name) {
  return (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
}
