/**
 * Spielekompass: Perspektive „Politische Bildung“ (ohne Programmcode für die Oberfläche).
 *
 * Dieselben Spiele, ein anderer Blick: Claude prüft ehrlich, ob ein Spiel eine gesellschaftliche Frage
 * wirklich erfahrbar macht. Nur geeignete Spiele bekommen eine politische Einsatzkarte, deren Herzstück
 * das Debriefing ist (Erleben, Analysieren, Übertragen, Urteilen). Nicht geeignete fallen in dieser
 * Perspektive aus der Kartei und bleiben in der pädagogischen Sicht wie gewohnt.
 *
 * Am Spiel (Feld „politik“):
 * {
 *   eignung: 'gut' | 'bedingt' | 'nicht', begruendung,           // ehrliche Einschätzung mit Grund
 *   dimensionen: ['polity' | 'policy' | 'politics'], themen: [], modi: [], kontrovers: 'niedrig' | 'mittel' | 'hoch', settings: [],
 *   kern, lernziel, alter,                                       // politischer Kern als Leitfrage, überprüfbares Lernziel
 *   debriefing: { erleben: [{ frage, ziel }], analysieren: [], uebertragen: [], urteilen: [] }, nachfrage,
 *   kontroversen, interventionen: [{ titel, text }], leitung, anknuepfung,
 *   edited, at
 * }
 *
 * Einheiten (Datenbereich „units“): mehrere Spiele zu einem Ablauf gebündelt.
 * { id, title, setting, alter, gruppe, lernziel, dimensionen, themen, kontrovers,
 *   schritte: [{ minuten, titel, text, gameId, intervention }], material, createdAt, updatedAt }
 */
import { norm } from '../core/utils.js';
import { ANSWER_MARK, NEW_TITLE, FILE_TAIL, extractJSON, text, toInt } from './game-data.js';

// ---------------------------------------------------------------- Begriffe
export const EIGNUNG = [
  { id: 'gut', label: 'Gut geeignet' },
  { id: 'bedingt', label: 'Bedingt geeignet' },
  { id: 'nicht', label: 'Nicht geeignet' },
];
export const DIMENSIONEN = [
  { id: 'polity', label: 'Polity', long: 'Polity · Regeln & Institutionen' },
  { id: 'policy', label: 'Policy', long: 'Policy · Inhalte & Verteilung' },
  { id: 'politics', label: 'Politics', long: 'Politics · Aushandlung & Macht' },
];
export const THEMEN = [
  { id: 'macht', label: 'Macht & Herrschaft' },
  { id: 'ungleichheit', label: 'Ungleichheit & Verteilung' },
  { id: 'kooperation', label: 'Kooperation & Solidarität' },
  { id: 'gerechtigkeit', label: 'Regeln & Gerechtigkeit' },
  { id: 'konflikt', label: 'Konflikt & Aushandlung' },
  { id: 'diversitaet', label: 'Diversität & Repräsentation' },
];
export const MODI = [
  { id: 'wettbewerb', label: 'Wettbewerb' },
  { id: 'kooperation', label: 'Kooperation' },
  { id: 'verhandlung', label: 'Verhandlung' },
  { id: 'abstimmung', label: 'Abstimmung' },
  { id: 'asymmetrie', label: 'Asymmetrische Rollen' },
];
export const KONTROVERS = [
  { id: 'niedrig', label: 'niedrig' },
  { id: 'mittel', label: 'mittel' },
  { id: 'hoch', label: 'hoch' },
];
export const SETTINGS = [
  { id: 'unterricht45', label: 'Unterricht 45 Min.' },
  { id: 'unterricht90', label: 'Unterricht 90 Min.' },
  { id: 'projekttag', label: 'Projekttag' },
  { id: 'seminar', label: 'Seminar / Fortbildung' },
];
export const STEPS = [
  { id: 'erleben', label: 'Erleben', hint: 'Wie ging es dir? Gefühle und Kipppunkte benennen, noch nicht bewerten.' },
  { id: 'analysieren', label: 'Analysieren', hint: 'Welche Regel, welche Macht hat das bewirkt?' },
  { id: 'uebertragen', label: 'Übertragen', hint: 'Wo gibt es das in unserer Gesellschaft?' },
  { id: 'urteilen', label: 'Urteilen', hint: 'Begründetes Urteil mit Kriterium, keine bloße Meinung.' },
];
const lab = (list) => (id) => list.find((x) => x.id === id)?.label || id;
export const eignungLabel = lab(EIGNUNG);
export const dimLabel = lab(DIMENSIONEN);
export const themaLabel = lab(THEMEN);
export const modusLabel = lab(MODI);
export const settingLabel = lab(SETTINGS);

// ---------------------------------------------------------------- Zustand am Spiel
/** Wurde das Spiel schon auf politische Bildung geprüft? */
export const polChecked = (g) => !!g.politik && EIGNUNG.some((e) => e.id === g.politik.eignung);
/** Gehört das Spiel in die Perspektive „Politische Bildung“ (gut oder bedingt geeignet)? */
export const polSuitable = (g) => polChecked(g) && g.politik.eignung !== 'nicht';
/** Hat das Spiel eine politische Einsatzkarte mit Inhalt? */
export const hasPolCard = (g) => polSuitable(g) && !!(g.politik.kern || STEPS.some((s) => (g.politik.debriefing?.[s.id] || []).length));
/** Spiele, die Claude noch prüfen soll. */
export const needsPolitik = (g) => !g.sample && !!g.title && g.title !== NEW_TITLE && !polChecked(g);
export const POL_BATCH = 8; // so viele Spiele je Sammel-Auftrag (danach geht es im selben Ablauf mit den nächsten weiter)

// ---------------------------------------------------------------- Filtern
export const emptyPolFilter = () => ({ eignung: [], dimensionen: [], themen: [], modi: [], kontrovers: [], settings: [] });
export const polFilterCount = (f) => Object.values(f).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);

/**
 * Politische Filter auf eine Ergebnisliste von filterGames anwenden.
 * Eignung, Kontroverspotenzial: eine der gewählten. Dimension, Thema, Modus, Setting: mindestens eine der gewählten.
 * Nur geeignete Spiele (gut oder bedingt) bleiben in der Liste.
 */
export function filterPol(results, f) {
  const any = (sel, list) => !sel.length || sel.some((x) => (list || []).includes(x));
  return results.filter(({ game: g }) => {
    if (!polSuitable(g)) return false;
    const p = g.politik;
    if (f.eignung.length && !f.eignung.includes(p.eignung)) return false;
    if (f.kontrovers.length && !f.kontrovers.includes(p.kontrovers)) return false;
    return any(f.dimensionen, p.dimensionen) && any(f.themen, p.themen) && any(f.modi, p.modi) && any(f.settings, p.settings);
  }).sort((a, b) => (a.game.politik.eignung === b.game.politik.eignung ? 0 : a.game.politik.eignung === 'gut' ? -1 : 1));
}

// ---------------------------------------------------------------- Auftrag an Claude
const ids = (list) => list.map((x) => x.id).join(', ');

export const POL_RULES = `Wichtig: Sei ehrlich und streng. Nicht jedes Spiel taugt für politische Bildung, und das ist in Ordnung.
Ein Spiel ist nur geeignet, wenn seine Regeln selbst eine gesellschaftliche Frage erfahrbar machen (z. B. Knappheit und Verteilung, Mehrheit und Minderheit, Macht durch Information, ungleiche Startbedingungen, Regeln, die Gewinner erzeugen, Kooperation gegen Eigennutz). Interpretiere nichts hinein: Ist das Thema nur Kulisse (Fantasy, Krimi, Party, Wortspiel, Geschicklichkeit), ist es „nicht“ geeignet. Lieber „nicht“ als ein schwaches „bedingt“.

- eignung: gut, bedingt oder nicht
  - gut = die politische Erfahrung entsteht durch die Regeln von selbst
  - bedingt = trägt nur mit Regel-Intervention, nur für bestimmte Gruppen oder mit hohem Aufwand (z. B. sehr lang)
  - nicht = kein gesellschaftlicher Kern, an den ein Debriefing anknüpfen kann
- begruendung: 1 bis 3 Sätze, warum. Bei „nicht“ konkret, was fehlt.

Nur bei gut oder bedingt außerdem:
- dimensionen: 1 bis 2 aus ${ids(DIMENSIONEN)} (Polity = Regeln und Institutionen, Policy = Inhalte und Verteilung, Politics = Aushandlung, Macht, Konflikt)
- themen: 1 bis 3 aus ${ids(THEMEN)}
- modi: 1 bis 3 aus ${ids(MODI)} (wie die Spielenden es erleben)
- kontrovers: niedrig, mittel oder hoch (wie leicht das Gespräch politisch heikel wird)
- settings: passende aus ${ids(SETTINGS)} (ehrlich nach Spieldauer plus mindestens 20 Minuten Debriefing)
- alter: ab welchem Alter es politisch trägt, z. B. „ab 14 J.“
- kern: der politische Kern als eine Leitfrage, z. B. „Wenn es nicht für alle reicht: Darf eine Mehrheit entscheiden, wer dazugehört?“
- lernziel: ein überprüfbares Lernziel in einem Satz („Die Teilnehmenden …“)
- debriefing: das Herzstück. Je Schritt 1 bis 2 Fragen, jede mit „ziel“ (wozu die Frage dient, ein kurzer Satz):
  - erleben: an das konkrete Spielgeschehen anknüpfen, Kipppunkte und Gefühle benennen lassen (nicht „Hat es Spaß gemacht?“)
  - analysieren: welche Regel, welche Information, welche Macht hat das bewirkt? Wer hatte Einfluss und warum?
  - uebertragen: offen fragen, wo es das in der Gesellschaft gibt, ohne Beispiele vorzugeben oder eine Deutung nahezulegen
  - urteilen: eine Urteilsfrage, die ein Kriterium verlangt (legitim, gerecht, angemessen?), keine Ja/Nein-Frage
  Gute Fragen beziehen sich auf genau dieses Spiel, sind offen, nicht suggestiv, und überwältigen nicht (Beutelsbacher Konsens).
- nachfrage: ein Tipp für eine gute Nachfrage, z. B. „Statt ‚War das fair?‘ besser: ‚Nach welchem Maßstab wäre es fair gewesen?‘“
- kontroversen: wo das Gespräch kippen kann und wie man im Beutelsbacher Konsens bleibt (Überwältigungsverbot, Kontroversität), 2 bis 3 Sätze
- interventionen: 1 bis 3 Regeländerungen, die das politische Thema zuspitzen, je mit titel (2 bis 4 Worte) und text (was man ändert und was es zeigt)
- leitung: Rolle der Leitung: Wer Regeln setzt, übt Macht aus. 1 bis 2 Sätze
- anknuepfung: Bezug zu Lehrplan Oberstufe (Politik/Sozialkunde) und Jugendarbeit, 1 bis 2 Sätze`;

export const POL_ITEM = `"politik": {"eignung": "gut", "begruendung": "…", "dimensionen": ["politics"], "themen": ["ungleichheit"], "modi": ["abstimmung"],
     "kontrovers": "hoch", "settings": ["unterricht90"], "alter": "ab 14 J.", "kern": "…", "lernziel": "…",
     "debriefing": {"erleben": [{"frage": "…", "ziel": "…"}], "analysieren": [{"frage": "…", "ziel": "…"}], "uebertragen": [{"frage": "…", "ziel": "…"}], "urteilen": [{"frage": "…", "ziel": "…"}]},
     "nachfrage": "…", "kontroversen": "…", "interventionen": [{"titel": "…", "text": "…"}], "leitung": "…", "anknuepfung": "…"}`;

/** Text-Auftrag: Eignung prüfen und politische Einsatzkarte schreiben (ohne Fotos, kostet nichts extra). */
export function politikPrompt(games) {
  const list = games.map((g) => `- Kennung ${g.id}: „${g.title}“${g.publisher ? `, ${g.publisher}` : ''}${g.year ? `, ${g.year}` : ''}${g.bggId ? `, BoardGameGeek-Nummer ${g.bggId}` : ''}`).join('\n');
  return `Ich bin Multiplikator:in in der politischen Bildung (Schule ab Oberstufe, Jugendarbeit, Fortbildungen) und nutze Gesellschaftsspiele als Methode: erst spielen, dann ein strukturiertes Debriefing. Bitte prüfe ${games.length === 1 ? 'dieses Spiel' : `jedes dieser ${games.length} Spiele`}:
${list}

${POL_RULES}
- Nutze bei Bedarf die Websuche (Spielregel, BoardGameGeek). Jedes Spiel genau einmal, mit seiner Kennung.

Antworte nur mit einem JSON-Codeblock in genau diesem Format, ohne weiteren Text:
\`\`\`json
{"${ANSWER_MARK}": 1, "auftrag": "politik", "spiele": [
  {"kennung": "…", ${POL_ITEM}},
  {"kennung": "…", "politik": {"eignung": "nicht", "begruendung": "…"}}
]}
\`\`\`
Kennst du ein Spiel nicht sicher, lass es weg. Erfinde nichts.${games.length > 4 ? `\n${FILE_TAIL}` : ''}`;
}

// ---------------------------------------------------------------- Antwort lesen
const pick = (values, list, max) => {
  const out = [];
  for (const v of Array.isArray(values) ? values : []) {
    const key = norm(String(v || '')).trim();
    const hit = list.find((x) => x.id === key || norm(x.label) === key || key.startsWith(x.id));
    if (hit && !out.includes(hit.id)) out.push(hit.id);
  }
  return out.slice(0, max);
};
const one = (v, list) => pick([v], list, 1)[0] || '';

/** Liest die politische Einordnung. Liefert undefined, wenn nichts Brauchbares drinsteht. */
export function readPolitik(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const eignung = one(raw.eignung === 'nicht geeignet' ? 'nicht' : raw.eignung, EIGNUNG);
  if (!eignung) return undefined;
  const out = { eignung, begruendung: text(raw.begruendung, 600) || '', at: new Date().toISOString() };
  if (eignung === 'nicht') return out;
  const qs = (v) => (Array.isArray(v) ? v : []).map((q) => (typeof q === 'string' ? { frage: text(q, 300) } : q && typeof q === 'object' ? { frage: text(q.frage, 300), ziel: text(q.ziel, 200) || '' } : null))
    .filter((q) => q && q.frage).slice(0, 3).map((q) => ({ frage: q.frage, ziel: q.ziel || '' }));
  const d = raw.debriefing && typeof raw.debriefing === 'object' ? raw.debriefing : {};
  return {
    ...out,
    dimensionen: pick(raw.dimensionen, DIMENSIONEN, 3),
    themen: pick(raw.themen, THEMEN, 4),
    modi: pick(raw.modi, MODI, 4),
    kontrovers: one(raw.kontrovers, KONTROVERS),
    settings: pick(raw.settings, SETTINGS, 4),
    alter: text(raw.alter, 30) || '',
    kern: text(raw.kern, 300) || '',
    lernziel: text(raw.lernziel, 400) || '',
    debriefing: Object.fromEntries(STEPS.map((s) => [s.id, qs(d[s.id] || d[s.label] || d[norm(s.label)])])),
    nachfrage: text(raw.nachfrage, 300) || '',
    kontroversen: text(raw.kontroversen, 700) || '',
    interventionen: (Array.isArray(raw.interventionen) ? raw.interventionen : []).slice(0, 4)
      .map((x) => (x && typeof x === 'object' ? { titel: text(x.titel, 60) || '', text: text(x.text, 500) || '' } : null)).filter((x) => x && x.text),
    leitung: text(raw.leitung, 500) || '',
    anknuepfung: text(raw.anknuepfung, 500) || '',
  };
}

/** Ist der Text eine Antwort auf den Auftrag „politik“? */
export const isPolitikAnswer = (raw) => /"auftrag"\s*:\s*"politik"/.test(String(raw || ''));

/**
 * Antwort auf den Auftrag „politik“ → [{ id, patch: { politik } }].
 * Zuordnung nur über die Kennung (auch die kurze aus dem Verleih-Link).
 */
export function parsePolitik(raw, gameIds) {
  const data = extractJSON(raw);
  const items = Array.isArray(data?.spiele) ? data.spiele : [];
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
    const politik = readPolitik(it.politik || it);
    if (!politik) continue;
    used.add(id);
    out.push({ id, patch: { politik } });
  }
  if (!out.length) throw new Error('Die Antwort passt zu keinem der Spiele. Bitte den Auftrag aus diesem Spielekompass verwenden.');
  if (data?.abgeschnitten) out.truncated = true;
  return out;
}

/** Politische Einsatzkarte aus dem Formular „Anpassen“. */
export function politikFromForm(prev = {}, v = {}) {
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  // Fragen: eine pro Zeile, Ziel nach „ – “
  const qs = (s) => lines(s).slice(0, 3).map((l) => { const [f, ...z] = l.split(/\s+[–-]\s+Ziel:\s*/i); return { frage: f.slice(0, 300), ziel: z.join(' ').slice(0, 200) }; });
  const ints = lines(v.interventionen).slice(0, 4).map((l) => { const [t, ...r] = l.split(/:\s+/); return r.length ? { titel: t.slice(0, 60), text: r.join(': ').slice(0, 500) } : { titel: '', text: t.slice(0, 500) }; });
  const eignung = EIGNUNG.some((e) => e.id === v.eignung) ? v.eignung : prev.eignung || 'gut';
  return {
    ...prev,
    eignung,
    begruendung: String(v.begruendung || '').trim().slice(0, 600),
    kern: String(v.kern || '').trim().slice(0, 300),
    lernziel: String(v.lernziel || '').trim().slice(0, 400),
    debriefing: Object.fromEntries(STEPS.map((s) => [s.id, qs(v[`deb_${s.id}`])])),
    nachfrage: String(v.nachfrage || '').trim().slice(0, 300),
    kontroversen: String(v.kontroversen || '').trim().slice(0, 700),
    interventionen: ints,
    leitung: String(v.leitung || '').trim().slice(0, 500),
    anknuepfung: String(v.anknuepfung || '').trim().slice(0, 500),
    edited: true,
  };
}
export const questionsToText = (list = []) => list.map((q) => (q.ziel ? `${q.frage} – Ziel: ${q.ziel}` : q.frage)).join('\n');

// ---------------------------------------------------------------- Einheiten
/** Anfangszeit jedes Schritts in Minuten ab Beginn. */
export function stepTimes(schritte = []) {
  let t = 0;
  return schritte.map((s) => { const from = t; t += Number(s.minuten) || 0; return { from, to: t }; });
}
export const unitMinutes = (u) => (u.schritte || []).reduce((n, s) => n + (Number(s.minuten) || 0), 0);
export const unitGames = (u, games) => [...new Set((u.schritte || []).map((s) => s.gameId).filter(Boolean))]
  .map((id) => games.find((g) => g.id === id)).filter(Boolean);

/** Zeile „Unterricht 90 Min. · ab 14 J. · 12–24 Personen“. */
export const unitMeta = (u) => [
  u.setting ? settingLabel(u.setting) : '',
  // „Unterricht 90 Min.“ nennt die Dauer schon selbst.
  unitMinutes(u) && !String(u.setting || '').startsWith('unterricht') ? `${unitMinutes(u)} Min.` : '',
  u.alter, u.gruppe,
].filter(Boolean).join(' · ');

/** Prüft, ob die Exemplare für die Gruppe reichen. Liefert einen Hinweistext oder ''. */
export function unitCapacityHint(u, games) {
  const max = Number(String(u.gruppe || '').match(/(\d+)\s*(?:Personen)?\s*$/)?.[1]) || 0;
  if (!max) return '';
  const short = unitGames(u, games).filter((g) => g.playersMax && g.playersMax < max);
  if (!short.length) return '';
  return `Du hast je ein Exemplar. ${short.map((g) => `${g.title} reicht für ${g.playersMax} Personen`).join(', ')}. Bei ${max} Personen spielen Gruppen nacheinander oder die anderen beobachten.`;
}

/** Auftrag an Claude: eine Einheit aus den geeigneten Spielen der Kartei vorschlagen. */
export function unitPrompt(games, { thema = '', setting = '', alter = '', gruppe = '' } = {}) {
  const list = games.map((g) => {
    const p = g.politik || {};
    return `- Kennung ${g.id}: „${g.title}“ (${eignungLabel(p.eignung)}; ${[...(p.dimensionen || []).map(dimLabel), ...(p.themen || []).map(themaLabel)].join(', ')}${g.playersMin ? `; ${g.playersMin}–${g.playersMax || g.playersMin} Personen` : ''}${g.durationMin ? `; ${g.durationMin}${g.durationMax && g.durationMax !== g.durationMin ? `–${g.durationMax}` : ''} Min.` : ''})${p.kern ? ` Kern: ${p.kern}` : ''}`;
  }).join('\n');
  return `Ich bin Multiplikator:in in der politischen Bildung und plane eine Einheit mit Gesellschaftsspielen als Methode (erst spielen, dann strukturiertes Debriefing: Erleben, Analysieren, Übertragen, Urteilen).
Rahmen: ${[thema && `Thema/Lernziel: ${thema}`, setting && `Setting: ${settingLabel(setting)}`, alter && `Alter: ${alter}`, gruppe && `Gruppe: ${gruppe}`].filter(Boolean).join(' · ') || 'frei, schlage einen sinnvollen Rahmen vor'}

Diese Spiele aus meiner Sammlung sind für politische Bildung geeignet. Nimm nur Spiele aus dieser Liste, höchstens 3, und nur, wenn sie zum Lernziel wirklich etwas beitragen:
${list}

Plane einen Ablauf mit Zeiten (Summe passend zum Setting), mindestens so viel Zeit fürs Debriefing wie fürs Spielen, mit Rahmen setzen am Anfang und Urteilen am Ende. Bei Spielschritten: kennung des Spiels und, wenn sinnvoll, eine Regel-Intervention. Bleib im Beutelsbacher Konsens.

Antworte nur mit einem JSON-Codeblock in genau diesem Format, ohne weiteren Text:
\`\`\`json
{"${ANSWER_MARK}": 1, "auftrag": "einheit", "einheit": {
  "titel": "…", "setting": "${ids(SETTINGS).split(', ')[1]}", "alter": "ab 14 J.", "gruppe": "12–24 Personen", "lernziel": "Die Teilnehmenden …",
  "dimensionen": ["politics"], "themen": ["ungleichheit"], "kontrovers": "hoch",
  "schritte": [{"minuten": 10, "titel": "Rahmen setzen", "text": "…"}, {"minuten": 25, "titel": "…", "text": "…", "kennung": "…", "intervention": "…"}],
  "material": "…"
}}
\`\`\``;
}

export const isUnitAnswer = (raw) => /"auftrag"\s*:\s*"einheit"/.test(String(raw || ''));

/** Einheit aus Claudes Antwort (oder einer Datei) lesen. gameIds = Kennungen der eigenen Spiele. */
export function readUnit(raw, gameIds = []) {
  const data = extractJSON(raw);
  const u = data?.einheit && typeof data.einheit === 'object' ? data.einheit : data;
  if (!u || typeof u !== 'object') throw new Error('In der Antwort steht keine Einheit.');
  const findId = (k) => {
    if (typeof k !== 'string' || !k) return '';
    if (gameIds.includes(k)) return k;
    const short = k.replace(/-/g, '');
    const hits = short.length >= 8 ? gameIds.filter((x) => String(x).replace(/-/g, '').startsWith(short)) : [];
    return hits.length === 1 ? hits[0] : '';
  };
  const schritte = (Array.isArray(u.schritte) ? u.schritte : []).slice(0, 12)
    .map((s) => (s && typeof s === 'object' ? {
      minuten: toInt(s.minuten, 1, 480) || 10, titel: text(s.titel, 80) || 'Schritt', text: text(s.text, 600) || '',
      gameId: findId(s.kennung || s.gameId), intervention: text(s.intervention, 300) || '',
    } : null)).filter(Boolean);
  if (!schritte.length) throw new Error('Die Einheit hat keinen Ablauf.');
  return {
    title: text(u.titel || u.title, 80) || 'Neue Einheit',
    setting: one(u.setting, SETTINGS),
    alter: text(u.alter, 30) || '',
    gruppe: text(u.gruppe, 40) || '',
    lernziel: text(u.lernziel, 400) || '',
    dimensionen: pick(u.dimensionen, DIMENSIONEN, 3),
    themen: pick(u.themen, THEMEN, 4),
    kontrovers: one(u.kontrovers, KONTROVERS),
    schritte,
    material: text(u.material, 500) || '',
  };
}

// ---------------------------------------------------------------- Verleih-Link (kurze Form)
const clip = (t, max) => { const s = String(t || '').trim(); return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + ' …' : s; };

/** Politische Karte in kurzer Form für den Link (oder 0). Nicht geeignet: nur Eignung und Grund. */
export function politikRow(p) {
  if (!p || !EIGNUNG.some((e) => e.id === p.eignung)) return 0;
  const o = { e: p.eignung, w: clip(p.begruendung, 400) };
  if (p.eignung === 'nicht') return o;
  Object.assign(o, {
    d: p.dimensionen || [], t: p.themen || [], m: p.modi || [], c: p.kontrovers || '', s: p.settings || [], a: clip(p.alter, 30),
    k: clip(p.kern, 300), l: clip(p.lernziel, 400),
    q: STEPS.map((s) => (p.debriefing?.[s.id] || []).map((q) => [clip(q.frage, 300), clip(q.ziel, 200)])),
    n: clip(p.nachfrage, 300), x: clip(p.kontroversen, 600), i: (p.interventionen || []).map((x) => [clip(x.titel, 60), clip(x.text, 400)]),
    r: clip(p.leitung, 400), b: clip(p.anknuepfung, 400),
  });
  return o;
}

/** Kurze Form aus dem Link → politik wie in der eigenen Kartei. */
export function politikFromRow(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || !EIGNUNG.some((e) => e.id === o.e)) return null;
  const str = (x) => (typeof x === 'string' ? x : '');
  const arr = (x, list) => (Array.isArray(x) ? x.filter((v) => list.some((l) => l.id === v)) : []);
  const p = { eignung: o.e, begruendung: str(o.w) };
  if (o.e === 'nicht') return p;
  return {
    ...p,
    dimensionen: arr(o.d, DIMENSIONEN), themen: arr(o.t, THEMEN), modi: arr(o.m, MODI), settings: arr(o.s, SETTINGS),
    kontrovers: KONTROVERS.some((k) => k.id === o.c) ? o.c : '', alter: str(o.a), kern: str(o.k), lernziel: str(o.l),
    debriefing: Object.fromEntries(STEPS.map((s, n) => [s.id, (Array.isArray(o.q?.[n]) ? o.q[n] : []).filter(Array.isArray).map((q) => ({ frage: str(q[0]), ziel: str(q[1]) })).filter((q) => q.frage)])),
    nachfrage: str(o.n), kontroversen: str(o.x),
    interventionen: (Array.isArray(o.i) ? o.i : []).filter(Array.isArray).map((x) => ({ titel: str(x[0]), text: str(x[1]) })).filter((x) => x.text),
    leitung: str(o.r), anknuepfung: str(o.b),
  };
}

/** Einheit in kurzer Form für den Link. shortId = Funktion für die kurze Spiel-Kennung. */
export function unitRow(u, shortId) {
  return {
    t: clip(u.title, 80), s: u.setting || '', a: clip(u.alter, 30), g: clip(u.gruppe, 40), l: clip(u.lernziel, 400),
    d: u.dimensionen || [], h: u.themen || [], c: u.kontrovers || '',
    x: (u.schritte || []).map((s) => [Number(s.minuten) || 0, clip(s.titel, 80), clip(s.text, 500), s.gameId ? shortId(s.gameId) : '', clip(s.intervention, 300)]),
  };
}

export function unitFromRow(o, n = 0) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.x)) return null;
  const str = (x) => (typeof x === 'string' ? x : '');
  return {
    id: `u${n}`, title: str(o.t) || 'Einheit', setting: SETTINGS.some((s) => s.id === o.s) ? o.s : '', alter: str(o.a), gruppe: str(o.g), lernziel: str(o.l),
    dimensionen: Array.isArray(o.d) ? o.d.filter((v) => DIMENSIONEN.some((x) => x.id === v)) : [],
    themen: Array.isArray(o.h) ? o.h.filter((v) => THEMEN.some((x) => x.id === v)) : [],
    kontrovers: KONTROVERS.some((k) => k.id === o.c) ? o.c : '',
    schritte: o.x.filter(Array.isArray).map((s) => ({ minuten: Number(s[0]) || 0, titel: str(s[1]), text: str(s[2]), gameId: str(s[3]), intervention: str(s[4]) })),
  };
}
