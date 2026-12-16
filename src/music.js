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

import { BlockList, isIP } from 'node:net';
import { createLogger } from '@gladysassistant/integration-sdk';
import { MAX_ARTWORK_DOWNLOAD, prepareArtwork } from './artwork-resize.js';
import { httpRequest } from './streamsdk/http.js';

const logger = createLogger({ name: 'harman-luxury-music' });

const ARTWORK_TIMEOUT_MS = 8000;
const PREPARED_ARTWORKS = 20;
const REDIRECTS = 3;

// Private, link-local and carrier-grade NAT ranges (a Tailscale address is
// 100.64/10): a LAN host. Checked by BlockList, which also matches the
// IPv4-mapped IPv6 forms (`[::ffff:192.168.1.20]` is `[::ffff:c0a8:114]` once
// parsed by URL).
const LAN = new BlockList();
LAN.addSubnet('10.0.0.0', 8, 'ipv4');
LAN.addSubnet('172.16.0.0', 12, 'ipv4');
LAN.addSubnet('192.168.0.0', 16, 'ipv4');
LAN.addSubnet('169.254.0.0', 16, 'ipv4');
LAN.addSubnet('100.64.0.0', 10, 'ipv4');
LAN.addSubnet('fe80::', 10, 'ipv6');
LAN.addSubnet('fc00::', 7, 'ipv6');

// Loopback and unspecified: the container itself, never fetched.
const LOCAL = new BlockList();
LOCAL.addSubnet('127.0.0.0', 8, 'ipv4');
LOCAL.addSubnet('0.0.0.0', 8, 'ipv4');
LOCAL.addAddress('::1', 'ipv6');
LOCAL.addAddress('::', 'ipv6');

const bare = (hostname) => hostname.replace(/^\[|\]$/g, '').toLowerCase();

function inList(list, host) {
  const family = isIP(host);
  return family !== 0 && list.check(host, family === 4 ? 'ipv4' : 'ipv6');
}

/** A LAN host: its self-signed certificate is accepted (the address is the identity). */
export function isLanHost(hostname) {
  const host = bare(hostname);
  return isIP(host) ? inList(LAN, host) : host.endsWith('.local');
}

/** Loopback or unspecified: never fetched. */
export function isLocalHost(hostname) {
  const host = bare(hostname);
  return host === 'localhost' || host.endsWith('.localhost') || inList(LOCAL, host);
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
