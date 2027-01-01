# Sport in der nativen App · 01.01.2027

- [x] Erkennung in `src/sport.rs` ohne neue Abhängigkeit. Alle acht Gruppen aus `sport.test.ts` bestehen lokal, einschließlich der 120.000 Sendungen. Als Nächstes folgen die sitzungsgebundenen Programmabfragen und die Ansicht.

Die native Ansicht und die vier Menüwege sind eingebunden. Die EPG-Abfragen laufen nur für Sportsender mit Kennung, gruppiert mit 40 Sendungen je Anfrage und 180 Kennungen je Schritt, maximal vier parallel. Nach vier aufeinanderfolgenden Fehlern endet die Abfrage. Der Cache gehört zur Anmeldung und gilt 30 Minuten. Bei M3U werden tvg-id und die XMLTV-Adresse gelesen, Spiele kommen nur aus datierten Sendernamen.

Stand der Prüfung: cargo check --locked --lib ist grün. Nächster Schritt sind die Fokus- und Bildprüfungen, danach die Abschlusstests.
