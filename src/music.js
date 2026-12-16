// -----------------------------------------------------------------------------
// The artwork of what a streamer plays, for the Gladys 5.3 Music widget.
//
// The player data gives an image URL (`trackRoles.icon`): a streaming
// service CDN (Spotify 640 px, airable radio logos) or the streamer itself.
// The core accepts 300 KB and 4096 px at most and never resizes: a larger
// image is made smaller in pure JavaScript (src/artwork-resize.js, shared
// with the other players of the series). A streamer serves in self-signed
// HTTPS, like its API: accepted for LAN hosts only.
// -----------------------------------------------------------------------------

import { isIP } from 'node:net';
import { createLogger } from '@gladysassistant/integration-sdk';
import { MAX_ARTWORK_DOWNLOAD, prepareArtwork } from './artwork-resize.js';
import { httpRequest } from './streamsdk/http.js';

const logger = createLogger({ name: 'harman-luxury-music' });

const ARTWORK_TIMEOUT_MS = 8000;
const PREPARED_ARTWORKS = 20;
const REDIRECTS = 3;

/** A LAN host: its self-signed certificate is accepted (the address is the identity). */
export function isLanHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const family = isIP(host);
  if (family === 4) {
    return /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  }
  if (family === 6) {
    return /^(fe[89ab][0-9a-f]|f[cd][0-9a-f]{2}):/.test(host);
  }
  return host.endsWith('.local');
}

/** Loopback or unspecified: never fetched (the container itself). */
function isLocalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1?|::ffff:127\..*)$/.test(host);
}

/**
 * The bytes of an artwork URL: redirects followed, size and time bounded.
 * @param {string} url
 * @param {{ request?: Function, timeoutMs?: number, trusted?: (host: string) => boolean }} [options]
 *   trusted: a host whose self-signed certificate is accepted (a streamer's)
 */
export async function downloadArtwork(
  url,
  { request = httpRequest, timeoutMs = ARTWORK_TIMEOUT_MS, trusted = () => false } = {},
) {
  const deadline = Date.now() + timeoutMs;
  let current = url;
  let fromLan = true;
  for (let hop = 0; hop <= REDIRECTS; hop += 1) {
    const target = new URL(current);
    target.hash = '';
    if (!['http:', 'https:'].includes(target.protocol)) {
      throw new Error('not an http(s) URL');
    }
    if (isLocalHost(target.hostname)) {
      throw new Error('a local address');
    }
    const lan = isLanHost(target.hostname) || trusted(target.hostname);
    if (hop > 0 && lan && !fromLan) {
      // An Internet image that redirects into the LAN: not followed.
      throw new Error('redirected to the local network');
    }
    fromLan = lan;
    const answer = await request(target.href, {
      timeoutMs: Math.max(1000, deadline - Date.now()),
      maxBytes: MAX_ARTWORK_DOWNLOAD,
      insecure: lan,
    });
    if (answer.status >= 300 && answer.status < 400 && answer.location) {
      current = new URL(answer.location, target).href;
      continue;
    }
    if (answer.status < 200 || answer.status >= 300) {
      throw new Error(`HTTP ${answer.status}`);
    }
    return answer.body;
  }
  throw new Error('too many redirects');
}

/**
 * onMusicGetArtwork: the image of a key handed out by artworkKey, made small
 * enough for the core when it is not.
 * @param {object} gladys
 * @param {{ request?: Function, trusted?: (host: string) => boolean }} [options]
 */
export function createArtworkHandler(gladys, { request, trusted } = {}) {
  const prepared = new Map();
  return async (key) => {
    const known = prepared.get(key);
    if (known) {
      return known;
    }
    const url = gladys.artworkUrls?.get(key);
    if (!url) {
      throw new Error(`Unknown artwork ${key}`);
    }
    let base64;
    try {
      base64 = (await prepareArtwork(await downloadArtwork(url, { request, trusted }))).toString(
        'base64',
      );
    } catch (err) {
      logger.debug(`Artwork ${key} not served (${err.message})`);
      throw new Error(`Artwork not available: ${err.message}`, { cause: err });
    }
    prepared.set(key, base64);
    while (prepared.size > PREPARED_ARTWORKS) {
      prepared.delete(prepared.keys().next().value);
    }
    return base64;
  };
}
