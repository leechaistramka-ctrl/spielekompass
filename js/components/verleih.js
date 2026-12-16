/**
 * Spielekompass: Verleih-Link mit Ausleihanfrage – ganz ohne Server.
 *
 * Ablauf:
 *   1. Du erzeugst in der App einen Link. Er enthält eine Momentaufnahme deiner Kartei (gepackt hinter „#“):
 *      Titel, Spielerzahl, Dauer, Alter, Einordnung, Bild-Adresse und ob ein Spiel frei oder verliehen ist,
 *      ab 1.11.0 auch Beschreibung, pädagogischer Einsatz, Verlag, Komplexität, Erklärvideo und eigene Erweiterungen.
 *      Nicht dabei: eigene Fotos, Notizen, Labels, Namen, Spielprotokoll, Spieleabende, frühere Ausleihen.
 *      Der Teil hinter „#“ wird vom Browser nie an den Webhoster geschickt. Es liegt also nichts im Netz.
 *   2. Gäste öffnen den Link (leihen.html), filtern und tippen „Ausleihe anfragen“. Dann öffnet sich
 *      WhatsApp, SMS, E-Mail oder das Teilen-Menü mit einer fertigen Nachricht an dich.
 *      In der Nachricht steht ein Anfrage-Link bzw. -Code.
 *   3. Du tippst den Anfrage-Link an oder kopierst die Nachricht und tippst in der Kartei „Anfrage übernehmen“.
 *      „Annehmen“ trägt den Verleih mit Rückgabedatum ein.
 *
 * Grenzen: Der Link aktualisiert sich nicht von selbst (bei Bedarf neuen Link schicken), und es gibt
 * keine echte Reservierung (zwei Personen können dasselbe Spiel anfragen; du entscheidest).
 */
import { todayISO } from '../core/utils.js';
import { DEFAULT_REMIND, daysSince, addLoanLog } from './play-data.js';
import { hasBggToken, fetchBggImages } from './game-bgg.js';
import { VARIANTS, BARRIERS, BARRIER_LEVELS } from './game-data.js';
import { politikRow, politikFromRow, unitRow, unitFromRow } from './politik-data.js';

const CONF_KEY = 'leeway-spielekompass-verleih';
export const LINK_VERSION = 1;
export const ANFRAGE_MARK = 'spielekompass-anfrage';
const SHORT_ID = 8; // so viele Zeichen der Spiel-Kennung reichen, um das Spiel wiederzufinden

// ---------------------------------------------------------------- Einstellungen auf dem Gerät
/** Name der Sammlung und Kontakt für Anfragen. Nur auf diesem Gerät, nicht Teil von Sicherungen. */
export function getVerleih() {
  try { return JSON.parse(localStorage.getItem(CONF_KEY) || 'null') || {}; } catch { return {}; }
}
export function setVerleih(patch) {
  const next = { ...getVerleih(), ...patch };
  try { localStorage.setItem(CONF_KEY, JSON.stringify(next)); } catch { /* privater Modus */ }
  return next;
}

/** Art des Kontakts: 'mail', 'tel' oder '' (dann nur Teilen-Menü bzw. Kopieren). */
export function kontaktArt(k) {
  const s = String(k || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'mail';
  if (/^\+?\d{6,16}$/.test(s.replace(/[\s/()-]/g, ''))) return 'tel';
  return '';
}
export const telDigits = (k) => String(k || '').replace(/[^\d+]/g, '');

// ---------------------------------------------------------------- Packen und Entpacken
const toB64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (str) => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** Objekt → kurzer Text für die Adresse. „z“ = gepackt, „j“ = ungepackt (ältere Browser). */
export async function pack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (canZip()) {
    try { return `z${toB64url(await pipe(raw, new CompressionStream('deflate-raw')))}`; } catch { /* ungepackt */ }
  }
  return `j${toB64url(raw)}`;
}
export async function unpack(str) {
  const s = String(str || '').trim();
  let bytes = fromB64url(s.slice(1));
  if (s[0] === 'z') {
    if (!canZip()) throw new Error('Dieser Browser ist zu alt für den Link. Bitte Safari, Chrome oder Firefox aktualisieren.');
    bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  } else if (s[0] !== 'j') throw new Error('Unbekanntes Format.');
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---------------------------------------------------------------- Momentaufnahme der Kartei
/**
 * Nur diese Angaben verlassen das Gerät, als kompakte Liste:
 * [kurzeKennung, Titel, SpielerMin, SpielerMax, DauerMin, DauerMax, Alter, Spielart, Mechaniken, Kompetenzen,
 *  verliehen (1/0), zurück bis, beste Spielerzahl, Jahr, BGG-Nummer, Bild]
 * Bild = Adresse des Titelbilds aus dem Web: bei BoardGameGeek ohne „https://cf.geekdo-images.com/“, sonst ganz
 * (eigene Fotos passen nicht in einen Link).
 */
export const IMG_HOST = 'https://cf.geekdo-images.com/';
/** Nur Bilder von BoardGameGeek, gekürzt um den immer gleichen Anfang. */
export function imagePath(g) {
  const url = String(g.bggImage || (g.coverSource === 'bgg' ? g.coverUrl : '') || '');
  if (url.startsWith(IMG_HOST)) return url.slice(IMG_HOST.length);
  // Andere Bildquellen aus dem Web (Verlag, Wikimedia …): ganze Adresse, nur https.
  return /^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 600 ? url : '';
}
/** Gekürzte Adresse → vollständige Adresse. Ganze Adressen nur per https (BoardGameGeek oder andere Bildquellen). */
export function imageUrl(path) {
  const p = String(path || '');
  if (/^https:\/\//.test(p)) {
    if (/[\s"'<>]/.test(p) || p.length > 600) return '';
    try { const u = new URL(p); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; }
  }
  if (!p || /^[/\\]|^[a-z][\w+.-]*:|:\/\/|\.\.|[\s"'<>]/i.test(p)) return '';
  try {
    const u = new URL(IMG_HOST + p);
    return u.origin + '/' === IMG_HOST ? u.href : '';
  } catch { return ''; }
}
export const shortId = (id) => String(id).replace(/-/g, '').slice(0, SHORT_ID);

export function snapshotRow(g, { full = true } = {}) {
  return [
    shortId(g.id), g.title, g.playersMin || 0, g.playersMax || 0, g.durationMin || 0, g.durationMax || 0, g.ageMin || 0,
    g.category || '', g.mechanics || [], g.competences || [], g.loan ? 1 : 0, g.loan?.until || '', g.playersBest || '', g.year || 0, g.bggId || 0,
    imagePath(g),
    // Ab 1.11.0: ausführliche Infos für die Detailansicht der Gäste (keine Notizen, Labels oder Namen).
    ...(full ? detailRow(g) : []),
  ];
}

/** Längen-Grenzen, damit der Link handlich bleibt. */
export const TEXT_MAX = 900;
const clip = (t, max = TEXT_MAX) => {
  const s = String(t || '').trim().replace(/\s+\n/g, '\n');
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + ' …' : s;
};
const httpsUrl = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) && String(u).length <= 300 ? String(u) : '');

/** Zusatzspalten: Verlag, Beschreibung, pädagogischer Einsatz, Komplexität, Erklärvideo, eigene Erweiterungen. */
export function detailRow(g) {
  const owned = (g.expansions || []).filter((x) => x && x.owned && x.name).slice(0, 12).map((x) => clip(x.name, 80));
  return [
    clip(g.publisher, 80), clip(g.description), clip(g.pedagogy), Number(g.weight) || 0,
    httpsUrl(g.videoUrl), clip(g.videoChannel, 60), owned,
    // Ab 1.12.0: Themen-Schlagworte und realistische Spielzeit (eigene Angabe, sonst Schätzung von Claude).
    (g.tags || []).filter(Boolean).slice(0, 12).map((t) => clip(t, 40)),
    Number(g.ownMinutes || g.realMinutes) || 0, Number(g.explainMinutes) || 0,
    // Ab 1.14.1: Quellen (nur https-Adressen, ohne die BoardGameGeek-Seite, die kommt aus der BGG-Nummer).
    [...new Set((g.sources || []).map(httpsUrl).filter((u) => u && u !== g.bggUrl))].slice(0, 6),
    // Ab 1.16.0: Einsatzkarte, Varianten und Barrierefreiheit (ohne Schachtelinhalt, Notizen und Rückmeldungen).
    einsatzRow(g.einsatz),
    // Ab 1.17.0: Einordnung und politische Einsatzkarte (Perspektive „Politische Bildung“).
    politikRow(g.politik),
    // Ab 1.20.1: Kurzanleitung (Spalte 29) { z, a[], g[], e, v[], q } oder 0.
    anleitungRow(g.anleitung),
  ];
}

/** Kurzanleitung in kurzer Form für den Link. */
export function anleitungRow(a) {
  if (!a || typeof a !== 'object') return 0;
  const list = (x) => (Array.isArray(x) ? x.filter(Boolean).slice(0, 10).map((t) => clip(t, 300)) : []);
  const out = {};
  if (a.ziel) out.z = clip(a.ziel, 400);
  if (list(a.aufbau).length) out.a = list(a.aufbau);
  if (list(a.zug).length) out.g = list(a.zug);
  if (a.ende) out.e = clip(a.ende, 500);
  if (list(a.vergessen).length) out.v = list(a.vergessen);
  if (httpsUrl(a.quelle)) out.q = httpsUrl(a.quelle);
  return out.z || out.a || out.g ? out : 0;
}

/** Kurze Form aus dem Link → Kurzanleitung wie in der eigenen Kartei. */
export function anleitungFromRow(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const str = (x) => (typeof x === 'string' ? x : '');
  const list = (x) => (Array.isArray(x) ? x.map(str).filter(Boolean).slice(0, 10) : []);
  const out = { ziel: str(o.z), aufbau: list(o.a), zug: list(o.g), ende: str(o.e), vergessen: list(o.v), quelle: httpsUrl(o.q) };
  return out.ziel || out.aufbau.length || out.zug.length ? out : null;
}

/** Einsatzkarte in kurzer Form für den Link: { k, r, s, f, a, v: [[Stufe, Text, Ziel, Minuten]], b: { Bereich: [Stufe, Text] } } oder 0. */
export function einsatzRow(e) {
  if (!e || typeof e !== 'object') return 0;
  const out = {};
  if (e.kurz) out.k = clip(e.kurz, 400);
  if (e.rolle) out.r = clip(e.rolle, 400);
  if (e.stolpersteine) out.s = clip(e.stolpersteine, 400);
  if ((e.fragen || []).length) out.f = e.fragen.slice(0, 4).map((q) => clip(q, 160));
  if (e.anpassung) out.a = clip(e.anpassung, 400);
  const v = (e.varianten || []).filter((x) => VARIANTS.some((y) => y.id === x.stufe) && x.text).map((x) => [x.stufe, clip(x.text, 400), clip(x.ziel, 80), Number(x.minuten) || 0]);
  if (v.length) out.v = v;
  const b = {};
  for (const x of BARRIERS) { const it = e.barriere?.[x.id]; if (it && BARRIER_LEVELS.includes(it.stufe)) b[x.id] = [it.stufe, clip(it.text, 160)]; }
  if (Object.keys(b).length) out.b = b;
  return Object.keys(out).length ? out : 0;
}

/** Kurze Form aus dem Link → Einsatzkarte wie in der eigenen Kartei (nur Text, für die Anzeige). */
export function einsatzFromRow(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const str = (x) => (typeof x === 'string' ? x : '');
  const barriere = {};
  for (const x of BARRIERS) { const it = o.b?.[x.id]; if (Array.isArray(it) && BARRIER_LEVELS.includes(it[0])) barriere[x.id] = { stufe: it[0], text: str(it[1]) }; }
  return {
    kurz: str(o.k), rolle: str(o.r), stolpersteine: str(o.s), anpassung: str(o.a),
    fragen: Array.isArray(o.f) ? o.f.map(str).filter(Boolean) : [],
    varianten: Array.isArray(o.v) ? o.v.filter((x) => Array.isArray(x) && VARIANTS.some((y) => y.id === x[0]) && x[1])
      .map((x) => ({ stufe: x[0], text: str(x[1]), ziel: str(x[2]), minuten: Number(x[3]) > 0 ? Number(x[3]) : null })) : [],
    barriere, material: [],
  };
}

export function rowToGame(r) {
  const [id, title, playersMin, playersMax, durationMin, durationMax, ageMin, category, mechanics, competences, lent, bis, playersBest, year, bggId, img,
    publisher, description, pedagogy, weight, videoUrl, videoChannel, expansions, tags, realMinutes, explainMinutes, sources, einsatz, politik, anleitung] = r;
  return {
    id: String(id), title: String(title || ''), playersMin: playersMin || null, playersMax: playersMax || null,
    durationMin: durationMin || null, durationMax: durationMax || null, ageMin: ageMin || null,
    category: category || '', mechanics: Array.isArray(mechanics) ? mechanics : [], competences: Array.isArray(competences) ? competences : [],
    status: lent ? 'verliehen' : 'frei', bis: bis || '', playersBest: playersBest || '', year: year || null, bggId: bggId || null,
    // Ab 1.15.0 beim kurzen Link: „@<Name>“ = verschlüsseltes Cover im Repo (lädt leihen.js), sonst Web-Adresse.
    image: /^@[\w-]{16}$/.test(String(img || '')) ? '' : imageUrl(img),
    cover: /^@[\w-]{16}$/.test(String(img || '')) ? String(img).slice(1) : '',
    publisher: String(publisher || ''), description: String(description || ''), pedagogy: String(pedagogy || ''),
    weight: Number(weight) > 0 && Number(weight) <= 5 ? Number(weight) : null,
    videoUrl: httpsUrl(videoUrl), videoChannel: String(videoChannel || ''),
    expansions: Array.isArray(expansions) ? expansions.map(String).filter(Boolean) : [],
    tags: Array.isArray(tags) ? tags.map(String).filter(Boolean) : [],
    realMinutes: Number(realMinutes) > 0 ? Number(realMinutes) : null, explainMinutes: Number(explainMinutes) > 0 ? Number(explainMinutes) : null,
    sources: Array.isArray(sources) ? sources.map(httpsUrl).filter(Boolean).slice(0, 6) : [],
    einsatz: einsatzFromRow(einsatz),
    politik: politikFromRow(politik),
    anleitung: anleitungFromRow(anleitung),
  };
}

export const shareableGames = (store) => store.list('games').filter((g) => !g.sample && g.title && g.title !== 'Neues Spiel');

/**
 * Holt fehlende Bilder von BoardGameGeek (nur mit App-Schlüssel, nur für Spiele mit BGG-Nummer)
 * und merkt sie sich am Spiel. Liefert die Zahl der ergänzten Bilder.
 */
export async function fillShareImages(store, onProgress) {
  if (!hasBggToken()) return 0;
  const missing = shareableGames(store).filter((g) => g.bggId && !imagePath(g));
  if (!missing.length) return 0;
  const found = await fetchBggImages(missing.map((g) => g.bggId), onProgress);
  let n = 0;
  for (const g of missing) {
    const url = found.get(g.bggId);
    if (url && store.get('games', g.id)) { await store.update('games', g.id, { bggImage: url }); n += 1; }
  }
  return n;
}

/** Momentaufnahme für Gäste: { data, count, images }. */
export function shareData(store, { titel = '', kontakt = '', kurz = false } = {}) {
  const games = shareableGames(store).sort((a, b) => String(a.title).localeCompare(String(b.title), 'de'));
  const data = { v: LINK_VERSION, t: String(titel).trim().slice(0, 60), k: String(kontakt).trim().slice(0, 100), d: todayISO(), g: games.map((g) => snapshotRow(g, { full: !kurz })) };
  // Ab 1.17.0: Einheiten der politischen Bildung (nur mit Spielen aus dem Link, ohne Notizen). Nicht im langen Link ohne Details.
  const shared = new Set(games.map((g) => g.id));
  const units = kurz ? [] : store.list('units').filter((u) => (u.schritte || []).some((x) => shared.has(x.gameId)))
    .map((u) => unitRow({ ...u, schritte: (u.schritte || []).map((x) => (shared.has(x.gameId) ? x : { ...x, gameId: '' })) }, shortId));
  if (units.length) data.u = units;
  return { data, count: games.length, images: games.filter((g) => imagePath(g)).length };
}

/** Langer Link: alles steckt im Link selbst (ohne GitHub). Liefert { url, count, images }. */
export async function buildShareLink(store, opts = {}) {
  const { data, count, images } = shareData(store, opts);
  const base = new URL('leihen.html', location.href.split('#')[0]).href;
  return { url: `${base}#${await pack(data)}`, count, images, kurz: !!opts.kurz, lang: true };
}

/** Entpackte Momentaufnahme → Kartei für die Gast-Seite. */
export function karteiFromData(data) {
  if (!data || !Array.isArray(data.g)) throw new Error('Dieser Link enthält keine Kartei.');
  return {
    titel: String(data.t || ''), kontakt: String(data.k || ''), stand: String(data.d || ''), games: data.g.map(rowToGame).filter((g) => g.title),
    units: Array.isArray(data.u) ? data.u.map(unitFromRow).filter(Boolean) : [],
  };
}

/** Liest die Momentaufnahme aus dem „#“-Teil der Gast-Seite. */
export async function readShareLink(hash) {
  const code = String(hash || '').replace(/^#/, '');
  if (!code) throw new Error('Dieser Link ist unvollständig. Bitte den ganzen Link öffnen, so wie du ihn bekommen hast.');
  let data;
  try { data = await unpack(code); } catch (err) {
    throw new Error(/alt/.test(err.message) ? err.message : 'Dieser Link ist beschädigt oder unvollständig. Bitte den ganzen Link öffnen, so wie du ihn bekommen hast.');
  }
  return karteiFromData(data);
}

// ---------------------------------------------------------------- Anfrage
/** Spiele einer Anfrage: mehrere aus dem Ausleihkorb (items) oder eines (gameId, gameTitle). */
export const anfrageItems = (a) => (Array.isArray(a.items) && a.items.length ? a.items : [{ gameId: a.gameId, gameTitle: a.gameTitle }]);

/** Anfrage → Code (für Link und Nachricht). Bei mehreren Spielen zusätzlich gs = [[Kennung, Titel], …]. */
export const encodeAnfrage = (a) => {
  const items = anfrageItems(a);
  return pack({
    v: LINK_VERSION, g: items[0].gameId, t: items[0].gameTitle, n: a.name, von: a.von, bis: a.bis, m: a.nachricht || '', at: todayISO(),
    ...(items.length > 1 ? { gs: items.map((x) => [x.gameId, x.gameTitle]) } : {}),
  });
};

/** Anfrage-Link zurück in die App des Besitzers. */
export function anfrageLink(code, base = location.href) {
  return `${new URL('index.html', base.split('#')[0]).href}#/anfrage/${code}`;
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function decodeAnfrage(code) {
  let d;
  try { d = await unpack(code); } catch { throw new Error('Diese Anfrage ist beschädigt. Bitte die ganze Nachricht kopieren.'); }
  if (!d || typeof d.g !== 'string' || !d.n || !isDate(d.von) || !isDate(d.bis)) throw new Error('Diese Anfrage ist unvollständig.');
  const items = (Array.isArray(d.gs) ? d.gs : [[d.g, d.t]])
    .filter((x) => Array.isArray(x) && typeof x[0] === 'string')
    .slice(0, 30)
    .map(([id, t]) => ({ gameId: id.slice(0, 40), gameTitle: String(t || '').slice(0, 120) }));
  if (!items.length) throw new Error('Diese Anfrage ist unvollständig.');
  return {
    items, gameId: items[0].gameId, gameTitle: items[0].gameTitle, name: String(d.n).trim().slice(0, 60),
    von: d.von, bis: d.bis < d.von ? d.von : d.bis, nachricht: String(d.m || '').slice(0, 500), at: isDate(d.at) ? d.at : '',
    code,
  };
}

/** Sucht in einem beliebigen Text (Nachricht, Link) den Anfrage-Code. */
export function findAnfrageCode(text) {
  const s = String(text || '');
  const m = s.match(/#\/anfrage\/([zj][\w-]{8,})/) || s.match(new RegExp(`${ANFRAGE_MARK}:\\s*([zj][\\w-]{8,})`));
  return m ? m[1] : '';
}

/** Die fertige Nachricht, die der Gast verschickt. */
export function anfrageText(a, link, { kurz = (iso) => iso } = {}) {
  const items = anfrageItems(a);
  return [
    items.length > 1
      ? `Hallo! Ich würde gern diese ${items.length} Spiele vom ${kurz(a.von)} bis ${kurz(a.bis)} ausleihen:\n${items.map((x) => `• ${x.gameTitle}`).join('\n')}`
      : `Hallo! Ich würde gern „${items[0].gameTitle}“ vom ${kurz(a.von)} bis ${kurz(a.bis)} ausleihen.`,
    a.nachricht ? `\n${a.nachricht}` : '',
    `\nViele Grüße\n${a.name}`,
    `\n\nZum Übernehmen in den Spielekompass:\n${link}`,
  ].join('');
}

/** Spiel zur Anfrage finden: über die kurze Kennung, sonst über den Titel. */
export function findGame(store, a) {
  const games = store.list('games');
  return games.find((g) => shortId(g.id) === a.gameId)
    || games.find((g) => String(g.title).toLowerCase() === String(a.gameTitle).toLowerCase()) || null;
}

/** Daten für den Verleih-Eintrag aus einer Anfrage (reine Logik, ohne Speicher). */
export function loanFromAnfrage(a, personId, today = todayISO()) {
  const since = a.von > today ? a.von : today;
  const days = daysSince(since, a.bis);
  return {
    personId, name: a.name, since, until: a.bis,
    // Erinnern, wenn das Spiel einen Tag nach dem vereinbarten Ende noch nicht zurück ist.
    remindDays: days != null && days >= 0 ? days + 1 : DEFAULT_REMIND,
    snoozeUntil: null, viaLink: true,
  };
}

/** Annehmen: Person anlegen bzw. finden und Spiel als verliehen eintragen. item = eines der Spiele aus dem Ausleihkorb. */
export async function acceptAnfrage(store, a, item = null) {
  if (item) a = { ...a, gameId: item.gameId, gameTitle: item.gameTitle };
  const game = findGame(store, a);
  if (!game) throw new Error('Dieses Spiel gibt es in der Kartei nicht mehr.');
  const existing = store.list('people').find((p) => p.name.toLowerCase() === a.name.toLowerCase());
  const person = existing || await store.create('people', { name: a.name, kind: 'person' });
  const patch = { loan: loanFromAnfrage(a, person.id) };
  // War das Spiel an jemand anderen verliehen, bleibt diese Ausleihe in der Liste früherer Ausleihen.
  if (game.loan && game.loan.name !== a.name) patch.loanLog = addLoanLog(game);
  await store.update('games', game.id, patch);
  return game;
}
