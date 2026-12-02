/**
 * Spielekompass: Cover für den kurzen Verleih-Link holen (läuft als GitHub-Action, siehe .github/workflows/verleih-cover.yml).
 *
 * Warum: Viele Bildserver (z. B. BoardGameGeek) erlauben dem Browser nicht, ihre Bilder zu kopieren (CORS).
 * Die App legt deshalb einen verschlüsselten Auftrag ab: verleih/<Kennung>/auftrag.txt mit [{ name, url }].
 * Dieses Skript entschlüsselt ihn mit dem Geheimnis VERLEIH_SCHLUESSEL (= Schlüssel aus dem Link), lädt jedes Bild,
 * verkleinert es auf 400 px (ImageMagick), verschlüsselt es wieder (AES-GCM, Format „SK1B.<iv>.<Daten>“) und legt es
 * unter verleih/<Kennung>/<Name>.txt ab. Gäste entschlüsseln es mit dem Schlüssel aus dem Link.
 *
 * Datenschutz: Im öffentlichen Protokoll der Action stehen nur Zahlen, keine Adressen oder Spieltitel.
 * Der Stand landet unverschlüsselt in verleih/<Kennung>/status.json (nur Zahlen).
 *
 * Aufruf: node tools/verleih-cover.mjs [Ordner]   (Standard: verleih)
 * Nur für Tests: VERLEIH_ERLAUBE_HTTP=1 erlaubt http-Adressen.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const DIR = process.argv[2] || 'verleih';
const KEY = String(process.env.VERLEIH_SCHLUESSEL || '').trim();
const HTTP_OK = process.env.VERLEIH_ERLAUBE_HTTP === '1';
const MAX_BYTES = 15 * 1024 * 1024;
const PX = 400;

const fromB64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function aesKey() {
  const k = fromB64url(KEY);
  if (k.length !== 32) throw new Error('Schlüssel hat nicht 32 Byte');
  return k;
}
/** „SK1.<iv>.<Daten>“ → Objekt (wie unseal + unpack in der App). */
function unseal(text) {
  const [fmt, iv, data] = String(text).trim().split('.');
  if (fmt !== 'SK1' || !iv || !data) throw new Error('Format');
  const raw = fromB64url(data);
  const d = crypto.createDecipheriv('aes-256-gcm', aesKey(), fromB64url(iv));
  d.setAuthTag(raw.subarray(raw.length - 16));
  const plain = Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8');
  const body = fromB64url(plain.slice(1));
  const json = plain[0] === 'z' ? zlib.inflateRawSync(body) : plain[0] === 'j' ? body : null;
  if (!json) throw new Error('Format');
  return JSON.parse(json.toString('utf8'));
}
/** Bytes → „SK1B.<iv>.<Daten>“ (wie sealBytes in der App: Daten + 16 Byte Prüfwert). */
function sealBytes(bytes) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
  const data = Buffer.concat([c.update(bytes), c.final(), c.getAuthTag()]);
  return `SK1B.${b64url(iv)}.${b64url(data)}`;
}

function okUrl(u) {
  try {
    const x = new URL(String(u));
    if (x.username || x.password) return false;
    if (x.protocol === 'https:') return true;
    return HTTP_OK && x.protocol === 'http:';
  } catch { return false; }
}

async function download(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Spielekompass-Cover/1.0', Accept: 'image/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) throw new Error('Größe');
  return buf;
}

/** Verkleinert auf höchstens 400 px, weißer Hintergrund, JPEG. Ohne ImageMagick: kleine Bilder unverändert. */
function shrink(buf) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-'));
  try {
    const src = path.join(tmp, 'ein');
    const out = path.join(tmp, 'aus.jpg');
    fs.writeFileSync(src, buf);
    try {
      execFileSync('convert', [`${src}[0]`, '-auto-orient', '-resize', `${PX}x${PX}>`, '-background', 'white', '-flatten', '-strip', '-quality', '80', out], { stdio: 'ignore', timeout: 30000 });
      return fs.readFileSync(out);
    } catch {
      if (buf.length <= 300 * 1024 && /^\xff\xd8|^\x89PNG/.test(buf.subarray(0, 4).toString('latin1'))) return buf;
      throw new Error('Bild ließ sich nicht verkleinern');
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function writeStatus(dir, status) {
  fs.writeFileSync(path.join(dir, 'status.json'), `${JSON.stringify({ ...status, at: new Date().toISOString() })}\n`);
}

async function main() {
  if (!fs.existsSync(DIR)) { console.log('Kein Ordner verleih/.'); return; }
  for (const id of fs.readdirSync(DIR)) {
    const dir = path.join(DIR, id);
    const auftrag = path.join(dir, 'auftrag.txt');
    if (!/^[\w-]{8,32}$/.test(id) || !fs.existsSync(auftrag)) continue;
    if (!KEY) { writeStatus(dir, { stand: 'kein-schluessel' }); console.log(`${id}: Geheimnis VERLEIH_SCHLUESSEL fehlt.`); continue; }
    let jobs;
    try { jobs = unseal(fs.readFileSync(auftrag, 'utf8')).jobs; } catch {
      writeStatus(dir, { stand: 'schluessel-falsch' });
      console.log(`${id}: Auftrag ließ sich nicht entschlüsseln (Geheimnis passt nicht zum Link).`);
      continue;
    }
    jobs = (Array.isArray(jobs) ? jobs : []).filter((j) => j && /^[\w-]{16}$/.test(String(j.name)) && okUrl(j.url)).slice(0, 1000);
    let neu = 0;
    let fehlt = 0;
    for (const j of jobs) {
      const file = path.join(dir, `${j.name}.txt`);
      if (fs.existsSync(file)) continue;
      try {
        fs.writeFileSync(file, sealBytes(shrink(await download(j.url))));
        neu += 1;
      } catch { fehlt += 1; }
    }
    const fertig = jobs.filter((j) => fs.existsSync(path.join(dir, `${j.name}.txt`))).length;
    writeStatus(dir, { stand: 'fertig', fertig, alle: jobs.length, fehlt });
    console.log(`${id}: ${neu} neue Cover, ${fertig} von ${jobs.length} vorhanden, ${fehlt} nicht ladbar.`);
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
