/**
 * Spielekompass: Logik rund ums Spielen (ohne Oberfläche)
 * - Spielprotokoll auswerten (wie oft, wann zuletzt, mit wem)
 * - Verleih (Frist, Erinnerung)
 * - „Was spiele ich heute?“ (passende Spiele für Zeit und Personen)
 * - Spieleabend-Planer (Ablauf aus Bausteinen)
 */
import { todayISO, parseISODate } from '../core/utils.js';
import { NEW_TITLE } from './game-data.js';

// ---------------------------------------------------------------- Personen und Gruppen
export const PERSON_KINDS = [
  { id: 'person', label: 'Person' },
  { id: 'group', label: 'Gruppe' },
];
export const sortPeople = (list) => [...list].sort((a, b) => String(a.name).localeCompare(String(b.name), 'de', { sensitivity: 'base' }));

// ---------------------------------------------------------------- Datum
const DAY = 86400000;
/** Ganze Tage zwischen einem Datum (JJJJ-MM-TT) und heute. */
export function daysSince(dateISO, today = todayISO()) {
  const a = parseISODate(dateISO);
  const b = parseISODate(today);
  return a && b ? Math.round((b - a) / DAY) : null;
}
export function agoText(days) {
  if (days == null) return '';
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  if (days < 14) return `vor ${days} Tagen`;
  if (days < 60) return `vor ${Math.round(days / 7)} Wochen`;
  if (days < 730) return `vor ${Math.round(days / 30)} Monaten`;
  return `vor ${Math.round(days / 365)} Jahren`;
}
export const shortDate = (iso) => {
  const d = parseISODate(iso);
  return d ? d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' }) : '';
};

// ---------------------------------------------------------------- Spielprotokoll
/** Map gameId → { count, last, lastPlay } aus allen Einträgen des Protokolls. */
export function playStats(plays) {
  const map = new Map();
  for (const p of plays) {
    if (!p.gameId) continue;
    const s = map.get(p.gameId) || { count: 0, last: '', lastPlay: null };
    s.count += 1;
    if (String(p.date) >= s.last) { s.last = String(p.date); s.lastPlay = p; }
    map.set(p.gameId, s);
  }
  return map;
}

/** Map gameId → letztes Datum, an dem die Person/Gruppe dabei war. */
export function historyFor(plays, personId) {
  const map = new Map();
  if (!personId) return map;
  for (const p of plays) {
    if (!p.gameId || !(p.people || []).includes(personId)) continue;
    if (!map.has(p.gameId) || String(p.date) > map.get(p.gameId)) map.set(p.gameId, String(p.date));
  }
  return map;
}

// ---------------------------------------------------------------- Verleih
export const LOAN_REMIND = [
  { days: 14, label: '2 Wochen' },
  { days: 28, label: '4 Wochen' },
  { days: 56, label: '8 Wochen' },
  { days: 0, label: 'nie' },
];
export const DEFAULT_REMIND = 28;

/** Fällige Erinnerungen: Frist abgelaufen und nicht auf später verschoben. */
export function loanDue(g, today = todayISO()) {
  const l = g.loan;
  if (!l || !l.remindDays) return false;
  const days = daysSince(l.since, today);
  if (days == null || days < l.remindDays) return false;
  return !(l.snoozeUntil && String(l.snoozeUntil) > today);
}

/** Frühere Ausleihen: höchstens so viele je Spiel merken (nur auf diesem Gerät). */
export const LOAN_LOG_MAX = 20;

/** Hängt eine beendete Ausleihe an die Liste früherer Ausleihen (neueste zuerst). */
export function addLoanLog(g, today = todayISO()) {
  const log = Array.isArray(g.loanLog) ? g.loanLog : [];
  if (!g.loan) return log;
  const l = g.loan;
  return [{ name: l.name || '', personId: l.personId || null, since: l.since || '', back: today, viaLink: !!l.viaLink }, ...log].slice(0, LOAN_LOG_MAX);
}

/**
 * Daten für die Ausleihliste: aktuell verliehene Spiele (am längsten weg zuerst)
 * und frühere Ausleihen aller Spiele (zuletzt zurück zuerst).
 */
export function loanOverview(games, today = todayISO()) {
  const aktuell = games.filter((g) => g.loan).map((g) => ({
    game: g, loan: g.loan, days: daysSince(g.loan.since, today),
    overdue: !!(g.loan.until && String(g.loan.until) < today), due: loanDue(g, today),
  })).sort((a, b) => String(a.loan.since || '').localeCompare(String(b.loan.since || '')) || String(a.game.title).localeCompare(String(b.game.title), 'de'));
  const frueher = games.flatMap((g) => (Array.isArray(g.loanLog) ? g.loanLog : []).map((e) => ({ game: g, ...e })))
    .sort((a, b) => String(b.back || '').localeCompare(String(a.back || '')));
  return { aktuell, frueher };
}

// ---------------------------------------------------------------- Realistische Spielzeit
/*
 * Die Angabe auf der Schachtel ist bei einfachen Spielen meist richtig, bei komplexen oft viel zu knapp
 * (Pandemie: Schachtel 45 Min., in Wirklichkeit eher 90–120). Deshalb schätzt die App die echte Dauer.
 * Reihenfolge, von verlässlich nach grob:
 *   1. eigen     – von Hand eingetragen („So lange spielen wir wirklich“, Feld ownMinutes)
 *   2. gemessen  – Mittelwert (Median) der Dauer aus dem eigenen Protokoll (plays[].minutes)
 *   3. claude    – Schätzung von Claude aus Erfahrungsberichten (realMinutes, explainMinutes)
 *   4. formel    – Schachtel × Zuschlag nach Komplexität und Mechanik, plus Auf- und Abbau
 * Dazu kommt bei Spielen, die für die Runde neu sind, die Zeit zum Erklären der Regeln.
 * Annahme: Die Werte 1–3 gelten für eine Runde, die die Regeln kennt, mit Aufbau.
 */
const CATEGORY_WEIGHT = { kinder: 1.2, familie: 1.6, kenner: 2.4, experte: 3.4 };
const NO_SCALE = ['party', 'team', 'social-deduction', 'kommunikation'];
const round5 = (m) => Math.max(5, Math.round(m / 5) * 5);
const median = (list) => {
  const a = [...list].sort((x, y) => x - y);
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};

/** Komplexität 1 bis 5: von BoardGameGeek, sonst grob aus der Spielart. */
export const weightOf = (g) => g.weight || CATEGORY_WEIGHT[g.category] || 1.8;

/** Erfahrung der Gruppe: Gelegenheitsspielende brauchen länger, Vielspielende sind schneller. */
const EXP_FACTOR = { gelegenheit: 1.15, gemischt: 1, viel: 0.9 };

/** Schachtel-Dauer passend zur Personenzahl (die Spanne wächst meist mit den Mitspielenden). */
export function boxMinutes(g, players = null) {
  const a = g.durationMin || g.durationMax;
  const b = g.durationMax || g.durationMin;
  if (!a) return null;
  if (a === b || !players || !g.playersMin || !g.playersMax || g.playersMax <= g.playersMin) return b;
  const t = Math.min(1, Math.max(0, (players - g.playersMin) / (g.playersMax - g.playersMin)));
  return Math.round(a + t * (b - a));
}

/** Zuschlag auf die Schachtel: 1,0 bei ganz einfachen Spielen, etwa 1,6 bei Pandemie, gut 2 bei Expertenspielen. */
export function boxFactor(g) {
  let f = 1 + (weightOf(g) - 1) * 0.45;
  if ((g.mechanics || []).includes('kooperativ')) f *= 1.1; // gemeinsames Beraten dauert
  return f;
}
/** Auf- und Abbau in Minuten. */
export const setupMinutes = (g) => Math.round(2 + (weightOf(g) - 1) * 6);
/** Regeln erklären für neue Mitspielende in Minuten. */
export const explainMinutesOf = (g) => g.explainMinutes || Math.round(5 + (weightOf(g) - 1) * 12);

/** Mehr oder weniger Personen als bei der Messung: je Person etwa 10 % (nicht bei Party- und Teamspielen). */
function scaleByPlayers(g, minutes, from, to) {
  if (!from || !to || from === to || (g.mechanics || []).some((m) => NO_SCALE.includes(m))) return minutes;
  return minutes * Math.min(1.6, Math.max(0.6, 1 + 0.1 * (to - from)));
}
const playersOf = (p) => (p.people || []).length + (p.names || []).length;

/** Map gameId → { minutes, count, players } aus den Protokolleinträgen mit gemessener Dauer. */
export function measuredDurations(plays) {
  const by = new Map();
  for (const p of plays) {
    const m = Number(p.minutes);
    if (!p.gameId || !Number.isFinite(m) || m < 3 || m > 1440) continue;
    if (!by.has(p.gameId)) by.set(p.gameId, []);
    by.get(p.gameId).push(p);
  }
  const map = new Map();
  for (const [id, list] of by) {
    const counts = list.map(playersOf).filter(Boolean);
    map.set(id, { minutes: median(list.map((p) => Number(p.minutes))), count: list.length, players: counts.length ? Math.round(median(counts)) : null });
  }
  return map;
}

export const DURATION_SOURCES = {
  eigen: 'von dir eingetragen',
  gemessen: 'aus euren Partien',
  claude: 'Schätzung von Claude',
  formel: 'geschätzt aus Schachtel und Komplexität',
  standard: 'ohne Angabe',
};

/**
 * Realistische Dauer eines Spiels.
 * ctx: { players, experience, measured (aus measuredDurations), isNew (true = Regeln erklären), fallback }
 * Liefert { minutes (gesamt), play (ohne Erklären), explain, source, box, count }.
 */
export function estimateDuration(g, ctx = {}) {
  const players = ctx.players || null;
  const exp = EXP_FACTOR[ctx.experience] || 1;
  const box = boxMinutes(g, players);
  const ref = Math.min(g.playersMax || 99, Math.max(g.playersMin || 1, 4)); // Claude schätzt für 4 Personen
  const m = ctx.measured?.get(g.id);
  let play;
  let source;
  if (g.ownMinutes) { play = g.ownMinutes; source = 'eigen'; }
  else if (m) { play = scaleByPlayers(g, m.minutes, m.players, players); source = 'gemessen'; }
  else if (g.realMinutes) { play = scaleByPlayers(g, g.realMinutes, ref, players) * exp; source = 'claude'; }
  else if (box) { play = box * boxFactor(g) * exp + setupMinutes(g); source = 'formel'; }
  else { play = ctx.fallback || 30; source = 'standard'; }
  play = round5(play);
  const explain = ctx.isNew && source !== 'standard' ? round5(explainMinutesOf(g) * (exp > 1 ? 1.15 : 1)) : 0;
  return { minutes: play + explain, play, explain, source, box, count: m?.count || 0 };
}

/** Kurzer Text „ca. 1½ Std.“ bzw. „ca. 45 Min.“. */
export function aboutText(minutes) {
  if (!minutes) return '';
  if (minutes < 90) return `ca. ${minutes} Min.`;
  const h = Math.round((minutes / 60) * 4) / 4;
  const txt = String(Math.floor(h)) + ({ 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[h - Math.floor(h)] || '');
  return `ca. ${txt} Std.`;
}

// ---------------------------------------------------------------- Passende Spiele
const isPlayable = (g) => !!g.title && g.title !== NEW_TITLE;
const minDuration = (g) => g.durationMin || g.durationMax || null;

/**
 * Grundprüfung für Zeit, Personen und Alter. Unbekannte Angaben gelten als passend.
 * opts: { minutes, players, youngest, includeLoaned }
 */
export function fits(g, { minutes = null, players = null, youngest = null, includeLoaned = false, measured = null } = {}) {
  if (!isPlayable(g)) return false;
  if (!includeLoaned && g.loan) return false;
  if (players != null) {
    if (g.playersMin && players < g.playersMin) return false;
    if (g.playersMax && players > g.playersMax) return false;
  }
  if (minutes != null) {
    // Mit Protokoll: realistische Dauer (ohne Erklären), sonst die kürzeste Angabe der Schachtel.
    const d = measured ? (minDuration(g) ? estimateDuration(g, { players, measured }).play : null) : minDuration(g);
    if (d && d > minutes) return false;
  }
  if (youngest != null && g.ageMin && g.ageMin > youngest) return false;
  return true;
}

export const TONIGHT_TIMES = [
  { minutes: 15, label: '15 Min.' },
  { minutes: 30, label: '30 Min.' },
  { minutes: 60, label: '1 Std.' },
  { minutes: 120, label: '2 Std.' },
  { minutes: null, label: 'mehr' },
];

/** Kandidaten für „Was spiele ich heute?“. extra: { kids, favorites, notRecent }, stats aus playStats. */
export function tonightCandidates(games, { minutes, players, kids = false, favorites = false, notRecent = false } = {}, stats = new Map(), measured = new Map()) {
  return games.filter((g) => fits(g, { minutes, players, youngest: kids ? 8 : null, measured })
    && (!favorites || (g.labels || []).includes('favorit'))
    && (!notRecent || !(stats.get(g.id)?.last) || daysSince(stats.get(g.id).last) > 60));
}

/** Zufällige Auswahl; das zuletzt gezeigte Spiel kommt nur, wenn es das einzige ist. */
export function pickRandom(list, avoidId = null, rnd = Math.random) {
  const pool = list.length > 1 ? list.filter((g) => g.id !== avoidId) : list;
  return pool.length ? pool[Math.floor(rnd() * pool.length)] : null;
}

// ---------------------------------------------------------------- Spieleabend-Planer
export const EXPERIENCE = [
  { id: 'gelegenheit', label: 'Gelegenheit', maxWeight: 2.2 },
  { id: 'gemischt', label: 'Gemischt', maxWeight: 3 },
  { id: 'viel', label: 'Vielspieler', maxWeight: 5 },
];

export const SLOT_KINDS = {
  ankommen: { label: 'Ankommen', minutes: 20, light: true },
  haupt: { label: 'Hauptspiel', minutes: 60 },
  zweites: { label: 'Zweites Spiel', minutes: 45 },
  pause: { label: 'Pause', minutes: 15, noGame: true },
  absacker: { label: 'Absacker', minutes: 20, light: true },
  spiel: { label: 'Spiel', minutes: 30 },
};

export function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export function fromMinutes(total) {
  const t = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
/** Länge des Zeitfensters in Minuten (auch über Mitternacht). */
export function windowMinutes(from, to) {
  const a = toMinutes(from);
  const b = toMinutes(to);
  if (a == null || b == null) return 0;
  return b > a ? b - a : b + 1440 - a;
}

/** Uhrzeiten der Bausteine. */
export function slotTimes(from, slots) {
  let t = toMinutes(from) ?? 0;
  return slots.map((s) => { const at = fromMinutes(t); t += s.minutes || 0; return at; });
}

const LIGHT_MECH = ['party', 'kooperativ', 'bluff', 'reaktion', 'kommunikation'];

export const EXPLAIN_MODES = [
  { id: 'neu', label: 'Bei neuen Spielen' },
  { id: 'immer', label: 'Immer' },
  { id: 'nie', label: 'Nie' },
];

/**
 * Ist das Spiel für die Runde neu (Regeln erklären)?
 * Mit Gruppe: noch nie mit dieser Gruppe gespielt. Ohne Gruppe: noch nie gespielt.
 */
export function isNewFor(g, ctx) {
  if (ctx.explain === 'immer') return true;
  if (ctx.explain === 'nie') return false;
  if (ctx.history?.size || ctx.groupId) return !ctx.history?.has(g.id);
  return !ctx.stats?.get(g.id);
}

/** Realistische Dauer für einen Baustein (mit Erklärzeit, falls neu). */
export function slotEstimate(g, kind, ctx) {
  const k = SLOT_KINDS[kind] || SLOT_KINDS.spiel;
  return estimateDuration(g, { players: ctx.players, experience: ctx.experience, measured: ctx.measured, isNew: isNewFor(g, ctx), fallback: k.minutes });
}
/** Minuten, die ein Spiel im Plan bekommt. Absacker und Ankommen bleiben kurz. */
export function slotLength(g, kind, ctx) {
  const k = SLOT_KINDS[kind] || SLOT_KINDS.spiel;
  if (!g) return k.minutes;
  const d = slotEstimate(g, kind, ctx).minutes;
  return k.light ? Math.max(15, Math.min(40, d)) : d;
}

/**
 * Bewertet ein Spiel für einen Baustein. Höher = besser, null = passt nicht.
 * ctx: { players, youngest, experience, history (Map gameId → Datum), mainGame, measured, stats, explain,
 *        slotMinutes (Wunschlänge), slotMax (höchstens) }
 */
export function slotScore(g, kind, ctx) {
  const k = SLOT_KINDS[kind] || SLOT_KINDS.spiel;
  if (k.noGame) return null;
  const limit = ctx.slotMinutes || k.minutes;
  if (!fits(g, { players: ctx.players, youngest: ctx.youngest })) return null;
  const maxW = (EXPERIENCE.find((e) => e.id === ctx.experience) || EXPERIENCE[1]).maxWeight;
  if (g.weight && g.weight > maxW) return null;
  let score = 10;
  const est = slotEstimate(g, kind, ctx);
  if (k.light) {
    if ((est.box ?? est.play) > 30 || est.play > 45) return null; // kurz laut Schachtel und auch in Wirklichkeit nicht lang
    if (weightOf(g) > 2.2) score -= 4;
    if (est.explain > 10) score -= 2; // langes Erklären passt nicht zum Ankommen
    if ((g.mechanics || []).some((m) => LIGHT_MECH.includes(m))) score += 3;
    if (ctx.mainGame) {
      // Anders als das Hauptspiel: andere Mechaniken bringen Abwechslung.
      const same = (g.mechanics || []).filter((m) => (ctx.mainGame.mechanics || []).includes(m)).length;
      score -= same * 1.5;
    }
  } else {
    // Realistische Dauer (mit Erklären) muss hineinpassen und soll den Baustein gut füllen.
    const max = ctx.slotMax || Math.round(limit * 1.25);
    if (est.minutes > max) return null;
    score += 6 - Math.min(6, Math.abs(limit - est.minutes) / 15);
    if (est.play < 25) score -= 5;
  }
  if ((g.labels || []).includes('favorit')) score += 1.5;
  if ((g.labels || []).includes('bald')) score += 2;
  if ((g.labels || []).includes('aussortieren')) score -= 3;
  const last = ctx.history?.get(g.id);
  if (last) {
    const d = daysSince(last);
    if (d != null && d < 60) score -= 6 - d / 12; // kürzlich mit dieser Gruppe gespielt: seltener
  }
  return score;
}

/** Sortierte Kandidaten für einen Baustein, ohne die ausgeschlossenen Spiele. */
export function slotCandidates(games, kind, ctx, exclude = []) {
  return games
    .filter((g) => !exclude.includes(g.id))
    .map((g) => ({ game: g, score: slotScore(g, kind, ctx) }))
    .filter((x) => x.score != null)
    .sort((a, b) => b.score - a.score || String(a.game.title).localeCompare(String(b.game.title), 'de'));
}

/** Zufällig unter den besten Kandidaten (damit nicht jeder Abend gleich aussieht). */
export function pickForSlot(games, kind, ctx, exclude = [], rnd = Math.random) {
  const list = slotCandidates(games, kind, ctx, exclude);
  if (!list.length) return null;
  const top = list.filter((x) => x.score >= list[0].score - 3).slice(0, 5);
  return top[Math.floor(rnd() * top.length)].game;
}

/**
 * Baut den Ablauf eines Abends mit realistischen Spielzeiten.
 * opts: { from, to, players, youngest, experience, mainGameId, explain }
 * extra: { history (Map gameId → Datum), measured, stats } – oder (alt) direkt die history-Map
 * Liefert slots: [{ kind, minutes, gameId, locked, explain }]
 */
export function planEvening(games, opts, extra = {}, rnd = Math.random) {
  const ex = extra instanceof Map ? { history: extra } : extra;
  const total = windowMinutes(opts.from, opts.to);
  const ctxBase = {
    players: opts.players, youngest: opts.youngest, experience: opts.experience, explain: opts.explain || 'neu',
    groupId: opts.groupId || null, history: ex.history || new Map(), measured: ex.measured || new Map(), stats: ex.stats || new Map(),
  };
  const main = opts.mainGameId ? games.find((g) => g.id === opts.mainGameId) : null;
  const slots = [];
  const used = [];
  const add = (kind, minutes, game, locked = false) => {
    const explain = game ? slotEstimate(game, kind, ctxBase).explain : 0;
    slots.push({ kind, minutes, gameId: game?.id || null, locked, explain });
    if (game) used.push(game.id);
  };
  const short = total < 75;
  if (!short) {
    const first = pickForSlot(games, 'ankommen', { ...ctxBase, mainGame: main }, main ? [main.id] : [], rnd);
    add('ankommen', first ? slotLength(first, 'ankommen', ctxBase) : 20, first);
  }
  const ankommen = slots.reduce((s, x) => s + x.minutes, 0);
  const tail = short ? 0 : 20; // Absacker
  const pause = total - ankommen - tail >= 120 ? 15 : 0;
  let room = Math.max(20, total - ankommen - tail - pause);
  if (main) {
    // Festes Hauptspiel bekommt seine echte Dauer, auch wenn es das Zeitfenster sprengt (dann warnt der Plan).
    const len = slotLength(main, 'haupt', ctxBase);
    add('haupt', len, main, true);
    room -= len;
  } else {
    const target = room > 150 ? Math.round(room * 0.55) : room;
    const pick = pickForSlot(games, 'haupt', { ...ctxBase, slotMinutes: target, slotMax: room }, used, rnd);
    const len = pick ? slotLength(pick, 'haupt', ctxBase) : target;
    add('haupt', len, pick);
    room -= len;
  }
  if (pause && room >= 0) add('pause', pause, null);
  if (room >= 35) {
    const pick = pickForSlot(games, 'zweites', { ...ctxBase, slotMinutes: room, slotMax: room, mainGame: main }, used, rnd);
    const len = pick ? slotLength(pick, 'zweites', ctxBase) : room;
    add('zweites', len, pick);
    room -= len;
  }
  // Restzeit mit weiteren Spielen füllen, damit der Abend das Zeitfenster nutzt.
  for (let n = 0; room >= 30 && n < 4; n++) {
    const pick = pickForSlot(games, 'spiel', { ...ctxBase, slotMinutes: room, slotMax: room, mainGame: main }, used, rnd);
    if (!pick) break;
    const len = slotLength(pick, 'spiel', ctxBase);
    add('spiel', len, pick);
    room -= len;
  }
  if (!short && room > -15) {
    const last = pickForSlot(games, 'absacker', { ...ctxBase, mainGame: main }, used, rnd);
    add('absacker', last ? Math.max(15, Math.min(tail + Math.max(0, room), slotLength(last, 'absacker', ctxBase))) : 20, last);
  }
  return slots;
}
