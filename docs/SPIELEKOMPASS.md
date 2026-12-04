# Spielekompass

Der Spielekompass ist eine Kartei der eigenen Gesellschaftsspiele für die pädagogische Arbeit: mit Titelbild, Eckdaten, Einordnung und Filtern, die zu einer konkreten Gruppe passende Spiele finden.

## Ablauf

### Standard: kostenlos über die Claude-App und BoardGameGeek

Ohne Kosten je Spiel. Nur das Teilen an die Claude-App bleibt ein Handgriff (läuft über das eigene Claude-Abo).

1. Einmalig unter Einstellungen → „Verbindungen → BoardGameGeek“ einen App-Schlüssel eintragen. Er kostet nichts: mit dem eigenen BoardGameGeek-Konto unter boardgamegeek.com/applications eine nicht kommerzielle Anwendung anlegen und dort einen Token erzeugen. Das Passwort braucht die App nicht. Der Schlüssel bleibt nur auf diesem Gerät und steht in keiner Sicherung.
2. **Spiel fotografieren**, gern mehrere auf einmal. Die App speichert das Foto und schneidet vorläufig mittig zu; ein Zuschnitt von Hand ist nicht nötig.
3. Der Dialog „Mit Claude erkennen“ öffnet sich. „An Claude teilen“ gibt Fotos und Auftrag an die Claude-App (bis zu 10 Spiele auf einmal). Claude antwortet mit einem JSON-Block. In der Claude-App bei der Antwort auf „Kopieren“ tippen, zurück in den Spielekompass und „Antwort übernehmen“ tippen (steht im Hinweis „noch nicht erkannt“ und im Dialog). Auf iPhone/iPad einmal „Einfügen“ bestätigen. Ohne Zugriff auf die Zwischenablage: Antwort im Dialog von Hand einfügen, „Daten übernehmen“.
4. Die App schneidet das Titelbild nach Claudes Angabe auf die Schachtel zu und holt danach automatisch von BoardGameGeek: Spieleranzahl, beste Spielerzahl (Umfrage), Dauer, Alter, Komplexität, Verlag, Jahr und Mechaniken. Hat Claude die BGG-Nummer genannt, wird direkt nachgeschlagen, sonst nach dem Titel gesucht.
5. Fehlen Spielart oder Kompetenzen, leitet die App sie per Regeln ab (`js/components/game-bgg.js`): Kinderspiel nach BGG-Kategorie oder Alter, sonst nach Komplexität (unter 1,9 Familienspiel, unter 2,8 Kennerspiel, sonst Expertenspiel); Kompetenzen aus den Mechaniken (z. B. Kooperativ → Zusammenarbeit, Kommunikation, Frustrationstoleranz). Vorhandene Einordnungen bleiben erhalten.

### Regalfoto (Schachtelrücken)

1. „Regal fotografieren“ in der Kartei, bis zu 4 Fotos (`SHELF_MAX`). Es wird nichts zugeschnitten; die Fotos gehen nur an Claude.
2. Auftrag `shelfPrompt` (`"auftrag": "regal"`; über die Claude-App ab 1.18.0 mit `fullExtra()`, also je Grundspiel gleich `einsatz` und `politik`, lange Antworten als Datei): Claude liest jeden Rücken, ersetzt Erweiterungen durch ihr Grundspiel, nennt je Grundspiel einen Eintrag im üblichen Format ohne `kennung` und `zuschnitt`, dazu `gelesen` (Text auf dem Rücken), `erweiterungen_im_regal` und `bild_url` (am liebsten BGG, sonst eine freie Webquelle, siehe `IMAGE_RULE`). `unlesbar` zählt Rücken ohne Treffer.
3. `applyShelf` (game-ui.js): Gibt es das Spiel schon (gleiche BGG-Nummer oder gleicher Titel, auch BGG-Name; `findSameGame`), wird nichts angelegt, nur die Erweiterungen aus dem Regal dort abgehakt. Sonst neues Spiel mit `shelf: { at, seen }` und `check: true`, wenn `sicherheit` nicht „hoch“ ist. Danach Titelbild und BGG-Abgleich.
4. Mit BGG-Schlüssel: Ist der Treffer bei BGG eine Erweiterung (`type="boardgameexpansion"`, Grundspiel über `inbound="true"`), ersetzt die App ihn durch das Grundspiel bzw. hakt ihn am vorhandenen Grundspiel ab (nur bei Spielen vom Regalfoto).
5. Titelbild (`setCoverFromUrl`): als Kopie in IndexedDB, wenn der Bildserver es erlaubt (CORS); sonst nur `coverUrl` merken und das Bild direkt anzeigen (`referrerpolicy="no-referrer"`). Der BGG-Abgleich setzt bei Spielen ohne eigenes Foto ebenfalls das BGG-Titelbild.
6. „Antwort übernehmen“ in der Kartei erkennt Regal-Antworten auch, wenn der Dialog schon geschlossen ist.
7. Cover nachholen (`fetchShelfCovers`, ab 1.15.3): Neue Spiele ohne Bildadresse stehen in `noCover`. Danach öffnet sich „Bilder ergänzen“ mit genau diesen Spielen zuerst (`openImagesBatchDialog(store, { prefer })`); mit API-Schlüssel läuft der Bilder-Auftrag automatisch (`recognizeImages` in game-ai.js). Mit BGG-Schlüssel wartet die App vorher bis zu 30 s auf den Abgleich. Grund: Beim Regal mit vielen Schachteln lässt Claude die Bildsuche oft aus.
8. „Bitte prüfen“ (`check`): Hinweis an der Karte, Filter unter „Meine Labels“, in der Ansicht „Passt“ (setzt `check: false`), „Korrigieren“ (Speichern setzt `check: false`) und „Nicht meins, löschen“.

Auch ohne Foto: „Ohne Foto“ → nur den Titel eintragen → BoardGameGeek ergänzt den Rest.
Fakten von BoardGameGeek überschreiben die Angaben aus der Antwort; nur das Alter der (deutschen) Schachtel hat Vorrang. Texte von BoardGameGeek übernimmt die App nicht. Zwischen zwei Abfragen liegen mindestens 1,5 Sekunden. Nicht gefunden? Oft hilft der englische Originaltitel, dann im Spiel „Erneut abgleichen“.

Offen: Ob BoardGameGeek Abfragen direkt aus dem Browser zulässt (CORS), ließ sich vorab nicht prüfen. Falls nicht, zeigt die App das als Fehler an; dann braucht es später eine Weiterleitung über den Heimserver.

### Optional: vollautomatisch mit der Claude API (kostenpflichtig)

1. Unter Einstellungen → „Verbindungen → Claude API“ einen API-Schlüssel der Claude Console eintragen (console.anthropic.com → API Keys, Guthaben nötig).
2. **Spiel fotografieren**. Im Hintergrund, Spiel für Spiel (etwa 1 bis 2 Minuten je Spiel, App geöffnet lassen), erkennt Claude das Spiel, recherchiert per Websuche zuerst auf BoardGameGeek, ordnet ein und nennt den Zuschnitt. Mit BGG-Schlüssel folgt danach noch der Abgleich.
3. Wird die App mittendrin geschlossen, geht es beim nächsten Öffnen weiter. Fehler stehen am Spiel, mit „Erneut versuchen“.

Kosten: Modell `claude-opus-5-5` mit Websuche, grob 5 bis 20 Cent je Spiel (Schätzung).

Passt ein Zuschnitt nicht, im Spiel „Zuschnitt anpassen“ tippen (nutzt das gespeicherte Originalfoto; Finger, zwei Finger oder Regler, Format Quadrat, Hoch oder Quer, drehen).

### Als App auf iPad und iPhone

In Safari die Adresse des Spielekompass öffnen → Teilen → „Zum Home-Bildschirm“. Die App heißt „Spielekompass“, hat ein eigenes Symbol und startet direkt in der Kartei.
Wichtig: Jede Home-Bildschirm-App hat ihren eigenen Speicher. Spiele zwischen Geräten oder aus der früheren Spielothek überträgt „Kartei exportieren / einspielen“.

## Filter

- **Gruppengröße**: Spiele, die diese Personenzahl erlauben. Passt sie zur idealen Gruppengröße, steht das an der Karte.
- **Jüngste Person**: Spiele, deren Altersangabe höchstens so hoch ist.
- **Verfügbare Zeit**: Spiele, deren kürzeste Dauer hineinpasst. Kann es länger dauern, steht das an der Karte.
- **Kompetenzen**: mindestens eine muss zutreffen. Spiele mit mehr Treffern stehen weiter oben („2 von 3 Zielen“).
- **Spielart**: Kinder-, Familien-, Kenner- oder Expertenspiel (mehrere wählbar).
- **Mechanik**: Alle gewählten müssen zutreffen.
- Fehlen einem Spiel Angaben, schließt der Filter es nicht aus.
- **Erweiterungen** (in der Ansicht eines Spiels als Zusammenfassung, ganze Liste im Pop-up): Liste der veröffentlichten Erweiterungen aus Claudes Antwort und BoardGameGeek, ankreuzen, was vorhanden ist. Gespeichert als `expansions: [{ key, name, bggId, year, owned, source }]`.
- **Sammel-Auftrag Erweiterungen** (Hinweis in der Kartei): Text-Auftrag für bis zu 15 erkannte Spiele ohne Liste (`expansionsAt` fehlt und `expansions` leer). Antwortformat wie unten, aber mit `"auftrag": "erweiterungen"` und je Spiel nur `kennung` und `erweiterungen`. In diesem Modus übernimmt die App nur die Erweiterungen und setzt `expansionsAt`; es folgt kein erneuter BGG-Abgleich.
- **Robustes Einlesen**: Ist eine Antwort abgeschnitten (fehlendes Ende), übernimmt die App alle vollständigen Einträge der Liste `spiele`; der Rest bleibt offen. HTML-Zeichen (`&amp;`, `&quot;` …), die beim Kopieren entstehen, werden zurückverwandelt.
- **Meine Labels**: eigene Markierungen (Favorit, Bald wieder spielen, Zur nächsten Runde mitbringen, Noch nie gespielt, Fliegt aus der Sammlung). Eines der gewählten reicht.
- **Verfügbare Zeit** von 15 Minuten bis 8 Stunden.
- Der Filterbereich lässt sich mit einem Tipp auf die Überschrift ein- und ausklappen; gesetzte Filter wirken weiter.
- **Alle Filter zurücksetzen** (oben und unten im Filterbereich) setzt alles mit einem Tipp zurück; die Zahl in Klammern zeigt, wie viele Filter gerade gesetzt sind.

## Spielen: Verleih, Protokoll, Abend, Am Tisch

- **Personen und Gruppen** (`people`): `{ name, kind: 'person' | 'group' }`. Werden in den Dialogen mit „+ Neu“ angelegt, unter Einstellungen gelöscht. Für Kinder- und Jugendgruppen Gruppennamen statt Kindernamen.
- **Ausleihliste** (Kartei oben „Ausleihliste“, Einstellungen → Spiele verleihen): verliehene Spiele, am längsten weg zuerst, mit Name, seit, zurück bis, Hinweis „überfällig“, Knopf „Ist zurück“; darunter „Früher ausgeliehen“ aus `loanLog` (je Spiel bis 20 Einträge `{ name, personId, since, back, viaLink }`, neueste zuerst; geschrieben von „Ist zurück“ und beim Ersetzen durch eine angenommene Anfrage). Logik in `loanOverview` / `addLoanLog` (`play-data.js`).
- **Verleih** am Spiel: `loan: { personId, name, since, remindDays, snoozeUntil, until?, viaLink? }`. `until` = vereinbartes Rückgabedatum (aus einer Ausleihanfrage), `viaLink` = über den Verleih-Link angenommen. Erinnerung, wenn `remindDays` seit `since` vergangen sind und `snoozeUntil` nicht in der Zukunft liegt. „Später“ setzt `snoozeUntil` eine Woche weiter.
- **Protokoll** (`plays`): `{ gameId, date, people, names, eveningId?, scores?, winner?, minutes? }`. `minutes` = gemessene Spielzeit (mit Aufbau, ohne Erklären), aus „Heute gespielt“ oder „Am Tisch“ (Zeit seit dem ersten Zug bzw. Punkt). „Heute gespielt“, „So gespielt“ (Abend) und „Spiel beenden“ (Am Tisch) schreiben hier hinein.
- **Was spiele ich heute?**: Zufall unter den Spielen, die zu Zeit, Personen und Optionen passen; verliehene Spiele sind ausgenommen. Die letzte Wahl merkt sich das Gerät (`leeway-spielekompass-heute`).
- **Spieleabend** (`evenings`): `{ date, from, to, players, youngest, experience, groupId, mainGameId, explain, slots: [{ kind, minutes, gameId, locked, explain }], playedAt }`. `explain`: Regeln erklären „neu“ (Standard), „immer“ oder „nie“; am Baustein die eingeplanten Minuten fürs Erklären. Bausteine: ankommen, haupt, zweites, pause, absacker, spiel. Der Plan nutzt das Zeitfenster (unter 75 Minuten ohne Ankommen und Absacker, Pause ab 2 Stunden), meidet Spiele, die die gewählte Gruppe in den letzten Wochen gespielt hat, und wählt zufällig unter den fünf besten Treffern.
- **Realistische Spielzeit** (`estimateDuration` in `play-data.js`): Der Planer rechnet nicht mit der Schachtel. Reihenfolge: eigene Angabe am Spiel (`ownMinutes`) → Median der gemessenen Partien (an die Personenzahl angepasst, je Person etwa 10 %, nicht bei Party- und Teamspielen) → Schätzung von Claude (`realMinutes` für 4 Personen, `explainMinutes`) → Formel: Schachtel (passend zur Personenzahl) × (1 + (Komplexität − 1) × 0,45), kooperativ × 1,1, plus Aufbau 2 + (Komplexität − 1) × 6 Min. Ohne BGG-Komplexität gilt ein Wert nach Spielart (Kinder 1,2, Familie 1,6, Kenner 2,4, Experte 3,4). Gelegenheitsspielende × 1,15, Vielspielende × 0,9 (nicht bei eigenen und gemessenen Werten). Neue Spiele (mit Gruppe: noch nie mit ihr gespielt, sonst noch nie gespielt) bekommen Erklärzeit, Formel 5 + (Komplexität − 1) × 12 Min. Beispiele: Pandemie (Schachtel 45, Komplexität 2,4) ≈ 90 Min. + 20 Min. Erklären; T.I.M.E Stories (90, 2,2) ≈ 160 + 20 Min.
- **Einsatzkarte (ab 1.16.0)**: Feld `einsatz` am Spiel = `{ kurz, rolle, stolpersteine, fragen[], anpassung, varianten: [{ stufe, text, ziel, minuten }], barriere: { <bereich>: { stufe, text } }, material: [{ text, detail }], at, edited }`. Stufen der Varianten: `einstieg`, `original`, `profi`, `kooperativ` (`VARIANTS`). Bereiche der Barrierefreiheit (`BARRIERS`): `lesen`, `sprache`, `farben`, `motorik`, `reize`, `konkurrenz`, je Stufe `gut`/`mittel`/`schwer`. Der Kartei-Filter „Barrierefreiheit“ (`filter.barriers`, `barrierFits`) trifft zu bei `gut` (bei `konkurrenz` auch `mittel`); Spiele ohne Angabe fallen heraus. Sammel-Auftrag `einsatzPrompt` (`"auftrag": "einsatz"`, je Spiel `{kennung, einsatz}`, 4 je Auftrag; aus der Detailansicht nur für dieses Spiel, mit API-Schlüssel auch automatisch). Die automatische Erkennung (API) und der Auftrag für ein einzelnes Foto fragen `einsatz` mit ab. Eine über „Anpassen“ geänderte Einsatzkarte (`edited`) überschreibt die Erkennung nicht. Anzeige in `components/einsatz-ui.js`: Einsatzkarte, Varianten und Barrierefreiheit als `<details>` eingeklappt (Einsatzkarte offen, solange keine da ist; Zustand je Spiel über `keepFolds`); „Als PDF drucken“ über `window.print()` mit eigener Druckansicht (`#print-sheet`). Verleihen: Checkliste aus `material` (nicht abgehakte Teile → `loan.ausgabe.fehlt`). „Ist zurück“ (`openReturnDialog`): nur Notiz zu fehlenden Teilen (`missingNote`) und Rückmeldung (`feedback[]`, mit Datum und Name). Im Verleih-Link: Spalte 28 = `einsatzRow` (kurze Schlüssel `k r s f a v b`, ohne Material, Notizen und Rückmeldungen).
- **Spielzeiten von Claude** (Reiter „Abend“): Sammel-Auftrag für bis zu 20 Spiele ohne eigene Angabe und ohne Schätzung, `"auftrag": "spielzeit"`, je Spiel `{"kennung", "dauer_realistisch", "erklaeren"}`. Übernommen werden nur diese Werte. Auch die normale Erkennung fragt `dauer_realistisch` und `erklaeren` mit ab.
- **Am Tisch**: Stand der Partie nur auf dem Gerät (`leeway-spielekompass-tisch`). Wertungskategorien werden am Spiel gespeichert (`scoreCats`).

## Verleih-Link

- **Kurzer Link (ab 1.13.0, Standard)**: `leihen.html#k.<Kennung>.<Schlüssel>`. Kennung (12 Zeichen) und AES-GCM-Schlüssel (256 Bit, base64url) entstehen einmal und bleiben auf dem Gerät (`localStorage` unter `leeway-spielekompass-github`, zusammen mit GitHub-Schlüssel, Repo und Zweig; nie in Sicherungen). „Link aktualisieren“ packt die Momentaufnahme wie beim langen Link (`pack`), verschlüsselt sie (`SK1.<iv>.<Daten>`) und schreibt sie über die GitHub-API (`PUT /repos/{repo}/contents/verleih/<Kennung>.txt`, bei vorhandener Datei mit `sha`) in den Standardzweig. statichost.eu baut daraus die Website. Die Gast-Seite holt `verleih/<Kennung>.txt` von derselben Website und entschlüsselt mit dem Schlüssel aus dem Link. Ab 1.13.1 hat der Link einen vierten Teil (base64url von `name/repo/zweig`): Liefert die Website die Datei nicht oder nicht im Format `SK1.` (manche Hoster schicken dann die Startseite), holt die Gast-Seite sie von `raw.githubusercontent.com`. Ab 1.14.2 liest die Gast-Seite zuerst von `raw.githubusercontent.com` (mit `?t=`, ohne Referrer und Cookies) und nur ersatzweise von der Website: Die Website lieferte nach dem Aktualisieren teils lange einen alten Stand aus, Gäste sahen dann alte Daten ohne Beschreibungen. Links ohne vierten Teil lesen nur von der Website. Der Service Worker speichert `verleih/` nie zwischen. Nach dem Hochladen prüft die App alle 10 s (höchstens 5 Min.), ob GitHub die neue Datei ausliefert (`isLiveRaw`). Ab 1.15.0 Cover: `publishShort` nimmt die Bildadresse jeder Zeile (Spalte 15), lädt das Bild (CORS nötig), verkleinert auf 400 px JPEG, verschlüsselt es (`SK1B.<iv>.<Daten>`) und legt es unter `verleih/<Kennung>/<Name>.txt` ab; Name = erste 16 Zeichen von base64url(SHA-256(Schlüssel|Adresse)). Vorhandene Namen liest die App aus `contents/verleih/<Kennung>`. Kartei und neue Cover gehen als ein Commit über die Git-Daten-Schnittstelle (Bäume zu je 20 Dateien, dann Commit, dann Zweig verschieben; bei Konflikt bis zu 3 Versuche). In der Zeile steht dann `@<Name>` statt der Adresse, nicht übernommene Cover leer. Die Gast-Seite lädt `@`-Cover lazy (IntersectionObserver, 4 gleichzeitig) aus raw.githubusercontent.com bzw. der Website und zeigt sie als Blob-Adresse. Eigene Fotos (IndexedDB) werden nie hochgeladen. Ab 1.15.1: Bilder, die der Browser nicht kopieren darf (CORS, z. B. cf.geekdo-images.com), kommen als Auftrag `verleih/<Kennung>/auftrag.txt` (= seal({ v, jobs: [{ name, url }] }) mit dem Link-Schlüssel) ins selbe Commit; alle gewünschten Cover stehen sofort als `@<Name>` in der Kartei. Die Action `.github/workflows/verleih-cover.yml` startet bei Änderungen an `auftrag.txt`, führt `tools/verleih-cover.mjs` aus (Geheimnis `VERLEIH_SCHLUESSEL` = Link-Schlüssel, ImageMagick verkleinert auf 400 px), legt fehlende Cover ab und schreibt `status.json` (`stand`: fertig/kein-schluessel/schluessel-falsch, Zahlen, `at`). Die App liest den Stand über raw.githubusercontent.com und zeigt die Einrichtung mit Kopier-Knöpfen. Commits der Action über `GITHUB_TOKEN` lösen keinen neuen Lauf aus. Fehlende Beschreibungen ergänzt der Sammel-Auftrag `texte` (`textsPrompt`, füllt nur leere Felder `description`/`pedagogy`).
- **GitHub-Schlüssel**: fein begrenzt (github.com/settings/personal-access-tokens/new), nur das Spielekompass-Repo, nur „Contents: Read and write“. `connectGithub` sucht über `/user/repos` ein Repo mit „spielekompass“ im Namen (oder das einzige mit Schreibrecht), sonst Repo von Hand.
- **Langer Link (Notlösung ohne GitHub)**: wie bisher, ohne Beschreibungen (`kurz: true`).


- **Link erzeugen** (Einstellungen → Verbindungen → Verleih-Link): Überschrift für Gäste und optional ein Kontakt (Handynummer oder E-Mail) für Anfragen. Beides bleibt nur auf dem Gerät (`localStorage` unter `leeway-spielekompass-verleih`) und steht im Link.
- **Inhalt des Links**: `leihen.html#<Code>`. Code = `z` + base64url(deflate-raw(JSON)), bei Browsern ohne `CompressionStream` `j` + base64url(JSON). JSON: `{ v: 1, t: Überschrift, k: Kontakt, d: Stand, g: [[kurzeKennung, Titel, SpielerMin, SpielerMax, DauerMin, DauerMax, Alter, Spielart, Mechaniken, Kompetenzen, verliehen 1/0, zurück bis, beste Spielerzahl, Jahr, BGG-Nummer, Bild, Verlag, Beschreibung, Pädagogik, Komplexität, Video-Adresse, Video-Kanal, [vorhandene Erweiterungen]], …] }`. Ab 1.12.0 zusätzlich [Schlagworte], echte Dauer (eigene Angabe, sonst Schätzung von Claude), Erklärzeit; ab 1.14.1 [Quellen] (nur https, ohne die BGG-Seite, höchstens 6). Der kurze Link über GitHub enthält immer alle Spalten (eine alte Einstellung `kurz` aus 1.11.0 wird beim Aktualisieren gelöscht). Die Spalten ab Verlag (`detailRow`) entfallen beim „Kurzen Link“; Texte werden auf 900 Zeichen gekürzt, Video nur mit https. Ältere Links ohne diese Spalten bleiben lesbar. Bild = Adresse bei BoardGameGeek ohne `https://cf.geekdo-images.com/`, bei anderen Quellen die ganze https-Adresse (Feld `bggImage` am Spiel, trotz Namen jede Bildquelle aus dem Web; sonst `coverUrl` mit `coverSource: 'bgg'`). Die Gast-Seite lässt nur https zu und nennt die Bildserver im Hinweis unten. `bggImage` setzt der BGG-Abgleich (Vorschaubild `thumbnail`, sonst `image`), auch bei Spielen mit eigenem Foto, und `setCoverFromUrl`. Beim Erzeugen holt die App fehlende Adressen für Spiele mit BGG-Nummer gesammelt (`/thing?id=…`, 20 je Abfrage), wenn BoardGameGeek verbunden ist. Kurze Kennung = die ersten 8 Zeichen der Spiel-ID ohne Bindestriche. Nicht enthalten: eigene Fotos, Notizen, Labels, Namen, Ausleihliste, Protokoll, Abende, Beispielspiele. Kurzer Link: etwa 3–6 Tsd. Zeichen je 100 Spiele, mit Bildern etwa 8–9 Tsd.; mit allen Infos je nach Textlänge deutlich mehr (gepackt).
- **Gast-Seite** `leihen.html` (`js/leihen.js`): Suche, Gruppengröße, Alter, Zeit, Kompetenzen, Spielart, „Nur freie Spiele“. „Ausleihe anfragen“ fragt Name, Von, Bis und eine Nachricht ab und baut daraus eine fertige Nachricht mit Anfrage-Link. Verschicken über Teilen-Menü, WhatsApp (`wa.me`, Nummer mit führender 0 wird als deutsche Nummer gelesen), SMS oder E-Mail, oder Text kopieren. Auf dem Gerät des Gastes bleiben nur der Name (`leeway-spielekompass-gast`) und der Ausleihkorb (`leeway-spielekompass-gast-korb`, je Kartei die gemerkten Kennungen).
- **Ausleihkorb** (ab 1.14.0): „Merken“ an jeder Karte und in der Detailansicht, Leiste unten mit „Ansehen und anfragen“. Im Korb lassen sich Spiele herausnehmen; „N Spiele anfragen“ baut eine Nachricht mit allen Titeln. Der Anfrage-Code enthält dann zusätzlich `gs: [[Kennung, Titel], …]` (höchstens 30); `g`/`t` bleiben das erste Spiel, damit ältere Fassungen die Anfrage noch lesen. Beim Besitzer zeigt „Gesammelte Ausleihanfrage“ alle Spiele zum Abhaken; jedes angehakte wird wie eine Einzelanfrage angenommen (`acceptAnfrage(store, a, item)`). Nach dem Verschicken verlassen die angefragten Spiele den Korb.
- **Anfrage-Link**: `index.html#/anfrage/<Code>`, Code wie oben mit `{ v, g: kurzeKennung, t: Titel, n: Name, von, bis, m: Nachricht, at }`. Öffnet die Kartei mit dem Dialog „Ausleihanfrage“. Öffnet er sich nicht in der installierten App (iPhone öffnet Links in Safari), die Nachricht kopieren und „Anfrage übernehmen“ tippen oder sie von Hand einfügen; die App sucht den Code im Text.
- **Annehmen**: Person anlegen bzw. finden, `loan` mit `since` = heute oder späterer Beginn, `until` = Ende, Erinnerung einen Tag nach dem Ende. Ein bestehender Verleih wird ersetzt (der Dialog warnt vorher).
- **Bilder ohne BGG-Schlüssel**: Alle Aufträge an Claude (Foto, Regalfoto, automatische Erkennung) fragen `bild_url` ab: per Websuche, am liebsten `og:image` der BGG-Seite, sonst eine frei zugängliche Seite (Verlag, Wikimedia, Händler); geprüft mit `cleanWebImageUrl` (nur https, keine Zugangsdaten, keine lokalen Adressen). Für vorhandene Spiele: Sammel-Auftrag „Bilder ergänzen“ im Block Verleih-Link (`imagesPrompt`, `"auftrag": "bilder"`, je Spiel `{kennung, bgg_id, bild_url}`, 20 je Auftrag). Übernommen werden nur Bildadresse und, falls noch keine da ist, die BGG-Nummer; ohne eigenes Foto wird das Bild auch Titelbild.
- **Grenzen**: Momentaufnahme, keine echte Reservierung. Wer den Link später öffnet, sieht den alten Stand; bei Bedarf neuen Link schicken.

## Datenflüsse

- Fremde Dienste nur mit eigenem Schlüssel und nur, wenn eingeschaltet.
- Mit Schlüssel gehen das verkleinerte Foto (höchstens 1568 Pixel) bzw. der Titel direkt vom Gerät an `api.anthropic.com`. Die Websuche führt Claude auf den Servern von Anthropic aus.
- Ohne Claude-Schlüssel sendet die App keine Fotos; die Weitergabe an die Claude-App läuft über das Teilen-Menü.
- Verleih-Link: Die App überträgt nichts (außer der Abfrage fehlender Bildadressen bei BoardGameGeek, wenn verbunden). Die Gast-Seite lädt Titelbilder direkt von `cf.geekdo-images.com`. Der Code steht hinter „#“ und wird vom Browser nie an den Webhoster geschickt. Nachrichten verschicken Gäste selbst über ihre eigenen Apps.
- Mit BoardGameGeek-Schlüssel gehen Titel bzw. BGG-Nummer und der Schlüssel (Bearer-Token) direkt vom Gerät an `boardgamegeek.com/xmlapi2` (`/search`, `/thing?stats=1`), keine Fotos.

## Speicherung

- Angaben zu den Spielen: Datenbereich `games` im Speicherplatz `leeway-spielekompass` (`localStorage`), dazu `people`, `plays` und `evenings`.
- Fotos: Gerätedatenbank des Browsers (IndexedDB, Datenbank `leeway-spielekompass-bilder`). Titelbild unter der ID des Spiels, das Originalfoto (für Zuschnitt und Erkennung) unter `<ID>:original`.
- Schlüssel: `localStorage` unter `leeway-spielekompass-schluessel` (Claude API) und `leeway-spielekompass-bgg` (BoardGameGeek), nie in Sicherungen.
- Stand des Abgleichs je Spiel: `bgg: { status: 'queued' | 'running' | 'done' | 'notfound' | 'error', error, at }`.
- „Kartei exportieren“ (in der Kartei und unter Einstellungen) erzeugt eine Datei mit Angaben und Fotos (`{ app: "leeway-spielekompass", format: 1, games, images, people, plays, evenings }`). Beim Einspielen gewinnt die neuere Fassung eines Spiels.
- Eingespielt werden außerdem Karteien der früheren Spielothek (`app: "leeway-spielothek"`) und Sicherungen des LEEWAY Workspace (`app: "leeway-workspace"`, nur `collections.games`, ohne Fotos).

## Politische Bildung (ab 1.17.0)

- **Perspektive**: Einstellung `perspektive` (`paed`/`pol`), Klasse `persp-pol` am `html`-Element setzt den Akzent `--pol`. Module mit `perspective` erscheinen nur in ihrer Perspektive (`abend` pädagogisch, `einheiten` politisch).
- **Feld `politik` am Spiel**: `{ eignung: gut|bedingt|nicht, begruendung, dimensionen, themen, modi, kontrovers, settings, alter, kern, lernziel, debriefing: { erleben|analysieren|uebertragen|urteilen: [{ frage, ziel }] }, nachfrage, kontroversen, interventionen: [{ titel, text }], leitung, anknuepfung, edited, at }`. Begriffe in `js/components/politik-data.js`. `edited` schützt vor Überschreiben.
- **Ansicht**: In `pol` zeigt die Kartei nur Spiele mit `eignung` gut oder bedingt (gut zuerst). Nicht geprüfte zählen im Prüf-Balken, nicht geeignete stehen mit Begründung in „Ausgeblendet“.
- **Einheiten**: Datenbereich `units`: `{ title, setting, alter, gruppe, lernziel, dimensionen, themen, kontrovers, schritte: [{ minuten, titel, text, gameId, intervention }], material }`.
- **Verleih-Link**: `detailRow` hängt die politische Karte als Spalte an (volle Zeile 29 Spalten). `data.u` enthält Einheiten, deren Spiele alle im Link stehen (nicht beim kurzen Link). Die Gast-Perspektive bleibt in `leeway-spielekompass-gast-perspektive`.

## Antwortformat (für Claude)

```json
{"spielekompass-antwort": 1, "spiele": [
  {"kennung": "…", "titel": "…", "verlag": "…", "jahr": 2015,
   "spieler_min": 2, "spieler_max": 8, "spieler_ideal": "4-6",
   "dauer_min": 15, "dauer_max": 30, "dauer_realistisch": 40, "erklaeren": 10, "alter_ab": 10, "komplexitaet": 1.8,
   "bgg_id": 178900, "kategorie": "familie", "mechaniken": ["party"], "kompetenzen": ["kommunikation"],
   "schlagworte": [], "beschreibung": "…", "paedagogik": "…", "sicherheit": "hoch",
   "erklaervideo": "https://www.youtube.com/watch?v=…", "erklaervideo_kanal": "…",
   "erweiterungen": [{"name": "…", "bgg_id": 123456, "jahr": 2018}],
   "quellen": ["https://…"], "zuschnitt": {"x": 0.1, "y": 0.05, "breite": 0.8, "hoehe": 0.9}}
]}
```

- Antworten mit der alten Kennzeichnung `spielothek-antwort` werden ebenfalls verstanden.
- Deutsche Anführungszeichen („…“) im Text sind erlaubt.
- Fehlt die `kennung`, wird im Dialog nach Reihenfolge zugeordnet. „Antwort übernehmen“ außerhalb des Dialogs ordnet nur über die Kennung zu.
- `zuschnitt` gibt den Bereich der Schachtel als Anteile des Fotos an (nur automatisch genutzt). Quellen werden nur als `https://`-Adressen übernommen.
- Mechaniken und Kompetenzen dürfen als Kennung oder Bezeichnung kommen („Kooperativ“). Unbekannte Begriffe werden zu Schlagworten.
- Die Listen der Kennungen stehen in `js/components/game-data.js` (`CATEGORIES`, `MECHANICS`, `COMPETENCES`).
- **Politische Prüfung**: `{"spielekompass-antwort": 1, "auftrag": "politik", "spiele": [{"kennung": "…", "politik": {"eignung": "gut", "begruendung": "…", "dimensionen": ["politics"], "themen": ["macht"], "kontrovers": "hoch", "settings": ["unterricht90"], "kern": "…", "lernziel": "…", "debriefing": {"erleben": [{"frage": "…", "ziel": "…"}], "analysieren": […], "uebertragen": […], "urteilen": […]}, "nachfrage": "…", "kontroversen": "…", "interventionen": [{"titel": "…", "text": "…"}], "leitung": "…", "anknuepfung": "…"}}]}`. Bei `nicht` reicht `eignung` und `begruendung`. Übernimmt nur `politik`, eigene Änderungen bleiben.
- **Alles ergänzen (ab 1.18.0)**: `{"spielekompass-antwort": 1, "auftrag": "komplett", "spiele": [{"kennung": "…", "bgg_id": 1, "bild_url": "…", "einsatz": {…}, "politik": {…}}]}`. Je Spiel nur die Teile, die im Auftrag hinter „bitte“ stehen (`missingParts` in `js/components/komplett.js`: `bild`, `einsatz`, `politik`). Übernommen wird nur, was dem Spiel noch fehlt; `edited` schützt. Auch als Datei über „Antwort-Datei wählen“ oder „Kartei einspielen“.
- **Einheit**: `{"spielekompass-antwort": 1, "auftrag": "einheit", "einheit": {"titel": "…", "setting": "unterricht90", "lernziel": "…", "schritte": [{"minuten": 10, "titel": "…", "text": "…", "kennung": "…", "intervention": "…"}]}}` legt eine neue Einheit an.

## Alles in einem Durchgang (ab 1.18.0)
- Regalfoto, Erkennen per Foto und automatische Erkennung fragen Einordnung, Cover (`bild_url`), Einsatzkarte und politische Einordnung in **einem** Auftrag ab (`fullExtra` aus `komplett.js` als `extra` an `shelfPrompt`, `recognitionPrompt`, `autoPrompt`). Ausnahme: Regalfoto über die Claude API bleibt schlank, dort läuft danach automatisch die Ergänzung.
- Fehlt danach noch etwas (Claude lässt bei vielen Schachteln gern Teile aus), holt `fillMissing` es nur für diese Spiele: mit API-Schlüssel im Hintergrund (`enqueueKomplett`, 3 Spiele je Anfrage, nacheinander), sonst ein Dialog „Alles ergänzen“ mit dem Auftrag `komplett`.
- Sammel-Dialoge (`openTextBatchDialog`) öffnen sich nach dem Übernehmen gleich wieder mit den nächsten Spielen, solange noch welche offen sind und die Runde etwas gebracht hat. Je Runde 8 Spiele (Einsatz, Politik, Alles ergänzen). Alle Dialoge haben „Antwort-Datei wählen“.
- In der Kartei ersetzt der Hinweis „Bei N Spielen fehlt noch etwas“ mit „Alles ergänzen“ den früheren Einsatzkarten-Hinweis.
