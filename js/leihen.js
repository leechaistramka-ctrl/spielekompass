/**
 * Spielekompass: Seite für Gäste (leihen.html).
 *
 * Wer den Verleih-Link bekommt, sieht hier eine Momentaufnahme der Kartei: durchsuchen, filtern,
 * „frei“ oder „verliehen“. „Ausleihe anfragen“ erzeugt eine fertige Nachricht, die der Gast per
 * WhatsApp, SMS, E-Mail oder Teilen-Menü an die Besitzerin bzw. den Besitzer schickt.
 * Es gibt keinen Server: Die Kartei steckt im „#“-Teil des Links, der nie an den Webhoster geht.
 * Auf dem Gerät des Gastes wird nur gespeichert, was er selbst eintippt (Name), damit er ihn
 * beim nächsten Mal nicht erneut eingeben muss.
 */
import { icon } from './core/icons.js';
import { esc, plural, todayISO, addDaysISO, formatDate } from './core/utils.js';
import { openDialog, openFormDialog, toast, emptyStateHTML } from './core/ui.js';
import {
  CATEGORIES, COMPETENCES, TIME_STEPS, categoryLabel, mechanicLabel, competenceLabel,
  playersText, durationText, ageText, timeLabel, emptyFilter, filterActive, filterGames,
} from './components/game-data.js';
import { readShareLink, encodeAnfrage, anfrageLink, anfrageText, kontaktArt, telDigits } from './components/verleih.js';

const ME_KEY = 'leeway-spielekompass-gast';
const $view = document.getElementById('view');

let kartei = null;
let games = [];
let filter = { ...emptyFilter(), frei: false };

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
    ${g.image ? `<img alt="" src="${esc(g.image)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-remote>` : ''}
  </div>`;
}

function cardHTML({ game: g, hits, ideal }) {
  const facts = [playersText(g), durationText(g), ageText(g)].filter(Boolean);
  return `<button type="button" class="game-card guest-card" data-open="${esc(g.id)}">
    ${coverOf(g)}
    <div class="game-card-body">
      <h3 class="game-title">${esc(g.title)}</h3>
      ${facts.length ? `<p class="game-facts">${facts.map(esc).join(' · ')}</p>` : ''}
      <div class="game-badges">
        ${statusBadge(g)}
        ${g.category ? `<span class="badge cat-${esc(g.category)}">${esc(categoryLabel(g.category))}</span>` : ''}
        ${filter.competences.length ? `<span class="badge is-hit">${icon('check')}${hits} von ${filter.competences.length} Zielen</span>` : ''}
        ${ideal ? '<span class="badge is-hit">ideale Gruppengröße</span>' : ''}
      </div>
    </div>
  </button>`;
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

function controlsHTML() {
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
    ${cats.size ? `<div class="finder-block">
      <p class="finder-label">${icon('dice')} Spielart</p>
      <div class="chips" role="group" aria-label="Spielart">
        ${CATEGORIES.filter((c) => cats.has(c.id)).map((c) => chip('categories', c.id, c.label, filter.categories.includes(c.id))).join('')}
      </div>
    </div>` : ''}`;
}

function resultsHTML() {
  const list = filterGames(games, filter).filter((r) => !filter.frei || r.game.status === 'frei');
  const active = filterActive(filter) || filter.frei;
  const head = `<div class="results-head">
    <h2>${active ? esc(plural(list.length, 'passendes Spiel', 'passende Spiele')) : esc(plural(games.length, 'Spiel', 'Spiele'))}</h2>
    ${active ? `<button type="button" class="btn btn-quiet btn-small" data-reset>${icon('x')}<span>Filter zurücksetzen</span></button>` : ''}
  </div>`;
  if (!list.length) {
    return head + emptyStateHTML({ iconName: 'search', title: 'Kein Spiel passt zu allen Wünschen', text: 'Lockere einen Filter, z. B. die Zeit oder die Gruppengröße.' });
  }
  return `${head}<div class="game-grid">${list.map(cardHTML).join('')}</div>`;
}

/** Server, von denen Bilder kommen (für den Hinweis unten). */
const imageHosts = () => [...new Set(games.map((g) => { try { return g.image ? new URL(g.image).hostname.replace(/^cf\.geekdo-images\.com$/, 'BoardGameGeek (USA)') : ''; } catch { return ''; } }).filter(Boolean))].slice(0, 6);

function render() {
  const frei = games.filter((g) => g.status === 'frei').length;
  $view.innerHTML = `
    <header class="page-head guest-head">
      <div class="page-head-text">
        <p class="eyebrow">${icon('compass')} Spielekompass · Verleih</p>
        <h1>${esc(kartei.titel || 'Spiele ausleihen')}</h1>
        <p class="page-intro">${esc(plural(games.length, 'Spiel', 'Spiele'))}, davon ${esc(String(frei))} frei. Tippe ein Spiel an und frage die Ausleihe an.</p>
      </div>
    </header>
    <section class="panel finder" aria-label="Passende Spiele finden">
      <label class="search">${icon('search')}<input type="search" placeholder="Titel, Thema oder Begriff" value="${esc(filter.query)}" data-search aria-label="Spiele durchsuchen"></label>
      <div class="guest-controls" data-controls>${controlsHTML()}</div>
    </section>
    <div data-results>${resultsHTML()}</div>
    <p class="small muted guest-foot">Stand der Kartei: ${esc(kartei.stand ? formatDate(kartei.stand) : '–')}. Was danach verliehen wurde, siehst du hier nicht; die Antwort auf deine Anfrage zählt.
      Ein Werkzeug von LEEWAY Studio. Diese Seite setzt keine Cookies und zählt keine Besuche. ${imageHosts().length ? `Die Titelbilder lädt dein Browser direkt von ${esc(imageHosts().join(', '))}; dabei werden deine IP-Adresse und Browserangaben übertragen, aber nicht, von welcher Seite du kommst.` : 'Sie überträgt nichts.'}</p>`;
}

const refresh = () => {
  $view.querySelector('[data-controls]').innerHTML = controlsHTML();
  $view.querySelector('[data-results]').innerHTML = resultsHTML();
};

// ---------------------------------------------------------------- Detail und Anfrage
function openGame(g) {
  const facts = [playersText(g), g.playersBest ? `am besten ${g.playersBest}` : '', durationText(g), ageText(g),
    g.weight ? `Komplexität ${String(g.weight).replace('.', ',')} von 5` : ''].filter(Boolean);
  const dlg = openDialog({
    title: g.title,
    subtitle: [g.publisher, g.year].filter(Boolean).join(' · '),
    className: 'sheet-guest-game',
    bodyHTML: `
      <div class="guest-detail">
        ${coverOf(g, 'cover-large')}
        <div>
          <p>${statusBadge(g)}</p>
          ${facts.length ? `<p class="game-facts">${facts.map(esc).join(' · ')}</p>` : ''}
          ${g.category ? `<p><span class="badge cat-${esc(g.category)}">${esc(categoryLabel(g.category))}</span></p>` : ''}
        </div>
      </div>
      ${g.description ? `<h3 class="field-label">Worum geht es?</h3><p class="game-text">${esc(g.description)}</p>` : ''}
      ${g.pedagogy ? `<h3 class="field-label">Pädagogischer Einsatz</h3><p class="game-text">${esc(g.pedagogy)}</p>` : ''}
      ${(g.competences || []).length ? `<h3 class="field-label">Fördert</h3><div class="chips wrap">${g.competences.map((c) => `<span class="badge">${esc(competenceLabel(c))}</span>`).join('')}</div>` : ''}
      ${(g.mechanics || []).length ? `<h3 class="field-label">Mechaniken</h3><div class="chips wrap">${g.mechanics.map((m) => `<span class="badge">${esc(mechanicLabel(m))}</span>`).join('')}</div>` : ''}
      ${(g.expansions || []).length ? `<h3 class="field-label">Erweiterungen dabei</h3><div class="chips wrap">${g.expansions.map((x) => `<span class="badge badge-tag">${esc(x)}</span>`).join('')}</div>` : ''}
      ${g.videoUrl ? `<p><a class="btn btn-ghost" href="${esc(g.videoUrl)}" target="_blank" rel="noopener noreferrer" data-guest-video>${icon('play')}<span>Erklärvideo ansehen${g.videoChannel ? ` · ${esc(g.videoChannel)}` : ''}</span></a></p>` : ''}
      ${g.bggId ? `<p><a href="https://boardgamegeek.com/boardgame/${esc(String(g.bggId))}" target="_blank" rel="noopener noreferrer">${icon('links')} Mehr über das Spiel auf BoardGameGeek</a></p>` : ''}`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Schließen</button>
    <button type="button" class="btn btn-primary" data-ask>${icon('send')}<span>Ausleihe anfragen</span></button></footer>`);
  dlg.querySelector('[data-ask]').addEventListener('click', () => { dlg.close(); openRequest(g); });
}

function openRequest(g) {
  const me = getMe();
  const hint = g.status === 'verliehen'
    ? `Laut Kartei gerade verliehen${g.bis ? ` bis ${shortDate(g.bis)}` : ''}. Wähle am besten einen späteren Zeitraum.`
    : '';
  openFormDialog({
    title: 'Ausleihe anfragen',
    subtitle: g.title,
    submitLabel: 'Nachricht vorbereiten',
    fields: [
      { name: 'name', label: 'Dein Name', required: true, maxlength: 60, default: me.name || '', placeholder: 'z. B. Anna Schmidt', autofocus: true, wide: true },
      { name: 'von', label: 'Von', type: 'date', required: true, default: todayISO() },
      { name: 'bis', label: 'Bis', type: 'date', required: true, default: addDaysISO(14) },
      { name: 'nachricht', label: 'Nachricht', type: 'textarea', wide: true, rows: 3, maxlength: 500, placeholder: 'Wofür brauchst du das Spiel? (optional)', hint },
    ],
    onSubmit: async (d) => {
      const name = (d.name || '').trim();
      if (!name) throw new Error('Bitte deinen Namen angeben.');
      if (!d.von || !d.bis) throw new Error('Bitte einen Zeitraum wählen.');
      if (d.bis < d.von) throw new Error('„Bis“ liegt vor „Von“.');
      const a = { gameId: g.id, gameTitle: g.title, name, von: d.von, bis: d.bis, nachricht: (d.nachricht || '').trim() };
      setMe({ name });
      const text = anfrageText(a, anfrageLink(await encodeAnfrage(a)), { kurz: shortDate });
      setTimeout(() => openSend(g, text), 0);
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

function openSend(g, text) {
  const k = kartei.kontakt;
  const opts = sendOptions(text, `Ausleihe: ${g.title}`);
  // Hervorgehoben wird der passende Weg: E-Mail-Adresse → E-Mail, Nummer → WhatsApp, ohne Kontakt → Teilen-Menü.
  const art = kontaktArt(k);
  const main = art === 'mail' ? 'mail' : art === 'tel' || !navigator.share ? 'whatsapp' : 'share';
  const cls = (id) => (id === main ? 'btn-primary' : 'btn-ghost');
  const dlg = openDialog({
    title: 'Anfrage abschicken',
    subtitle: g.title,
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
  const done = () => { if (g.status === 'frei') g.angefragt = true; refresh(); };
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
  const open = e.target.closest('[data-open]');
  if (open) { const g = games.find((x) => x.id === open.dataset.open); if (g) openGame(g); return; }
  if (e.target.closest('[data-reset]')) {
    filter = { ...emptyFilter(), frei: false };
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
  if (kind === 'frei') filter.frei = !filter.frei;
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
    kartei = await readShareLink(location.hash);
  } catch (err) {
    $view.innerHTML = emptyStateHTML({ iconName: 'info', title: 'Die Kartei lässt sich nicht öffnen', text: err.message });
    return;
  }
  games = kartei.games;
  window.__leihen.games = games;
  render();
  document.documentElement.classList.add('is-ready');
}

// Geladene Bilder einblenden; fehlgeschlagene entfernen, dann bleiben die Anfangsbuchstaben.
document.addEventListener('load', (e) => {
  if (e.target.matches?.('img[data-remote]')) e.target.closest('.cover')?.classList.add('has-image');
}, true);
document.addEventListener('error', (e) => {
  if (e.target.matches?.('img[data-remote]')) e.target.remove();
}, true);

start();
