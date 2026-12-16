# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-16

### Added

- Harman Luxury Audio network streamers (Arcam Radia ST5 / ST60, JBL Synthesis,
  Mark Levinson), 100 % local over their StreamSDK JSON API: one Gladys device
  per streamer, found automatically (SSDP, mDNS) or by its address.
- Gladys 5.3 music player: playback state, title, artist, album, artwork,
  duration, position (seek), shuffle, repeat, mute and volume.
- On / network standby, the source in use (Spotify, AirPlay, internet
  radio...), play / pause / previous / next buttons for scenes.
- A dashboard widget: what plays, source, volume, previous, play/pause, next,
  mute, "Turn on" in standby.
- Scene triggers "new track" and "source changed", scene action "fade the
  volume".
- Configuration actions "Search for streamers" and "Test an address".
- English, French, German and Spanish texts and documentation.

[Unreleased]: https://github.com/guim31/gladys-harman-luxury/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-harman-luxury/releases/tag/v1.0.0
