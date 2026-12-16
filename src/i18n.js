// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of Gladys. German
// says "du", Spanish "usted" (test/i18n.test.js checks it). Brand names
// (Spotify, AirPlay, Arcam...) are not translated.
//
// Two ways out: a multi-language object `{ en, fr, de, es }` when the front
// picks the user's language (action and widget toasts), the configured
// language otherwise (feature names, errors, scene variables): a device
// integration never receives the user's language.
// -----------------------------------------------------------------------------

import { LANGUAGES } from './config.js';

/** Feature names, frozen by Gladys once a device is added. */
export const NAMES = {
  en: {
    power: 'Power (on / standby)',
    playback_state: 'Playback state',
    play: 'Play',
    pause: 'Pause',
    previous: 'Previous',
    next: 'Next',
    volume: 'Volume',
    mute: 'Mute',
    title: 'Title',
    artist: 'Artist',
    album: 'Album',
    artwork: 'Artwork',
    duration: 'Duration',
    position: 'Position',
    shuffle: 'Shuffle',
    repeat: 'Repeat',
    service: 'Source',
  },
  fr: {
    power: 'Marche / veille',
    playback_state: 'État de lecture',
    play: 'Lecture',
    pause: 'Pause',
    previous: 'Précédent',
    next: 'Suivant',
    volume: 'Volume',
    mute: 'Sourdine',
    title: 'Titre',
    artist: 'Artiste',
    album: 'Album',
    artwork: 'Pochette',
    duration: 'Durée',
    position: 'Position',
    shuffle: 'Aléatoire',
    repeat: 'Répétition',
    service: 'Source',
  },
  de: {
    power: 'Ein / Standby',
    playback_state: 'Wiedergabestatus',
    play: 'Abspielen',
    pause: 'Pause',
    previous: 'Zurück',
    next: 'Weiter',
    volume: 'Lautstärke',
    mute: 'Stumm',
    title: 'Titel',
    artist: 'Interpret',
    album: 'Album',
    artwork: 'Cover',
    duration: 'Dauer',
    position: 'Position',
    shuffle: 'Zufall',
    repeat: 'Wiederholen',
    service: 'Quelle',
  },
  es: {
    power: 'Encendido / reposo',
    playback_state: 'Estado de reproducción',
    play: 'Reproducir',
    pause: 'Pausa',
    previous: 'Anterior',
    next: 'Siguiente',
    volume: 'Volumen',
    mute: 'Silencio',
    title: 'Título',
    artist: 'Artista',
    album: 'Álbum',
    artwork: 'Carátula',
    duration: 'Duración',
    position: 'Posición',
    shuffle: 'Aleatorio',
    repeat: 'Repetir',
    service: 'Fuente',
  },
};

/** Widget texts: buttons and labels (24 characters), states, messages. */
export const WIDGET_TEXT = {
  en: {
    nothing: 'Nothing playing',
    standby: 'In standby',
    unreachable: 'Streamer unreachable',
    pick: 'Choose a Harman Luxury streamer in the widget settings.',
    unknown: 'This streamer is not in Gladys any more: choose another one.',
    volume: 'Volume',
    source: 'Source',
    state: 'State',
    playing: 'Playing',
    loading: 'Loading',
    paused: 'Paused',
    stopped: 'Stopped',
    previous: 'Previous',
    play: 'Play',
    pause: 'Pause',
    next: 'Next',
    mute: 'Mute',
    unmute: 'Sound on',
    turnOn: 'Turn on',
  },
  fr: {
    nothing: 'Aucune lecture',
    standby: 'En veille',
    unreachable: 'Streamer injoignable',
    pick: 'Choisissez un streamer Harman Luxury dans les réglages du widget.',
    unknown: "Ce streamer n'est plus dans Gladys : choisissez-en un autre.",
    volume: 'Volume',
    source: 'Source',
    state: 'État',
    playing: 'En lecture',
    loading: 'Chargement',
    paused: 'En pause',
    stopped: 'Arrêté',
    previous: 'Précédent',
    play: 'Lecture',
    pause: 'Pause',
    next: 'Suivant',
    mute: 'Sourdine',
    unmute: 'Remettre le son',
    turnOn: 'Allumer',
  },
  de: {
    nothing: 'Keine Wiedergabe',
    standby: 'Im Standby',
    unreachable: 'Nicht erreichbar',
    pick: 'Wähle einen Harman-Luxury-Streamer in den Widget-Einstellungen.',
    unknown: 'Dieser Streamer ist nicht mehr in Gladys: Wähle einen anderen.',
    volume: 'Lautstärke',
    source: 'Quelle',
    state: 'Status',
    playing: 'Wiedergabe',
    loading: 'Wird geladen',
    paused: 'Pausiert',
    stopped: 'Gestoppt',
    previous: 'Zurück',
    play: 'Abspielen',
    pause: 'Pause',
    next: 'Weiter',
    mute: 'Stumm',
    unmute: 'Ton an',
    turnOn: 'Einschalten',
  },
  es: {
    nothing: 'Nada en reproducción',
    standby: 'En reposo',
    unreachable: 'Streamer inaccesible',
    pick: 'Elija un streamer Harman Luxury en los ajustes del widget.',
    unknown: 'Este streamer ya no está en Gladys: elija otro.',
    volume: 'Volumen',
    source: 'Fuente',
    state: 'Estado',
    playing: 'Reproduciendo',
    loading: 'Cargando',
    paused: 'En pausa',
    stopped: 'Detenido',
    previous: 'Anterior',
    play: 'Reproducir',
    pause: 'Pausa',
    next: 'Siguiente',
    mute: 'Silenciar',
    unmute: 'Activar sonido',
    turnOn: 'Encender',
  },
};

/** Errors (thrown: shown by the dashboard or the widget, written in the scene logs). */
export const ERRORS = {
  en: {
    unknownDevice: 'This streamer is unknown: add it to Gladys from the Discover tab.',
    unreachable: (name) =>
      `${name} does not answer: check that it is plugged in and on the network.`,
    refused: (name) => `${name} refused the command.`,
    standby: (name) => `${name} is in standby: turn it on first.`,
    notAllowed: (name, service) =>
      `${service || 'The current source'} does not allow this command on ${name}.`,
    nothingToResume: (name) => `Nothing to resume on ${name}: start the music from its app.`,
    powerRefused: (name) =>
      `${name} does not accept being turned on or off over the network: use its remote.`,
    invalidVolume: 'The volume goes from 0 to 100.',
    invalidValue: 'This value is not accepted here.',
  },
  fr: {
    unknownDevice: "Ce streamer est inconnu : ajoutez-le à Gladys depuis l'onglet Découverte.",
    unreachable: (name) => `${name} ne répond pas : vérifiez qu'il est branché et sur le réseau.`,
    refused: (name) => `${name} a refusé la commande.`,
    standby: (name) => `${name} est en veille : allumez-le d'abord.`,
    notAllowed: (name, service) =>
      `${service || 'La source en cours'} ne permet pas cette commande sur ${name}.`,
    nothingToResume: (name) =>
      `Rien à reprendre sur ${name} : lancez la musique depuis son application.`,
    powerRefused: (name) =>
      `${name} n'accepte pas d'être allumé ou éteint par le réseau : utilisez sa télécommande.`,
    invalidVolume: 'Le volume va de 0 à 100.',
    invalidValue: "Cette valeur n'est pas acceptée ici.",
  },
  de: {
    unknownDevice: 'Dieser Streamer ist unbekannt: Füge ihn im Tab Entdecken zu Gladys hinzu.',
    unreachable: (name) => `${name} antwortet nicht: Prüfe, ob er eingesteckt und im Netzwerk ist.`,
    refused: (name) => `${name} hat den Befehl abgelehnt.`,
    standby: (name) => `${name} ist im Standby: Schalte ihn zuerst ein.`,
    notAllowed: (name, service) =>
      `${service || 'Die aktive Quelle'} erlaubt diesen Befehl auf ${name} nicht.`,
    nothingToResume: (name) =>
      `Auf ${name} gibt es nichts fortzusetzen: Starte die Musik über seine App.`,
    powerRefused: (name) =>
      `${name} lässt sich nicht über das Netzwerk ein- oder ausschalten: Nutze die Fernbedienung.`,
    invalidVolume: 'Die Lautstärke geht von 0 bis 100.',
    invalidValue: 'Dieser Wert wird hier nicht akzeptiert.',
  },
  es: {
    unknownDevice: 'Este streamer es desconocido: añádalo a Gladys desde la pestaña Descubrir.',
    unreachable: (name) =>
      `${name} no responde: compruebe que está enchufado y conectado a la red.`,
    refused: (name) => `${name} ha rechazado el comando.`,
    standby: (name) => `${name} está en reposo: enciéndalo primero.`,
    notAllowed: (name, service) =>
      `${service || 'La fuente en uso'} no permite este comando en ${name}.`,
    nothingToResume: (name) =>
      `No hay nada que reanudar en ${name}: inicie la música desde su aplicación.`,
    powerRefused: (name) =>
      `${name} no acepta encenderse o apagarse por la red: use su mando a distancia.`,
    invalidVolume: 'El volumen va de 0 a 100.',
    invalidValue: 'Este valor no se acepta aquí.',
  },
};

/** The table of a language, English when the language is unknown. */
export function textsOf(table, language) {
  return table[language] ?? table.en;
}

/**
 * A multi-language object from one function per language.
 * @param {(lang: string) => string} render
 */
export function inAllLanguages(render) {
  return Object.fromEntries(LANGUAGES.map((lang) => [lang, render(lang)]));
}
