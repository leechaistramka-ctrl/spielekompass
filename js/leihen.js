/**
 * Spielekompass: Seite für Gäste (leihen.html).
 *
 * Wer den Verleih-Link bekommt, sieht hier eine Momentaufnahme der Kartei: durchsuchen, filtern,
 * „frei“ oder „verliehen“. „Ausleihe anfragen“ erzeugt eine fertige Nachricht, die der Gast per
 * WhatsApp, SMS, E-Mail oder Teilen-Menü an die Besitzerin bzw. den Besitzer schickt.
 * Es gibt keinen Server: Die Kartei steckt im „#“-Teil des Links, der nie an den Webhoster geht.
 * Auf dem Gerät des Gastes wird nur gespeichert, was er selbst eintippt (Name) und welche Spiele im Ausleihkorb liegen, damit er ihn
 * beim nächsten Mal nicht erneut eingeben muss.
 */
import { icon } from './core/icons.js';
import { esc, plural, todayISO, addDaysISO, formatDate } from './core/utils.js';
import { openDialog, openFormDialog, toast, emptyStateHTML } from './core/ui.js';
import {
  CATEGORIES, COMPETENCES, TIME_STEPS, categoryLabel, mechanicLabel, competenceLabel,
  playersText, durationText, ageText, timeLabel, emptyFilter, filterActive, filterGames, videoSearchUrl, BARRIERS, barrierFits,
} from './components/game-data.js';
import { einsatzHTML, variantsHTML, barriersHTML, bindVariants } from './components/einsatz-ui.js';
import { anleitungHTML, anleitungPdf } from './components/anleitung-ui.js';
import {
  EIGNUNG, DIMENSIONEN, THEMEN, KONTROVERS, SETTINGS as POL_SETTINGS, emptyPolFilter, polFilterCount, filterPol, polChecked, polSuitable,
  stepTimes, unitMeta, dimLabel, themaLabel,
} from './components/politik-data.js';
import {
  perspectiveSwitchHTML, applyPerspectiveClass, polBadgesHTML, politikHTML, interventionsHTML, cardWrapHTML, bindCardTabs, SCALE_ICON,
} from './components/politik-ui.js';
import { readShareLink, karteiFromData, encodeAnfrage, anfrageLink, anfrageText, kontaktArt, telDigits } from './components/verleih.js';
import { parseShortHash, loadShort, loadCover } from './components/verleih-github.js';

const ME_KEY = 'leeway-spielekompass-gast';
const $view = document.getElementById('view');

let kartei = null;
let games = [];
let filter = { ...emptyFilter(), frei: false };
let polFilter = emptyPolFilter();

// Perspektive „Politische Bildung“: nur, wenn die Kartei politische Einordnungen oder Einheiten enthält. Merkt sich das Gerät des Gastes.
const PERSP_KEY = 'leeway-spielekompass-gast-perspektive';
let pol = (() => { try { return localStorage.getItem(PERSP_KEY) === 'pol'; } catch { return false; } })();
const hasPol = () => games.some(polChecked) || (kartei?.units || []).length > 0;
const isPol = () => pol && hasPol();
/** Spiele in der aktuellen Sicht, gefiltert: [{ game, hits, ideal }]. */
const results = () => {
  const base = filterGames(games, filter).filter((r) => !filter.frei || r.game.status === 'frei');
  return isPol() ? filterPol(base, polFilter) : base;
};

// Filter ein- und ausklappen. Eingeklappt ist Standard: Viele scrollen einfach durch.
const FOLD_KEY = 'leeway-spielekompass-gast-filter';
let folded = (() => { try { return localStorage.getItem(FOLD_KEY) !== 'offen'; } catch { return true; } })();
/** Zahl der gesetzten Filter (ohne Suche) für die Beschriftung des Knopfs. */
const activeCount = () => [filter.players != null, filter.age != null, filter.time != null, filter.frei].filter(Boolean).length
  + (isPol() ? polFilterCount(polFilter) : filter.competences.length + filter.categories.length + filter.barriers.length);
const foldLabel = () => {
  const n = activeCount();
  return `${folded ? 'Filter zeigen' : 'Filter ausblenden'}${n ? ` (${n} aktiv)` : ''}`;
};

// Ausleihkorb: gemerkte Spiele, je Kartei auf dem Gerät des Gastes (nur Kennungen).
const KORB_KEY = 'leeway-spielekompass-gast-korb';
let korbId = '';
let shortLink = null; // geöffneter kurzer Link (für die verschlüsselten Cover)
let korb = [];
const loadKorb = () => {
  try { const all = JSON.parse(localStorage.getItem(KORB_KEY) || '{}'); return Array.isArray(all[korbId]) ? all[korbId] : []; } catch { return []; }
};
const saveKorb = () => {
  try {
    const all = JSON.parse(localStorage.getItem(KORB_KEY) || '{}');
    if (korb.length) all[korbId] = korb; else delete all[korbId];
    localStorage.setItem(KORB_KEY, JSON.stringify(all));
  } catch { /* privater Modus */ }
};
const inKorb = (id) => korb.includes(id);
const korbGames = () => korb.map((id) => games.find((g) => g.id === id)).filter(Boolean);
function toggleKorb(id) {
  korb = inKorb(id) ? korb.filter((x) => x !== id) : [...korb, id];
  saveKorb();
  syncKorb();
}
const korbBtn = (g, cls = '') => `<button type="button" class="korb-toggle ${cls}" data-korb="${esc(g.id)}" aria-pressed="${inKorb(g.id)}" aria-label="${esc(g.title)} ${inKorb(g.id) ? 'aus dem Ausleihkorb nehmen' : 'in den Ausleihkorb legen'}">${icon(inKorb(g.id) ? 'check' : 'plus')}<span>${inKorb(g.id) ? 'Im Korb' : 'Merken'}</span></button>`;
const korbBarHTML = () => (korb.length ? `<div class="korb-bar" role="region" aria-label="Ausleihkorb">
    <span>${icon('list')} <strong data-korb-count>${esc(plural(korbGames().length, 'Spiel', 'Spiele'))}</strong> im Ausleihkorb</span>
    <button type="button" class="btn btn-primary" data-korb-open>${icon('send')}<span>Ansehen und anfragen</span></button>
  </div>` : '');
/** Knöpfe und Leiste nach einer Änderung am Korb auffrischen (ohne die Liste neu zu zeichnen). */
function syncKorb() {
  document.querySelectorAll('[data-korb]').forEach((b) => {
    const g = games.find((x) => x.id === b.dataset.korb);
    if (g) b.outerHTML = korbBtn(g, b.classList.contains('is-big') ? 'is-big' : '');
  });
  const bar = $view.querySelector('[data-korb-bar]');
  if (bar) bar.innerHTML = korbBarHTML();
  document.body.classList.toggle('has-korb', korb.length > 0);
  window.__leihen.korb = [...korb];
}

const getMe = () => { try { return JSON.parse(localStorage.getItem(ME_KEY) || '{}'); } catch { return {}; } };
const setMe = (me) => { try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* privater Modus */ } };

// ---------------------------------------------------------------- Anzeige
const shortDate = (iso) => formatDate(iso, { day: 'numeric', month: 'short' });

function statusBadge(g) {
  if (g.status === 'verliehen') return `<span class="badge badge-loan">${icon('send')}verliehen${g.bis ? ` bis ${esc(shortDate(g.bis))}` : ''}</span>`;
  if (g.angefragt) return `<span class="badge due-warn">${icon('clock')}von dir angefragt</span>`;
  return `<span class="badge badge-free">${icon('check')}frei</span>`;
}

function coverOf(g, cls = '') {
  // Bild direkt von BoardGameGeek; lädt erst, wenn die Karte in Sichtweite kommt. Ohne Bild: Anfangsbuchstaben.
  return `<div class="cover ${cls}">
    <span class="cover-initials" aria-hidden="true">${esc(String(g.title || '?').replace(/^(die|der|das|the)\s+/i, '').slice(0, 2).toUpperCase())}</span>
    ${g.cover && shortLink ? `<img alt="" decoding="async" data-remote data-cover="${esc(g.cover)}">`
    : g.image ? `<img alt="" src="${esc(g.image)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-remote>` : ''}
  </div>`;
}

function cardHTML({ game: g, hits, ideal }) {
  const facts = [playersText(g), durationText(g), ageText(g)].filter(Boolean);
  return `<div class="guest-card-wrap">${korbBtn(g)}<button type="button" class="game-card guest-card" data-open="${esc(g.id)}">
    ${coverOf(g)}
    <div class="game-card-body">
      <h3 class="game-title">${esc(g.title)}</h3>
      ${facts.length ? `<p class="game-facts">${facts.map(esc).join(' · ')}</p>` : ''}
      ${g.description || g.pedagogy ? `<p class="guest-teaser small">${esc(g.description || g.pedagogy)}</p>` : ''}
      <div class="game-badges">
        ${statusBadge(g)}
        ${isPol() ? polBadgesHTML(g.politik) : g.category ? `<span class="badge cat-${esc(g.category)}">${esc(categoryLabel(g.category))}</span>` : ''}
        ${!isPol() && filter.competences.length ? `<span class="badge is-hit">${icon('check')}${hits} von ${filter.competences.length} Zielen</span>` : ''}
        ${ideal ? '<span class="badge is-hit">ideale Gruppengröße</span>' : ''}
      </div>
    </div>
  </button></div>`;
}

const chip = (kind, id, label, on) =>
  `<button type="button" class="chip" data-t="${kind}" data-id="${esc(id)}" aria-pressed="${on}">${esc(label)}</button>`;

const stepper = (key, label, value, unit, min, max) => `<div class="stepper" role="group" aria-label="${esc(label)}">
  <span class="stepper-label">${esc(label)}</span>
  <div class="stepper-ctl">
    <button type="button" class="btn btn-icon btn-ghost" data-step="${key}" data-d="-1" data-min="${min}" data-max="${max}" aria-label="${esc(label)} verringern">−</button>
    <output class="stepper-value ${value == null ? 'is-any' : ''}">${value == null ? 'egal' : `${value}${unit}`}</output>
    <button type="button" class="btn btn-icon btn-ghost" data-step="${key}" data-d="1" data-min="${min}" data-max="${max}" aria-label="${esc(label)} erhöhen">+</button>
  </div>
</div>`;

/** Filter der politischen Perspektive für Gäste. */
function polControlsHTML() {
  const fit = games.filter(polSuitable);
  const has = (key, id) => fit.some((g) => (key === 'eignung' || key === 'kontrovers' ? g.politik[key] === id : (g.politik[key] || []).includes(id)));
  const block = (key, label, ic, list, long = false) => {
    const items = list.filter((x) => has(key, x.id));
    return items.length ? `<div class="finder-block"><p class="finder-label">${ic} ${esc(label)}</p>
      <div class="chips wrap" role="group" aria-label="${esc(label)}">${items.map((x) => `<button type="button" class="chip" data-t="pol" data-kind="${key}" data-id="${esc(x.id)}" aria-pressed="${polFilter[key].includes(x.id)}">${esc(long ? x.long : x.label)}</button>`).join('')}</div></div>` : '';
  };
  return `
    ${block('eignung', 'Eignung', icon('check'), EIGNUNG.filter((e) => e.id !== 'nicht'))}
    ${block('dimensionen', 'Dimension', SCALE_ICON, DIMENSIONEN, true)}
    ${block('themen', 'Thema', icon('compass'), THEMEN)}
    ${block('kontrovers', 'Kontroverspotenzial', icon('bell'), KONTROVERS)}
    ${block('settings', 'Setting', icon('clock'), POL_SETTINGS)}
    <div class="finder-row">
      ${stepper('players', 'Gruppengröße', filter.players, '', 1, 30)}
      ${stepper('age', 'Jüngste Person', filter.age, ' J.', 2, 99)}
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('send')} Verfügbarkeit</p>
      <div class="chips"><button type="button" class="chip" data-t="frei" aria-pressed="${filter.frei}">Nur freie Spiele</button></div>
    </div>`;
}

function controlsHTML() {
  if (isPol()) return polControlsHTML();
  const used = (key) => new Set(games.flatMap((g) => (key === 'category' ? [g.category] : g[key] || [])));
  const cats = used('category');
  const comps = used('competences');
  return `
    <div class="finder-row">
      ${stepper('players', 'Gruppengröße', filter.players, '', 1, 30)}
      ${stepper('age', 'Jüngste Person', filter.age, ' J.', 2, 99)}
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('send')} Verfügbarkeit</p>
      <div class="chips"><button type="button" class="chip" data-t="frei" aria-pressed="${filter.frei}">Nur freie Spiele</button></div>
    </div>
    <div class="finder-block">
      <p class="finder-label">${icon('clock')} Verfügbare Zeit</p>
      <div class="chips" role="group" aria-label="Verfügbare Zeit">
        <button type="button" class="chip" data-t="time" data-id="" aria-pressed="${filter.time == null}">egal</button>
        ${TIME_STEPS.map((t) => `<button type="button" class="chip" data-t="time" data-id="${t}" aria-pressed="${filter.time === t}">${esc(timeLabel(t))}</button>`).join('')}
      </div>
    </div>
    ${comps.size ? `<div class="finder-block">
      <p class="finder-label">${icon('compass')} Woran möchtest du arbeiten?</p>
      <div class="chips wrap" role="group" aria-label="Kompetenzen">
        ${COMPETENCES.filter((c) => comps.has(c.id)).map((c) => chip('competences', c.id, c.label, filter.competences.includes(c.id))).join('')}
      </div>
    </div>` : ''}
    ${games.some((g) => Object.keys(g.einsatz?.barriere || {}).length) ? `<div class="finder-block">
      <p class="finder-label">${icon('shield')} Barrierefreiheit</p>
      <div class="chips wrap" role="group" aria-label="Barrierefreiheit">
        ${BARRIERS.filter((b) => games.some((g) => barrierFits(g, b.id))).map((b) => chip('barriers', b.id, b.filter, filter.barriers.includes(b.id))).join('')}
      </div>
    </div>` : ''}
    ${cats.size ? `<div class="finder-block">
      <p class="finder-label">${icon('dice')} Spielart</p>
      <div class="chips" role="group" aria-label="Spielart">
        ${CATEGORIES.filter((c) => cats.has(c.id)).map((c) => chip('categories', c.id, c.label, filter.categories.includes(c.id))).join('')}
      </div>
    </div>` : ''}`;
}

function resultsHTML() {
  const list = results();
  const active = filterActive(filter) || filter.frei || (isPol() && polFilterCount(polFilter) > 0);
  const total = isPol() ? games.filter(polSuitable).length : games.length;
  const head = `<div class="results-head">
    <h2>${active ? esc(plural(list.length, 'passendes Spiel', 'passende Spiele')) : esc(plural(total, 'Spiel', 'Spiele'))}</h2>
    ${active ? `<button type="button" class="btn btn-quiet btn-small" data-reset>${icon('x')}<span>Filter zurücksetzen</span></button>` : ''}
  </div>`;
  if (!list.length) {
    return head + emptyStateHTML({ iconName: 'search', title: 'Kein Spiel passt zu allen Wünschen', text: 'Lockere einen Filter, z. B. die Zeit oder die Gruppengröße.' });
  }
  return `${head}<div class="game-grid">${list.map(cardHTML).join('')}</div>`;
}

/** Server, von denen Bilder kommen (für den Hinweis unten). */
const imageHosts = () => [...new Set(games.map((g) => { try { return g.image ? new URL(g.image).hostname.replace(/^cf\.geekdo-images\.com$/, 'BoardGameGeek (USA)') : ''; } catch { return ''; } }).filter(Boolean))].slice(0, 6);

/** Datenschutz-Hinweis unten: in einfachen Worten, was beim Öffnen dieser Seite passiert. */
function privacyHTML() {
  const hosts = imageHosts();
  const covers = games.some((g) => g.cover);
  const von = kartei.quelle === 'website' ? 'von dieser Website' : 'aus einem GitHub-Repo (GitHub Inc., USA)';
  const points = [
    'Diese Seite setzt keine Cookies, zählt keine Besuche und hat keine Werbung oder Tracker.',
    kartei.kurz
      ? `Die Spieleliste${covers ? ' und die Cover' : ''} kommen verschlüsselt ${esc(von)}. Lesbar werden sie erst hier in deinem Browser, mit dem Schlüssel aus dem Link. ${kartei.quelle === 'website' ? 'Der Webhoster' : 'GitHub'} sieht dabei nur unlesbare Daten, dazu wie bei jedem Seitenaufruf deine IP-Adresse und Browserangaben.`
      : 'Die Spieleliste steckt im Link selbst und wird von keinem Server geladen.',
    hosts.length
      ? `Einige Titelbilder lädt dein Browser direkt von ${esc(hosts.join(', '))}. Dabei sehen diese deine IP-Adresse und Browserangaben, aber nicht, von welcher Seite du kommst.`
      : 'An BoardGameGeek, Verlage oder andere Seiten geht beim Ansehen nichts.',
    'Erklärvideos, die YouTube-Suche und die Quellen sind nur Links: Erst wenn du einen antippst, öffnet sich die andere Seite (z. B. YouTube von Google Ireland Limited), und deren Datenschutzregeln gelten.',
    'Deinen Ausleihkorb merkt sich nur dieser Browser. Eine Anfrage verschickst du selbst als Nachricht; sie geht über keinen Server von uns.',
  ];
  return `<section class="guest-privacy" aria-label="Datenschutz"><p class="guest-privacy-title">${icon('info')} Datenschutz: Was passiert, wenn du diese Seite öffnest?</p><ul>${points.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
}

/** Einheiten der politischen Bildung (nur in dieser Perspektive). */
function unitsHTML() {
  const units = kartei.units || [];
  if (!units.length) return '';
  return `<section class="guest-units" aria-label="Einheiten"><h2>Einheiten</h2>
    <p class="small muted">Fertige Abläufe mit mehreren Spielen, Zeitplan und Debriefing.</p>
    <div class="unit-list">${units.map((u, n) => `<button type="button" class="unit-card" data-unit="${n}">
      <h3>${esc(u.title)}</h3><p class="small muted">${esc(unitMeta(u))}</p>
      <div class="game-badges">${(u.dimensionen || []).map((d) => `<span class="badge b-pol-dim">${esc(dimLabel(d))}</span>`).join('')}${(u.themen || []).map((t) => `<span class="badge">${esc(themaLabel(t))}</span>`).join('')}</div>
    </button>`).join('')}</div></section>`;
}

function render() {
  const frei = games.filter((g) => g.status === 'frei').length;
  applyPerspectiveClass(isPol());
  const shown = isPol() ? games.filter(polSuitable) : games;
  $view.innerHTML = `
    ${hasPol() ? perspectiveSwitchHTML(isPol() ? 'pol' : 'paed', { attr: 'data-persp' }) : ''}
    <header class="page-head guest-head">
      <div class="page-head-text">
        <p class="eyebrow">${isPol() ? `${SCALE_ICON} Spielekompass · Politische Bildung` : `${icon('compass')} Spielekompass · Verleih`}</p>
        <h1>${esc(kartei.titel || 'Spiele ausleihen')}</h1>
        <p class="page-intro">${isPol()
          ? `${esc(plural(shown.length, 'Spiel eignet', 'Spiele eignen'))} sich für politische Bildung, mit Debriefing-Fragen für danach. Die übrigen findest du unter „Pädagogisch“.`
          : `${esc(plural(games.length, 'Spiel', 'Spiele'))}, davon ${esc(String(frei))} frei. Tippe ein Spiel an, um alles darüber zu lesen. Mit „Merken“ legst du Spiele in den Ausleihkorb und fragst sie dann gesammelt an.`}</p>
      </div>
    </header>
    ${isPol() ? unitsHTML() : ''}
    <section class="panel finder guest-finder ${folded ? 'is-folded' : ''}" aria-label="Passende Spiele finden">
      <label class="search">${icon('search')}<input type="search" placeholder="Titel, Thema oder Begriff" value="${esc(filter.query)}" data-search aria-label="Spiele durchsuchen"></label>
      <button type="button" class="finder-toggle guest-fold" data-fold aria-expanded="${!folded}" aria-controls="guest-filter">
        <span class="fold-icon">${icon(folded ? 'chevron-right' : 'chevron-down')}</span><span data-fold-label>${esc(foldLabel())}</span>
      </button>
      <div class="guest-controls" id="guest-filter" data-controls ${folded ? 'hidden' : ''}>${controlsHTML()}</div>
    </section>
    <div data-results>${resultsHTML()}</div>
    <div data-korb-bar>${korbBarHTML()}</div>
    <div class="small muted guest-foot">
      <p>Stand der Kartei: ${esc(kartei.stand ? formatDate(kartei.stand) : '–')}. Was danach verliehen wurde, siehst du hier nicht; die Antwort auf deine Anfrage zählt.</p>
      ${privacyHTML()}
      <p>Ein Werkzeug von LEEWAY Studio.</p>
    </div>`;
}

const refresh = () => {
  $view.querySelector('[data-controls]').innerHTML = controlsHTML();
  $view.querySelector('[data-results]').innerHTML = resultsHTML();
  const l = $view.querySelector('[data-fold-label]');
  if (l) l.textContent = foldLabel();
};

// ---------------------------------------------------------------- Detail und Anfrage
/** Spiele in der Reihenfolge der aktuellen Liste (Filter und Suche), zum Blättern in der Detailansicht. */
const visibleGames = () => results().map((r) => r.game);

const fact = (ic, label, value) => (value ? `<div class="game-fact">${icon(ic)}<span class="small muted">${esc(label)}</span><strong>${esc(value)}</strong></div>` : '');
const badges = (list, label, cls = '') => list.map((x) => `<span class="badge ${cls}">${esc(label ? label(x) : x)}</span>`).join('');

/** Die ganze Info zu einem Spiel, aufgebaut wie die Detailansicht in der eigenen Kartei. */
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

function detailHTML(g) {
  return `
    <div class="guest-detail">
      ${coverOf(g, 'cover-large')}
      <div>
        <p class="eyebrow">${esc([categoryLabel(g.category), g.publisher, g.year].filter(Boolean).join(' · ') || 'Spiel')}</p>
        <p>${statusBadge(g)}</p>
      </div>
    </div>
    <div class="game-facts-grid">
      ${fact('users', 'Personen', playersText(g).replace(/ Personen?$/, ''))}
      ${fact('users', 'Am besten mit', g.playersBest)}
      ${fact('clock', 'Dauer laut Schachtel', durationText(g))}
      ${g.realMinutes ? fact('clock', 'Wirklich etwa', `${g.realMinutes} Min.${g.explainMinutes ? ` + ${g.explainMinutes} Min. Erklären` : ''}`) : ''}
      ${fact('flag', 'Alter', ageText(g))}
      ${g.weight ? fact('compass', 'Komplexität', `${String(g.weight).replace('.', ',')} von 5`) : ''}
    </div>
    ${g.description ? `<section class="panel"><h2>Worum geht es?</h2><p class="game-text">${esc(g.description)}</p></section>` : ''}
    ${anleitungHTML(g, { guest: true })}
    ${cardWrapHTML(g, isPol() ? 'pol' : 'paed', einsatzHTML(g, { guest: true }) + variantsHTML(g), politikHTML(g, { guest: true }) + interventionsHTML(g), { guest: true })}
    ${barriersHTML(g)}
    ${(g.mechanics || []).length || (g.tags || []).length ? `<section class="panel"><h2>Mechanik</h2>
      <div class="game-badges">${badges(g.mechanics || [], mechanicLabel)}${badges(g.tags || [], null, 'badge-tag')}</div>
    </section>` : ''}
    ${(g.expansions || []).length ? `<section class="panel"><h2>Erweiterungen dabei</h2><div class="game-badges">${badges(g.expansions, null, 'badge-tag')}</div></section>` : ''}
    <section class="panel"><h2>${icon('play')} Erklärvideo</h2>
      ${g.videoUrl ? `<p><a class="btn btn-primary" href="${esc(g.videoUrl)}" target="_blank" rel="noopener noreferrer" data-guest-video>${icon('play')}<span>Erklärvideo ansehen${g.videoChannel ? ` · ${esc(g.videoChannel)}` : ''}</span></a></p>` : ''}
      <div class="btn-row"><a class="btn ${g.videoUrl ? 'btn-quiet' : 'btn-ghost'}" href="${esc(videoSearchUrl(g))}" target="_blank" rel="noopener noreferrer" data-guest-video-search>${icon('search')}<span>${g.videoUrl ? 'Weitere Erklärvideos suchen' : 'Erklärvideo auf YouTube suchen'}</span></a></div>
    </section>
    ${g.bggId || (g.sources || []).length ? `<section class="panel"><h2>Quellen</h2><ul class="source-list" data-guest-sources>
      ${g.bggId ? `<li><a href="https://boardgamegeek.com/boardgame/${esc(String(g.bggId))}" target="_blank" rel="noopener noreferrer">${icon('links')}<span>BoardGameGeek</span></a></li>` : ''}
      ${(g.sources || []).map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon('links')}<span>${esc(hostOf(u))}</span></a></li>`).join('')}
    </ul></section>` : ''}
    ${g.description || g.pedagogy ? '' : '<p class="small muted">Zu diesem Spiel gibt es noch keine Beschreibung.</p>'}`;
}

/**
 * Detailansicht mit Blättern: Pfeile oben, Wischen nach links/rechts oder Pfeiltasten.
 * Der Dialog bleibt offen; nur der Inhalt wechselt.
 */
function openGame(start) {
  const order = visibleGames();
  let pos = Math.max(0, order.findIndex((x) => x.id === start.id));
  if (!order.length || order[pos]?.id !== start.id) { order.splice(0, order.length, start); pos = 0; }
  const dlg = openDialog({ title: start.title, subtitle: '', className: 'sheet-guest-game', bodyHTML: '' });
  const inner = dlg.querySelector('.sheet-inner');
  bindVariants(dlg);
  bindCardTabs(dlg);
  inner.insertAdjacentHTML('beforeend', `<footer class="sheet-foot">
    ${order.length > 1 ? `<nav class="game-pager" aria-label="Durch die Spiele blättern">
      <button type="button" class="btn btn-icon btn-ghost" data-pager="prev" aria-label="Vorheriges Spiel">${icon('chevron-left')}</button>
      <span class="small muted" data-pager-pos></span>
      <button type="button" class="btn btn-icon btn-ghost" data-pager="next" aria-label="Nächstes Spiel">${icon('chevron-right')}</button>
    </nav>` : ''}
    <span class="spacer"></span>
    <span data-detail-korb></span>
    <button type="button" class="btn btn-ghost" data-ask>${icon('send')}<span>Nur dieses anfragen</span></button></footer>`);
  const body = dlg.querySelector('.sheet-body');
  const show = (i, dir = 0) => {
    pos = (i + order.length) % order.length;
    const g = order[pos];
    dlg.querySelector('.sheet-head h2, .sheet-head h1, .sheet-title')?.replaceChildren(document.createTextNode(g.title));
    body.innerHTML = detailHTML(g);
    body.scrollTop = 0;
    body.classList.remove('swipe-next', 'swipe-prev');
    if (dir) { void body.offsetWidth; body.classList.add(dir > 0 ? 'swipe-next' : 'swipe-prev'); }
    const p = dlg.querySelector('[data-pager-pos]');
    if (p) p.textContent = `${pos + 1} von ${order.length}`;
    window.__leihen.detail = g.id;
    dlg.querySelector('[data-detail-korb]').innerHTML = korbBtn(g, 'is-big');
  };
  show(pos);
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pager]');
    if (b) show(pos + (b.dataset.pager === 'next' ? 1 : -1), b.dataset.pager === 'next' ? 1 : -1);
    if (e.target.closest('[data-ask]')) { const g = order[pos]; dlg.close(); openRequest([g]); }
    const k = e.target.closest('[data-korb]');
    if (k) toggleKorb(k.dataset.korb);
    // Kurzanleitung als PDF-Datei (Teilen-Menü bzw. Download), direkt im Tipp, damit das Teilen-Menü aufgeht.
    if (e.target.closest('[data-g="anleitung-print"]')) anleitungPdf(order[pos]).catch(() => {});
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowRight') show(pos + 1, 1);
    if (e.key === 'ArrowLeft') show(pos - 1, -1);
  });
  // Wischen nach links = nächstes Spiel, nach rechts = vorheriges.
  let touch = null;
  body.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    touch = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }, { passive: true });
  body.addEventListener('touchend', (e) => {
    if (!touch || order.length < 2) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    const quick = Date.now() - touch.at < 800;
    touch = null;
    if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    show(pos + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { passive: true });
}

/** Eine Einheit ansehen: Ablauf mit Zeiten und Spielen; alle Spiele auf einmal in den Ausleihkorb legen. */
function openUnit(u) {
  const times = stepTimes(u.schritte);
  const inUnit = [...new Set(u.schritte.map((x) => x.gameId).filter(Boolean))].map((id) => games.find((g) => g.id === id)).filter(Boolean);
  const dlg = openDialog({
    title: u.title, subtitle: unitMeta(u), className: 'sheet-guest-game',
    bodyHTML: `${u.lernziel ? `<section class="panel"><p class="einsatz-label">Lernziel</p><p>${esc(u.lernziel)}</p></section>` : ''}
      <section class="panel"><h2>Ablauf</h2><ol class="unit-flow">${u.schritte.map((x, n) => {
        const g = games.find((y) => y.id === x.gameId);
        return `<li class="${g ? 'is-game' : ''}"><span class="unit-time">${times[n].from}–${times[n].to} Min.</span><h3>${esc(x.titel)}</h3>
          ${g ? `<button type="button" class="unit-game" data-open-game="${esc(g.id)}">${coverOf(g, 'cover-mini')}<span><strong>${esc(g.title)}</strong>${x.intervention ? `<span class="small muted">Regel-Intervention: ${esc(x.intervention)}</span>` : ''}</span></button>` : ''}
          ${x.text ? `<p>${esc(x.text)}</p>` : ''}</li>`;
      }).join('')}</ol></section>`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    ${inUnit.length ? `<button type="button" class="btn btn-primary" data-unit-korb>${icon('plus')}<span>${inUnit.length > 1 ? `Alle ${inUnit.length} Spiele merken` : 'Spiel merken'}</span></button>` : ''}</footer>`);
  dlg.addEventListener('click', (e) => {
    const og = e.target.closest('[data-open-game]');
    if (og) { const g = games.find((x) => x.id === og.dataset.openGame); if (g) { dlg.close(); openGame(g); } }
    if (e.target.closest('[data-unit-korb]')) {
      korb = [...new Set([...korb, ...inUnit.map((g) => g.id)])];
      saveKorb();
      syncKorb();
      toast(`${plural(inUnit.length, 'Spiel', 'Spiele')} im Ausleihkorb`);
      dlg.close();
    }
  });
}

/** Ausleihkorb: Auswahl prüfen, einzelne Spiele herausnehmen, dann gesammelt anfragen. */
function openKorb() {
  const dlg = openDialog({ title: 'Dein Ausleihkorb', subtitle: '', className: 'sheet-korb', bodyHTML: '' });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Weiter stöbern</button>
    <button type="button" class="btn btn-primary" data-korb-ask>${icon('send')}<span></span></button></footer>`);
  const body = dlg.querySelector('.sheet-body');
  const draw = () => {
    const list = korbGames();
    body.innerHTML = list.length ? `
      <ul class="korb-list">${list.map((g) => `<li class="korb-item">
        ${coverOf(g, 'cover-mini')}
        <div><strong>${esc(g.title)}</strong><br>${statusBadge(g)}
          <span class="small muted">${esc([playersText(g), durationText(g), ageText(g)].filter(Boolean).join(' · '))}</span></div>
        <button type="button" class="btn btn-icon btn-quiet" data-korb-remove="${esc(g.id)}" aria-label="${esc(g.title)} herausnehmen">${icon('trash')}</button>
      </li>`).join('')}</ul>
      ${list.some((g) => g.status === 'verliehen') ? '<p class="hint small">Ein Spiel ist laut Kartei gerade verliehen. Du kannst es trotzdem anfragen, am besten für einen späteren Zeitraum.</p>' : ''}`
      : emptyStateHTML({ iconName: 'list', title: 'Dein Ausleihkorb ist leer', text: 'Tippe bei einem Spiel auf „Merken“.' });
    const ask = dlg.querySelector('[data-korb-ask]');
    ask.disabled = !list.length;
    ask.querySelector('span').textContent = list.length > 1 ? `${list.length} Spiele anfragen` : 'Anfragen';
  };
  draw();
  dlg.addEventListener('click', (e) => {
    const r = e.target.closest('[data-korb-remove]');
    if (r) { toggleKorb(r.dataset.korbRemove); draw(); }
    if (e.target.closest('[data-korb-ask]') && korbGames().length) { const list = korbGames(); dlg.close(); openRequest(list, { fromKorb: true }); }
  });
}

/** Anfrage für ein Spiel oder mehrere (aus dem Ausleihkorb): Name, Zeitraum, Nachricht. */
function openRequest(list, { fromKorb = false } = {}) {
  const me = getMe();
  const lent = list.filter((g) => g.status === 'verliehen');
  const hint = lent.length
    ? (list.length === 1
      ? `Laut Kartei gerade verliehen${lent[0].bis ? ` bis ${shortDate(lent[0].bis)}` : ''}. Wähle am besten einen späteren Zeitraum.`
      : `Laut Kartei gerade verliehen: ${lent.map((g) => g.title).join(', ')}.`)
    : '';
  openFormDialog({
    title: list.length > 1 ? `${list.length} Spiele anfragen` : 'Ausleihe anfragen',
    subtitle: list.length > 1 ? list.map((g) => g.title).join(', ') : list[0].title,
    submitLabel: 'Nachricht vorbereiten',
    fields: [
      { name: 'name', label: 'Dein Name', required: true, maxlength: 60, default: me.name || '', placeholder: 'z. B. Anna Schmidt', autofocus: true, wide: true },
      { name: 'von', label: 'Von', type: 'date', required: true, default: todayISO() },
      { name: 'bis', label: 'Bis', type: 'date', required: true, default: addDaysISO(14) },
      { name: 'nachricht', label: 'Nachricht', type: 'textarea', wide: true, rows: 3, maxlength: 500, placeholder: list.length > 1 ? 'Wofür brauchst du die Spiele? (optional)' : 'Wofür brauchst du das Spiel? (optional)', hint },
    ],
    onSubmit: async (d) => {
      const name = (d.name || '').trim();
      if (!name) throw new Error('Bitte deinen Namen angeben.');
      if (!d.von || !d.bis) throw new Error('Bitte einen Zeitraum wählen.');
      if (d.bis < d.von) throw new Error('„Bis“ liegt vor „Von“.');
      const items = list.map((g) => ({ gameId: g.id, gameTitle: g.title }));
      const a = { items, gameId: items[0].gameId, gameTitle: items[0].gameTitle, name, von: d.von, bis: d.bis, nachricht: (d.nachricht || '').trim() };
      setMe({ name });
      const text = anfrageText(a, anfrageLink(await encodeAnfrage(a)), { kurz: shortDate });
      setTimeout(() => openSend(list, text, { fromKorb }), 0);
    },
  });
}

/** Wege, die fertige Nachricht zu verschicken. Mit Kontakt im Link direkt an die richtige Person. */
function sendOptions(text, subject) {
  const k = kartei.kontakt;
  const art = kontaktArt(k);
  const t = encodeURIComponent(text);
  // WhatsApp braucht die Nummer international ohne „+“. Annahme: Eine Nummer mit führender 0 ist deutsch.
  const wa = art === 'tel' ? telDigits(k).replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '49') : '';
  const out = [];
  out.push({ id: 'whatsapp', label: 'WhatsApp', href: wa ? `https://wa.me/${wa}?text=${t}` : `https://wa.me/?text=${t}` });
  out.push({ id: 'sms', label: 'SMS / iMessage', href: `sms:${art === 'tel' ? telDigits(k) : ''}${/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?'}body=${t}` });
  out.push({ id: 'mail', label: 'E-Mail', href: `mailto:${art === 'mail' ? encodeURIComponent(k).replace('%40', '@') : ''}?subject=${encodeURIComponent(subject)}&body=${t}` });
  return out;
}

function openSend(list, text, { fromKorb = false } = {}) {
  const k = kartei.kontakt;
  const what = list.length > 1 ? `${list.length} Spiele` : list[0].title;
  const opts = sendOptions(text, `Ausleihe: ${what}`);
  // Hervorgehoben wird der passende Weg: E-Mail-Adresse → E-Mail, Nummer → WhatsApp, ohne Kontakt → Teilen-Menü.
  const art = kontaktArt(k);
  const main = art === 'mail' ? 'mail' : art === 'tel' || !navigator.share ? 'whatsapp' : 'share';
  const cls = (id) => (id === main ? 'btn-primary' : 'btn-ghost');
  const dlg = openDialog({
    title: 'Anfrage abschicken',
    subtitle: what,
    className: 'sheet-send',
    bodyHTML: `
      <p>${k ? `Schick die Nachricht an <strong>${esc(k)}</strong>.` : 'Schick die Nachricht an die Person, von der du den Link hast.'} Erst damit ist die Anfrage angekommen.</p>
      <div class="send-options">
        ${navigator.share ? `<button type="button" class="btn ${cls('share')}" data-send="share">${icon('share')}<span>Teilen …</span></button>` : ''}
        ${opts.map((o) => `<a class="btn ${cls(o.id)}" href="${esc(o.href)}" data-send="${o.id}" ${o.id === 'whatsapp' ? 'target="_blank" rel="noopener noreferrer"' : ''}>${icon('send')}<span>${esc(o.label)}</span></a>`).join('')}
        <button type="button" class="btn btn-ghost" data-send="copy">${icon('copy')}<span>Text kopieren</span></button>
      </div>
      <details class="small muted"><summary>Nachricht ansehen</summary><pre class="send-text" data-send-text>${esc(text)}</pre></details>`,
  });
  // Verschickt (oder kopiert): als angefragt markieren; aus dem Korb angefragte Spiele verlassen den Korb.
  const done = () => {
    list.forEach((g) => { if (g.status === 'frei') g.angefragt = true; });
    if (fromKorb) { korb = korb.filter((id) => !list.some((g) => g.id === id)); saveKorb(); }
    refresh();
    syncKorb();
  };
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-send]');
    if (!b) return;
    if (b.dataset.send === 'share') {
      try { await navigator.share({ text }); done(); dlg.close(); } catch { /* abgebrochen */ }
    } else if (b.dataset.send === 'copy') {
      try { await navigator.clipboard.writeText(text); toast('Text kopiert – jetzt in eine Nachricht einfügen'); done(); } catch { toast('Kopieren ging nicht. Bitte den Text unten markieren.', 'info'); dlg.querySelector('details').open = true; }
    } else done();
  });
  window.__leihen.lastText = text;
}

// ---------------------------------------------------------------- Bedienung
$view.addEventListener('input', (e) => {
  if (e.target.matches('[data-search]')) { filter.query = e.target.value; $view.querySelector('[data-results]').innerHTML = resultsHTML(); }
});
$view.addEventListener('click', (e) => {
  const ps = e.target.closest('[data-persp]');
  if (ps) {
    pol = ps.dataset.persp === 'pol';
    try { localStorage.setItem(PERSP_KEY, pol ? 'pol' : 'paed'); } catch { /* privater Modus */ }
    render();
    syncKorb();
    return;
  }
  const un = e.target.closest('[data-unit]');
  if (un) { const u = kartei.units[Number(un.dataset.unit)]; if (u) openUnit(u); return; }
  const kb = e.target.closest('[data-korb]');
  if (kb) { toggleKorb(kb.dataset.korb); return; }
  if (e.target.closest('[data-korb-open]')) { openKorb(); return; }
  const fold = e.target.closest('[data-fold]');
  if (fold) {
    folded = !folded;
    try { localStorage.setItem(FOLD_KEY, folded ? 'zu' : 'offen'); } catch { /* privater Modus */ }
    fold.setAttribute('aria-expanded', String(!folded));
    fold.querySelector('.fold-icon').innerHTML = icon(folded ? 'chevron-right' : 'chevron-down');
    fold.closest('.finder').classList.toggle('is-folded', folded);
    $view.querySelector('#guest-filter').hidden = folded;
    fold.querySelector('[data-fold-label]').textContent = foldLabel();
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) { const g = games.find((x) => x.id === open.dataset.open); if (g) openGame(g); return; }
  if (e.target.closest('[data-reset]')) {
    filter = { ...emptyFilter(), frei: false };
    polFilter = emptyPolFilter();
    $view.querySelector('[data-search]').value = '';
    refresh();
    return;
  }
  const step = e.target.closest('[data-step]');
  if (step) {
    const k = step.dataset.step;
    const min = Number(step.dataset.min);
    const max = Number(step.dataset.max);
    const start = k === 'players' ? 4 : 8;
    const v = filter[k] == null ? start : filter[k] + Number(step.dataset.d);
    filter[k] = v < min || v > max ? null : v;
    refresh();
    return;
  }
  const t = e.target.closest('[data-t]');
  if (!t) return;
  const kind = t.dataset.t;
  if (kind === 'pol') {
    const list = polFilter[t.dataset.kind];
    const id = t.dataset.id;
    polFilter[t.dataset.kind] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  } else if (kind === 'frei') filter.frei = !filter.frei;
  else if (kind === 'time') filter.time = t.dataset.id ? Number(t.dataset.id) : null;
  else {
    const id = t.dataset.id;
    filter[kind] = filter[kind].includes(id) ? filter[kind].filter((x) => x !== id) : [...filter[kind], id];
  }
  refresh();
});

// ---------------------------------------------------------------- Start
async function start() {
  window.__leihen = { games };
  try {
    // Kurzer Link (#k.<Kennung>.<Schlüssel>.<Repo>): Kartei verschlüsselt aus dem GitHub-Repo holen (Ausweichweg: Website). Sonst steckt sie im Link.
    const short = parseShortHash(location.hash);
    if (short) $view.innerHTML = '<p class="muted guest-loading">Kartei wird geladen …</p>';
    let quelle = '';
    if (short) {
      const res = await loadShort(short);
      kartei = karteiFromData(res.data);
      quelle = res.quelle;
    } else kartei = await readShareLink(location.hash);
    kartei.kurz = !!short;
    shortLink = short;
    korbId = short ? short.id : `lang-${kartei.stand}-${kartei.titel}`;
    kartei.quelle = quelle;
  } catch (err) {
    $view.innerHTML = emptyStateHTML({ iconName: 'info', title: 'Die Kartei lässt sich nicht öffnen', text: err.message });
    return;
  }
  games = kartei.games;
  window.__leihen.games = games;
  korb = loadKorb().filter((id) => games.some((g) => g.id === id));
  render();
  syncKorb();
  document.documentElement.classList.add('is-ready');
}

// ---------------------------------------------------------------- Verschlüsselte Cover (kurzer Link)
// Erst laden, wenn das Bild in Sichtweite kommt; je Cover nur einmal, höchstens 4 gleichzeitig.
const coverCache = new Map();
const coverQueue = [];
let coverActive = 0;
function coverFor(name) {
  if (!coverCache.has(name)) {
    coverCache.set(name, new Promise((resolve) => { coverQueue.push({ name, resolve }); pumpCovers(); }));
  }
  return coverCache.get(name);
}
function pumpCovers() {
  while (coverActive < 4 && coverQueue.length) {
    const { name, resolve } = coverQueue.shift();
    coverActive += 1;
    loadCover(shortLink, name).then(resolve, () => resolve('')).finally(() => { coverActive -= 1; pumpCovers(); });
  }
}
async function showCover(img) {
  const url = await coverFor(img.dataset.cover);
  if (!img.isConnected) return;
  if (url) img.src = url; else img.remove();
}
const coverSeen = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
  for (const e of list) if (e.isIntersecting) { coverSeen.unobserve(e.target); showCover(e.target); }
}, { rootMargin: '300px' }) : null;
function watchCovers(root) {
  root.querySelectorAll?.('img[data-cover]:not([src])').forEach((img) => { if (coverSeen) coverSeen.observe(img); else showCover(img); });
}
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('img[data-cover]')) watchCovers(n.parentNode); else watchCovers(n); }
}).observe(document.body, { childList: true, subtree: true });

// Geladene Bilder einblenden; fehlgeschlagene entfernen, dann bleiben die Anfangsbuchstaben.
document.addEventListener('load', (e) => {
  if (e.target.matches?.('img[data-remote]')) e.target.closest('.cover')?.classList.add('has-image');
}, true);
document.addEventListener('error', (e) => {
  if (e.target.matches?.('img[data-remote]')) e.target.remove();
}, true);

start();
