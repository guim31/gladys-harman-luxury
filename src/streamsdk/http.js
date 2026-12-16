// -----------------------------------------------------------------------------
// The HTTP exchanges of the StreamSDK API, on node:http / node:https.
//
// The Harman Luxury streamers serve their API in HTTPS with a certificate the
// device signed itself: there is no CA to check it against, the LAN address
// the user typed (or the discovery found) is the identity. The https agent
// below therefore accepts any certificate, and is used for the streamers (and
// the artwork they serve) only.
//
// Bounded on every side: a timeout covering the whole exchange, and a body cap
// (the largest answer, the player data, is a few KB).
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

export const MAX_BODY_BYTES = 256 * 1024;

// No keep-alive: the embedded web server has few sockets, and one request
// every few seconds gains nothing from holding one open.
const httpAgent = new http.Agent({ keepAlive: false });
const insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: false });
const secureAgent = new https.Agent({ keepAlive: false });

/** A failed exchange, with a code the callers branch on. */
export class StreamSdkError extends Error {
  /**
   * @param {'unreachable' | 'refused' | 'timeout' | 'http' | 'invalid'} code
   *   refused: nothing listens on the port (ECONNREFUSED), the other scheme may
   * @param {string} message
   * @param {number} [status] the HTTP status of an 'http' error
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'StreamSdkError';
    this.code = code;
    this.status = status;
  }
}

/**
 * One HTTP exchange; resolves `{ status, location, body }` whatever the status.
 * @param {string} url
 * @param {object} [options]
 * @param {'GET' | 'POST'} [options.method]
 * @param {string} [options.body] a JSON text (POST)
 * @param {number} [options.timeoutMs]
 * @param {number} [options.maxBytes]
 * @param {boolean} [options.insecure] accept a self-signed certificate
 * @returns {Promise<{ status: number, location: string | null, body: Buffer }>}
 */
export function httpRequest(
  url,
  { method = 'GET', body, timeoutMs = 5000, maxBytes = MAX_BODY_BYTES, insecure = true } = {},
) {
  const target = new URL(url);
  const secure = target.protocol === 'https:';
  const lib = secure ? https : http;
  const agent = secure ? (insecure ? insecureAgent : secureAgent) : httpAgent;
  const headers = { Accept: 'application/json, */*' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        fn(value);
      }
    };
    const request = lib.request(target, { method, agent, headers }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          request.destroy();
          finish(reject, new StreamSdkError('invalid', 'answer too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () =>
        finish(resolve, {
          status: response.statusCode ?? 0,
          location: response.headers.location ?? null,
          body: Buffer.concat(chunks),
        }),
      );
      response.on('error', (err) => finish(reject, new StreamSdkError('unreachable', err.message)));
    });
    const timer = setTimeout(() => {
      request.destroy();
      finish(reject, new StreamSdkError('timeout', `no answer within ${timeoutMs} ms`));
    }, timeoutMs);
    request.on('error', (err) =>
      finish(
        reject,
        new StreamSdkError(
          err.code === 'ECONNREFUSED' ? 'refused' : 'unreachable',
          err.code ?? err.message,
        ),
      ),
    );
    request.end(body);
  });
}
