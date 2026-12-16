/**
 * Spielekompass: Kurzanleitungen (ohne Programmcode für die Oberfläche).
 *
 * Eine Kurzanleitung ist eine Spielerhilfe zum Schnelleinstieg für Leute, die das Spiel im Prinzip kennen:
 * Spielziel, Aufbau, Zugablauf, Spielende und oft vergessene Regeln. Claude schreibt sie in eigenen Worten
 * (keine kopierten Verlagstexte) und nennt, wenn möglich, die offizielle Spielregel zum Nachschlagen.
 *
 * Feld am Spiel: anleitung = { ziel, aufbau[], zug[], ende, vergessen[], quelle, at, edited }
 * Antwort von Claude: {"spielekompass-antwort": 1, "auftrag": "anleitung", "spiele": [{"kennung", "anleitung": {…}}]}
 */
import { ANSWER_MARK, NEW_TITLE, FILE_TAIL, extractJSON, text } from './game-data.js';

/** So viele Spiele je Auftrag über die Claude-App (Kurzanleitungen sind länger als andere Antworten). */
export const ANLEITUNG_BATCH = 6;

/** Grenzen je Feld: Kurzanleitungen sollen auf eine Seite passen. */
const MAX = { ziel: 400, punkt: 300, ende: 500, listen: 10 };

export const hasAnleitung = (g) => !!g?.anleitung && !!(g.anleitung.ziel || (g.anleitung.zug || []).length || (g.anleitung.aufbau || []).length);
export const needsAnleitung = (g) => !!g && !g.sample && !!g.title && g.title !== NEW_TITLE && !hasAnleitung(g);

/** Nur https-Adressen ohne Zugangsdaten und ohne lokale Ziele (für den Link zur offiziellen Spielregel). */
export function cleanRuleUrl(v) {
  if (typeof v !== 'string' || !v.trim()) return '';
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    if (/^(localhost|127\.|10\.|192\.168\.|0\.0\.0\.0|\[)/i.test(u.hostname) || !u.hostname.includes('.')) return '';
    return u.href.slice(0, 500);
  } catch {
    return '';
  }
}

export const ANLEITUNG_RULES = `- anleitung: eine Kurzanleitung als Spielerhilfe zum Schnelleinstieg, für Leute, die das Spiel im Prinzip kennen oder es schon einmal gespielt haben. Alles auf Deutsch, in deinen eigenen Worten, knapp und konkret. Keine Texte aus der Spielregel abschreiben, sondern zusammenfassen. Halte dich an die offizielle Regel der Grundbox (ohne Erweiterungen), erfinde keine Regeln:
  - ziel: Spielziel in 1 bis 2 Sätzen (wer gewinnt, wodurch)
  - aufbau: 3 bis 8 kurze Schritte zum Aufbau, Unterschiede nach Personenzahl dazuschreiben
  - zug: 3 bis 8 kurze Schritte, was man in seinem Zug macht (bei Spielen mit Runden oder Phasen: die Phasen der Reihe nach)
  - ende: wann das Spiel endet und wie gewertet wird, 1 bis 3 Sätze, mit Gleichstand-Regel, falls es eine gibt
  - vergessen: 2 bis 6 Regeln, die beim Spielen oft vergessen oder falsch gespielt werden
  - quelle: https-Adresse der offiziellen Spielregel (PDF oder Seite des Verlags), am liebsten auf Deutsch. Nur eine Adresse, die du wirklich gefunden hast, sonst leer lassen`;

export const ANLEITUNG_ITEM = `"anleitung": {"ziel": "…", "aufbau": ["…"], "zug": ["…"], "ende": "…", "vergessen": ["…"], "quelle": "https://…"}`;

/** Text-Auftrag „anleitung“ für ein oder mehrere Spiele (ohne Fotos, kostet nichts extra). */
export function anleitungPrompt(games) {
  const list = games.map((g) => `- Kennung ${g.id}: „${g.title}“${g.publisher ? `, ${g.publisher}` : ''}${g.year ? `, ${g.year}` : ''}${g.bggId ? `, BoardGameGeek-Nummer ${g.bggId}` : ''}`).join('\n');
  return `Ich verleihe Gesellschaftsspiele und spiele sie mit Gruppen. Bitte schreibe mir zu ${games.length === 1 ? 'diesem Spiel' : `jedem dieser ${games.length} Spiele`} eine Kurzanleitung:
${list}

${ANLEITUNG_RULES}
- Nutze die Websuche (Spielregel des Verlags, BoardGameGeek), um die Regeln zu prüfen. Jedes Spiel genau einmal, mit seiner Kennung.

Antworte nur mit einem JSON-Codeblock in genau diesem Format, ohne weiteren Text:
\`\`\`json
{"${ANSWER_MARK}": 1, "auftrag": "anleitung", "spiele": [
  {"kennung": "…", ${ANLEITUNG_ITEM}}
]}
\`\`\`
Kennst du die Regeln eines Spiels nicht sicher, lass es weg. Erfinde nichts.${games.length > 4 ? `\n${FILE_TAIL}` : ''}`;
}

/** Liest die Kurzanleitung aus Claudes Antwort. Liefert undefined, wenn nichts Brauchbares drinsteht. */
export function readAnleitung(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : [])
    .map((x) => text(typeof x === 'string' ? x.replace(/^\s*(\d+[.)]|[-•*])\s*/, '') : '', MAX.punkt)).filter(Boolean).slice(0, MAX.listen);
  const out = {
    ziel: text(raw.ziel, MAX.ziel) || '',
    aufbau: list(raw.aufbau),
    zug: list(raw.zug || raw.ablauf || raw.zugablauf),
    ende: text(raw.ende || raw.spielende, MAX.ende) || '',
    vergessen: list(raw.vergessen || raw.oft_vergessen),
    quelle: cleanRuleUrl(raw.quelle),
  };
  if (!out.ziel && !out.zug.length && !out.aufbau.length) return undefined;
  return { ...out, at: new Date().toISOString() };
}

/** Ist der Text eine Antwort auf den Auftrag „anleitung“? */
export const isAnleitungAnswer = (raw) => /"auftrag"\s*:\s*"anleitung"/.test(String(raw || ''));

/**
 * Antwort auf „anleitung“ → [{ id, patch: { anleitung } }].
 * Zuordnung nur über die Kennung (auch die kurze aus dem Verleih-Link, mindestens 8 Zeichen).
 */
export function parseAnleitung(raw, gameIds) {
  const data = extractJSON(raw);
  const items = Array.isArray(data?.spiele) ? data.spiele : Array.isArray(data) ? data : [];
  const out = [];
  const used = new Set();
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    let id = gameIds.includes(it.kennung) ? it.kennung : null;
    if (!id && typeof it.kennung === 'string' && it.kennung.replace(/-/g, '').length >= 8) {
      const short = it.kennung.replace(/-/g, '');
      const hits = gameIds.filter((x) => String(x).replace(/-/g, '').startsWith(short));
      if (hits.length === 1) id = hits[0];
    }
    if (!id || used.has(id)) continue;
    const anleitung = readAnleitung(it.anleitung || it);
    if (!anleitung) continue;
    used.add(id);
    out.push({ id, patch: { anleitung } });
  }
  if (!out.length) throw new Error('Die Antwort passt zu keinem der Spiele. Bitte den Auftrag aus diesem Spielekompass verwenden.');
  if (data?.abgeschnitten) out.truncated = true;
  return out;
}

/** Kurzanleitung aus dem Formular „Anpassen“ (Listen: ein Punkt pro Zeile). */
export function anleitungFromForm(prev = {}, v = {}) {
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, MAX.listen);
  return {
    ...prev,
    ziel: String(v.ziel || '').trim(),
    aufbau: lines(v.aufbau),
    zug: lines(v.zug),
    ende: String(v.ende || '').trim(),
    vergessen: lines(v.vergessen),
    quelle: cleanRuleUrl(v.quelle),
  };
}
