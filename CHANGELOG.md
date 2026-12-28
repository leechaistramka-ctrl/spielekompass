# Änderungsprotokoll

## 1.20.2 – 28.12.2026
- **A–Z-Leiste** zuverlässiger: Nach ein paar Sprüngen reagierte sie auf iPhone und iPad teils nicht mehr. Safari meldet das Antippen fest stehender Leisten an manchen Stellen der Seite nicht vollständig; die Leiste hört jetzt auf mehrere Signale. Außerdem ist die Fläche zum Antippen breiter, und auch ein Tipp knapp daneben zählt

## 1.20.1 – 16.12.2026
- Fehler behoben: „Als PDF sichern“ bei der Kurzanleitung tat in der installierten App auf iPhone und iPad nichts, weil der Druckdialog dort nicht aufgeht. Jetzt erzeugt die App selbst eine PDF-Datei „Kurzanleitung <Spiel>.pdf“ und öffnet das Teilen-Menü: dort „In Dateien sichern“, AirDrop oder „Drucken“ wählen. Am Computer wird die Datei heruntergeladen
- **Gäste im Verleih-Link** sehen jetzt die Kurzanleitung zum Ausklappen und können sie als PDF sichern (ohne Anpassen). Spiele ohne Kurzanleitung zeigen keinen leeren Abschnitt. Bitte einmal „Link aktualisieren“ tippen

## 1.20.0 – 15.12.2026
**Kurzanleitungen.**

- Neu in jedem Spiel: die **Kurzanleitung** zum Schnelleinstieg, für alle, die das Spiel im Prinzip kennen. Spielziel, Aufbau (mit Unterschieden nach Personenzahl), Dein Zug, Spielende und Wertung, Oft vergessen, dazu ein Link zur offiziellen Spielregel. Zugeklappt, ein Tipp öffnet sie
- „Als PDF sichern“ macht daraus eine Seite zum Ausdrucken oder Mitgeben, der Dateiname ist schon „Kurzanleitung <Spiel>“
- Claude schreibt sie in eigenen Worten, ohne Verlagstexte abzuschreiben: „Kurzanleitung mit Claude erstellen“ im Spiel ist ein Text-Auftrag an deine Claude-App, ohne Zusatzkosten
- Für die ganze Sammlung auf einmal: Claude im Chat fragen, die Antwort-Datei (`"auftrag": "anleitung"`) über „Kartei einspielen“ übernehmen. Kurze Kennungen aus dem Verleih-Link gehen
- „Anpassen“ ändert die Kurzanleitung von Hand; deine Änderungen bleiben auch bei einer neuen Antwort von Claude

## 1.19.0 – 05.12.2026
**Nicht mehr von vorn suchen.**

- Zurück aus einem Spiel (über „Alle Spiele“ oder die Zurück-Geste) landest du in der Kartei genau dort, wo du warst. Hast du in der Detailansicht weitergeblättert, steht das zuletzt angesehene Spiel im Blick und leuchtet kurz auf
- Neue **A–Z-Leiste** am rechten Rand: Buchstaben antippen oder mit dem Finger darüberfahren, ein großer Buchstabe zeigt, wo du bist. Umlaute zählen zum Grundbuchstaben (Ä bei A), Zahlen und Zeichen stehen unter „#“. Buchstaben ohne Spiel sind blass und springen zum nächsten vorhandenen
- Die Leiste erscheint nur bei der Sortierung „A–Z“ und ab 12 Spielen in der Liste. Bei anderen Sortierungen (z. B. Spielzeit) ergäben Buchstaben keinen Sinn, dort ist sie ausgeblendet

## 1.18.0 – 04.12.2026
**Ein Regalfoto, alles drin.**

- Das Regalfoto holt jetzt in **einem** Auftrag an Claude alles: Spiele erkennen und einordnen, Cover, Einsatzkarte (mit Varianten und Barrierefreiheit) und die ehrliche politische Einordnung mit Debriefing. Kein Nachladen von Covern, Einsatzkarten oder politischer Prüfung mehr von Hand
- Dasselbe beim Fotografieren einzelner Spiele, über die Claude-App und über die Claude API
- Lässt Claude bei vielen Schachteln etwas aus, kommt direkt danach **ein** Ergänzungs-Auftrag nur für genau diese Spiele und nur für das, was fehlt. Mit API-Schlüssel läuft das automatisch im Hintergrund, ohne Klick
- Neu in der Kartei: **„Alles ergänzen“** für vorhandene Spiele. Ein Hinweis zeigt, bei wie vielen Spielen noch Cover, Einsatzkarte oder politische Einordnung fehlen
- Keine 4er-Schritte mehr: je Runde 8 Spiele, und das Fenster öffnet sich nach dem Übernehmen gleich mit den nächsten, bis alles da ist (oder du es schließt)
- Lange Antworten kann Claude als Datei liefern: „Antwort-Datei wählen“ in jedem Claude-Fenster übernimmt sie. Auch eine Regal-Antwort als Datei geht jetzt über „Kartei einspielen“
- Selbst angepasste Einsatzkarten und Einordnungen bleiben wie immer unangetastet

## 1.17.0 – 03.12.2026
**Perspektive Politische Bildung.**

- Neuer **Umschalter** oben in der Kartei: „Pädagogisch | Politische Bildung“. In der politischen Perspektive bekommt die App einen eigenen Farbton (Tintenblau) und ein Waage-Symbol
- **Nur geeignete Spiele**: Claude prüft jedes Spiel ehrlich, ob es für politische Bildung wirklich etwas hergibt (gut, bedingt, nicht geeignet). Nicht geeignete Spiele verschwinden aus der politischen Ansicht, unten steht aufklappbar, welche und warum. Zurück in „Pädagogisch“ sind wieder alle da
- „X Spiele prüfen lassen“ schickt bis zu 4 Spiele auf einmal als Text-Auftrag an deine Claude-App. Für die ganze Kartei kann Claude eine Datei schreiben, die du über „Kartei einspielen“ übernimmst
- **Politische Einsatzkarte** als zweiter Reiter neben der pädagogischen: Kernfrage, Lernziel, Dimensionen (Polity, Policy, Politics), Themen, Kontroverspotenzial, und als Herzstück das **Debriefing** in vier Schritten (Erleben, Analysieren, Übertragen, Urteilen) mit Leitfragen und ihrem Zweck. Dazu Nachfragen, Kontroversen, **Interventionen** (Regeländerungen fürs Lernziel) und Hinweise zum Beutelsbacher Konsens. Als PDF druckbar, von Hand anpassbar; eigene Änderungen bleiben
- Eigene Filter in der politischen Ansicht: Eignung, Dimension, Themen, Kontroverspotenzial, Setting
- Neuer Bereich **Einheiten** für Multiplikatoren: mehrere Spiele mit Zeiten, Schritten und Interventionen zu einem Ablauf bündeln, mit Hinweis, wenn die Gruppe zu groß für ein Spiel ist. Als PDF für die Leitung und für Teilnehmende, Spiele einer Einheit gesammelt verleihen. „Von Claude vorschlagen lassen“ baut eine Einheit aus deinen geeigneten Spielen
- **Verleih-Link**: Gäste sehen den Umschalter, die politische Einsatzkarte und die Einheiten mit „Alle Spiele merken“. Bitte einmal „Link aktualisieren“ tippen
- Sicherungen enthalten jetzt auch die Einheiten

## 1.16.2 – 03.12.2026
- Die Einsatzkarte ist jetzt ebenfalls ausklappbar, in der App und für Gäste im Verleih-Link. Zugeklappt zeigt sie die Förderziele des Spiels und Hinweise wie „Teile fehlen“. Ohne Einsatzkarte steht sie in der App offen, damit „Mit Claude erstellen“ sichtbar ist
- Auf- und zugeklappte Abschnitte bleiben so, wie du sie gelassen hast, auch wenn du im Spiel etwas änderst

## 1.16.1 – 03.12.2026
- „Kartei einspielen“ übernimmt jetzt auch eine Antwort-Datei von Claude, z. B. Einsatzkarten für die ganze Kartei auf einmal. Übernommen wird nur der jeweilige Teil, selbst angepasste Einsatzkarten bleiben
- Antworten dürfen die kurze Kennung aus dem Verleih-Link verwenden

## 1.16.0 – 03.12.2026
**Einsatzkarte, Varianten und Barrierefreiheit.**

- Neu in jedem Spiel: die **Einsatzkarte** mit kurz erklärt, Alter und Gruppe, Förderzielen, pädagogischem Einsatz, Rolle der Anleitung, Stolpersteinen und Reflexionsfragen für danach. Sie ersetzt den Abschnitt „Pädagogisch“. „Als PDF drucken“ macht daraus ein Blatt mit allen Varianten, Hinweisen und dem Schachtelinhalt
- **Varianten** (Einstieg, Original, Profi, Kooperativ) und **Barrierefreiheit** (Lesen, Sprache, Farben, Feinmotorik, Reizdichte, Konkurrenz, dazu Anpassungstipps) als ausklappbare Abschnitte, nur bei Bedarf offen
- Claude schreibt alles: „Einsatzkarte mit Claude erstellen“ im Spiel oder „Einsatzkarten ergänzen“ in der Kartei für bis zu 4 Spiele auf einmal. Ein Text-Auftrag an deine Claude-App ohne Zusatzkosten, mit API-Schlüssel auch automatisch. Bei der automatischen Erkennung kommt die Einsatzkarte gleich mit
- „Anpassen“ ändert die Einsatzkarte von Hand; deine Änderungen bleiben auch bei erneuter Erkennung
- Neuer Filter **Barrierefreiheit** in der Kartei: Ohne Lesen, Wenig Sprache, Farbsehschwäche ok, Wenig Feinmotorik, Reizarm, Ohne Ausscheiden
- **Verleihen**: Checkliste „Vollständig bei Ausgabe?“ mit dem Schachtelinhalt und „Einsatzkarte als PDF mitgeben“
- **Ist zurück**: Notiz zu fehlenden Teilen und Rückmeldung des Gastes. Die Rückmeldungen sammeln sich bei der Einsatzkarte, die Notiz bleibt sichtbar, bis du sie leerst
- **Gäste** sehen im Verleih-Link die Einsatzkarte, dazu Varianten und Barrierefreiheit zum Ausklappen, und können nach Barrierefreiheit filtern. Nicht dabei: Schachtelinhalt, Notizen und Rückmeldungen. Bitte einmal „Link aktualisieren“ tippen

## 1.15.3 – 03.12.2026
**Regalfoto: Cover kommen wieder mit.**

- Fehler behoben: Seit 1.10.0 soll Claude beim Regalfoto für jedes Spiel die Seite bei BoardGameGeek öffnen und dort die Bildadresse ablesen. Bei vielen Schachteln auf einmal lässt Claude diesen Schritt oft aus und schickt keine Bildadressen mit. Texte und Einordnung kamen an, die Cover fehlten
- Neu: Fehlen nach dem Übernehmen eines Regalfotos Cover, öffnet sich direkt „Bilder ergänzen“ mit genau diesen Spielen: ein kurzer Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten. Mit API-Schlüssel läuft das automatisch
- Der Regal-Auftrag bittet Claude ausdrücklich, nach dem Lesen der Rücken jedes Spiel einzeln nach seinem Bild zu suchen, notfalls über die Suchergebnisse statt die Seite selbst
- Die Rückmeldung nennt, wie viele neue Spiele noch ohne Cover sind
- Die Cover wandern wie gewohnt beim nächsten „Link aktualisieren“ in den Verleih-Link

## 1.15.2 – 02.12.2026
- Die Cover-Meldung zählt jetzt Spiele statt Bilder („Cover für 69 von 70 Spielen bereit“) und nennt die Spiele ohne Cover mit Grund: nur eigenes Foto (wird nie hochgeladen) oder noch kein Bild aus dem Web
- Der Hinweis „… noch kein Bild aus dem Web“ nennt die betroffenen Spiele

## 1.15.1 – 02.12.2026
**Cover kommen jetzt wirklich an: GitHub holt sie selbst.**

- Fehler behoben: BoardGameGeek (und viele Verlage) erlauben dem iPad nicht, ihre Bilder zu kopieren. Deshalb kam beim Aktualisieren kein Cover im Repo an, und Gäste sahen gar keine Bilder mehr
- Neu: Was das Gerät nicht kopieren darf, holt ein automatischer Ablauf in deinem Repo (GitHub Actions, kostenlos). Die App legt dafür einen verschlüsselten Auftrag ab; GitHub lädt die Bilder, verkleinert sie auf 400 Pixel und verschlüsselt sie mit dem Schlüssel aus deinem Link
- Einmal einrichten: Den Schlüssel als Geheimnis „VERLEIH_SCHLUESSEL“ bei GitHub hinterlegen. Die App zeigt die Schritte mit Kopier-Knöpfen unter „Verleih-Link“
- Unter „Verleih-Link“ steht, wie viele Cover fertig sind
- Im öffentlichen Protokoll der Action stehen nur Zahlen, keine Spiele oder Adressen

## 1.15.0 – 02.12.2026
**Cover für Gäste aus deinem eigenen Repo, verschlüsselt.**

- „Link aktualisieren“ lädt jetzt auch die Cover hoch: Bilder aus dem Web (meist BoardGameGeek) werden auf 400 Pixel verkleinert, mit dem Schlüssel aus dem Link verschlüsselt und zusammen mit der Kartei in einem Schritt in dein Repo gelegt. Nur neue Cover werden hochgeladen
- Deine eigenen Fotos werden nie hochgeladen
- Gäste laden die Cover nur noch aus deinem Repo. An BoardGameGeek, Verlage oder andere Seiten geht beim Ansehen nichts mehr. Cover laden erst, wenn sie ins Bild scrollen
- Lässt eine Bildquelle das Kopieren nicht zu, fehlt dort das Cover (Gäste sehen die Anfangsbuchstaben); die App sagt nach dem Aktualisieren, wie viele das sind
- Neuer, verständlicher Datenschutz-Hinweis unten auf der Gäste-Seite: was beim Öffnen passiert, was GitHub sieht, was erst beim Antippen von Videos und Quellen passiert
- Datenschutzerklärung ergänzt

## 1.14.2 – 02.12.2026
**Gäste sehen sofort den neuen Stand, fehlende Beschreibungen lassen sich ergänzen.**

- Fehler behoben: Die Website hat nach „Link aktualisieren“ weiter eine ältere Fassung der Kartei ausgeliefert, und die Gast-Seite hat diese genommen. Deshalb fehlten bei Gästen die Beschreibungen weiter. Die Gast-Seite liest die Kartei jetzt zuerst direkt aus deinem GitHub-Repo, wo sie sofort aktuell ist; die Website ist nur noch der Ausweichweg
- Die Anzeige nach dem Aktualisieren prüft jetzt, was Gäste wirklich bekommen („Für Gäste bereit“)
- Neu in den Einstellungen unter „Verleih-Link“: „Beschreibungen über Claude ergänzen“ für Spiele ohne Beschreibung oder pädagogischen Einsatz. Ein Text-Auftrag an deine Claude-App ohne Zusatzkosten; gefüllt werden nur leere Felder

## 1.14.1 – 02.12.2026
**Gäste sehen, worum es geht und was das Spiel pädagogisch bringt.**

- Fehler behoben: Eine alte Einstellung aus 1.11.0 („Kurzer Link ohne Beschreibungen“) war auf manchen Geräten noch gespeichert und hat beim kurzen Link Beschreibung, Pädagogik, Erweiterungen und Video weggelassen. Der kurze Link enthält jetzt immer alle Infos. **Bitte einmal „Link aktualisieren“ tippen**; der Link selbst bleibt gleich
- Gäste sehen zusätzlich die Quellen (BoardGameGeek und weitere Seiten aus der Erkennung) und eine YouTube-Suche nach Erklärvideos
- Auf jeder Karte steht schon ein kurzer Anriss, worum es im Spiel geht
- In den Einstellungen steht, wie viele Spiele noch keine Beschreibung haben
- Labels, Notizen und „Gespielt“ bleiben für Gäste unsichtbar

## 1.14.0 – 02.12.2026
**Ausleihkorb für Gäste.**

- Gäste merken sich Spiele mit „Merken“, an jeder Karte oder in der Detailansicht. Unten erscheint der Ausleihkorb mit der Zahl der Spiele
- „Ansehen und anfragen“ zeigt die Auswahl noch einmal; einzelne Spiele lassen sich herausnehmen. Dann Name, Zeitraum und Nachricht eingeben und alles als eine Nachricht verschicken. Der Korb bleibt beim Neuladen erhalten
- Bei dir öffnet sich die „Gesammelte Ausleihanfrage“ mit allen Spielen zum Abhaken. Angehakte werden mit einem Tipp verliehen
- Einzelne Spiele lassen sich weiterhin direkt anfragen („Nur dieses anfragen“)

## 1.13.1 – 02.12.2026
- Kurzer Verleih-Link funktioniert sofort: Liefert die Website die Kartei noch nicht aus, holt die Gast-Seite sie direkt (verschlüsselt) aus dem GitHub-Repo. Dafür steht im Link zusätzlich, aus welchem Repo sie kommt. **Bitte den Link einmal neu kopieren und verschicken**; der bisherige funktioniert nur, sobald die Website die Datei ausliefert

## 1.13.0 – 02.12.2026
**Kurzer Verleih-Link.**

- Der Verleih-Link ist jetzt kurz (rund 100 Zeichen) und bleibt immer gleich. Die Kartei liegt verschlüsselt in deinem GitHub-Repo, deine Website liefert sie aus. Den Schlüssel zum Entschlüsseln kennt nur der Link
- Einmalig einrichten unter Einstellungen → Verbindungen → Verleih-Link: einen fein begrenzten GitHub-Schlüssel anlegen (nur „Contents“ des Spielekompass-Repos) und einfügen. Die App findet das Repo selbst
- Nach dem Verleihen oder Zurückbekommen: „Link aktualisieren“. Die App zeigt, sobald die Website den neuen Stand ausliefert (meist nach ein bis zwei Minuten)
- Der lange Link ohne GitHub bleibt als Notlösung unter „Ohne GitHub: langer Link“ (ohne Beschreibungen)
- Datenschutzerklärung ergänzt

## 1.12.0 – 02.12.2026
**Aufgeräumte Startseite und bessere Gast-Seite.**

- „Verbindungen“ (Verleih-Link, BoardGameGeek, Claude API) und „Kartei sichern“ stehen jetzt nur noch in den Einstellungen, nicht mehr unten in der Kartei. Der Knopf „Verleih-Link“ oben in der Kartei springt dorthin. Bei leerer Kartei bleibt „Kartei einspielen“ auf der Startseite
- Gast-Seite: Tippt man ein Spiel an, erscheint die ganze Info wie in der eigenen Kartei: Kurzinfos mit Symbolen, realistische Spielzeit, „Worum geht es?“, „Pädagogisch“, Mechanik mit Schlagworten, Erweiterungen, Erklärvideo
- Gast-Seite: In der Detailansicht blättert man mit den Pfeilen unten, durch Wischen oder mit den Pfeiltasten zum nächsten Spiel, ohne sie zu schließen
- Gast-Seite: Die Filter sind eingeklappt und lassen sich mit „Filter zeigen“ öffnen. Die Suche bleibt sichtbar, der Knopf zeigt, wie viele Filter aktiv sind
- Neue Versionen kommen sofort an: Online lädt die App Seiten und Programmdateien immer frisch vom Webserver, offline nimmt sie die gespeicherte Fassung. Bisher konnte eine ältere Fassung hängen bleiben, z. B. eine Gast-Seite ohne Beschreibungen

## 1.11.0 – 02.12.2026
**Ausleihliste und volle Infos im Verleih-Link.**

- Neu: **Ausleihliste** als eigenes Fenster, oben in der Kartei und in den Einstellungen unter „Spiele verleihen“. Sie zeigt, wer welches Spiel seit wann hat und bis wann es zurückkommen soll, markiert überfällige Rückgaben und hat je Spiel „Ist zurück“. Ein Tipp auf ein Spiel öffnet es
- Darunter „Früher ausgeliehen“: Zurückgegebene Spiele werden ab dieser Version mit Name und Zeitraum gemerkt (bis 20 je Spiel, nur auf diesem Gerät)
- Verleih-Link: Tippen Gäste ein Spiel an, sehen sie jetzt die ganze Info: worum es geht, pädagogischer Einsatz, Kompetenzen, Mechaniken, Verlag, Komplexität, vorhandene Erweiterungen und Erklärvideo. Notizen, Labels und Namen bleiben weiter draußen
- Der Link wird dadurch länger. Falls ein Programm ihn abschneidet, gibt es die Wahl „Kurzer Link ohne Beschreibungen“

## 1.10.0 – 02.12.2026
**Bilder ohne BoardGameGeek-Schlüssel.**

- Claude sucht die Schachtelbilder jetzt selbst im Web, am liebsten auf BoardGameGeek, sonst bei Verlag, Wikimedia oder Händlern. Das gilt für Fotos, Regalfotos und die automatische Erkennung
- Neu im Block „Verleih-Link“: „N Spiele haben noch kein Bild“ mit dem Knopf **Bilder über Claude ergänzen**. Ein Text-Auftrag an deine Claude-App für bis zu 20 Spiele, ohne Fotos und ohne Zusatzkosten. Die Bilder erscheinen im Verleih-Link und als Titelbild bei Spielen ohne eigenes Foto
- Bildadressen werden nur über https übernommen. Die Gast-Seite nennt unten, von welchen Seiten die Bilder kommen
- Der BoardGameGeek-Schlüssel bleibt eine Möglichkeit, ist aber für Bilder nicht mehr nötig

## 1.9.2 – 01.12.2026
- Einstellungen → Speicher & Installation: „Neueste Version laden“ holt die aktuelle Fassung, falls das Gerät noch eine ältere zeigt. Spiele und Fotos bleiben erhalten

## 1.9.1 – 01.12.2026
**Verleih-Link leichter finden.**

- Neuer Knopf „Verleih-Link“ oben in der Kartei, neben „Spiel fotografieren“. Er springt zum Block „Verleih-Link“ unter „Verbindungen“ und hebt ihn kurz hervor
- In den Einstellungen gibt es den Abschnitt „Spiele verleihen“ mit „Zum Verleih-Link“

## 1.9.0 – 01.12.2026
**Bilder im Verleih-Link.**

- Wer deinen Verleih-Link öffnet, sieht jetzt zu jedem Spiel das Titelbild von BoardGameGeek, in der Übersicht und in der Ansicht eines Spiels
- Deine eigenen Fotos passen nicht in einen Link ohne Server. Deshalb nimmt der Link das Bild von BoardGameGeek, auch wenn du in der Kartei ein eigenes Foto hast. Spiele ohne Bild zeigen wie bisher ihre Anfangsbuchstaben
- Der Abgleich mit BoardGameGeek merkt sich die Bildadresse jetzt bei jedem Spiel. Fehlen beim Erzeugen des Links noch Bilder, holt die App sie gesammelt nach (mit verbundenem BoardGameGeek, etwa 2 Sekunden je 20 Spiele)
- Unter dem Link steht, wie viele Spiele ein Bild haben
- Datenschutzerklärung ergänzt: Die Gast-Seite lädt die Bilder direkt von BoardGameGeek und weist darauf hin

## 1.8.0 – 01.12.2026
**Regalfoto: viele Spiele auf einmal über die Schachtelrücken erfassen.**

- Neuer Knopf **„Regal fotografieren“** in der Kartei (bis zu 4 Fotos auf einmal). Claude liest die Titel auf den Schachtelrücken, bestimmt das Spiel und ordnet es ein wie beim normalen Scan
- **Erweiterungen**: Steht eine Erweiterung im Regal, kommt das Grundspiel in die Kartei und die Erweiterung wird dort als vorhanden abgehakt. Meldet BoardGameGeek später, dass ein Treffer doch eine Erweiterung ist, wird er ebenfalls durch das Grundspiel ersetzt
- **Keine Duplikate**: Spiele, die schon in der Kartei stehen (gleiche BGG-Nummer oder gleicher Titel), werden nicht neu angelegt
- **Titelbild von BoardGameGeek**: Spiele ohne eigenes Foto bekommen das Titelbild des Grundspiels, aus Claudes Antwort oder aus dem Abgleich mit BoardGameGeek. Am liebsten als Kopie auf dem Gerät; lässt der Bildserver das nicht zu, zeigt die App das Bild direkt von dort. Gilt auch für „Ohne Foto“ angelegte Spiele beim Abgleich
- **„Bitte prüfen“**: Unsichere Treffer stehen mit Hinweis in der Kartei, mit eigenem Filter. In der Ansicht des Spiels steht, was auf dem Rücken zu lesen war, dazu „Passt“, „Korrigieren“ und „Nicht meins, löschen“
- Ablauf wie gewohnt ohne Zusatzkosten über die Claude-App (teilen, Antwort kopieren, „Antwort übernehmen“); mit Claude-API-Schlüssel vollautomatisch mit Websuche
- Datenschutzerklärung ergänzt (Titelbilder vom Bildserver von BoardGameGeek)

## 1.7.0 – 01.12.2026
**Verleih-Link mit Ausleihanfrage, ganz ohne Server.**

- In der Kartei unter „Verbindungen → Verleih-Link“ erzeugst du einen Link zu deiner Kartei. Wer ihn bekommt, kann deine Spiele durchsuchen und filtern (Gruppengröße, Alter, Zeit, Kompetenzen, Spielart, „Nur freie Spiele“) und sieht, welche gerade verliehen sind und bis wann
- Sichtbar sind Titel, Spielerzahl, Dauer, Alter und Einordnung. Nicht dabei: Fotos, Notizen, Labels, Namen, Spielprotokoll und Spieleabende
- Optional: eine Überschrift („Spiele von Anna“) und deine Handynummer oder E-Mail, damit Anfragen direkt bei dir landen
- **Ausleihe anfragen**: Name, Von, Bis und eine Nachricht eintragen. Daraus wird eine fertige Nachricht, die die Person per WhatsApp, SMS, E-Mail oder Teilen-Menü an dich schickt
- **Anfrage übernehmen**: Den Link in der Nachricht antippen, oder die Nachricht kopieren und „Anfrage übernehmen“ tippen. „Annehmen und verleihen“ trägt den Verleih mit Rückgabedatum ein; die Erinnerung kommt einen Tag nach dem vereinbarten Ende
- Der Link ist eine Momentaufnahme: Er aktualisiert sich nicht von selbst, bei Bedarf einen neuen schicken. Es gibt keine echte Reservierung
- Am verliehenen Spiel steht jetzt „zurück bis …“, wenn ein Rückgabedatum vereinbart ist
- Datenschutzerklärung ergänzt (Verleih-Link, Ausleihanfragen)

## 1.6.0 – 28.11.2026
**Realistische Spielzeiten im Spieleabend-Planer.** Bisher plante der Abend mit der Angabe auf der Schachtel, die bei komplexen Spielen viel zu knapp ist (Pandemie: 45 statt eher 90–120 Minuten).

- Der Planer schätzt jetzt, wie lange ein Spiel wirklich dauert, in dieser Reihenfolge: deine eigene Angabe am Spiel, die gemessene Dauer eurer Partien, eine Schätzung von Claude, sonst ein Zuschlag nach Komplexität (BoardGameGeek) mit Auf- und Abbau. Einfache Spiele bleiben nah an der Schachtel, komplexe bekommen deutlich mehr Zeit
- **Regeln erklären**: Spiele, die für die Runde neu sind, bekommen Zeit fürs Erklären (mit Gruppe: noch nie mit ihr gespielt). Wählbar „Bei neuen Spielen“, „Immer“ oder „Nie“
- Personenzahl und Erfahrung der Gruppe fließen ein (Gelegenheitsspielende brauchen etwas länger)
- Ein festes Hauptspiel bekommt seine echte Dauer; passt es nicht ins Zeitfenster, zeigt der Plan, um wie viel es länger wird
- Jeder Baustein zeigt, woher die Zeit kommt und wie viel Erklären enthalten ist („inkl. 20 Min. Regeln erklären · Schätzung von Claude · Schachtel 45 Min.“)
- **Eure Zeiten lernen**: Bei „Heute gespielt“ lässt sich antippen, wie lange ihr gespielt habt. „Am Tisch“ misst die Zeit ab dem ersten Zug oder Punkt und trägt sie beim „Spiel beenden“ mit ein
- **Eigene Angabe**: Im Bearbeiten-Fenster „So lange spielen wir wirklich (Min.)“, hat Vorrang vor allen Schätzungen
- **Spielzeiten von Claude schätzen lassen** (Reiter „Abend“): Text-Auftrag an die Claude-App für bis zu 20 Spiele, ohne Fotos und ohne Zusatzkosten. Auch neue Erkennungen fragen die realistische Dauer mit ab
- In der Ansicht eines Spiels steht neben der Schachtel-Dauer die realistische Dauer mit Herkunft und Erklärzeit. „Was spiele ich heute?“ nutzt ebenfalls die realistische Dauer

## 1.5.0 – 28.11.2026
Neu in der Seitenleiste: **Abend** und **Am Tisch** (auf dem iPhone in der unteren Leiste, Einstellungen unter „Mehr“).

- **Verleihen mit einem Tipp**: In der Ansicht eines Spiels „Verleihen“, Person antippen (oder neu anlegen), Erinnerung nach 2, 4 oder 8 Wochen (oder keine). An der Karte steht „bei Anna“, der Filter „Verliehen“ zeigt alle verliehenen Spiele. Ist die Zeit um, erscheint oben in der Kartei eine Erinnerung mit „Ist zurück“ und „Später“ (eine Woche)
- **Heute gespielt**: Ein Tipp trägt das Spiel ins Protokoll ein, danach auf Wunsch antippen, wer dabei war (Personen oder Gruppen). An der Karte steht „3× · zuletzt vor 2 Wochen“. Neue Sortierungen: „Lange nicht gespielt“ und „Am häufigsten gespielt“
- **Was spiele ich heute?** Großer Würfel-Knopf oben in der Kartei: Zeit und Personen wählen (optional Kinder dabei, nur Favoriten, lange nicht gespielt), würfeln, „Nochmal“, „Ansehen“ oder gleich „Heute gespielt“. Verliehene Spiele sind ausgenommen
- **Spieleabend planen** (Reiter „Abend“): Datum, Zeitfenster, Personen, jüngste Person, Erfahrung und optional eine Gruppe eingeben, auf Wunsch ein Hauptspiel festlegen. Der Plan füllt das Zeitfenster mit Ankommen, Hauptspiel, Pause, weiteren Spielen und Absacker und berücksichtigt, was die Gruppe zuletzt gespielt hat. Je Baustein „Anderes“ (Zufall im Rahmen), „Auswählen“ (passende Vorschläge, zum Hauptspiel passend sortiert) und Festhalten. Danach „So gespielt“ trägt alles ins Protokoll ein
- **Am Tisch** (Reiter „Am Tisch“):
  - Reihenfolge: Mitspielende eintragen, verschieben, Startperson auslosen oder mischen, „Weiter“ zeigt, wer dran ist, mit Rundenzähler
  - Punkte: Block mit Runden und Summen, Führung hervorgehoben, Eingabe per Zahl oder ±1/±5
  - Wertung je Spiel: Kategorien (z. B. Straßen, Städte) einmal anlegen, werden am Spiel gespeichert; Vorlage per Auftrag an die Claude-App ohne Zusatzkosten
  - „Spiel beenden“ zeigt das Ergebnis und trägt die Partie mit Siegerin oder Sieger ins Protokoll ein
  - Timer als Sanduhr, Ring oder große Ziffern; 30 s bis 5 Min. oder eigene Zeit, Ton am Ende, Bildschirm bleibt an
- Personen und Gruppen lassen sich unter Einstellungen verwalten. „Kartei exportieren“ enthält jetzt auch Personen, Protokoll und Abende
- Datenschutzerklärung ergänzt (Namen, Protokoll, Timer)

## 1.4.0 – 28.11.2026
- **Sortierung wählbar** über den Kacheln: A–Z (Standard), Zuletzt hinzugefügt, Spielzeit (kurze zuerst), Für große Gruppen zuerst, Für Jüngste zuerst, Beste Passung zum Filter. Das Gerät merkt sich die Wahl. Bisher war die Reihenfolge fest: zuerst nach Passung zum Filter, sonst alphabetisch
- **Blättern in der Detailansicht**: Nach links wischen zeigt das nächste Spiel, nach rechts das vorherige, in der Reihenfolge der Kartei mit den gesetzten Filtern. Oben zusätzlich Pfeile und „3 von 24“

## 1.3.1 – 28.11.2026
- **Abgeschnittene Antworten**: Reißt Claudes Antwort mittendrin ab (zu lang oder nicht ganz kopiert), übernimmt der Spielekompass jetzt alle vollständigen Spiele und meldet, wie viele noch offen sind, statt alles abzulehnen
- HTML-Zeichen wie `&amp;` oder `&quot;`, die beim Kopieren entstehen können, werden erkannt und umgewandelt („Mokka & Bakschisch“)
- Sammel-Auftrag „Erweiterungen ergänzen“ mit höchstens 15 statt 30 Spielen, damit die Antwort nicht abreißt

## 1.3.0 – 28.11.2026
- **Erweiterungen im Pop-up**: In der Ansicht eines Spiels steht nur noch eine kurze Zusammenfassung („2 von 7 vorhanden“ und die vorhandenen als Schilder). „Alle anzeigen und abhaken“ öffnet die ganze Liste in einem Fenster; Häkchen werden sofort gespeichert, „Fertig“ schließt es
- **Erweiterungen für alle Spiele ergänzen**: Ein Hinweis in der Kartei zeigt, bei wie vielen Spielen die Liste noch fehlt. Ein einziger Text-Auftrag an die Claude-App (ohne Fotos, ohne Zusatzkosten) für bis zu 30 Spiele; die Antwort mit einem Tipp übernehmen. Übernommen werden nur die Erweiterungen, alle anderen Angaben und Häkchen bleiben unverändert
- Spiele, bei denen Claude oder BoardGameGeek bereits nachgeschaut haben, gelten als erledigt (auch wenn es keine Erweiterungen gibt)

## 1.2.0 – 28.11.2026
- **Erweiterungen je Spiel**: Die veröffentlichten Erweiterungen kommen automatisch, ohne sie einzeln zu scannen
  - Aus Claudes Antwort (deutsche Namen, ohne Zusatzkosten über die Claude-App) und mit BoardGameGeek-Schlüssel aus BoardGameGeek. Doppelte werden über die BGG-Nummer zusammengelegt, Fan-Erweiterungen weggelassen
  - In der Ansicht eines Spiels antippen, was du besitzt („2 von 7 vorhanden“); vorhandene stehen oben, lange Listen sind gekürzt
  - Fehlende von Hand ergänzen (und wieder entfernen); „Liste von BoardGameGeek aktualisieren“ behält deine Häkchen
  - An der Karte steht „+ 2 Erweiterungen“; die Suche findet Spiele auch über vorhandene Erweiterungen

## 1.1.0 – 27.11.2026
- **Filterbereich ein- und ausklappbar**: Tipp auf „Passende Spiele finden“. Das Gerät merkt sich den Zustand. Gesetzte Filter wirken weiter, „Alle Filter zurücksetzen“ bleibt sichtbar
- **Eigene Labels** je Spiel: Favorit, Bald wieder spielen, Zur nächsten Runde mitbringen, Noch nie gespielt, Fliegt aus der Sammlung. Mit einem Tipp in der Detailansicht setzen, an der Karte sichtbar, unter „Meine Labels“ filterbar (eines der gewählten reicht)
- **Spielzeit bis 8 Stunden**: neue Stufen bis 3, 4, 6 und 8 Std.; lange Spiele zeigen die Dauer in Stunden (z. B. „4–8 Std.“)
- **Deutsches Erklärvideo** je Spiel: Claude schlägt bei der Erkennung ein Video vor (ohne Zusatzkosten über die Claude-App), dazu immer „Deutsches Erklärvideo auf YouTube suchen“. Eigene Adresse unter „Bearbeiten“. YouTube öffnet sich erst beim Antippen

## 1.0.1 – 27.11.2026
- Knopf **„Alle Filter zurücksetzen“** oben und unten im Bereich „Passende Spiele finden“: setzt Gruppengröße, Alter, Zeit, Kompetenzen, Spielart, Mechaniken und Suche mit einem Tipp zurück und zeigt wieder alle Spiele. Er zeigt, wie viele Filter gerade gesetzt sind, und ist ohne Filter ausgegraut
- Passt kein Spiel, steht der Knopf auch direkt im Hinweis „Kein Spiel passt“

## 1.0.0 – 27.11.2026
- **Spielekompass als eigenständiges Produkt** von LEEWAY Studio, hervorgegangen aus der Spielothek im LEEWAY Workspace (Stand 0.10.3)
  - Eigene App mit eigenem Namen, Symbol, Speicher und Adresse; startet direkt in der Kartei
  - Navigation nur noch: Spiele, Einstellungen (dazu Impressum und Datenschutz)
  - Einstellungen: Darstellung, Kartei sichern & übertragen (mit „Letzte Sicherung“), Speicher & Installation, alle Daten löschen
  - Erinnerung in der Kartei, wenn die letzte Sicherung älter als 14 Tage ist
  - **Umzug:** Kartei der früheren Spielothek (mit Fotos) und Sicherungen des LEEWAY Workspace (nur Spiele) lassen sich einspielen, auch direkt aus der leeren Kartei. Alte Claude-Antworten (`spielothek-antwort`) werden weiter verstanden
  - Neue Kennzeichnung der Claude-Antworten: `spielekompass-antwort`
  - Datenschutzerklärung auf den Spielekompass zugeschnitten (ohne Kalender, Spracheingabe, Ideenwerkstatt)
  - Untere Leiste auf dem iPhone verteilt sich auf die vorhandenen Bereiche
- Übernommen aus der Spielothek: Fotos, Erkennung über die Claude-App mit „Antwort übernehmen“ aus der Zwischenablage, automatischer Zuschnitt, Abgleich mit BoardGameGeek, Einordnung per Regeln, optionale Claude API, Filter, Detailansicht, Bearbeiten, Kartei-Export
- Tests auf den Spielekompass zugeschnitten (34 Tests)
