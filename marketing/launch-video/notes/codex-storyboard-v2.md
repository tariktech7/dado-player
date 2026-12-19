# Dado Player · Storyboard für 16:9 und 9:16

**29,5 Sekunden · 885 Frames bei 30 fps · 120 BPM.** Der Film beginnt mit einer vertrauten Handlung: Live-TV aus der eigenen Playlist öffnen. Aus der Vorschau wird Multiview. Danach bekommt die Wahl zwischen Klassisch und Modern ihren eigenen Moment. Zum Schluss zeigen ein konkreter Bedienweg, der Smart-TV und die Gerätefamilie, wo Dado Player eingesetzt wird.

## Schnittplan

Die Framebereiche sind **Start inklusive, Ende exklusiv**. Schlag **B0** liegt auf F0, jeder weitere Schlag folgt 15 Frames später. Beide Fassungen verwenden dieselben Schnitte und Tonakzente.

| Szene | Frames | Zeit | Schnitt und tragende Schläge |
|---|---:|---:|---|
| 1 · Marke | 0–60 | 0,0–2,0 s | Direkter Bildstart. **B0** Logo und Name, **B1** Playlist-Zeile. |
| 2 · Bibliothek | 60–150 | 2,0–5,0 s | Harter Schnitt auf **B4**. **B9** bestätigt die Live-TV-Kachel. |
| 3 · Live-TV | 150–255 | 5,0–8,5 s | Harter Schnitt auf **B10** als Antwort auf die Auswahl. **B13** wechselt den Sender. |
| 4 · Multiview | 255–360 | 8,5–12,0 s | Match Cut der Vorschau auf **B17**. **B18** bringt das zweite Fenster, **B21** wechselt den aktiven Ton. |
| 5 · Klassisch und Modern | 360–495 | 12,0–16,5 s | Harter Schnitt auf **B24** zur klassischen Startseite. **B27** öffnet die Gegenüberstellung. |
| 6 · Schneller. Effizienter. | 495–615 | 16,5–20,5 s | Harter Schnitt auf **B33**. **B36** öffnet die Filmauswahl und setzt den zweiten Claim samt Rust-Zeile. |
| 7 · Smart-TV | 615–705 | 20,5–23,5 s | Harter Schnitt auf **B41** zum Fernseher und zur klassischen Serienbibliothek. |
| 8 · Geräte | 705–765 | 23,5–25,5 s | Durchgehende Einstellung ab **B47**. **B48** bringt Laptop und Handy ins Bild. |
| 9 · Endkarte | 765–885 | 25,5–29,5 s | Harter Schnitt auf **B51** zur vollständigen Karte. **B52** ergänzt den Schlusszweiklang. |

## Bild und Bewegung

Screenmaße sind **Breite × Höhe in Ausgabepixeln**. Positionsangaben in Klammern sind **x/y ab links oben**. Alle verwendeten UI-Screens erscheinen vollständig und proportional. Die Maße in Geräten beziehen sich auf die sichtbare Displayfläche, die Einfassung liegt außen. Für das Hochformat plane ich die zentralen Texte und Bedienelemente im Bereich **x 88–920, y 270–1220**. Die leichte Verschiebung nach links lässt Platz für die Feed-Bedienung. Typografie: Source Sans 3 auf Navy, Text in `#edf4ff`, Akzente in `#91c9ff`.

### 1 · Marke · F0–59

**Bild und Text.** Dado-Logo aus `d7.svg`, darunter **„Dado Player“**. Ab F15 **„Für deine eigene TV-Playlist.“**

**Bewegung.** Das vollständige Logo setzt sich von 96 auf 100 Prozent, F0–12 mit `easeOutCubic`. Die Playlist-Zeile blendet in 8 Frames ein. Die Wortmarke steht von Anfang an vollständig.

**16:9.** Zentrierte Gruppe um y=520, Logo 144 px, Wortmarke 112 px. **9:16.** Gruppe um x=504 und y=735, Logo 160 px, Wortmarke 104 px, Playlist-Zeile 50 px mit Umbruch nach „eigene“.

**Ton.** Heller Glockenton auf B0, warmer Pad-Einsatz auf B1.

### 2 · Bibliothek · F60–149

**Bild und Text.** `classic-home-tv.png` als vollständige klassische Startseite. **„Live-TV, Filme und Serien.“** Die Live-TV-Kachel ist bereits fokussiert. So kann der Blick zuerst alle drei Kacheln erfassen.

**Bewegung.** Die Startseite steht ab F60. Auf F135 leuchtet nur der vorhandene Fokusrahmen für 4 Frames etwas heller und klingt über 6 Frames mit `easeOutCubic` ab. Der Screen bleibt an seiner Position. Der nächste Schnitt ist die sichtbare Antwort auf die Bestätigung.

**16:9.** Screen **1248 × 702** (336/208), Titel darüber. **9:16.** Screen **832 × 468** (88/518), Titel darüber in zwei Zeilen. Die drei Kategorien bleiben dadurch auch im kleinen Feed benennbar.

**Ton.** Weicher Bassimpuls auf B4, trockener Bestätigungsklick auf B9.

### 3 · Live-TV · F150–254

**Bild und Text.** `classic-live.png` als vollständige Senderansicht mit **„Live-TV“** und **„LIVE · DEMO“**. Der erste Zustand zeigt **„Dado News 24“**, der zweite **„Arena Sport HD“**. Als gut lesbare Unterzeilen außerhalb des Screens stehen **„Jetzt: Abendjournal“** beziehungsweise **„Jetzt: Demosport“**. Die Demo-Programmdaten im Screen schildern denselben Zustand.

**Bewegung.** Auf F195 wechseln Sendername, Vorschau und Programmtext gleichzeitig per Direktschnitt. Der Fokus sitzt ab diesem Frame auf der neuen Zeile und setzt sich über 6 Frames mit `easeOutCubic`. In der Vorschau wechselt die Mondlandschaft `mv2.png` zur orangefarbenen Illustration `mv4.png`. Das zweite Motiv bleibt bis zum Übergang stehen.

**16:9.** Screen **1248 × 702** (336/176), Sendername und „Jetzt“-Zeile darunter. **9:16.** Screen **832 × 468** (88/490). Unter dem Bild stehen Sendername mit 52 px und „Jetzt“-Zeile mit 44 px. **„LIVE · DEMO“** sitzt am Titel oberhalb des Screens, wo es auch im Feed lesbar bleibt.

**Ton.** Ein tiefer, kurzer Impuls öffnet auf B10 die Ansicht. Auf B13 markiert ein einzelner Klick den Senderwechsel. Die Demo-Vorschauen bleiben stumm.

### 4 · Multiview · F255–359

**Bild und Text.** Zwei vollständige, klar getrennte Demo-Fenster. **„Multiview“**, **„Bis zu zwei Sender gleichzeitig. Je nach Gerät.“** und **„Ton folgt der Auswahl.“** Die Fenster heißen **„Arena Sport HD“** und **„Dado News 24“**. Ein Lautsprechersymbol neben dem jeweiligen Namen kennzeichnet das aktive Fenster.

**Bewegung.** Auf F255 fällt die Live-Oberfläche weg, während dieselbe orange Vorschau im selben Rechteck weitersteht. Über **15 Frames** fährt sie mit `easeInOutCubic` an ihren Zielplatz. Auf F270 erscheint die Mondlandschaft im zweiten Fenster mit einer Einblendung und einer Skalierung von 98 auf 100 Prozent über **12 Frames**, `easeOutCubic`. Auf F315 wechseln Fokusrahmen und Lautsprechersymbol in **6 Frames** zum zweiten Fenster. Danach steht die Anordnung bis zum Schnitt. Die Fenster sind eine im Film animierte Demo der Funktion.

**16:9.** Zwei Video-Innenflächen **704 × 396** (216/310 und 1000/310). Die orange Vorschau fährt nach rechts, Sendernamen stehen unter den Fenstern. **9:16.** Zwei Innenflächen **592 × 333** (208/419 und 208/815). Die orange Vorschau fährt nach oben. Namen und Lautsprechersymbol sitzen links unter dem jeweiligen Fenster. Die Illustrationen werden in den 16:9-Flächen proportional eingepasst.

**Ton.** Auf B17 trägt ein kurzer Akkordwechsel die Bewegung der Vorschau. Auf B18 kommt ein zweiter, höherer Ton hinzu. Ein leiser Klick auf B21 markiert den Fokuswechsel.

### 5 · Klassisch und Modern · F360–494

**Bild und Text.** Dieselbe Demo-Bibliothek auf beiden Windows-Startseiten. `05-classic-1920-home.png` liefert die Kacheln, `01-modern-1920-home.png` die Seitenleiste und den Weiterschauen-Bereich. Die Beschriftungen lauten **„Klassisch“** und **„Modern“**. Darüber steht durchgehend **„Such dir aus, wie es für dich am besten aussieht.“**

**Bewegung.**

1. **F360–404.** Die klassische Startseite steht allein und vollständig. Ihr Label sitzt direkt am Bild. Die Auswahlzeile ist ab dem Schnitt sichtbar.
2. **F405–422.** Der klassische Screen verkleinert und verschiebt sich als ganze Fläche mit `easeInOutCubic`. Sein Label fährt mit. Ab F409 blendet der moderne Screen samt Label über **14 Frames** ein und legt dabei die letzten **18 px in 16:9** beziehungsweise **12 px in 9:16** bis zur Zielposition zurück. Die moderne Oberfläche ist vom ersten sichtbaren Frame an vollständig. Die Bewegung kommt aus der Anordnung der beiden Ansichten, ohne Wischmaske oder vorgetäuschten Umbau der App.
3. **F423–494.** Beide Ansichten stehen **2,4 Sekunden** gleich groß und gleich hell. Die Labels behalten dasselbe Gewicht.

**16:9.** Klassisch startet bei **1248 × 702** (336/220). Das Paar endet bei je **800 × 450**, Klassisch links (112/340), Modern rechts (1008/340). **9:16.** Klassisch startet bei **832 × 468** (88/500). Das Paar endet bei je **640 × 360**, Klassisch oben (184/409), Modern unten (184/836). Die Labels sitzen jeweils knapp oberhalb der Bilder. Die Auswahlzeile steht in zwei Zeilen ab y=270.

**Ton.** Auf B24 dünnt die Begleitung auf Pad und einzelne gezupfte Töne aus. Auf B27 kommt eine zweite Akkordnote hinzu. Während der Gegenüberstellung gibt es keinen weiteren Effektakzent.

### 6 · Schneller. Effizienter. · F495–614

**Bild und Text.** Erst die klassische Windows-Startseite mit sichtbarem Fokus auf **„Filme“** und dem Claim **„Schneller.“** Auf F540 öffnet sich `classic-movies.png`, der erste Titel ist fokussiert. Gleichzeitig treten **„Effizienter.“** und die kleinere Zeile **„Rust-Kern für Windows, Android und iOS.“** an die Stelle des ersten Claims.

**Bewegung.** Der erste Zustand steht **1,5 Sekunden**. Auf F540 wechselt die UI hart. Claim und Rust-Zeile sind im selben Frame vollständig sichtbar und setzen sich über **8 Frames** um **6 px** mit `easeOutCubic`. Danach bleibt das Zielbild stehen. Der Film zeigt den kurzen Weg zur Filmauswahl und lässt der Rust-Zeile fast zweieinhalb Sekunden Lesezeit.

**16:9.** Beide Screens **1216 × 684** (608/206), Claims links ab x=112, Rust in zwei Zeilen mit 36 px. **9:16.** Beide Screens **832 × 468** (88/486), Claim darüber mit 94 px, Rust darunter mit 46 px. Der Bildrahmen bleibt beim Wechsel identisch.

**Ton.** Ein klarer, weicher Bassimpuls auf B33. Auf B36 trägt ein einzelner Klick den Wechsel in den Filmkatalog. Der Grundpuls bleibt bei 120 BPM.

### 7 · Smart-TV · F615–704

**Bild und Text.** Frontaler Smart-TV mit sichtbarem Rahmen und Standfuß. Darauf die komplette klassische Serienbibliothek aus `classic-series.png`. **„Serien am Smart-TV.“**

**Bewegung.** Der Fernseher steht bereits auf dem Schnitt und setzt sich über **12 Frames** von 98 auf 100 Prozent mit `easeOutCubic`. Danach hat die Serienbibliothek fast **2,6 Sekunden** Standzeit. Ein einzelner Katalogzustand lässt das Gerät und die Oberfläche zusammen wirken.

**16:9.** TV-Display **1216 × 684** (352/156). **9:16.** TV-Display **832 × 468** (88/468), mit Titel darüber und klar sichtbarem Standfuß darunter.

**Ton.** Ein warmer Akkord auf B41. Die nächsten Schläge bleiben in der Begleitung.

### 8 · Geräte · F705–764

**Bild und Text.** Der Fernseher behält denselben Serien-Screen. Ein Laptop zeigt die klassische Windows-Startseite. Ein Handy im Querformat zeigt den echten Android-Screen `phone-home.png`. **„Vom Fernseher bis zum Handy.“**

**Bewegung.** Ab F705 fährt der TV als ganzes Gerät über **15 Frames** mit `easeInOutCubic` an seine Position in der Gruppe. Auf F720 erscheinen Laptop und Handy mit **12 Frames** Einblendung und **8 px** vertikalem Setzen, `easeOutCubic`. Die Displays überdecken einander auch während der Bewegung nicht.

**16:9.** TV **928 × 522** (690/186), Laptop **544 × 306** (100/392), Handy **324 × 162** (1492/775). **9:16.** TV **800 × 450** (104/406), darunter Laptop **448 × 252** (88/966) und Handy **312 × 156** (604/986). Der Titel steht zweizeilig über der Gruppe. Der native Handy-Screen behält sein **2:1-Format**.

**Ton.** Auf B47 trägt ein gehaltener Basston die Bewegung des Fernsehers. Auf B48 kommt ein heller, kurzer gezupfter Ton für beide kleinen Geräte hinzu.

### 9 · Endkarte · F765–884

**Bild und Text.** Logo, danach in dieser Reihenfolge:

> **Dado Player**  
> **7 Tage kostenlos testen**  
> dadoplayer.netlify.app  
> Keine Sender enthalten. Eigene Playlist erforderlich.

**Bewegung.** Die gesamte Karte steht ab F765 für **4 Sekunden**. Nur das Licht hinter dem Logo klingt über **18 Frames** mit `easeOutCubic` auf. Name, Angebot, URL und Hinweis bleiben fest.

**16:9.** Zentrierte Gruppe, Logo 140 px, Angebot 60 px, URL 50 px, Hinweis 38 px. **9:16.** Gruppe um x=504, Logo 148 px, Angebot 58 px, URL 50 px, Hinweis 44 px auf zwei Zeilen. Alle Zeilen stehen zwischen y=350 und y=1080.

**Ton.** Der Puls endet auf B51. Ein heller Zweiklang auf B51 und B52 trägt die Karte, danach klingt der Hall bis F885 aus.

## Risiken und Lösungen

| Risiko | Lösung |
|---|---|
| **Testbild in der Live-Vorschau** | Die Demo-Illustrationen ersetzen ausschließlich den Bildinhalt der Vorschau. Sendername und EPG werden im selben Demo-Zustand erfasst oder gesetzt. „LIVE · DEMO“ bleibt sichtbar, und die Endkarte erklärt das Playlist-Modell. |
| **„Buy me a coffee“ und Beta-Versionszeile auf Windows** | Für die klassische Windows-Startseite ist eine saubere Demo-Aufnahme im selben Seitenverhältnis eingeplant. Die Aufnahme für den Vergleich verwendet dieselbe Demo-Bibliothek wie die moderne Startseite. So bleiben Kopfzeile und Rand vollständig erhalten. |
| **Kleine UI-Schrift in 9:16** | Bei 360 px Darstellungsbreite ist der 832-px-Screen effektiv rund 277 px breit. Sendername, Programm, Moduswahl und Angebot stehen deshalb zusätzlich als große Filmtypografie. Vor Freigabe die 360-px-Ansicht mit den vorgesehenen Feed-Einblendungen prüfen. |
| **Vierer-Raster im vorhandenen Material** | `multiview.png` wird ausgespart. Die Szene verwendet ausschließlich zwei Fenster und zwei Illustrationen. Beide Fenster und der Hinweis „Je nach Gerät“ bleiben bis zum Schnitt sichtbar. |
| **Uneindeutige Fortschritts- oder Leistungsversprechen** | Ein klar erkennbarer Klick führt in die Filmauswahl. Der Film verzichtet auf Benchmarks, Zeitmessungen und Ressourcenwerte. Die Rust-Zeile nennt ausdrücklich Windows, Android und iOS und endet vor dem Smart-TV-Shot. |

**Warum der Rhythmus trägt.** Die meisten Einstellungen haben genau eine Aktion. Dazwischen lässt das 120-BPM-Raster mehrere Schläge für denselben Bildzustand stehen. Der Modusvergleich bekommt 4,5 Sekunden, davon 2,4 Sekunden mit beiden Ansichten in Ruhe. Der Übergang aus der Live-Vorschau hält den Blick über zwei Szenen auf demselben Motiv. Die Endkarte hat vier volle Sekunden, während der Ton bereits ausklingt.