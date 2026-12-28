/** Modul: Spiele – Spielesammlung als filterbare Kartei mit Titelbildern. */
import { icon } from '../core/icons.js';
import { esc, plural, daysAgo, addDaysISO } from '../core/utils.js';
import { APP } from '../config.js';
import { emptyStateHTML, pageHeadHTML, confirmDialog, toast, openDialog } from '../core/ui.js';
import { href, navigate } from '../core/router.js';
import {
  CATEGORIES, MECHANICS, COMPETENCES, LABELS, TIME_STEPS, labelLabel, videoSearchUrl, mergeExpansions, sortExpansions, categoryLabel, mechanicLabel, competenceLabel,
  playersText, durationText, ageText, timeLabel, isRecognized, needsExpansions, EXP_BATCH, BARRIERS, barrierFits, needsEinsatz, EINSATZ_BATCH, SORTS, DEFAULT_SORT, sortResults, emptyFilter, filterActive, filterCount, filterGames, sampleGames,
} from '../components/game-data.js';
import {
  coverHTML, hydrateCovers, replaceCover, removeGame, openGameForm, openRecognizeDialog,
  importKartei, chipsList, addGamesAutomatically, enqueueRecognition, resumeRecognition, recropCover,
  enqueueBgg, applyFromClipboard, canReadClipboard, openExpansionsBatchDialog, openImagesBatchDialog, openTextsBatchDialog, openEinsatzBatchDialog, addShelfPhotos, shelfSummary, fillShelf, openKomplettDialog,
  openPolitikBatchDialog, isKomplettQueued, openAnleitungBatchDialog,
} from '../components/game-ui.js';
import { needsKomplett, missingParts, partLabel, KOMPLETT_BATCH } from '../components/komplett.js';
import { hasApiKey, getApiKey, setApiKey, MODEL } from '../components/game-ai.js';
import { anleitungHTML, anleitungPdf, openAnleitungForm } from '../components/anleitung-ui.js';
import { einsatzHTML, variantsHTML, barriersHTML, bindVariants, keepFolds, printEinsatz, openEinsatzForm } from '../components/einsatz-ui.js';
import { hasBggToken, getBggToken, setBggToken } from '../components/game-bgg.js';
import {
  DIMENSIONEN, THEMEN, MODI, KONTROVERS, SETTINGS as POL_SETTINGS, EIGNUNG, emptyPolFilter, polFilterCount, filterPol, polChecked, polSuitable, needsPolitik, POL_BATCH,
} from '../components/politik-data.js';
import {
  perspectiveSwitchHTML, polBadgesHTML, politikHTML, interventionsHTML, cardWrapHTML, bindCardTabs, printPolitik, openPolitikForm, SCALE_ICON,
} from '../components/politik-ui.js';
import { playStats, loanDue, daysSince, agoText, shortDate, estimateDuration, measuredDurations, aboutText, DURATION_SOURCES } from '../components/play-data.js';
import { openLoanDialog, openReturnDialog, playedToday, openPlayedDialog, playSummary, openTonightDialog, personName, openAnfrageDialog, openLoanListDialog } from '../components/play-ui.js';
import { getVerleih, setVerleih, buildShareLink, shareData, findAnfrageCode, shareableGames, fillShareImages, imagePath, imageUrl } from '../components/verleih.js';
import {
  getGithub, hasGithub, looksLikeToken, connectGithub, disconnectGithub, publishShort, isLiveRaw, linkIdentity, coverStatus, shortHash, GH_TOKEN_URL,
} from '../components/verleih-github.js';

const status = (g) => g.recognition?.status || 'open';
const isBusy = (g) => ['queued', 'running'].includes(status(g));
const bggStatus = (g) => g.bgg?.status || '';
const isBggBusy = (g) => ['queued', 'running'].includes(bggStatus(g));
const BGG_APPS = 'https://boardgamegeek.com/applications';

/** Erkennen: mit API-Schlüssel automatisch, sonst über das Teilen-Menü. */
async function recognize(store, games) {
  if (!games.length) return;
  if (hasApiKey()) {
    await enqueueRecognition(store, games);
    toast(games.length > 1 ? `${games.length} Spiele werden erkannt` : 'Claude erkennt das Spiel');
  } else {
    await openRecognizeDialog(store, games);
  }
}

// Filter bleibt erhalten, solange die App geöffnet ist.
let filter = emptyFilter();
let polFilter = emptyPolFilter();
let showAllMechanics = false;
// Perspektive „Politische Bildung“: gespeichert in den Einstellungen der Kartei (gilt für Liste und Spiel).
let polMode = false;
/** In der politischen Perspektive zählen nur Gruppengröße, Alter, Zeit und Suche aus dem allgemeinen Filter. */
const baseFilter = () => (polMode ? { ...emptyFilter(), players: filter.players, age: filter.age, time: filter.time, query: filter.query } : filter);
const anyFilter = () => filterActive(baseFilter()) || (polMode && polFilterCount(polFilter) > 0);
const countFilter = () => filterCount(baseFilter()) + (polMode ? polFilterCount(polFilter) : 0);
/** Ergebnis der Kartei in der aktuellen Perspektive: [{ game, hits, ideal, tight }]. */
const filtered = (games) => (polMode ? filterPol(filterGames(games, baseFilter()), polFilter) : filterGames(games, filter));

// Filterbereich ein- oder ausgeklappt: merkt sich das Gerät (reine Bequemlichkeit, keine Daten).
const SORT_KEY = 'leeway-spielekompass-sortierung';
const getSort = () => { try { const v = localStorage.getItem(SORT_KEY); return SORTS.some((x) => x.id === v) ? v : DEFAULT_SORT; } catch { return DEFAULT_SORT; } };
const setSort = (v) => { try { localStorage.setItem(SORT_KEY, v); } catch { /* nur für diese Sitzung */ } };
/** Reihenfolge wie in der Kartei (Filter und Sortierung); zum Blättern in der Detailansicht. */
// Auswertung des Spielprotokolls (für Kacheln und Sortierung), bei jedem Zeichnen neu berechnet.
let stats = new Map();
const orderedGames = (games) => sortResults(filtered(games), getSort(), stats).map((r) => r.game);
const FOLD_KEY = 'leeway-spielekompass-filter-zu';

// ---------------------------------------------------------------- Zurück an die alte Stelle, A–Z-Leiste
// Zuletzt angesehenes Spiel und wo seine Kachel beim Antippen stand (Abstand zum oberen Bildschirmrand).
let lastViewed = null;
let tapped = null;
/** Ab so vielen Spielen in der Liste erscheint die A–Z-Leiste (sonst lohnt das Springen nicht). */
export const AZ_MIN = 12;
export const AZ_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
/** Anfangsbuchstabe für die Leiste: Umlaute zählen zum Grundbuchstaben (Ä → A), Ziffern und Zeichen zu „#“. */
export function azLetter(title) {
  const c = String(title || '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}
const azActive = (count) => getSort() === 'az' && count >= AZ_MIN;

function azBarHTML(list) {
  const have = new Set(list.map((r) => azLetter(r.game.title)));
  return AZ_LETTERS.filter((l) => l !== '#' || have.has('#')).map((l) => `<button type="button" data-az-letter="${l}" class="${have.has(l) ? '' : 'is-empty'}" tabindex="-1" aria-label="Zu ${l === '#' ? 'Zahlen und Zeichen' : l} springen">${l}</button>`).join('');
}

/** Springt zur ersten Kachel mit diesem Buchstaben, sonst zur nächsten danach (bzw. davor). */
function azJump(letter) {
  const cards = [...document.querySelectorAll('.view-games .game-grid .game-card')];
  if (!cards.length) return null;
  const idx = AZ_LETTERS.indexOf(letter);
  const at = (l) => cards.find((c) => c.dataset.az === l);
  let target = null; let shown = letter;
  for (let i = idx; i < AZ_LETTERS.length && !target; i++) { target = at(AZ_LETTERS[i]); shown = AZ_LETTERS[i]; }
  for (let i = idx - 1; i >= 0 && !target; i--) { target = at(AZ_LETTERS[i]); shown = AZ_LETTERS[i]; }
  if (!target) return null;
  window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - 16), behavior: 'auto' });
  return shown;
}

/** Leiste am rechten Rand: tippen oder mit dem Finger darüberfahren (wie im Adressbuch). */
function mountAzBar(root) {
  document.querySelector('.az-bar')?.remove();
  const bar = document.createElement('nav');
  bar.className = 'az-bar';
  bar.dataset.routeExtra = '';
  bar.setAttribute('aria-label', 'Zum Anfangsbuchstaben springen');
  bar.hidden = true;
  const bubble = document.createElement('div');
  bubble.className = 'az-bubble';
  bubble.setAttribute('aria-hidden', 'true');
  bubble.dataset.routeExtra = '';
  bubble.hidden = true;
  document.body.append(bar, bubble);
  let hideT = null;
  const jump = (letter) => {
    const shown = azJump(letter);
    if (!shown) return;
    bubble.textContent = shown;
    bubble.hidden = false;
    clearTimeout(hideT);
    hideT = setTimeout(() => { bubble.hidden = true; }, 700);
  };
  // Buchstabe nur aus der Höhe berechnen (nicht über elementFromPoint), oberhalb und unterhalb zählt der äußerste.
  const pick = (y) => {
    const btns = bar.querySelectorAll('[data-az-letter]');
    if (!btns.length) return;
    const top = btns[0].getBoundingClientRect().top;
    const height = btns[btns.length - 1].getBoundingClientRect().bottom - top;
    const i = Math.floor(((y - top) / height) * btns.length);
    jump(btns[Math.max(0, Math.min(btns.length - 1, i))].dataset.azLetter);
  };
  // Safari auf iPhone und iPad meldet „pointerdown“ auf fest stehenden Elementen an manchen Scrollpositionen
  // nicht (WebKit-Fehler 257119), „click“ aber schon. Deshalb hört die Leiste auf drei Wege: Pointer, Touch
  // und Klick. Kommen mehrere an, springt sie nur noch einmal an dieselbe Stelle.
  let dragging = false;
  bar.addEventListener('pointerdown', (e) => {
    dragging = true;
    try { bar.setPointerCapture(e.pointerId); } catch { /* ältere Browser */ }
    e.preventDefault();
    pick(e.clientY);
  });
  bar.addEventListener('pointermove', (e) => { if (dragging) pick(e.clientY); });
  const stop = () => { dragging = false; };
  bar.addEventListener('pointerup', stop);
  bar.addEventListener('pointercancel', stop);
  bar.addEventListener('touchstart', (e) => { pick(e.touches[0].clientY); }, { passive: true });
  bar.addEventListener('touchmove', (e) => {
    if (e.cancelable) e.preventDefault(); // Seite darunter nicht mitscrollen
    pick(e.touches[0].clientY);
  }, { passive: false });
  // Tastatur und Vorlesefunktion (detail 0) haben keine Fingerposition: dann zählt der Buchstabe selbst.
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-az-letter]');
    if (e.detail === 0 && b) jump(b.dataset.azLetter);
    else pick(e.clientY);
  });
  const update = (list) => {
    const on = azActive(list.length);
    bar.hidden = !on;
    root.classList.toggle('has-az', on);
    if (on) bar.innerHTML = azBarHTML(list);
  };
  return update;
}

/** Nach dem Zurückkommen aus einem Spiel: genau dort weiter, wo man war, bzw. beim zuletzt angesehenen Spiel. */
function restoreListScroll(root) {
  const id = lastViewed;
  const card = id && root.querySelector(`.game-card[data-id="${CSS.escape(id)}"]`);
  if (!card) { window.scrollTo(0, 0); return; }
  // Die Einblend-Animation verschiebt die Ansicht kurz um ein paar Pixel; zum Messen kurz anhalten.
  root.style.animationName = 'none';
  const top = card.getBoundingClientRect().top + window.scrollY;
  root.style.animationName = '';
  const offset = tapped?.id === id ? tapped.top : Math.max(16, (window.innerHeight - card.offsetHeight) / 3);
  window.scrollTo(0, Math.max(0, top - offset));
  card.classList.add('is-last-viewed');
  setTimeout(() => card.classList.remove('is-last-viewed'), 1600);
}
const isFolded = () => { try { return localStorage.getItem(FOLD_KEY) === '1'; } catch { return false; } };
const setFolded = (v) => { try { if (v) localStorage.setItem(FOLD_KEY, '1'); else localStorage.removeItem(FOLD_KEY); } catch { /* privater Modus */ } };

const PHOTO_INPUT = (label, cls = 'btn-primary', multiple = true) =>
  `<label class="btn ${cls} file-btn">${icon('camera')}<span>${esc(label)}</span>
    <input type="file" accept="image/*" ${multiple ? 'multiple' : ''} data-g="photos" class="visually-hidden"></label>`;

// Regalfoto: nur die Schachtelrücken, Claude liest die Titel (mehrere Fotos möglich).
const SHELF_INPUT = (cls = 'btn-ghost') =>
  `<label class="btn ${cls} file-btn">${icon('list')}<span>Regal fotografieren</span>
    <input type="file" accept="image/*" multiple data-g="shelf" class="visually-hidden"></label>`;

const counted = (games, key) => {
  const m = new Map();
  for (const g of games) for (const id of g[key] || []) m.set(id, (m.get(id) || 0) + 1);
  return m;
};

const stepper = (key, label, value, unit, min, max) => `<div class="stepper" role="group" aria-label="${esc(label)}">
  <span class="stepper-label">${esc(label)}</span>
  <div class="stepper-ctl">
    <button type="button" class="btn btn-icon btn-ghost" data-g="step" data-key="${key}" data-d="-1" data-min="${min}" data-max="${max}" aria-label="${esc(label)} verringern">−</button>
    <output class="stepper-value ${value == null ? 'is-any' : ''}" data-value="${key}">${value == null ? 'egal' : `${value}${unit}`}</output>
    <button type="button" class="btn btn-icon btn-ghost" data-g="step" data-key="${key}" data-d="1" data-min="${min}" data-max="${max}" aria-label="${esc(label)} erhöhen">+</button>
  </div>
</div>`;

const chip = (kind, id, label, on, n = null) =>
  `<button type="button" class="chip" data-g="toggle" data-kind="${kind}" data-id="${esc(id)}" aria-pressed="${on}">${esc(label)}${n != null ? `<span class="chip-n">${n}</span>` : ''}</button>`;

/** Knopf „Alle Filter zurücksetzen“: immer an derselben Stelle, ohne gesetzte Filter ausgegraut. */
const resetAllHTML = () => {
  const n = countFilter();
  return `<button type="button" class="btn ${n ? 'btn-primary' : 'btn-ghost'} finder-reset" data-g="reset" ${n ? '' : 'disabled'}>
    ${icon('x')}<span>Alle Filter zurücksetzen${n ? ` (${n})` : ''}</span></button>`;
};

/** Bedienfeld „Passende Spiele finden“ (ohne Suchfeld, damit es beim Tippen den Fokus behält). */
/** Filter „Barrierefreiheit“: nur, wenn mindestens ein Spiel Angaben dazu hat (oder ein Filter gesetzt ist). */
function barrierBlockHTML(games) {
  const sel = filter.barriers || [];
  const known = games.filter((g) => g.einsatz?.barriere && Object.keys(g.einsatz.barriere).length);
  if (!known.length && !sel.length) return '';
  return `<div class="finder-block" data-barrier-filter>
      <p class="finder-label">${icon('shield')} Barrierefreiheit</p>
      <div class="chips wrap" role="group" aria-label="Barrierefreiheit">
        ${BARRIERS.map((b) => chip('barriers', b.id, b.filter, sel.includes(b.id), games.filter((g) => barrierFits(g, b.id)).length)).join('')}
      </div>
      ${known.length < games.length ? `<p class="hint small">Angaben gibt es für ${esc(plural(known.length, 'Spiel', 'Spiele'))}. Spiele ohne Einsatzkarte fallen bei diesem Filter heraus.</p>` : ''}
    </div>`;
}

function controlsHTML(games) {
  const comp = counted(games, 'competences');
  const mech = counted(games, 'mechanics');
  const cats = new Map();
  for (const g of games) if (g.category) cats.set(g.category, (cats.get(g.category) || 0) + 1);
  // Nur Begriffe zeigen, die in der Kartei vorkommen (plus gewählte). Leere Kartei: alle.
  const visible = (list, counts, sel) => (games.length ? list.filter((x) => counts.has(x.id) || sel.includes(x.id)) : list);
  const comps = visible(COMPETENCES, comp, filter.competences);
  let mechs = visible(MECHANICS, mech, filter.mechanics).sort((a, b) => (mech.get(b.id) || 0) - (mech.get(a.id) || 0));
  const hidden = !showAllMechanics && mechs.length > 10 ? mechs.length - 10 : 0;
  if (hidden) mechs = mechs.filter((m, n) => n < 10 || filter.mechanics.includes(m.id));

  const labs = counted(games, 'labels');
  return `
    <div class="finder-block">
      <p class="finder-label">${icon('tag')} Meine Labels</p>
      <div class="chips wrap" role="group" aria-label="Meine Labels">
        ${LABELS.map((l) => chip('labels', l.id, l.label, filter.labels.includes(l.id), games.length ? labs.get(l.id) || 0 : null)).join('')}
        ${chip('labels', 'verliehen', 'Verliehen', filter.labels.includes('verliehen'), games.length ? games.filter((g) => g.loan).length : null)}
        ${games.some((g) => g.check) || filter.labels.includes('pruefen') ? chip('labels', 'pruefen', 'Bitte prüfen', filter.labels.includes('pruefen'), games.filter((g) => g.check).length) : ''}
      </div>
    </div>
    <div class="finder-row">
      ${stepper('players', 'Gruppengröße', filter.players, '', 1, 30)}
      ${stepper('age', 'Jüngste Person', filter.age, ' J.', 2, 99)}
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('clock')} Verfügbare Zeit</p>
      <div class="chips" role="group" aria-label="Verfügbare Zeit">
        <button type="button" class="chip" data-g="time" data-time="" aria-pressed="${filter.time == null}">egal</button>
        ${TIME_STEPS.map((t) => `<button type="button" class="chip" data-g="time" data-time="${t}" aria-pressed="${filter.time === t}">${esc(timeLabel(t))}</button>`).join('')}
      </div>
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('compass')} Woran möchtest du arbeiten?</p>
      <div class="chips wrap" role="group" aria-label="Kompetenzen">
        ${comps.map((c) => chip('competences', c.id, c.label, filter.competences.includes(c.id), games.length ? comp.get(c.id) || 0 : null)).join('')}
      </div>
    </div>
    ${barrierBlockHTML(games)}
    <div class="finder-block">
      <p class="finder-label">${icon('dice')} Spielart</p>
      <div class="chips" role="group" aria-label="Spielart">
        ${CATEGORIES.map((c) => chip('categories', c.id, c.label, filter.categories.includes(c.id), games.length ? cats.get(c.id) || 0 : null)).join('')}
      </div>
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('sparkle')} Mechanik</p>
      <div class="chips wrap" role="group" aria-label="Mechaniken">
        ${mechs.map((m) => chip('mechanics', m.id, m.label, filter.mechanics.includes(m.id), games.length ? mech.get(m.id) || 0 : null)).join('')}
        ${hidden ? `<button type="button" class="chip chip-more" data-g="more-mech">+ ${hidden} weitere</button>` : ''}
      </div>
    </div>`;
}

/** Filter der Perspektive „Politische Bildung“ (Gruppengröße, Alter und Zeit gelten weiter). */
function polControlsHTML(games) {
  const fit = games.filter(polSuitable);
  const n = (key, id) => fit.filter((g) => (key === 'eignung' || key === 'kontrovers' ? g.politik[key] === id : (g.politik[key] || []).includes(id))).length;
  const block = (key, label, ic, list, long = false) => {
    const items = list.filter((x) => n(key, x.id) || polFilter[key].includes(x.id));
    if (!items.length) return '';
    return `<div class="finder-block">
      <p class="finder-label">${ic} ${esc(label)}</p>
      <div class="chips wrap" role="group" aria-label="${esc(label)}">
        ${items.map((x) => `<button type="button" class="chip" data-g="poltoggle" data-kind="${key}" data-id="${esc(x.id)}" aria-pressed="${polFilter[key].includes(x.id)}">${esc(long ? x.long || x.label : x.label)}<span class="chip-n">${n(key, x.id)}</span></button>`).join('')}
      </div>
    </div>`;
  };
  return `
    ${block('eignung', 'Eignung', icon('check'), EIGNUNG.filter((e) => e.id !== 'nicht'))}
    ${block('dimensionen', 'Dimension', SCALE_ICON, DIMENSIONEN, true)}
    ${block('themen', 'Thema', icon('compass'), THEMEN)}
    ${block('modi', 'Erfahrungsmodus', icon('users'), MODI)}
    ${block('kontrovers', 'Kontroverspotenzial', icon('bell'), KONTROVERS)}
    ${block('settings', 'Setting', icon('clock'), POL_SETTINGS)}
    <div class="finder-row">
      ${stepper('players', 'Gruppengröße', filter.players, '', 1, 30)}
      ${stepper('age', 'Jüngste Person', filter.age, ' J.', 2, 99)}
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('clock')} Verfügbare Zeit</p>
      <div class="chips" role="group" aria-label="Verfügbare Zeit">
        <button type="button" class="chip" data-g="time" data-time="" aria-pressed="${filter.time == null}">egal</button>
        ${TIME_STEPS.map((t) => `<button type="button" class="chip" data-g="time" data-time="${t}" aria-pressed="${filter.time === t}">${esc(timeLabel(t))}</button>`).join('')}
      </div>
    </div>`;
}

/** Überblick in der politischen Perspektive: wie viele Spiele geprüft und geeignet sind, und was noch offen ist. */
function polCheckHTML(games) {
  const real = games.filter((g) => !g.sample);
  const list = real.length ? real : games;
  const count = (e) => list.filter((g) => g.politik?.eignung === e).length;
  const gut = count('gut');
  const bed = count('bedingt');
  const nicht = count('nicht');
  const open = list.filter(needsPolitik).length;
  const checked = gut + bed + nicht;
  const bar = checked ? `<div class="pol-meter" aria-hidden="true"><i style="flex:${gut};background:var(--pol)"></i><i style="flex:${bed};background:var(--pol-mid)"></i><i style="flex:${nicht};background:var(--pol-off)"></i>${open ? `<i style="flex:${open};background:transparent"></i>` : ''}</div>
      <div class="pol-legend"><span style="--c:var(--pol)">${gut} gut geeignet</span><span style="--c:var(--pol-mid)">${bed} bedingt</span><span style="--c:var(--pol-off)">${nicht} nicht geeignet</span></div>` : '';
  return `<section class="pol-check" aria-label="Prüfung für politische Bildung" data-pol-check>
    <h3>${checked ? `Claude hat ${esc(plural(checked, 'Spiel', 'Spiele'))} geprüft` : 'Noch kein Spiel geprüft'}</h3>
    <p>Nicht jedes Spiel taugt für politische Bildung. ${nicht ? `Die ${nicht === 1 ? 'eine nicht geeignete' : `${nicht} nicht geeigneten`} ${nicht === 1 ? 'ist' : 'sind'} in dieser Perspektive ausgeblendet. ` : ''}In „Pädagogisch“ sind alle Spiele wie gewohnt da.</p>
    ${bar}
    ${open ? `<div class="btn-row"><button type="button" class="btn ${checked ? 'btn-ghost' : 'btn-primary'}" data-g="politik-batch">${SCALE_ICON}<span>${esc(plural(open, 'Spiel', 'Spiele'))} prüfen lassen</span></button>
      <span class="small muted">Ein Text-Auftrag an deine Claude-App für bis zu ${POL_BATCH} Spiele auf einmal, ohne Zusatzkosten.</span></div>` : ''}
  </section>`;
}

/** Unter der Liste: ausgeblendete Spiele mit Begründung (nicht geeignet) bzw. noch nicht geprüft. */
function polHiddenHTML(games) {
  const nicht = games.filter((g) => g.politik?.eignung === 'nicht').sort((a, b) => String(a.title).localeCompare(String(b.title), 'de'));
  if (!nicht.length) return '';
  return `<details class="pol-hidden" data-pol-hidden>
    <summary><strong>${esc(plural(nicht.length, 'Spiel', 'Spiele'))} ausgeblendet</strong><span class="small muted">${esc(nicht.slice(0, 8).map((g) => g.title).join(', '))}${nicht.length > 8 ? ' …' : ''}</span><span class="pol-hidden-more">${icon('chevron-down')}Begründungen ansehen</span></summary>
    <ul>${nicht.map((g) => `<li><a href="${href('games/' + encodeURIComponent(g.id))}"><strong>${esc(g.title)}</strong></a> <span class="small muted">${esc(g.politik.begruendung || '')}</span></li>`).join('')}</ul>
  </details>`;
}

function statusBadge(g) {
  const st = status(g);
  if (st === 'running') return `<span class="badge badge-busy"><span class="spinner" aria-hidden="true"></span>wird erkannt …</span>`;
  if (st === 'queued') return `<span class="badge badge-open">${icon('clock')}wartet auf Erkennung</span>`;
  if (st === 'error') return `<span class="badge due-danger">${icon('info')}Erkennung fehlgeschlagen</span>`;
  if (!isRecognized(g)) return `<span class="badge badge-open">${icon('info')}noch nicht erkannt</span>`;
  if (isBggBusy(g)) return `<span class="badge badge-busy"><span class="spinner" aria-hidden="true"></span>BoardGameGeek …</span>`;
  return '';
}

function cardHTML({ game: g, hits, ideal, tight }) {
  const facts = [playersText(g), durationText(g), ageText(g)].filter(Boolean);
  return `<a class="game-card" href="${href('games/' + encodeURIComponent(g.id))}" data-id="${esc(g.id)}" data-az="${azLetter(g.title)}">
    ${coverHTML(g)}
    <div class="game-card-body">
      <h3 class="game-title">${esc(g.title)}</h3>
      ${facts.length ? `<p class="game-facts">${facts.map(esc).join(' · ')}</p>` : ''}
      <div class="game-badges">
        ${polMode ? polBadgesHTML(g.politik) : ''}
        ${polMode ? '' : g.category ? `<span class="badge cat-${esc(g.category)}">${esc(categoryLabel(g.category))}</span>` : ''}
        ${(g.expansions || []).some((x) => x.owned) ? `<span class="badge badge-tag">+ ${esc(plural((g.expansions || []).filter((x) => x.owned).length, 'Erweiterung', 'Erweiterungen'))}</span>` : ''}
        ${(g.labels || []).map((l) => `<span class="badge badge-label label-${esc(l)}">${l === 'favorit' ? icon('star') : ''}${esc(labelLabel(l))}</span>`).join('')}
        ${g.check ? `<span class="badge due-warn">${icon('info')}bitte prüfen</span>` : ''}
        ${g.loan ? `<span class="badge badge-loan">${icon('send')}bei ${esc(g.loan.name)}</span>` : ''}
        ${stats.get(g.id) ? `<span class="badge badge-played">${stats.get(g.id).count}× · zuletzt ${esc(shortDate(stats.get(g.id).last))}</span>` : ''}
        ${statusBadge(g)}
        ${!polMode && filter.competences.length ? `<span class="badge is-hit">${icon('check')}${hits} von ${filter.competences.length} Zielen</span>` : ''}
        ${ideal ? '<span class="badge is-hit">ideale Gruppengröße</span>' : ''}
        ${tight ? '<span class="badge due-warn">kann länger dauern</span>' : ''}
      </div>
    </div>
  </a>`;
}

function resultsHTML(games) {
  if (!games.length) {
    return emptyStateHTML({
      iconName: 'dice', title: 'Noch keine Spiele in der Kartei',
      text: 'Fotografiere die Schachtel eines Spiels. Claude erkennt es und trägt Spieleranzahl, Dauer, Alter, Mechaniken und Kompetenzen ein. Du hast schon Spiele in der Spielothek des LEEWAY Workspace erfasst? Dann spiele die exportierte Kartei ein.',
      actionsHTML: `${PHOTO_INPUT('Spiel fotografieren')}${SHELF_INPUT()}<label class="btn btn-ghost file-btn">${icon('upload')}<span>Kartei einspielen …</span><input type="file" accept="application/json,.json" data-g="import" class="visually-hidden"></label><button type="button" class="btn btn-ghost" data-g="sample">${icon('sparkle')}<span>Beispielspiele laden</span></button>`,
    });
  }
  const sort = getSort();
  const list = sortResults(filtered(games), sort, stats);
  const total = polMode ? games.filter(polSuitable).length : games.length;
  const head = `<div class="results-head">
    <h2>${anyFilter() ? esc(plural(list.length, 'passendes Spiel', 'passende Spiele')) : esc(plural(total, 'Spiel', 'Spiele'))}</h2>
    ${anyFilter() ? `<button type="button" class="btn btn-quiet btn-small" data-g="reset">${icon('x')}<span>Filter zurücksetzen</span></button>` : ''}
    <label class="sort-pick"><span class="small muted">Sortieren</span>
      <span class="select-wrap"><select data-g="sort" aria-label="Spiele sortieren">${SORTS.map((x) => `<option value="${x.id}" ${x.id === sort ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></span>
    </label>
  </div>`;
  if (polMode && !total) {
    return head + emptyStateHTML({
      iconName: 'compass', title: 'Noch keine Spiele für politische Bildung',
      text: 'Lass Claude deine Spiele prüfen. Nur Spiele, die eine gesellschaftliche Frage wirklich erfahrbar machen, erscheinen hier, mit politischer Einsatzkarte und Debriefing.',
    }) + polHiddenHTML(games);
  }
  if (!list.length) {
    return head + emptyStateHTML({
      iconName: 'search', title: 'Kein Spiel passt zu allen Wünschen', text: polMode ? 'Lockere einen Filter, z. B. das Thema oder die Zeit.' : 'Lockere einen Filter, z. B. die Zeit oder eine Mechanik.',
      actionsHTML: `<button type="button" class="btn btn-primary" data-g="reset">${icon('x')}<span>Alle Filter zurücksetzen</span></button>`,
    }) + (polMode ? polHiddenHTML(games) : '');
  }
  return `${head}<div class="game-grid">${list.map(cardHTML).join('')}</div>${polMode ? polHiddenHTML(games) : ''}`;
}

/** Erinnerungen an verliehene Spiele, deren Frist abgelaufen ist. */
function loanBarHTML(games) {
  const due = games.filter((g) => loanDue(g));
  return due.map((g) => `<section class="dev-bar loan-bar" aria-label="Verliehen" data-loan-bar="${esc(g.id)}">
      <div class="dev-bar-text"><strong>${esc(g.title)} ist seit ${esc(agoText(daysSince(g.loan.since)).replace(/^vor /, ''))} bei ${esc(g.loan.name)}</strong>
        <span class="small muted">Verliehen am ${esc(shortDate(g.loan.since))}.</span></div>
      <div class="dev-bar-actions">
        <button type="button" class="btn btn-primary" data-g="loan-back" data-id="${esc(g.id)}">${icon('check')}<span>Ist zurück</span></button>
        <button type="button" class="btn btn-ghost" data-g="loan-later" data-id="${esc(g.id)}">${icon('clock')}<span>In einer Woche erinnern</span></button>
      </div>
    </section>`).join('');
}

function openBarHTML(games) {
  const busy = games.filter(isBusy);
  const open = games.filter((g) => !isBusy(g) && !isRecognized(g));
  const parts = [];
  const bggBusy = games.filter((g) => !isBusy(g) && isBggBusy(g));
  if (bggBusy.length) {
    parts.push(`<section class="dev-bar recog-bar is-busy" aria-live="polite" data-bgg-bar>
      <div class="dev-bar-text">
        <strong><span class="spinner" aria-hidden="true"></span>BoardGameGeek ergänzt ${esc(plural(bggBusy.length, 'Spiel', 'Spiele'))}</strong>
        <span class="small muted">Spieleranzahl, Dauer, Alter, Komplexität und Mechaniken; Spielart und Kompetenzen leitet die App daraus ab. Ein paar Sekunden je Spiel.</span>
      </div>
    </section>`);
  }
  if (busy.length) {
    parts.push(`<section class="dev-bar recog-bar is-busy" aria-live="polite">
      <div class="dev-bar-text">
        <strong><span class="spinner" aria-hidden="true"></span>Claude erkennt ${esc(plural(busy.length, 'Spiel', 'Spiele'))}</strong>
        <span class="small muted">Suche auf BoardGameGeek und weiteren Quellen, Zuschnitt und Einordnung laufen automatisch. Etwa ein bis zwei Minuten je Spiel; die App sollte dabei geöffnet bleiben.</span>
      </div>
    </section>`);
  }
  if (open.length) {
    const errors = open.filter((g) => status(g) === 'error').length;
    parts.push(`<section class="dev-bar recog-bar" aria-label="Noch nicht erkannte Spiele">
      <div class="dev-bar-text">
        <strong>${esc(plural(open.length, 'Spiel ist', 'Spiele sind'))} noch nicht erkannt${errors ? ` (${errors} mit Fehler)` : ''}</strong>
        <span class="small muted">${hasApiKey() ? 'Claude erkennt sie automatisch und holt die Daten von BoardGameGeek.' : `Fotos und Auftrag gehen über das Teilen-Menü an deine Claude-App (ohne Zusatzkosten). Danach in Claude die Antwort kopieren und hier „Antwort übernehmen“ tippen.${hasBggToken() ? ' Die Daten von BoardGameGeek kommen danach automatisch dazu.' : ''}`}</span>
      </div>
      <div class="dev-bar-actions">
        ${!hasApiKey() && canReadClipboard() ? `<button type="button" class="btn btn-primary" data-g="paste-answer">${icon('upload')}<span>Antwort übernehmen</span></button>` : ''}
        <button type="button" class="btn ${!hasApiKey() && canReadClipboard() ? 'btn-ghost' : 'btn-primary'}" data-g="recognize-open">${icon('sparkle')}<span>${hasApiKey() ? 'Jetzt erkennen' : 'Mit Claude erkennen'}</span></button>
      </div>
    </section>`);
  }
  // Alles, was Claude noch ergänzen kann (Cover, Einsatzkarte, politische Einordnung), in einem Auftrag.
  const incomplete = games.filter((g) => !isBusy(g) && isRecognized(g) && needsKomplett(g) && !isKomplettQueued(g.id));
  if (incomplete.length) {
    const what = [...new Set(incomplete.flatMap(missingParts))].map(partLabel);
    parts.push(`<section class="dev-bar einsatz-bar" aria-label="Unvollständige Spiele" data-komplett-bar>
      <div class="dev-bar-text">
        <strong>Bei ${esc(plural(incomplete.length, 'Spiel', 'Spielen'))} fehlt noch etwas: ${esc(what.join(', '))}</strong>
        <span class="small muted">${hasApiKey() ? 'Claude holt alles auf einmal im Hintergrund, ohne weitere Klicks.' : `Ein Auftrag an deine Claude-App holt alles auf einmal, ohne Fotos und ohne Zusatzkosten. Je Runde ${KOMPLETT_BATCH} Spiele, danach geht es im selben Fenster weiter.`}</span>
      </div>
      <div class="dev-bar-actions">
        <button type="button" class="btn btn-ghost" data-g="komplett">${icon('sparkle')}<span>Alles ergänzen</span></button>
      </div>
    </section>`);
  }
  const noExp = games.filter((g) => !isBusy(g) && !isBggBusy(g) && needsExpansions(g));
  if (noExp.length) {
    parts.push(`<section class="dev-bar exp-bar" aria-label="Spiele ohne Erweiterungen" data-exp-bar>
      <div class="dev-bar-text">
        <strong>Bei ${esc(plural(noExp.length, 'Spiel', 'Spielen'))} fehlt noch die Liste der Erweiterungen</strong>
        <span class="small muted">Ein Text-Auftrag an deine Claude-App für bis zu ${EXP_BATCH} Spiele auf einmal, ohne Fotos und ohne Zusatzkosten. Übernommen werden nur die Erweiterungen.${hasBggToken() ? ' Alternativ holt „Alle Spiele abgleichen“ (Einstellungen → Verbindungen) sie von BoardGameGeek.' : ''}</span>
      </div>
      <div class="dev-bar-actions">
        <button type="button" class="btn btn-ghost" data-g="exp-batch">${icon('list')}<span>Erweiterungen ergänzen</span></button>
      </div>
    </section>`);
  }
  return parts.join('');
}

function bggPanelHTML() {
  const token = getBggToken();
  return `<div class="api-block" id="verbindung-bgg">
    <h3>${icon('links')} BoardGameGeek</h3>
    ${token
      ? `<p class="api-state is-on">${icon('check')}<span>Verbunden mit App-Schlüssel …${esc(token.slice(-4))}</span></p>
        <p class="muted small">Sobald ein Spiel einen Titel hat, holt die App Spieleranzahl, beste Spielerzahl, Dauer, Alter, Komplexität und Mechaniken von BoardGameGeek. Spielart und Kompetenzen leitet sie daraus ab, wenn noch nichts eingetragen ist. Kostenlos.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" data-g="bgg-all">${icon('rotate')}<span>Alle Spiele abgleichen</span></button>
          <button type="button" class="btn btn-danger-quiet" data-g="bgg-remove">${icon('trash')}<span>Schlüssel entfernen</span></button>
        </div>`
      : `<p class="muted small">Kostenlos mit deinem BoardGameGeek-Konto: Unter <a href="${BGG_APPS}" target="_blank" rel="noopener noreferrer">boardgamegeek.com/applications</a> eine Anwendung anlegen (nicht kommerziell), dort einen Schlüssel („Token“) erzeugen und hier einfügen. Dein Passwort brauchst du dafür nicht. Der Schlüssel bleibt nur auf diesem Gerät und ist nicht Teil von Sicherungen.</p>
        <form class="api-form" data-g-form="bgg">
          <label class="visually-hidden" for="bgg-token">App-Schlüssel von BoardGameGeek</label>
          <input id="bgg-token" type="password" name="token" placeholder="App-Schlüssel (Token)" autocomplete="off" spellcheck="false" required>
          <button type="submit" class="btn btn-primary">${icon('check')}<span>Speichern</span></button>
        </form>`}
  </div>`;
}

function claudePanelHTML() {
  const key = getApiKey();
  return `<div class="api-block" id="verbindung-api">
    <h3>${icon('sparkle')} Claude API (optional, kostenpflichtig)</h3>
    ${key
      ? `<p class="api-state is-on">${icon('check')}<span>Aktiv mit Schlüssel …${esc(key.slice(-4))} · Modell ${esc(MODEL)}</span></p>
        <p class="muted small">Neue Fotos werden ohne Teilen-Schritt erkannt, zugeschnitten und eingeordnet. Kosten: je Spiel grob 5 bis 20 Cent, abgerechnet über die Claude Console.</p>
        <div class="btn-row"><button type="button" class="btn btn-danger-quiet" data-g="api-remove">${icon('trash')}<span>Schlüssel entfernen</span></button></div>`
      : `<p class="muted small">Nicht nötig: Ohne Schlüssel teilst du die Fotos an deine Claude-App, das ist mit deinem Abo abgedeckt. Nur wer auch diesen Schritt sparen will, hinterlegt einen API-Schlüssel der Claude Console; dann kostet jedes Spiel etwas.</p>
        <form class="api-form" data-g-form="api">
          <label class="visually-hidden" for="api-key">API-Schlüssel</label>
          <input id="api-key" type="password" name="key" placeholder="sk-ant-…" autocomplete="off" spellcheck="false" required>
          <button type="submit" class="btn btn-ghost">${icon('check')}<span>Speichern</span></button>
        </form>`}
  </div>`;
}

// Zuletzt erzeugter langer Verleih-Link (nur solange die App offen ist).
let lastLink = null;
// Stand des kurzen Links auf der Website: '' | 'pruefen' | 'bereit' | 'wartet'
let liveState = '';

/** Der kurze Link (bleibt immer gleich), sobald er einmal hochgeladen wurde. */
function shortLink() {
  const g = getGithub();
  if (!g.at || !g.id || !g.key) return '';
  return `${new URL('leihen.html', location.href.split('#')[0]).href}#${shortHash({ id: g.id, key: g.key, repo: g.repo, branch: g.branch })}`;
}

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function liveHTML() {
  if (liveState === 'pruefen') return `<p class="small live-state" data-live><span class="spinner" aria-hidden="true"></span> Hochgeladen. Ich prüfe, ob Gäste schon den neuen Stand bekommen …</p>`;
  if (liveState === 'bereit') return `<p class="small live-state is-on" data-live>${icon('check')} Für Gäste bereit. Wer den Link jetzt öffnet, sieht den neuen Stand.</p>`;
  if (liveState === 'wartet') return `<p class="small live-state" data-live>${icon('info')} GitHub liefert noch den vorigen Stand aus. Das dauert selten länger als ein paar Minuten; Gäste, die den Link später öffnen, sehen den neuen Stand.</p>`;
  return '<p class="small live-state" data-live hidden></p>';
}

// Stand der Cover (GitHub holt sie, wenn der Browser sie nicht kopieren darf). null = noch unbekannt.
let coverState = null;
let coverTimer = null;
// Spiele ohne Bild aus dem Web (für die Meldung „Cover für X von Y Spielen“), gesetzt beim Zeichnen des Blocks.
let coverGames = { all: 0, without: [] };
const titleList = (titles, max = 5) => titles.slice(0, max).map((t) => `„${t}“`).join(', ') + (titles.length > max ? ` und ${titles.length - max} weitere` : '');
/** Zusatz: welche Spiele kein Cover haben und warum (eigene Fotos werden nie hochgeladen). */
function withoutCoverHTML() {
  const w = coverGames.without;
  if (!w.length) return '';
  const own = w.filter((x) => x.own).map((x) => x.title);
  const none = w.filter((x) => !x.own).map((x) => x.title);
  return `<p class="small muted" data-cover-ohne>Ohne Cover für Gäste: ${[
    own.length ? `${esc(titleList(own))} (nur eigenes Foto, das bleibt auf deinem Gerät)` : '',
    none.length ? `${esc(titleList(none))} (noch kein Bild aus dem Web)` : '',
  ].filter(Boolean).join('; ')}. Gäste sehen dort die Anfangsbuchstaben.</p>`;
}
const SECRET_NAME = 'VERLEIH_SCHLUESSEL';

function coverStateHTML() {
  const g = getGithub();
  if (!g.repo || !g.at || !g.coversWanted) return '';
  const st = coverState;
  const current = st && st.at && st.at >= g.at;
  const setup = (open) => `<details class="small verleih-more cover-setup" ${open ? 'open' : ''}><summary>Cover über GitHub holen lassen (einmal einrichten)</summary>
    <p class="muted">BoardGameGeek und viele Verlage erlauben deinem Gerät nicht, ihre Bilder zu kopieren. Deshalb holt GitHub die Cover selbst, verkleinert und verschlüsselt sie.
      Dafür braucht GitHub den Schlüssel aus deinem Link. GitHub bewahrt ihn verschlüsselt auf und zeigt ihn niemandem.</p>
    <ol class="setup-steps">
      <li><a href="https://github.com/${esc(g.repo)}/settings/secrets/actions/new" target="_blank" rel="noopener noreferrer">Neues Geheimnis bei GitHub anlegen</a> (bei GitHub angemeldet sein).</li>
      <li>Bei „Name“ eintragen: <strong>${SECRET_NAME}</strong> <button type="button" class="btn btn-quiet btn-small" data-g="verleih-secret-name">${icon('copy')}<span>Name kopieren</span></button></li>
      <li>Bei „Secret“ den Schlüssel einfügen: <button type="button" class="btn btn-ghost btn-small" data-g="verleih-key-copy">${icon('copy')}<span>Schlüssel kopieren</span></button></li>
      <li>„Add secret“ tippen. Danach hier noch einmal „Link aktualisieren“.</li>
    </ol></details>`;
  if (current && st.stand === 'fertig') {
    const mit = Math.max(0, coverGames.all - coverGames.without.length - (st.fehlt || 0));
    return `<p class="small live-state ${mit >= coverGames.all ? 'is-on' : ''}">${icon(mit >= coverGames.all ? 'check' : 'info')} Cover für ${esc(String(mit))} von ${esc(plural(coverGames.all, 'Spiel', 'Spielen'))} bereit${st.fehlt ? ` · ${esc(plural(st.fehlt, 'Bild ließ', 'Bilder ließen'))} sich bei der Quelle nicht laden` : ''}.</p>${withoutCoverHTML()}${setup(false)}`;
  }
  if (current && (st.stand === 'kein-schluessel' || st.stand === 'schluessel-falsch')) {
    return `<p class="small live-state">${icon('info')} <strong>${st.stand === 'kein-schluessel' ? 'Cover fehlen noch: Bitte einmal den Schlüssel bei GitHub hinterlegen.' : 'Cover fehlen noch: Der Schlüssel bei GitHub passt nicht zu deinem Link. Bitte das Geheimnis neu anlegen.'}</strong></p>${setup(true)}`;
  }
  if (g.coversPending) {
    return `<p class="small live-state"><span class="spinner" aria-hidden="true"></span> GitHub holt gerade ${esc(plural(g.coversPending, 'Cover', 'Cover'))}. Das dauert meist 1 bis 3 Minuten.</p>${setup(!st)}`;
  }
  return `<p class="small live-state is-on">${icon('check')} Alle Cover aus dem Web sind bereit.</p>${withoutCoverHTML()}`;
}
function showCoverState() {
  const el = document.querySelector('#verbindung-verleih [data-cover-state]');
  if (el) el.innerHTML = coverStateHTML();
}
/** Stand der Cover nachsehen; nach dem Hochladen alle 15 s, bis GitHub fertig ist (höchstens 10 Minuten). */
function watchCovers(poll = false) {
  clearTimeout(coverTimer);
  const started = Date.now();
  const tick = async () => {
    coverState = await coverStatus();
    showCoverState();
    const g = getGithub();
    const done = coverState?.at && coverState.at >= (g.at || '');
    if (poll && g.coversPending && !done && Date.now() - started < 10 * 60 * 1000) coverTimer = setTimeout(tick, 15000);
  };
  tick();
}

function githubSetupHTML() {
  return `<div class="verleih-setup">
    <p class="small"><strong>Einmalig einrichten: kurzer Link über GitHub.</strong> <span class="muted">Die App legt deine Kartei verschlüsselt in dein GitHub-Repo, von dort holt die Gast-Seite sie. Lesen kann sie nur, wer den Link hat.</span></p>
    <ol class="small setup-steps">
      <li><a href="${GH_TOKEN_URL}" target="_blank" rel="noopener noreferrer">Neuen GitHub-Schlüssel anlegen</a> (bei GitHub angemeldet sein).</li>
      <li>Name: „Spielekompass Verleih“. Ablaufdatum: am besten 1 Jahr.</li>
      <li>„Repository access“: <strong>Only select repositories</strong> → dein Spielekompass-Repo.</li>
      <li>„Permissions“ → „Repository permissions“ → <strong>Contents: Read and write</strong>. Sonst nichts.</li>
      <li>„Generate token“ tippen, den Schlüssel kopieren (beginnt mit „github_pat_“) und hier einfügen.</li>
    </ol>
    <form class="api-form" data-g-form="github">
      <label class="visually-hidden" for="github-token">GitHub-Schlüssel</label>
      <input id="github-token" type="password" name="token" placeholder="github_pat_…" autocomplete="off" spellcheck="false" required>
      <button type="submit" class="btn btn-primary">${icon('check')}<span>Verbinden</span></button>
    </form>
    <details class="small verleih-more"><summary>Repo selbst angeben</summary>
      <p class="muted">Nur nötig, wenn der Schlüssel mehrere Repos ändern darf. Form: name/repo.</p>
      <input type="text" name="repo" id="github-repo" placeholder="name/spielekompass" autocomplete="off" spellcheck="false" aria-label="GitHub-Repo">
    </details>
    <p class="hint small">Der Schlüssel bleibt nur auf diesem Gerät und steht in keiner Sicherung. Er darf nur Dateien in diesem einen Repo ändern.</p>
  </div>`;
}

function verleihPanelHTML(store) {
  const v = getVerleih();
  const gh = getGithub();
  const connected = hasGithub();
  const n = shareableGames(store).length;
  const noImgGames = shareableGames(store).filter((g) => !imagePath(g));
  const noImg = noImgGames.length;
  coverGames = { all: n, without: noImgGames.map((g) => ({ title: g.title, own: !!g.cover })) };
  const noText = shareableGames(store).filter((g) => !String(g.description || '').trim()).length;
  const link = shortLink();
  return `<div class="api-block" id="verbindung-verleih">
    <h3>${icon('send')} Verleih-Link</h3>
    <p class="muted small">Ein kurzer Link, über den andere deine Kartei ansehen, filtern und eine Ausleihe anfragen können. Gäste sehen alle Infos zu jedem Spiel: worum es geht, Einsatzkarte mit Varianten und Barrierefreiheit, Kompetenzen, Mechanik, Erweiterungen, Erklärvideo und Quellen, dazu das Cover (verkleinert und verschlüsselt in deinem Repo, nie deine eigenen Fotos) und ob das Spiel frei ist.
      Nicht dabei: eigene Fotos, Notizen, Labels, Namen, Ausleihliste, Spielprotokoll und Spieleabende. Der Link bleibt immer gleich. Nach dem Verleihen oder Zurückbekommen tippst du auf „Link aktualisieren“.</p>
    ${noImg ? `<div class="verleih-images"><p class="small"><strong>${esc(plural(noImg, 'Spiel hat', 'Spiele haben'))} noch kein Bild aus dem Web:</strong> ${esc(titleList(noImgGames.map((g) => g.title)))}. <span class="muted">Claude sucht sie im Web, ohne BoardGameGeek-Schlüssel und ohne Zusatzkosten.${hasBggToken() ? ' Mit deinem BoardGameGeek-Schlüssel holt die App sie außerdem beim Aktualisieren selbst.' : ''}</span></p>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-g="verleih-bilder">${icon('sparkle')}<span>Bilder über Claude ergänzen</span></button></div></div>` : ''}
    ${noText ? `<p class="small" data-verleih-notext><strong>${esc(plural(noText, 'Spiel hat', 'Spiele haben'))} noch keine Beschreibung.</strong> <span class="muted">Gäste sehen dort nur die Eckdaten. Claude ergänzt, worum es geht und wofür es sich pädagogisch eignet, ohne Zusatzkosten.</span></p>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-g="verleih-texte">${icon('sparkle')}<span>Beschreibungen über Claude ergänzen</span></button></div>` : ''}
    ${connected ? `<p class="api-state is-on">${icon('check')}<span>GitHub verbunden: ${esc(gh.repo)}</span></p>` : githubSetupHTML()}
    <form class="verleih-form" data-g-form="verleih">
      <div class="form-grid">
        <div class="field"><label for="verleih-titel">Überschrift für Gäste</label>
          <input id="verleih-titel" name="titel" type="text" maxlength="60" value="${esc(v.titel || '')}" placeholder="z. B. Spiele von Anna" autocomplete="off"></div>
        <div class="field"><label for="verleih-kontakt">Anfragen an</label>
          <input id="verleih-kontakt" name="kontakt" type="text" maxlength="100" value="${esc(v.kontakt || '')}" placeholder="Handynummer oder E-Mail (optional)" autocomplete="off">
          <p class="hint">Sehen nur Gäste mit dem Link. Damit gehen Nachrichten direkt an dich.</p></div>
      </div>
      <div class="btn-row"><button type="submit" class="btn btn-primary" ${n && connected ? '' : 'disabled'}>${icon('send')}<span>${link ? 'Link aktualisieren' : 'Kurzen Link erstellen'}</span></button></div>
    </form>
    ${link ? `<div class="share-link"><label class="visually-hidden" for="verleih-link">Verleih-Link</label><input id="verleih-link" type="text" readonly value="${esc(link)}" data-verleih-link>
        <button type="button" class="btn btn-primary" data-g="verleih-copy">${icon('copy')}<span>Kopieren</span></button></div>
      <p class="small muted" data-verleih-stand>Zuletzt aktualisiert: ${esc(when(gh.at))} · ${esc(plural(n, 'Spiel', 'Spiele'))}</p>
      ${liveHTML()}
      <div data-cover-state>${coverStateHTML()}</div>
      <div class="btn-row">
        ${navigator.share ? `<button type="button" class="btn btn-ghost" data-g="verleih-share">${icon('share')}<span>Teilen …</span></button>` : ''}
        <a class="btn btn-ghost" href="${esc(link)}" target="_blank" rel="noopener">${icon('search')}<span>Ansehen wie Gäste</span></a>
      </div>` : ''}
    ${connected ? `<p class="small"><button type="button" class="btn btn-quiet btn-small" data-g="github-remove">${icon('trash')}<span>GitHub-Schlüssel entfernen</span></button></p>` : ''}
    <details class="small verleih-more verleih-lang"><summary>Ohne GitHub: langer Link</summary>
      <p class="muted">Notlösung: Die ganze Kartei steckt im Link selbst. Ohne Beschreibungen hat er bei 100 Spielen etwa 5.000 bis 9.000 Zeichen, manche Programme schneiden das ab.</p>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-g="verleih-lang" ${n ? '' : 'disabled'}>${icon('send')}<span>Langen Link erzeugen</span></button></div>
      ${lastLink ? `<div class="share-link"><label class="visually-hidden" for="verleih-link-lang">Langer Verleih-Link</label><input id="verleih-link-lang" type="text" readonly value="${esc(lastLink.url)}" data-verleih-link-lang>
        <button type="button" class="btn btn-ghost" data-g="verleih-copy-lang">${icon('copy')}<span>Kopieren</span></button></div>
        <p class="muted">${esc(plural(lastLink.count, 'Spiel', 'Spiele'))}, davon ${esc(String(lastLink.images))} mit Bild · ${esc(String(Math.round(lastLink.url.length / 100) / 10).replace('.', ','))} Tsd. Zeichen</p>` : ''}
    </details>
    <h4 class="field-label">Anfrage bekommen?</h4>
    <p class="muted small">Tippe den Link in der Nachricht an. Öffnet er sich nicht in dieser App, kopiere die ganze Nachricht und tippe hier auf „Anfrage übernehmen“.</p>
    <div class="btn-row">
      ${canReadClipboard() ? `<button type="button" class="btn btn-ghost" data-g="anfrage-paste">${icon('upload')}<span>Anfrage übernehmen</span></button>` : ''}
    </div>
    <details class="small verleih-more anfrage-more" ${canReadClipboard() ? '' : 'open'}><summary>Nachricht von Hand einfügen</summary>
      <form class="api-form" data-g-form="anfrage">
        <label class="visually-hidden" for="anfrage-text">Nachricht mit der Anfrage</label>
        <textarea id="anfrage-text" name="text" rows="3" placeholder="Nachricht hier einfügen"></textarea>
        <button type="submit" class="btn btn-ghost">${icon('check')}<span>Übernehmen</span></button>
      </form>
    </details>
  </div>`;
}

const apiPanelHTML = (store) => `<section class="panel api-panel">
  <h2>${icon('settings')} Verbindungen</h2>
  ${verleihPanelHTML(store)}
  ${bggPanelHTML()}
  ${claudePanelHTML()}
</section>`;

// ================================================================= Liste
/** Leisten über dem Filter: in „Pädagogisch“ Verleih und offene Aufgaben, in „Politische Bildung“ der Prüfstand. */
const barsHTML = (games) => (polMode ? loanBarHTML(games) + (games.length ? polCheckHTML(games) : '') : loanBarHTML(games) + openBarHTML(games));

function renderList(root, store, from = '') {
  const games = store.list('games');
  stats = playStats(store.list('plays'));
  polMode = store.settings.perspektive === 'pol';
  const head = polMode
    ? pageHeadHTML({
      eyebrow: 'Spielekompass · Politische Bildung', title: 'Spiele für politische Bildung',
      intro: 'Dieselbe Sammlung, gelesen als Erfahrungsraum für Macht, Regeln und Aushandlung. Hier stehen nur Spiele, die das wirklich tragen.',
    })
    : pageHeadHTML({
      eyebrow: 'Spielekompass', title: 'Deine Spiele',
      intro: 'Deine Spiele als Kartei: fotografieren, von Claude einordnen lassen und für jede Gruppe das passende Spiel finden.',
      actionsHTML: games.length ? `${PHOTO_INPUT('Spiel fotografieren')}${SHELF_INPUT()}<button type="button" class="btn btn-ghost" data-g="new">${icon('plus')}<span>Ohne Foto</span></button><button type="button" class="btn btn-ghost" data-g="verleih-goto">${icon('send')}<span>Verleih-Link</span></button><button type="button" class="btn btn-ghost" data-g="loan-list">${icon('list')}<span>Ausleihliste</span></button>` : '',
    });
  const hero = !games.length ? '' : polMode
    ? `<a class="tonight-hero pol-hero" href="${href('einheiten')}">
      <span class="tonight-dice">${icon('list')}</span>
      <span class="tonight-text"><strong>Einheit planen</strong><span>Spiele zu einem Ablauf bündeln, mit Debriefing, als PDF.</span></span>
    </a>`
    : `<button type="button" class="tonight-hero" data-g="tonight">
      <span class="tonight-dice">${icon('dice')}</span>
      <span class="tonight-text"><strong>Was spiele ich heute?</strong><span>Zeit und Personen wählen, würfeln.</span></span>
    </button>`;
  root.innerHTML = `
    ${games.length ? perspectiveSwitchHTML(polMode ? 'pol' : 'paed', { attr: 'data-g="persp" data-id' }) : ''}
    ${head}
    ${hero}
    <div data-openbar>${barsHTML(games)}</div>
    ${games.length ? `<section class="panel finder ${isFolded() ? 'is-folded' : ''}" aria-label="Passende Spiele finden">
      <div class="panel-head">
        <button type="button" class="finder-toggle" data-g="fold" aria-expanded="${!isFolded()}" aria-controls="finder-body">
          <h2>Passende Spiele finden</h2><span class="fold-icon">${icon(isFolded() ? 'chevron-right' : 'chevron-down')}</span><span class="visually-hidden">ein- oder ausklappen</span>
        </button>
        <div data-reset-all>${resetAllHTML()}</div>
      </div>
      <div class="finder-body" id="finder-body" ${isFolded() ? 'hidden' : ''}>
      <label class="search">${icon('search')}<input type="search" placeholder="Titel, Thema oder Begriff" value="${esc(filter.query)}" data-g="search" aria-label="Spiele durchsuchen"></label>
      <div data-controls>${polMode ? polControlsHTML(games) : controlsHTML(games)}</div>
      <div class="finder-foot" data-reset-all>${resetAllHTML()}</div>
      <p class="hint small">${polMode ? 'Bei Dimension, Thema, Erfahrungsmodus und Setting reicht eines der gewählten. Nicht geeignete und noch nicht geprüfte Spiele stehen nur in „Pädagogisch“.' : 'Mechaniken müssen alle zutreffen. Bei Kompetenzen und Labels reicht eines. Mit der Sortierung „Beste Passung zum Filter“ stehen Spiele mit mehr Kompetenz-Treffern oben.'}</p>
      </div>
    </section>` : ''}
    <div data-results>${resultsHTML(games)}</div>
    `;
  hydrateCovers(root);
  resumeRecognition(store);
  const updateAz = mountAzBar(root);
  const shownList = () => (polMode && !store.list('games').some(polSuitable) ? [] : sortResults(filtered(store.list('games')), getSort(), stats));
  updateAz(games.length ? shownList() : []);
  // Zurück aus der Detailansicht (auch nach dem Blättern): an die alte Stelle statt nach oben.
  if (/^games\/./.test(from)) root.__restoreScroll = () => restoreListScroll(root);
  root.addEventListener('click', (e) => {
    const card = e.target.closest('.game-card');
    if (card) tapped = { id: card.dataset.id, top: card.getBoundingClientRect().top };
  }, true);
  const refresh = () => {
    const all = store.list('games');
    stats = playStats(store.list('plays'));
    const controls = root.querySelector('[data-controls]');
    if (controls) controls.innerHTML = polMode ? polControlsHTML(all) : controlsHTML(all);
    root.querySelectorAll('[data-reset-all]').forEach((el) => { el.innerHTML = resetAllHTML(); });
    root.querySelector('[data-results]').innerHTML = resultsHTML(all);
    root.querySelector('[data-openbar]').innerHTML = barsHTML(all);
    hydrateCovers(root.querySelector('[data-results]'));
    updateAz(all.length ? shownList() : []);
  };
  // Für update(): nur Teile neu zeichnen, damit Suche und Filter beim Erkennen im Hintergrund nicht springen.
  root.__refresh = refresh;
  root.__count = games.length;

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-g="search"]')) { filter.query = e.target.value; refresh(); }
  });
  root.addEventListener('change', async (e) => {
    const g = e.target.dataset?.g;
    if (g === 'sort') {
      setSort(e.target.value);
      refresh();
      root.querySelector('[data-g="sort"]')?.focus();
      return;
    }
    if (g === 'shelf' && e.target.files?.length) {
      const files = [...e.target.files];
      e.target.value = '';
      try { await addShelfPhotos(store, files); } catch (err) { toast(err.message || 'Das Regalfoto hat nicht geklappt.', 'danger'); }
      return;
    }
    // Leere Kartei: „Kartei einspielen“ steht direkt in der Startansicht (sonst in den Einstellungen).
    if (g === 'import' && e.target.files?.[0]) {
      try {
        const n = await importKartei(store, e.target.files[0]);
        toast(n ? `${plural(n, 'Spiel', 'Spiele')} übernommen` : 'Alles war schon auf dem neuesten Stand');
      } catch (err) {
        toast(err.message, 'danger');
      }
      e.target.value = '';
      return;
    }
    if (g === 'photos' && e.target.files?.length) {
      const files = [...e.target.files];
      e.target.value = '';
      if (hasApiKey()) {
        try {
          const created = await addGamesAutomatically(store, files);
          if (created.length) toast(`${plural(created.length, 'Foto', 'Fotos')} übernommen – Claude erkennt jetzt`);
        } catch (err) {
          toast(err.message, 'danger');
        }
        return;
      }
      // Ohne API-Schlüssel: Foto speichern, vorläufig mittig zuschneiden, dann an die Claude-App teilen.
      // Den genauen Zuschnitt liefert Claude in der Antwort mit.
      try {
        const created = await addGamesAutomatically(store, files, { recognize: false });
        if (created.length) {
          toast(`${plural(created.length, 'Spiel', 'Spiele')} angelegt`);
          await openRecognizeDialog(store, created);
        }
      } catch (err) {
        toast(err.message, 'danger');
      }
    }
  });
  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-g]');
    if (!el) return;
    const a = el.dataset.g;
    if (a === 'step') {
      const key = el.dataset.key;
      const d = Number(el.dataset.d);
      const min = Number(el.dataset.min);
      const max = Number(el.dataset.max);
      const start = key === 'players' ? 4 : 8;
      const cur = filter[key];
      if (cur == null) filter[key] = start;
      else if (cur + d < min) filter[key] = null;
      else filter[key] = Math.min(max, cur + d);
      refresh();
    }
    if (a === 'time') { filter.time = el.dataset.time ? Number(el.dataset.time) : null; refresh(); }
    if (a === 'toggle') {
      const list = filter[el.dataset.kind];
      const i = list.indexOf(el.dataset.id);
      if (i >= 0) list.splice(i, 1); else list.push(el.dataset.id);
      refresh();
    }
    if (a === 'more-mech') { showAllMechanics = true; refresh(); }
    if (a === 'persp') {
      const next = el.dataset.id === 'pol' ? 'pol' : 'paed';
      if ((store.settings.perspektive || 'paed') !== next) await store.setSettings({ perspektive: next });
      return;
    }
    if (a === 'poltoggle') {
      const list = polFilter[el.dataset.kind];
      const i = list.indexOf(el.dataset.id);
      if (i >= 0) list.splice(i, 1); else list.push(el.dataset.id);
      refresh();
    }
    if (a === 'politik-batch') await openPolitikBatchDialog(store);
    if (a === 'fold') {
      const folded = !isFolded();
      setFolded(folded);
      el.setAttribute('aria-expanded', String(!folded));
      el.closest('.finder').classList.toggle('is-folded', folded);
      el.querySelector('.fold-icon').innerHTML = icon(folded ? 'chevron-right' : 'chevron-down');
      root.querySelector('#finder-body').hidden = folded;
    }
    if (a === 'reset') {
      filter = emptyFilter();
      polFilter = emptyPolFilter();
      const s = root.querySelector('[data-g="search"]');
      if (s) s.value = '';
      refresh();
    }
    if (a === 'new') {
      const saved = await openGameForm(store);
      if (saved && saved !== 'delete') toast('Spiel angelegt');
    }
    if (a === 'sample') {
      await store.replaceWhere('games', () => false, sampleGames());
      toast('Beispielspiele geladen');
    }
    if (a === 'paste-answer') {
      try {
        const n = await applyFromClipboard(store);
        if (n?.shelf) {
          toast(shelfSummary(n.shelf), n.shelf.check ? 'warning' : 'ok');
          await fillShelf(store, n.shelf);
        } else if (n?.unit) {
          toast(`Einheit „${n.unit.title}“ angelegt`);
          navigate('einheiten/' + n.unit.id);
        } else toast(`Antwort für ${plural(n, 'Spiel', 'Spiele')} übernommen`);
      } catch (err) {
        toast(err.message || 'Das hat nicht geklappt.', 'danger');
      }
    }
    if (a === 'exp-batch') await openExpansionsBatchDialog(store);
    if (a === 'einsatz-batch') await openEinsatzBatchDialog(store);
    if (a === 'komplett') await openKomplettDialog(store);
    if (a === 'tonight') openTonightDialog(store);
    if (a === 'loan-back') { const g = store.get('games', el.dataset.id); if (g) await openReturnDialog(store, g); }
    if (a === 'loan-later') {
      const g = store.get('games', el.dataset.id);
      if (g?.loan) { await store.update('games', g.id, { loan: { ...g.loan, snoozeUntil: addDaysISO(7) } }); toast('Erinnerung in einer Woche'); }
    }
    if (a === 'recognize-open') await recognize(store, store.list('games').filter((g) => !isBusy(g) && !isRecognized(g)));
    if (a === 'verleih-goto') { goToSettings('verleih'); return; }
    if (a === 'loan-list') openLoanListDialog(store);
  });
}

/**
 * Verbindungen (Verleih-Link, BoardGameGeek, Claude API) als eigener Baustein.
 * Steht seit 1.12.0 in den Einstellungen, nicht mehr unten in der Kartei.
 */
export function mountConnections(root, store) {
  const host = root.querySelector('[data-api]');
  const redraw = () => { host.innerHTML = apiPanelHTML(store); };
  redraw();
  if (hasGithub() && getGithub().coversWanted) watchCovers(!!getGithub().coversPending);
  host.addEventListener('submit', async (e) => {
    if (e.target.dataset.gForm === 'verleih') {
      e.preventDefault();
      const fd = new FormData(e.target);
      // kurz: false räumt die alte Einstellung „Kurzer Link ohne Beschreibungen“ (1.11.0) auf: der kurze Link enthält immer alle Infos.
      const v = setVerleih({ titel: String(fd.get('titel') || '').trim(), kontakt: String(fd.get('kontakt') || '').trim(), kurz: false });
      const btn = e.target.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        // Fehlende Titelbilder von BoardGameGeek holen (nur mit App-Schlüssel). Fehler dabei: Link trotzdem erzeugen.
        try {
          await fillShareImages(store, (done, all) => { btn.querySelector('span').textContent = `Bilder von BoardGameGeek … ${done}/${all}`; });
        } catch (err) { toast(`Bilder konnten nicht geholt werden: ${err.message}`, 'info'); }
        btn.querySelector('span').textContent = 'Wird hochgeladen …';
        const { data, count } = shareData(store, { titel: v.titel, kontakt: v.kontakt, kurz: false });
        // Cover aus dem Web verkleinert und verschlüsselt mit hochladen (nur neue; eigene Fotos nie).
        const res = await publishShort(data, {
          imageUrl,
          onProgress: (done, all) => { btn.querySelector('span').textContent = `Cover vorbereiten … ${done}/${all}`; },
        });
        liveState = 'pruefen';
        redrawVerleih(root, store);
        toast(`Verleih-Link aktualisiert – ${plural(count, 'Spiel', 'Spiele')}${res.pending ? ` · ${plural(res.pending, 'Cover holt', 'Cover holt')} GitHub in den nächsten Minuten` : ''}`);
        coverState = null;
        watchCovers(true);
        watchLive(root, store, res.content);
      } catch (err) { toast(err.message, 'danger'); redrawVerleih(root, store); }
      return;
    }
    if (e.target.dataset.gForm === 'github') {
      e.preventDefault();
      const token = String(new FormData(e.target).get('token') || '').trim();
      if (!looksLikeToken(token)) { toast('Das sieht nicht wie ein GitHub-Schlüssel aus (beginnt mit „github_pat_“).', 'danger'); return; }
      const repo = String(root.querySelector('#github-repo')?.value || '').trim();
      const btn = e.target.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        const r = await connectGithub(token, repo);
        redrawVerleih(root, store);
        toast(`GitHub verbunden: ${r.repo}`);
      } catch (err) { toast(err.message, 'danger'); btn.disabled = false; }
      return;
    }
    if (e.target.dataset.gForm === 'anfrage') {
      e.preventDefault();
      const code = findAnfrageCode(new FormData(e.target).get('text'));
      if (!code) { toast('In diesem Text steckt keine Ausleihanfrage. Bitte die ganze Nachricht einfügen.', 'danger'); return; }
      e.target.reset();
      await openAnfrageDialog(store, code);
      return;
    }
    if (e.target.dataset.gForm === 'bgg') {
      e.preventDefault();
      const token = String(new FormData(e.target).get('token') || '').trim();
      if (!/^[\w.-]{16,}$/.test(token)) { toast('Das sieht nicht wie ein App-Schlüssel von BoardGameGeek aus.', 'danger'); return; }
      setBggToken(token);
      redraw();
      const n = await enqueueBgg(store, store.list('games').filter((g) => !g.sample));
      toast(n ? `BoardGameGeek verbunden – ${plural(n, 'Spiel wird', 'Spiele werden')} abgeglichen` : 'BoardGameGeek verbunden');
      return;
    }
    if (e.target.dataset.gForm !== 'api') return;
    e.preventDefault();
    const key = String(new FormData(e.target).get('key') || '').trim();
    if (!/^sk-ant-[\w-]{10,}$/.test(key)) { toast('Das sieht nicht wie ein API-Schlüssel aus (beginnt mit „sk-ant-“).', 'danger'); return; }
    setApiKey(key);
    redraw();
    toast('Automatische Erkennung ist aktiv');
  });

  host.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-g]');
    if (!el) return;
    const a = el.dataset.g;
    if (a === 'bgg-remove') { setBggToken(''); redraw(); toast('Schlüssel entfernt'); }
    if (a === 'bgg-all') {
      const n = await enqueueBgg(store, store.list('games'), { force: true });
      toast(n ? `${plural(n, 'Spiel wird', 'Spiele werden')} mit BoardGameGeek abgeglichen` : 'Kein Spiel mit Titel zum Abgleichen');
    }
    if (a === 'api-remove') { setApiKey(''); redraw(); toast('Schlüssel entfernt'); }
    if (a.startsWith('verleih-') || a === 'anfrage-paste' || a === 'github-remove') await verleihAction(root, store, a);
  });
}

/** Verbindungen neu zeichnen (z. B. nach Änderungen an Spielen), ohne die Bedienung neu anzuhängen. */
export function redrawConnections(root, store) {
  const host = root.querySelector('[data-api]');
  if (host) host.innerHTML = apiPanelHTML(store);
}

/** Zu einem Abschnitt der Einstellungen springen (z. B. „verleih“). */
function goToSettings(target) {
  try { sessionStorage.setItem(GOTO_KEY, target); } catch { /* privater Modus */ }
  navigate('settings');
}

function redrawVerleih(root, store) {
  const b = root.querySelector('#verbindung-verleih');
  if (b) b.outerHTML = verleihPanelHTML(store);
}

/** Nach dem Hochladen: prüfen, bis die Website die neue Fassung ausliefert (höchstens etwa 5 Minuten). */
let liveTimer = null;
function watchLive(root, store, content) {
  clearTimeout(liveTimer);
  const { id, key } = linkIdentity();
  const { repo, branch } = getGithub();
  const started = Date.now();
  const show = () => {
    // Der Block kann inzwischen neu gezeichnet worden sein (z. B. in den Einstellungen): immer das aktuelle Element nehmen.
    const el = document.querySelector('#verbindung-verleih [data-live]');
    if (el) el.outerHTML = liveHTML();
  };
  const tick = async () => {
    // Gäste lesen zuerst aus dem GitHub-Repo (siehe loadShort), also wird dort geprüft.
    if (await isLiveRaw(content, { id, key, repo, branch })) { liveState = 'bereit'; show(); return; }
    if (Date.now() - started > 5 * 60 * 1000) { liveState = 'wartet'; show(); return; }
    liveTimer = setTimeout(tick, 10000);
  };
  liveTimer = setTimeout(tick, 3000);
}

/** Springt zum Block „Verleih-Link“ (Einstellungen → Verbindungen) und hebt ihn kurz hervor. */
export function scrollToVerleih(root) {
  const block = root.querySelector('#verbindung-verleih');
  if (!block) return;
  block.scrollIntoView({ behavior: 'smooth', block: 'start' });
  block.classList.remove('is-flash');
  void block.offsetWidth; // Animation neu starten
  block.classList.add('is-flash');
  root.querySelector('#verleih-titel')?.focus({ preventScroll: true });
}
/** Andere Seiten (z. B. Einstellungen) können „bitte zum Verleih-Link springen“ hinterlegen. */
export const GOTO_KEY = 'leeway-spielekompass-springen';

/** Knöpfe rund um den Verleih-Link. */
async function verleihAction(root, store, a) {
  if (a === 'verleih-key-copy' || a === 'verleih-secret-name') {
    const text = a === 'verleih-key-copy' ? linkIdentity().key : SECRET_NAME;
    try { await navigator.clipboard.writeText(text); toast(a === 'verleih-key-copy' ? 'Schlüssel kopiert – jetzt bei GitHub einfügen' : 'Name kopiert'); } catch { toast(`Bitte von Hand abschreiben: ${text}`, 'info'); }
    return;
  }
  if (a === 'verleih-texte') {
    await openTextsBatchDialog(store);
    redrawVerleih(root, store);
    return;
  }
  if (a === 'verleih-bilder') {
    await openImagesBatchDialog(store);
    redrawVerleih(root, store);
    return;
  }
  const copy = async (url, sel) => {
    try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch {
      root.querySelector(sel)?.select();
      toast('Link markiert – jetzt kopieren', 'info');
    }
  };
  if (a === 'verleih-copy' && shortLink()) await copy(shortLink(), '[data-verleih-link]');
  if (a === 'verleih-copy-lang' && lastLink) await copy(lastLink.url, '[data-verleih-link-lang]');
  if (a === 'verleih-share' && shortLink()) {
    try { await navigator.share({ title: getVerleih().titel || 'Meine Spiele', text: 'Hier kannst du meine Spiele ansehen und eine Ausleihe anfragen:', url: shortLink() }); } catch { /* abgebrochen */ }
  }
  if (a === 'verleih-lang') {
    lastLink = await buildShareLink(store, { ...getVerleih(), kurz: true });
    redrawVerleih(root, store);
    const d = root.querySelector('.verleih-lang');
    if (d) d.open = true;
    toast(`Langer Link erzeugt – ${plural(lastLink.count, 'Spiel', 'Spiele')}`);
  }
  if (a === 'github-remove') {
    if (!await confirmDialog({ title: 'GitHub-Schlüssel entfernen?', message: 'Der verschickte Link funktioniert weiter, zeigt aber den letzten Stand. Zum Aktualisieren verbindest du GitHub wieder; der Link bleibt derselbe.', confirmLabel: 'Entfernen' })) return;
    disconnectGithub();
    redrawVerleih(root, store);
    toast('Schlüssel entfernt');
  }
  if (a === 'anfrage-paste') {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { toast('Kein Zugriff auf die Zwischenablage. Füge die Nachricht unten von Hand ein.', 'info'); return; }
    const code = findAnfrageCode(text);
    if (!code) { toast('In der Zwischenablage steckt keine Ausleihanfrage. Bitte die ganze Nachricht kopieren.', 'danger'); return; }
    await openAnfrageDialog(store, code);
  }
}

// ================================================================= Detail
/** Realistische Spielzeit (für den Abend-Planer) mit Herkunft und Erklärzeit. */
function realFactHTML(store, g) {
  if (!g.durationMin && !g.durationMax && !g.ownMinutes) return '';
  const est = estimateDuration(g, { players: 4, measured: measuredDurations(store.list('plays')), isNew: true });
  const src = est.source === 'gemessen' ? `${DURATION_SOURCES.gemessen} (${est.count}×)` : DURATION_SOURCES[est.source];
  return `<div class="game-fact" data-real-time>${icon('clock')}<span class="small muted">Wirklich</span><strong>${esc(aboutText(est.play))}</strong>
    <span class="small muted">${esc(src)} · Erklären ${esc(aboutText(est.explain))}</span></div>`;
}

// Gewählter Reiter der Einsatzkarte (Pädagogisch / Politisch) für das offene Spiel. Sonst gilt die Perspektive.
let cardTab = null;
let cardTabMode = null;
let cardTabGame = null;

function renderDetail(root, store, id, navigate) {
  const g = store.get('games', id);
  lastViewed = id;
  polMode = store.settings.perspektive === 'pol';
  // Nach dem Umschalten der Perspektive zeigt der Reiter wieder die passende Karte.
  // Ein anderes Spiel startet ebenfalls mit der Karte der Perspektive.
  if (cardTabMode !== polMode || cardTabGame !== id) { cardTab = null; cardTabMode = polMode; cardTabGame = id; }
  stats = playStats(store.list('plays'));
  if (!g) {
    root.innerHTML = `<a class="back" href="${href('games')}">${icon('chevron-left')}Alle Spiele</a>
      ${emptyStateHTML({ iconName: 'dice', title: 'Spiel nicht gefunden', text: 'Vielleicht wurde es gelöscht.' })}`;
    return;
  }
  const fact = (ic, label, value) => (value ? `<div class="game-fact">${icon(ic)}<span class="small muted">${esc(label)}</span><strong>${esc(value)}</strong></div>` : '');
  const conf = g.recognition?.confidence;
  // Blättern in der Reihenfolge der Kartei (Filter und Sortierung). Fällt das Spiel aus dem Filter, alle Spiele.
  let order = orderedGames(store.list('games')).map((x) => x.id);
  if (!order.includes(id)) order = sortResults(store.list('games').map((game) => ({ game })), getSort() === 'passung' ? DEFAULT_SORT : getSort()).map((r) => r.game.id);
  const pos = order.indexOf(id);
  const prevId = pos > 0 ? order[pos - 1] : null;
  const nextId = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : null;
  const pager = order.length > 1 ? `<nav class="game-pager" aria-label="Durch die Spiele blättern">
      <a class="btn btn-icon btn-ghost" ${prevId ? `href="${href('games/' + prevId)}"` : 'aria-disabled="true"'} data-pager="prev" aria-label="Vorheriges Spiel">${icon('chevron-left')}</a>
      <span class="small muted" data-pager-pos>${pos + 1} von ${order.length}</span>
      <a class="btn btn-icon btn-ghost" ${nextId ? `href="${href('games/' + nextId)}"` : 'aria-disabled="true"'} data-pager="next" aria-label="Nächstes Spiel">${icon('chevron-right')}</a>
    </nav>` : '';
  root.innerHTML = `
    <div class="detail-top"><a class="back" href="${href('games')}">${icon('chevron-left')}Alle Spiele</a>${pager}</div>
    <div class="game-detail">
      <div class="game-cover-col">
        ${coverHTML(g, 'cover-large')}
        <div class="btn-row">${PHOTO_INPUT(g.cover ? 'Foto ersetzen' : 'Foto hinzufügen', 'btn-ghost', false)}
          ${g.cover ? `<button type="button" class="btn btn-ghost" data-g="recrop">${icon('edit')}<span>Zuschnitt anpassen</span></button>` : ''}</div>
      </div>
      <div class="game-main">
        <header class="page-head">
          <div class="page-head-text">
            <p class="eyebrow">${esc([categoryLabel(g.category), g.publisher, g.year].filter(Boolean).join(' · ') || 'Spiel')}</p>
            <h1>${esc(g.title)}</h1>
          </div>
          <div class="page-actions">
            <button type="button" class="btn btn-ghost" data-g="edit">${icon('edit')}<span>Bearbeiten</span></button>
            <button type="button" class="btn btn-icon btn-ghost" data-g="delete" aria-label="Spiel löschen">${icon('trash')}</button>
          </div>
        </header>
        <div class="game-facts-grid">
          ${fact('users', 'Personen', playersText(g).replace(/ Personen?$/, ''))}
          ${fact('users', 'Am besten mit', g.playersBest)}
          ${fact('clock', 'Dauer', durationText(g))}
          ${realFactHTML(store, g)}
          ${fact('flag', 'Alter', ageText(g))}
          ${g.weight ? fact('compass', 'Komplexität', `${String(g.weight).replace('.', ',')} von 5`) : ''}
        </div>
        ${useHTML(store, g)}
        ${isBusy(g) ? `<section class="panel recog-hint" aria-live="polite">
          <p><span class="spinner" aria-hidden="true"></span><span>${status(g) === 'running' ? 'Claude erkennt das Spiel gerade und sucht auf BoardGameGeek …' : 'Wartet auf die Erkennung.'}</span></p>
        </section>` : !isRecognized(g) || (conf === 'niedrig' && !g.check) ? `<section class="panel recog-hint">
          <p>${icon('info')}<span>${status(g) === 'error' ? `Die Erkennung hat nicht geklappt: ${esc(g.recognition?.error || '')}` : isRecognized(g) ? 'Claude war sich bei diesem Spiel unsicher. Bitte die Angaben prüfen.' : 'Dieses Spiel ist noch nicht erkannt.'}</span></p>
          <div class="btn-row"><button type="button" class="btn btn-primary" data-g="recognize">${icon('sparkle')}<span>${status(g) === 'error' ? 'Erneut versuchen' : 'Mit Claude erkennen'}</span></button></div>
        </section>` : ''}
        ${checkHintHTML(g)}
        ${bggHintHTML(g)}
        <section class="panel game-labels" aria-label="Meine Labels">
          <p class="finder-label">${icon('tag')} Meine Labels</p>
          <div class="chips wrap" role="group" aria-label="Labels setzen">
            ${LABELS.map((l) => `<button type="button" class="chip" data-g="label" data-id="${esc(l.id)}" aria-pressed="${(g.labels || []).includes(l.id)}">${l.id === 'favorit' ? icon('star') : ''}${esc(l.label)}</button>`).join('')}
          </div>
        </section>
        ${g.description ? `<section class="panel"><h2>Worum geht es?</h2><p class="game-text">${esc(g.description)}</p></section>` : ''}
        ${anleitungHTML(g)}
        ${cardWrapHTML(g, cardTab || (polMode ? 'pol' : 'paed'), einsatzHTML(g) + variantsHTML(g), politikHTML(g) + interventionsHTML(g))}
        ${barriersHTML(g)}
        ${(g.mechanics || []).length || (g.tags || []).length ? `<section class="panel"><h2>Mechanik</h2>
          <div class="game-badges">${chipsList(g.mechanics || [], mechanicLabel)}${(g.tags || []).map((t) => `<span class="badge badge-tag">${esc(t)}</span>`).join('')}</div>
        </section>` : ''}
        ${expansionsHTML(g)}
        ${videoHTML(g)}
        ${g.notes ? `<section class="panel"><h2>Eigene Notizen</h2><p class="game-text">${esc(g.notes)}</p></section>` : ''}
        ${g.bggUrl || (g.sources || []).length ? `<section class="panel"><h2>Quellen</h2><ul class="source-list">
          ${g.bggUrl ? `<li><a href="${esc(g.bggUrl)}" target="_blank" rel="noopener noreferrer">${icon('links')}<span>BoardGameGeek</span></a></li>` : ''}
          ${(g.sources || []).filter((u) => u !== g.bggUrl && /^https:\/\//.test(u)).map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon('links')}<span>${esc(hostOf(u))}</span></a></li>`).join('')}
        </ul></section>` : ''}
        ${isRecognized(g) && !isBusy(g) ? `<p class="small muted recog-again"><button type="button" class="btn btn-quiet btn-small" data-g="recognize">${icon('sparkle')}<span>Erneut mit Claude erkennen</span></button></p>` : ''}
      </div>
    </div>`;
  hydrateCovers(root);
  resumeRecognition(store);
  bindVariants(root);
  bindCardTabs(root, (id) => { cardTab = id; });
  keepFolds(root, g.id);

  // Wischen nach links = nächstes Spiel, nach rechts = vorheriges (wie beim Blättern in Fotos).
  let touch = null;
  root.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    touch = e.touches.length === 1 && !e.target.closest('input, textarea, select, dialog, .recog-thumbs, [data-no-swipe]')
      ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }, { passive: true });
  root.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    const quick = Date.now() - touch.at < 800;
    touch = null;
    if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const target = dx < 0 ? nextId : prevId;
    if (!target) return;
    root.querySelector('.game-detail')?.classList.add(dx < 0 ? 'swipe-next' : 'swipe-prev');
    setTimeout(() => navigate('games/' + target), 120);
  }, { passive: true });
  const del = async () => {
    const ok = await confirmDialog({ title: 'Spiel löschen?', message: `„${g.title}“ wird mit Foto aus der Kartei entfernt.`, confirmLabel: 'Löschen', danger: true });
    if (!ok) return;
    navigate('games');
    await removeGame(store, g);
    toast('Spiel gelöscht');
  };
  root.addEventListener('change', async (e) => {
    if (e.target.dataset?.g === 'photos' && e.target.files?.[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      try { if (await replaceCover(store, g, file)) toast('Titelbild gespeichert'); } catch (err) { toast(err.message, 'danger'); }
    }
  });
  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-g]');
    if (!el) return;
    const a = el.dataset.g;
    if (a === 'loan') openLoanDialog(store, store.get('games', g.id));
    if (a === 'loan-back') await openReturnDialog(store, store.get('games', g.id));
    if (a === 'einsatz-print') printEinsatz(store.get('games', g.id));
    if (a === 'einsatz-edit') { if (await openEinsatzForm(store, store.get('games', g.id))) toast('Einsatzkarte gespeichert'); }
    if (a === 'einsatz-make') await openEinsatzBatchDialog(store, [g.id]);
    if (a === 'politik-make') await openPolitikBatchDialog(store, [g.id]);
    if (a === 'anleitung-make') await openAnleitungBatchDialog(store, [g.id]);
    if (a === 'anleitung-print') {
      try { if (await anleitungPdf(store.get('games', g.id)) === 'download') toast('PDF gespeichert'); } catch (err) { toast(`PDF ging nicht: ${err.message}`, 'danger'); }
    }
    if (a === 'anleitung-edit') { if (await openAnleitungForm(store, store.get('games', g.id))) toast('Kurzanleitung gespeichert'); }
    if (a === 'politik-edit') { if (await openPolitikForm(store, store.get('games', g.id))) toast('Politische Einsatzkarte gespeichert'); }
    if (a === 'politik-print') printPolitik(store.get('games', g.id));
    if (a === 'played') await playedToday(store, store.get('games', g.id));
    if (a === 'play-open') openPlayedDialog(store, el.dataset.id);
    if (a === 'edit') {
      const res = await openGameForm(store, store.get('games', g.id));
      if (res === 'delete') await del();
      else if (res) {
        if (store.get('games', g.id)?.check) await store.update('games', g.id, { check: false });
        toast('Gespeichert');
      }
    }
    if (a === 'delete') await del();
    if (a === 'check-ok') { await store.update('games', g.id, { check: false }); toast('Als geprüft markiert'); }
    if (a === 'exp-open') openExpansionsDialog(store, g.id);
    if (a === 'label') {
      const cur = store.get('games', g.id);
      const list = [...(cur.labels || [])];
      const i = list.indexOf(el.dataset.id);
      if (i >= 0) list.splice(i, 1); else list.push(el.dataset.id);
      await store.update('games', g.id, { labels: LABELS.map((l) => l.id).filter((id) => list.includes(id)) });
    }
    if (a === 'recognize') await recognize(store, [store.get('games', g.id)]);
    if (a === 'bgg') {
      if (await enqueueBgg(store, [store.get('games', g.id)], { force: true })) toast('Wird mit BoardGameGeek abgeglichen');
      else toast('Erst einen Titel eintragen', 'danger');
    }
    if (a === 'recrop') {
      try { if (await recropCover(store, store.get('games', g.id))) toast('Titelbild gespeichert'); } catch (err) { toast(err.message, 'danger'); }
    }
  });
}

/** Hinweis „Bitte prüfen“ (unsicherer Treffer vom Regalfoto). */
function checkHintHTML(g) {
  if (!g.check) return '';
  const seen = g.shelf?.seen ? ` Auf dem Schachtelrücken stand: „${g.shelf.seen}“.` : '';
  return `<section class="panel recog-hint check-hint" data-check-hint>
    <p>${icon('info')}<span>Vom Regalfoto übernommen, aber nicht ganz sicher erkannt.${esc(seen)} Stimmt das Spiel?</span></p>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" data-g="check-ok">${icon('check')}<span>Passt</span></button>
      <button type="button" class="btn btn-ghost" data-g="edit">${icon('edit')}<span>Korrigieren</span></button>
      <button type="button" class="btn btn-ghost" data-g="delete">${icon('trash')}<span>Nicht meins, löschen</span></button>
    </div></section>`;
}

/** Hinweis zum BGG-Abgleich in der Detailansicht. */
function bggHintHTML(g) {
  if (!hasBggToken() || isBusy(g) || !g.title || g.title === 'Neues Spiel') return '';
  const st = bggStatus(g);
  if (isBggBusy(g)) {
    return `<section class="panel recog-hint" aria-live="polite" data-bgg-hint>
      <p><span class="spinner" aria-hidden="true"></span><span>Daten werden von BoardGameGeek geholt …</span></p></section>`;
  }
  if (st === 'error' || st === 'notfound') {
    const msg = st === 'error' ? `Der Abgleich mit BoardGameGeek hat nicht geklappt: ${g.bgg?.error || ''}`
      : `„${g.title}“ wurde bei BoardGameGeek nicht gefunden. Oft hilft der englische Originaltitel (unter „Bearbeiten“).`;
    return `<section class="panel recog-hint" data-bgg-hint><p>${icon('info')}<span>${esc(msg)}</span></p>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-g="bgg">${icon('rotate')}<span>Erneut abgleichen</span></button></div></section>`;
  }
  if (st !== 'done') {
    return `<p class="small muted recog-again" data-bgg-hint><button type="button" class="btn btn-quiet btn-small" data-g="bgg">${icon('links')}<span>Mit BoardGameGeek abgleichen</span></button></p>`;
  }
  return '';
}

// Erweiterungen: im Spiel nur eine kurze Zusammenfassung, die ganze Liste im Pop-up.
function expansionsHTML(g) {
  if (!g.title || g.title === 'Neues Spiel') return '';
  const list = sortExpansions(g.expansions || []);
  const owned = list.filter((x) => x.owned);
  const shownOwned = owned.slice(0, 6);
  return `<section class="panel game-expansions" aria-label="Erweiterungen">
    <div class="panel-head"><h2>Erweiterungen</h2>${list.length ? `<span class="badge ${owned.length ? 'is-hit' : 'badge-open'}" data-exp-count>${owned.length} von ${list.length} vorhanden</span>` : ''}</div>
    ${owned.length ? `<div class="game-badges exp-owned">${shownOwned.map((x) => `<span class="badge badge-tag">${icon('check')}${esc(x.name)}</span>`).join('')}${owned.length > shownOwned.length ? `<span class="badge badge-tag">+ ${owned.length - shownOwned.length} weitere</span>` : ''}</div>` : ''}
    ${list.length ? '' : `<p class="muted small">Noch keine Erweiterungen bekannt. ${hasBggToken() ? 'Ein Abgleich mit BoardGameGeek holt die Liste.' : 'Für alle Spiele auf einmal: in der Kartei „Erweiterungen für alle Spiele ergänzen“.'}</p>`}
    <div class="btn-row"><button type="button" class="btn btn-ghost" data-g="exp-open">${icon('list')}<span>${list.length ? `Alle ${list.length} anzeigen und abhaken` : 'Erweiterung von Hand eintragen'}</span></button></div>
  </section>`;
}

/** Pop-up mit der ganzen Liste: abhaken, was vorhanden ist, fehlende ergänzen. Änderungen werden sofort gespeichert. */
function openExpansionsDialog(store, id) {
  const g0 = store.get('games', id);
  const dlg = openDialog({ title: 'Erweiterungen', subtitle: g0.title, className: 'sheet-expansions', bodyHTML: '<div data-exp-body></div>' });
  const body = dlg.querySelector('[data-exp-body]');
  const item = (x) => `<li class="exp-item">
      <button type="button" class="check-row" data-x="own" data-key="${esc(x.key)}" aria-pressed="${!!x.owned}">
        <span class="check-box" aria-hidden="true">${x.owned ? icon('check') : ''}</span>
        <span class="exp-name">${esc(x.name)}${x.year ? ` <span class="muted small">(${esc(x.year)})</span>` : ''}</span>
      </button>
      ${x.source === 'hand' ? `<button type="button" class="btn btn-icon btn-quiet" data-x="del" data-key="${esc(x.key)}" aria-label="${esc(x.name)} entfernen">${icon('x')}</button>` : ''}
    </li>`;
  const draw = () => {
    const g = store.get('games', id);
    if (!g) { dlg.close(); return; }
    const list = sortExpansions(g.expansions || []);
    const owned = list.filter((x) => x.owned).length;
    body.innerHTML = `
      ${list.length ? `<p class="exp-summary"><span class="badge ${owned ? 'is-hit' : 'badge-open'}" data-exp-dlg-count>${owned} von ${list.length} vorhanden</span> <span class="hint small">Antippen, was du besitzt.</span></p>
        <ul class="exp-list">${list.map(item).join('')}</ul>` : '<p class="muted small">Noch keine Erweiterungen bekannt.</p>'}
      <form class="exp-add" data-x-form="add">
        <label class="visually-hidden" for="exp-name">Erweiterung von Hand ergänzen</label>
        <input id="exp-name" name="name" type="text" maxlength="140" placeholder="Fehlt eine? Name eintragen" autocomplete="off">
        <button type="submit" class="btn btn-ghost">${icon('plus')}<span>Ergänzen</span></button>
      </form>`;
  };
  draw();
  // Fußleiste außerhalb des Scrollbereichs, damit „Fertig“ immer sichtbar bleibt.
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot">
      ${hasBggToken() ? `<button type="button" class="btn btn-quiet" data-x="bgg">${icon('rotate')}<span>Von BoardGameGeek aktualisieren</span></button>` : ''}
      <span class="spacer"></span>
      <button type="button" class="btn btn-primary" data-close>Fertig</button>
    </footer>`);
  const save = (expansions) => store.update('games', id, { expansions });
  dlg.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-x]');
    if (!el) return;
    const cur = store.get('games', id);
    if (el.dataset.x === 'own') {
      await save((cur.expansions || []).map((x) => (x.key === el.dataset.key ? { ...x, owned: !x.owned } : x)));
      draw();
      dlg.querySelector(`[data-x="own"][data-key="${CSS.escape(el.dataset.key)}"]`)?.focus();
    }
    if (el.dataset.x === 'del') {
      await save((cur.expansions || []).filter((x) => x.key !== el.dataset.key));
      draw();
    }
    if (el.dataset.x === 'bgg') {
      if (await enqueueBgg(store, [cur], { force: true })) toast('Wird mit BoardGameGeek abgeglichen – deine Häkchen bleiben');
      dlg.close();
    }
  });
  dlg.addEventListener('submit', async (e) => {
    if (e.target.dataset.xForm !== 'add') return;
    e.preventDefault();
    const name = String(new FormData(e.target).get('name') || '').trim();
    if (!name) return;
    const cur = store.get('games', id);
    const expansions = mergeExpansions(cur.expansions, [{ name }], 'hand');
    const added = expansions.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (added && (cur.expansions || []).every((x) => x.key !== added.key)) added.owned = true; // neu eingetragen = meist vorhanden
    await save(expansions);
    draw();
    toast('Erweiterung ergänzt');
    dlg.querySelector('#exp-name')?.focus();
  });
}

/** Verleih und Spielprotokoll in der Detailansicht. */
function useHTML(store, g) {
  const sum = playSummary(store, g.id);
  const recent = store.list('plays').filter((p) => p.gameId === g.id).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);
  const loan = g.loan;
  return `<div class="game-use">
    <section class="panel game-loan ${loan ? 'is-loaned' : ''}" aria-label="Verleih">
      ${loan
        ? `<p class="loan-line"><span class="badge badge-loan">${icon('send')}Verliehen</span> <strong>an ${esc(loan.name)}</strong></p>
          <p class="small muted" data-loan-info>seit ${esc(shortDate(loan.since))} · ${esc(agoText(daysSince(loan.since)))}${loan.until ? ` · zurück bis ${esc(shortDate(loan.until))}` : loan.remindDays ? ` · Erinnerung nach ${Math.round(loan.remindDays / 7)} Wochen` : ''}${loan.viaLink ? ' · über den Verleih-Link' : ''}</p>
          <div class="btn-row"><button type="button" class="btn btn-primary" data-g="loan-back">${icon('check')}<span>Ist zurück</span></button>
            <button type="button" class="btn btn-ghost" data-g="loan">${icon('edit')}<span>Ändern</span></button></div>`
        : `<div class="loan-line"><span class="small muted">In deiner Sammlung</span>
          <button type="button" class="btn btn-ghost" data-g="loan">${icon('send')}<span>Verleihen</span></button></div>`}
    </section>
    <section class="panel game-played" aria-label="Gespielt">
      <h2>Gespielt</h2>
      <p class="small" data-play-summary>${esc(sum.text)}</p>
      <button type="button" class="btn btn-gold btn-big" data-g="played">${icon('dice')}<span>Heute gespielt</span></button>
      ${recent.length ? `<ul class="play-list">${recent.map((p) => `<li><button type="button" class="play-item" data-g="play-open" data-id="${esc(p.id)}">
        <span>${esc(shortDate(p.date))}</span><span class="muted">${esc([...(p.people || []).map((id) => personName(store, id)), ...(p.names || [])].filter(Boolean).join(', ') || '–')}</span>
        ${p.winner ? `<span class="badge badge-tag">${icon('star')}${esc(p.winner)}</span>` : ''}</button></li>`).join('')}</ul>` : ''}
    </section>
  </div>`;
}

/** Erklärvideo: vorgeschlagenes Video (aus Claudes Antwort oder von Hand) und immer die YouTube-Suche. */
function videoHTML(g) {
  if (!g.title || g.title === 'Neues Spiel') return '';
  const search = `<a class="btn ${g.videoUrl ? 'btn-quiet' : 'btn-ghost'}" href="${esc(videoSearchUrl(g))}" target="_blank" rel="noopener noreferrer" data-video-search>${icon('search')}<span>${g.videoUrl ? 'Andere Erklärvideos suchen' : 'Deutsches Erklärvideo auf YouTube suchen'}</span></a>`;
  return `<section class="panel game-video"><h2>${icon('play')} Erklärvideo</h2>
    ${g.videoUrl ? `<p><a class="btn btn-primary" href="${esc(g.videoUrl)}" target="_blank" rel="noopener noreferrer" data-video>${icon('play')}<span>Erklärvideo ansehen${g.videoChannel ? ` · ${esc(g.videoChannel)}` : ''}</span></a></p>` : ''}
    <div class="btn-row">${search}</div>
    <p class="hint small">${g.videoUrl ? 'Vorschlag aus der Erkennung. Eine andere Adresse trägst du unter „Bearbeiten“ ein.' : 'Ein gefundenes Video kannst du unter „Bearbeiten“ eintragen. Bei der Erkennung schlägt Claude meist schon eines vor.'}</p>
  </section>`;
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

export default {
  id: 'games',
  title: 'Spiele',
  icon: 'dice',
  group: 'work',
  primary: true,
  status: 'ready',
  render(root, { store, params, navigate, from }) {
    if (params[0]) renderDetail(root, store, params[0], navigate);
    else renderList(root, store, from);
  },

  /** Liste: nur Ergebnisse, Filter und Statusleiste neu zeichnen (Suchfeld behält Fokus). */
  update(root, { store, params }, change) {
    if (params[0] || !root.__refresh || change.col !== 'games') return false;
    if ((store.count('games') > 0) !== (root.__count > 0)) return false;
    root.__refresh();
    return true;
  },
};
