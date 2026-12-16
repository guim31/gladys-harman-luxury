# Harman Luxury Audio for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
**Harman Luxury Audio** network streamers — **Arcam Radia ST5 / ST60**, and the
**JBL Synthesis** and **Mark Levinson** streamers of the same platform — over
their local JSON API (StreamUnlimited StreamSDK). 100 % local: no account, no
cloud.

> **Developed without the hardware: feedback welcome.** The protocol follows
> [aioharmanluxury](https://github.com/sbesh91/aioharmanluxury), the library of
> the Home Assistant `harman_luxury` integration, and real answers recorded on
> another StreamSDK device. Not affiliated with Harman, Arcam, JBL or Mark
> Levinson.

## What it does

- One Gladys device per streamer, found automatically (mediated SSDP, mDNS
  `_sues800device._tcp`) or by its address.
- **Gladys 5.3 music player**: playback state (play / pause / stop), title,
  artist, album, artwork, duration, position (seek), shuffle, repeat, mute and
  volume in the core's Music widget.
- **On / network standby** (switch), the source in use (Spotify, AirPlay,
  internet radio...), play / pause / previous / next buttons for scenes.
- Transport the way the streamer's web client does it (stop always, pause of
  a live radio stops, resume by toggle or Spotify's own action); what the
  active source does not allow (skipping on Spotify Connect, AirPlay) is
  refused with a clear message.
- A **dashboard widget** (what plays, source, volume, previous, play/pause,
  next, mute; "Turn on" in standby), two **scene triggers** (new track, source
  changed) and a **scene action** (fade the volume gradually, for wake-ups and
  bedtime).
- Texts in English, French, German and Spanish.

## Requirements

- Gladys Assistant **5.3.0** or later.
- A Harman Luxury Audio streamer reachable from Gladys on the local network.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-harman-luxury`. Open the **Discover** tab and
add your streamers. The user documentation is in [docs/](docs/en.md)
([fr](docs/fr.md), [de](docs/de.md), [es](docs/es.md)).

## Limits

- Developed without the hardware: the Harman models are known through
  aioharmanluxury (Arcam ST5) and the API shared by StreamSDK devices.
- On / standby over the network depends on the firmware (aioharmanluxury found
  `powermanager:target` read-only; the integration uses the
  `goOnline` / `goNetworkStandby` actions another StreamSDK device accepts, and
  says so when the streamer refuses).
- No input selection, browsing, queue or search: the API used gives none.
- The streamers are polled (5 s while playing, 15 s otherwise, 30 s in
  standby), like Home Assistant does (10 s).

## Related integrations

- [gladys-harman-kardon](https://github.com/guim31/gladys-harman-kardon):
  Harman Kardon AV receivers, another protocol.
- [gladys-linkplay](https://github.com/guim31/gladys-linkplay): WiiM, Arylic
  and other LinkPlay streamers.

## Development

```bash
npm install
npm test           # node --test, against the SDK's fake Gladys and fake streamers
npm run lint
npm run format:check
```

`test/helpers/fakeStreamer.js` is a fake StreamSDK streamer faithful to
aioharmanluxury (getData `roles=value`, setData `value` / `activate`), used by
the tests and served over a real HTTPS socket for the Docker bench.

## Credits

- [sbesh91/aioharmanluxury](https://github.com/sbesh91/aioharmanluxury) (MIT,
  Steven Beshensky): API routes and formats, the Arcam ST5 answers of
  `test/fixtures/streamsdk/arcam-st5.json`.
- The Home Assistant
  [`harman_luxury`](https://github.com/home-assistant/core/tree/dev/homeassistant/components/harman_luxury)
  integration (Apache 2.0): discovery, polling and transport behaviour.
- [Elpea-byte/ha-hegel-connect](https://github.com/Elpea-byte/ha-hegel-connect)
  (MIT): the StreamSDK session recorded on a Hegel H150
  (`test/fixtures/streamsdk/hegel-h150.json`), play modes, seek and power
  actions.
- Cover: the official HARMAN logo, as published for the integration in the
  [Home Assistant brands](https://github.com/home-assistant/brands/tree/master/core_integrations/harman_luxury)
  repository (trademark of Harman International, used to identify the
  products).
- `src/artwork-resize.js` comes from
  [gladys-mopidy](https://github.com/guim31/gladys-mopidy) and uses
  [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause).

## License

Apache-2.0, see [LICENSE](LICENSE).
