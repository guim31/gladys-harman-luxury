# Harman Luxury Audio

Steuere die Netzwerk-Streamer von **Harman Luxury Audio** — **Arcam Radia ST5
/ ST60** sowie die Streamer von **JBL Synthesis** und **Mark Levinson** auf
derselben Plattform — aus Gladys, **100 % lokal**: was läuft, Lautstärke,
Stummschaltung, Wiedergabe / Pause / Weiter, Zufall und Wiederholung, Ein und
Standby.

> Diese Integration ist weder mit Harman noch mit Arcam, JBL oder Mark Levinson
> verbunden. **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die
> Integration folgt der lokalen API, die diese Streamer teilen (StreamUnlimited
> StreamSDK), so wie die Home-Assistant-Integration sie liest, und echten
> Antworten, die auf einem anderen StreamSDK-Gerät aufgezeichnet wurden; sag
> uns, was auf deinem Modell funktioniert und was nicht.

## Überblick

Die Integration spricht mit jedem Streamer über seine lokale JSON-API
(`https://<Adresse>/api`, ein Zertifikat, das der Streamer selbst signiert).
Dafür braucht es weder Konto noch Cloud.

Sollten funktionieren: Arcam Radia ST5 und ST60 (die Modelle, auf denen die
Home-Assistant-Integration entstand), die Streamer von JBL Synthesis und Mark
Levinson auf derselben Harman-Luxury-Audio-Plattform. Andere StreamSDK-Geräte
(zum Beispiel Hegel) antworten meist auf dieselbe API: Auch diese werden
gefunden.

**Nicht zu verwechseln mit** der Harman-Kardon-Integration
(`gladys-harman-kardon`), die AV-Receiver von Harman Kardon über ein anderes
Protokoll steuert.

## Voraussetzungen

- Gladys Assistant **5.3.0** oder neuer (Musik-Widget von Gladys 5.3).
- Der Streamer im selben Netzwerk wie Gladys oder von dort erreichbar (eine
  feste Adresse hilft, wenn er in einem anderen Netz ist).

## Konfiguration

### Die Streamer finden

Öffne den Tab **Entdecken** der Integration: Die Streamer, die in deinem
Netzwerk antworten (SSDP, wie Home Assistant sie findet), werden aufgelistet;
füge die gewünschten hinzu. Die Aktion **Streamer suchen** macht dasselbe und
sagt, wer geantwortet hat.

### Konfigurationsfelder

- **Streamer-Adressen (optional)**: IP-Adressen oder Hostnamen, durch Kommas
  getrennt, für einen Streamer, den die Erkennung nicht erreicht (VLAN,
  anderes Subnetz).
- **Sprache der Namen und Meldungen**: Namen der Funktionen der ab jetzt
  hinzugefügten Streamer (Gladys behält sie danach) und Meldungen von
  Befehlen und Szenen. Standardmäßig Französisch.

### Aktionen

- **Streamer suchen**: sucht jetzt im Netzwerk und listet die Streamer auf.
  Die Aktion schlägt fehl (rot), wenn nichts antwortet oder eine konfigurierte
  Adresse stumm bleibt.
- **Adresse testen**: fragt eine Adresse ab und sagt, welcher Streamer dort
  antwortet.

## Was jeder Streamer kann

### Wiedergabe und Lautstärke

- **Wiedergabestatus**: Wiedergabe, Pause, gestoppt (oder wird geladen);
  schreibbar: Wiedergabe, Pause, Stopp.
- **Abspielen**, **Pause**, **Zurück**, **Weiter**: Schaltflächen für Szenen.
- **Lautstärke** in Prozent (der eigene Bereich des Streamers, 0 bis 99 bei
  einem Arcam, wird in beide Richtungen umgerechnet), **Stumm**.
- **Position** (schreibbar: ein Sprung), **Zufall**, **Wiederholen** (aus,
  alle, eins) — wenn die Quelle sie erlaubt.

Die aktive Quelle entscheidet, was über das Netzwerk geht, wie auf der
Webseite des Streamers: **Stopp geht immer**; ein Live-Radio hat keine Pause,
Pause stoppt es also; ein pausierter Stream wird fortgesetzt (Spotify Connect
über die eigene Fortsetzen-Aktion); **Weiter ist oft der App vorbehalten, die
spielt** (Spotify Connect, AirPlay). Gladys sagt es, wenn ein Befehl nicht
erlaubt ist, statt so zu tun als ob. Nach einem Stopp gibt es nichts
fortzusetzen: Starte die Musik über die App.

### Ein und Standby

**Ein / Standby** zeigt, ob der Streamer eingeschaltet oder im
Netzwerk-Standby ist. Beim Schreiben wird der Streamer geweckt oder in den
Standby geschickt; manche Firmware lehnt das ab (die Home-Assistant-Integration
fand es auf ihrem ST5 nur lesbar): Gladys sagt das dann, nutze die
Fernbedienung.

### Titel und Quelle

**Titel**, **Interpret**, **Album**, **Cover**, **Dauer** und **Quelle**: der
Dienst, der spielt (Spotify, AirPlay, Chromecast, TIDAL, Internetradio...).
Nichts geladen oder im Standby: Die Texte werden geleert.

## Musik-Player von Gladys 5.3

Füge das **Musik**-Widget von Gladys einem Dashboard hinzu und wähle den
Streamer: Es zeigt Cover, Titel, Interpret und Album, die Fortschrittsleiste
und die Steuerung für Wiedergabe / Pause / Weiter / Zurück, Zufall,
Wiederholung, Stumm und Lautstärke. Ein Live-Radio hat keine Dauer: Die Leiste
zeigt „Live“. Kein Durchsuchen, keine Warteschlange und keine Suche: Die hier
genutzte StreamSDK-API bietet sie nicht.

## Widget

Das Widget **Harman Luxury** der Integration zeigt, was ein Streamer spielt,
seinen Status, seine Quelle und seine Lautstärke live, mit den Schaltflächen
Zurück, Wiedergabe/Pause, Weiter und Stumm (jede Gruppe lässt sich in den
Widget-Einstellungen ausblenden). Im Standby bietet es **Einschalten** an. Es
zeigt den in Gladys vergebenen Namen.

## Szenen-Auslöser

- **Harman Luxury: neuer Titel**: Ein Streamer spielt einen anderen Titel (oder
  ein Radio zeigt ein anderes Lied). Variablen: Streamer, Titel, Interpret,
  Album, Quelle. Pause und Fortsetzen lösen ihn nicht aus, ebenso wenig der erste Titel nach
  dem Start der Integration.
- **Harman Luxury: Quelle gewechselt**: Ein Streamer spielt aus einer anderen
  Quelle (Spotify nach AirPlay, das Radio nach Spotify...). Variablen:
  Streamer, neue Quelle, vorherige Quelle.

Wiedergabe starten oder stoppen und der Standby sind Gerätezustände: Nutze die
Funktionen **Wiedergabestatus** und **Ein / Standby** in den Szenen-Auslösern
von Gladys.

## Szenen-Aktion

**Harman-Luxury-Lautstärke überblenden**: bringt die Lautstärke schrittweise
auf einen Wert, in 0 bis 90 Sekunden (höchstens zwei Schritte pro Sekunde),
und hebt vorher die Stummschaltung auf. Eine zwischendurch von Hand gesetzte
Lautstärke beendet das Überblenden.

## Szenen-Beispiele

- Wecken: um 7:00 den Schlafzimmer-Streamer in 90 Sekunden von 5 auf 35
  bringen.
- Schlafenszeit: um 23:00 das Wohnzimmer in 60 Sekunden auf 0 bringen, dann
  seinen Wiedergabestatus auf „gestoppt“ setzen.
- Wenn AirPlay auf dem Streamer startet (Quelle gewechselt), die Steckdose des
  Verstärkers einschalten.

## Aktualisierung und Netzwerkverkehr

Die Integration fragt jeden hinzugefügten Streamer selbst ab: alle 5 Sekunden
während der Wiedergabe, sonst alle 15 Sekunden, im Standby alle 30 Sekunden,
jede Minute, solange er nicht antwortet, und zweimal direkt nach einem Befehl.
Eine Abfrage sind etwa sechs kleine Anfragen in deinem lokalen Netzwerk,
nacheinander. Nichts verlässt dein Netzwerk, außer den Covern der
Streamingdienste, die von deren Servern geladen werden.

## Fehlerbehebung

- **Nichts in Entdecken**: Starte **Adresse testen** mit der IP-Adresse des
  Streamers (seine App oder dein Router zeigt sie), dann trage sie in der
  Konfiguration ein.
- **„Antwortet nicht“**: Prüfe, ob der Streamer eingesteckt und im Netzwerk
  ist; im Tiefschlaf (nicht Netzwerk-Standby) antwortet er gar nicht.
- **„... erlaubt diesen Befehl nicht“**: Spotify Connect, AirPlay und andere
  Quellen behalten Weiter (und mehr) ihrer App vor; nutze sie.
- **Mehr Details**: Setze `LOG_LEVEL=debug` für die Integration.

## Einschränkungen

- Ohne die Hardware entwickelt, nach der Home-Assistant-Integration und den
  aufgezeichneten Antworten eines anderen StreamSDK-Geräts: Sag uns, was du
  siehst.
- Keine Eingangswahl (die hier genutzte API liefert keine Liste der Eingänge),
  kein Durchsuchen, keine Warteschlange, keine Suche.
- Ein / Standby über das Netzwerk je nach Firmware.
- Ein Cover, das größer ist, als der Kern annimmt (300 KB), wird in der
  Integration verkleinert.
