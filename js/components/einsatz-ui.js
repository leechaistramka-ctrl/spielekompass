/**
 * Spielekompass: Einsatzkarte, Varianten und Barrierefreiheit anzeigen, drucken und anpassen.
 * Wird in der eigenen Kartei (games.js) und auf der Gäste-Seite (leihen.js) genutzt.
 */
import { icon } from '../core/icons.js';
import { esc, plural } from '../core/utils.js';
import { shortDate } from './play-data.js';
import { openFormDialog } from '../core/ui.js';
import {
  VARIANTS, BARRIERS, variantLabel, competenceLabel, hasEinsatz, einsatzFromForm, playersText, durationText, ageText,
} from './game-data.js';

const LEVEL = { gut: { cls: 'is-good', sign: '✓', word: 'passt' }, mittel: { cls: 'is-mid', sign: '~', word: 'teilweise' }, schwer: { cls: 'is-hard', sign: '!', word: 'Hürde' } };

const row = (ic, label, body) => (body ? `<div class="einsatz-row">${icon(ic)}<div><p class="einsatz-label">${esc(label)}</p>${body}</div></div>` : '');
const para = (t) => (t ? `<p>${esc(t)}</p>` : '');

/** „ab 6 J. · 2–6 Personen · 15 Min.“ */
export const groupLine = (g) => [ageText(g), playersText(g), durationText(g)].filter(Boolean).join(' · ');

/**
 * Die Einsatzkarte (immer offen).
 * opts.guest = Gäste-Ansicht (ohne Knöpfe zum Anpassen, ohne eigene Notizen)
 */
export function einsatzHTML(g, { guest = false } = {}) {
  const e = g.einsatz || {};
  const comps = g.competences || [];
  const has = hasEinsatz(g);
  if (!has && !g.pedagogy && !comps.length && guest) return '';
  const feedback = guest ? [] : (g.feedback || []).slice(-3).reverse();
  // Ausklappbar wie Varianten und Barrierefreiheit. Ohne Einsatzkarte (eigene Kartei) offen, damit „Erstellen“ sichtbar ist.
  const open = !guest && !has;
  const summary = [!guest && g.missingNote ? 'Teile fehlen' : '', feedback.length ? plural(feedback.length, 'Rückmeldung', 'Rückmeldungen') : ''].filter(Boolean).join(' · ');
  // Förderziele stehen sichtbar im zugeklappten Kopf, der Rest beim Aufklappen.
  const goals = comps.length ? `<div class="game-badges einsatz-goals" aria-label="Förderziele">${comps.map((c) => `<span class="badge">${esc(competenceLabel(c))}</span>`).join('')}</div>` : '';
  return `<details class="panel game-fold game-einsatz" aria-label="Einsatzkarte" data-einsatz ${open ? 'open' : ''}>
    <summary><h2>Einsatzkarte</h2>${summary ? `<span class="small muted">${esc(summary)}</span>` : ''}${goals}${icon('chevron-down', 'fold-icon')}</summary>
    <div class="einsatz-rows">
      ${row('info', 'Kurz erklärt', para(e.kurz))}
      ${has || guest ? row('users', 'Alter und Gruppe', para(groupLine(g))) : ''}
      ${row('sparkle', 'Pädagogisch', para(g.pedagogy))}
      ${row('flag', 'Rolle der Anleitung', para(e.rolle))}
      ${row('bell', 'Stolpersteine', para(e.stolpersteine))}
      ${row('ideas', 'Reflexionsfragen für danach', (e.fragen || []).length ? `<ol class="einsatz-questions">${e.fragen.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : '')}
      ${!guest && g.missingNote ? row('archive', 'Fehlende Teile', `<p class="einsatz-missing">${esc(g.missingNote)}</p>`) : ''}
      ${feedback.length ? row('send', 'Rückmeldungen', `<ul class="einsatz-feedback">${feedback.map((f) => `<li>„${esc(f.text)}“<span class="small muted"> ${esc([f.name, f.date ? shortDate(f.date) : ''].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>`) : ''}
    </div>
    ${guest ? '' : `<div class="btn-row einsatz-actions">
      ${has ? `<button type="button" class="btn btn-ghost" data-g="einsatz-print">${icon('download')}<span>Als PDF drucken</span></button>
        <button type="button" class="btn btn-quiet" data-g="einsatz-edit">${icon('edit')}<span>Anpassen</span></button>
        <button type="button" class="btn btn-quiet" data-g="einsatz-make">${icon('sparkle')}<span>Neu erstellen</span></button>`
        : `<button type="button" class="btn btn-primary" data-g="einsatz-make">${icon('sparkle')}<span>Einsatzkarte mit Claude erstellen</span></button>
        <p class="hint small">Kurz erklärt, Rolle der Anleitung, Stolpersteine, Reflexionsfragen, Varianten und Barrierefreiheit.</p>`}
    </div>`}
  </details>`;
}

/** Varianten als ausklappbarer Abschnitt; eine Stufe ist sichtbar, die anderen per Antippen. */
export function variantsHTML(g, { open = false } = {}) {
  const list = g.einsatz?.varianten || [];
  if (!list.length) return '';
  const first = list.find((v) => v.stufe === 'einstieg') || list[0];
  return `<details class="panel game-fold game-variants" ${open ? 'open' : ''} data-variants>
    <summary><h2>Varianten</h2><span class="small muted">${esc(list.map((v) => variantLabel(v.stufe)).join(' · '))}</span>${icon('chevron-down', 'fold-icon')}</summary>
    <p class="small muted">Passend zur Gruppe vereinfachen oder erschweren.</p>
    <div class="chips wrap" role="group" aria-label="Stufe wählen">
      ${list.map((v) => `<button type="button" class="chip" data-variant-pick="${esc(v.stufe)}" aria-pressed="${v === first}">${esc(variantLabel(v.stufe))}</button>`).join('')}
    </div>
    ${list.map((v) => `<div class="variant-box" data-variant="${esc(v.stufe)}" ${v === first ? '' : 'hidden'}>
      <p>${esc(v.text)}</p>
      <div class="game-badges">${v.ziel ? `<span class="badge badge-played">${icon('compass')}${esc(v.ziel)}</span>` : ''}${v.minuten ? `<span class="badge badge-tag">${icon('clock')}ca. ${v.minuten} Min.</span>` : ''}</div>
    </div>`).join('')}
  </details>`;
}

/** Barrierefreiheit als ausklappbarer Abschnitt mit Ampel je Bereich. */
export function barriersHTML(g, { open = false } = {}) {
  const b = g.einsatz?.barriere || {};
  const rows = BARRIERS.filter((x) => b[x.id]);
  if (!rows.length) return '';
  const summary = rows.filter((x) => x.ok.includes(b[x.id].stufe)).map((x) => x.filter);
  return `<details class="panel game-fold game-barriers" ${open ? 'open' : ''} data-barriers>
    <summary><h2>Barrierefreiheit</h2><span class="small muted">${esc(summary.length ? summary.join(' · ') : 'Hinweise ansehen')}</span>${icon('chevron-down', 'fold-icon')}</summary>
    <ul class="barrier-list">
      ${rows.map((x) => { const l = LEVEL[b[x.id].stufe]; return `<li><span class="barrier-dot ${l.cls}" aria-label="${esc(l.word)}">${l.sign}</span>
        <span><strong>${esc(x.label)}</strong>${b[x.id].text ? `<span class="small muted">${esc(b[x.id].text)}</span>` : ''}</span></li>`; }).join('')}
    </ul>
    ${g.einsatz?.anpassung ? `<p class="einsatz-tip"><strong>Anpassen:</strong> ${esc(g.einsatz.anpassung)}</p>` : ''}
  </details>`;
}

/** Auf- und zugeklappte Abschnitte je Spiel merken, damit sie nach einer Änderung (neu zeichnen) so bleiben. */
const folds = new Map(); // Spiel-Kennung → { data-einsatz: true/false, … }
export function keepFolds(root, id) {
  const state = folds.get(id) || {};
  folds.set(id, state);
  for (const key of ['data-anleitung', 'data-einsatz', 'data-variants', 'data-barriers', 'data-politik', 'data-interventions']) {
    const d = root.querySelector(`details[${key}]`);
    if (!d) continue;
    if (key in state) d.open = state[key];
    // Nur echtes Antippen zählt (das Ereignis „toggle“ kommt auch beim ersten Zeichnen).
    d.querySelector(':scope > summary')?.addEventListener('click', () => { state[key] = !d.open; });
  }
}

/** Klicks auf die Stufen-Knöpfe der Varianten (einmal am Wurzel-Element anmelden). */
export function bindVariants(root) {
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-variant-pick]');
    if (!btn) return;
    const box = btn.closest('[data-variants]');
    box.querySelectorAll('[data-variant-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    box.querySelectorAll('[data-variant]').forEach((v) => { v.hidden = v.dataset.variant !== btn.dataset.variantPick; });
  });
}

/** Schachtelinhalt als Liste zum Abhaken (Ausgabe). */
export function materialChecklistHTML(g, name = 'material') {
  const list = g.einsatz?.material || [];
  if (!list.length) return '';
  return `<ul class="material-check">${list.map((m, n) => `<li><label>
    <input type="checkbox" name="${esc(name)}" value="${n}" checked>
    <span><strong>${esc(m.text)}</strong>${m.detail ? `<span class="small muted">${esc(m.detail)}</span>` : ''}</span></label></li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------- Drucken (als PDF sichern)
/** Druckansicht: Einsatzkarte, alle Varianten, Barrierefreiheit und Schachtelinhalt auf einer Seite. */
export function printEinsatz(g) {
  const e = g.einsatz || {};
  document.getElementById('print-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'print-sheet';
  const b = e.barriere || {};
  sheet.innerHTML = `
    <p class="print-brand">Spielekompass · Einsatzkarte</p>
    <h1>${esc(g.title)}</h1>
    <p class="print-meta">${esc(groupLine(g))}</p>
    ${e.kurz ? `<h2>Kurz erklärt</h2><p>${esc(e.kurz)}</p>` : ''}
    ${(g.competences || []).length ? `<h2>Förderziele</h2><p>${esc(g.competences.map(competenceLabel).join(', '))}</p>` : ''}
    ${g.pedagogy ? `<h2>Pädagogisch</h2><p>${esc(g.pedagogy)}</p>` : ''}
    ${e.rolle ? `<h2>Rolle der Anleitung</h2><p>${esc(e.rolle)}</p>` : ''}
    ${e.stolpersteine ? `<h2>Stolpersteine</h2><p>${esc(e.stolpersteine)}</p>` : ''}
    ${(e.fragen || []).length ? `<h2>Reflexionsfragen</h2><ol>${e.fragen.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : ''}
    ${(e.varianten || []).length ? `<h2>Varianten</h2><ul>${e.varianten.map((v) => `<li><strong>${esc(variantLabel(v.stufe))}:</strong> ${esc(v.text)}${v.ziel ? ` <em>(${esc(v.ziel)})</em>` : ''}</li>`).join('')}</ul>` : ''}
    ${Object.keys(b).length ? `<h2>Barrierefreiheit</h2><ul>${BARRIERS.filter((x) => b[x.id]).map((x) => `<li><strong>${esc(x.label)}:</strong> ${esc(LEVEL[b[x.id].stufe].word)}${b[x.id].text ? `, ${esc(b[x.id].text)}` : ''}</li>`).join('')}</ul>${e.anpassung ? `<p><strong>Anpassen:</strong> ${esc(e.anpassung)}</p>` : ''}` : ''}
    ${(e.material || []).length ? `<h2>Inhalt der Schachtel</h2><ul class="print-check">${e.material.map((m) => `<li>☐ ${esc(m.text)}${m.detail ? ` (${esc(m.detail)})` : ''}</li>`).join('')}</ul>` : ''}`;
  document.body.appendChild(sheet);
  document.documentElement.classList.add('is-printing');
  const done = () => { document.documentElement.classList.remove('is-printing'); sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

// ---------------------------------------------------------------- Anpassen
/** Formular zum Anpassen der Einsatzkarte. Liefert true, wenn gespeichert wurde. */
export function openEinsatzForm(store, g) {
  const e = g.einsatz || {};
  const v = (id) => (e.varianten || []).find((x) => x.stufe === id) || {};
  const fields = [
    { name: 'kurz', label: 'Kurz erklärt', type: 'textarea', rows: 3, wide: true },
    { name: 'rolle', label: 'Rolle der Anleitung', type: 'textarea', rows: 2, wide: true },
    { name: 'stolpersteine', label: 'Stolpersteine', type: 'textarea', rows: 2, wide: true },
    { name: 'fragen', label: 'Reflexionsfragen', type: 'textarea', rows: 3, wide: true, hint: 'Eine Frage pro Zeile.' },
    ...VARIANTS.flatMap((x) => [
      { name: `var_${x.id}`, label: `Variante ${x.label}`, type: 'textarea', rows: 2, wide: true, hint: x.id === 'kooperativ' ? 'Leer lassen, wenn es keine gibt.' : '' },
      { name: `ziel_${x.id}`, label: `${x.label}: fördert`, wide: true },
    ]),
    { name: 'anpassung', label: 'Tipps zur Barrierefreiheit', type: 'textarea', rows: 2, wide: true },
    { name: 'material', label: 'Inhalt der Schachtel', type: 'textarea', rows: 5, wide: true, hint: 'Ein Teil pro Zeile, Aufteilung nach „ – “, z. B. „56 Fruchtkarten – je 14 pro Frucht“.' },
  ];
  const values = {
    kurz: e.kurz, rolle: e.rolle, stolpersteine: e.stolpersteine, fragen: (e.fragen || []).join('\n'), anpassung: e.anpassung,
    material: (e.material || []).map((m) => (m.detail ? `${m.text} – ${m.detail}` : m.text)).join('\n'),
    ...Object.fromEntries(VARIANTS.flatMap((x) => [[`var_${x.id}`, v(x.id).text || ''], [`ziel_${x.id}`, v(x.id).ziel || '']])),
  };
  return new Promise((resolve) => {
    let saved = false;
    const dlg = openFormDialog({
      title: 'Einsatzkarte anpassen', subtitle: g.title, fields, values,
      onSubmit: async (data) => {
        await store.update('games', g.id, { einsatz: { ...einsatzFromForm(e, data), edited: true } });
        saved = true;
      },
    });
    dlg.addEventListener('close', () => resolve(saved));
  });
}
