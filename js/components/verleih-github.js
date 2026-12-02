/**
 * Spielekompass: Kurzer Verleih-Link über GitHub und die eigene Website.
 *
 * Ablauf:
 *   1. Die App packt die Momentaufnahme der Kartei (wie beim langen Link) und verschlüsselt sie
 *      mit AES-GCM (256 Bit). Der Schlüssel bleibt auf dem Gerät und steht nur im Link (hinter „#“).
 *   2. Mit einem fein begrenzten GitHub-Schlüssel (nur „Contents“ des eigenen Repos) legt sie die
 *      verschlüsselte Datei unter verleih/<Kennung>.txt ins Repo, dazu ab 1.15.0 die Cover aus dem Web
 *      (verkleinert, ebenfalls verschlüsselt) unter verleih/<Kennung>/<Name>.txt. Alles in einem Commit.
 *   3. Die Gast-Seite holt die Dateien aus dem öffentlichen Repo (raw.githubusercontent.com, Ausweichweg:
 *      eigene Website) und entschlüsselt sie mit dem Schlüssel aus dem Link. GitHub und der Webhoster sehen
 *      nur unlesbare Daten. Eigene Fotos werden nie hochgeladen, nur Bilder mit einer Web-Adresse.
 * Kennung und Schlüssel bleiben gleich: Der Link ändert sich nie, „Aktualisieren“ überschreibt nur die Datei.
 */
import { pack, unpack } from './verleih.js';

const GH_KEY = 'leeway-spielekompass-github';
const API = 'https://api.github.com';
export const VERLEIH_DIR = 'verleih';
/** Anleitung: neuen fein begrenzten Schlüssel anlegen. */
export const GH_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

// ---------------------------------------------------------------- Einstellungen auf dem Gerät
/** { token, repo: 'name/repo', branch, id, key, at } – nur auf diesem Gerät, nie in Sicherungen. */
export function getGithub() {
  try { return JSON.parse(localStorage.getItem(GH_KEY) || 'null') || {}; } catch { return {}; }
}
export function setGithub(patch) {
  const next = { ...getGithub(), ...patch };
  try { localStorage.setItem(GH_KEY, JSON.stringify(next)); } catch { /* privater Modus */ }
  return next;
}
export const hasGithub = () => { const g = getGithub(); return !!(g.token && g.repo); };
export const looksLikeToken = (t) => /^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(String(t || '').trim());
export const looksLikeRepo = (r) => /^[\w.-]+\/[\w.-]+$/.test(String(r || '').trim());

// ---------------------------------------------------------------- Hilfen
const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (str) => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

/** Feste Kennung (12 Zeichen) und fester Schlüssel (32 Byte) für diesen Link, einmal erzeugt. */
export function linkIdentity() {
  const g = getGithub();
  if (g.id && g.key) return { id: g.id, key: g.key };
  const id = b64url(random(9));
  const key = b64url(random(32));
  setGithub({ id, key });
  return { id, key };
}

// ---------------------------------------------------------------- Verschlüsseln
const FORMAT = 'SK1';
async function aesKey(key, usage) {
  return crypto.subtle.importKey('raw', fromB64url(key), { name: 'AES-GCM' }, false, [usage]);
}
/** Objekt → „SK1.<iv>.<Daten>“ (gepackt, dann verschlüsselt). */
export async function seal(obj, key) {
  const iv = random(12);
  const plain = new TextEncoder().encode(await pack(obj));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key, 'encrypt'), plain));
  return `${FORMAT}.${b64url(iv)}.${b64url(data)}`;
}
export async function unseal(text, key) {
  const [fmt, iv, data] = String(text || '').trim().split('.');
  if (fmt !== FORMAT || !iv || !data) throw new Error('Die Kartei hinter diesem Link hat ein unbekanntes Format.');
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await aesKey(key, 'decrypt'), fromB64url(data));
  } catch {
    throw new Error('Dieser Link passt nicht zur Kartei. Bitte den ganzen Link öffnen, so wie du ihn bekommen hast.');
  }
  return unpack(new TextDecoder().decode(plain));
}

// ---------------------------------------------------------------- Cover (Bilder)
const FORMAT_BIN = 'SK1B';
/** Bytes → „SK1B.<iv>.<Daten>“ (verschlüsselt, als Text, damit es in einem Commit mitgehen kann). */
export async function sealBytes(bytes, key) {
  const iv = random(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key, 'encrypt'), bytes));
  return `${FORMAT_BIN}.${b64url(iv)}.${b64url(data)}`;
}
export async function unsealBytes(text, key) {
  const [fmt, iv, data] = String(text || '').trim().split('.');
  if (fmt !== FORMAT_BIN || !iv || !data) throw new Error('Unbekanntes Bildformat.');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await aesKey(key, 'decrypt'), fromB64url(data)));
}
/**
 * Dateiname eines Covers: aus Schlüssel und Bildadresse abgeleitet (16 Zeichen). Gleiche Adresse → gleicher Name,
 * also wird nichts doppelt hochgeladen. Ohne den Schlüssel lässt sich vom Namen nicht auf das Spiel schließen.
 */
export async function coverName(url, key) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${key}|${url}`)));
  return b64url(hash).slice(0, 16);
}
export const isCoverName = (n) => /^[\w-]{16}$/.test(String(n || ''));
export const COVER_PX = 400; // längste Kante der Cover für Gäste
/** Lädt ein Bild aus dem Web und verkleinert es auf höchstens 400 px (JPEG). Liefert Bytes. */
export async function shrinkCover(url, timeout = 20000) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    const t = setTimeout(() => { el.src = ''; reject(new Error('Zeitüberschreitung')); }, timeout);
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    el.onload = () => { clearTimeout(t); resolve(el); };
    el.onerror = () => { clearTimeout(t); reject(new Error('Bild nicht ladbar')); };
    el.src = url;
  });
  const k = Math.min(1, COVER_PX / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; // durchsichtige PNGs nicht schwarz werden lassen
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  // Schlägt fehl, wenn der Bildserver das Kopieren nicht erlaubt (CORS): dann kein Cover für dieses Spiel.
  const blob = await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild nicht kopierbar'))), 'image/jpeg', 0.8));
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------------------------------------------------------------- Kurzer Link
/**
 * Teil hinter „#“: „k.<Kennung>.<Schlüssel>.<Quelle>“. Quelle = „name/repo/zweig“ (base64url): Liefert die Website
 * die Datei (noch) nicht aus, holt die Gast-Seite sie direkt aus dem GitHub-Repo.
 */
export const shortHash = ({ id, key, repo, branch }) => `k.${id}.${key}${repo ? `.${b64url(new TextEncoder().encode(`${repo}/${branch || 'main'}`))}` : ''}`;
export function parseShortHash(hash) {
  const m = /^#?k\.([\w-]{8,32})\.([\w-]{40,48})(?:\.([\w-]{4,200}))?$/.exec(String(hash || '').trim());
  if (!m) return null;
  let src = null;
  if (m[3]) {
    try {
      const parts = new TextDecoder().decode(fromB64url(m[3])).split('/');
      if (parts.length === 3 && parts.every((x) => /^[\w.-]{1,100}$/.test(x) && x !== '..' && x !== '.')) src = { repo: `${parts[0]}/${parts[1]}`, branch: parts[2] };
    } catch { /* ohne Quelle */ }
  }
  return { id: m[1], key: m[2], ...(src || {}) };
}
/** Datei direkt im öffentlichen GitHub-Repo (Ausweichweg, solange die Website sie noch nicht ausliefert). */
export const rawUrl = ({ id, repo, branch }) => `https://raw.githubusercontent.com/${repo}/${branch || 'main'}/${VERLEIH_DIR}/${id}.txt`;
export const fileUrl = (id, base = location.href) => new URL(`${VERLEIH_DIR}/${id}.txt`, String(base).split('#')[0]).href;
/** Cover eines kurzen Links: zuerst aus dem Repo, sonst von der eigenen Website. */
export const coverUrls = ({ id, repo, branch }, name, base = location.href) => [
  ...(repo ? [`https://raw.githubusercontent.com/${repo}/${branch || 'main'}/${VERLEIH_DIR}/${id}/${name}.txt`] : []),
  new URL(`${VERLEIH_DIR}/${id}/${name}.txt`, String(base).split('#')[0]).href,
];
/** Gast-Seite: Cover holen und entschlüsseln. Liefert eine Blob-Adresse (bleibt nur im Browser) oder ''. */
export async function loadCover(link, name, base = location.href) {
  if (!isCoverName(name)) return '';
  for (const url of coverUrls(link, name, base)) {
    try {
      const res = await fetch(url, { cache: 'no-cache', referrerPolicy: 'no-referrer', credentials: 'omit' });
      if (!res.ok) continue;
      const bytes = await unsealBytes(await res.text(), link.key);
      return URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    } catch { /* nächste Quelle */ }
  }
  return '';
}

// ---------------------------------------------------------------- GitHub
async function gh(path, { token, method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new Error('GitHub ist gerade nicht erreichbar. Bist du online?');
  }
  if (res.status === 401) throw new Error('GitHub hat den Schlüssel abgelehnt. Ist er abgelaufen oder falsch kopiert?');
  if (res.status === 403) throw new Error('Der GitHub-Schlüssel darf hier nichts ändern. Bitte bei „Repository permissions → Contents“ „Read and write“ wählen.');
  return res;
}

/** Prüft den Schlüssel und findet das Repo. Liefert { repo, branch }. */
export async function connectGithub(token, repoWanted = '') {
  token = String(token || '').trim();
  let repo = String(repoWanted || '').trim();
  if (!repo) {
    const res = await gh('/user/repos?per_page=100&sort=updated', { token });
    if (!res.ok) throw new Error('Die Repos ließen sich nicht abfragen.');
    const list = (await res.json()).filter((r) => r.permissions?.push);
    const pick = list.find((r) => /spielekompass/i.test(r.name)) || (list.length === 1 ? list[0] : null);
    if (!pick) throw new Error(list.length ? 'Der Schlüssel darf mehrere Repos ändern. Bitte das Repo unten eintragen (z. B. name/spielekompass).' : 'Der Schlüssel darf kein Repo ändern. Bitte beim Anlegen das Spielekompass-Repo auswählen.');
    repo = pick.full_name;
  }
  if (!looksLikeRepo(repo)) throw new Error('Das Repo bitte als „name/repo“ eintragen.');
  const res = await gh(`/repos/${repo}`, { token });
  if (res.status === 404) throw new Error(`Das Repo „${repo}“ gibt es nicht oder der Schlüssel darf es nicht sehen.`);
  if (!res.ok) throw new Error('GitHub hat nicht wie erwartet geantwortet.');
  const info = await res.json();
  if (info.permissions && !info.permissions.push) throw new Error('Der Schlüssel darf in diesem Repo nichts ändern. Bitte „Contents: Read and write“ wählen.');
  setGithub({ token, repo: info.full_name, branch: info.default_branch || 'main' });
  return { repo: info.full_name, branch: info.default_branch || 'main' };
}

export function disconnectGithub() {
  const g = getGithub();
  // Kennung und Schlüssel bleiben, damit der verschickte Link nach erneutem Verbinden weiter passt.
  try { localStorage.setItem(GH_KEY, JSON.stringify({ id: g.id, key: g.key, at: g.at, sha: g.sha })); } catch { /* privater Modus */ }
}

const COVER_ROW = 15; // Spalte „Bild“ in der Momentaufnahme (siehe verleih.js snapshotRow)
const TREE_CHUNK = 20; // so viele Cover je Anfrage an GitHub (bleibt unter den Grenzen für Anfragen)

/** Namen der Cover, die schon im Repo liegen (verleih/<Kennung>/). */
async function existingCovers(g, id) {
  const res = await gh(`/repos/${g.repo}/contents/${VERLEIH_DIR}/${id}?ref=${encodeURIComponent(g.branch || 'main')}`, { token: g.token });
  if (res.status === 404) return new Set();
  if (!res.ok) throw new Error(`GitHub hat die Liste der Cover nicht geliefert (Fehler ${res.status}).`);
  const list = await res.json().catch(() => []);
  return new Set((Array.isArray(list) ? list : []).map((f) => String(f.name || '').replace(/\.txt$/, '')).filter(isCoverName));
}

/** Schreibt Dateien { Pfad: Text } als einen Commit in den Zweig (Git-Daten-Schnittstelle). */
async function commitFiles(g, files, message) {
  const branch = encodeURIComponent(g.branch || 'main');
  const json = async (res, what) => {
    if (!res.ok) throw new Error(`GitHub: ${what} hat nicht geklappt (Fehler ${res.status}).`);
    return res.json();
  };
  const entries = Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await json(await gh(`/repos/${g.repo}/git/ref/heads/${branch}`, { token: g.token }), 'Zweig lesen');
    const head = ref.object.sha;
    const commit = await json(await gh(`/repos/${g.repo}/git/commits/${head}`, { token: g.token }), 'Stand lesen');
    let tree = commit.tree.sha;
    for (let i = 0; i < entries.length; i += TREE_CHUNK) {
      const t = await json(await gh(`/repos/${g.repo}/git/trees`, { token: g.token, method: 'POST', body: { base_tree: tree, tree: entries.slice(i, i + TREE_CHUNK) } }), 'Dateien ablegen');
      tree = t.sha;
    }
    if (tree === commit.tree.sha) return head; // nichts geändert
    const made = await json(await gh(`/repos/${g.repo}/git/commits`, { token: g.token, method: 'POST', body: { message, tree, parents: [head] } }), 'Commit anlegen');
    const upd = await gh(`/repos/${g.repo}/git/refs/heads/${branch}`, { token: g.token, method: 'PATCH', body: { sha: made.sha, force: false } });
    if (upd.ok) return made.sha;
    if (upd.status !== 422 && upd.status !== 409) throw new Error(`GitHub hat den Commit nicht angenommen (Fehler ${upd.status}).`);
    // Inzwischen hat sich der Zweig geändert (z. B. anderes Gerät): mit dem neuen Stand noch einmal.
  }
  throw new Error('GitHub meldet einen Konflikt. Bitte gleich noch einmal tippen.');
}

/**
 * Legt die verschlüsselte Kartei und die Cover ab (ein Commit). Nur Bilder mit Web-Adresse, nie eigene Fotos.
 * Cover, die sich nicht laden oder kopieren lassen, fehlen bei Gästen (dort stehen dann die Anfangsbuchstaben).
 * onProgress(fertig, alle) beim Verkleinern. Liefert { url, path, content, covers, missing }.
 */
export async function publishShort(data, { base = location.href, onProgress = null, imageUrl = (x) => x } = {}) {
  const g = getGithub();
  if (!g.token || !g.repo) throw new Error('Erst GitHub verbinden.');
  const ident = linkIdentity();
  const path = `${VERLEIH_DIR}/${ident.id}.txt`;
  const rows = (data.g || []).map((r) => [...r]);
  const files = {};
  // Cover: Web-Adresse → Name. Schon vorhandene nicht noch einmal hochladen.
  const wanted = [];
  for (const r of rows) {
    const url = imageUrl(r[COVER_ROW]);
    r[COVER_ROW] = '';
    if (url) wanted.push({ r, url, name: await coverName(url, ident.key) });
  }
  let have = new Set();
  if (wanted.length) have = await existingCovers(g, ident.id);
  const todo = [...new Map(wanted.filter((w) => !have.has(w.name)).map((w) => [w.name, w])).values()];
  const ok = new Set(have);
  let done = 0;
  const worker = async () => {
    while (todo.length) {
      const w = todo.shift();
      try {
        files[`${VERLEIH_DIR}/${ident.id}/${w.name}.txt`] = await sealBytes(await shrinkCover(w.url), ident.key);
        ok.add(w.name);
      } catch { /* dieses Cover fehlt bei Gästen */ }
      done += 1;
      onProgress?.(done, done + todo.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // Alle gewünschten Cover stehen in der Kartei. Was der Browser nicht kopieren durfte (z. B. BoardGameGeek erlaubt
  // das nicht), holt die GitHub-Action (tools/verleih-cover.mjs) über einen verschlüsselten Auftrag nach.
  for (const w of wanted) w.r[COVER_ROW] = `@${w.name}`;
  const pending = [...new Map(wanted.filter((w) => !ok.has(w.name)).map((w) => [w.name, { name: w.name, url: w.url }])).values()];
  if (pending.length) files[`${VERLEIH_DIR}/${ident.id}/auftrag.txt`] = await seal({ v: 1, jobs: pending }, ident.key);
  const content = await seal({ ...data, g: rows }, ident.key);
  files[path] = content;
  await commitFiles(g, files, 'Verleih-Link aktualisiert (Spielekompass)');
  setGithub({ at: new Date().toISOString(), sha: '', coversWanted: new Set(wanted.map((w) => w.name)).size, coversPending: pending.length });
  const page = new URL('leihen.html', String(base).split('#')[0]).href;
  return {
    url: `${page}#${shortHash({ ...ident, repo: g.repo, branch: g.branch })}`, path, content,
    covers: new Set(wanted.filter((w) => ok.has(w.name)).map((w) => w.name)).size, pending: pending.length,
  };
}

/**
 * Stand der Cover-Action (verleih/<Kennung>/status.json, nur Zahlen, unverschlüsselt).
 * Liefert null, solange es noch keinen gibt, sonst { stand: 'fertig'|'kein-schluessel'|'schluessel-falsch', fertig, alle, fehlt, at }.
 */
export async function coverStatus() {
  const g = getGithub();
  if (!g.repo || !g.id) return null;
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${g.repo}/${g.branch || 'main'}/${VERLEIH_DIR}/${g.id}/status.json?t=${Date.now()}`, { cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (!res.ok) return null;
    const st = await res.json();
    return st && typeof st === 'object' ? st : null;
  } catch { return null; }
}

/**
 * Prüft, ob die Website die neue Fassung schon ausliefert (sie wird nach dem Hochladen neu gebaut).
 * Liefert true, sobald die Datei auf der Website genau dem Hochgeladenen entspricht.
 */
export async function isLive(content, id, base = location.href) {
  return sameText(`${fileUrl(id, base)}?t=${Date.now()}`, content);
}
/** Stimmt die Datei im GitHub-Repo (raw.githubusercontent.com) mit dem Hochgeladenen überein? Von dort lesen Gäste zuerst. */
export async function isLiveRaw(content, link) {
  if (!link?.repo) return false;
  return sameText(`${rawUrl(link)}?t=${Date.now()}`, content, { referrerPolicy: 'no-referrer', credentials: 'omit' });
}
async function sameText(url, content, opts = {}) {
  try {
    const res = await fetch(url, { cache: 'no-store', ...opts });
    return res.ok && (await res.text()).trim() === String(content).trim();
  } catch { return false; }
}

/**
 * Gast-Seite: Kartei zu einem kurzen Link holen und entschlüsseln.
 * Ab 1.14.2 zuerst direkt aus dem GitHub-Repo: Dort liegt nach „Link aktualisieren“ sofort der neue Stand.
 * Die Website (statichost) lieferte teils noch lange eine ältere Fassung aus, Gäste sahen dann alte Daten.
 * Die Website ist nur noch der Ausweichweg (GitHub nicht erreichbar oder ältere Links ohne Repo-Angabe).
 * Liefert { data, quelle: 'github'|'website' }.
 */
export async function loadShort(link, base = location.href) {
  const get = async (url, opts) => {
    try {
      const res = await fetch(url, opts);
      if (!res.ok) return { status: res.status };
      const text = (await res.text()).trim();
      return text.startsWith(`${FORMAT}.`) ? { text } : { status: 'kein-format' };
    } catch { return { status: 'offline' }; }
  };
  let got = { status: 'kein-repo' };
  let quelle = 'github';
  if (link.repo) got = await get(`${rawUrl(link)}?t=${Date.now()}`, { cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!got.text) {
    const alt = await get(`${fileUrl(link.id, base)}?t=${Date.now()}`, { cache: 'no-store' });
    if (alt.text || !link.repo) { got = alt; quelle = 'website'; }
  }
  if (!got.text) {
    if (got.status === 'offline') throw new Error('Die Kartei ließ sich nicht laden. Bist du online?');
    throw new Error('Diese Kartei gibt es (noch) nicht. Wurde der Link gerade erst erzeugt, in ein bis zwei Minuten noch einmal öffnen.');
  }
  return { data: await unseal(got.text, link.key), quelle };
}
