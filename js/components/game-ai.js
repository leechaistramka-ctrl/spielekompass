/**
 * Spielekompass: vollautomatische Erkennung über die Claude API.
 *
 * Ausnahme von der Regel „keine fremden Dienste“, ausdrücklich gewünscht
 * (persönliches Werkzeug). Ablauf je Spiel:
 *   Foto (verkleinert) → Claude erkennt das Spiel, recherchiert per Websuche zuerst auf BoardGameGeek,
 *   ergänzt aus weiteren Quellen, ordnet ein und nennt den Bildausschnitt der Schachtel
 *   → Titelbild wird automatisch zugeschnitten, Angaben werden eingetragen.
 *
 * Der API-Schlüssel liegt nur auf diesem Gerät (localStorage) und ist nicht Teil von Sicherungen.
 * Die Anfragen gehen direkt vom Browser an api.anthropic.com.
 */
import { autoPrompt, parseRecognition, shelfPrompt, imagesPrompt, einsatzPrompt } from './game-data.js';
import { readPolitik } from './politik-data.js';
import { fullExtra, komplettPrompt } from './komplett.js';

const API_URL = 'https://api.anthropic.com/v1/messages';
export const MODEL = 'claude-opus-5-5';
const KEY_NAME = 'leeway-spielekompass-schluessel';
const MAX_CONTINUE = 5; // so oft darf Claude eine lange Recherche fortsetzen (pause_turn)

export function getApiKey() {
  try { return localStorage.getItem(KEY_NAME) || ''; } catch { return ''; }
}
export function setApiKey(key) {
  try {
    if (key) localStorage.setItem(KEY_NAME, key.trim()); else localStorage.removeItem(KEY_NAME);
  } catch { /* privater Modus: Schlüssel gilt nur für diese Sitzung nicht */ }
}
export const hasApiKey = () => !!getApiKey();

export class RecognitionError extends Error {
  constructor(message, { fatal = false } = {}) {
    super(message);
    this.fatal = fatal; // true = weitere Spiele der Warteschlange gar nicht erst versuchen
  }
}

async function callClaude(body) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': getApiKey(),
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RecognitionError('Keine Verbindung zu Claude. Bitte Internetverbindung prüfen.');
  }
  if (res.ok) return res.json();
  let detail = '';
  try { detail = (await res.json())?.error?.message || ''; } catch { /* keine Details */ }
  if (res.status === 401 || res.status === 403) throw new RecognitionError('Der API-Schlüssel wurde abgelehnt. Bitte unter „Einstellungen → Verbindungen → Claude API“ prüfen.', { fatal: true });
  if (/credit|balance|billing/i.test(detail)) throw new RecognitionError('Das Guthaben für die Claude API ist aufgebraucht. Bitte in der Claude Console aufladen.', { fatal: true });
  if (res.status === 429) throw new RecognitionError('Zu viele Anfragen auf einmal. Bitte in einer Minute erneut versuchen.');
  if (res.status >= 500) throw new RecognitionError('Claude ist gerade überlastet. Bitte später erneut versuchen.');
  throw new RecognitionError(`Anfrage abgelehnt (${res.status})${detail ? `: ${detail}` : ''}`);
}

/**
 * Erkennt ein Spiel. imageBase64 = JPEG ohne „data:“-Vorspann oder null (dann nur über den Titel).
 * Liefert den Patch für das Spiel (inkl. cropBox) wie parseRecognition.
 */
/** Schickt den Auftrag mit Websuche an Claude und liefert den Text der Antwort (setzt lange Recherchen fort). */
async function askWithSearch(content, { maxTokens = 16000, searches = 6, fetches = 4 } = {}) {
  const user = { role: 'user', content };
  const base = {
    model: MODEL,
    max_tokens: maxTokens,
    output_config: { effort: 'medium' },
    fallbacks: 'default',
    tools: [
      { type: 'web_search_20260209', name: 'web_search', max_uses: searches },
      { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: fetches },
    ],
  };
  let assistant = [];
  for (let n = 0; n <= MAX_CONTINUE; n += 1) {
    const messages = assistant.length ? [user, { role: 'assistant', content: assistant }] : [user];
    const res = await callClaude({ ...base, messages });
    assistant = [...assistant, ...(res.content || [])];
    if (res.stop_reason === 'refusal') throw new RecognitionError('Claude hat die Anfrage abgelehnt.');
    if (res.stop_reason !== 'pause_turn') break;
  }
  return assistant.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

/**
 * Erkennt ein Spiel. imageBase64 = JPEG ohne „data:“-Vorspann oder null (dann nur über den Titel).
 * Liefert den Patch für das Spiel (inkl. cropBox) wie parseRecognition.
 */
export async function recognizeGame(game, imageBase64) {
  const content = [];
  if (imageBase64) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } });
  // Einsatzkarte und politische Einordnung kommen gleich mit, dann ist nach einer Anfrage alles da.
  content.push({ type: 'text', text: autoPrompt(game, !!imageBase64, fullExtra({ file: false })) });
  const answer = await askWithSearch(content, { maxTokens: 24000 });
  try {
    const [r] = parseRecognition(answer, [game.id]);
    const politik = r.politik ? readPolitik(r.politik) : undefined;
    return politik ? { ...r.patch, politik } : r.patch;
  } catch (err) {
    throw new RecognitionError(`Claude hat keine verwertbaren Angaben geliefert. ${err.message}`);
  }
}

/** Liest ein oder mehrere Regalfotos (Schachtelrücken). Liefert Claudes Antwort als Text (für applyShelf). */
export async function recognizeShelf(imagesBase64) {
  const content = imagesBase64.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }));
  content.push({ type: 'text', text: shelfPrompt(imagesBase64.length, { search: true }) });
  return askWithSearch(content, { maxTokens: 32000, searches: 15, fetches: 8 });
}

/** Einsatzkarten für mehrere Spiele (Text-Auftrag „einsatz“). Liefert Claudes Antwort als Text (für applyRecognition). */
export async function recognizeEinsatz(games) {
  return askWithSearch([{ type: 'text', text: einsatzPrompt(games) }], { maxTokens: 16000, searches: 4 + games.length, fetches: 4 });
}

/** Sucht Schachtelbilder für mehrere Spiele (Text-Auftrag „bilder“). Liefert Claudes Antwort als Text (für applyRecognition). */
export async function recognizeImages(games) {
  return askWithSearch([{ type: 'text', text: imagesPrompt(games) }], { maxTokens: 8000, searches: 10, fetches: Math.min(20, games.length + 2) });
}

/** Ergänzt Cover, Einsatzkarte und politische Einordnung für wenige Spiele (Text-Auftrag „komplett“). */
export async function recognizeKomplett(games) {
  return askWithSearch([{ type: 'text', text: komplettPrompt(games, { file: false }) }],
    { maxTokens: 32000, searches: 4 + 2 * games.length, fetches: 2 + games.length });
}
