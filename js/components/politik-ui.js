/**
 * Spielekompass: Perspektive „Politische Bildung“ anzeigen.
 * Umschalter, politische Einsatzkarte (als Reiter neben der pädagogischen), Regel-Interventionen,
 * Hinweis „nicht geeignet“, Drucken und Anpassen. Genutzt in der eigenen Kartei (games.js),
 * in den Einheiten (einheiten.js) und auf der Gäste-Seite (leihen.js).
 */
import { icon } from '../core/icons.js';
import { esc } from '../core/utils.js';
import { openFormDialog } from '../core/ui.js';
import {
  EIGNUNG, STEPS, eignungLabel, dimLabel, themaLabel, modusLabel, settingLabel, polChecked, polSuitable,
  politikFromForm, questionsToText,
} from './politik-data.js';

/** Symbol der politischen Perspektive: eine Waage (gleiche Strichstärke wie die übrigen Symbole). */
export const SCALE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0L5 7zM19 7l-3 6a3 3 0 0 0 6 0l-3-6z"/><circle cx="12" cy="4" r="1"/></svg>';

export const PERSPECTIVES = [
  { id: 'paed', label: 'Pädagogisch', iconHTML: () => icon('compass') },
  { id: 'pol', label: 'Politische Bildung', iconHTML: () => SCALE_ICON },
];

/** Umschalter oben in der Kartei (und auf der Gäste-Seite). attr = Name des data-Attributs für Klicks. */
export function perspectiveSwitchHTML(current, { attr = 'data-persp' } = {}) {
  return `<div class="persp-switch" role="radiogroup" aria-label="Perspektive">
    ${PERSPECTIVES.map((p) => `<button type="button" class="persp-${p.id}" role="radio" ${attr}="${p.id}" aria-checked="${current === p.id}">${p.iconHTML()}<span>${esc(p.label)}</span></button>`).join('')}
  </div>`;
}

/** Html-Klasse setzen, damit Farben und Akzente zur Perspektive passen. */
export function applyPerspectiveClass(pol) {
  document.documentElement.classList.toggle('persp-pol', !!pol);
}

const badgeCls = { gut: 'b-pol-gut', bedingt: 'b-pol-bedingt', nicht: 'b-pol-nicht' };
const kontroversCls = { hoch: 'b-kontrovers-hoch', mittel: 'b-kontrovers-mittel', niedrig: 'b-kontrovers-niedrig' };

/** Kleine Schilder für Kacheln und Kopfzeilen: Eignung, Dimensionen, (Themen), Kontroverspotenzial. */
export function polBadgesHTML(p, { themen = false } = {}) {
  if (!p || !EIGNUNG.some((e) => e.id === p.eignung)) return '';
  if (p.eignung === 'nicht') return `<span class="badge ${badgeCls.nicht}">${esc(eignungLabel('nicht'))}</span>`;
  return `<span class="badge ${badgeCls[p.eignung]}">${esc(eignungLabel(p.eignung))}</span>`
    + (p.dimensionen || []).map((d) => `<span class="badge b-pol-dim">${esc(dimLabel(d))}</span>`).join('')
    + (themen ? (p.themen || []).map((t) => `<span class="badge">${esc(themaLabel(t))}</span>`).join('') : '')
    + (p.kontrovers ? `<span class="badge ${kontroversCls[p.kontrovers]}">Kontrovers: ${esc(p.kontrovers)}</span>` : '');
}

/** Reiter über der Einsatzkarte: „Pädagogisch“ und (nur bei geeigneten oder geprüften Spielen) „Politisch“. */
export function cardTabsHTML(g, active, { guest = false } = {}) {
  const showPol = guest ? polChecked(g) : true;
  if (!showPol) return '';
  return `<div class="card-tabs" role="tablist" aria-label="Einsatzkarte">
    <button type="button" role="tab" class="tab-paed" data-card-tab="paed" aria-selected="${active === 'paed'}">${icon('compass')}<span>Pädagogisch</span></button>
    <button type="button" role="tab" class="tab-pol" data-card-tab="pol" aria-selected="${active === 'pol'}">${SCALE_ICON}<span>Politisch</span></button>
  </div>`;
}

const row = (ic, label, body) => (body ? `<div class="einsatz-row">${ic}<div><p class="einsatz-label">${esc(label)}</p>${body}</div></div>` : '');
const para = (t) => (t ? `<p>${esc(t)}</p>` : '');

/** Debriefing in vier Schritten, jede Frage mit ihrem Ziel. */
export function debriefingHTML(p) {
  const steps = STEPS.map((s, n) => {
    const qs = p.debriefing?.[s.id] || [];
    if (!qs.length) return '';
    return `<div class="deb-step"><p class="deb-step-head"><i>${n + 1}</i>${esc(s.label)}</p>
      ${qs.map((q) => `<div class="deb-q"><p>${esc(q.frage)}</p>${q.ziel ? `<small>Ziel: ${esc(q.ziel)}</small>` : ''}</div>`).join('')}</div>`;
  }).join('');
  if (!steps) return '';
  return `<div class="deb">${steps}${p.nachfrage ? `<div class="deb-tip">${icon('sparkle')}<span><strong>Gute Nachfrage:</strong> ${esc(p.nachfrage)}</span></div>` : ''}</div>`;
}

/**
 * Die politische Einsatzkarte (ausklappbar wie die pädagogische).
 * Zugeklappt: Eignung, Dimension, Themen, Kontroverspotenzial. Nicht geeignet: Begründung statt Karte.
 * opts.guest = Gäste-Ansicht (ohne Knöpfe)
 */
export function politikHTML(g, { guest = false } = {}) {
  const p = g.politik;
  if (!polChecked(g)) {
    if (guest) return '';
    return `<section class="panel game-politik pol-open" data-politik>
      <h2>${SCALE_ICON} Politische Einsatzkarte</h2>
      <p class="small muted">Dieses Spiel ist noch nicht für die politische Bildung geprüft. Claude schätzt ehrlich ein, ob es eine gesellschaftliche Frage wirklich erfahrbar macht, und schreibt nur dann eine Karte mit Debriefing.</p>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-g="politik-make">${SCALE_ICON}<span>Mit Claude prüfen</span></button></div>
    </section>`;
  }
  if (!polSuitable(g)) {
    return `<section class="panel game-politik" data-politik>
      <div class="pol-not"><h3>${SCALE_ICON} Nicht geeignet für politische Bildung</h3>
        ${para(p.begruendung)}
        <p class="small muted">Deshalb gibt es hier keine politische Einsatzkarte${guest ? '' : ' und das Spiel steht nicht in der Perspektive „Politische Bildung“'}.</p></div>
      ${guest ? '' : `<div class="btn-row"><button type="button" class="btn btn-quiet" data-g="politik-make">${icon('sparkle')}<span>Erneut prüfen lassen</span></button>
        <button type="button" class="btn btn-quiet" data-g="politik-edit">${icon('edit')}<span>Selbst einordnen</span></button></div>`}
    </section>`;
  }
  return `<details class="panel game-fold game-politik" aria-label="Politische Einsatzkarte" data-politik>
    <summary><h2>Politische Einsatzkarte</h2><div class="game-badges einsatz-goals">${polBadgesHTML(p, { themen: true })}</div>${icon('chevron-down', 'fold-icon')}</summary>
    <div class="einsatz-rows">
      ${p.kern ? row(SCALE_ICON, 'Politischer Kern', `<p class="pol-kern">${esc(p.kern)}</p>`) : ''}
      ${row(icon('check'), p.eignung === 'gut' ? 'Warum geeignet' : 'Warum nur bedingt', para(p.begruendung))}
      ${row(icon('flag'), 'Dimension und Lernziel', (p.dimensionen || []).length || p.lernziel ? `<p>${(p.dimensionen || []).map((d) => `<strong>${esc(dimLabel(d))}</strong>`).join(' und ')}${(p.modi || []).length ? ` · erlebt als ${esc(p.modi.map(modusLabel).join(', '))}` : ''}</p>${para(p.lernziel)}` : '')}
      ${row(icon('ideas'), 'Debriefing', debriefingHTML(p))}
      ${row(icon('bell'), 'Kontroversen und Stolpersteine', p.kontroversen ? `${para(p.kontroversen)}<div class="game-badges"><span class="badge">Überwältigungsverbot</span><span class="badge">Kontroversität</span></div>` : '')}
      ${row(icon('users'), 'Rolle der Leitung', para(p.leitung))}
      ${row(icon('archive'), 'Anknüpfung', para(p.anknuepfung))}
      ${row(icon('clock'), 'Setting', [(p.alter || ''), ...(p.settings || []).map(settingLabel)].filter(Boolean).length ? `<p>${esc([p.alter, ...(p.settings || []).map(settingLabel)].filter(Boolean).join(' · '))}</p>` : '')}
    </div>
    ${guest ? '' : `<div class="btn-row einsatz-actions">
      <button type="button" class="btn btn-ghost" data-g="politik-print">${icon('download')}<span>Als PDF drucken</span></button>
      <button type="button" class="btn btn-quiet" data-g="politik-edit">${icon('edit')}<span>Anpassen</span></button>
      <button type="button" class="btn btn-quiet" data-g="politik-make">${icon('sparkle')}<span>Neu erstellen</span></button>
    </div>`}
  </details>`;
}

/** Regel-Interventionen: in der politischen Perspektive anstelle der Varianten. */
export function interventionsHTML(g) {
  const list = polSuitable(g) ? g.politik.interventionen || [] : [];
  if (!list.length) return '';
  return `<details class="panel game-fold game-interventions" data-interventions>
    <summary><h2>Regel-Interventionen</h2><span class="small muted">${esc(list.map((x) => x.titel).filter(Boolean).join(' · ') || `${list.length} Vorschläge`)}</span>${icon('chevron-down', 'fold-icon')}</summary>
    <p class="small muted">Eine Regeländerung spitzt das politische Thema zu. Spielt eine Runde ohne und eine mit.</p>
    <ul class="intervention-list">${list.map((x) => `<li>${x.titel ? `<strong>${esc(x.titel)}:</strong> ` : ''}${esc(x.text)}</li>`).join('')}</ul>
  </details>`;
}

/** Klicks auf die Reiter über der Einsatzkarte (einmal am Wurzel-Element anmelden). onPick(id) merkt sich die Wahl. */
export function bindCardTabs(root, onPick) {
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-card-tab]');
    if (!t) return;
    const wrap = t.closest('[data-card-wrap]');
    const id = t.dataset.cardTab;
    wrap.querySelectorAll('[data-card-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === t)));
    wrap.querySelectorAll('[data-card-pane]').forEach((p) => { p.hidden = p.dataset.cardPane !== id; });
    onPick?.(id);
  });
}

/**
 * Pädagogische und politische Karte nebeneinander als Reiter.
 * paedHTML = Einsatzkarte, Varianten, Barrierefreiheit; polHTML = politische Karte und Interventionen.
 */
export function cardWrapHTML(g, active, paedHTML, polHTML, { guest = false } = {}) {
  const tabs = cardTabsHTML(g, active, { guest });
  if (!tabs) return paedHTML;
  return `<div class="card-wrap" data-card-wrap>${tabs}
    <div data-card-pane="paed" ${active === 'paed' ? '' : 'hidden'}>${paedHTML}</div>
    <div data-card-pane="pol" ${active === 'pol' ? '' : 'hidden'}>${polHTML}</div>
  </div>`;
}

// ---------------------------------------------------------------- Drucken
/** Druckansicht der politischen Einsatzkarte (für Leitung). */
export function printPolitik(g) {
  const p = g.politik || {};
  const steps = STEPS.map((s) => {
    const qs = p.debriefing?.[s.id] || [];
    return qs.length ? `<h3>${esc(s.label)}</h3><ol>${qs.map((q) => `<li>${esc(q.frage)}${q.ziel ? `<br><em>Ziel: ${esc(q.ziel)}</em>` : ''}</li>`).join('')}</ol>` : '';
  }).join('');
  printSheet(`
    <p class="print-brand">Spielekompass · Politische Bildung</p>
    <h1>${esc(g.title)}</h1>
    <p class="print-meta">${esc([eignungLabel(p.eignung), ...(p.dimensionen || []).map(dimLabel), ...(p.themen || []).map(themaLabel), p.kontrovers ? `Kontroverspotenzial ${p.kontrovers}` : '', p.alter].filter(Boolean).join(' · '))}</p>
    ${p.kern ? `<h2>Politischer Kern</h2><p><em>${esc(p.kern)}</em></p>` : ''}
    ${p.lernziel ? `<h2>Lernziel</h2><p>${esc(p.lernziel)}</p>` : ''}
    ${steps ? `<h2>Debriefing</h2>${steps}` : ''}
    ${p.nachfrage ? `<p><strong>Gute Nachfrage:</strong> ${esc(p.nachfrage)}</p>` : ''}
    ${p.kontroversen ? `<h2>Kontroversen und Stolpersteine</h2><p>${esc(p.kontroversen)}</p>` : ''}
    ${(p.interventionen || []).length ? `<h2>Regel-Interventionen</h2><ul>${p.interventionen.map((x) => `<li>${x.titel ? `<strong>${esc(x.titel)}:</strong> ` : ''}${esc(x.text)}</li>`).join('')}</ul>` : ''}
    ${p.leitung ? `<h2>Rolle der Leitung</h2><p>${esc(p.leitung)}</p>` : ''}
    ${p.anknuepfung ? `<h2>Anknüpfung</h2><p>${esc(p.anknuepfung)}</p>` : ''}`, 'print-pol');
}

/** Gemeinsame Druckfunktion: Inhalt als eigenes Blatt, das beim Drucken als einziges sichtbar ist. */
export function printSheet(html, cls = '') {
  document.getElementById('print-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'print-sheet';
  if (cls) sheet.className = cls;
  sheet.innerHTML = html;
  document.body.appendChild(sheet);
  document.documentElement.classList.add('is-printing');
  const done = () => { document.documentElement.classList.remove('is-printing'); sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

// ---------------------------------------------------------------- Anpassen
/** Formular zum Anpassen der politischen Karte. Liefert true, wenn gespeichert wurde. */
export function openPolitikForm(store, g) {
  const p = g.politik || { eignung: 'gut' };
  const fields = [
    { name: 'eignung', label: 'Eignung', type: 'select', options: EIGNUNG.map((e) => ({ value: e.id, label: e.label })), wide: true },
    { name: 'begruendung', label: 'Begründung', type: 'textarea', rows: 2, wide: true },
    { name: 'kern', label: 'Politischer Kern (Leitfrage)', type: 'textarea', rows: 2, wide: true },
    { name: 'lernziel', label: 'Lernziel', type: 'textarea', rows: 2, wide: true },
    ...STEPS.map((s) => ({ name: `deb_${s.id}`, label: `Debriefing: ${s.label}`, type: 'textarea', rows: 3, wide: true, hint: `${s.hint} Eine Frage pro Zeile, Ziel nach „ – Ziel: “.` })),
    { name: 'nachfrage', label: 'Tipp für gute Nachfragen', type: 'textarea', rows: 2, wide: true },
    { name: 'kontroversen', label: 'Kontroversen und Stolpersteine', type: 'textarea', rows: 3, wide: true },
    { name: 'interventionen', label: 'Regel-Interventionen', type: 'textarea', rows: 3, wide: true, hint: 'Eine pro Zeile, Titel vor dem Doppelpunkt, z. B. „Grundrecht: Vor der ersten Abstimmung …“.' },
    { name: 'leitung', label: 'Rolle der Leitung', type: 'textarea', rows: 2, wide: true },
    { name: 'anknuepfung', label: 'Anknüpfung (Lehrplan, Jugendarbeit)', type: 'textarea', rows: 2, wide: true },
  ];
  const values = {
    eignung: p.eignung, begruendung: p.begruendung, kern: p.kern, lernziel: p.lernziel, nachfrage: p.nachfrage, kontroversen: p.kontroversen,
    leitung: p.leitung, anknuepfung: p.anknuepfung,
    interventionen: (p.interventionen || []).map((x) => (x.titel ? `${x.titel}: ${x.text}` : x.text)).join('\n'),
    ...Object.fromEntries(STEPS.map((s) => [`deb_${s.id}`, questionsToText(p.debriefing?.[s.id])])),
  };
  return new Promise((resolve) => {
    let saved = false;
    const dlg = openFormDialog({
      title: 'Politische Einsatzkarte anpassen', subtitle: g.title, fields, values,
      onSubmit: async (data) => {
        await store.update('games', g.id, { politik: { ...politikFromForm(p, data), at: p.at || new Date().toISOString() } });
        saved = true;
      },
    });
    dlg.addEventListener('close', () => resolve(saved));
  });
}

