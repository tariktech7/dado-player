# LG Content Store (webOS TV)

Stand 18.12.2026. Einreichung über [LG Seller Lounge](https://seller.lgappstv.com). Ablauf laut LG: Einreichung, Prüfung (Vorprüfung der Angaben, Funktionstest, Inhaltstest), Freigabe. Angaben zur Dauer schwanken zwischen drei und zwölf Wochen. [Zulassungsprozess](https://webostv.developer.lge.com/distribute/app-approval-process) · [Selbstcheck](https://webostv.developer.lge.com/distribute/app-self-checklist)

## Dateien

Lokal in `Releases/Tests/Dado-Store/LG/` (nicht in Git):

| Datei | Zweck |
| --- | --- |
| `Dado-Player-LG-TV-1.0.1-beta2.ipk` | Paket aus Release `v1.0.1-beta.2`, App-ID `com.tarik.dadoplayer.lg`, Version 1.0.1, Auflösung 1920x1080 |
| `lg-icon-400.png` | Store-Icon 400×400, ohne Transparenz, Hintergrund einfarbig `#12283f` |
| `lg-screenshot-0X-…-1280.png` / `-1920.png` | Fünf Screenshots, je 1280×720 (LG-Empfehlung) und 1920×1080 |
| `lg-splash-1920x1080.png`, `lg-launcher-background-1920x1080.png` | Startbild und Launcher-Hintergrund |

Kachelfarbe (Tile Color): `#12283f`, gleich dem Icon-Hintergrund. Die App-ID lässt sich nach dem Anlegen nicht mehr ändern.

## Schritte

1. Tarik registriert sich in der Seller Lounge (LG-Konto, Verkäuferangaben). Ob ein Einzelunternehmen reicht und welche Unterlagen verlangt werden, zeigt erst die Registrierung.
2. App anlegen: Plattform webOS TV, Auflösung 1920x1080, App-ID `com.tarik.dadoplayer.lg`.
3. Paket, Icon, Screenshots, Startbild hochladen. Texte wie bei Amazon (siehe [STORE-AMAZON.md](STORE-AMAZON.md)): Titel „Dado Player“, Beschreibung DE/EN.
4. Vorlagen „UX Scenario“ (PowerPoint) und „Self Checklist“ (Tabelle) in der Seller Lounge herunterladen. Szenario unten übertragen, Checkliste nach einem echten Test am LG-Fernseher ausfüllen. N/A nur, wenn wirklich nicht zutreffend, sonst Ablehnung.
5. Testinformationen: Prüfhinweise und Prüf-Playlist wie bei Amazon.
6. Vor dem Absenden Tarik fragen.

## UX-Szenario (Entwurf, Englisch)

1. **Launch:** Splash, then licence screen on first start. Press "7 Tage kostenlos testen" to start the 7-day trial. No account or payment needed.
2. **Add a source:** Profile screen → "Neues Profil" → type M3U → URL `https://dadoplayer.netlify.app/review/dado-review.m3u` → save. Xtream profiles need server, user and password of the user's own provider.
3. **Home:** Tiles Live TV, Films, Series, Settings. 4-way keys move focus, OK opens, Back returns.
4. **Live TV:** Categories left, channels centre, preview right. OK on a channel opens full screen. Up/Down or CH+/CH− switch channels, OK shows the info bar, Back returns to the list.
5. **Films / Series:** Grid of posters, OK opens details, OK on "Abspielen" starts playback. Play/Pause, seek with Left/Right. Back stops and returns; position is kept when history is on.
6. **Settings:** General (language incl. English), Player, Parental control (PIN), Advanced ("Integriertes Testvideo abspielen" plays a built-in clip without any provider), License (QR code to the developer's website, optional).
7. **Exit:** Back on the start page returns to the webOS Home screen without a dialog (`PalmSystem.platformBack`).

## Risiken vor der Einreichung

1. **Back auf der Startseite:** LG verlangt für webOS 23 bis 25, dass Back auf der Einstiegsseite den Home-Bildschirm zeigt. Die App zeigt dort heute den Dialog „Dado Player beenden?“ und schließt sich danach (`window.close()`, `exitApp` in `SmartTV/client/src/platform.ts`). Das ist ein wahrscheinlicher Ablehnungsgrund. Lösung: auf webOS bei Back auf der Startseite ohne Dialog zum Home-Bildschirm wechseln (`webOS.platformBack()`), Tizen und Google TV unverändert. Braucht einen neuen TV-Build.
2. **Zugangsdaten im Quelltext:** Der Selbstcheck verbietet Zugangsdaten im Code und nennt Variablennamen wie `password` und `token`. Die App enthält keine festen Zugangsdaten, nutzt aber solche Namen für die Xtream-Anmeldung des Nutzers. In der Checkliste ehrlich als „keine fest eingebauten Zugangsdaten“ angeben.
3. **Freischaltung:** Zu externen Zahlungen schweigen die geprüften LG-Seiten. Vor einer Ablehnung LG schriftlich fragen oder wie bei Amazon zuerst die Testzeit-Version einreichen und bei Ablehnung die kostenlose Store-Variante bauen.
4. **Selbst-Update:** Der TV-Client lädt signierte Web-Updates von GitHub. Das kann LGs Regel widersprechen, dass Änderungen eine eigene Freigabe brauchen. Gleiche Store-Variante wie oben.
5. **Gerätetest:** Ein echter Test auf einem LG-Fernseher (webOS 23 oder neuer) ist für die Checkliste nötig.

## Offen

- [x] Paket, Icon, Screenshots, Startbild und Texte vorbereitet (18.12.).
- [ ] Tarik: Seller-Lounge-Konto anlegen.
- [x] Risiko 1 behoben (18.12.): Auf webOS führt Zurück auf der Startseite ohne Dialog zum Home-Bildschirm (`askExit` in `app.tsx`, `webosHome` in `platform.ts`). Samsung und Fire TV zeigen weiter den Beenden-Dialog. UI-Test „LG webOS Back on the start page…“, volle TV-Suite 119 bestanden. Lokales Paket: `Releases/Tests/Dado-Store/LG/build-back-home/Dado-Player-LG-TV.ipk`.
- [ ] Fix ist noch in keinem veröffentlichten Release. Für die Einreichung mit der nächsten Beta ein neues LG-Paket bauen.
- [x] Seller Lounge (18.12.): Entwurf angelegt und gespeichert. Paket mit Back-Fix, Bilder, Länder (Europa 40, Türkei, USA, Kanada), Sprachen DE/EN, Texte DE/EN, Kategorie Entertainment/Live, Freigabe 16+, Datenschutzangaben, Feature „None“, Prüfhinweise, Billing „3rd Party / Transaction“, keine Werbung, Player-Spezifikation. UX-Szenario lokal unter `Releases/Tests/Dado-Store/LG/ux/` und hochgeladen.
- [x] Tarik hat am echten LG-Fernseher getestet, alles funktioniert (18.12.). Self-Checklist (Version 5.0, 53 Punkte) eingetragen und gespeichert: Pass, außer N/A bei 4 Werbung, 12 EXIT-Knopf, 18 Nutzungsbedingungen, 19–21 Konto, 23 Erwachseneninhalte, 24–25 In-App-Kauf, 34–35 nur Magic Remote, 39 LIVE-Taste (webOS 1.0), 52 DRM. Alle Abschnitte erledigt, „Submit“ aktiv.
- [ ] Einreichen begonnen (18.12.): Auflösungsfrage mit „Yes“ beantwortet, das Paket ist nur 1920x1080, also vorerst nur UHD-Modelle. Prüflizenz-Satz bleibt im hochgeladenen UX-Szenario (Austausch scheiterte am Upload der Seite, Tarik: egal), Prüfhinweise enthalten ihn nicht. Tarik hat die Zustimmungen gesetzt; am 18.12. eingereicht, Status „QA Request“.
- [ ] Später: FHD-Paket mit `resolution: 1280x720` bauen, Layout bei 1280x720 prüfen und als Update nachreichen.
