/**
 * Spielekompass: Kurzer Verleih-Link über GitHub und die eigene Website.
 *
 * Ablauf:
 *   1. Die App packt die Momentaufnahme der Kartei (wie beim langen Link) und verschlüsselt sie
 *      mit AES-GCM (256 Bit). Der Schlüssel bleibt auf dem Gerät und steht nur im Link (hinter „#“).
 *   2. Mit einem fein begrenzten GitHub-Schlüssel (nur „Contents“ des eigenen Repos) legt sie die
 *      verschlüsselte Datei unter verleih/<Kennung>.txt ins Repo. Die Website (statichost.eu) wird daraus
 *      gebaut und liefert die Datei aus.
 *   3. Die Gast-Seite holt verleih/<Kennung>.txt von derselben Website und entschlüsselt sie mit dem Schlüssel
 *      aus dem Link. GitHub und der Webhoster sehen nur unlesbare Daten.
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
const utf8ToB64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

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

/** Legt die verschlüsselte Kartei ab bzw. überschreibt sie. Liefert { url, path }. */
export async function publishShort(data, base = location.href) {
  const g = getGithub();
  if (!g.token || !g.repo) throw new Error('Erst GitHub verbinden.');
  const ident = linkIdentity();
  const path = `${VERLEIH_DIR}/${ident.id}.txt`;
  const content = await seal(data, ident.key);
  const put = (sha) => gh(`/repos/${g.repo}/contents/${path}`, {
    token: g.token, method: 'PUT',
    body: { message: 'Verleih-Link aktualisiert (Spielekompass)', content: utf8ToB64(content), branch: g.branch || 'main', ...(sha ? { sha } : {}) },
  });
  // Mit der zuletzt gemerkten Fassung (sha) überschreiben. Passt sie nicht (z. B. anderes Gerät), aktuelle Fassung holen und noch einmal.
  let res = await put(g.sha);
  if (res.status === 409 || res.status === 422) {
    const cur = await gh(`/repos/${g.repo}/contents/${path}?ref=${encodeURIComponent(g.branch || 'main')}`, { token: g.token });
    if (!cur.ok && cur.status !== 404) throw new Error('Die bisherige Datei ließ sich bei GitHub nicht lesen.');
    res = await put(cur.ok ? (await cur.json()).sha : undefined);
  }
  if (res.status === 409 || res.status === 422) throw new Error('GitHub meldet einen Konflikt. Bitte gleich noch einmal tippen.');
  if (!res.ok) throw new Error(`GitHub hat die Datei nicht angenommen (Fehler ${res.status}).`);
  const saved = await res.json().catch(() => ({}));
  setGithub({ sha: saved?.content?.sha || '' });
  setGithub({ at: new Date().toISOString() });
  const page = new URL('leihen.html', String(base).split('#')[0]).href;
  return { url: `${page}#${shortHash({ ...ident, repo: g.repo, branch: g.branch })}`, path, content };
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
