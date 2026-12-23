# Google Play

Stand 23.12.2026.

## Stand 23.12.2026

- Konto ist ein Organisationskonto; die Pflicht zu 12 Testern über 14 Tage entfällt, der Produktions-Track ist offen.
- Händlerkonto angelegt, Servicegebühr 15 % angemeldet, Einmalkauf `com.tarik.dadoplayer.unlock` (Kaufoption `unlock-buy`) aktiv, 12,00 € in Deutschland.
- Release 96 (1.0.3) liegt für die Produktion bei Google zur Prüfung. Die verwaltete Veröffentlichung ist an: Erst nach erfolgreichem Testkauf veröffentlichen.
- Kaufprüfung: Dienstkonto `play-purchase-check` im Cloud-Projekt `dado-player-kauf`. Der Schlüssel kommt mit `licensing/scripts/set-play-key.mjs` in die Worker-Secrets und nie in Git.
- Lizenztester ist die Liste „Test1“; deren Käufe kosten nichts.

## Paket

| Datei (lokal, nicht in Git) | Inhalt |
| --- | --- |
| `Releases/Tests/Play/Dado-Player-Play.aab` | Handy-App `com.tarik.dadoplayer`, Target API 36, Play-Abrechnung, aus CI-Lauf [50401799098](https://github.com/tariktech7/dado-player/actions/runs/50401799098) (`2394f48`). Mit dem bisherigen Release-Schlüssel als Upload-Schlüssel signiert, `jarsigner -verify` bestanden. Alle 13 nativen Bibliotheken sind 16-KB-ausgerichtet. |
| `Releases/Tests/Play/signing/` | PKCS12-Upload-Schlüssel und Passwort, nur lokal. |

Lokal fehlt im Build-JDK `javac`; der Bundle-Build läuft deshalb in CI (`android-apk.yml`, Artefakt `dado-player-google-play-aab`). Zum Signieren liegt ein vollständiges JDK 17 unter `%LOCALAPPDATA%\Temp\android-build\jdk-full`.

## Stand in der Play Console (19.12.2026)

- App angelegt: „Dado Player“, `com.tarik.dadoplayer`, Standardsprache en-US, kostenlos mit In-App-Kauf.
- App-Inhalte gespeichert: Datenschutzerklärung (`/en/android-privacy/`), keine Werbung, keine Werbe-ID, keine Behörden-, Finanz- oder Gesundheitsfunktionen, Zielgruppe nur 18+, Händlerstatus gilt für die App.
- App-Zugriff: kein Login; Prüfanleitung mit 7-Tage-Test und Review-Playlist.
- Datensicherheit: erhoben werden Geräte-ID (gehasht, erforderlich, Funktion und Betrugsschutz), bisherige Käufe (Funktion und Betrugsschutz) und andere Aktionen über die freiwillige Synchronisierung; nichts geteilt, alles verschlüsselt, Löschung per E-Mail.
- Altersfreigabe (IARC) gespeichert: Online-Inhalte, Käufe möglich; Ergebnis PEGI 3, USK 0, Brasilien ab 14.
- App-Signatur: Tarik hat sich am 19.12. für den von Google erzeugten Schlüssel entschieden. Die bisherigen APK-Installationen lassen sich daher nicht über Play aktualisieren. Upload-Schlüssel ist der bisherige Release-Schlüssel (Alias `upload`).
- Interner Test: Release 87 (1.0.1) am 19.12. veröffentlicht. Tarik hat die Liste „Test1“ eingetragen; der Track ist aktiv (Opt-in: https://play.google.com/apps/internaltest/4701647620040259547).
- Geschlossener Test „Alpha“: alle Länder, Liste „Test1“, Feedback an dado7player@gmail.com, Release 87 als Entwurf. Release gespeichert; „16 Änderungen zur Überprüfung einreichen“ ist freigeschaltet und wartet auf Tariks Freigabe.
- Kontotyp: Tarik erwägt den Wechsel auf ein Organisationskonto (ohne 12-Tester-Regel). Dafür nötig: Website-Bestätigung, D-U-N-S-Nummer (nicht die USt-IdNr.), Zahlungsprofil als Organisation. Bis zur Entscheidung kein privates Zahlungsprofil anlegen.
- 19.12.: Tarik will auf Organisation wechseln. Website per Search Console (HTML-Datei `website/static/googlecaca1faa4e53dadb.html`, nicht löschen) bestätigt, „Kontotyp ändern“ ist frei. Nächster Schritt: Tarik legt im Dialog ein Zahlungsprofil als Organisation mit D-U-N-S-Nummer an und lädt ein offizielles Geschäftsdokument (z. B. Gewerbeanmeldung) hoch; Telefon und E-Mail des Entwicklerprofils werden per Code bestätigt.
- 19.12.: Bei Dun & Bradstreet (UPIK) gab es keine D-U-N-S-Nummer für Dado IT Solutions. Antrag am 19.12. über dnb.com/de-de (Einzelunternehmen, Kontakt dado7player@gmail.com) abgeschickt; Vergabe dauert bis zu 30 Tage. Danach Zahlungsprofil als Organisation anlegen und „Kontotyp ändern“ abschließen.
- 19.12.: Store-Eintrag, App-Inhalte und geschlossener Test „Alpha“ zur Überprüfung eingereicht.
- Kaufprodukt: Die Play Console verlangt zuerst ein Google-Zahlungsprofil (Händlerkonto). Das richtet Tarik ein, danach `com.tarik.dadoplayer.unlock` anlegen.
- Store-Einstellungen: Kategorie „Videoplayer & -Editoren“, Kontakt dado7player@gmail.com, Website https://dadoplayer.netlify.app/.
- Store-Eintrag als Entwurf: Kurz- und Langbeschreibung (EN), Symbol 512 und Vorstellungsgrafik 1024×500 (aus dem Website-Banner). Am 19.12. drei Handy-Screenshots von Tarik ergänzt (auf 2:1 beschnitten) und den Eintrag vollständig gespeichert. Am 19.12. die deutsche Übersetzung (de-DE) mit deutscher Vorstellungsgrafik und den deutschen Screenshots ergänzt. Der englische Eintrag hat eine englische Vorstellungsgrafik (aus dem Website-Banner nachgebaut, lokal unter `Releases/Tests/Play/listing/`); englische Handy-Screenshots fehlen noch. Diese 2 Änderungen am 19.12. zur Überprüfung eingereicht (zuerst Vorabprüfungen). Englische Screenshots macht Tarik später.

## Nächste Schritte

1. Nach den Bestätigungen die App `com.tarik.dadoplayer` anlegen, Play App Signing einrichten und das Bundle in den internen Test laden. Soll die Play-Version bestehende APK-Installationen aktualisieren können, muss der bisherige Release-Schlüssel als App-Signaturschlüssel hochgeladen werden (PEPK), sonst erzeugt Google einen neuen.
2. Einmalprodukt `com.tarik.dadoplayer.unlock` anlegen und den Dienstaccount für die Kaufprüfung einrichten. [Store-Käufe](../STORE-PURCHASES.md)
3. Geschlossenen Test mit 12 Testern starten, 14 Tage laufen lassen, dann Produktionszugang beantragen.
4. Store-Eintrag, Datensicherheit und Altersfreigabe aus den gemeinsamen [Review-Unterlagen](STORE-REVIEW.md) und [Datenangaben](STORE-DATA.md) übernehmen.
5. Offen: Lizenzfrage der mitgelieferten Medienbibliotheken (libmpv, FFmpeg, VLC) vor der öffentlichen Veröffentlichung klären. Google TV (`com.tarik.dadoplayer.tv`) hat noch keine Play-Abrechnung und folgt danach.
