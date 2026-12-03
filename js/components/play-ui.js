/**
 * Spielekompass: Bausteine der Oberfläche rund ums Spielen
 * - Personen und Gruppen antippen (und neu anlegen)
 * - Verleihen
 * - „Heute gespielt“
 * - „Was spiele ich heute?“
 */
import { icon } from '../core/icons.js';
import { esc, plural, todayISO, formatDate } from '../core/utils.js';
import { decodeAnfrage, findGame, acceptAnfrage, anfrageItems } from './verleih.js';
import { openDialog, toast } from '../core/ui.js';
import { navigate } from '../core/router.js';
import { coverHTML, hydrateCovers } from './game-ui.js';
import { materialChecklistHTML, printEinsatz } from './einsatz-ui.js';
import { playersText, durationText, ageText } from './game-data.js';
import {
  sortPeople, LOAN_REMIND, DEFAULT_REMIND, playStats, daysSince, agoText, TONIGHT_TIMES, tonightCandidates, pickRandom,
  measuredDurations, estimateDuration, aboutText, addLoanLog, loanOverview, shortDate,
} from './play-data.js';

// ================================================================= Personen und Gruppen
/** Chips zum Antippen. selected = Kennungen; data-person trägt die Kennung. */
export function peopleChipsHTML(people, selected = [], { kind = null, addLabel = '+ Neu' } = {}) {
  const list = sortPeople(people.filter((p) => !kind || p.kind === kind));
  return `<div class="chips wrap people-chips">
    ${list.map((p) => `<button type="button" class="chip" data-person="${esc(p.id)}" aria-pressed="${selected.includes(p.id)}">${p.kind === 'group' ? icon('users') : ''}${esc(p.name)}</button>`).join('')}
    <button type="button" class="chip chip-more" data-person-new>${esc(addLabel)}</button>
  </div>
  <form class="person-new" data-person-form hidden>
    <label class="visually-hidden" for="person-name">Name</label>
    <input id="person-name" name="name" type="text" maxlength="60" placeholder="${kind === 'group' ? 'Name der Gruppe, z. B. Jugendgruppe Di' : 'Name, z. B. Anna'}" autocomplete="off">
    <button type="submit" class="btn btn-primary">${icon('plus')}<span>Anlegen</span></button>
  </form>`;
}

/**
 * Verbindet die Chips in einem Container mit dem Speicher.
 * onChange(ids) wird bei jeder Auswahl aufgerufen; multi = mehrere gleichzeitig.
 */
export function wirePeople(store, container, { kind = 'person', multi = true, selected = [], onChange = () => {} } = {}) {
  let ids = [...selected];
  const draw = () => {
    const host = container.querySelector('[data-people]');
    host.innerHTML = peopleChipsHTML(store.list('people'), ids, { kind: kind === 'any' ? null : kind });
  };
  draw();
  container.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-person]');
    if (chip && container.contains(chip)) {
      const id = chip.dataset.person;
      ids = ids.includes(id) ? ids.filter((x) => x !== id) : multi ? [...ids, id] : [id];
      draw();
      onChange(ids);
    }
    if (e.target.closest('[data-person-new]')) {
      const form = container.querySelector('[data-person-form]');
      form.hidden = false;
      form.querySelector('input').focus();
    }
  });
  container.addEventListener('submit', async (e) => {
    if (!e.target.matches('[data-person-form]')) return;
    e.preventDefault();
    const name = String(new FormData(e.target).get('name') || '').trim().slice(0, 60);
    if (!name) return;
    const existing = store.list('people').find((p) => p.name.toLowerCase() === name.toLowerCase());
    const person = existing || await store.create('people', { name, kind: kind === 'any' ? 'person' : kind });
    ids = multi ? [...new Set([...ids, person.id])] : [person.id];
    draw();
    onChange(ids);
  });
  return { get: () => ids };
}

export const personName = (store, id) => store.get('people', id)?.name || '';

// ================================================================= Verleihen
export function openLoanDialog(store, game) {
  const loan = game.loan || null;
  let remind = loan?.remindDays ?? DEFAULT_REMIND;
  let who = loan?.personId ? [loan.personId] : [];
  const dlg = openDialog({
    title: loan ? 'Verleih ändern' : 'Verleihen',
    subtitle: game.title,
    className: 'sheet-loan',
    bodyHTML: `
      <p class="field-label">An wen?</p>
      <div data-people></div>
      <p class="field-label">Erinnern nach</p>
      <div class="chips wrap" data-remind>${LOAN_REMIND.map((r) => `<button type="button" class="chip" data-days="${r.days}" aria-pressed="${r.days === remind}">${esc(r.label)}</button>`).join('')}</div>
      <p class="hint small">Das Datum ist ${loan ? 'der Tag des Verleihens' : 'heute'}. Die Namen bleiben nur auf diesem Gerät.</p>
      ${!loan && (game.einsatz?.material || []).length ? `<p class="field-label">Vollständig bei Ausgabe?</p>
        ${materialChecklistHTML(game, 'ausgabe')}
        <p class="hint small">Was fehlt, abhaken entfernen. Das steht dann bei der Rückgabe dabei.</p>` : ''}
      ${game.einsatz ? `<div class="btn-row"><button type="button" class="btn btn-ghost" data-loan-print>${icon('download')}<span>Einsatzkarte als PDF mitgeben</span></button></div>` : ''}`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
    <button type="button" class="btn btn-primary" data-loan-save disabled>${icon('check')}<span>Verleihen</span></button></footer>`);
  const save = dlg.querySelector('[data-loan-save]');
  const sync = () => {
    save.disabled = !who.length;
    save.querySelector('span').textContent = who.length ? `Verliehen an ${personName(store, who[0])}` : 'Person wählen';
  };
  wirePeople(store, dlg.querySelector('.sheet-body'), { kind: 'any', multi: false, selected: who, onChange: (ids) => { who = ids; sync(); } });
  sync();
  dlg.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-days]');
    if (d) {
      remind = Number(d.dataset.days);
      dlg.querySelectorAll('[data-days]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === remind)));
    }
    if (e.target.closest('[data-loan-print]')) printEinsatz(store.get('games', game.id) || game);
    if (e.target.closest('[data-loan-save]') && who.length) {
      // Ausgabe-Check: was beim Verleihen schon fehlte (nicht abgehakt), wandert mit zum Verleih.
      const boxes = [...dlg.querySelectorAll('input[name="ausgabe"]')];
      const fehlt = boxes.filter((b) => !b.checked).map((b) => game.einsatz.material[Number(b.value)]?.text).filter(Boolean);
      const check = boxes.length ? { ausgabe: { at: todayISO(), fehlt } } : loan?.ausgabe ? { ausgabe: loan.ausgabe } : {};
      await store.update('games', game.id, {
        loan: { personId: who[0], name: personName(store, who[0]), since: loan?.since || todayISO(), remindDays: remind, snoozeUntil: null, until: loan?.until || null, ...check },
      });
      dlg.close();
      toast(`Verliehen an ${personName(store, who[0])}`);
    }
  });
}

// ================================================================= Ausleihanfrage über den Verleih-Link
/** Zeigt eine Anfrage aus einer Nachricht (Code) und trägt sie auf Wunsch als Verleih ein. */
export async function openAnfrageDialog(store, code) {
  let a;
  try { a = await decodeAnfrage(code); } catch (err) { toast(err.message, 'danger'); return null; }
  const kurz = (iso) => formatDate(iso, { day: 'numeric', month: 'long' });
  // Jedes Spiel der Anfrage (eines oder mehrere aus dem Ausleihkorb) mit dem passenden Spiel der Kartei.
  const rows = anfrageItems(a).map((item, i) => {
    const game = findGame(store, { ...a, ...item });
    const busy = !!(game?.loan && game.loan.name !== a.name);
    return { i, item, game, busy, same: !!(game?.loan && !busy) };
  });
  const multi = rows.length > 1;
  const note = (r) => (!r.game ? '<span class="badge due-danger">Gibt es in deiner Kartei nicht mehr</span>'
    : r.busy ? `<span class="badge due-warn">Gerade verliehen an ${esc(r.game.loan.name)}${multi ? '' : '. „Annehmen“ ersetzt diesen Eintrag.'}</span>`
      : r.same ? '<span class="badge due-warn">Schon an diese Person verliehen.</span>' : '');
  const dlg = openDialog({
    title: multi ? 'Gesammelte Ausleihanfrage' : 'Ausleihanfrage',
    subtitle: multi ? `${rows.length} Spiele` : (a.gameTitle || rows[0].game?.title || ''),
    className: 'sheet-anfrage',
    bodyHTML: multi ? `
      <p><strong>${esc(a.name)}</strong> möchte diese Spiele ausleihen,<br>vom ${esc(kurz(a.von))} bis ${esc(kurz(a.bis))}:</p>
      <ul class="anfrage-list">${rows.map((r) => `<li><label class="anfrage-item ${r.game ? '' : 'is-missing'}">
        <input type="checkbox" data-anfrage-item="${r.i}" ${r.game ? 'checked' : 'disabled'}>
        <span><strong>${esc(r.game?.title || r.item.gameTitle)}</strong>${note(r) ? `<br>${note(r)}` : ''}</span></label></li>`).join('')}</ul>
      ${a.nachricht ? `<p><q>${esc(a.nachricht)}</q></p>` : ''}
      <p class="hint small">Hake ab, was du verleihst. Bereits verliehene Spiele werden dabei auf ${esc(a.name)} umgetragen. Eine Antwort schickst du selbst, z. B. in derselben Unterhaltung. Wer deinen Verleih-Link hat, sieht die Änderung, sobald du ihn aktualisierst.</p>`
      : `
      <p><strong>${esc(a.name)}</strong> möchte <strong>${esc(rows[0].game?.title || a.gameTitle)}</strong> ausleihen,<br>vom ${esc(kurz(a.von))} bis ${esc(kurz(a.bis))}.</p>
      ${a.nachricht ? `<p><q>${esc(a.nachricht)}</q></p>` : ''}
      ${note(rows[0]) ? `<p>${note(rows[0])}</p>` : ''}
      <p class="hint small">Annehmen trägt den Verleih mit Rückgabedatum ein. Eine Antwort an ${esc(a.name)} schickst du selbst, z. B. in derselben Unterhaltung. Wer deinen Verleih-Link hat, sieht die Änderung, sobald du ihn aktualisierst.</p>`,
  });
  const any = rows.some((r) => r.game);
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Später</button>
    ${any ? `<button type="button" class="btn btn-primary" data-anfrage-ok>${icon('check')}<span></span></button>` : ''}</footer>`);
  const ok = dlg.querySelector('[data-anfrage-ok]');
  const chosen = () => (multi ? rows.filter((r) => r.game && dlg.querySelector(`[data-anfrage-item="${r.i}"]`)?.checked) : rows.filter((r) => r.game));
  const sync = () => {
    if (!ok) return;
    const n = chosen().length;
    ok.disabled = !n;
    ok.querySelector('span').textContent = multi ? (n ? `${plural(n, 'Spiel', 'Spiele')} verleihen` : 'Nichts ausgewählt') : 'Annehmen und verleihen';
  };
  sync();
  dlg.addEventListener('change', sync);
  ok?.addEventListener('click', async () => {
    ok.disabled = true;
    try {
      const done = [];
      for (const r of chosen()) done.push(await acceptAnfrage(store, a, r.item));
      dlg.close();
      toast(done.length === 1 ? `${done[0].title}: verliehen an ${a.name} bis ${kurz(a.bis)}` : `${plural(done.length, 'Spiel', 'Spiele')} verliehen an ${a.name} bis ${kurz(a.bis)}`);
    } catch (err) {
      toast(err.message, 'danger');
      ok.disabled = false;
    }
  });
  return dlg;
}

/**
 * Spiel ist zurück. extra.note = Notiz zu fehlenden Teilen (ersetzt die bisherige, leer = alles da),
 * extra.feedback = Rückmeldung des Gastes (wird beim Spiel gesammelt).
 */
export async function returnLoan(store, game, extra = null) {
  const patch = { loan: null, loanLog: addLoanLog(game) };
  if (extra) {
    patch.missingNote = String(extra.note || '').trim().slice(0, 500);
    const text = String(extra.feedback || '').trim().slice(0, 800);
    if (text) patch.feedback = [...(game.feedback || []), { date: todayISO(), name: game.loan?.name || '', text }].slice(-20);
  }
  await store.update('games', game.id, patch);
  toast(`${game.title} ist zurück`);
}

/** Dialog „Ist zurück“: Notiz zu fehlenden Teilen und Rückmeldung, dann zurück in die Sammlung. Liefert true, wenn zurückgegeben. */
export function openReturnDialog(store, game) {
  const loan = game.loan || {};
  const fehlt = loan.ausgabe?.fehlt || [];
  const dlg = openDialog({
    title: `${game.title} ist zurück`,
    subtitle: [loan.name ? `von ${loan.name}` : '', loan.since ? `seit ${shortDate(loan.since)}` : ''].filter(Boolean).join(' · '),
    className: 'sheet-return',
    bodyHTML: `
      <div class="field"><label for="ret-note">Notiz zu fehlenden Teilen</label>
        <textarea id="ret-note" rows="3" data-ret-note placeholder="z. B. 1 Banane fehlt, Ersatz angefragt">${esc(game.missingNote || '')}</textarea>
        ${fehlt.length ? `<p class="hint small">Bei der Ausgabe fehlte schon: ${esc(fehlt.join(', '))}</p>` : '<p class="hint small">Leer lassen, wenn alles da ist.</p>'}</div>
      <div class="field"><label for="ret-feedback">Rückmeldung</label>
        <textarea id="ret-feedback" rows="3" data-ret-feedback placeholder="z. B. Hat mit 24 Kindern in 4 Gruppen gut funktioniert, Variante Kooperativ."></textarea>
        <p class="hint small">Was hat ${esc(loan.name || 'der Gast')} erzählt? Wird beim Spiel unter der Einsatzkarte gesammelt.</p></div>`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
    <button type="button" class="btn btn-primary" data-ret-save>${icon('check')}<span>Zurück in die Sammlung</span></button></footer>`);
  return new Promise((resolve) => {
    let done = false;
    dlg.querySelector('[data-ret-save]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const g = store.get('games', game.id) || game;
      if (g.loan) await returnLoan(store, g, { note: dlg.querySelector('[data-ret-note]').value, feedback: dlg.querySelector('[data-ret-feedback]').value });
      done = true;
      dlg.close();
    });
    dlg.addEventListener('close', () => resolve(done));
  });
}

// ================================================================= Ausleihliste
/** Inhalt der Ausleihliste: wer hat was seit wann, bis wann, und frühere Ausleihen. */
export function loanListHTML(store) {
  const { aktuell, frueher } = loanOverview(store.list('games'));
  const row = ({ game: g, loan: l, days, overdue, due }) => `<li class="loan-row" data-loan-row="${esc(g.id)}">
      <button type="button" class="loan-row-main" data-loan-open="${esc(g.id)}">
        <strong>${esc(g.title)}</strong>
        <span>bei <strong>${esc(l.name || 'unbekannt')}</strong></span>
        <span class="small muted">seit ${esc(shortDate(l.since))}${days != null ? ` (${esc(agoText(days))})` : ''}${l.until ? ` · zurück bis ${esc(shortDate(l.until))}` : ''}${l.viaLink ? ' · über den Verleih-Link' : ''}</span>
        ${overdue ? '<span class="badge due-danger">Rückgabe überfällig</span>' : due ? '<span class="badge due-warn">Erinnerung fällig</span>' : ''}
      </button>
      <button type="button" class="btn btn-ghost btn-small" data-loan-back="${esc(g.id)}">${icon('check')}<span>Ist zurück</span></button>
    </li>`;
  const old = frueher.slice(0, 30).map((e) => `<li class="loan-row is-past">
      <button type="button" class="loan-row-main" data-loan-open="${esc(e.game.id)}">
        <strong>${esc(e.game.title)}</strong>
        <span>${esc(e.name || 'unbekannt')}</span>
        <span class="small muted">${esc(shortDate(e.since))} bis ${esc(shortDate(e.back))}</span>
      </button>
    </li>`).join('');
  return `
    <p class="small muted" data-loan-count>${aktuell.length ? `${esc(plural(aktuell.length, 'Spiel ist', 'Spiele sind'))} gerade verliehen.` : 'Gerade ist kein Spiel verliehen.'}</p>
    ${aktuell.length ? `<ul class="loan-list">${aktuell.map(row).join('')}</ul>` : ''}
    ${old ? `<h3 class="field-label">Früher ausgeliehen</h3><ul class="loan-list">${old}</ul>` : ''}
    <p class="hint small">Die Liste bleibt nur auf diesem Gerät. Verleihen kannst du über „Verleihen“ beim Spiel oder eine Anfrage aus dem Verleih-Link.${frueher.length ? '' : ' Zurückgegebene Spiele erscheinen ab jetzt unter „Früher ausgeliehen“.'}</p>`;
}

/** Öffnet die Ausleihliste als eigenes Fenster. */
export function openLoanListDialog(store) {
  const dlg = openDialog({ title: 'Ausleihliste', subtitle: 'Wer hat was und seit wann?', className: 'sheet-loanlist', bodyHTML: loanListHTML(store) });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot"><span class="spacer"></span>
    <button type="button" class="btn btn-primary" data-close>Schließen</button></footer>`);
  const body = dlg.querySelector('.sheet-body');
  dlg.addEventListener('click', async (e) => {
    const back = e.target.closest('[data-loan-back]');
    if (back) {
      const g = store.get('games', back.dataset.loanBack);
      if (g?.loan && await openReturnDialog(store, g)) body.innerHTML = loanListHTML(store);
      return;
    }
    const open = e.target.closest('[data-loan-open]');
    if (open) { dlg.close(); navigate('games/' + open.dataset.loanOpen); }
  });
  return dlg;
}

// ================================================================= Heute gespielt
const PLAY_MINUTES = [15, 30, 45, 60, 90, 120, 150, 180, 240];
/** Trägt ein Spiel sofort ins Protokoll ein und öffnet danach (optional) „Wer war dabei?“. */
export async function playedToday(store, game, { ask = true } = {}) {
  const play = await store.create('plays', { gameId: game.id, date: todayISO(), people: [], names: [] });
  if (ask) openPlayedDialog(store, play.id, { justCreated: true });
  else toast(`${game.title}: heute gespielt`);
  return play;
}

export function openPlayedDialog(store, playId, { justCreated = false } = {}) {
  const play = store.get('plays', playId);
  const game = store.get('games', play?.gameId);
  if (!play) return;
  const dlg = openDialog({
    title: justCreated ? 'Eingetragen' : 'Gespielt',
    subtitle: `${game?.title || 'Spiel'} · ${play.date === todayISO() ? 'heute' : play.date.split('-').reverse().join('.')}`,
    className: 'sheet-played',
    bodyHTML: `<p class="field-label">Wer war dabei? <span class="muted small">(optional)</span></p>
      <div data-people></div>
      <p class="field-label">Wie lange habt ihr gespielt? <span class="muted small">(optional, mit Aufbau, ohne Erklären)</span></p>
      <div class="chips wrap" data-play-mins>${PLAY_MINUTES.map((m) => `<button type="button" class="chip" data-mins="${m}" aria-pressed="${play.minutes === m}">${esc(aboutText(m).replace('ca. ', ''))}</button>`).join('')}</div>
      <label class="field play-mins-own"><span class="field-label">oder genau (Min.)</span>
        <input type="number" inputmode="numeric" min="0" max="1440" name="minutes" data-play-min value="${play.minutes && !PLAY_MINUTES.includes(play.minutes) ? play.minutes : ''}"></label>
      <p class="hint small">Aus diesen Zeiten lernt der Abend-Planer, wie lange ihr wirklich braucht.</p>`,
  });
  dlg.querySelector('.sheet-inner').insertAdjacentHTML('beforeend', `<footer class="sheet-foot">
    <button type="button" class="btn btn-danger-quiet" data-play-del>${icon(justCreated ? 'undo' : 'trash')}<span>${justCreated ? 'Rückgängig' : 'Löschen'}</span></button>
    <span class="spacer"></span><button type="button" class="btn btn-primary" data-close>Fertig</button></footer>`);
  wirePeople(store, dlg.querySelector('.sheet-body'), {
    kind: 'any', multi: true, selected: play.people || [],
    onChange: (ids) => store.update('plays', playId, { people: ids }),
  });
  const setMinutes = async (m) => {
    const minutes = Number.isFinite(m) && m >= 3 && m <= 1440 ? Math.round(m) : null;
    await store.update('plays', playId, { minutes });
    dlg.querySelectorAll('[data-mins]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.mins) === minutes)));
  };
  dlg.querySelector('[data-play-min]').addEventListener('change', (e) => setMinutes(Number.parseInt(e.target.value, 10)));
  dlg.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-mins]');
    if (chip) {
      const m = Number(chip.dataset.mins);
      dlg.querySelector('[data-play-min]').value = '';
      await setMinutes(store.get('plays', playId)?.minutes === m ? NaN : m);
    }
    if (e.target.closest('[data-play-del]')) {
      await store.remove('plays', playId);
      dlg.close();
      toast(justCreated ? 'Wieder ausgetragen' : 'Eintrag gelöscht');
    }
  });
}

/** Text „5× gespielt · zuletzt 14.11. mit Jugendgruppe Di“. */
export function playSummary(store, gameId) {
  const s = playStats(store.list('plays').filter((p) => p.gameId === gameId)).get(gameId);
  if (!s) return { count: 0, text: 'Noch nicht gespielt' };
  const who = (s.lastPlay.people || []).map((id) => personName(store, id)).filter(Boolean);
  return { count: s.count, last: s.last, text: `${s.count}× gespielt · zuletzt ${agoText(daysSince(s.last))}${who.length ? ` mit ${who.join(', ')}` : ''}` };
}

/** „wirklich ca. 1½ Std.“, wenn die realistische Dauer deutlich von der Schachtel abweicht. */
export function realText(g, players, measured) {
  const est = estimateDuration(g, { players, measured });
  const box = g.durationMax || g.durationMin;
  return box && est.play >= box * 1.2 ? `wirklich ${aboutText(est.play)}` : '';
}

// ================================================================= Was spiele ich heute?
const TONIGHT_KEY = 'leeway-spielekompass-heute';
const loadTonight = () => { try { return { minutes: 60, players: 4, kids: false, favorites: false, notRecent: false, ...JSON.parse(localStorage.getItem(TONIGHT_KEY) || '{}') }; } catch { return { minutes: 60, players: 4 }; } };
const saveTonight = (o) => { try { localStorage.setItem(TONIGHT_KEY, JSON.stringify(o)); } catch { /* nur für jetzt */ } };

export function openTonightDialog(store) {
  const opts = loadTonight();
  let shown = null;
  const dlg = openDialog({ title: 'Was spiele ich heute?', className: 'sheet-tonight', bodyHTML: '<div data-tonight></div>' });
  const body = dlg.querySelector('[data-tonight]');
  const candidates = () => tonightCandidates(store.list('games'), opts, playStats(store.list('plays')), measuredDurations(store.list('plays')));
  const drawForm = () => {
    const n = candidates().length;
    body.innerHTML = `
      <p class="field-label">Wie viel Zeit?</p>
      <div class="chips wrap">${TONIGHT_TIMES.map((t) => `<button type="button" class="chip" data-t="time" data-min="${t.minutes ?? ''}" aria-pressed="${opts.minutes === t.minutes}">${esc(t.label)}</button>`).join('')}</div>
      <p class="field-label">Wie viele Personen?</p>
      <div class="count-ctl"><button type="button" class="btn btn-icon btn-ghost" data-t="less" aria-label="Weniger Personen">−</button><strong data-t-players>${opts.players}</strong><button type="button" class="btn btn-icon btn-ghost" data-t="more" aria-label="Mehr Personen">+</button></div>
      <p class="field-label">Optional</p>
      <div class="chips wrap">
        <button type="button" class="chip" data-t="kids" aria-pressed="${!!opts.kids}">Kinder dabei</button>
        <button type="button" class="chip" data-t="favorites" aria-pressed="${!!opts.favorites}">nur Favoriten</button>
        <button type="button" class="chip" data-t="notRecent" aria-pressed="${!!opts.notRecent}">lange nicht gespielt</button>
      </div>
      <button type="button" class="btn btn-gold btn-big" data-t="roll" ${n ? '' : 'disabled'}>${icon('dice')}<span>Würfeln</span></button>
      <p class="hint small" data-t-count>${n ? `${plural(n, 'Spiel passt', 'Spiele passen')}.` : 'Kein Spiel passt. Mehr Zeit wählen oder einen Wunsch abwählen.'}</p>`;
  };
  const drawResult = (g) => {
    const s = playStats(store.list('plays')).get(g.id);
    const real = durationText(g) ? realText(g, opts.players, measuredDurations(store.list('plays'))) : '';
    body.innerHTML = `
      <p class="eyebrow">Heute vielleicht …</p>
      <div class="tonight-cover">${coverHTML(g, 'cover-large')}</div>
      <h2 class="tonight-title" data-t-title>${esc(g.title)}</h2>
      <div class="game-badges">${[playersText(g), real || durationText(g), ageText(g)].filter(Boolean).map((x) => `<span class="badge">${esc(x)}</span>`).join('')}
        <span class="badge ${s ? 'badge-tag' : 'badge-open'}">${s ? `zuletzt ${esc(agoText(daysSince(s.last)))}` : 'noch nie gespielt'}</span></div>
      <div class="btn-row tonight-actions">
        <button type="button" class="btn btn-primary" data-t="open">${icon('arrow')}<span>Ansehen</span></button>
        <button type="button" class="btn btn-gold" data-t="again">${icon('dice')}<span>Nochmal</span></button>
      </div>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-t="played">${icon('check')}<span>Heute gespielt</span></button>
        <button type="button" class="btn btn-quiet" data-t="back">Vorgaben ändern</button></div>`;
    hydrateCovers(body);
  };
  const roll = () => {
    const g = pickRandom(candidates(), shown?.id);
    if (!g) { drawForm(); return; }
    shown = g;
    drawResult(g);
  };
  drawForm();
  dlg.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-t]');
    if (!el) return;
    const t = el.dataset.t;
    if (t === 'time') opts.minutes = el.dataset.min ? Number(el.dataset.min) : null;
    if (t === 'less') opts.players = Math.max(1, opts.players - 1);
    if (t === 'more') opts.players = Math.min(30, opts.players + 1);
    if (['kids', 'favorites', 'notRecent'].includes(t)) opts[t] = !opts[t];
    if (['time', 'less', 'more', 'kids', 'favorites', 'notRecent'].includes(t)) { saveTonight(opts); drawForm(); }
    if (t === 'roll' || t === 'again') roll();
    if (t === 'back') drawForm();
    if (t === 'open' && shown) { dlg.close(); navigate('games/' + shown.id); }
    if (t === 'played' && shown) { dlg.close(); await playedToday(store, shown); }
  });
}
