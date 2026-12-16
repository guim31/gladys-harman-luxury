// -----------------------------------------------------------------------------
// The "Harman Luxury" dashboard widget (manifest `widgets`, key `player`,
// frozen): what a streamer plays, its source and state, its live volume, and
// up to four buttons — previous, play/pause, next (setting `show_transport`)
// and mute (setting `show_mute`); "Turn on" in network standby.
//
// Budget of the core: 8 components, 2 texts, 1 status, 4 buttons. Pre-localized
// from `language` (the core caches the content per language). The name shown
// is the one given in Gladys.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DEVICE_TYPE, FEATURES } from './devices.js';
import { WIDGET_TEXT, textsOf } from './i18n.js';
import { PLAYBACK } from './streamsdk/state.js';

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const PLAYBACK_COLORS = {
  [PLAYBACK.PLAYING]: WIDGET_COLORS.SUCCESS,
  [PLAYBACK.LOADING]: WIDGET_COLORS.INFO,
  [PLAYBACK.PAUSED]: WIDGET_COLORS.WARNING,
  [PLAYBACK.STOPPED]: WIDGET_COLORS.NEUTRAL,
};

/** A content with one text: nothing chosen, unknown streamer. */
const message = (text) => ({
  ttl_seconds: 60,
  components: [{ type: 'text', variant: 'body', text }],
});

/** A boolean setting, on unless set to false. */
const enabled = (value) => value !== false && value !== 'false';

/**
 * @param {import('./hub.js').Hub} hub
 * @param {{ device?: string, show_transport?: boolean, show_mute?: boolean }} settings
 * @param {string} language
 */
export function buildPlayerContent(hub, settings, language) {
  const texts = textsOf(WIDGET_TEXT, language);
  if (!settings?.device) {
    return message(texts.pick);
  }
  let player;
  try {
    player = hub.playerOf(settings.device);
  } catch {
    return message(texts.unknown);
  }
  if (!hub.createdDevices().has(player.id)) {
    return message(texts.unknown);
  }
  const ids = hub.gladys.externalIds(DEVICE_TYPE, player.id);
  const name = clip(hub.nameOf(player), 40);
  const snapshot = player.snapshot;
  if (!snapshot || player.lost) {
    return {
      ttl_seconds: 60,
      components: [
        { type: 'text', variant: 'heading', text: name },
        { type: 'text', variant: 'caption', text: texts.unreachable },
      ],
    };
  }
  if (!snapshot.online) {
    return {
      ttl_seconds: 60,
      components: [
        { type: 'text', variant: 'heading', text: name },
        { type: 'text', variant: 'caption', text: texts.standby },
        { type: 'button', label: texts.turnOn, icon: 'power', action: { key: 'power_on' } },
      ],
    };
  }

  const loaded = snapshot.playback !== PLAYBACK.STOPPED && snapshot.title;
  const playing = snapshot.playback === PLAYBACK.PLAYING;
  const details = [snapshot.artist, snapshot.album].filter(Boolean).join(' — ');
  const statusItems = [
    {
      label: texts.state,
      value: texts[snapshot.playback],
      color: PLAYBACK_COLORS[snapshot.playback],
    },
  ];
  if (snapshot.service) {
    statusItems.push({ label: texts.source, value: clip(snapshot.service, 40) });
  }
  const components = [
    { type: 'text', variant: 'heading', text: clip(loaded ? snapshot.title : texts.nothing, 40) },
    { type: 'text', variant: 'caption', text: clip((loaded && details) || name, 80) },
    { type: 'value', label: texts.volume, device_feature: ids.feature(FEATURES.VOLUME) },
    { type: 'status', items: statusItems },
  ];
  if (enabled(settings.show_transport)) {
    components.push(
      { type: 'button', label: texts.previous, icon: 'skip-back', action: { key: 'previous' } },
      playing
        ? { type: 'button', label: texts.pause, icon: 'pause', action: { key: 'toggle' } }
        : { type: 'button', label: texts.play, icon: 'play', action: { key: 'toggle' } },
      { type: 'button', label: texts.next, icon: 'skip-forward', action: { key: 'next' } },
    );
  }
  if (enabled(settings.show_mute)) {
    components.push(
      snapshot.muted
        ? { type: 'button', label: texts.unmute, icon: 'volume-2', action: { key: 'unmute' } }
        : { type: 'button', label: texts.mute, icon: 'volume-x', action: { key: 'mute' } },
    );
  }
  return { ttl_seconds: playing ? 15 : 60, components };
}

/** A button of the widget. Nothing is resolved: the widget reloads. */
export async function runPlayerAction(hub, actionKey, { settings }) {
  const player = hub.playerOf(settings?.device);
  switch (actionKey) {
    case 'previous':
      return void (await hub.transport(player, 'previous'));
    case 'next':
      return void (await hub.transport(player, 'next'));
    case 'toggle':
      return void (await hub.togglePlayback(player));
    case 'mute':
      return void (await hub.setMute(player, true));
    case 'unmute':
      return void (await hub.setMute(player, false));
    case 'power_on':
      return void (await hub.setPower(player, true));
    default:
      throw new Error(hub.texts.invalidValue);
  }
}

export const WIDGETS = {
  player: {
    get: (hub, { settings, language }) => buildPlayerContent(hub, settings, language),
    action: (hub, actionKey, params, context) => runPlayerAction(hub, actionKey, context),
  },
};
