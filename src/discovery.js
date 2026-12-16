// -----------------------------------------------------------------------------
// Finding the streamers.
//
// The container sits on a Docker bridge: mDNS and SSDP never reach it. The
// core scans for it (mediated discovery, manifest `network_discovery`):
//   - SSDP `urn:schemas-upnp-org:device:MediaRenderer:1`, the matcher of the
//     Home Assistant integration (its manufacturer is "Harman Luxury Audio");
//     TVs, amplifiers and other renderers answer too, so each answer is asked
//     its StreamSDK serial number, and only the streamers that answer count;
//   - mDNS `_sues800device._tcp`, the StreamUnlimited service whose "uuid" a
//     Hegel announces (not verified on a Harman model: SSDP is the main way).
// The addresses of the configuration and those of the streamers already
// added are asked too. One scan at a time per integration (core rule).
// -----------------------------------------------------------------------------

import { Streamer } from './streamsdk/state.js';

export const SCAN_TIMEOUT_SECONDS = 5;
const PROBE_TIMEOUT_MS = 2500;
const CONCURRENCY = 6;
// An SSDP renderer that is not a streamer is not asked again before.
const NOT_STREAMER_TTL_MS = 30 * 60 * 1000;

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Run `task` on every item, `limit` at a time. */
async function eachLimited(items, limit, task) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length > 0) {
      await task(queue.shift());
    }
  });
  await Promise.all(workers);
}

export class Discovery {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration
   * @param {Function} [options.request] HTTP transport (tests)
   * @param {() => number} [options.now]
   */
  constructor({ gladys, request, now = () => Date.now() }) {
    this.gladys = gladys;
    this.request = request;
    this.now = now;
    /** address → when it was found not to be a streamer. */
    this.notStreamer = new Map();
  }

  /** A mediated scan; 'unavailable' when the core cannot (older core, refused). */
  async scan(type) {
    try {
      const results = await this.gladys.scanNetwork(type, { timeoutSeconds: SCAN_TIMEOUT_SECONDS });
      return { status: 'ok', results: Array.isArray(results) ? results : [] };
    } catch (err) {
      return { status: 'unavailable', results: [], error: err.message };
    }
  }

  /**
   * Ask one address who it is.
   * @returns {Promise<{ streamer: Streamer, info: object }>}
   */
  async probe(address, known = null) {
    if (known) {
      // A streamer already known: its own client (one request at a time).
      return { streamer: known, info: await known.readInfo() };
    }
    const streamer = new Streamer(address, { request: this.request, timeoutMs: PROBE_TIMEOUT_MS });
    const info = await streamer.readInfo();
    // The probe timeout is short; the streamer's own requests get the default.
    streamer.client.timeoutMs = 5000;
    return { streamer, info };
  }

  /**
   * @param {object} options
   * @param {object[]} options.addresses parsed addresses always asked
   * @param {Map<string, Streamer>} [options.streamers] known streamers by address key
   * @returns {Promise<{ found: Map<string, { streamer, info, origin }>, mdns: string,
   *   ssdp: string, failed: Map<string, { origin, reason }> }>} found by platform id
   */
  async run({ addresses = [], streamers = new Map() }) {
    const candidates = new Map();
    const add = (address, origin) => {
      const key = typeof address === 'string' ? address : address.key;
      if (!candidates.has(key)) {
        candidates.set(key, { address, origin });
      }
    };
    for (const address of addresses) {
      add(address, 'config');
    }
    const ssdp = await this.scan('ssdp');
    for (const entry of ssdp.results) {
      if (IPV4.test(entry?.source_ip ?? '')) {
        add(entry.source_ip, 'ssdp');
      }
    }
    const mdns = await this.scan('mdns');
    for (const entry of mdns.results) {
      const list = Array.isArray(entry?.addresses) ? entry.addresses : [];
      for (const ip of list.filter((address) => IPV4.test(address))) {
        add(ip, 'mdns');
      }
    }

    const found = new Map();
    const failed = new Map();
    await eachLimited([...candidates], CONCURRENCY, async ([key, { address, origin }]) => {
      const skippedAt = this.notStreamer.get(key);
      if (
        origin !== 'config' &&
        skippedAt !== undefined &&
        this.now() - skippedAt < NOT_STREAMER_TTL_MS
      ) {
        return;
      }
      try {
        const { streamer, info } = await this.probe(address, streamers.get(key));
        this.notStreamer.delete(key);
        if (!found.has(info.id)) {
          found.set(info.id, { streamer, info, origin, address: streamer.client.address.key });
        }
      } catch (err) {
        failed.set(key, { origin, reason: err.message });
        // Only an answer that is not a StreamSDK one is remembered: a
        // streamer that missed one probe (timeout) is asked again next time.
        if (origin !== 'config' && ['http', 'invalid'].includes(err.code)) {
          this.notStreamer.set(key, this.now());
        }
      }
    });
    return { found, mdns: mdns.status, ssdp: ssdp.status, failed };
  }
}
