/**
 * Spielekompass: Kurzanleitung im Spiel ansehen, als PDF sichern und anpassen.
 * Daten und Auftrag an Claude stehen in anleitung.js.
 */
import { icon } from '../core/icons.js';
import { esc } from '../core/utils.js';
import { openFormDialog } from '../core/ui.js';
import { playersText, durationText, ageText } from './game-data.js';
import { hasAnleitung, anleitungFromForm } from './anleitung.js';

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const steps = (list, tag = 'ol') => (list || []).length ? `<${tag}>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</${tag}>` : '';
const block = (title, body) => (body ? `<div class="anleitung-block"><h3>${esc(title)}</h3>${body}</div>` : '');

/**
 * Kurzanleitung als ausklappbarer Abschnitt (zugeklappt, ein Tipp öffnet sie).
 * Ohne Kurzanleitung: Knopf „Mit Claude erstellen“.
 */
export function anleitungHTML(g) {
  const a = g.anleitung || {};
  const has = hasAnleitung(g);
  return `<details class="panel game-fold game-anleitung" aria-label="Kurzanleitung" data-anleitung>
    <summary><h2>Kurzanleitung</h2><span class="small muted">${esc(has ? 'Ziel, Aufbau, Zug, Spielende' : 'noch keine')}</span>${icon('chevron-down', 'fold-icon')}</summary>
    ${has ? `<div class="anleitung-body">
      ${block('Spielziel', a.ziel ? `<p>${esc(a.ziel)}</p>` : '')}
      ${block('Aufbau', steps(a.aufbau))}
      ${block('Dein Zug', steps(a.zug))}
      ${block('Spielende und Wertung', a.ende ? `<p>${esc(a.ende)}</p>` : '')}
      ${block('Oft vergessen', steps(a.vergessen, 'ul'))}
      ${a.quelle ? `<p class="small anleitung-source"><a href="${esc(a.quelle)}" target="_blank" rel="noopener noreferrer">${icon('links')}<span>Offizielle Spielregel (${esc(hostOf(a.quelle))})</span></a></p>` : ''}
      ${a.edited ? '' : '<p class="hint small">Von Claude zusammengefasst. Im Zweifel gilt die Spielregel.</p>'}
    </div>
    <div class="btn-row anleitung-actions">
      <button type="button" class="btn btn-ghost" data-g="anleitung-print">${icon('download')}<span>Als PDF sichern</span></button>
      <button type="button" class="btn btn-quiet" data-g="anleitung-edit">${icon('edit')}<span>Anpassen</span></button>
      <button type="button" class="btn btn-quiet" data-g="anleitung-make">${icon('sparkle')}<span>Neu erstellen</span></button>
    </div>` : `<div class="btn-row anleitung-actions">
      <button type="button" class="btn btn-primary" data-g="anleitung-make">${icon('sparkle')}<span>Kurzanleitung mit Claude erstellen</span></button>
    </div>
    <p class="hint small">Spielziel, Aufbau, Zugablauf, Spielende und oft vergessene Regeln auf einer Seite, zum Schnelleinstieg. Für die ganze Sammlung auf einmal kann Claude im Chat eine Antwort-Datei schreiben, die du über „Kartei einspielen“ übernimmst.</p>`}
  </details>`;
}

/** Druckansicht der Kurzanleitung (im Druckdialog „Als PDF sichern“ wählen). */
export function printAnleitung(g) {
  const a = g.anleitung || {};
  document.getElementById('print-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'print-sheet';
  sheet.className = 'print-anleitung';
  const meta = [playersText(g), durationText(g), ageText(g)].filter(Boolean).join(' · ');
  sheet.innerHTML = `
    <p class="print-brand">Spielekompass · Kurzanleitung</p>
    <h1>${esc(g.title)}</h1>
    ${meta ? `<p class="print-meta">${esc(meta)}</p>` : ''}
    ${a.ziel ? `<h2>Spielziel</h2><p>${esc(a.ziel)}</p>` : ''}
    ${(a.aufbau || []).length ? `<h2>Aufbau</h2>${steps(a.aufbau)}` : ''}
    ${(a.zug || []).length ? `<h2>Dein Zug</h2>${steps(a.zug)}` : ''}
    ${a.ende ? `<h2>Spielende und Wertung</h2><p>${esc(a.ende)}</p>` : ''}
    ${(a.vergessen || []).length ? `<h2>Oft vergessen</h2>${steps(a.vergessen, 'ul')}` : ''}
    <p class="print-foot">Kurzfassung zum Schnelleinstieg, ersetzt nicht die Spielregel.${a.quelle ? ` Spielregel: ${esc(a.quelle)}` : ''}</p>`;
  document.body.appendChild(sheet);
  // Der Dateiname der PDF kommt in vielen Browsern aus dem Seitentitel.
  const title = document.title;
  document.title = `Kurzanleitung ${g.title}`;
  document.documentElement.classList.add('is-printing');
  const done = () => {
    document.documentElement.classList.remove('is-printing');
    document.title = title;
    sheet.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

/** Formular zum Anpassen der Kurzanleitung. Liefert true, wenn gespeichert wurde. */
export function openAnleitungForm(store, g) {
  const a = g.anleitung || {};
  const fields = [
    { name: 'ziel', label: 'Spielziel', type: 'textarea', rows: 2, wide: true },
    { name: 'aufbau', label: 'Aufbau', type: 'textarea', rows: 5, wide: true, hint: 'Ein Schritt pro Zeile.' },
    { name: 'zug', label: 'Dein Zug', type: 'textarea', rows: 5, wide: true, hint: 'Ein Schritt pro Zeile.' },
    { name: 'ende', label: 'Spielende und Wertung', type: 'textarea', rows: 3, wide: true },
    { name: 'vergessen', label: 'Oft vergessen', type: 'textarea', rows: 4, wide: true, hint: 'Eine Regel pro Zeile.' },
    { name: 'quelle', label: 'Link zur Spielregel', wide: true, hint: 'Nur https-Adressen.' },
  ];
  const values = {
    ziel: a.ziel, ende: a.ende, quelle: a.quelle,
    aufbau: (a.aufbau || []).join('\n'), zug: (a.zug || []).join('\n'), vergessen: (a.vergessen || []).join('\n'),
  };
  return new Promise((resolve) => {
    let saved = false;
    const dlg = openFormDialog({
      title: 'Kurzanleitung anpassen', subtitle: g.title, fields, values,
      onSubmit: async (data) => {
        await store.update('games', g.id, { anleitung: { ...anleitungFromForm(a, data), edited: true } });
        saved = true;
      },
    });
    dlg.addEventListener('close', () => resolve(saved));
  });
}
