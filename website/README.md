# Website

Quelle von [dadoplayer.netlify.app](https://dadoplayer.netlify.app/). Die Seiten entstehen ohne Framework aus Vorlagen und werden als statische Dateien veröffentlicht.

| Datei | Inhalt |
| --- | --- |
| `copy/<sprache>.json` | Alle Texte, acht Sprachen mit denselben Feldern |
| `copy/datenschutz.de.html` | Maßgebliche deutsche Datenschutzhinweise |
| `build.mjs` | Vorlagen für Startseite, Downloads und Rechtstexte |
| `static/` | Gestaltung, Skripte, Schriften, Bilder und HTTP-Kopfzeilen |

Farben, Knöpfe und Felder stammen aus [`shared/brand.mjs`](../shared/brand.mjs). Dieselbe Datei gestaltet DadoPay, Dado Connect und die Verwaltung.

## Bauen

```powershell
node website/build.mjs
```

Das Ergebnis liegt in `website/dist`. Die Anschrift für das Impressum steht nur lokal in `website/.local/impressum.json` und gehört nicht ins Repository:

```json
{"lines": ["Straße und Hausnummer", "Postleitzahl und Ort"]}
```

Ohne diese Datei bricht der Build ab. Mit `--preview` entsteht ein Entwurf mit Platzhalter, der nicht veröffentlicht werden darf.

## Veröffentlichen

Mit angemeldeter Netlify-CLI zuerst einen Entwurf hochladen und ansehen, danach mit `--prod` veröffentlichen. Die Site-ID steht lokal in `.netlify/state.json`.

```powershell
npx netlify-cli deploy --no-build --dir website/dist --site <Site-ID>
```

## Gut zu wissen

- Die Downloads zeigen auf das neueste stabile Release. Erst die Auswahl „Beta“ fragt GitHub nach der aktuellen Beta. Neue App-Versionen brauchen deshalb keine neue Website.
- Sobald Multiview und Gerätesync stabil erschienen sind, die Beta-Hinweise in den Texten (`faq.a3`, `downloads.stableNote`) und die Marken in `build.mjs` entfernen.
- Sobald DadoPay Zahlungen annimmt, `unlock.demo` in allen Sprachen anpassen.
- Das Kontaktformular verarbeitet Netlify Forms unter dem Namen `kontakt`.