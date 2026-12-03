/**
 * Modul: Einheiten – für Multiplikator:innen in der politischen Bildung.
 * Mehrere Spiele zu einem Ablauf bündeln (Zeitplan, Lernziel, Debriefing-Phasen),
 * als PDF für die Leitung und für Teilnehmende, und alle Spiele der Einheit verleihen.
 * In der Navigation nur in der Perspektive „Politische Bildung“ (statt „Abend“).
 */
import { icon } from '../core/icons.js';
import { esc, plural } from '../core/utils.js';
import { pageHeadHTML, emptyStateHTML, openDialog, confirmDialog, toast } from '../core/ui.js';
import { href } from '../core/router.js';
import { coverHTML, hydrateCovers, canReadClipboard, addUnitFromAnswer } from '../components/game-ui.js';
import { NEW_TITLE, looksLikeAnswer } from '../components/game-data.js';
import {
  SETTINGS, DIMENSIONEN, THEMEN, KONTROVERS, STEPS, settingLabel, dimLabel, themaLabel, polSuitable,
  stepTimes, unitMinutes, unitGames, unitMeta, unitCapacityHint, unitPrompt, isUnitAnswer,
} from '../components/politik-data.js';
import { perspectiveSwitchHTML, printSheet } from '../components/politik-ui.js';
import { openLoanDialog, openReturnDialog } from '../components/play-ui.js';

const kontroversCls = { hoch: 'b-kontrovers-hoch', mittel: 'b-kontrovers-mittel', niedrig: 'b-kontrovers-niedrig' };
const unitBadges = (u) => [
  ...(u.dimensionen || []).map((d) => `<span class="badge b-pol-dim">${esc(dimLabel(d))}</span>`),
  ...(u.themen || []).map((t) => `<span class="badge">${esc(themaLabel(t))}</span>`),
  u.kontrovers ? `<span class="badge ${kontroversCls[u.kontrovers]}">Kontrovers: ${esc(u.kontrovers)}</span>` : '',
].join('');
const playable = (store) => store.list('games').filter((g) => g.title && g.title !== NEW_TITLE)
  .sort((a, b) => Number(polSuitable(b)) - Number(polSuitable(a)) || String(a.title).localeCompare(String(b.title), 'de', { sensitivity: 'base' }));
const fmt = (m) => `${m}`;

// ================================================================= Übersicht
function renderList(root, store) {
  const units = store.list('units').sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const games = store.list('games');
  const suitable = games.filter(polSuitable);
  root.innerHTML = `
    ${perspectiveSwitchHTML(store.settings.perspektive === 'pol' ? 'pol' : 'paed', { attr: 'data-u="persp" data-id' })}
    ${pageHeadHTML({
      eyebrow: 'Spielekompass · Politische Bildung', title: 'Einheiten',
      intro: 'Mehrere Spiele zu einem Ablauf bündeln: mit Zeitplan, Debriefing und Lernziel. Als PDF für dich und für Teilnehmende.',
      actionsHTML: `<button type="button" class="btn btn-primary" data-u="new">${icon('plus')}<span>Neue Einheit</span></button>
        <button type="button" class="btn btn-ghost" data-u="suggest" ${suitable.length ? '' : 'disabled'}>${icon('sparkle')}<span>Von Claude vorschlagen</span></button>`,
    })}
    ${!suitable.length ? `<section class="pol-check"><h3>Noch keine Spiele für politische Bildung</h3>
      <p>Für Einheiten braucht es Spiele mit politischer Einsatzkarte. Lass sie in der Kartei unter „Politische Bildung“ von Claude prüfen.</p>
      <div class="btn-row"><a class="btn btn-ghost" href="${href('games')}">${icon('dice')}<span>Zur Kartei</span></a></div></section>` : ''}
    ${units.length ? `<div class="unit-list">${units.map((u) => `<a class="unit-card" href="${href('einheiten/' + encodeURIComponent(u.id))}" data-unit="${esc(u.id)}">
        <h3>${esc(u.title)}</h3>
        <p class="small muted">${esc(unitMeta(u))}</p>
        <div class="game-badges">${unitBadges(u)}</div>
        <div class="unit-games">${unitGames(u, games).map((g) => coverHTML(g, 'cover-mini')).join('')}</div>
      </a>`).join('')}</div>`
    : emptyStateHTML({
      iconName: 'list', title: 'Noch keine Einheit',
      text: 'Lege eine Einheit selbst an oder lass dir von Claude eine aus deinen geeigneten Spielen vorschlagen, z. B. „90 Minuten Unterricht zu Mehrheit und Minderheit“.',
    })}`;
  hydrateCovers(root);
  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-u]');
    if (!el) return;
    const a = el.dataset.u;
    if (a === 'persp') { await store.setSettings({ perspektive: el.dataset.id === 'pol' ? 'pol' : 'paed' }); if (el.dataset.id !== 'pol') location.hash = href('games'); }
    if (a === 'new') { const u = await openUnitForm(store); if (u) location.hash = href('einheiten/' + u.id); }
    if (a === 'suggest') await openSuggestDialog(store);
  });
}

// ================================================================= Einzelne Einheit
function renderUnit(root, store, id) {
  const u = store.get('units', id);
  if (!u) {
    root.innerHTML = `<a class="back" href="${href('einheiten')}">${icon('chevron-left')}Alle Einheiten</a>
      ${emptyStateHTML({ iconName: 'list', title: 'Einheit nicht gefunden', text: 'Vielleicht wurde sie gelöscht.' })}`;
    return;
  }
  const games = store.list('games');
  const times = stepTimes(u.schritte);
  const hint = unitCapacityHint(u, games);
  root.innerHTML = `
    <div class="detail-top"><a class="back" href="${href('einheiten')}">${icon('chevron-left')}Alle Einheiten</a></div>
    ${pageHeadHTML({
      eyebrow: ['Einheit', u.setting ? settingLabel(u.setting) : `${unitMinutes(u)} Min.`].join(' · '), title: u.title,
      actionsHTML: `<button type="button" class="btn btn-ghost" data-u="edit">${icon('edit')}<span>Bearbeiten</span></button>
        <button type="button" class="btn btn-icon btn-ghost" data-u="delete" aria-label="Einheit löschen">${icon('trash')}</button>`,
    })}
    <section class="panel">
      ${u.lernziel ? `<p class="einsatz-label">Lernziel</p><p>${esc(u.lernziel)}</p>` : ''}
      <div class="game-badges">${[u.alter, u.gruppe, `${unitMinutes(u)} Min.`].filter(Boolean).map((x) => `<span class="badge">${esc(x)}</span>`).join('')}${unitBadges(u)}</div>
    </section>
    <section class="panel"><h2>Ablauf</h2>
      <ol class="unit-flow">${(u.schritte || []).map((s, n) => {
        const g = s.gameId ? store.get('games', s.gameId) : null;
        return `<li class="${g ? 'is-game' : ''}"><span class="unit-time">${fmt(times[n].from)}–${fmt(times[n].to)} Min.</span>
          <h3>${esc(s.titel)}</h3>
          ${g ? `<a class="unit-game" href="${href('games/' + encodeURIComponent(g.id))}">${coverHTML(g, 'cover-mini')}<span><strong>${esc(g.title)}</strong>
            <span class="small muted">${esc([s.intervention ? `Regel-Intervention: ${s.intervention}` : '', g.loan ? `verliehen an ${g.loan.name}` : ''].filter(Boolean).join(' · ') || (g.politik?.kern || ''))}</span></span></a>` : ''}
          ${s.text ? `<p>${esc(s.text)}</p>` : ''}</li>`;
      }).join('')}</ol>
      ${hint ? `<p class="unit-warn">${icon('archive')}<span>${esc(hint)}</span></p>` : ''}
      ${u.material ? `<p class="small muted"><strong>Material:</strong> ${esc(u.material)}</p>` : ''}
    </section>
    <section class="panel"><h2>Für die Einheit</h2>
      <div class="btn-col">
        <button type="button" class="btn btn-primary" data-u="pdf-leitung">${icon('download')}<span>PDF für die Leitung</span></button>
        <button type="button" class="btn btn-ghost" data-u="pdf-tn">${icon('download')}<span>PDF für Teilnehmende</span></button>
        ${unitGames(u, games).length ? `<button type="button" class="btn btn-ghost" data-u="lend">${icon('send')}<span>Spiele der Einheit verleihen</span></button>` : ''}
      </div>
      <p class="small muted">Die Leitungs-Fassung enthält Debriefing-Fragen, Kontroversen, Stolpersteine und deine Rolle. Teilnehmende bekommen Ablauf, Beobachtungsbogen und Urteilsfrage.</p>
    </section>`;
  hydrateCovers(root);
  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-u]');
    if (!el) return;
    const a = el.dataset.u;
    const cur = store.get('units', id);
    if (!cur) return;
    if (a === 'edit') await openUnitForm(store, cur);
    if (a === 'delete') {
      if (!await confirmDialog({ title: 'Einheit löschen?', message: `„${cur.title}“ wird gelöscht. Die Spiele bleiben in der Kartei.`, confirmLabel: 'Löschen', danger: true })) return;
      location.hash = href('einheiten');
      await store.remove('units', id);
      toast('Einheit gelöscht');
    }
    if (a === 'pdf-leitung') printUnit(store, cur, 'leitung');
    if (a === 'pdf-tn') printUnit(store, cur, 'tn');
    if (a === 'lend') openLendDialog(store, cur);
  });
}

// ================================================================= Bearbeiten
/** Formular für eine Einheit mit Ablauf-Schritten. Liefert die gespeicherte Einheit oder null. */
function openUnitForm(store, unit = null) {
  const games = playable(store);
  const u = unit ? structuredClone(unit) : {
    title: '', setting: 'unterricht90', alter: '', gruppe: '', lernziel: '', dimensionen: [], themen: [], kontrovers: '', material: '',
    schritte: [
      { minuten: 10, titel: 'Rahmen setzen', text: 'Wir spielen erst, danach reden wir über Gesellschaft.' },
      { minuten: 25, titel: 'Spiel', text: '', gameId: '' },
      { minuten: 20, titel: 'Debriefing: Erleben und Analysieren', text: '' },
      { minuten: 15, titel: 'Übertragen und Urteilen', text: '' },
    ],
  };
  const chipRow = (name, list, sel, multi = true) => `<div class="chips wrap" data-pick="${name}" data-multi="${multi}">${list.map((x) => `<button type="button" class="chip" data-v="${esc(x.id)}" aria-pressed="${multi ? (sel || []).includes(x.id) : sel === x.id}">${esc(x.label)}</button>`).join('')}</div>`;
  const stepHTML = (s, n) => `<li class="unit-step" data-step="${n}">
    <div class="unit-step-head">
      <label class="unit-min"><span class="visually-hidden">Minuten</span><input type="number" min="1" max="480" inputmode="numeric" name="minuten" value="${esc(String(s.minuten || 10))}"><span class="small muted">Min.</span></label>
      <input type="text" name="titel" maxlength="80" value="${esc(s.titel || '')}" placeholder="Schritt, z. B. Debriefing" aria-label="Titel des Schritts">
      <button type="button" class="btn btn-icon btn-quiet" data-s="up" aria-label="Nach oben" ${n === 0 ? 'disabled' : ''}>${icon('chevron-up')}</button>
      <button type="button" class="btn btn-icon btn-quiet" data-s="del" aria-label="Schritt entfernen">${icon('trash')}</button>
    </div>
    <div class="select-wrap"><select name="gameId" aria-label="Spiel in diesem Schritt"><option value="">Kein Spiel (Gespräch, Methode)</option>${games.map((g) => `<option value="${esc(g.id)}" ${g.id === s.gameId ? 'selected' : ''}>${esc(g.title)}${polSuitable(g) ? '' : ' (nicht politisch geprüft)'}</option>`).join('')}</select></div>
    <input type="text" name="intervention" maxlength="300" value="${esc(s.intervention || '')}" placeholder="Regel-Intervention (optional)" aria-label="Regel-Intervention" ${s.gameId ? '' : 'hidden'}>
    <textarea name="text" rows="2" maxlength="600" placeholder="Was passiert? z. B. Fragen 1–4 aus der politischen Einsatzkarte" aria-label="Beschreibung">${esc(s.text || '')}</textarea>
  </li>`;
  const dlg = openDialog({
    title: unit ? 'Einheit bearbeiten' : 'Neue Einheit', subtitle: '', className: 'sheet-form sheet-unit',
    bodyHTML: `<div class="form-grid">
      <div class="field wide"><label for="u-title">Titel</label><input id="u-title" name="title" maxlength="80" value="${esc(u.title)}" placeholder="z. B. Knappheit: Wer bekommt was?" required></div>
      <div class="field wide"><label for="u-ziel">Lernziel</label><textarea id="u-ziel" name="lernziel" rows="2" maxlength="400" placeholder="Die Teilnehmenden …">${esc(u.lernziel)}</textarea></div>
      <div class="field"><label for="u-alter">Alter</label><input id="u-alter" name="alter" maxlength="30" value="${esc(u.alter)}" placeholder="ab 14 J."></div>
      <div class="field"><label for="u-gruppe">Gruppe</label><input id="u-gruppe" name="gruppe" maxlength="40" value="${esc(u.gruppe)}" placeholder="12–24 Personen"></div>
      <div class="field wide"><p class="field-label">Setting</p>${chipRow('setting', SETTINGS, u.setting, false)}</div>
      <div class="field wide"><p class="field-label">Dimension</p>${chipRow('dimensionen', DIMENSIONEN, u.dimensionen)}</div>
      <div class="field wide"><p class="field-label">Thema</p>${chipRow('themen', THEMEN, u.themen)}</div>
      <div class="field wide"><p class="field-label">Kontroverspotenzial</p>${chipRow('kontrovers', KONTROVERS, u.kontrovers, false)}</div>
      <div class="field wide"><p class="field-label">Ablauf <span class="small muted" data-total></span></p><ol class="unit-steps" data-steps>${u.schritte.map(stepHTML).join('')}</ol>
        <button type="button" class="btn btn-ghost" data-s="add">${icon('plus')}<span>Schritt hinzufügen</span></button></div>
      <div class="field wide"><label for="u-material">Material (optional)</label><textarea id="u-material" name="material" rows="2" maxlength="500" placeholder="z. B. Beobachtungsbögen, Klebepunkte">${esc(u.material || '')}</textarea></div>
    </div>`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
    <button type="button" class="btn btn-primary" data-save>${icon('check')}<span>Speichern</span></button></footer>`);
  const list = dlg.querySelector('[data-steps]');
  // Eingaben der Schritte lesen (die Liste wird beim Hinzufügen/Verschieben neu gezeichnet).
  const readSteps = () => [...list.querySelectorAll('[data-step]')].map((li) => ({
    minuten: Math.min(480, Math.max(1, Number(li.querySelector('[name="minuten"]').value) || 10)),
    titel: li.querySelector('[name="titel"]').value.trim().slice(0, 80),
    gameId: li.querySelector('[name="gameId"]').value,
    intervention: li.querySelector('[name="intervention"]').value.trim().slice(0, 300),
    text: li.querySelector('[name="text"]').value.trim().slice(0, 600),
  }));
  const total = () => { dlg.querySelector('[data-total]').textContent = `· ${readSteps().reduce((n, s) => n + s.minuten, 0)} Min.`; };
  const draw = (steps) => { list.innerHTML = steps.map(stepHTML).join(''); total(); };
  total();
  return new Promise((resolve) => {
    let saved = null;
    dlg.addEventListener('input', (e) => { if (e.target.name === 'minuten') total(); });
    dlg.addEventListener('change', (e) => {
      if (e.target.name === 'gameId') {
        const li = e.target.closest('[data-step]');
        li.querySelector('[name="intervention"]').hidden = !e.target.value;
        const t = li.querySelector('[name="titel"]');
        const g = store.get('games', e.target.value);
        if (g && (!t.value.trim() || t.value.trim() === 'Spiel')) t.value = `Spiel: ${g.title}`;
      }
    });
    dlg.addEventListener('click', async (e) => {
      const pick = e.target.closest('[data-pick] [data-v]');
      if (pick) {
        const box = pick.closest('[data-pick]');
        const on = pick.getAttribute('aria-pressed') !== 'true';
        if (box.dataset.multi !== 'true') box.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        pick.setAttribute('aria-pressed', String(on));
        return;
      }
      const sb = e.target.closest('[data-s]');
      if (sb) {
        const steps = readSteps();
        const n = Number(sb.closest('[data-step]')?.dataset.step);
        if (sb.dataset.s === 'add') steps.push({ minuten: 15, titel: '', text: '', gameId: '' });
        if (sb.dataset.s === 'del') steps.splice(n, 1);
        if (sb.dataset.s === 'up' && n > 0) [steps[n - 1], steps[n]] = [steps[n], steps[n - 1]];
        draw(steps);
        return;
      }
      if (!e.target.closest('[data-save]')) return;
      const title = dlg.querySelector('[name="title"]').value.trim();
      if (!title) { toast('Bitte einen Titel eingeben.', 'danger'); dlg.querySelector('[name="title"]').focus(); return; }
      const sel = (name) => [...dlg.querySelectorAll(`[data-pick="${name}"] [aria-pressed="true"]`)].map((b) => b.dataset.v);
      const data = {
        title: title.slice(0, 80),
        lernziel: dlg.querySelector('[name="lernziel"]').value.trim().slice(0, 400),
        alter: dlg.querySelector('[name="alter"]').value.trim().slice(0, 30),
        gruppe: dlg.querySelector('[name="gruppe"]').value.trim().slice(0, 40),
        material: dlg.querySelector('[name="material"]').value.trim().slice(0, 500),
        setting: sel('setting')[0] || '',
        dimensionen: sel('dimensionen'),
        themen: sel('themen'),
        kontrovers: sel('kontrovers')[0] || '',
        schritte: readSteps().map((s) => ({ ...s, titel: s.titel || 'Schritt' })),
      };
      try {
        saved = unit ? await store.update('units', unit.id, data) : await store.create('units', data);
        toast(unit ? 'Einheit gespeichert' : 'Einheit angelegt');
        dlg.close();
      } catch (err) { toast(err.message, 'danger'); }
    });
    dlg.addEventListener('close', () => resolve(saved));
  });
}

// ================================================================= Von Claude vorschlagen
function openSuggestDialog(store) {
  const games = store.list('games').filter(polSuitable);
  const share = typeof navigator.share === 'function';
  const canPaste = canReadClipboard();
  const dlg = openDialog({
    title: 'Einheit von Claude vorschlagen', subtitle: plural(games.length, 'geeignetes Spiel', 'geeignete Spiele'), className: 'sheet-batch',
    bodyHTML: `
      <p class="hint">Claude plant aus deinen geeigneten Spielen einen Ablauf mit Zeiten, Regel-Interventionen und Debriefing. Ein Text-Auftrag an deine Claude-App, ohne Zusatzkosten. Danach kannst du alles anpassen.</p>
      <div class="form-grid">
        <div class="field wide"><label for="s-thema">Thema oder Lernziel</label><input id="s-thema" name="thema" maxlength="200" placeholder="z. B. Mehrheit und Minderheit"></div>
        <div class="field"><label for="s-alter">Alter</label><input id="s-alter" name="alter" maxlength="30" placeholder="ab 14 J."></div>
        <div class="field"><label for="s-gruppe">Gruppe</label><input id="s-gruppe" name="gruppe" maxlength="40" placeholder="24 Personen"></div>
        <div class="field wide"><label for="s-setting">Setting</label><div class="select-wrap"><select id="s-setting" name="setting"><option value="">egal</option>${SETTINGS.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join('')}</select></div></div>
      </div>
      <ol class="recog-steps">
        <li><h3>Auftrag an Claude geben</h3><div class="btn-row">
          ${share ? `<button type="button" class="btn btn-primary" data-r="share">${icon('share')}<span>An Claude teilen</span></button>` : ''}
          <button type="button" class="btn ${share ? 'btn-ghost' : 'btn-primary'}" data-r="copy">${icon('copy')}<span>Auftrag kopieren</span></button></div></li>
        <li><h3>Antwort von Claude hier einfügen</h3>
          <div class="field"><label for="unit-answer" class="visually-hidden">Antwort von Claude</label><textarea id="unit-answer" rows="5" data-r-answer placeholder="Die komplette Antwort mit dem JSON-Block einfügen"></textarea></div>
          <div class="btn-row">
            ${canPaste ? `<button type="button" class="btn btn-primary" data-r="paste">${icon('upload')}<span>Aus Zwischenablage übernehmen</span></button>` : ''}
            <button type="button" class="btn ${canPaste ? 'btn-ghost' : 'btn-primary'}" data-r="apply">${icon('check')}<span>Einheit übernehmen</span></button></div></li>
      </ol>`,
  });
  const prompt = () => unitPrompt(games, Object.fromEntries(['thema', 'alter', 'gruppe', 'setting'].map((k) => [k, dlg.querySelector(`[name="${k}"]`).value.trim()])));
  const answer = dlg.querySelector('[data-r-answer]');
  const apply = async (raw) => {
    if (!looksLikeAnswer(raw) || !isUnitAnswer(raw)) throw new Error('Das ist keine Antwort auf den Einheiten-Auftrag. In Claude bei der Antwort auf „Kopieren“ tippen.');
    const u = await addUnitFromAnswer(store, raw);
    dlg.close();
    toast(`Einheit „${u.title}“ angelegt`);
    location.hash = href('einheiten/' + u.id);
  };
  dlg.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-r]');
    if (!el) return;
    try {
      if (el.dataset.r === 'share') { try { await navigator.share({ text: prompt(), title: 'Einheit planen' }); } catch (err) { if (err.name !== 'AbortError') throw new Error('Teilen nicht möglich – bitte „Auftrag kopieren“ verwenden.'); } }
      if (el.dataset.r === 'copy') { await navigator.clipboard.writeText(prompt()); toast('Auftrag kopiert – in Claude einfügen'); }
      if (el.dataset.r === 'paste') { answer.value = await navigator.clipboard.readText(); await apply(answer.value); }
      if (el.dataset.r === 'apply') { if (!answer.value.trim()) throw new Error('Bitte zuerst die Antwort von Claude einfügen.'); await apply(answer.value); }
    } catch (err) { toast(err.message || 'Das hat nicht geklappt.', 'danger'); }
  });
}

// ================================================================= Verleihen
function openLendDialog(store, u) {
  const dlg = openDialog({ title: 'Spiele der Einheit verleihen', subtitle: u.title, className: 'sheet-korb', bodyHTML: '<div data-lend></div>' });
  const body = dlg.querySelector('[data-lend]');
  const draw = () => {
    const games = unitGames(u, store.list('games'));
    body.innerHTML = `<p class="hint small">Für Seminarteilnehmende oder Kolleg:innen: jedes Spiel einzeln verleihen, die Erinnerung läuft wie gewohnt.</p>
      <ul class="korb-list">${games.map((g) => `<li class="korb-item">${coverHTML(g, 'cover-mini')}
        <div><strong>${esc(g.title)}</strong><br><span class="small muted">${esc(g.loan ? `verliehen an ${g.loan.name}` : 'in deiner Sammlung')}</span></div>
        ${g.loan ? `<button type="button" class="btn btn-ghost" data-l="back" data-id="${esc(g.id)}">${icon('check')}<span>Ist zurück</span></button>`
          : `<button type="button" class="btn btn-primary" data-l="lend" data-id="${esc(g.id)}">${icon('send')}<span>Verleihen</span></button>`}</li>`).join('')}</ul>`;
    hydrateCovers(body);
  };
  draw();
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-l]');
    if (!b) return;
    const g = store.get('games', b.dataset.id);
    if (!g) return;
    dlg.close();
    if (b.dataset.l === 'lend') openLoanDialog(store, g); else await openReturnDialog(store, g);
  });
}

// ================================================================= Drucken
/** PDF der Einheit: „leitung“ mit allen Debriefing-Fragen und Hinweisen, „tn“ für Teilnehmende ohne Lösungen. */
function printUnit(store, u, kind) {
  const times = stepTimes(u.schritte);
  const games = unitGames(u, store.list('games'));
  const lead = kind === 'leitung';
  const flow = `<table class="print-flow">${(u.schritte || []).map((s, n) => {
    const g = s.gameId ? store.get('games', s.gameId) : null;
    return `<tr><td class="t">${times[n].from}–${times[n].to} Min.</td><td><strong>${esc(s.titel)}</strong>${g ? ` · ${esc(g.title)}` : ''}${lead && s.intervention ? `<br><em>Regel-Intervention: ${esc(s.intervention)}</em>` : ''}${s.text && (lead || !/frage|debriefing/i.test(s.titel)) ? `<br>${esc(s.text)}` : ''}</td></tr>`;
  }).join('')}</table>`;
  const perGame = lead ? games.filter(polSuitable).map((g) => {
    const p = g.politik;
    return `<div class="print-game"><h2>${esc(g.title)}</h2>
      ${p.kern ? `<p><em>${esc(p.kern)}</em></p>` : ''}
      ${STEPS.map((s) => ((p.debriefing?.[s.id] || []).length ? `<h3>${esc(s.label)}</h3><ol>${p.debriefing[s.id].map((q) => `<li>${esc(q.frage)}${q.ziel ? `<br><em>Ziel: ${esc(q.ziel)}</em>` : ''}</li>`).join('')}</ol>` : '')).join('')}
      ${p.nachfrage ? `<p><strong>Gute Nachfrage:</strong> ${esc(p.nachfrage)}</p>` : ''}
      ${p.kontroversen ? `<p><strong>Kontroversen:</strong> ${esc(p.kontroversen)}</p>` : ''}
      ${p.leitung ? `<p><strong>Rolle der Leitung:</strong> ${esc(p.leitung)}</p>` : ''}</div>`;
  }).join('') : '';
  // Urteilsfrage für Teilnehmende: die erste aus den Spielen der Einheit.
  const urteil = games.map((g) => g.politik?.debriefing?.urteilen?.[0]?.frage).find(Boolean) || 'Wie beurteilst du, was im Spiel passiert ist? Nenne ein Kriterium, nach dem du urteilst.';
  const observe = games.length ? `<h2>Beobachtungsbogen</h2><table class="print-observe"><tr><th>Person</th><th>Spricht viel / wenig</th><th>Wird überzeugt von / setzt sich durch</th></tr>${'<tr><td></td><td></td><td></td></tr>'.repeat(6)}</table>` : '';
  printSheet(`
    <p class="print-brand">Spielekompass · Politische Bildung · ${lead ? 'Für die Leitung' : 'Für Teilnehmende'}</p>
    <h1>${esc(u.title)}</h1>
    <p class="print-meta">${esc(unitMeta(u))}</p>
    ${lead && u.lernziel ? `<h2>Lernziel</h2><p>${esc(u.lernziel)}</p>` : ''}
    <h2>Ablauf</h2>${flow}
    ${lead && u.material ? `<p><strong>Material:</strong> ${esc(u.material)}</p>` : ''}
    ${lead ? perGame : `${observe}<h2>Deine Urteilsfrage</h2><p class="print-q">${esc(urteil)}</p><div class="print-lines"><i></i><i></i><i></i><i></i></div>`}`, 'print-unit');
}

export default {
  id: 'einheiten',
  title: 'Einheiten',
  icon: 'list',
  group: 'play',
  perspective: 'pol',
  status: 'ready',
  render(root, { store, params }) {
    if (params[0]) renderUnit(root, store, params[0]);
    else renderList(root, store);
  },
};

