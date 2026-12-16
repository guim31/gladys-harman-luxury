// -----------------------------------------------------------------------------
// Configuration actions (manifest `actions`): search the network, test one
// address. A success is returned (green in Gladys), every failure is thrown
// as an ActionFailure carrying the four languages (red in Gladys).
// -----------------------------------------------------------------------------

import { inAllLanguages } from './i18n.js';
import { parseAddress } from './streamsdk/client.js';

/** A failed action: Gladys shows `message` (a multi-language object) in red. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const REPORT_TEXT = {
  en: {
    none: 'No Harman Luxury streamer found.',
    found: (count) => `${count} streamer(s):`,
    addThem: 'Add the new ones from the Discover tab.',
    noScan:
      'Automatic discovery through Gladys is unavailable: enter the addresses in the configuration.',
    noAnswer: (list) => `No answer from: ${list}.`,
    ignored: (list) => `Ignored addresses: ${list}.`,
    tested: (name, model, origin) => `${name}: ${model}, answers on ${origin}.`,
    failed: (address, reason) => `${address}: no StreamSDK streamer answers (${reason}).`,
    invalid: (address) => `"${address}" is not an address: give an IP address or a host name.`,
  },
  fr: {
    none: 'Aucun streamer Harman Luxury trouvé.',
    found: (count) => `${count} streamer(s) :`,
    addThem: "Ajoutez les nouveaux depuis l'onglet Découverte.",
    noScan:
      'La découverte automatique par Gladys est indisponible : saisissez les adresses dans la configuration.',
    noAnswer: (list) => `Pas de réponse de : ${list}.`,
    ignored: (list) => `Adresses ignorées : ${list}.`,
    tested: (name, model, origin) => `${name} : ${model}, répond sur ${origin}.`,
    failed: (address, reason) => `${address} : aucun streamer StreamSDK ne répond (${reason}).`,
    invalid: (address) =>
      `« ${address} » n'est pas une adresse : donnez une adresse IP ou un nom d'hôte.`,
  },
  de: {
    none: 'Kein Harman-Luxury-Streamer gefunden.',
    found: (count) => `${count} Streamer:`,
    addThem: 'Füge die neuen im Tab Entdecken hinzu.',
    noScan:
      'Die automatische Erkennung über Gladys ist nicht verfügbar: Gib die Adressen in der Konfiguration ein.',
    noAnswer: (list) => `Keine Antwort von: ${list}.`,
    ignored: (list) => `Ignorierte Adressen: ${list}.`,
    tested: (name, model, origin) => `${name}: ${model}, antwortet über ${origin}.`,
    failed: (address, reason) => `${address}: Kein StreamSDK-Streamer antwortet (${reason}).`,
    invalid: (address) =>
      `„${address}“ ist keine Adresse: Gib eine IP-Adresse oder einen Hostnamen an.`,
  },
  es: {
    none: 'No se ha encontrado ningún streamer Harman Luxury.',
    found: (count) => `${count} streamer(s):`,
    addThem: 'Añada los nuevos desde la pestaña Descubrir.',
    noScan:
      'El descubrimiento automático a través de Gladys no está disponible: introduzca las direcciones en la configuración.',
    noAnswer: (list) => `Sin respuesta de: ${list}.`,
    ignored: (list) => `Direcciones ignoradas: ${list}.`,
    tested: (name, model, origin) => `${name}: ${model}, responde en ${origin}.`,
    failed: (address, reason) => `${address}: ningún streamer StreamSDK responde (${reason}).`,
    invalid: (address) =>
      `«${address}» no es una dirección: indique una dirección IP o un nombre de host.`,
  },
};

/**
 * The report of a search, in every language.
 * @param {object} report
 * @param {{ name: string, model: string, address: string, created: boolean }[]} report.players
 * @param {boolean} report.scanUnavailable
 * @param {string[]} report.noAnswer configured addresses that did not answer
 * @param {string[]} report.ignored configured entries that are not addresses
 */
export function searchMessage({ players, scanUnavailable, noAnswer, ignored }) {
  return inAllLanguages((lang) => {
    const texts = REPORT_TEXT[lang];
    const lines = [];
    if (players.length === 0) {
      lines.push(texts.none);
    } else {
      lines.push(texts.found(players.length));
      lines.push(players.map((p) => `${p.name} (${p.model}, ${p.address})`).join(', ') + '.');
      if (players.some((p) => !p.created)) {
        lines.push(texts.addThem);
      }
    }
    if (scanUnavailable) {
      lines.push(texts.noScan);
    }
    if (noAnswer.length > 0) {
      lines.push(texts.noAnswer(noAnswer.join(', ')));
    }
    if (ignored.length > 0) {
      lines.push(texts.ignored(ignored.join(', ')));
    }
    return lines.join(' ');
  });
}

export const ACTIONS = {
  /** Search the network now, publish the Discovery list, say what answered. */
  search: async (hub) => {
    const result = await hub.discover();
    const created = hub.createdDevices();
    const players = [...hub.players.values()]
      .filter((player) => player.info && !player.lost)
      .map((player) => ({
        name: player.info.name,
        model: player.info.model,
        address: player.address,
        created: created.has(player.id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const noAnswer = [...result.failed]
      .filter(([, { origin }]) => origin === 'config')
      .map(([address]) => address)
      .filter((address) => hub.config.hosts.some((host) => host.key === address));
    const scanUnavailable = result.mdns === 'unavailable' && result.ssdp === 'unavailable';
    const message = searchMessage({
      players,
      scanUnavailable,
      noAnswer,
      ignored: hub.config.invalidHosts,
    });
    // Nothing found, or a configured address silent: a failure (red).
    if (players.length === 0 || noAnswer.length > 0) {
      throw new ActionFailure(message);
    }
    return message;
  },

  /** Ask one address, say what answers there. */
  test_address: async (hub, { address }) => {
    const text = String(address ?? '').trim();
    let parsed;
    try {
      parsed = parseAddress(text);
    } catch {
      throw new ActionFailure(inAllLanguages((lang) => REPORT_TEXT[lang].invalid(text)));
    }
    try {
      const { streamer, info } = await hub.discovery.probe(parsed);
      return inAllLanguages((lang) =>
        REPORT_TEXT[lang].tested(info.name, info.model, streamer.client.origin),
      );
    } catch (err) {
      throw new ActionFailure(
        inAllLanguages((lang) => REPORT_TEXT[lang].failed(parsed.key, err.message)),
      );
    }
  },
};
