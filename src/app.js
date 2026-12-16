// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake
// Gladys) and returns the hub, so index.js stays a few lines and the tests
// drive the very same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { ACTIONS } from './actions.js';
import { idOf } from './devices.js';
import { Hub, WIDGET_KEY } from './hub.js';
import { createArtworkHandler } from './music.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'harman-luxury-app' });

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: request (HTTP transport), artworkRequest,
 *   timers, timings, now, wait
 */
export function registerHandlers(gladys, options = {}) {
  const hub = new Hub({
    gladys,
    request: options.request,
    timers: options.timers ?? true,
    timings: options.timings,
    now: options.now,
    wait: options.wait,
  });

  gladys.on('connected', async () => {
    hub.setConfig(gladys.config);
    await hub.start();
  });

  gladys.onConfigUpdated(async (config) => {
    const before = JSON.stringify(hub.config);
    hub.setConfig(config);
    if (JSON.stringify(hub.config) !== before) {
      logger.info('Configuration changed: searching the streamers again');
      await hub.discover();
      await hub.pollDue({ force: true });
    }
  });

  gladys.onScanRequest(async () => {
    await hub.discover();
  });

  // The devices are published with should_poll false (src/devices.js): the
  // container polls them itself. A core that polls anyway gets the fallback.
  gladys.onPoll((device) => hub.pollFromCore(device));

  gladys.onSetValue((device, feature, value) => hub.setValue(device, feature, value));

  // Gladys 5.3 Music widget: the artwork of what plays.
  gladys.onMusicGetArtwork(
    createArtworkHandler(gladys, {
      request: options.artworkRequest,
      trusted: (host) => hub.isPlayerHost(host),
    }),
  );

  // A streamer just added (or updated): Gladys dropped the states sent
  // before its features existed, and the SDK forgot them. Everything again.
  const added = async (device) => {
    hub.syncCreated([device]);
    const player = hub.players.get(idOf(gladys, device.external_id));
    if (player) {
      await hub.pollPlayer(player);
      await hub.publishStates(player);
    }
    refresh();
  };
  const refresh = () => {
    try {
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh not requested (${err.message})`);
    }
  };
  gladys.onDeviceCreated(added);
  gladys.onDeviceUpdated(added);
  gladys.onDeviceDeleted(() => refresh());

  for (const [key, run] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) => run(hub, fields ?? {}));
  }
  for (const [key, run] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => run(hub, fields ?? {}));
  }
  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(hub, request));
    gladys.onWidgetAction(key, (actionKey, params, context) =>
      widget.action(hub, actionKey, params, context ?? {}),
    );
  }

  return hub;
}
