# Dado Player für LG webOS

Tizen, Tizen 5, Google TV und LG verwenden denselben Web-Client in `SmartTV/client`. Die IPK enthält dieselben Web-Dateien wie das aktuelle Samsung-Paket. Die Plattform bestimmt Fernbedienung, Paketformat und Videowiedergabe.

## Entwicklungsbuild

Die Basis ist webOS TV 5.0 oder neuer. Der Client ist für Chromium 63 kompiliert. LG setzt ab webOS TV 5.0 Chromium 68 oder neuer ein. Geräte- und Firmwaretests stehen separat. [LG-Web-Engine](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)

Aus dem Projektordner mit Node.js und Python ausführen.

```powershell
npm ci --prefix SmartTV/client
npm run build --prefix SmartTV/client
npm run package --prefix SmartTV/client
npm ci --ignore-scripts --prefix SmartTV/webos
npm run package --prefix SmartTV/webos
python scripts/webos_package.py Releases/Dado-Player-LG-TV.ipk Releases/Dado-Player-Tizen-0.8.6-unsigned.wgt
```

Der letzte Befehl vergleicht das IPK mit dem zur aktuellen Produktversion passenden modernen WGT. CI baut und prüft das LG-Paket bei Änderungen am gemeinsamen Client.

## Geräteprüfung

Das Entwicklungs-IPK lässt sich auf einem LG-Fernseher im Developer Mode installieren. Sobald der Fernseher als Ziel in der webOS CLI eingerichtet ist, installiert `ares-install --device <Name> Releases/Dado-Player-LG-TV.ipk` die App. [LG Developer Mode](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app)

Die App nutzt den HTML5-Videopfad des gemeinsamen Players. Container, Codecs und auswählbare Spuren hängen vom LG-Modell und Stream ab. M3U-/Xtream-Adressen und Programmdaten müssen für webOS über die Schnittstelle des Anbieters erreichbar sein. Bei einem blockierten Abruf sind dessen CORS-Freigaben maßgeblich. [LG-Streamingformate](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm) · [LG-FAQ zu CORS](https://webostv.developer.lge.com/faq)

Der Browser-Test prüft die LG-Erkennung, die Geräteanmeldung, Lizenzübernahme, Navigation und Wiedergabe einer H.264-Testdatei anhand einer kontrollierten Bibliothek. Für die Abnahme auf Hardware müssen Live-TV, Filme, Serien und die Magic Remote auf einem LG-Gerät getestet werden.
