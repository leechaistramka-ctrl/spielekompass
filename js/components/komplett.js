/**
 * Spielekompass: „Alles auf einmal“ (ohne Programmcode für die Oberfläche).
 *
 * Statt nacheinander Cover, Einsatzkarte und politische Einordnung bei Claude anzufragen, geht alles in
 * einem Auftrag: beim Regalfoto und beim Erkennen gleich mit, für vorhandene Spiele über „Alles ergänzen“
 * (Auftrag „komplett“). Je Spiel wird nur angefragt, was noch fehlt.
 */
import {
  ANSWER_MARK, NEW_TITLE, EINSATZ_RULES, EINSATZ_ITEM, IMAGE_RULE, extractJSON, cleanWebImageUrl, toInt,
  needsImage, needsEinsatz, readEinsatz, FILE_TAIL,
} from './game-data.js';
import { POL_RULES, POL_ITEM, needsPolitik, readPolitik } from './politik-data.js';

/** Teile, die „Alles ergänzen“ holen kann, mit Prüfung, ob ein Spiel sie noch braucht. */
export const PARTS = [
  { id: 'bild', label: 'Cover', need: needsImage },
  { id: 'einsatz', label: 'Einsatzkarte', need: needsEinsatz },
  { id: 'politik', label: 'politische Einordnung', need: needsPolitik },
];

/** Was diesem Spiel noch fehlt (Kennungen aus PARTS). */
export const missingParts = (g) => (!g || g.sample || !g.title || g.title === NEW_TITLE ? [] : PARTS.filter((p) => p.need(g)).map((p) => p.id));
export const needsKomplett = (g) => missingParts(g).length > 0;
export const partLabel = (id) => PARTS.find((p) => p.id === id)?.label || id;

/** So viele Spiele je Auftrag über die Claude-App (die Antwort ist lang, danach geht es im selben Ablauf weiter). */
export const KOMPLETT_BATCH = 8;
/** So viele Spiele je Anfrage über die Claude API (läuft im Hintergrund nacheinander, ohne Klick). */
export const KOMPLETT_API_BATCH = 3;

/**
 * Zusatz für Regalfoto und Erkennen: Einsatzkarte und politische Einordnung gleich mit anfragen.
 * Wird in shelfPrompt, recognitionPrompt und autoPrompt (game-data.js) eingesetzt.
 */
export function fullExtra({ file = true } = {}) {
  return {
    rules: `${EINSATZ_RULES}
- politik: die Einordnung für die politische Bildung, nach diesen Regeln:
${POL_RULES.split('\n').map((l) => `  ${l}`).join('\n')}
  Bei „nicht“ nur eignung und begruendung.`,
    item: `${EINSATZ_ITEM},
   ${POL_ITEM}`,
    tail: file ? FILE_TAIL : '',
  };
}

/** Text-Auftrag „komplett“: je Spiel nur die fehlenden Teile (Cover, Einsatzkarte, politische Einordnung). */
export function komplettPrompt(games, { file = true } = {}) {
  const parts = new Set(games.flatMap(missingParts));
  const list = games.map((g) => {
    const miss = missingParts(g);
    return `- Kennung ${g.id}: „${g.title}“${g.publisher ? `, ${g.publisher}` : ''}${g.year ? `, ${g.year}` : ''}${g.bggId ? `, BoardGameGeek-Nummer ${g.bggId}` : ''} – bitte: ${(miss.length ? miss : ['einsatz', 'politik']).map((id) => ({ bild: 'bild_url', einsatz: 'einsatz', politik: 'politik' })[id]).join(', ')}`;
  }).join('\n');
  const fields = [];
  const item = [];
  if (parts.has('bild')) {
    fields.push(`- bgg_id: Nummer des Spiels bei BoardGameGeek. Steht oben schon eine, nimm diese.\n- bild_url: ${IMAGE_RULE}`);
    item.push('"bgg_id": 178900, "bild_url": "https://cf.geekdo-images.com/…"');
  }
  if (parts.has('einsatz')) { fields.push(EINSATZ_RULES); item.push(EINSATZ_ITEM); }
  if (parts.has('politik')) {
    fields.push(`- politik: die Einordnung für die politische Bildung, nach diesen Regeln:\n${POL_RULES.split('\n').map((l) => `  ${l}`).join('\n')}\n  Bei „nicht“ nur eignung und begruendung.`);
    item.push(POL_ITEM);
  }
  return `Ich arbeite pädagogisch mit Gesellschaftsspielen (Kita, Schule, Jugendarbeit, politische Bildung) und pflege meine Sammlung. Bitte ergänze ${games.length === 1 ? 'zu diesem Spiel' : `zu jedem dieser ${games.length} Spiele`} in einem Durchgang, was hinter „bitte“ steht:
${list}

${fields.join('\n')}
- Nutze die Websuche (BoardGameGeek, Spielregel des Verlags). Jedes Spiel genau einmal, mit seiner Kennung. Liefere je Spiel nur die erbetenen Teile.

Antworte nur mit einem JSON-Codeblock in genau diesem Format, ohne weiteren Text:
\`\`\`json
{"${ANSWER_MARK}": 1, "auftrag": "komplett", "spiele": [
  {"kennung": "…", ${item.join(',\n   ')}}
]}
\`\`\`
Kennst du ein Spiel nicht sicher, lass es weg. Erfinde nichts.${file ? `\n${FILE_TAIL}` : ''}`;
}

/** Ist der Text eine Antwort auf den Auftrag „komplett“? */
export const isKomplettAnswer = (raw) => /"auftrag"\s*:\s*"komplett"/.test(String(raw || ''));

/**
 * Antwort auf „komplett“ → [{ id, patch: { bggImage?, bggIdFound?, einsatz?, politik? } }].
 * Zuordnung nur über die Kennung (auch die kurze aus dem Verleih-Link). Was das Spiel schon hat, entscheidet game-ui.js.
 */
export function parseKomplett(raw, gameIds) {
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
    const patch = {};
    const img = cleanWebImageUrl(it.bild_url);
    if (img) patch.bggImage = img;
    const bgg = toInt(it.bgg_id, 1, 99999999);
    if (bgg) patch.bggIdFound = bgg;
    const einsatz = it.einsatz ? readEinsatz(it.einsatz) : undefined;
    if (einsatz) patch.einsatz = einsatz;
    const politik = it.politik ? readPolitik(it.politik) : undefined;
    if (politik) patch.politik = politik;
    if (!patch.bggImage && !patch.einsatz && !patch.politik) continue;
    used.add(id);
    out.push({ id, patch });
  }
  if (!out.length) throw new Error('Die Antwort passt zu keinem der Spiele. Bitte den Auftrag aus diesem Spielekompass verwenden.');
  if (data?.abgeschnitten) out.truncated = true;
  return out;
}
