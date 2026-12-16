/**
 * Spielekompass: Bausteine der Oberfläche
 * - Foto zuschneiden (Titelbild)
 * - Spiel bearbeiten
 * - Erkennung mit Claude (Fotos und Auftrag über das Teilen-Menü, Antwort zurück einfügen)
 * - Kartei mit Fotos sichern und einspielen
 */
import { icon } from '../core/icons.js';
import { esc, plural, todayISO } from '../core/utils.js';
import { openDialog, fieldHTML, toast } from '../core/ui.js';
import { putImage, getImage, imageURL, deleteImage, blobToDataURL, dataURLToBlob } from '../core/image-store.js';
import {
  CATEGORIES, MECHANICS, COMPETENCES, LABELS, cleanVideoUrl, resolveExpansions, mergeExpansions, NEW_TITLE, shelfPrompt, parseShelf, isShelfAnswer, findSameGame, SHELF_MAX, recognitionPrompt, expansionsPrompt, needsExpansions, EXP_BATCH, durationPrompt, needsDuration, DUR_BATCH, parseRecognition, looksLikeAnswer,
  imagesPrompt, needsImage, IMG_BATCH, textsPrompt, needsText, TEXT_BATCH, einsatzPrompt, needsEinsatz, EINSATZ_BATCH,
} from './game-data.js';
import { isPolitikAnswer, parsePolitik, politikPrompt, needsPolitik, POL_BATCH, isUnitAnswer, readUnit, readPolitik } from './politik-data.js';
import { hasApiKey, recognizeGame, recognizeShelf, recognizeEinsatz, recognizeKomplett } from './game-ai.js';
import { isAnleitungAnswer, parseAnleitung, anleitungPrompt, needsAnleitung, ANLEITUNG_BATCH } from './anleitung.js';
import { fullExtra, komplettPrompt, isKomplettAnswer, parseKomplett, needsKomplett, missingParts, partLabel, KOMPLETT_BATCH, KOMPLETT_API_BATCH } from './komplett.js';
import { hasBggToken, searchBgg, fetchBggThing, bggPatch } from './game-bgg.js';

const COVER_SIZE = 800; // längste Kante des gespeicherten Titelbilds in Pixeln
const MAX_BATCH = 10;   // so viele Fotos gehen höchstens auf einmal an Claude

// ================================================================= Titelbild anzeigen
const initials = (t) => String(t || '?').replace(/^(die|der|das|the)\s+/i, '').slice(0, 2).toUpperCase();

/**
 * Platzhalter bzw. Rahmen für das Titelbild; das Bild selbst lädt hydrateCovers nach.
 * Ohne eigenes Bild, aber mit Adresse von BoardGameGeek (coverUrl): Bild direkt von dort anzeigen.
 */
export function coverHTML(g, cls = '') {
  const remote = !g.cover && g.coverUrl ? g.coverUrl : '';
  return `<div class="cover ${cls}" ${g.cover ? `data-cover="${esc(g.id)}"` : ''} ${remote ? `data-cover-url="${esc(remote)}"` : ''}>
    <span class="cover-initials" aria-hidden="true">${esc(initials(g.title))}</span>
    ${g.cover || remote ? `<img alt="" decoding="async" ${remote ? 'referrerpolicy="no-referrer"' : ''}>` : ''}
  </div>`;
}

export async function hydrateCovers(root) {
  for (const el of root.querySelectorAll('[data-cover-url]')) {
    const img = el.querySelector('img');
    if (!img) continue;
    img.addEventListener('load', () => el.classList.add('has-image'), { once: true });
    img.src = el.dataset.coverUrl;
  }
  for (const el of root.querySelectorAll('[data-cover]')) {
    try {
      const url = await imageURL(el.dataset.cover);
      const img = el.querySelector('img');
      if (url && img) { img.src = url; el.classList.add('has-image'); }
    } catch {
      /* ohne Bild bleibt der Platzhalter sichtbar */
    }
  }
}

// ================================================================= Zuschneiden
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Das Foto konnte nicht gelesen werden.'));
    img.src = src;
  });
}

const canvasBlob = (canvas, type = 'image/jpeg', q = 0.84) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht erzeugt werden.'))), type, q));

const ASPECTS = [
  { id: '1:1', label: 'Quadrat', w: 1, h: 1 },
  { id: '3:4', label: 'Hoch', w: 3, h: 4 },
  { id: '4:3', label: 'Quer', w: 4, h: 3 },
];

/**
 * Zeigt das Foto in einem Rahmen. Verschieben mit dem Finger, Zoomen mit zwei Fingern oder dem Regler.
 * Liefert ein JPEG (Blob), 'skip' (nur bei Stapeln) oder null (abgebrochen).
 */
export function openCropDialog(file, { step = '', allowSkip = false } = {}) {
  return new Promise((resolve) => {
    let srcURL = URL.createObjectURL(file);
    let img = null;
    let aspect = ASPECTS[0];
    const v = { zoom: 1, cx: 0, cy: 0 };
    let result = null;

    const dlg = openDialog({
      title: 'Titelbild zuschneiden',
      subtitle: step || 'Schachtel in den Rahmen schieben',
      className: 'sheet-crop',
      bodyHTML: `
        <div class="crop-stage" data-stage style="aspect-ratio:1 / 1"><img class="crop-img" alt="" draggable="false"></div>
        <p class="hint small">Mit dem Finger verschieben, mit zwei Fingern oder dem Regler vergrößern.</p>
        <div class="crop-tools">
          <div class="segmented" role="group" aria-label="Format">
            ${ASPECTS.map((a, n) => `<button type="button" data-aspect="${a.id}" aria-pressed="${n === 0}">${esc(a.label)}</button>`).join('')}
          </div>
          <label class="crop-zoom">${icon('search')}<input type="range" min="1" max="4" step="0.01" value="1" data-zoom aria-label="Vergrößern"></label>
          <button type="button" class="btn btn-ghost" data-rotate>${icon('rotate')}<span>Drehen</span></button>
        </div>
        <footer class="sheet-foot crop-foot">
          ${allowSkip ? '<button type="button" class="btn btn-quiet" data-skip>Ohne Bild</button>' : ''}
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
          <button type="button" class="btn btn-primary" data-ok>${icon('check')}<span>Übernehmen</span></button>
        </footer>`,
    });
    const stage = dlg.querySelector('[data-stage]');
    const view = dlg.querySelector('.crop-img');
    const zoomInput = dlg.querySelector('[data-zoom]');

    const frame = () => ({ W: stage.clientWidth || 300, H: stage.clientHeight || 300 });
    const scale = () => {
      const { W, H } = frame();
      return Math.max(W / img.naturalWidth, H / img.naturalHeight) * v.zoom;
    };
    function clamp() {
      const { W, H } = frame();
      const s = scale();
      const hw = W / (2 * s);
      const hh = H / (2 * s);
      v.cx = Math.min(img.naturalWidth - hw, Math.max(hw, v.cx));
      v.cy = Math.min(img.naturalHeight - hh, Math.max(hh, v.cy));
    }
    function draw() {
      if (!img) return;
      clamp();
      const { W, H } = frame();
      const s = scale();
      view.style.width = `${img.naturalWidth * s}px`;
      view.style.height = `${img.naturalHeight * s}px`;
      view.style.transform = `translate(${W / 2 - v.cx * s}px, ${H / 2 - v.cy * s}px)`;
      zoomInput.value = String(v.zoom);
    }
    async function load(url) {
      img = await loadImage(url);
      view.src = url;
      v.zoom = 1;
      v.cx = img.naturalWidth / 2;
      v.cy = img.naturalHeight / 2;
      draw();
    }
    const setZoom = (z) => { v.zoom = Math.min(4, Math.max(1, z)); draw(); };

    // Finger und Maus
    const pointers = new Map();
    let pinch = null;
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: v.zoom };
      }
    });
    stage.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p || !img) return;
      if (pointers.size === 1) {
        const s = scale();
        v.cx -= (e.clientX - p.x) / s;
        v.cy -= (e.clientY - p.y) / s;
        draw();
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        setZoom(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1)));
      }
    });
    const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(v.zoom * (e.deltaY < 0 ? 1.08 : 0.93)); }, { passive: false });
    zoomInput.addEventListener('input', () => setZoom(Number(zoomInput.value)));

    dlg.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-aspect]');
      if (a) {
        aspect = ASPECTS.find((x) => x.id === a.dataset.aspect) || ASPECTS[0];
        dlg.querySelectorAll('[data-aspect]').forEach((b) => b.setAttribute('aria-pressed', String(b === a)));
        stage.style.aspectRatio = `${aspect.w} / ${aspect.h}`;
        draw();
      }
      if (e.target.closest('[data-rotate]') && img) {
        const c = document.createElement('canvas');
        c.width = img.naturalHeight;
        c.height = img.naturalWidth;
        const ctx = c.getContext('2d');
        ctx.translate(c.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(img, 0, 0);
        const blob = await canvasBlob(c, 'image/jpeg', 0.92);
        URL.revokeObjectURL(srcURL);
        srcURL = URL.createObjectURL(blob);
        await load(srcURL);
      }
      if (e.target.closest('[data-skip]')) { result = 'skip'; dlg.close(); }
      if (e.target.closest('[data-ok]') && img) {
        const { W, H } = frame();
        const s = scale();
        const k = COVER_SIZE / Math.max(aspect.w, aspect.h);
        const c = document.createElement('canvas');
        c.width = Math.round(aspect.w * k);
        c.height = Math.round(aspect.h * k);
        c.getContext('2d').drawImage(img, v.cx - W / (2 * s), v.cy - H / (2 * s), W / s, H / s, 0, 0, c.width, c.height);
        try {
          result = await canvasBlob(c);
          dlg.close();
        } catch (err) {
          toast(err.message, 'danger');
        }
      }
    });
    dlg.addEventListener('close', () => { URL.revokeObjectURL(srcURL); resolve(result); });
    load(srcURL).catch((err) => { toast(err.message, 'danger'); dlg.close(); });
  });
}


/** Foto eines vorhandenen Spiels ersetzen. */
export async function replaceCover(store, game, file) {
  if (hasApiKey()) {
    const original = await shrink(file, ORIGINAL_SIZE);
    await putImage(originalKey(game.id), original);
    await putImage(game.id, await cropFromBox(original, null));
    await store.update('games', game.id, { cover: true, coverAt: new Date().toISOString() });
    return true;
  }
  const blob = await openCropDialog(file);
  if (!blob || blob === 'skip') return false;
  await putImage(game.id, blob);
  await store.update('games', game.id, { cover: true, coverAt: new Date().toISOString() });
  return true;
}

export async function removeGame(store, game) {
  forgetQueued(game.id);
  await store.remove('games', game.id);
  for (const key of [game.id, originalKey(game.id)]) {
    try { await deleteImage(key); } catch { /* Bild war schon weg */ }
  }
}

// ================================================================= Automatisch (Claude API)
const ORIGINAL_SIZE = 1568; // längste Kante des Fotos, das an Claude geht (mehr nutzt Claude nicht)
export const originalKey = (id) => `${id}:original`;

/** Foto verkleinern (JPEG). Liefert einen Blob. */
async function shrink(blob, max) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await canvasBlob(c, 'image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Schneidet das Titelbild aus dem Foto. box = { x, y, w, h } als Anteile (0–1) oder null.
 * Ohne Bereich: mittiges Quadrat. Mit Bereich: etwas Rand dazu, Seitenverhältnis bleibt wie die Schachtel.
 */
export async function cropFromBox(blob, box) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    let sx; let sy; let sw; let sh;
    if (box) {
      const pad = 0.015;
      sx = Math.max(0, (box.x - pad) * W);
      sy = Math.max(0, (box.y - pad) * H);
      sw = Math.min(W - sx, (box.w + 2 * pad) * W);
      sh = Math.min(H - sy, (box.h + 2 * pad) * H);
    } else {
      const side = Math.min(W, H);
      sx = (W - side) / 2; sy = (H - side) / 2; sw = side; sh = side;
    }
    const k = Math.min(1, COVER_SIZE / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k));
    c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return await canvasBlob(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Lädt ein Titelbild aus dem Netz (BoardGameGeek) und verkleinert es. Klappt nur, wenn der Server es erlaubt (CORS). */
async function coverFromUrl(url) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Titelbild nicht ladbar.'));
    el.src = url;
  });
  const k = Math.min(1, COVER_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return canvasBlob(c);
}

/**
 * Titelbild des Grundspiels von BoardGameGeek übernehmen (für Spiele ohne eigenes Foto, z. B. vom Regalfoto).
 * Am liebsten als eigene Kopie auf dem Gerät (offline, in der Kartei-Datei). Lässt der Bildserver das nicht zu,
 * merkt sich die App nur die Adresse und zeigt das Bild direkt von dort.
 */
export async function setCoverFromUrl(store, id, url) {
  const game = store.get('games', id);
  if (game && url && !game.bggImage) await store.update('games', id, { bggImage: url });
  if (!game || game.cover || !url) return false;
  try {
    const blob = await coverFromUrl(url);
    if (!store.get('games', id)) return false;
    await putImage(id, blob);
    await store.update('games', id, { cover: true, coverAt: new Date().toISOString(), coverUrl: '', coverSource: 'bgg' });
  } catch {
    if (!store.get('games', id)) return false;
    await store.update('games', id, { coverUrl: url, coverSource: 'bgg' });
  }
  return true;
}

// Warteschlange: Spiele werden nacheinander erkannt, damit nichts doppelt läuft.
const queue = [];
let active = null;
export const isQueued = (id) => active === id || queue.includes(id);
function forgetQueued(id) {
  const i = queue.indexOf(id);
  if (i >= 0) queue.splice(i, 1);
}

/** Spiele zur automatischen Erkennung einreihen. */
export async function enqueueRecognition(store, games) {
  for (const g of games) {
    if (!g || isQueued(g.id)) continue;
    queue.push(g.id);
    await store.update('games', g.id, { recognition: { ...(g.recognition || {}), status: 'queued', error: '' } });
  }
  runQueue(store);
}

async function runQueue(store) {
  if (active) return;
  while (queue.length) {
    active = queue.shift();
    try {
      await recognizeOne(store, active);
    } catch (err) {
      const fatal = !!err.fatal;
      if (store.get('games', active)) {
        await store.update('games', active, { recognition: { status: 'error', error: err.message || 'Erkennung fehlgeschlagen.', at: new Date().toISOString() } });
      }
      if (fatal) {
        const rest = queue.splice(0);
        for (const id of rest) {
          if (store.get('games', id)) await store.update('games', id, { recognition: { status: 'error', error: err.message } });
        }
        toast(err.message, 'danger');
      }
    }
    active = null;
  }
}

async function recognizeOne(store, id) {
  const game = store.get('games', id);
  if (!game) return;
  await store.update('games', id, { recognition: { status: 'running', at: new Date().toISOString() } });
  const original = await getImage(originalKey(id)).catch(() => null);
  const photo = original || (game.cover ? await getImage(id).catch(() => null) : null);
  if (!photo && (!game.title || game.title === NEW_TITLE)) throw new Error('Ohne Foto und Titel kann das Spiel nicht erkannt werden.');
  const b64 = photo ? (await blobToDataURL(photo)).split(',')[1] : null;
  const patch = await recognizeGame(game, b64);
  if (!store.get('games', id)) return; // inzwischen gelöscht
  // Selbst angepasste Einsatzkarte und politische Einordnung bleiben erhalten.
  const cur = store.get('games', id);
  if (patch.einsatz && cur.einsatz?.edited) delete patch.einsatz;
  if (patch.politik && cur.politik?.edited) delete patch.politik;
  if (original) {
    try {
      await putImage(id, await cropFromBox(original, patch.cropBox || null));
      patch.cover = true;
      patch.coverAt = new Date().toISOString();
    } catch { /* Titelbild bleibt wie es ist */ }
  }
  await store.update('games', id, resolveExpansions(store.get('games', id), patch));
  await enqueueBgg(store, [store.get('games', id)], { force: true });
  // Was Claude ausgelassen hat (z. B. Cover ohne BoardGameGeek-Schlüssel), holt die Ergänzung im Hintergrund.
  enqueueKomplett(store, [id], { quiet: true });
}

/** Läuft beim Öffnen der Kartei: unterbrochene Erkennungen (z. B. App geschlossen) fortsetzen. */
export function resumeRecognition(store) {
  if (hasBggToken()) {
    const staleBgg = store.list('games').filter((g) => ['queued', 'running'].includes(g.bgg?.status) && !isBggQueued(g.id));
    if (staleBgg.length) enqueueBgg(store, staleBgg, { force: true });
  }
  if (!hasApiKey()) return;
  const stale = store.list('games').filter((g) => ['queued', 'running'].includes(g.recognition?.status) && !isQueued(g.id));
  if (stale.length) enqueueRecognition(store, stale);
}

/** Fotos vollautomatisch aufnehmen: speichern, vorläufiges Titelbild, dann Erkennung einreihen. */
export async function addGamesAutomatically(store, files, { recognize = true } = {}) {
  const list = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
  const created = [];
  for (const file of list) {
    const original = await shrink(file, ORIGINAL_SIZE);
    const game = await store.create('games', {
      title: NEW_TITLE, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: recognize ? 'queued' : 'open' },
    });
    await putImage(originalKey(game.id), original);
    await putImage(game.id, await cropFromBox(original, null));
    await store.update('games', game.id, { cover: true, coverAt: new Date().toISOString() });
    created.push(store.get('games', game.id));
  }
  if (recognize) await enqueueRecognition(store, created);
  return created;
}

// ================================================================= Abgleich mit BoardGameGeek
// Eigene Warteschlange: ein Spiel nach dem anderen, mit Pause zwischen den Abfragen (siehe game-bgg.js).
const bggQueue = [];
let bggActive = null;
export const isBggQueued = (id) => bggActive === id || bggQueue.includes(id);
const hasTitle = (g) => !!(g && g.title && g.title !== NEW_TITLE);

/**
 * Spiele mit BoardGameGeek abgleichen (nur mit App-Schlüssel und bekanntem Titel).
 * force: auch Spiele, die schon abgeglichen sind (z. B. nach neuer Erkennung).
 * Liefert die Anzahl eingereihter Spiele.
 */
export async function enqueueBgg(store, games, { force = false } = {}) {
  if (!hasBggToken()) return 0;
  let n = 0;
  for (const g of games) {
    if (!hasTitle(g) || isBggQueued(g.id)) continue;
    if (!force && ['done', 'notfound'].includes(g.bgg?.status)) continue;
    bggQueue.push(g.id);
    n += 1;
    await store.update('games', g.id, { bgg: { ...(g.bgg || {}), status: 'queued', error: '' } });
  }
  runBggQueue(store);
  return n;
}

async function runBggQueue(store) {
  if (bggActive) return;
  while (bggQueue.length) {
    bggActive = bggQueue.shift();
    try {
      await enrichOne(store, bggActive);
    } catch (err) {
      const at = new Date().toISOString();
      if (store.get('games', bggActive)) await store.update('games', bggActive, { bgg: { status: 'error', error: err.message || 'Abgleich fehlgeschlagen.', at } });
      if (err.fatal) {
        for (const id of bggQueue.splice(0)) {
          if (store.get('games', id)) await store.update('games', id, { bgg: { status: 'error', error: err.message, at } });
        }
        toast(err.message, 'danger');
      }
    }
    bggActive = null;
  }
}

async function enrichOne(store, id) {
  const game = store.get('games', id);
  if (!hasTitle(game)) return;
  await store.update('games', id, { bgg: { ...(game.bgg || {}), status: 'running', error: '' } });
  let data = null;
  if (game.bggId) {
    // Von Claude genannte Nummer zuerst; stimmt sie nicht, wird nach dem Titel gesucht.
    try { data = await fetchBggThing(game.bggId); } catch (err) { if (err.fatal) throw err; }
  }
  if (!data) {
    const hits = await searchBgg(game.title, game.year);
    if (!hits.length) {
      if (store.get('games', id)) await store.update('games', id, { bgg: { status: 'notfound', at: new Date().toISOString() } });
      return;
    }
    data = await fetchBggThing(hits[0].id);
  }
  // Vom Regalfoto: Ist der Treffer eine Erweiterung, kommt stattdessen das Grundspiel in die Kartei.
  if (data.baseGameId && game.shelf) {
    const seen = { name: data.name, bggId: data.bggId };
    data = await fetchBggThing(data.baseGameId);
    const other = findSameGame(store.list('games').filter((g) => g.id !== id), { bggId: data.bggId, title: data.name });
    if (other) {
      // Grundspiel ist schon in der Kartei: Erweiterung dort abhaken, diesen Eintrag entfernen.
      await store.update('games', other.id, { expansions: markOwned(other.expansions, [seen]) });
      await removeGame(store, store.get('games', id));
      toast(`„${seen.name}“ ist eine Erweiterung von „${other.title}“ und dort abgehakt`);
      return;
    }
    const g2 = store.get('games', id);
    await store.update('games', id, { title: data.name, bggId: data.bggId, expansions: markOwned(g2.expansions, [seen]), check: true });
  }
  const cur = store.get('games', id);
  if (!cur) return;
  // bggImage: Bildadresse bei BoardGameGeek, auch bei eigenem Foto (der Verleih-Link zeigt dieses Bild).
  const shareImg = data.thumb || data.image;
  await store.update('games', id, { ...bggPatch(cur, data), ...(shareImg ? { bggImage: shareImg } : {}) });
  // Kein eigenes Foto: Titelbild des Spiels von BoardGameGeek nehmen.
  const after = store.get('games', id);
  if (after && !after.cover && data.image && (!after.coverUrl || after.coverSource === 'bgg')) await setCoverFromUrl(store, id, data.image);
}

/** Zuschnitt von Hand anpassen – aus dem gespeicherten Foto, sonst aus dem Titelbild. */
export async function recropCover(store, game) {
  const src = (await getImage(originalKey(game.id)).catch(() => null)) || (await getImage(game.id).catch(() => null));
  if (!src) return false;
  const blob = await openCropDialog(src);
  if (!blob || blob === 'skip') return false;
  await putImage(game.id, blob);
  await store.update('games', game.id, { cover: true, coverAt: new Date().toISOString() });
  return true;
}

// ================================================================= Bearbeiten
const checkChips = (name, list, selected) => `<div class="check-chips" role="group">
  ${list.map((x) => `<label class="check-chip"><input type="checkbox" name="${name}" value="${esc(x.id)}" ${selected.includes(x.id) ? 'checked' : ''}><span>${esc(x.label)}</span></label>`).join('')}
</div>`;

const NUM_FIELDS = ['playersMin', 'playersMax', 'durationMin', 'durationMax', 'ownMinutes', 'ageMin', 'year'];

export function openGameForm(store, game = null) {
  const g = game || { title: '', mechanics: [], competences: [], tags: [] };
  const num = (name, label, extra = {}) => ({ name, label, type: 'number', ...extra });
  const fields = [
    { name: 'title', label: 'Titel', required: true, wide: true, placeholder: 'z. B. Die Crew' },
    { name: 'publisher', label: 'Verlag' },
    num('year', 'Erscheinungsjahr'),
    num('playersMin', 'Personen von'),
    num('playersMax', 'Personen bis'),
    { name: 'playersBest', label: 'Am besten mit', placeholder: 'z. B. 4–6' },
    num('ageMin', 'Alter ab (Jahre)'),
    num('durationMin', 'Dauer von (Min.)'),
    num('durationMax', 'Dauer bis (Min.)'),
    num('ownMinutes', 'So lange spielen wir wirklich (Min.)', { wide: true, hint: 'Optional, mit Aufbau, ohne Regeln erklären. Hat im Abend-Planer Vorrang vor allen Schätzungen.' }),
    { name: 'category', label: 'Spielart', type: 'select', wide: true, options: [{ value: '', label: '– noch offen –' }, ...CATEGORIES.map((c) => ({ value: c.id, label: `${c.label} (${c.hint})` }))] },
    { name: 'description', label: 'Worum geht es?', type: 'textarea', rows: 3, wide: true },
    { name: 'pedagogy', label: 'Pädagogischer Einsatz', type: 'textarea', rows: 3, wide: true },
    { name: 'tags', label: 'Weitere Schlagworte', wide: true, placeholder: 'durch Komma getrennt', hint: 'Begriffe, die in den Listen unten fehlen.' },
    { name: 'notes', label: 'Eigene Notizen', type: 'textarea', rows: 2, wide: true, placeholder: 'z. B. Varianten, Erfahrungen, fehlendes Material, Standort' },
    { name: 'videoUrl', label: 'Erklärvideo (YouTube-Adresse)', wide: true, placeholder: 'https://www.youtube.com/watch?v=…', hint: 'Leer lassen, wenn es keins gibt.' },
  ];
  const values = { ...g, tags: (g.tags || []).join(', ') };
  const dlg = openDialog({
    title: game ? 'Spiel bearbeiten' : 'Spiel ohne Foto anlegen',
    className: 'sheet-form sheet-game',
    bodyHTML: `<form data-game-form novalidate>
      <div class="form-grid">${fields.map((f) => fieldHTML(f, values[f.name])).join('')}</div>
      <h3 class="form-section">Meine Labels</h3>${checkChips('labels', LABELS, g.labels || [])}
      <h3 class="form-section">Mechaniken</h3>${checkChips('mechanics', MECHANICS, g.mechanics || [])}
      <h3 class="form-section">Kompetenzen, die das Spiel fördert</h3>${checkChips('competences', COMPETENCES, g.competences || [])}
      <footer class="sheet-foot">
        ${game ? `<button type="button" class="btn btn-danger-quiet" data-delete>${icon('trash')}<span>Löschen</span></button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
        <button type="submit" class="btn btn-primary">Speichern</button>
      </footer>
    </form>`,
  });
  dlg.querySelectorAll('input[type="number"]').forEach((i) => { i.min = '0'; i.inputMode = 'numeric'; });
  const form = dlg.querySelector('form');
  return new Promise((resolve) => {
    let saved = null;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const s = (k) => String(fd.get(k) || '').trim();
      const data = {
        title: s('title'), publisher: s('publisher'), playersBest: s('playersBest'), category: s('category'),
        description: s('description'), pedagogy: s('pedagogy'), notes: s('notes'),
        tags: [...new Set(s('tags').split(',').map((t) => t.trim()).filter(Boolean))],
        mechanics: fd.getAll('mechanics').map(String), competences: fd.getAll('competences').map(String),
        labels: fd.getAll('labels').map(String),
        videoUrl: cleanVideoUrl(s('videoUrl')),
      };
      if (data.videoUrl !== (g.videoUrl || '')) data.videoChannel = '';
      for (const k of NUM_FIELDS) {
        const n = Number.parseInt(s(k), 10);
        data[k] = Number.isFinite(n) && n > 0 ? n : null;
      }
      try {
        if (!data.title) throw new Error('Bitte einen Titel eingeben.');
        if (s('videoUrl') && !data.videoUrl) throw new Error('Das ist keine YouTube-Adresse (youtube.com/watch?v=… oder youtu.be/…).');
        if (data.playersMin && data.playersMax && data.playersMin > data.playersMax) throw new Error('„Personen von“ ist größer als „Personen bis“.');
        if (data.durationMin && data.durationMax && data.durationMin > data.durationMax) throw new Error('„Dauer von“ ist größer als „Dauer bis“.');
        if (game) {
          const rec = game.recognition?.status === 'done' ? game.recognition : { status: data.title !== NEW_TITLE && data.category ? 'done' : 'open' };
          saved = await store.update('games', game.id, { ...data, recognition: rec });
        } else {
          saved = await store.create('games', { ...data, cover: false, recognition: { status: data.category ? 'done' : 'open' } });
        }
        dlg.close('saved');
        if (!game || game.title !== data.title) enqueueBgg(store, [saved], { force: true });
      } catch (err) {
        toast(err.message, 'danger');
      }
    });
    dlg.querySelector('[data-delete]')?.addEventListener('click', () => { saved = 'delete'; dlg.close(); });
    dlg.addEventListener('close', () => resolve(saved));
  });
}

// ================================================================= Erkennen mit Claude
const canShareFiles = (files) => {
  try { return typeof navigator.share === 'function' && !!navigator.canShare?.({ files }); } catch { return false; }
};

async function copyText(textValue) {
  try { await navigator.clipboard.writeText(textValue); return true; } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: textValue, readOnly: true });
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Ergebnis von „Alles ergänzen“ eintragen: nur fehlende Teile, selbst Angepasstes bleibt. */
async function applyKomplettPatch(store, id, patch) {
  const g = store.get('games', id);
  if (!g) return;
  const p = {};
  if (patch.einsatz && !g.einsatz?.edited && needsEinsatz(g)) p.einsatz = patch.einsatz;
  if (patch.politik && !g.politik?.edited && needsPolitik(g)) p.politik = patch.politik;
  if (patch.bggIdFound && !g.bggId) p.bggId = patch.bggIdFound;
  if (Object.keys(p).length) await store.update('games', id, p);
  if (patch.bggImage && needsImage(g)) await setCoverFromUrl(store, id, patch.bggImage);
}

/** Wendet eine eingefügte Antwort an. Liefert die Anzahl aktualisierter Spiele. */
export async function applyRecognition(store, answer, ids, options = {}) {
  // „Alles ergänzen“: Cover, Einsatzkarte, politische Einordnung. Nur was fehlt, selbst Angepasstes bleibt.
  if (isKomplettAnswer(answer)) {
    const changes = parseKomplett(answer, ids);
    if (options.info) options.info.truncated = !!changes.truncated;
    for (const { id, patch } of changes) await applyKomplettPatch(store, id, patch);
    return changes.filter(({ id }) => store.get('games', id)).length;
  }
  // Kurzanleitung: nur das Feld „anleitung“, selbst angepasste bleiben.
  if (isAnleitungAnswer(answer)) {
    const changes = parseAnleitung(answer, ids);
    if (options.info) options.info.truncated = !!changes.truncated;
    for (const { id, patch } of changes) {
      const g = store.get('games', id);
      if (g && !g.anleitung?.edited) await store.update('games', id, patch);
    }
    return changes.filter(({ id }) => store.get('games', id)).length;
  }
  // Politische Einordnung: nur das Feld „politik“, selbst angepasste Karten bleiben.
  if (isPolitikAnswer(answer)) {
    const changes = parsePolitik(answer, ids);
    if (options.info) options.info.truncated = !!changes.truncated;
    for (const { id, patch } of changes) {
      const g = store.get('games', id);
      if (g && !g.politik?.edited) await store.update('games', id, patch);
    }
    return changes.filter(({ id }) => store.get('games', id)).length;
  }
  const changes = parseRecognition(answer, ids, options);
  if (options.info) options.info.truncated = !!changes.truncated;
  const done = [];
  for (const { id, patch, onlyExpansions, onlyPatch, onlyImage, onlyTexts, politik } of changes) {
    if (!store.get('games', id)) continue;
    // Erkennung mit allem: politische Einordnung kommt gleich mit (selbst angepasste bleibt).
    if (politik && !onlyPatch && !onlyImage && !onlyTexts && !onlyExpansions && !store.get('games', id).politik?.edited) {
      const pol = readPolitik(politik);
      if (pol) patch.politik = pol;
    }
    if (onlyTexts) {
      // Nur leere Felder füllen: eigene Beschreibungen bleiben unangetastet.
      const g = store.get('games', id);
      const p = {};
      if (patch.description && !String(g.description || '').trim()) p.description = patch.description;
      if (patch.pedagogy && !String(g.pedagogy || '').trim()) p.pedagogy = patch.pedagogy;
      if (Object.keys(p).length) await store.update('games', id, p);
      continue;
    }
    // Selbst angepasste Einsatzkarte bleibt erhalten.
    if (patch.einsatz && store.get('games', id).einsatz?.edited) delete patch.einsatz;
    if (onlyPatch) { if (Object.keys(patch).length) await store.update('games', id, patch); continue; } // z. B. nur Spielzeiten
    if (onlyImage) {
      // Nur Bild aus dem Web: Adresse merken (Verleih-Link) und als Titelbild nehmen, wenn noch keins da ist.
      const { bggIdFound, ...p } = patch;
      if (bggIdFound && !store.get('games', id).bggId) p.bggId = bggIdFound;
      await store.update('games', id, p);
      await setCoverFromUrl(store, id, p.bggImage);
      continue;
    }
    if (onlyExpansions) {
      // Nur Erweiterungen: kein erneuter Abgleich mit BoardGameGeek, sonst bleibt alles, wie es ist.
      await store.update('games', id, resolveExpansions(store.get('games', id), patch));
      continue;
    }
    // Zuschnitt aus Claudes Antwort auf das gespeicherte Originalfoto anwenden
    const original = patch.cropBox ? await getImage(originalKey(id)).catch(() => null) : null;
    if (original) {
      try {
        await putImage(id, await cropFromBox(original, patch.cropBox));
        patch.cover = true;
        patch.coverAt = new Date().toISOString();
      } catch { /* Titelbild bleibt wie es ist */ }
    }
    done.push(await store.update('games', id, resolveExpansions(store.get('games', id), patch)));
    // Ohne eigenes Foto: Bild aus dem Web als Titelbild nehmen.
    if (patch.bggImage) await setCoverFromUrl(store, id, patch.bggImage);
  }
  if (done.length) await enqueueBgg(store, done, { force: true });
  return changes.filter(({ id }) => store.get('games', id)).length;
}

export const canReadClipboard = () => typeof navigator.clipboard?.readText === 'function';

/** Liest die Zwischenablage. Auf iPhone/iPad erscheint dabei kurz die Taste „Einfügen“ des Systems. */
async function readClipboard() {
  try { return await navigator.clipboard.readText(); } catch {
    throw new Error('Kein Zugriff auf die Zwischenablage. Bitte „Einfügen“ bestätigen oder die Antwort von Hand einfügen.');
  }
}

/**
 * „Antwort übernehmen“ mit einem Tipp: liest Claudes Antwort aus der Zwischenablage und trägt sie ein.
 * Funktioniert auch ohne geöffneten Dialog (z. B. nach dem Wechsel zur Claude-App und zurück);
 * zugeordnet wird dann nur über die Kennung der Spiele.
 */
export async function applyFromClipboard(store) {
  const raw = await readClipboard();
  if (!looksLikeAnswer(raw)) {
    throw new Error('In der Zwischenablage steht keine Antwort für den Spielekompass. In Claude bei der Antwort auf „Kopieren“ tippen und es erneut versuchen.');
  }
  // Antwort auf ein Regalfoto (z. B. nach dem Wechsel zur Claude-App und zurück, Dialog schon zu)
  if (isShelfAnswer(raw)) return { shelf: await applyShelf(store, raw) };
  if (isUnitAnswer(raw)) return { unit: await addUnitFromAnswer(store, raw) };
  const ids = store.list('games').map((g) => g.id);
  const n = await applyRecognition(store, raw, ids, { strict: true });
  return n;
}

const FILE_BTN = `<label class="btn btn-ghost file-btn">${icon('download')}<span>Antwort-Datei wählen</span>
  <input type="file" accept=".json,.txt,application/json,text/plain" data-r-file class="visually-hidden"></label>`;
const FILE_HINT = '<p class="hint small">Hat Claude die Antwort als Datei geliefert („spielekompass-antwort.json“), sie herunterladen und hier mit „Antwort-Datei wählen“ übernehmen.</p>';

/** „Antwort-Datei wählen“: Inhalt ins Antwortfeld legen und übernehmen. */
function wireAnswerFile(dlg, answer, apply) {
  dlg.querySelector('[data-r-file]')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      answer.value = await file.text();
      if (!looksLikeAnswer(answer.value)) throw new Error('Diese Datei ist keine Antwort für den Spielekompass.');
      await apply();
    } catch (err) {
      toast(err.message || 'Das hat nicht geklappt.', 'danger');
    }
  });
}

/**
 * Dialog „Mit Claude erkennen“ für ein oder mehrere Spiele.
 * 1. Fotos und Auftrag über das Teilen-Menü an die Claude-App geben (oder kopieren).
 * 2. Claudes Antwort hier einfügen → Daten werden übernommen.
 */
export async function openRecognizeDialog(store, games) {
  const batch = games.slice(0, MAX_BATCH);
  let photo = 0;
  const entries = batch.map((game) => ({ game, photo: game.cover ? ++photo : null }));
  const files = [];
  for (const e of entries) {
    if (!e.photo) continue;
    // Das ganze Foto teilen (nicht das Titelbild), damit Claude den Zuschnitt darauf angeben kann.
    e.original = await getImage(originalKey(e.game.id)).catch(() => null);
    const blob = e.original || await getImage(e.game.id).catch(() => null);
    if (blob) files.push(new File([blob], `spiel-${e.photo}.jpg`, { type: 'image/jpeg' }));
    else e.photo = null;
  }
  // Ein Auftrag für alles: Erkennung, Cover, Einsatzkarte und politische Einordnung.
  const prompt = recognitionPrompt(entries, fullExtra());
  const ids = batch.map((g) => g.id);
  const share = files.length ? canShareFiles(files) : typeof navigator.share === 'function';
  const canPaste = canReadClipboard();

  const dlg = openDialog({
    title: 'Mit Claude erkennen',
    subtitle: `${plural(batch.length, 'Spiel', 'Spiele')}${games.length > batch.length ? ` (die ersten ${MAX_BATCH} von ${games.length})` : ''}`,
    className: 'sheet-recognize',
    bodyHTML: `
      <ol class="recog-steps">
        <li>
          <h3>Fotos und Auftrag an Claude geben</h3>
          <div class="recog-thumbs">${entries.map((e) => coverHTML(e.game, 'cover-thumb')).join('')}</div>
          <div class="btn-row">
            ${share ? `<button type="button" class="btn btn-primary" data-r="share">${icon('share')}<span>An Claude teilen</span></button>` : ''}
            <button type="button" class="btn ${share ? 'btn-ghost' : 'btn-primary'}" data-r="copy">${icon('copy')}<span>Auftrag kopieren</span></button>
            ${files.length && !share ? `<button type="button" class="btn btn-ghost" data-r="photos">${icon('download')}<span>Fotos speichern</span></button>` : ''}
          </div>
          <p class="hint small">${share
            ? 'Im Teilen-Menü die Claude-App wählen. Erscheint der Auftrag dort nicht, zusätzlich „Auftrag kopieren“ tippen und in Claude einfügen.'
            : 'Auftrag kopieren und in Claude einfügen, die Fotos dazu hochladen.'}</p>
        </li>
        <li>
          <h3>Antwort von Claude hier einfügen</h3>
          <div class="field"><label for="recog-answer" class="visually-hidden">Antwort von Claude</label>
            <textarea id="recog-answer" rows="5" data-r-answer placeholder="Die komplette Antwort mit dem JSON-Block einfügen"></textarea></div>
          <div class="btn-row">
            ${canPaste ? `<button type="button" class="btn btn-primary" data-r="paste">${icon('upload')}<span>Aus Zwischenablage übernehmen</span></button>` : ''}
            <button type="button" class="btn ${canPaste ? 'btn-ghost' : 'btn-primary'}" data-r="apply">${icon('check')}<span>Daten übernehmen</span></button>
            ${FILE_BTN}
          </div>
          ${FILE_HINT}
        </li>
      </ol>
      <details class="recog-prompt"><summary>Auftrag ansehen</summary><pre>${esc(prompt)}</pre></details>`,
  });
  hydrateCovers(dlg);
  const answer = dlg.querySelector('[data-r-answer]');

  const result = await new Promise((resolve) => {
    let applied = 0;
    wireAnswerFile(dlg, answer, async () => {
      applied = await applyRecognition(store, answer.value, ids);
      dlg.close();
      toast(`${plural(applied, 'Spiel', 'Spiele')} erkannt und eingetragen`);
    });
    dlg.addEventListener('click', async (e) => {
      const el = e.target.closest('[data-r]');
      if (!el) return;
      const r = el.dataset.r;
      try {
        if (r === 'share') {
          try {
            await navigator.share(files.length ? { files, text: prompt, title: 'Spiele erkennen' } : { text: prompt, title: 'Spiele erkennen' });
            toast('Geteilt – Claude antwortet mit einem JSON-Block. Diesen danach hier einfügen.');
          } catch (err) {
            if (err.name !== 'AbortError') toast('Teilen nicht möglich – bitte „Auftrag kopieren“ verwenden.', 'danger');
          }
        }
        if (r === 'copy') {
          if (await copyText(prompt)) toast('Auftrag kopiert – in Claude einfügen');
          else toast('Kopieren hat nicht geklappt – bitte „Auftrag ansehen“ öffnen und markieren.', 'danger');
        }
        if (r === 'photos') files.forEach((f) => downloadBlob(f, f.name));
        if (r === 'paste') {
          // Ein Tipp: lesen und gleich übernehmen. Klappt das nicht, bleibt der Text zum Prüfen im Feld.
          answer.value = await readClipboard();
          if (!looksLikeAnswer(answer.value)) {
            answer.focus();
            throw new Error('In der Zwischenablage steht keine Antwort für den Spielekompass. In Claude bei der Antwort auf „Kopieren“ tippen.');
          }
          applied = await applyRecognition(store, answer.value, ids);
          dlg.close();
          toast(`${plural(applied, 'Spiel', 'Spiele')} erkannt und eingetragen`);
        }
        if (r === 'apply') {
          if (!answer.value.trim()) throw new Error('Bitte zuerst die Antwort von Claude einfügen.');
          applied = await applyRecognition(store, answer.value, ids);
          dlg.close();
          toast(`${plural(applied, 'Spiel', 'Spiele')} erkannt und eingetragen`);
        }
      } catch (err) {
        toast(err.message || 'Das hat nicht geklappt.', 'danger');
      }
    });
    dlg.addEventListener('close', () => resolve(applied));
  });
  // Was Claude trotzdem ausgelassen hat, zeigt die Kartei mit „Alles ergänzen“ an (ein Auftrag für alles).
  return result;
}

// ================================================================= Regalfoto
/** Erweiterungen aus dem Regal in die Liste eintragen und als vorhanden abhaken. */
function markOwned(list = [], seen = [], source = 'bgg') {
  const merged = mergeExpansions(list, seen, source);
  const keyOf = (x) => String(x.name || '').toLocaleLowerCase('de-DE').trim();
  for (const s of seen) {
    const hit = merged.find((x) => (s.bggId && x.bggId === s.bggId) || keyOf(x) === keyOf(s));
    if (hit) hit.owned = true;
  }
  return merged;
}

/**
 * Antwort auf ein Regalfoto übernehmen: je Grundspiel ein neuer Eintrag, außer es ist schon in der Kartei.
 * Erweiterungen aus dem Regal werden am Grundspiel abgehakt. Unsichere Treffer bekommen „Bitte prüfen“.
 * Liefert { added: [Spiele], known: [Spiele], check, unreadable, truncated, noCover: [Kennungen neuer Spiele ohne Bild] }.
 */
export async function applyShelf(store, raw) {
  const { items, unreadable, truncated } = parseShelf(raw);
  const added = [];
  const known = [];
  const at = new Date().toISOString();
  for (const { patch, seen, expansionsSeen, politik } of items) {
    const same = findSameGame(store.list('games'), patch);
    if (same) {
      if (expansionsSeen.length) await store.update('games', same.id, { expansions: markOwned(same.expansions, expansionsSeen, 'claude') });
      if (!known.some((k) => k.id === same.id)) known.push(store.get('games', same.id));
      continue;
    }
    resolveExpansions(null, patch);
    const pol = politik ? readPolitik(politik) : undefined;
    if (pol) patch.politik = pol;
    if (expansionsSeen.length) patch.expansions = markOwned(patch.expansions, expansionsSeen, 'claude');
    const game = await store.create('games', {
      mechanics: [], competences: [], tags: [], cover: false, ...patch,
      shelf: { at, seen }, check: patch.recognition?.confidence !== 'hoch',
    });
    added.push(game);
  }
  for (const [n, game] of added.entries()) {
    const url = items.find((x) => x.patch.title === game.title)?.imageUrl;
    if (url) await setCoverFromUrl(store, game.id, url);
    added[n] = store.get('games', game.id) || game;
  }
  if (added.length) await enqueueBgg(store, added, { force: true });
  // Neue Spiele, zu denen Claude keine Bildadresse geliefert hat, und was sonst noch fehlt (holt fillMissing).
  const fresh = added.map((g) => store.get('games', g.id)).filter(Boolean);
  const noCover = fresh.filter((g) => !g.cover && needsImage(g)).map((g) => g.id);
  const incomplete = fresh.filter((g) => missingParts(g).some((p) => p !== 'bild')).map((g) => g.id);
  return { added, known, check: added.filter((g) => g.check).length, unreadable, truncated, noCover, incomplete };
}

/** Kurze Rückmeldung nach dem Übernehmen eines Regalfotos. */
export function shelfSummary(r) {
  const parts = [r.added.length ? `${plural(r.added.length, 'Spiel', 'Spiele')} neu in der Kartei` : 'Kein neues Spiel'];
  if (r.known.length) parts.push(`${r.known.length} schon vorhanden`);
  if (r.check) parts.push(`${r.check} bitte prüfen`);
  if (r.noCover?.length) parts.push(`${r.noCover.length} noch ohne Cover`);
  if (r.incomplete?.length) parts.push(`${r.incomplete.length} noch ohne Einsatzkarte oder Einordnung`);
  if (r.unreadable) parts.push(`${plural(r.unreadable, 'Rücken', 'Rücken')} nicht lesbar`);
  if (r.truncated) parts.push('Antwort war abgeschnitten, bitte den Rest erneut anfragen');
  return parts.join(' · ');
}

/** Regalfotos aufnehmen: mit API-Schlüssel automatisch, sonst über das Teilen-Menü an die Claude-App. */
export async function addShelfPhotos(store, fileList) {
  const list = [...fileList].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|webp)$/i.test(f.name)).slice(0, SHELF_MAX);
  if (!list.length) return null;
  // Regalfotos sind breit und voller Schrift: etwas größer verkleinern als Einzelfotos.
  const photos = [];
  for (const f of list) photos.push(await shrink(f, ORIGINAL_SIZE));
  if (hasApiKey()) {
    toast('Claude liest das Regal … das dauert ein paar Minuten, App bitte geöffnet lassen.');
    const b64 = [];
    for (const p of photos) b64.push((await blobToDataURL(p)).split(',')[1]);
    const answer = await recognizeShelf(b64);
    const r = await applyShelf(store, answer);
    toast(shelfSummary(r), r.check ? 'warning' : 'ok');
    // Cover, Einsatzkarten und politische Einordnung laufen danach automatisch im Hintergrund.
    await fillShelf(store, r);
    return r;
  }
  const r = await openShelfDialog(store, photos);
  await fillShelf(store, r);
  return r;
}

/** Nach dem Regalfoto: was bei den neuen Spielen noch fehlt, in einem Rutsch nachholen. */
export const fillShelf = (store, r) => fillMissing(store, (r?.added || []).map((g) => g.id));
/** Früherer Name (bis 1.17.0). */
export const fetchShelfCovers = fillShelf;

/**
 * Holt für diese Spiele alles, was noch fehlt (Cover, Einsatzkarte, politische Einordnung), in einem Ablauf.
 * Mit API-Schlüssel automatisch im Hintergrund, sonst ein einziger Text-Auftrag an die Claude-App
 * (bei vielen Spielen geht es im selben Fenster mit den nächsten weiter).
 */
export async function fillMissing(store, ids = [], { quiet = false } = {}) {
  const still = () => ids.filter((id) => needsKomplett(store.get('games', id)));
  // Mit BoardGameGeek-Schlüssel kommt das Cover oft schon vom Abgleich: kurz abwarten (höchstens 30 s).
  for (let t = 0; hasBggToken() && t < 60 && still().some((id) => isBggQueued(id)); t += 1) await new Promise((res) => setTimeout(res, 500));
  const open = still();
  if (!open.length) return 0;
  if (hasApiKey()) return enqueueKomplett(store, open, { quiet });
  const parts = [...new Set(open.flatMap((id) => missingParts(store.get('games', id))))].map(partLabel);
  return openKomplettDialog(store, open, {
    intro: `Bei ${plural(open.length, 'neuem Spiel', 'neuen Spielen')} fehlt noch: ${parts.join(', ')}. Claude hat es beim ersten Mal nicht mitgeliefert. Ein Text-Auftrag an deine Claude-App holt alles auf einmal, ohne Fotos und ohne Zusatzkosten; dafür sollte in Claude die Websuche eingeschaltet sein. Du kannst das Fenster auch schließen und es später in der Kartei mit „Alles ergänzen“ nachholen.`,
  });
}

// Warteschlange „Alles ergänzen“ über die Claude API: immer ein paar Spiele je Anfrage, nacheinander, ohne Klick.
const kQueue = [];
let kActive = false;
let kDone = 0;
let kRunning = [];
export const isKomplettQueued = (id) => kQueue.includes(id) || kRunning.includes(id);

/** Spiele für „Alles ergänzen“ über die Claude API einreihen. Liefert die Anzahl eingereihter Spiele. */
export function enqueueKomplett(store, ids, { quiet = false } = {}) {
  if (!hasApiKey()) return 0;
  let n = 0;
  for (const id of ids) {
    if (kQueue.includes(id) || !needsKomplett(store.get('games', id))) continue;
    kQueue.push(id);
    n += 1;
  }
  if (n && !quiet) toast(`Claude ergänzt jetzt Cover, Einsatzkarte und politische Einordnung für ${plural(n, 'Spiel', 'Spiele')} … App bitte geöffnet lassen.`);
  runKomplettQueue(store, quiet);
  return n;
}

async function runKomplettQueue(store, quiet) {
  if (kActive) return;
  kActive = true;
  kDone = 0;
  try {
    while (kQueue.length) {
      const batch = kQueue.splice(0, KOMPLETT_API_BATCH).map((id) => store.get('games', id)).filter((g) => needsKomplett(g));
      if (!batch.length) continue;
      // Läuft für eines davon gerade noch die Erkennung oder der Abgleich, kurz warten (höchstens 30 s).
      for (let t = 0; t < 60 && batch.some((g) => isQueued(g.id) || isBggQueued(g.id)); t += 1) await new Promise((res) => setTimeout(res, 500));
      const ready = batch.map((g) => store.get('games', g.id)).filter((g) => needsKomplett(g));
      if (!ready.length) continue;
      kRunning = ready.map((g) => g.id);
      try {
        const answer = await recognizeKomplett(ready);
        // Nur eine Antwort auf genau diesen Auftrag übernehmen, nie eine Erkennung, die Angaben überschreibt.
        if (!isKomplettAnswer(answer)) throw new Error('Claude hat nicht im erwarteten Format geantwortet.');
        kDone += await applyRecognition(store, answer, ready.map((g) => g.id), { strict: true });
      } catch (err) {
        if (err.fatal) { kQueue.splice(0); toast(err.message, 'danger'); break; }
        toast(`Ergänzen hat für ${plural(ready.length, 'Spiel', 'Spiele')} nicht geklappt: ${err.message || 'unbekannter Fehler'}. „Alles ergänzen“ versucht es erneut.`, 'warning');
      }
    }
  } finally {
    kActive = false;
    kRunning = [];
  }
  if (kDone && !quiet) toast(`Fertig: ${plural(kDone, 'Spiel', 'Spiele')} ergänzt`);
}

/** Dialog „Regalfoto erkennen“: Fotos und Auftrag an die Claude-App teilen, Antwort übernehmen. */
function openShelfDialog(store, photos) {
  const files = photos.map((b, n) => new File([b], `regal-${n + 1}.jpg`, { type: 'image/jpeg' }));
  // Ein Auftrag für alles: Rücken lesen, einordnen, Cover, Einsatzkarte und politische Einordnung.
  const prompt = shelfPrompt(files.length, { extra: fullExtra() });
  const share = canShareFiles(files);
  const canPaste = canReadClipboard();
  const urls = photos.map((b) => URL.createObjectURL(b));
  const dlg = openDialog({
    title: 'Regalfoto erkennen',
    subtitle: plural(files.length, 'Foto', 'Fotos'),
    className: 'sheet-recognize sheet-shelf',
    bodyHTML: `
      <p class="hint">Claude liest die Schachtelrücken und holt in einem Durchgang alles: Einordnung, Cover, Einsatzkarte und politische Einordnung. Erweiterungen werden am Grundspiel abgehakt, Spiele aus der Kartei nicht doppelt angelegt. Bei vielen Schachteln dauert das in Claude ein paar Minuten.</p>
      <ol class="recog-steps">
        <li>
          <h3>Foto und Auftrag an Claude geben</h3>
          <div class="shelf-thumbs">${urls.map((u) => `<img src="${esc(u)}" alt="Regalfoto">`).join('')}</div>
          <div class="btn-row">
            ${share ? `<button type="button" class="btn btn-primary" data-r="share">${icon('share')}<span>An Claude teilen</span></button>` : ''}
            <button type="button" class="btn ${share ? 'btn-ghost' : 'btn-primary'}" data-r="copy">${icon('copy')}<span>Auftrag kopieren</span></button>
            ${!share ? `<button type="button" class="btn btn-ghost" data-r="photos">${icon('download')}<span>Fotos speichern</span></button>` : ''}
          </div>
          <p class="hint small">Tipp: Regal gerade von vorn fotografieren, gut ausgeleuchtet, lieber zwei Fotos als eines mit winziger Schrift.</p>
        </li>
        <li>
          <h3>Antwort von Claude hier einfügen</h3>
          <div class="field"><label for="shelf-answer" class="visually-hidden">Antwort von Claude</label>
            <textarea id="shelf-answer" rows="5" data-r-answer placeholder="Die komplette Antwort mit dem JSON-Block einfügen"></textarea></div>
          <div class="btn-row">
            ${canPaste ? `<button type="button" class="btn btn-primary" data-r="paste">${icon('upload')}<span>Aus Zwischenablage übernehmen</span></button>` : ''}
            <button type="button" class="btn ${canPaste ? 'btn-ghost' : 'btn-primary'}" data-r="apply">${icon('check')}<span>Spiele übernehmen</span></button>
            ${FILE_BTN}
          </div>
          ${FILE_HINT}
        </li>
      </ol>
      <details class="recog-prompt"><summary>Auftrag ansehen</summary><pre>${esc(prompt)}</pre></details>`,
  });
  const answer = dlg.querySelector('[data-r-answer]');
  return new Promise((resolve) => {
    let result = null;
    const apply = async () => {
      if (!isShelfAnswer(answer.value)) throw new Error('Das ist keine Antwort auf ein Regalfoto. In Claude bei der Antwort auf „Kopieren“ tippen.');
      result = await applyShelf(store, answer.value);
      dlg.close();
      toast(shelfSummary(result), result.check || result.truncated ? 'warning' : 'ok');
    };
    wireAnswerFile(dlg, answer, apply);
    dlg.addEventListener('click', async (e) => {
      const el = e.target.closest('[data-r]');
      if (!el) return;
      try {
        if (el.dataset.r === 'share') {
          try {
            await navigator.share({ files, text: prompt, title: 'Regal erkennen' });
            toast('Geteilt – Claude antwortet mit einem JSON-Block. Diesen danach hier übernehmen.');
          } catch (err) {
            if (err.name !== 'AbortError') toast('Teilen nicht möglich – bitte „Auftrag kopieren“ verwenden.', 'danger');
          }
        }
        if (el.dataset.r === 'copy') {
          if (await copyText(prompt)) toast('Auftrag kopiert – in Claude einfügen');
          else toast('Kopieren hat nicht geklappt – bitte „Auftrag ansehen“ öffnen und markieren.', 'danger');
        }
        if (el.dataset.r === 'photos') files.forEach((f) => downloadBlob(f, f.name));
        if (el.dataset.r === 'paste') { answer.value = await readClipboard(); await apply(); }
        if (el.dataset.r === 'apply') {
          if (!answer.value.trim()) throw new Error('Bitte zuerst die Antwort von Claude einfügen.');
          await apply();
        }
      } catch (err) {
        answer.focus();
        toast(err.message || 'Das hat nicht geklappt.', 'danger');
      }
    });
    dlg.addEventListener('close', () => { urls.forEach((u) => URL.revokeObjectURL(u)); resolve(result); });
  });
}

/**
 * Sammel-Auftrag als Text an die eigene Claude-App (ohne Fotos, ohne Zusatzkosten) für bis zu `size` Spiele.
 * Claudes Antwort trägt nur den jeweiligen Teil ein und überschreibt sonst nichts. Sind danach noch Spiele offen,
 * öffnet sich das Fenster gleich mit den nächsten (kein erneutes Suchen nach dem Knopf).
 * cfg: { need (Filter), size, prompt (games → Text), title, intro, applyLabel, doneText (n, left) → Text, againLabel, noneText,
 *        prefer (Kennungen zuerst), only (genau diese, auch wenn schon vorhanden), limit (nur diese Kennungen), auto (API),
 *        continue (nach dem Übernehmen gleich mit den nächsten weiter) }
 */
async function openTextBatchDialog(store, cfg) {
  let total = 0;
  for (let round = 1; ; round += 1) {
    const r = await openTextBatchOnce(store, cfg, round);
    total += r.n;
    if (!r.next) return total;
  }
}

function openTextBatchOnce(store, cfg, round = 1) {
  // only: genau die Spiele aus prefer (auch wenn sie den Teil schon haben, z. B. „neu erstellen“)
  const pending = () => store.list('games').filter((g) => (cfg.only ? cfg.prefer.includes(g.id) : cfg.need(g) && (!cfg.limit || cfg.limit.includes(g.id))));
  const missing = pending();
  // prefer: diese Spiele zuerst (z. B. die gerade vom Regalfoto übernommenen)
  if (cfg.prefer?.length) missing.sort((a, b) => Number(cfg.prefer.includes(b.id)) - Number(cfg.prefer.includes(a.id)));
  const batch = missing.slice(0, cfg.size);
  if (!batch.length) { if (round === 1) toast(cfg.noneText); return Promise.resolve({ n: 0, next: false }); }
  const prompt = cfg.prompt(batch);
  const ids = batch.map((g) => g.id);
  const share = typeof navigator.share === 'function';
  const canPaste = canReadClipboard();
  const more = missing.length > batch.length;
  const dlg = openDialog({
    title: cfg.title,
    subtitle: `${plural(batch.length, 'Spiel', 'Spiele')}${more ? ` (${round > 1 ? 'die nächsten' : 'die ersten'} ${batch.length} von ${missing.length})` : ''}`,
    className: 'sheet-batch',
    bodyHTML: `
      <p class="hint">${esc(round > 1 ? `Weiter geht's: noch ${plural(missing.length, 'Spiel', 'Spiele')} offen. Gleicher Ablauf wie eben.` : cfg.intro)}</p>
      ${cfg.auto && hasApiKey() ? `<div class="btn-row"><button type="button" class="btn btn-primary" data-r="auto">${icon('sparkle')}<span>Automatisch über die Claude API</span></button></div>
      <p class="hint small">Oder ohne Zusatzkosten über deine Claude-App:</p>` : ''}
      <ol class="recog-steps">
        <li>
          <h3>Auftrag an Claude geben</h3>
          <div class="btn-row">
            ${share ? `<button type="button" class="btn btn-primary" data-r="share">${icon('share')}<span>An Claude teilen</span></button>` : ''}
            <button type="button" class="btn ${share ? 'btn-ghost' : 'btn-primary'}" data-r="copy">${icon('copy')}<span>Auftrag kopieren</span></button>
          </div>
        </li>
        <li>
          <h3>Antwort von Claude hier einfügen</h3>
          <div class="field"><label for="batch-answer" class="visually-hidden">Antwort von Claude</label>
            <textarea id="batch-answer" rows="5" data-r-answer placeholder="Die komplette Antwort mit dem JSON-Block einfügen"></textarea></div>
          <div class="btn-row">
            ${canPaste ? `<button type="button" class="btn btn-primary" data-r="paste">${icon('upload')}<span>Aus Zwischenablage übernehmen</span></button>` : ''}
            <button type="button" class="btn ${canPaste ? 'btn-ghost' : 'btn-primary'}" data-r="apply">${icon('check')}<span>${esc(cfg.applyLabel)}</span></button>
            ${FILE_BTN}
          </div>
          ${FILE_HINT}
        </li>
      </ol>
      ${more && !cfg.only && cfg.continue ? '<p class="hint small">Danach öffnet sich dieses Fenster gleich mit den nächsten Spielen. Schließen kannst du es jederzeit.</p>' : ''}
      ${more && !cfg.only && !cfg.continue ? '<p class="hint small">Danach diesen Knopf noch einmal tippen, dann kommen die nächsten Spiele dran.</p>' : ''}
      <details class="recog-prompt"><summary>Auftrag ansehen</summary><pre>${esc(prompt)}</pre></details>`,
  });
  const answer = dlg.querySelector('[data-r-answer]');
  let next = false;
  const apply = async () => {
    const info = {};
    const n = await applyRecognition(store, answer.value, ids, { strict: true, info });
    const left = cfg.only ? 0 : pending().length;
    // Weiter mit den nächsten, wenn diese Runde etwas gebracht hat und noch Spiele offen sind.
    next = !!cfg.continue && n > 0 && left > 0 && !cfg.only;
    dlg.close(); // zuerst schließen, sonst verschwindet der Hinweis mit dem Dialog
    if (info.truncated) toast(`Die Antwort war abgeschnitten: ${plural(n, 'Spiel', 'Spiele')} übernommen, ${left} noch offen.${next ? ' Weiter geht es mit den nächsten.' : ` Einfach „${cfg.againLabel}“ erneut tippen.`}`, 'warning');
    else toast(cfg.doneText(n, left));
    return n;
  };
  return new Promise((resolve) => {
    let applied = 0;
    wireAnswerFile(dlg, answer, async () => { applied = await apply(); });
    dlg.addEventListener('click', async (e) => {
      const el = e.target.closest('[data-r]');
      if (!el) return;
      try {
        if (el.dataset.r === 'share') {
          try { await navigator.share({ text: prompt, title: cfg.title }); toast('Geteilt – die Antwort von Claude danach hier übernehmen.'); } catch (err) {
            if (err.name !== 'AbortError') toast('Teilen nicht möglich – bitte „Auftrag kopieren“ verwenden.', 'danger');
          }
        }
        if (el.dataset.r === 'auto') {
          el.disabled = true;
          toast('Claude arbeitet … das kann eine Minute dauern.');
          try { answer.value = await cfg.auto(batch); applied = await apply(); } finally { el.disabled = false; }
        }
        if (el.dataset.r === 'copy') {
          if (await copyText(prompt)) toast('Auftrag kopiert – in Claude einfügen');
          else toast('Kopieren hat nicht geklappt – bitte „Auftrag ansehen“ öffnen und markieren.', 'danger');
        }
        if (el.dataset.r === 'paste') {
          answer.value = await readClipboard();
          if (!looksLikeAnswer(answer.value)) { answer.focus(); throw new Error('In der Zwischenablage steht keine Antwort für den Spielekompass. In Claude bei der Antwort auf „Kopieren“ tippen.'); }
          applied = await apply();
        }
        if (el.dataset.r === 'apply') {
          if (!answer.value.trim()) throw new Error('Bitte zuerst die Antwort von Claude einfügen.');
          applied = await apply();
        }
      } catch (err) {
        toast(err.message || 'Das hat nicht geklappt.', 'danger');
      }
    });
    dlg.addEventListener('close', () => resolve({ n: applied, next }));
  });
}

/**
 * „Alles ergänzen“: Cover, Einsatzkarte und politische Einordnung in einem Auftrag, je Spiel nur, was fehlt.
 * ids = nur diese Spiele (z. B. die neuen vom Regalfoto). Mit API-Schlüssel läuft es ohne Dialog im Hintergrund.
 */
export function openKomplettDialog(store, ids = null, extra = {}) {
  if (hasApiKey() && !extra.dialog) {
    const list = (ids || store.list('games').map((g) => g.id)).filter((id) => needsKomplett(store.get('games', id)));
    if (!list.length) { toast('Alle Spiele sind schon vollständig.'); return Promise.resolve(0); }
    return Promise.resolve(enqueueKomplett(store, list));
  }
  return openTextBatchDialog(store, {
    need: needsKomplett, size: KOMPLETT_BATCH, prompt: komplettPrompt, continue: true,
    ...(ids ? { prefer: ids, limit: ids } : {}),
    title: 'Alles ergänzen', againLabel: 'Alles ergänzen', applyLabel: 'Alles übernehmen',
    intro: 'Claude holt für jedes Spiel in einem Durchgang, was noch fehlt: Cover, Einsatzkarte (mit Varianten und Barrierefreiheit) und die ehrliche politische Einordnung mit Debriefing. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten; dafür sollte in Claude die Websuche eingeschaltet sein. Selbst Angepasstes bleibt.',
    noneText: 'Alle Spiele sind schon vollständig.',
    doneText: (n, left) => `${plural(n, 'Spiel', 'Spiele')} ergänzt${left ? ` – noch ${left} offen` : ' – alles vollständig'}`,
    ...extra,
  });
}

/** Sammel-Auftrag „Erweiterungen ergänzen“ für Spiele ohne Liste. */
export const openExpansionsBatchDialog = (store) => openTextBatchDialog(store, {
  need: needsExpansions, size: EXP_BATCH, prompt: expansionsPrompt,
  title: 'Erweiterungen ergänzen', againLabel: 'Erweiterungen ergänzen', applyLabel: 'Erweiterungen übernehmen',
  intro: 'Ein einziger Text-Auftrag an deine Claude-App, ganz ohne Fotos. Übernommen werden nur die Erweiterungen, alle anderen Angaben und deine Häkchen bleiben, wie sie sind.',
  noneText: 'Alle Spiele haben schon eine Liste der Erweiterungen.',
  doneText: (n, left) => `Erweiterungen für ${plural(n, 'Spiel', 'Spiele')} eingetragen${left ? ` – noch ${left} offen` : ''}`,
});

/** Sammel-Auftrag „Spielzeiten schätzen lassen“: realistische Dauer und Erklärzeit für den Abend-Planer. */
export const openDurationBatchDialog = (store) => openTextBatchDialog(store, {
  need: needsDuration, size: DUR_BATCH, prompt: durationPrompt,
  title: 'Spielzeiten schätzen lassen', againLabel: 'Spielzeiten von Claude schätzen lassen', applyLabel: 'Spielzeiten übernehmen',
  intro: 'Claude schätzt aus Erfahrungsberichten, wie lange eine Partie wirklich dauert und wie lange das Erklären braucht. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten. Übernommen werden nur die Spielzeiten. Eure eigenen gemessenen Zeiten haben später Vorrang.',
  noneText: 'Alle Spiele haben schon eine realistische Spielzeit.',
  doneText: (n, left) => `Spielzeiten für ${plural(n, 'Spiel', 'Spiele')} eingetragen${left ? ` – noch ${left} offen` : ''}`,
});

/** Sammel-Auftrag „Bilder ergänzen“: Claude sucht Schachtelbilder im Web (vor allem BoardGameGeek), ohne BGG-Schlüssel. */
export const openImagesBatchDialog = (store, extra = {}) => openTextBatchDialog(store, {
  need: needsImage, size: IMG_BATCH, prompt: imagesPrompt,
  title: 'Bilder ergänzen', againLabel: 'Bilder ergänzen', applyLabel: 'Bilder übernehmen',
  intro: 'Claude sucht im Web zu jedem Spiel ein Bild der Schachtel, am liebsten von BoardGameGeek. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten; dafür sollte in Claude die Websuche eingeschaltet sein. Die Bilder erscheinen im Verleih-Link und als Titelbild bei Spielen ohne eigenes Foto.',
  noneText: 'Alle Spiele haben schon ein Bild aus dem Web.',
  doneText: (n, left) => `Bilder für ${plural(n, 'Spiel', 'Spiele')} übernommen${left ? ` – noch ${left} ohne Bild` : ''}`,
  ...extra,
});

/** Sammel-Auftrag „Beschreibungen ergänzen“: worum es geht und pädagogischer Einsatz, z. B. für den Verleih-Link. */
export const openTextsBatchDialog = (store) => openTextBatchDialog(store, {
  need: needsText, size: TEXT_BATCH, prompt: textsPrompt,
  title: 'Beschreibungen ergänzen', againLabel: 'Beschreibungen ergänzen', applyLabel: 'Beschreibungen übernehmen',
  intro: 'Claude schreibt zu jedem Spiel, worum es geht und wofür es sich pädagogisch eignet. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten. Gefüllt werden nur leere Felder; was du selbst geschrieben hast, bleibt.',
  noneText: 'Alle Spiele haben schon eine Beschreibung.',
  doneText: (n, left) => `Beschreibungen für ${plural(n, 'Spiel', 'Spiele')} übernommen${left ? ` – noch ${left} offen` : ''}`,
});

/**
 * Sammel-Auftrag „Einsatzkarten ergänzen“: Einsatzkarte, Varianten, Barrierefreiheit und Material.
 * ids = nur diese Spiele (z. B. aus der Detailansicht); dann auch neu erstellen, wenn schon eine da ist.
 */
export const openEinsatzBatchDialog = (store, ids = null) => openTextBatchDialog(store, {
  need: needsEinsatz, size: ids ? ids.length : EINSATZ_BATCH, prompt: einsatzPrompt, auto: recognizeEinsatz, continue: true,
  ...(ids ? { prefer: ids, only: true } : {}),
  title: ids?.length === 1 ? 'Einsatzkarte erstellen' : 'Einsatzkarten ergänzen', againLabel: 'Einsatzkarten ergänzen', applyLabel: 'Einsatzkarten übernehmen',
  intro: 'Claude schreibt zu jedem Spiel die Einsatzkarte: kurz erklärt, Rolle der Anleitung, Stolpersteine, Reflexionsfragen, Varianten (Einstieg, Original, Profi, Kooperativ), Hinweise zur Barrierefreiheit und den Schachtelinhalt zum Prüfen beim Verleih. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten. Du kannst alles danach anpassen.',
  noneText: 'Alle Spiele haben schon eine Einsatzkarte.',
  doneText: (n, left) => `Einsatzkarte für ${plural(n, 'Spiel', 'Spiele')} übernommen${left ? ` – noch ${left} ohne` : ''}`,
});

/**
 * Sammel-Auftrag „Für politische Bildung prüfen“: Eignung (gut, bedingt, nicht) und politische Einsatzkarte.
 * ids = nur diese Spiele (z. B. aus der Detailansicht); dann auch neu prüfen, wenn schon eine Einordnung da ist.
 */
export const openPolitikBatchDialog = (store, ids = null) => openTextBatchDialog(store, {
  need: needsPolitik, size: ids ? ids.length : POL_BATCH, prompt: politikPrompt, continue: true,
  ...(ids ? { prefer: ids, only: true } : {}),
  title: ids?.length === 1 ? 'Für politische Bildung prüfen' : 'Für politische Bildung prüfen', againLabel: 'Für politische Bildung prüfen', applyLabel: 'Einordnung übernehmen',
  intro: 'Claude prüft ehrlich, ob ein Spiel eine gesellschaftliche Frage wirklich erfahrbar macht: gut, bedingt oder nicht geeignet, mit Begründung. Nur geeignete Spiele bekommen eine politische Einsatzkarte mit Debriefing (Erleben, Analysieren, Übertragen, Urteilen), Kontroversen und Regel-Interventionen. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten.',
  noneText: 'Alle Spiele sind schon für die politische Bildung geprüft.',
  doneText: (n, left) => `${plural(n, 'Spiel', 'Spiele')} eingeordnet${left ? ` – noch ${left} offen` : ''}`,
});

/**
 * Kurzanleitung schreiben lassen (Spielziel, Aufbau, Zug, Spielende, oft vergessene Regeln).
 * ids = nur diese Spiele (aus der Detailansicht); dann auch neu erstellen, wenn schon eine da ist.
 */
export const openAnleitungBatchDialog = (store, ids = null) => openTextBatchDialog(store, {
  need: needsAnleitung, size: ids ? ids.length : ANLEITUNG_BATCH, prompt: anleitungPrompt, continue: true,
  ...(ids ? { prefer: ids, only: true } : {}),
  title: ids?.length === 1 ? 'Kurzanleitung erstellen' : 'Kurzanleitungen ergänzen', againLabel: 'Kurzanleitungen ergänzen', applyLabel: 'Kurzanleitung übernehmen',
  intro: 'Claude fasst die Spielregel in eigenen Worten zusammen: Spielziel, Aufbau, Zugablauf, Spielende und oft vergessene Regeln, dazu ein Link zur offiziellen Spielregel. Ein Text-Auftrag an deine Claude-App, ohne Fotos und ohne Zusatzkosten; dafür sollte in Claude die Websuche eingeschaltet sein. Du kannst alles danach anpassen.',
  noneText: 'Alle Spiele haben schon eine Kurzanleitung.',
  doneText: (n, left) => `Kurzanleitung für ${plural(n, 'Spiel', 'Spiele')} übernommen${left ? ` – noch ${left} ohne` : ''}`,
});

/** Einheit aus einer Antwort von Claude anlegen. Liefert die neue Einheit. */
export async function addUnitFromAnswer(store, raw) {
  const unit = readUnit(raw, store.list('games').map((g) => g.id));
  return store.create('units', unit);
}

// ================================================================= Kartei sichern
export const KARTEI_APP = 'leeway-spielekompass';
// Frühere Formate, die sich ebenfalls einspielen lassen (Umzug aus dem LEEWAY Workspace)
const KARTEI_OLD = 'leeway-spielothek';
const WORKSPACE_BACKUP = 'leeway-workspace';

export async function exportKartei(store) {
  const games = store.list('games');
  const images = {};
  for (const g of games) {
    if (!g.cover) continue;
    const blob = await getImage(g.id).catch(() => null);
    if (blob) images[g.id] = await blobToDataURL(blob);
  }
  // Personen, Protokoll und Spieleabende reisen mit, damit eine Kartei-Datei die ganze Sammlung sichert.
  const json = JSON.stringify({
    app: KARTEI_APP, format: 1, exportedAt: new Date().toISOString(), games, images,
    people: store.list('people'), plays: store.list('plays'), evenings: store.list('evenings'), units: store.list('units'),
  });
  downloadBlob(new Blob([json], { type: 'application/json' }), `spielekompass-${todayISO()}.json`);
  await store.setSettings({ lastExportAt: new Date().toISOString() }).catch(() => {});
  return games.length;
}

/**
 * Spiele (mit Fotos) aus einer Kartei-Datei übernehmen. Eine Antwort-Datei von Claude (spielekompass-antwort)
 * wird wie „Antwort übernehmen“ angewendet, z. B. Einsatzkarten für alle Spiele auf einmal. Gleiche Spiele werden durch die neuere Fassung ersetzt.
 * Versteht auch die Kartei der früheren Spielothek und eine normale Sicherung des LEEWAY Workspace
 * (dort nur die Spiele, ohne Fotos).
 */
export async function importKartei(store, file) {
  const raw = await file.text();
  // Antwort-Datei von Claude (z. B. Einsatzkarten für die ganze Kartei): wie „Antwort übernehmen“, nur über die Kennung.
  if (looksLikeAnswer(raw) && !/"app"\s*:\s*"leeway-/.test(raw.slice(0, 200))) {
    if (isUnitAnswer(raw)) { await addUnitFromAnswer(store, raw); return 1; }
    // Antwort-Datei auf ein Regalfoto: Spiele anlegen, Fehlendes danach in einem Rutsch nachholen.
    if (isShelfAnswer(raw)) {
      const r = await applyShelf(store, raw);
      toast(shelfSummary(r), r.check || r.truncated ? 'warning' : 'ok');
      fillShelf(store, r);
      return r.added.length;
    }
    const ids = store.list('games').map((g) => g.id);
    return applyRecognition(store, raw, ids, { strict: true });
  }
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('Die Datei ist keine gültige JSON-Datei.'); }
  let list = null;
  if ((data?.app === KARTEI_APP || data?.app === KARTEI_OLD) && Array.isArray(data.games)) list = data.games;
  else if (data?.app === WORKSPACE_BACKUP && Array.isArray(data.collections?.games)) list = data.collections.games;
  if (!list) throw new Error('Diese Datei ist keine Kartei des Spielekompass (oder der früheren Spielothek).');
  const incoming = list.filter((g) => g && typeof g.id === 'string' && g.id && typeof g.title === 'string');
  const current = new Map(store.list('games').map((g) => [g.id, g]));
  const take = incoming.filter((g) => !current.has(g.id) || String(g.updatedAt || '') > String(current.get(g.id).updatedAt || ''));
  for (const g of take) {
    const url = data.images?.[g.id];
    if (url) {
      try { await putImage(g.id, await dataURLToBlob(url)); } catch { g.cover = false; }
    } else if (g.cover && !(await getImage(g.id).catch(() => null))) {
      g.cover = false; // Foto ist nicht in der Datei und auch nicht auf diesem Gerät
    }
  }
  const ids = new Set(take.map((g) => g.id));
  await store.replaceWhere('games', (g) => ids.has(g.id), take);
  // Personen, Protokoll und Spieleabende (ab Version 1.5): gleiche Einträge werden durch die neuere Fassung ersetzt.
  for (const col of ['people', 'plays', 'evenings', 'units']) {
    const list = Array.isArray(data[col]) ? data[col].filter((r) => r && typeof r.id === 'string' && r.id) : [];
    if (!list.length) continue;
    const have = new Map(store.list(col).map((r) => [r.id, r]));
    const newer = list.filter((r) => !have.has(r.id) || String(r.updatedAt || '') > String(have.get(r.id).updatedAt || ''));
    const newIds = new Set(newer.map((r) => r.id));
    if (newer.length) await store.replaceWhere(col, (r) => newIds.has(r.id), newer);
  }
  return take.length;
}

export const chipsList = (ids, labelFn, selected = []) =>
  ids.map((id) => `<span class="badge ${selected.includes(id) ? 'is-hit' : ''}">${esc(labelFn(id))}</span>`).join('');
