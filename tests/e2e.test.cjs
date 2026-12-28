/**
 * Automatische Funktionstests (Ende-zu-Ende) mit Playwright.
 * Start:  node tests/e2e.test.cjs
 * Spielekompass: prüft die App so, wie ein Mensch sie bedient: tippen, ausfüllen, neu laden.
 */
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createServer } = require('../tools/serve.cjs');

const PORT = 8093;
const BASE = `http://localhost:${PORT}/`;
const results = [];
let failures = 0;

async function test(name, fn) {
  try {
    await fn();
    results.push(`  ✓ ${name}`);
  } catch (err) {
    failures += 1;
    const at = (String(err.stack).match(/e2e\.test\.cjs:(\d+)/) || [])[1];
    results.push(`  ✗ ${name}\n      ${String(err.message).split('\n')[0]}${at ? ` (Zeile ${at})` : ''}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/**
 * GitHub für den kurzen Verleih-Link nachbilden: Repo-Abfrage, Datei lesen/schreiben.
 * Hochgeladene Dateien liefert danach die „Website“ (BASE/verleih/…) aus, wie nach dem Bauen bei statichost.eu.
 */
const VERLEIH_FILES = new Set();
process.on('exit', () => {
  for (const f of VERLEIH_FILES) { try { fs.unlinkSync(f); } catch { /* schon weg */ } }
  // Leere Cover-Ordner der Tests wieder entfernen (echte Dateien unter verleih/ bleiben unangetastet).
  for (const f of VERLEIH_FILES) { try { fs.rmdirSync(path.dirname(f)); } catch { /* nicht leer oder verleih/ selbst */ } }
  try { fs.rmdirSync(path.join(__dirname, '..', 'verleih')); } catch { /* nicht leer oder nicht da */ }
});

async function mockGithub(ctx) {
  const state = { files: new Map(), commits: [], auth: [], head: 1 };
  const trees = new Map();
  const commits = new Map();
  const real = new Map();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-github-api-version', 'access-control-allow-methods': 'GET, PUT', 'content-type': 'application/json' };
  await ctx.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    state.auth.push(req.headers().authorization || '');
    const url = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, headers: cors, body: JSON.stringify(body) });
    if (url.pathname === '/user/repos') return json(200, [{ name: 'anderes', full_name: 'test/anderes', permissions: { push: false } }, { name: 'spielekompass', full_name: 'test/spielekompass', permissions: { push: true } }]);
    if (url.pathname === '/repos/test/spielekompass') return json(200, { full_name: 'test/spielekompass', default_branch: 'main', permissions: { push: true } });
    const repo = '/repos/test/spielekompass';
    const m = new RegExp('^' + repo + '/contents/(.+)$').exec(url.pathname);
    if (m && req.method() === 'GET') {
      if (state.files.has(m[1])) return json(200, { sha: 'sha-' + m[1] });
      const inDir = [...real.keys()].filter((k) => k.startsWith(m[1] + '/')).map((k) => ({ name: k.slice(m[1].length + 1), type: 'file' }));
      return inDir.length ? json(200, inDir) : json(404, { message: 'Not Found' });
    }
    // Git-Daten-Schnittstelle: Bäume und Commits im Speicher, beim Verschieben des Zweigs landen die Dateien wirklich im Repo.
    if (url.pathname === repo + '/git/ref/heads/main') return json(200, { object: { sha: 'commit-' + state.head } });
    if (url.pathname.startsWith(repo + '/git/commits/') && req.method() === 'GET') return json(200, { sha: 'commit-' + state.head, tree: { sha: 'tree-' + state.head } });
    if (url.pathname === repo + '/git/trees' && req.method() === 'POST') {
      const body = JSON.parse(req.postData());
      const id = 'neu-' + (trees.size + 1);
      trees.set(id, body);
      return json(201, { sha: id });
    }
    if (url.pathname === repo + '/git/commits' && req.method() === 'POST') {
      const body = JSON.parse(req.postData());
      const id = 'neucommit-' + (commits.size + 1);
      commits.set(id, body);
      return json(201, { sha: id });
    }
    if (url.pathname === repo + '/git/refs/heads/main' && req.method() === 'PATCH') {
      const body = JSON.parse(req.postData());
      const commit = commits.get(body.sha);
      if (!commit || commit.parents[0] !== 'commit-' + state.head) return json(422, { message: 'Update is not a fast forward' });
      const entries = [];
      for (let t = commit.tree; trees.has(t); t = trees.get(t).base_tree) entries.unshift(...trees.get(t).tree);
      for (const e of entries) state.files.set(e.path, e.content);
      state.commits.push({ message: commit.message, paths: entries.map((e) => e.path) });
      state.head += 1;
      return json(200, { object: { sha: body.sha } });
    }
    return json(404, { message: 'Not Found' });
  });
  // Öffentliches Repo: Gäste lesen die Datei zuerst über raw.githubusercontent.com (ab 1.14.2).
  state.raw = [];
  await ctx.route('https://raw.githubusercontent.com/test/spielekompass/main/**', (route) => {
    const k = new URL(route.request().url()).pathname.replace('/test/spielekompass/main/', '');
    state.raw.push(k);
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'text/plain' };
    return real.has(k) ? route.fulfill({ status: 200, headers, body: real.get(k) }) : route.fulfill({ status: 404, headers, body: '404' });
  });
  // Die „Website“ ist der Test-Server: Hochgeladenes landet wirklich unter verleih/ (Playwright-Routen greifen
  // nicht, sobald ein Service Worker die Seite steuert). Am Ende des Laufs wird es wieder gelöscht.
  state.files = {
    has: (k) => real.has(k),
    get: (k) => real.get(k),
    values: () => real.values(),
    get size() { return real.size; },
    set: (k, v) => {
      const file = path.join(__dirname, '..', k);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, v);
      VERLEIH_FILES.add(file);
      real.set(k, v);
    },
  };
  return state;
}

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ locale: 'de-DE', viewport: { width: 1180, height: 820 }, hasTouch: true, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location()?.url || '';
    // Erwartet: Der Stand der Cover-Action (status.json) gibt es erst, wenn sie einmal gelaufen ist.
    if (/\/verleih\/[\w-]+\/status\.json/.test(url) && /404/.test(m.text())) return;
    page.errors.push(m.text() + (url ? ` [${url}]` : ''));
  });
  await page.goto(BASE);
  await page.waitForSelector('.view');
  return { ctx, page };
}

const fillDialog = async (page, values) => {
  for (const [name, value] of Object.entries(values)) {
    const el = page.locator(`dialog[open] [name="${name}"]`);
    const tag = await el.evaluate((n) => n.tagName);
    if (tag === 'SELECT') await el.selectOption(value);
    else await el.fill(value);
  }
};
const submitDialog = (page) => page.click('dialog[open] [type="submit"]');
const confirm = (page) => page.click('dialog[open] [data-confirm]');
const data = (page) => page.evaluate(() => window.__leeway.store.state.collections);


(async () => {
  const server = createServer().listen(PORT);
  const browser = await chromium.launch();
  const { ctx, page } = await newPage(browser);

  await test('Start: leere Kartei mit Foto-Knopf, Import und Beispielspielen, keine Fehler', async () => {
    assert(page.url().endsWith('#/games'), 'Startet nicht in der Kartei: ' + page.url());
    await page.waitForSelector('.view-games .empty');
    for (const sel of ['[data-g="photos"]', '[data-g="import"]', '[data-g="sample"]']) {
      assert((await page.locator('.view-games .empty ' + sel).count()) === 1, 'Im Leerzustand fehlt ' + sel);
    }
    assert((await page.title()).includes('Spielekompass'), 'Titel falsch: ' + (await page.title()));
    const nav = await page.$$eval('#sidebar-nav a.nav-item', (as) => as.map((a) => a.getAttribute('href')));
    assert(nav.join() === '#/games,#/abend,#/tisch,#/settings', 'Navigation falsch: ' + nav.join());
    assert(!(await page.$('#quick-idea')), 'Kein Ideen-Knopf im Spielekompass');
    assert(page.errors.length === 0, 'Konsolenfehler: ' + page.errors.join(' | '));
  });

  await test('Manifest und Symbole: eigene App „Spielekompass“', async () => {
    const man = await (await page.request.get(BASE + 'manifest.webmanifest')).json();
    assert(man.short_name === 'Spielekompass' && man.start_url.includes('#/games'), 'Manifest falsch');
    for (const i of [...man.icons.map((x) => x.src), 'assets/icons/apple-touch-icon.png']) {
      assert((await page.request.get(BASE + i)).ok(), 'Icon fehlt: ' + i);
    }
    const sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
    const listed = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]).filter(Boolean);
    for (const f of listed) assert(fs.existsSync(path.join(__dirname, '..', f)), 'Datei aus sw.js fehlt: ' + f);
    await page.goto(BASE + '#/gibtesnicht');
    await page.waitForFunction(() => location.hash === '#/games');
  });

  await test('Umzug: Sicherung des LEEWAY Workspace und Kartei der Spielothek einspielen', async () => {
    const dir = os.tmpdir();
    const old = (id, title, extra = {}) => ({ id, title, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' }, updatedAt: '2026-11-27T07:00:00.000Z', ...extra });
    const ws = path.join(dir, 'workspace-sicherung.json');
    fs.writeFileSync(ws, JSON.stringify({ app: 'leeway-workspace', schemaVersion: 1, settings: {}, collections: { projects: [{ id: 'p1', name: 'Projekt' }], games: [old('w1', 'Aus dem Workspace', { cover: true })] } }));
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const kt = path.join(dir, 'spielothek-alt.json');
    fs.writeFileSync(kt, JSON.stringify({ app: 'leeway-spielothek', format: 1, games: [old('s1', 'Aus der Spielothek', { cover: true })], images: { s1: png } }));
    await page.goto(BASE + '#/games');
    await page.setInputFiles('.view-games [data-g="import"]', ws);
    await page.waitForSelector('.game-card[data-id="w1"]');
    // Mit Spielen in der Kartei steht „Kartei einspielen“ in den Einstellungen.
    await page.goto(BASE + '#/settings');
    await page.setInputFiles('[data-s="import"]', kt);
    await page.waitForSelector('.toast:has-text("übernommen")');
    await page.goto(BASE + '#/games');
    await page.waitForSelector('.game-card[data-id="s1"] .cover.has-image');
    const g = await data(page);
    assert(!g.projects && g.games.length === 2 && !g.plays.length, 'Nur Spiele sollen übernommen werden');
    assert(g.games.find((x) => x.id === 'w1').cover === false, 'Foto ohne Bilddaten sollte entfallen');
    const bad = path.join(dir, 'fremd.json');
    fs.writeFileSync(bad, JSON.stringify({ app: 'etwas-anderes', games: [] }));
    await page.goto(BASE + '#/settings');
    await page.setInputFiles('[data-s="import"]', bad);
    await page.waitForSelector('.toast-danger:has-text("keine Kartei")');
    await page.goto(BASE + '#/games');
    await page.evaluate(() => window.__leeway.store.reset());
    await page.waitForSelector('.view-games .empty');
  });

  await test('Farbschema umschalten und gespeichert', async () => {
    await page.goto(BASE + '#/settings');
    await page.click('[data-theme="light"]');
    assert((await page.getAttribute('html', 'data-theme')) === 'light', 'Hell nicht aktiv');
    await page.reload();
    await page.waitForSelector('.view');
    assert((await page.getAttribute('html', 'data-theme')) === 'light', 'Schema nicht gespeichert');
    await page.click('[data-theme="dark"]');
  });

  await test('Impressum und Datenschutz: erreichbar, nicht in der Hauptnavigation, Platzhalter-Hinweis', async () => {
    await page.goto(BASE + '#/settings');
    await page.click('.view a[href="#/impressum"]');
    await page.waitForSelector('.view-impressum .legal-text');
    const imp = await page.textContent('.view');
    assert(imp.includes('Angaben gemäß § 5 DDG') && imp.includes('LEEWAY Studio'), 'Impressum unvollständig');
    assert(await page.isVisible('.legal-notice'), 'Hinweis auf Platzhalter fehlt');
    await page.click('.view a[href="#/datenschutz"]');
    await page.waitForSelector('.view-datenschutz .legal-text');
    const ds = await page.textContent('.view');
    for (const t of ['Verantwortliche Stelle', 'Hosting', 'statichost.eu', 'BoardGameGeek', 'Claude API', 'Deine Rechte', 'Art. 6 Abs. 1 lit. f DSGVO']) {
      assert(ds.includes(t), `Datenschutzerklärung: „${t}“ fehlt`);
    }
    for (const t of ['Kalender', 'Spracheingabe', 'Ideenwerkstatt', 'Projekte']) {
      assert(!ds.includes(t), `Datenschutzerklärung erwähnt noch „${t}“`);
    }
    assert(!(await page.isVisible('#sidebar-nav a[href="#/impressum"]')), 'Impressum steht in der Hauptnavigation');
    assert(await page.isVisible('.sidebar-legal a[href="#/datenschutz"]'), 'Link in der Seitenleiste fehlt');
    assert(page.errors.length === 0, 'Konsolenfehler: ' + page.errors.join(' | '));
  });

  await test('Offline: App startet ohne Netz (Service Worker), Spiele bleiben', async () => {
    await page.goto(BASE + '#/games');
    await page.click('[data-g="sample"]');
    await page.waitForSelector('.game-card');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.game-card');
    assert((await data(page)).games.length === 11, 'Daten offline nicht verfügbar');
    await ctx.setOffline(false);
  });

  await test('Update: neue Version auf dem Server → Hinweis „Jetzt laden“', async () => {
    const swPath = path.join(__dirname, '../sw.js');
    const original = fs.readFileSync(swPath, 'utf8');
    try {
      await page.goto(BASE + '#/games');
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      fs.writeFileSync(swPath, original.replace(/const CACHE = '([^']+)'/, "const CACHE = '$1-testupdate'"));
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
      await page.waitForSelector('#update-banner', { timeout: 15000 });
      await page.click('#update-banner button');
      await page.waitForSelector('.view');
      const keys = await page.evaluate(() => caches.keys());
      assert(keys.some((k) => k.endsWith('-testupdate')) && keys.length === 1, 'Alter Zwischenspeicher nicht ersetzt: ' + keys.join(', '));
    } finally {
      fs.writeFileSync(swPath, original);
    }
  });

  await test('Alle Daten löschen (Einstellungen) entfernt Spiele', async () => {
    await page.goto(BASE + '#/settings');
    await page.click('[data-s="reset"]');
    await confirm(page);
    await page.waitForSelector('.toast:has-text("gelöscht")');
    assert((await data(page)).games.length === 0, 'Spiele nicht gelöscht');
  });

  // ------------------------------------------------------------------ Spiele
  {
    const { ctx: gc, page: gp } = await newPage(browser);
    const games = () => gp.evaluate(() => window.__leeway.store.state.collections.games);
    const cards = () => gp.locator('.game-card').count();
    const photo = async (w = 1200, h = 900, color = '#c8a66d') => Buffer.from(await gp.evaluate(([w, h, color]) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const x = c.getContext('2d');
      x.fillStyle = '#193126'; x.fillRect(0, 0, w, h);
      x.fillStyle = color; x.fillRect(w * 0.2, h * 0.15, w * 0.6, h * 0.7);
      return c.toDataURL('image/png').split(',')[1];
    }, [w, h, color]), 'base64');
    const answerFor = (id, extra = {}) => '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, spiele: [{
      kennung: id, titel: 'Kakerlakenpoker', verlag: 'Drei Magier', jahr: 2004, spieler_min: 2, spieler_max: 6, spieler_ideal: '4-6',
      dauer_min: 20, dauer_max: 20, alter_ab: 8, kategorie: 'Familienspiel', mechaniken: ['bluff', 'Partyspiel', 'Kartenspiel'],
      kompetenzen: ['empathie', 'Kommunikation', 'frustrationstoleranz'], beschreibung: 'Ein Bluffspiel mit Ungeziefer-Karten.',
      paedagogik: 'Gut zum Üben von Mimik lesen.', sicherheit: 'hoch', ...extra }] }) + '\n```';

    await test('Spiele: in der Navigation, leere Kartei, Beispielspiele laden', async () => {
      assert(await gp.isVisible('#sidebar-nav a[href="#/games"]'), 'Spiele fehlen in der Navigation');
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.view-games .empty');
      assert((await gp.locator('.view-games .empty [data-g="photos"]').count()) === 1, 'Foto-Knopf fehlt im Leerzustand');
      await gp.click('[data-g="sample"]');
      await gp.waitForSelector('.game-card');
      assert((await cards()) === 11, `Erwartet 11 Beispielspiele, gefunden ${await cards()}`);
    });

    await test('Spiele: Filter Gruppengröße, Kompetenz, Zeit kombiniert; zurücksetzen', async () => {
      await gp.click('[data-g="step"][data-key="players"][data-d="1"]'); // egal → 4
      for (let n = 0; n < 4; n += 1) await gp.click('[data-g="step"][data-key="players"][data-d="1"]');
      assert((await gp.textContent('[data-value="players"]')).trim() === '8', 'Gruppengröße nicht 8');
      assert((await cards()) === 3, `8 Personen: erwartet 3, gefunden ${await cards()}`);
      await gp.click('[data-g="toggle"][data-kind="competences"][data-id="kommunikation"]');
      assert((await cards()) === 2, `+ Kommunikation: erwartet 2, gefunden ${await cards()}`);
      assert((await gp.textContent('.game-grid')).includes('1 von 1 Zielen'), 'Treffer-Hinweis fehlt');
      await gp.click('[data-g="time"][data-time="15"]');
      assert((await cards()) === 1 && (await gp.textContent('.game-card')).includes('Codenames'), 'Zeitfilter falsch');
      await gp.click('[data-g="reset"]');
      assert((await cards()) === 11, 'Zurücksetzen wirkt nicht');
    });

    await test('Spiele: Mechaniken (alle müssen passen), Alter, Spielart, Suche behält Fokus', async () => {
      await gp.click('[data-g="toggle"][data-kind="mechanics"][data-id="kooperativ"]');
      assert((await cards()) === 4, `Kooperativ: erwartet 4, gefunden ${await cards()}`);
      await gp.click('[data-g="toggle"][data-kind="mechanics"][data-id="wuerfeln"]');
      assert((await cards()) === 1 && (await gp.textContent('.game-card')).includes('Obstgarten'), 'Kooperativ + Würfeln falsch');
      await gp.click('[data-g="reset"]');
      await gp.click('[data-g="step"][data-key="age"][data-d="1"]'); // egal → 8
      for (let n = 0; n < 2; n += 1) await gp.click('[data-g="step"][data-key="age"][data-d="-1"]'); // 6
      assert((await cards()) === 3, `Jüngste 6 Jahre: erwartet 3, gefunden ${await cards()}`);
      await gp.click('[data-g="toggle"][data-kind="categories"][data-id="kinder"]');
      assert((await cards()) === 2, `Kinderspiele ab 6: erwartet 2, gefunden ${await cards()}`);
      await gp.click('[data-g="reset"]');
      await gp.focus('[data-g="search"]');
      await gp.keyboard.type('feuerwerk');
      assert((await cards()) === 1, 'Suche in Beschreibung wirkt nicht');
      assert(await gp.evaluate(() => document.activeElement?.dataset.g === 'search'), 'Suchfeld hat den Fokus verloren');
      await gp.click('[data-g="reset"]');
      assert((await gp.inputValue('[data-g="search"]')) === '', 'Suchfeld nicht geleert');
    });

    await test('Spiele: „Alle Filter zurücksetzen“ zählt gesetzte Filter und zeigt wieder alle Spiele', async () => {
      const top = '.finder .panel-head [data-g="reset"]';
      assert(await gp.isDisabled(top), 'Ohne Filter sollte der Knopf ausgegraut sein');
      await gp.click('[data-g="step"][data-key="players"][data-d="1"]');
      await gp.click('[data-g="toggle"][data-kind="competences"][data-id="kommunikation"]');
      await gp.click('[data-g="toggle"][data-kind="mechanics"][data-id="kooperativ"]');
      await gp.click('[data-g="time"][data-time="15"]');
      await gp.fill('[data-g="search"]', 'zzz');
      assert((await cards()) === 0, 'Filter sollte nichts übrig lassen');
      assert((await gp.textContent(top)).includes('(5)'), 'Anzahl falsch: ' + await gp.textContent(top));
      assert((await gp.locator('.finder-foot [data-g="reset"]:not([disabled])').count()) === 1, 'Knopf unten fehlt');
      await gp.click('[data-results] .empty [data-g="reset"]');
      assert((await cards()) === 11, 'Nicht alle Spiele zu sehen');
      assert((await gp.inputValue('[data-g="search"]')) === '' && (await gp.textContent('[data-value="players"]')).trim() === 'egal', 'Filter nicht zurückgesetzt');
      assert((await gp.locator('[data-g="toggle"][aria-pressed="true"], [data-g="time"][aria-pressed="true"]:not([data-time=""])').count()) === 0, 'Chips noch gewählt');
      assert(await gp.isDisabled(top), 'Knopf sollte wieder ausgegraut sein');
      await gp.click('[data-g="toggle"][data-kind="categories"][data-id="kinder"]');
      await gp.click('.finder-foot [data-g="reset"]');
      assert((await cards()) === 11, 'Knopf unten wirkt nicht');
    });

    let newId;
    const imageSize = (key) => gp.evaluate(async (k) => {
      const db = await new Promise((r) => { const q = indexedDB.open('leeway-spielekompass-bilder'); q.onsuccess = () => r(q.result); });
      const blob = await new Promise((r) => { const q = db.transaction('images').objectStore('images').get(k); q.onsuccess = () => r(q.result); });
      if (!blob) return null;
      const bmp = await createImageBitmap(blob);
      return [blob.type, bmp.width, bmp.height];
    }, key);

    await test('Spiele: Foto aufnehmen → ohne Zwischenschritt zur Erkennung, ganzes Foto wird geteilt', async () => {
      await gp.setInputFiles('.page-actions [data-g="photos"]', { name: 'schachtel.png', mimeType: 'image/png', buffer: await photo() });
      await gp.waitForSelector('dialog[open].sheet-recognize');
      assert(!(await gp.$('dialog[open].sheet-crop')), 'Zuschnitt-Dialog sollte nicht erscheinen');
      const g = (await games()).find((x) => x.recognition?.status === 'open');
      assert(g && g.cover === true && g.title === 'Neues Spiel', 'Neues Spiel mit Titelbild fehlt');
      newId = g.id;
      const cover = await imageSize(newId);
      assert(cover[0] === 'image/jpeg' && cover[1] === 800 && cover[2] === 800, `Vorläufiges Titelbild falsch: ${cover.join(' ')}`);
      const orig = await imageSize(newId + ':original');
      assert(orig && orig[1] === 1200 && orig[2] === 900, 'Originalfoto nicht gespeichert');
      const prompt = await gp.textContent('dialog[open] .recog-prompt pre');
      assert(prompt.includes(`Kennung ${newId}: Foto 1`) && prompt.includes('spielekompass-antwort') && prompt.includes('social-deduction'), 'Auftrag unvollständig');
      assert(prompt.includes('"zuschnitt"') && prompt.includes('bgg_id'), 'Auftrag fragt nicht nach Zuschnitt und BGG-Nummer');
      assert(await gp.isVisible('dialog[open] [data-r="photos"]'), 'Ohne Teilen-Menü fehlt „Fotos speichern“');
    });

    await test('Spiele: Antwort von Claude einfügen übernimmt Daten (auch Bezeichnungen statt Kennungen)', async () => {
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForSelector('.toast-danger');
      await gp.fill('dialog[open] [data-r-answer]', 'Leider kann ich das Spiel nicht erkennen.');
      await gp.click('dialog[open] [data-r="apply"]');
      assert(await gp.isVisible('dialog[open].sheet-recognize'), 'Dialog hätte bei ungültiger Antwort offen bleiben müssen');
      await gp.fill('dialog[open] [data-r-answer]', 'Hier das Ergebnis:\n' + answerFor(newId, { zuschnitt: { x: 0.2, y: 0.15, breite: 0.6, hoehe: 0.7 } }));
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open].sheet-recognize'));
      const cover = await imageSize(newId);
      assert(cover[1] === 756 && cover[2] === 657, `Zuschnitt aus der Antwort nicht angewendet: ${cover.join(' ')}`);
      const g = (await games()).find((x) => x.id === newId);
      assert(g.title === 'Kakerlakenpoker' && g.playersMin === 2 && g.playersMax === 6 && g.ageMin === 8 && g.category === 'familie', 'Grunddaten falsch');
      assert(g.mechanics.join() === 'bluff,party' && g.tags.includes('Kartenspiel'), 'Mechaniken falsch: ' + g.mechanics.join());
      assert(g.competences.join() === 'empathie,kommunikation,frustrationstoleranz', 'Kompetenzen falsch');
      assert(g.recognition.status === 'done' && g.recognition.confidence === 'hoch', 'Erkennungsstand falsch');
      assert(!(await gp.isVisible('.recog-bar')), 'Hinweis „wartet auf Erkennung“ sollte weg sein');
    });

    await test('Spiele: „Antwort übernehmen“ liest die Zwischenablage mit einem Tipp, ohne Dialog', async () => {
      // Zwischenablage nachbilden (im Testbrowser sonst nur mit Berechtigung lesbar)
      const setClipboard = (t) => gp.evaluate((v) => {
        window.__clip = v;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => window.__clip, writeText: async () => {} } });
      }, t);
      const tmp = await gp.evaluate(() => window.__leeway.store.create('games', { title: 'Neues Spiel', mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'open' } }));
      await gp.waitForSelector('.recog-bar [data-g="paste-answer"]');
      // Falscher Inhalt: Fehlermeldung, nichts ändert sich
      await setClipboard('Einkaufsliste: Milch, Brot');
      await gp.click('.recog-bar [data-g="paste-answer"]');
      await gp.waitForSelector('.toast-danger:has-text("keine Antwort für den Spielekompass")');
      // Antwort mit unbekannter Kennung wird nicht irgendeinem Spiel zugeordnet
      await setClipboard(answerFor('gibt-es-nicht'));
      await gp.click('.recog-bar [data-g="paste-answer"]');
      await gp.waitForSelector('.toast-danger:has-text("passt zu keinem")');
      assert((await games()).find((x) => x.id === tmp.id).recognition.status === 'open', 'Falsche Zuordnung trotz unbekannter Kennung');
      // Richtige Antwort: direkt eingetragen
      // Richtige Antwort mit deutschen Anführungszeichen im Text („…“): direkt eingetragen
      const desc = 'Rettet 16 „too big to fail“-Unternehmen.';
      await setClipboard('Hier das Ergebnis:\n' + answerFor(tmp.id, { beschreibung: desc }));
      await gp.click('.recog-bar [data-g="paste-answer"]');
      await gp.waitForFunction((id) => window.__leeway.store.get('games', id)?.recognition?.status === 'done', tmp.id);
      const g = (await games()).find((x) => x.id === tmp.id);
      assert(g.title === 'Kakerlakenpoker' && g.category === 'familie', 'Daten aus der Zwischenablage nicht übernommen');
      assert(g.description === desc, 'Deutsche Anführungszeichen im Text verfälscht: ' + g.description);
      // Typografische Anführungszeichen statt gerader (Tastatur-Autokorrektur) werden weiterhin gelesen
      await gp.evaluate((id) => window.__leeway.store.update('games', id, { recognition: { status: 'open' } }), tmp.id);
      await gp.waitForSelector('.recog-bar [data-g="paste-answer"]');
      // … auch mit der alten Kennzeichnung aus der Spielothek-Zeit
      await setClipboard(answerFor(tmp.id, { titel: 'QE' }).replace('spielekompass-antwort', 'spielothek-antwort').replace(/"/g, '“'));
      await gp.click('.recog-bar [data-g="paste-answer"]');
      await gp.waitForFunction((id) => window.__leeway.store.get('games', id)?.title === 'QE', tmp.id);
      assert(!(await gp.$('dialog[open]')), 'Es sollte sich kein Dialog öffnen');
      await gp.evaluate((id) => window.__leeway.store.remove('games', id), tmp.id);
    });

    await test('Spiele: Detailansicht mit Titelbild, Beschreibung, Kompetenzen; HTML wird nicht ausgeführt', async () => {
      await gp.click(`.game-card[data-id="${newId}"]`);
      await gp.waitForSelector('.game-detail');
      await gp.waitForSelector('.cover-large.has-image');
      assert(await gp.evaluate(() => document.querySelector('.cover-large img').naturalWidth === 756), 'Titelbild nicht geladen');
      // Zuschnitt von Hand nachbessern: Format, Zoom, Verschieben
      await gp.click('[data-g="recrop"]');
      await gp.waitForSelector('dialog[open].sheet-crop .crop-img[src]');
      await gp.click('dialog[open] [data-aspect="3:4"]');
      await gp.locator('dialog[open] [data-zoom]').fill('1.5');
      const box = await gp.locator('dialog[open] [data-stage]').boundingBox();
      await gp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await gp.mouse.down();
      await gp.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 10, { steps: 4 });
      await gp.mouse.up();
      await gp.click('dialog[open] [data-ok]');
      await gp.waitForSelector('.toast:has-text("Titelbild gespeichert")');
      const size = await imageSize(newId);
      assert(size[0] === 'image/jpeg' && size[1] === 600 && size[2] === 800, `Zuschnitt falsch: ${size.join(' ')}`);
      const t = await gp.textContent('.game-main');
      assert(t.includes('Ein Bluffspiel mit Ungeziefer-Karten.') && t.includes('Empathie & Perspektivwechsel') && t.includes('20 Min.'), 'Detail unvollständig');
      await gp.click('[data-g="recognize"]');
      await gp.fill('dialog[open] [data-r-answer]', answerFor('unbekannt', { titel: '<img src=x onerror="window.__xss=1">', beschreibung: '<b>fett</b>' }));
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert((await gp.textContent('.game-main h1')).includes('<img'), 'Titel nicht als Text dargestellt');
      assert(!(await gp.evaluate(() => window.__xss)) && (await gp.locator('.game-main b').count()) === 0, 'HTML wurde eingeschleust');
    });

    await test('Spiele: bearbeiten mit Plausibilitätsprüfung', async () => {
      await gp.click('[data-g="edit"]');
      await fillDialog(gp, { title: 'Kakerlakenpoker', playersMin: '7', playersMax: '3' });
      await gp.click('dialog[open] [type="submit"]');
      await gp.waitForSelector('.toast-danger');
      assert(await gp.isVisible('dialog[open].sheet-game'), 'Dialog hätte offen bleiben müssen');
      await fillDialog(gp, { playersMin: '2', playersMax: '6', notes: 'Fehlt: 1 Karte' });
      await gp.click('dialog[open] .check-chip:has(input[name="competences"][value="reaktion"]) span');
      await gp.click('dialog[open] [type="submit"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open]'));
      const g = (await games()).find((x) => x.id === newId);
      assert(g.title === 'Kakerlakenpoker' && g.notes === 'Fehlt: 1 Karte' && g.competences.includes('reaktion'), 'Änderung nicht gespeichert');
      assert((await gp.textContent('.game-main')).includes('Fehlt: 1 Karte'), 'Notiz nicht angezeigt');
    });

    await test('Spiele: Labels im Spiel setzen, an der Karte sehen und filtern', async () => {
      await gp.waitForSelector('.game-labels');
      await gp.click('.game-labels [data-g="label"][data-id="mitbringen"]');
      await gp.waitForSelector('.game-labels [data-id="mitbringen"][aria-pressed="true"]');
      await gp.click('.game-labels [data-g="label"][data-id="favorit"]');
      await gp.waitForSelector('.game-labels [data-id="favorit"][aria-pressed="true"]');
      let g = (await games()).find((x) => x.id === newId);
      assert(g.labels.join() === 'favorit,mitbringen', 'Labels falsch: ' + g.labels);
      await gp.click('.game-labels [data-g="label"][data-id="mitbringen"]');
      await gp.waitForSelector('.game-labels [data-id="mitbringen"][aria-pressed="false"]');
      g = (await games()).find((x) => x.id === newId);
      assert(g.labels.join() === 'favorit', 'Label nicht entfernt');
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.game-card');
      assert((await gp.textContent(`.game-card[data-id="${newId}"]`)).includes('Favorit'), 'Label fehlt an der Karte');
      await gp.click('[data-g="toggle"][data-kind="labels"][data-id="favorit"]');
      assert((await cards()) === 1, `Favoriten: erwartet 1, gefunden ${await cards()}`);
      await gp.click('[data-g="toggle"][data-kind="labels"][data-id="aussortieren"]');
      assert((await cards()) === 1, 'Labels sollten mit „oder“ verknüpft sein');
      await gp.click('.finder .panel-head [data-g="reset"]');
    });

    await test('Spiele: Filterbereich ein- und ausklappen, Zustand bleibt; Filter bleiben aktiv', async () => {
      await gp.click('[data-g="toggle"][data-kind="labels"][data-id="favorit"]');
      await gp.click('[data-g="fold"]');
      assert(await gp.isHidden('#finder-body'), 'Filterbereich nicht eingeklappt');
      assert((await gp.getAttribute('[data-g="fold"]', 'aria-expanded')) === 'false', 'aria-expanded falsch');
      assert((await cards()) === 1, 'Filter sollte eingeklappt weiter wirken');
      assert((await gp.textContent('.finder .panel-head [data-g="reset"]')).includes('(1)'), 'Zurücksetzen fehlt im eingeklappten Zustand');
      await gp.reload();
      await gp.waitForSelector('.game-card');
      assert(await gp.isHidden('#finder-body'), 'Eingeklappt-Zustand nicht gemerkt');
      await gp.click('[data-g="fold"]');
      assert(await gp.isVisible('#finder-body [data-g="search"]'), 'Filterbereich nicht wieder offen');
      assert((await cards()) >= 11, 'Nach dem Neuladen sollten alle Spiele zu sehen sein');
    });

    await test('Spiele: Spielzeit bis 8 Stunden wählbar, lange Spiele in Stunden', async () => {
      const labels = await gp.$$eval('[data-g="time"]', (bs) => bs.map((b) => b.textContent.trim()));
      assert(labels.includes('bis 3 Std.') && labels.includes('bis 6 Std.') && labels.includes('bis 8 Std.'), 'Zeitstufen: ' + labels.join(' | '));
      await gp.evaluate(() => {
        const r = window.__leeway.store.list('games').find((x) => x.title === 'Risiko');
        return window.__leeway.store.update('games', r.id, { durationMin: 240, durationMax: 480 });
      });
      await gp.waitForFunction(() => document.querySelector('.game-grid')?.textContent.includes('4–8 Std.'));
      await gp.click('[data-g="time"][data-time="120"]');
      assert(!(await gp.textContent('.game-grid')).includes('Risiko'), 'Langes Spiel sollte bei 2 Std. fehlen');
      await gp.click('[data-g="time"][data-time="360"]');
      assert((await gp.textContent('.game-grid')).includes('Risiko'), 'Langes Spiel fehlt bei 6 Std.');
      assert((await gp.textContent('.game-card:has-text("Risiko")')).includes('kann länger dauern'), 'Hinweis „kann länger dauern“ fehlt');
      await gp.click('.finder .panel-head [data-g="reset"]');
    });

    await test('Spiele: Erklärvideo – YouTube-Suche, Vorschlag aus der Antwort, eigene Adresse', async () => {
      await gp.click(`.game-card[data-id="${newId}"]`);
      await gp.waitForSelector('.game-video');
      const search = await gp.getAttribute('[data-video-search]', 'href');
      assert(search.startsWith('https://www.youtube.com/results?search_query=') && decodeURIComponent(search).includes('Kakerlakenpoker'), 'Suche falsch: ' + search);
      assert(!(await gp.$('[data-video]')), 'Ohne Vorschlag sollte kein Video-Knopf da sein');
      const parsed = await gp.evaluate(async () => {
        const m = await import('./js/components/game-data.js');
        const ans = (u) => '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, spiele: [{ kennung: 'x', titel: 'T', erklaervideo: u, erklaervideo_kanal: 'Hunter & Cron' }] }) + '\n```';
        return [m.parseRecognition(ans('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), ['x'])[0].patch, m.parseRecognition(ans('javascript:alert(1)'), ['x'])[0].patch];
      });
      assert(parsed[0].videoUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' && parsed[0].videoChannel === 'Hunter & Cron', 'Video aus Antwort nicht übernommen');
      assert(!parsed[1].videoUrl, 'Unsichere Adresse übernommen');
      await gp.click('[data-g="edit"]');
      await fillDialog(gp, { videoUrl: 'https://example.com/video' });
      await gp.click('dialog[open] [type="submit"]');
      await gp.waitForSelector('.toast-danger');
      await fillDialog(gp, { videoUrl: 'https://youtu.be/abcDEF12345' });
      await gp.click('dialog[open] [type="submit"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open]'));
      await gp.waitForSelector('[data-video]');
      assert((await gp.getAttribute('[data-video]', 'href')) === 'https://youtu.be/abcDEF12345', 'Eigene Adresse nicht gespeichert');
      const prompt = await gp.evaluate(async () => (await import('./js/components/game-data.js')).recognitionPrompt([{ game: { id: 'a', title: 'X' }, photo: null }]));
      assert(prompt.includes('erklaervideo') && prompt.includes('deutschsprachigen Erklärvideos'), 'Auftrag fragt nicht nach Erklärvideo');
    });

    await test('Spiele: mehrere Fotos auf einmal, gemeinsame Erkennung', async () => {
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.game-card');
      const before = (await games()).length;
      await gp.setInputFiles('.page-actions [data-g="photos"]', [
        { name: 'a.png', mimeType: 'image/png', buffer: await photo(900, 1200, '#e9d6ad') },
        { name: 'b.png', mimeType: 'image/png', buffer: await photo(1000, 1000, '#8c8f70') },
      ]);
      await gp.waitForSelector('dialog[open].sheet-recognize');
      const fresh = (await games()).filter((x) => x.recognition?.status === 'open');
      assert((await games()).length === before + 2 && fresh.length === 2, 'Es sollten 2 neue Spiele entstehen');
      assert(fresh.every((x) => x.cover), 'Beide Spiele sollten ein Titelbild haben');
      const prompt = await gp.textContent('dialog[open] .recog-prompt pre');
      assert(prompt.includes('Es geht um 2 Spiele') && prompt.includes('Foto 2'), 'Stapel-Auftrag falsch');
      const ans = JSON.stringify({ spiele: [
        { titel: 'Spiel Eins', spieler_min: 3, spieler_max: 5, kategorie: 'kenner', mechaniken: ['area-control'] },
        { titel: 'Spiel Zwei', spieler_min: 1, spieler_max: 4, kategorie: 'experte' },
      ] });
      await gp.fill('dialog[open] [data-r-answer]', ans);
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open]'));
      const titles = (await games()).map((x) => x.title);
      assert(titles.includes('Spiel Eins') && titles.includes('Spiel Zwei'), 'Reihenfolge ohne Kennung nicht zugeordnet');
    });

    await test('Spiele: Kartei mit Fotos exportieren und in leerem Gerät einspielen', async () => {
      // Kartei sichern steht seit 1.12.0 in den Einstellungen.
      await gp.goto(BASE + '#/settings');
      const [dl] = await Promise.all([gp.waitForEvent('download'), gp.click('[data-s="export"]')]);
      await gp.goto(BASE + '#/games');
      const file = path.join(os.tmpdir(), 'spielekompass-test.json');
      await dl.saveAs(file);
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert(json.app === 'leeway-spielekompass' && json.games.length === (await games()).length, 'Export unvollständig');
      assert(Object.keys(json.images).length === 3 && json.images[newId].startsWith('data:image/jpeg;base64,'), 'Fotos fehlen im Export');
      const { ctx: c2, page: p2 } = await newPage(browser);
      await p2.goto(BASE + '#/games');
      await p2.waitForSelector('.view-games .empty');
      await p2.click('[data-g="sample"]');
      await p2.waitForSelector('.game-card');
      await p2.goto(BASE + '#/settings');
      await p2.setInputFiles('[data-s="import"]', file);
      await p2.waitForSelector('.toast:has-text("übernommen")');
      await p2.goto(BASE + '#/games');
      await p2.waitForSelector(`.game-card[data-id="${newId}"] .cover.has-image`);
      const n = await p2.evaluate(() => window.__leeway.store.state.collections.games.length);
      assert(n === 11 + json.games.length, `Nach Import erwartet ${11 + json.games.length}, gefunden ${n}`);
      await p2.goto(BASE + '#/settings');
      await p2.setInputFiles('[data-s="import"]', file);
      await p2.waitForSelector('.toast:has-text("neuesten Stand")');
      assert(p2.errors.length === 0, p2.errors.join(' | '));
      await c2.close();
    });

    await test('Spiele: Spiel löschen entfernt auch das Foto; normale Sicherung enthält Spiele', async () => {
      await gp.click(`.game-card[data-id="${newId}"]`);
      await gp.waitForSelector('.game-detail');
      await gp.click('[data-g="delete"]');
      await confirm(gp);
      await gp.waitForSelector('.view-games .game-grid');
      assert(!(await games()).some((x) => x.id === newId), 'Spiel nicht gelöscht');
      const left = await gp.evaluate(async (id) => {
        const db = await new Promise((r) => { const q = indexedDB.open('leeway-spielekompass-bilder'); q.onsuccess = () => r(q.result); });
        return new Promise((r) => { const q = db.transaction('images').objectStore('images').get(id); q.onsuccess = () => r(q.result); });
      }, newId);
      assert(!left, 'Foto ist noch gespeichert');
      const backup = await gp.evaluate(() => window.__leeway.store.exportData());
      assert(Array.isArray(backup.collections.games) && backup.collections.games.length > 10, 'Spiele fehlen in der Sicherung');
    });

    await test('Spiele: iPhone ohne seitliches Scrollen, Touch-Ziele ab 44 px', async () => {
      const { ctx: c3, page: p3 } = await newPage(browser, { ...devices['iPhone 13'], locale: 'de-DE' });
      await p3.goto(BASE + '#/games');
      await p3.click('[data-g="sample"]');
      await p3.waitForSelector('.game-card');
      await p3.click('[data-g="toggle"][data-kind="competences"][data-id="zusammenarbeit"]');
      for (const hash of ['#/games', '#/games/' + (await p3.evaluate(() => window.__leeway.store.state.collections.games[1].id))]) {
        await p3.goto(BASE + hash);
        await p3.waitForSelector('.view-games');
        const overflow = await p3.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(overflow <= 0, `Seitliches Scrollen auf ${hash}: ${overflow}px`);
        const small = await p3.evaluate(() => [...document.querySelectorAll('.view-games .btn, .view-games .chip')]
          .map((e) => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 40));
        assert(!small.length, 'Zu kleine Bedienelemente: ' + small.map(([n, h]) => `${n} (${Math.round(h)})`).join(', '));
      }
      await p3.click('[data-g="edit"]');
      await p3.waitForSelector('dialog[open].sheet-game');
      const chipH = await p3.evaluate(() => document.querySelector('dialog[open] .check-chip span').getBoundingClientRect().height);
      assert(chipH >= 44, 'Auswahl-Chips kleiner als 44 px');
      assert(p3.errors.length === 0, p3.errors.join(' | '));
      await c3.close();
    });

    await test('Spiele: Erweiterungen für alle Spiele mit einem Sammel-Auftrag ergänzen, sonst bleibt alles', async () => {
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.exp-bar [data-g="exp-batch"]');
      const missing = await gp.evaluate(() => window.__leeway.store.list('games')
        .filter((g) => g.recognition?.status === 'done' && g.title && g.title !== 'Neues Spiel' && !g.expansionsAt && !(g.expansions || []).length).map((g) => g.id));
      assert(missing.length >= 2, 'Zu wenige Spiele für den Test: ' + missing.length);
      const before = (await games()).find((x) => x.id === missing[0]);
      await gp.click('[data-g="exp-batch"]');
      await gp.waitForSelector('dialog[open].sheet-batch');
      const prompt = await gp.textContent('dialog[open] .recog-prompt pre');
      assert(missing.every((id) => prompt.includes(id)) && prompt.includes('"auftrag": "erweiterungen"'), 'Auftrag unvollständig');
      const answer = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'erweiterungen', spiele: missing.map((id, n) => (n === 0
        ? { kennung: id, titel: 'Darf nicht übernommen werden', kategorie: 'experte', erweiterungen: [{ name: 'Testerweiterung A', bgg_id: 9001, jahr: 2020 }, { name: 'Fan-Erweiterung X' }] }
        : { kennung: id, erweiterungen: [] })) });
      await gp.fill('dialog[open] [data-r-answer]', 'Bitte sehr:\n```json\n' + answer + '\n```');
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForFunction(() => !document.querySelector('dialog[open].sheet-batch'));
      const after = (await games()).find((x) => x.id === missing[0]);
      assert(after.title === before.title && after.category === before.category && after.description === before.description, 'Andere Angaben wurden überschrieben');
      assert(JSON.stringify(after.competences) === JSON.stringify(before.competences) && after.recognition.at === before.recognition.at, 'Einordnung oder Erkennung verändert');
      assert(after.expansions.length === 1 && after.expansions[0].name === 'Testerweiterung A' && after.expansions[0].source === 'claude', 'Erweiterung falsch: ' + JSON.stringify(after.expansions));
      const rest = (await games()).filter((x) => missing.slice(1).includes(x.id));
      assert(rest.every((x) => x.expansionsAt && !(x.expansions || []).length), 'Spiele ohne Erweiterungen nicht als erledigt markiert');
      await gp.waitForFunction(() => !document.querySelector('.exp-bar'));
      // Abgeschnittene Antwort mit HTML-Zeichen: vollständige Einträge werden übernommen, der Rest bleibt offen
      await gp.evaluate((ids) => Promise.all(ids.map((id) => window.__leeway.store.update('games', id, { expansionsAt: null, expansions: [] }))), missing);
      await gp.waitForSelector('.exp-bar [data-g="exp-batch"]');
      await gp.click('[data-g="exp-batch"]');
      await gp.waitForSelector('dialog[open].sheet-batch');
      const cut = '```json\n{"spielekompass-antwort": 1, "auftrag": "erweiterungen", "spiele": [\n'
        + `{"kennung": "${missing[0]}", "erweiterungen": [{"name": "Istanbul: Mokka &amp; Bakschisch", "jahr": 2015}]},\n{"kennung": "${missing[1].slice(0, 10)}`;
      await gp.fill('dialog[open] [data-r-answer]', cut);
      await gp.click('dialog[open] [data-r="apply"]');
      await gp.waitForSelector('.toast-warning:has-text("abgeschnitten")');
      const cutGames = await games();
      const first = cutGames.find((x) => x.id === missing[0]);
      assert(first.expansions.length === 1 && first.expansions[0].name === 'Istanbul: Mokka & Bakschisch', 'Abgeschnittene Antwort nicht gerettet: ' + JSON.stringify(first.expansions));
      assert(!cutGames.find((x) => x.id === missing[1]).expansionsAt, 'Abgeschnittenes Spiel darf nicht als erledigt gelten');
      await gp.waitForSelector('.exp-bar [data-g="exp-batch"]');
      await gp.evaluate((ids) => Promise.all(ids.map((id) => window.__leeway.store.update('games', id, { expansionsAt: new Date().toISOString() }))), missing);
      await gp.evaluate((id) => window.__leeway.store.update('games', id, { expansions: [] }), missing[0]);
    });

    await test('Spiele: Sortierung wählbar und gemerkt; in der Detailansicht blättern und wischen', async () => {
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('[data-g="sort"]');
      const titles = () => gp.$$eval('.game-card', (els) => els.map((el) => el.dataset.id));
      const all = await games();
      const byId = Object.fromEntries(all.map((g) => [g.id, g]));
      assert((await gp.inputValue('[data-g="sort"]')) === 'az', 'Standard sollte A–Z sein');
      let ids = await titles();
      const names = ids.map((id) => byId[id].title);
      assert(JSON.stringify(names) === JSON.stringify([...names].sort((a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' }))), 'Nicht alphabetisch: ' + names.join(', '));
      await gp.selectOption('[data-g="sort"]', 'dauer');
      await gp.waitForFunction(() => document.querySelector('[data-g="sort"]')?.value === 'dauer');
      ids = await titles();
      const dur = ids.map((id) => byId[id].durationMin || byId[id].durationMax || 9999);
      assert(dur.every((d, i) => i === 0 || dur[i - 1] <= d), 'Nicht nach Spielzeit sortiert: ' + dur.join(','));
      await gp.reload();
      await gp.waitForSelector('[data-g="sort"]');
      assert((await gp.inputValue('[data-g="sort"]')) === 'dauer', 'Sortierung nicht gemerkt');
      ids = await titles(); // nach dem Neuladen sind Filter zurückgesetzt
      // Detail: Blättern in derselben Reihenfolge
      await gp.click(`.game-card[data-id="${ids[0]}"]`);
      await gp.waitForSelector('[data-pager-pos]');
      assert((await gp.textContent('[data-pager-pos]')).trim() === `1 von ${ids.length}`, 'Position falsch');
      assert((await gp.getAttribute('[data-pager="prev"]', 'aria-disabled')) === 'true', 'Vor dem ersten Spiel darf es nicht weitergehen');
      await gp.click('[data-pager="next"]');
      await gp.waitForFunction((id) => location.hash === '#/games/' + id, ids[1]);
      await gp.waitForSelector('[data-pager-pos]:has-text("2 von")'); // erst wischen, wenn die neue Seite steht
      // Wischen nach rechts = zurück, nach links = weiter
      const swipe = (dx) => gp.evaluate((d) => {
        const el = document.querySelector('.game-detail h1');
        const mk = (type, x) => {
          const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
          el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
        };
        mk('touchstart', 200); mk('touchend', 200 + d);
      }, dx);
      await swipe(120);
      await gp.waitForFunction((id) => location.hash === '#/games/' + id, ids[0]);
      await gp.waitForSelector('[data-pager-pos]');
      await swipe(-120);
      await gp.waitForFunction((id) => location.hash === '#/games/' + id, ids[1]);
      await gp.waitForSelector('[data-pager-pos]');
      await swipe(20); // zu kurz: bleibt
      await gp.waitForTimeout(300);
      assert((await gp.evaluate(() => location.hash)) === '#/games/' + ids[1], 'Kurzes Wischen hat geblättert');
      await gp.goto(BASE + '#/games');
      await gp.selectOption('[data-g="sort"]', 'az');
    });

    await test('Spiele: zurück aus einem Spiel an derselben Stelle; A–Z-Leiste springt, nur bei A–Z', async () => {
      // Genug Spiele, damit die Liste scrollt und die Leiste erscheint (Ä zählt zu A, Ziffern zu #).
      const extra = ['7 Wonders', 'Ärger im Spiel', 'Bohnanza', 'Dixit', 'Echo', 'Fabelsaft', 'Hanabi', 'Istanbul', 'Jaipur', 'Kingdomino', 'Lama', 'Mysterium', 'Nmbr 9', 'Qwixx', 'Ricochet Robots', 'Splendor', 'Tichu', 'Uno', 'Wavelength', 'Xi', 'Zug um Zug'];
      const added = await gp.evaluate((ts) => Promise.all(ts.map((title) => window.__leeway.store.create('games', { title, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'open' } }).id)), extra);
      await gp.setViewportSize({ width: 390, height: 844 });
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.game-card');
      assert(await gp.isVisible('.az-bar'), 'A–Z-Leiste fehlt bei Sortierung A–Z');
      assert((await gp.textContent('.az-bar')).replace(/\s/g, '').startsWith('#AB'), 'Leiste beginnt nicht mit #, A, B');
      assert(await gp.evaluate(() => [...document.querySelectorAll('.game-card[data-az="A"]')].some((c) => c.textContent.includes('Ärger'))), 'Ä nicht unter A');
      // Buchstabe antippen → erste Kachel mit dem Buchstaben steht oben
      const jump = async (letter, expect = letter) => {
        const box = await gp.locator(`.az-bar [data-az-letter="${letter}"]`).boundingBox();
        await gp.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await gp.waitForTimeout(100);
        return gp.evaluate((l) => Math.round(document.querySelector(`.game-card[data-az="${l}"]`).getBoundingClientRect().top), expect);
      };
      const topS = await jump('S');
      assert(topS >= 0 && topS < 40, 'Nach „S“ steht Splendor nicht oben: ' + topS);
      assert(await gp.isVisible('.az-bubble'), 'Großer Buchstabe erscheint nicht');
      // Leerer Buchstabe (Y) springt zum nächsten vorhandenen (Z)
      const topZ = await jump('Y', 'Z');
      assert(topZ >= 0 && topZ < 40 || (await gp.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 2)), 'Y springt nicht zu Z');
      // Safari verschluckt auf fest stehenden Elementen teils „pointerdown“ (WebKit-Fehler 257119): Leiste muss trotzdem springen
      await gp.evaluate(() => {
        window.__noPointer = (e) => e.stopImmediatePropagation();
        window.addEventListener('pointerdown', window.__noPointer, true);
      });
      for (const l of ['B', 'M', 'D', 'K', 'H']) {
        const top = await jump(l);
        assert(top >= 0 && top < 40, `Ohne pointerdown springt „${l}“ nicht: ${top}`);
      }
      await gp.evaluate(() => window.removeEventListener('pointerdown', window.__noPointer, true));
      // Spiel öffnen, zurück → gleiche Stelle
      await jump('K');
      const kId = await gp.evaluate(() => document.querySelector('.game-card[data-az="K"]').dataset.id);
      const before = await gp.evaluate(() => scrollY);
      await gp.click(`.game-card[data-id="${kId}"]`);
      await gp.waitForSelector('[data-pager-pos]');
      await gp.click('.detail-top a.back');
      await gp.waitForSelector('.game-card');
      const after = await gp.evaluate(() => scrollY);
      assert(Math.abs(after - before) < 3, `Nicht an der alten Stelle: vorher ${before}, nachher ${after}`);
      // Im Spiel weitergeblättert → das zuletzt angesehene Spiel ist sichtbar
      await gp.click(`.game-card[data-id="${kId}"]`);
      await gp.waitForSelector('[data-pager-pos]');
      for (let n = 0; n < 4; n += 1) {
        const pos = await gp.textContent('[data-pager-pos]');
        await gp.click('[data-pager="next"]');
        await gp.waitForFunction((p) => document.querySelector('[data-pager-pos]')?.textContent !== p, pos);
      }
      const lastId = (await gp.evaluate(() => location.hash)).split('/').pop();
      await gp.goBack(); await gp.goBack(); await gp.goBack(); await gp.goBack(); await gp.goBack();
      await gp.waitForSelector('.game-card');
      await gp.goto(BASE + '#/games/' + lastId);
      await gp.waitForSelector('[data-pager-pos]');
      await gp.click('.detail-top a.back');
      await gp.waitForSelector('.game-card');
      const vis = await gp.evaluate((id) => { const r = document.querySelector(`.game-card[data-id="${id}"]`).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, decodeURIComponent(lastId));
      assert(vis, 'Zuletzt angesehenes Spiel nicht im Blick');
      // Aus einem anderen Bereich kommend: oben starten; Leiste verschwindet außerhalb der Kartei
      await gp.goto(BASE + '#/abend');
      await gp.waitForSelector('.view-abend');
      assert((await gp.locator('.az-bar').count()) === 0, 'Leiste bleibt außerhalb der Kartei stehen');
      await gp.goto(BASE + '#/games');
      await gp.waitForSelector('.game-card');
      assert((await gp.evaluate(() => scrollY)) === 0, 'Aus einem anderen Bereich sollte die Kartei oben starten');
      // Andere Sortierung: keine Leiste
      await gp.selectOption('[data-g="sort"]', 'dauer');
      await gp.waitForFunction(() => document.querySelector('.az-bar')?.hidden === true);
      await gp.selectOption('[data-g="sort"]', 'az');
      await gp.waitForFunction(() => document.querySelector('.az-bar')?.hidden === false);
      await gp.setViewportSize({ width: 1180, height: 820 });
      await gp.evaluate((ids) => Promise.all(ids.map((id) => window.__leeway.store.remove('games', id))), added);
    });

    await test('Spiele: keine Konsolenfehler', async () => {
      assert(gp.errors.length === 0, 'Konsolenfehler: ' + gp.errors.join(' | '));
    });
    await gc.close();
  }

  // ------------------------------------------------------------------ Spielen: Verleih, Protokoll, Würfel, Abend, Am Tisch
  {
    const { ctx: pc, page: pp } = await newPage(browser);
    const col = (name) => pp.evaluate((n) => window.__leeway.store.state.collections[n], name);
    await pp.goto(BASE + '#/games');
    await pp.click('[data-g="sample"]');
    await pp.waitForSelector('.game-card');
    const [first] = await col('games');

    await test('Spielen: neue Reiter „Abend“ und „Am Tisch“ in der Seitenleiste', async () => {
      assert(await pp.isVisible('#sidebar-nav a[href="#/abend"]'), 'Reiter Abend fehlt');
      assert(await pp.isVisible('#sidebar-nav a[href="#/tisch"]'), 'Reiter Am Tisch fehlt');
    });

    await test('Verleih: Person neu anlegen, verleihen, Hinweis an der Karte, Erinnerung, „Ist zurück“', async () => {
      await pp.goto(BASE + '#/games/' + first.id);
      await pp.click('[data-g="loan"]');
      await pp.click('dialog[open] [data-person-new]');
      await pp.fill('dialog[open] #person-name', 'Anna');
      await pp.press('dialog[open] #person-name', 'Enter');
      await pp.click('dialog[open] [data-days="14"]');
      await pp.click('dialog[open] [data-loan-save]');
      await pp.waitForSelector('.game-loan.is-loaned');
      let g = (await col('games')).find((x) => x.id === first.id);
      assert(g.loan?.name === 'Anna' && g.loan.remindDays === 14, 'Verleih nicht gespeichert');
      await pp.goto(BASE + '#/games');
      await pp.waitForSelector(`.game-card[data-id="${first.id}"] .badge-loan`);
      assert((await pp.locator('.loan-bar').count()) === 0, 'Erinnerung zu früh');
      // 20 Tage zurückdatieren → Erinnerung erscheint, „Später“ verschiebt sie
      await pp.evaluate(([id]) => { const s = window.__leeway.store; const g = s.get('games', id);
        return s.update('games', id, { loan: { ...g.loan, since: new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10) } }); }, [first.id]);
      await pp.waitForSelector('.loan-bar [data-g="loan-later"]');
      await pp.click('.loan-bar [data-g="loan-later"]');
      await pp.waitForSelector('.loan-bar', { state: 'detached' });
      g = (await col('games')).find((x) => x.id === first.id);
      assert(g.loan.snoozeUntil, 'Später nicht gemerkt');
      await pp.goto(BASE + '#/games/' + first.id);
      await pp.click('.game-loan [data-g="loan-back"]');
      // „Ist zurück“: Notiz zu fehlenden Teilen und Rückmeldung (keine Materialliste)
      await pp.waitForSelector('dialog.sheet-return[open]');
      assert(!(await pp.locator('dialog.sheet-return input[type="checkbox"]').count()), 'Rückgabe soll keine Materialliste zeigen');
      await pp.fill('dialog.sheet-return [data-ret-note]', '1 Karte fehlt');
      await pp.fill('dialog.sheet-return [data-ret-feedback]', 'Hat mit 6 Kindern gut geklappt');
      await pp.click('dialog.sheet-return [data-ret-save]');
      await pp.waitForSelector('.game-loan:not(.is-loaned)');
      g = (await col('games')).find((x) => x.id === first.id);
      assert(!g.loan, 'Verleih nicht beendet');
      assert(g.missingNote === '1 Karte fehlt' && g.feedback?.[0]?.text === 'Hat mit 6 Kindern gut geklappt' && g.feedback[0].name === 'Anna', 'Notiz oder Rückmeldung nicht gespeichert: ' + JSON.stringify([g.missingNote, g.feedback]));
      assert((await pp.textContent('[data-einsatz]')).includes('Hat mit 6 Kindern gut geklappt'), 'Rückmeldung nicht bei der Einsatzkarte');
      assert(g.loanLog?.[0]?.name === 'Anna' && g.loanLog[0].back, 'Frühere Ausleihe nicht gemerkt: ' + JSON.stringify(g.loanLog));
    });

    await test('Heute gespielt: ein Tipp trägt ein, Mitspielende wählbar, Zähler an der Karte', async () => {
      await pp.click('[data-g="played"]');
      await pp.waitForSelector('dialog[open].sheet-played');
      await pp.click('dialog[open] [data-person]:has-text("Anna")');
      await pp.click('dialog[open] [data-close]');
      const plays = await col('plays');
      const anna = (await col('people')).find((p) => p.name === 'Anna');
      assert(plays.length === 1 && plays[0].gameId === first.id && plays[0].people.includes(anna.id), 'Protokoll falsch');
      await pp.waitForSelector('[data-play-summary]:has-text("1×")');
      await pp.goto(BASE + '#/games');
      await pp.waitForSelector(`.game-card[data-id="${first.id}"] .badge-played`);
    });

    await test('Was spiele ich heute: Zeit und Personen wählen, würfeln, nochmal', async () => {
      await pp.click('[data-g="tonight"]');
      await pp.waitForSelector('dialog[open].sheet-tonight');
      await pp.click('dialog[open] [data-t="time"] >> nth=1');
      await pp.click('dialog[open] [data-t="roll"]');
      const titles = (await col('games')).map((g) => g.title);
      const t1 = (await pp.textContent('dialog[open] [data-t-title]')).trim();
      assert(titles.includes(t1), 'Würfel zeigt kein Spiel aus der Kartei: ' + t1);
      await pp.click('dialog[open] [data-t="again"]');
      const t2 = (await pp.textContent('dialog[open] [data-t-title]')).trim();
      assert(titles.includes(t2), 'Nochmal liefert kein Spiel');
      await pp.click('dialog[open] [data-t="open"]');
      await pp.waitForSelector('.game-detail, .view-games [data-g="loan"]');
    });

    await test('Spieleabend: Plan füllt das Zeitfenster, Hauptspiel bleibt fest, anderes wählen, ins Protokoll', async () => {
      // Hauptspiel, das realistisch ins Fenster passt (Risiko mit bis zu 4 Std. würde es sprengen)
      const main = (await col('games')).find((g) => (g.durationMax || 0) >= 45 && (g.durationMax || 0) <= 90 && g.playersMax >= 4) || first;
      await pp.goto(BASE + '#/abend');
      await pp.waitForSelector('[data-plan-form]');
      await pp.selectOption('[data-main]', main.id);
      await pp.click('[data-plan-form] [type="submit"]');
      await pp.waitForSelector('.plan-slots .slot');
      const [ev] = await col('evenings');
      const total = ev.slots.reduce((s, x) => s + x.minutes, 0);
      assert(total >= 150 && total <= 210, `Plan nutzt das Fenster nicht: ${total} Min.`);
      const hi = ev.slots.findIndex((s) => s.kind === 'haupt');
      assert(ev.slots[hi].gameId === main.id && ev.slots[hi].locked, 'Hauptspiel nicht übernommen');
      assert(await pp.locator(`[data-a="reroll"][data-i="${hi}"]`).isDisabled(), 'Festes Hauptspiel lässt sich würfeln');
      const ids = ev.slots.map((s) => s.gameId).filter(Boolean);
      assert(new Set(ids).size === ids.length, 'Ein Spiel doppelt im Plan');
      // Ersten Baustein von Hand wählen
      await pp.click('[data-a="choose"][data-i="0"]');
      await pp.waitForSelector('dialog[open].sheet-choose');
      const pick = await pp.getAttribute('dialog[open] [data-pick][aria-pressed="false"] >> nth=0', 'data-pick');
      await pp.click(`dialog[open] [data-pick="${pick}"]`);
      await pp.waitForFunction((id) => window.__leeway.store.state.collections.evenings[0].slots[0].gameId === id, pick);
      await pp.click('[data-a="reroll"]:not([disabled]) >> nth=0');
      const before = (await col('plays')).length;
      await pp.click('[data-a="played"]');
      await pp.waitForFunction((n) => window.__leeway.store.state.collections.plays.length > n, before);
      const plays = (await col('plays')).filter((p) => p.eveningId === ev.id);
      assert(plays.length === ids.length, `Erwartet ${ids.length} Einträge, gefunden ${plays.length}`);
    });

    await test('Realistische Spielzeit: Zuschlag nach Komplexität, Erklärzeit, gemessene und eigene Dauer', async () => {
      const r = await pp.evaluate(async () => {
        const m = await import('./js/components/play-data.js');
        const pandemie = { id: 'x1', title: 'Pandemie', durationMin: 45, durationMax: 45, weight: 2.41, playersMin: 2, playersMax: 4, mechanics: ['kooperativ'] };
        const time = { id: 'x2', title: 'T.I.M.E Stories', durationMin: 90, durationMax: 90, weight: 2.2, playersMin: 2, playersMax: 4, mechanics: ['kooperativ'] };
        const light = { id: 'x3', title: 'Leicht', durationMin: 15, durationMax: 15, weight: 1.1, mechanics: ['party'] };
        const measured = m.measuredDurations([{ gameId: 'x1', minutes: 100 }, { gameId: 'x1', minutes: 120 }, { gameId: 'x1', minutes: 2 }]);
        return {
          p: m.estimateDuration(pandemie, { players: 4 }),
          pNew: m.estimateDuration(pandemie, { players: 4, isNew: true }),
          t: m.estimateDuration(time, { players: 4, isNew: true }).minutes,
          l: m.estimateDuration(light, { players: 4 }).minutes,
          meas: m.estimateDuration(pandemie, { players: 4, measured }),
          claude: m.estimateDuration({ ...pandemie, realMinutes: 100, explainMinutes: 15 }, { players: 4, isNew: true }),
          own: m.estimateDuration({ ...pandemie, realMinutes: 100, ownMinutes: 75 }, { players: 4, measured }),
        };
      });
      assert(r.p.minutes >= 85 && r.p.minutes <= 120 && r.p.source === 'formel', 'Pandemie unrealistisch: ' + r.p.minutes);
      assert(r.pNew.explain >= 15 && r.pNew.minutes > r.p.minutes, 'Keine Erklärzeit');
      assert(r.t >= 160 && r.t <= 200, 'T.I.M.E Stories nicht um 3 Std.: ' + r.t);
      assert(r.l <= 20, 'Leichtes Spiel zu lang: ' + r.l);
      assert(r.meas.source === 'gemessen' && r.meas.minutes === 110 && r.meas.count === 2, 'Gemessene Dauer falsch: ' + JSON.stringify(r.meas));
      assert(r.claude.source === 'claude' && r.claude.minutes === 115, 'Claude-Schätzung falsch: ' + JSON.stringify(r.claude));
      assert(r.own.source === 'eigen' && r.own.minutes === 75, 'Eigene Angabe hat keinen Vorrang');
    });

    await test('Spieleabend: langes Hauptspiel bekommt echte Dauer mit Erklären, Hinweis zur Herkunft, Warnung bei Überlänge', async () => {
      const risk = (await col('games')).find((g) => g.title === 'Risiko');
      await pp.goto(BASE + '#/abend');
      await pp.waitForSelector('[data-plan-form]');
      await pp.click('[data-a="explain"][data-id="immer"]');
      await pp.selectOption('[data-main]', risk.id);
      await pp.click('[data-plan-form] [type="submit"]');
      await pp.waitForSelector('.plan-slots .slot');
      const ev = (await col('evenings')).find((e) => e.mainGameId === risk.id);
      const hs = ev.slots.find((s) => s.kind === 'haupt');
      assert(ev.explain === 'immer' && hs.explain > 0, 'Erklärzeit nicht eingeplant');
      assert(hs.minutes > 200, 'Risiko wird gekürzt: ' + hs.minutes);
      assert((await pp.textContent('.slot [data-slot-note] >> nth=0')).length > 5, 'Herkunft der Zeit fehlt');
      assert(/über dem Zeitfenster/.test(await pp.textContent('[data-plan-end]')), 'Keine Warnung bei Überlänge');
      await pp.click('.back');
      await pp.click('[data-plan-form] [data-a="explain"][data-id="neu"]');
    });

    await test('Spielzeiten: Sammel-Auftrag an Claude, Antwort übernimmt nur die Zeiten; eigene Angabe im Formular', async () => {
      await pp.goto(BASE + '#/abend');
      await pp.waitForSelector('[data-times] [data-a="dur-batch"]');
      await pp.click('[data-times] [data-a="dur-batch"]');
      await pp.waitForSelector('dialog[open].sheet-batch');
      const prompt = await pp.textContent('dialog[open] .recog-prompt pre');
      assert(prompt.includes('"auftrag": "spielzeit"') && prompt.includes('dauer_realistisch'), 'Auftrag falsch');
      const games = await col('games');
      const [a, b] = games;
      const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'spielzeit', spiele: [
        { kennung: a.id, dauer_realistisch: 50, erklaeren: 12, titel: 'Darf nicht übernommen werden' }, { kennung: b.id, dauer_realistisch: 35 },
      ] }) + '\n```';
      await pp.fill('dialog[open] [data-r-answer]', answer);
      await pp.click('dialog[open] [data-r="apply"]');
      await pp.waitForFunction((id) => window.__leeway.store.get('games', id).realMinutes === 50, a.id);
      const ga = (await col('games')).find((g) => g.id === a.id);
      assert(ga.title === a.title && ga.explainMinutes === 12, 'Sammel-Auftrag hat mehr als die Zeit geändert');
      // Eigene Angabe im Bearbeiten-Fenster
      await pp.goto(BASE + '#/games/' + a.id);
      await pp.waitForSelector('[data-real-time]');
      await pp.click('[data-g="edit"]');
      await fillDialog(pp, { ownMinutes: '70' });
      await submitDialog(pp);
      await pp.waitForFunction((id) => window.__leeway.store.get('games', id).ownMinutes === 70, a.id);
      await pp.waitForSelector('[data-real-time]:has-text("von dir eingetragen")');
    });

    await test('Heute gespielt: Dauer antippen speichert die gemessene Zeit', async () => {
      const g = (await col('games'))[2];
      await pp.goto(BASE + '#/games/' + g.id);
      await pp.click('[data-g="played"]');
      await pp.waitForSelector('dialog[open].sheet-played');
      await pp.click('dialog[open] [data-mins="45"]');
      await pp.waitForFunction((id) => window.__leeway.store.state.collections.plays.some((p) => p.gameId === id && p.minutes === 45), g.id);
      await pp.fill('dialog[open] [data-play-min]', '52');
      await pp.press('dialog[open] [data-play-min]', 'Tab');
      await pp.waitForFunction((id) => window.__leeway.store.state.collections.plays.some((p) => p.gameId === id && p.minutes === 52), g.id);
      await pp.click('dialog[open] [data-close]');
      await pp.waitForSelector('[data-real-time]:has-text("aus euren Partien")');
    });

    await test('Am Tisch: Reihenfolge, Punkte je Runde mit Summen, Wertung je Spiel, Ergebnis ins Protokoll', async () => {
      await pp.goto(BASE + '#/tisch');
      await pp.waitForSelector('[data-x-form="add"]');
      for (const n of ['Mia', 'Jonas', 'Leyla']) { await pp.fill('#tisch-name', n); await pp.press('#tisch-name', 'Enter'); }
      await pp.waitForSelector('[data-turn]:has-text("Mia")');
      await pp.click('[data-x="next"]');
      assert((await pp.textContent('[data-turn]')).trim() === 'Jonas', 'Weiter springt nicht');
      await pp.click('[data-x="down"][data-i="0"]');
      assert((await pp.textContent('.order-item >> nth=0')).includes('Jonas'), 'Verschieben klappt nicht');
      await pp.click('[data-x="view"][data-id="punkte"]');
      await pp.waitForSelector('#score-value');
      for (const v of ['12', '7', '3', '5', '9', '1']) { await pp.fill('#score-value', v); await pp.press('#score-value', 'Enter'); }
      const sums = await pp.$$eval('[data-sum]', (els) => els.map((e) => e.textContent.trim()));
      assert(sums.join(',') === '17,16,4', 'Summen falsch: ' + sums.join(','));
      assert((await pp.locator('tfoot .is-lead').count()) === 1, 'Führung nicht markiert');
      await pp.click('[data-x="add"][data-d="5"]');
      // Wertung je Spiel mit Kategorien, am Spiel gespeichert
      await pp.selectOption('[data-x-game]', first.id);
      await pp.click('[data-x="scoring"][data-id="wertung"]');
      await pp.click('[data-x="cats"]');
      await pp.fill('dialog[open] #cats-text', 'Straßen\n- Städte\n');
      await pp.click('dialog[open] [data-c="save"]');
      await pp.waitForSelector('[data-cat="Städte"]');
      assert((await col('games')).find((g) => g.id === first.id).scoreCats.join() === 'Straßen,Städte', 'Kategorien nicht gespeichert');
      await pp.fill('[data-cat="Straßen"]', '8');
      await pp.fill('[data-cat="Städte"]', '6');
      assert((await pp.textContent('[data-cat-total]')).trim() === '14', 'Kategoriesumme falsch');
      await pp.click('[data-x="finish"]');
      assert(await pp.isVisible('dialog[open] [data-f-min]'), 'Feld für die Spielzeit fehlt');
      await pp.fill('dialog[open] [data-f-min]', '40');
      await pp.click('dialog[open] [data-f="log"]');
      await pp.waitForFunction(() => window.__leeway.store.state.collections.plays.some((p) => p.scores));
      const play = (await col('plays')).find((p) => p.scores);
      assert(play.gameId === first.id && play.names.length === 3 && play.winner && play.minutes === 40, 'Partie nicht vollständig eingetragen');
    });

    await test('Am Tisch: Timer startet, läuft, pausiert; drei Darstellungen', async () => {
      await pp.click('[data-x="view"][data-id="timer"]');
      await pp.click('[data-x="preset"][data-s="30"]');
      assert((await pp.textContent('[data-timer-text]')).trim() === '0:30', 'Vorgabe nicht übernommen');
      await pp.click('[data-x="toggle"]');
      await pp.waitForTimeout(1300);
      await pp.click('[data-x="toggle"]');
      const t = (await pp.textContent('[data-timer-text]')).trim();
      assert(t !== '0:30', 'Timer läuft nicht');
      await pp.waitForTimeout(1100);
      assert((await pp.textContent('[data-timer-text]')).trim() === t, 'Pause hält nicht an');
      for (const s of ['ring', 'digits', 'sand']) {
        await pp.click(`[data-x="style"][data-id="${s}"]`);
        assert((await pp.locator('[data-timer] svg, [data-timer] [data-bar]').count()) === 1, 'Darstellung fehlt: ' + s);
      }
    });

    await test('Kartei-Export enthält Personen, Protokoll und Abende; Sicherung bleibt ohne Schlüssel', async () => {
      await pp.goto(BASE + '#/settings');
      const [dl] = await Promise.all([pp.waitForEvent('download'), pp.click('[data-s="export"]')]);
      const file = path.join(os.tmpdir(), 'spielekompass-spielen.json');
      await dl.saveAs(file);
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert(json.people?.length >= 1 && json.plays?.length >= 2 && json.evenings?.length === 2, 'Export ohne Spielen-Daten');
      const { ctx: c2, page: p2 } = await newPage(browser);
      await p2.goto(BASE + '#/games');
      await p2.setInputFiles('[data-g="import"]', file);
      await p2.waitForSelector('.game-card');
      const n = await p2.evaluate(() => window.__leeway.store.state.collections.plays.length);
      assert(n === json.plays.length, 'Protokoll nicht eingespielt');
      await c2.close();
    });

    await test('Spielen: iPhone ohne seitliches Scrollen, Touch-Ziele ab 44 px', async () => {
      const { ctx: c3, page: p3 } = await newPage(browser, { ...devices['iPhone 13'], locale: 'de-DE' });
      for (const route of ['#/abend', '#/tisch']) {
        await p3.goto(BASE + route);
        await p3.waitForSelector('.view');
        const over = await p3.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(over <= 0, `${route}: seitliches Scrollen (${over}px)`);
        const small = await p3.evaluate(() => [...document.querySelectorAll('.view .btn, .view .chip, .view .segmented button')]
          .map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0 && r.height < 40).length);
        assert(!small, `${route}: ${small} zu kleine Knöpfe`);
      }
      await c3.close();
    });

    await test('Spielen: keine Konsolenfehler', async () => {
      assert(pp.errors.length === 0, 'Konsolenfehler: ' + pp.errors.join(' | '));
    });
    await pc.close();
  }

  // ------------------------------------------------------------------ Spiele: automatisch (Claude API, nachgebildet)
  {
    const { ctx: ac, page: ap } = await newPage(browser);
    const games = () => ap.evaluate(() => window.__leeway.store.state.collections.games);
    const requests = [];
    const komplettReqs = [];
    let mode = 'ok';
    let delay = 0;
    const fence = '```';
    const finalText = (title, extra = {}) => `Hier das Ergebnis.\n${fence}json\n${JSON.stringify({ 'spielekompass-antwort': 1, spiele: [{
      titel: title, verlag: 'Kosmos', jahr: 2019, spieler_min: 2, spieler_max: 5, spieler_ideal: '4', dauer_min: 20, dauer_max: 20,
      alter_ab: 10, komplexitaet: 2.345, bgg_id: 284083, kategorie: 'kenner', mechaniken: ['kooperativ', 'stichspiel'],
      kompetenzen: ['zusammenarbeit', 'kommunikation'], beschreibung: 'Kooperatives Stichspiel im Weltall.', paedagogik: 'Absprache üben.',
      sicherheit: 'hoch', quellen: ['https://boardgamegeek.com/boardgame/284083', 'https://www.kosmos.de/crew', 'javascript:alert(1)'],
      zuschnitt: { x: 0.25, y: 0.1, breite: 0.5, hoehe: 0.8 }, ...extra }] })}\n${fence}`;
    await ap.route('https://api.anthropic.com/v1/messages', async (route) => {
      const req = route.request();
      const body = JSON.parse(req.postData());
      const ask = body.messages[0].content.map((c) => c.text || '').join('');
      // „Alles ergänzen“ im Hintergrund: eigene Antwort, getrennt gezählt
      if (ask.includes('"auftrag": "komplett"')) {
        komplettReqs.push(ask);
        const ids = [...ask.matchAll(/Kennung (\S+):/g)].map((m) => m[1]);
        const text = `${fence}json\n${JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'komplett', spiele: ids.map((kennung) => ({
          kennung, bild_url: 'https://cf.geekdo-images.com/api/crew.png', einsatz: { kurz: 'Aus der Ergänzung.' },
          politik: { eignung: 'bedingt', begruendung: 'Kooperation gegen Eigennutz, nur mit Intervention.' } })) })}\n${fence}`;
        return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({
          id: 'msg_k', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } }) });
      }
      requests.push({ headers: req.headers(), body });
      if (delay) await new Promise((r) => setTimeout(r, delay));
      const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
      if (mode === 'auth') return route.fulfill({ status: 401, headers: cors, body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
      const paused = body.messages.length === 1;
      const content = paused
        ? [{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'boardgamegeek die crew' } },
           { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] }]
        : [{ type: 'text', text: finalText(mode === 'second' ? 'Zweites Spiel' : 'Die Crew') }];
      return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content,
        stop_reason: paused ? 'pause_turn' : 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } }) });
    });
    const photo = async (w, h) => Buffer.from(await ap.evaluate(([w, h]) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const x = c.getContext('2d'); x.fillStyle = '#333'; x.fillRect(0, 0, w, h); x.fillStyle = '#c8a66d'; x.fillRect(w * 0.25, h * 0.1, w * 0.5, h * 0.8);
      return c.toDataURL('image/png').split(',')[1];
    }, [w, h]), 'base64');

    await test('Automatisch (Claude API): API-Schlüssel prüfen und nur auf dem Gerät speichern', async () => {
      await ap.goto(BASE + '#/settings');
      await ap.waitForSelector('[data-g-form="api"]');
      await ap.fill('#api-key', 'falsch');
      await ap.click('[data-g-form="api"] [type="submit"]');
      await ap.waitForSelector('.toast-danger');
      await ap.fill('#api-key', 'sk-ant-api03-TESTSCHLUESSEL1234');
      await ap.click('[data-g-form="api"] [type="submit"]');
      await ap.waitForSelector('#verbindung-api .api-state.is-on');
      assert((await ap.textContent('#verbindung-api .api-state')).includes('…1234'), 'Schlüsselende nicht angezeigt');
      const backup = await ap.evaluate(() => JSON.stringify(window.__leeway.store.exportData()));
      assert(!backup.includes('sk-ant'), 'Schlüssel steht in der Sicherung');
      await ap.goto(BASE + '#/games');
    });

    let autoId;
    await test('Automatisch (Claude API): Foto → Claude (mit Websuche, Fortsetzung) → Zuschnitt und Daten ohne Dialog', async () => {
      await ap.setInputFiles('.view-games .empty [data-g="photos"]', { name: 'crew.png', mimeType: 'image/png', buffer: await photo(1200, 900) });
      await ap.waitForSelector('.game-card');
      assert(!(await ap.isVisible('dialog[open]')), 'Es sollte kein Dialog erscheinen');
      await ap.waitForFunction(() => window.__leeway.store.state.collections.games[0]?.recognition?.status === 'done', null, { timeout: 15000 });
      const g = (await games())[0];
      autoId = g.id;
      assert(g.title === 'Die Crew' && g.category === 'kenner' && g.weight === 2.35 && g.bggUrl === 'https://boardgamegeek.com/boardgame/284083', 'Daten falsch: ' + JSON.stringify(g));
      assert(g.sources.length === 2 && !g.sources.some((u) => u.startsWith('javascript')), 'Quellen nicht gefiltert');
      assert(requests.length === 2, `Erwartet 2 Anfragen (pause_turn), gefunden ${requests.length}`);
      const [first, second] = requests;
      assert(first.headers['x-api-key'] === 'sk-ant-api03-TESTSCHLUESSEL1234' && first.headers['anthropic-dangerous-direct-browser-access'] === 'true', 'Kopfzeilen fehlen');
      assert(first.body.model === 'claude-opus-5-5' && first.body.tools.some((t) => t.type === 'web_search_20260209'), 'Modell oder Websuche fehlt');
      const img = first.body.messages[0].content.find((c) => c.type === 'image');
      assert(img && img.source.media_type === 'image/jpeg' && img.source.data.length > 1000, 'Foto fehlt in der Anfrage');
      assert(first.body.messages[0].content.some((c) => c.type === 'text' && c.text.includes('BoardGameGeek')), 'Auftrag nennt BoardGameGeek nicht');
      assert(first.body.messages[0].content.some((c) => c.type === 'text' && c.text.includes('"einsatz"') && c.text.includes('"politik"') && c.text.includes('Nicht jedes Spiel taugt')), 'Erkennung fragt Einsatzkarte und politische Einordnung nicht gleich mit');
      assert(second.body.messages.length === 2 && second.body.messages[1].role === 'assistant', 'Fortsetzung falsch');
      const size = await ap.evaluate(async (id) => {
        const db = await new Promise((r) => { const q = indexedDB.open('leeway-spielekompass-bilder'); q.onsuccess = () => r(q.result); });
        const get = (k) => new Promise((r) => { const q = db.transaction('images').objectStore('images').get(k); q.onsuccess = () => r(q.result); });
        const cover = await createImageBitmap(await get(id));
        const orig = await createImageBitmap(await get(id + ':original'));
        return [cover.width, cover.height, orig.width, orig.height];
      }, autoId);
      assert(size.join() === '636,747,1200,900', 'Zuschnitt falsch: ' + size.join());
    });

    await test('Automatisch (Claude API): Was Claude ausgelassen hat, ergänzt der Hintergrund ohne Klick', async () => {
      // Die nachgebildete Erkennung liefert weder Cover noch Einsatzkarte noch Einordnung → ein Auftrag „komplett“ holt alles.
      await ap.waitForFunction((id) => { const g = window.__leeway.store.get('games', id); return g.einsatz?.kurz && g.politik?.eignung; }, autoId, { timeout: 20000 });
      const g = await ap.evaluate((id) => window.__leeway.store.get('games', id), autoId);
      assert(g.einsatz.kurz === 'Aus der Ergänzung.' && g.politik.eignung === 'bedingt' && g.bggImage.includes('crew.png'), 'Ergänzung nicht übernommen: ' + JSON.stringify([g.einsatz, g.politik, g.bggImage]));
      assert(g.title === 'Die Crew' && g.cover === true, 'Ergänzung hat Erkennung oder eigenes Foto überschrieben');
      assert(komplettReqs.length === 1 && komplettReqs[0].includes(`Kennung ${autoId}:`), 'Ergänzung nicht genau einmal angefragt');
      assert(!(await ap.isVisible('dialog[open]')), 'Es sollte kein Dialog erscheinen');
    });

    await test('Automatisch (Claude API): Detail mit Komplexität und Quellen, Zuschnitt anpassen', async () => {
      await ap.click(`.game-card[data-id="${autoId}"]`);
      await ap.waitForSelector('.game-detail');
      const t = await ap.textContent('.game-main');
      assert(t.includes('2,35 von 5') && t.includes('BoardGameGeek') && t.includes('kosmos.de'), 'Komplexität oder Quellen fehlen');
      assert((await ap.getAttribute('.source-list a', 'href')) === 'https://boardgamegeek.com/boardgame/284083', 'BGG-Link falsch');
      await ap.click('[data-g="recrop"]');
      await ap.waitForSelector('dialog[open].sheet-crop .crop-img[src]');
      assert(await ap.evaluate(() => document.querySelector('dialog[open] .crop-img').naturalWidth === 1200), 'Zuschnitt nutzt nicht das ganze Foto');
      await ap.click('dialog[open] [data-ok]');
      await ap.waitForSelector('.toast:has-text("Titelbild gespeichert")');
    });

    await test('Automatisch (Claude API): abgelehnter Schlüssel → Fehler sichtbar, „Erneut versuchen“ klappt', async () => {
      mode = 'auth';
      await ap.goto(BASE + '#/games');
      await ap.waitForSelector('.game-card');
      await ap.setInputFiles('.page-actions [data-g="photos"]', { name: 'b.png', mimeType: 'image/png', buffer: await photo(800, 800) });
      await ap.waitForSelector('.badge:has-text("Erkennung fehlgeschlagen")', { timeout: 15000 });
      await ap.waitForSelector('.toast-danger:has-text("API-Schlüssel")');
      const failed = (await games()).find((g) => g.recognition.status === 'error');
      assert(failed && failed.recognition.error.includes('API-Schlüssel'), 'Fehlermeldung nicht gespeichert');
      mode = 'second';
      await ap.click(`.game-card[data-id="${failed.id}"]`);
      await ap.waitForSelector('.recog-hint:has-text("nicht geklappt")');
      await ap.click('[data-g="recognize"]');
      await ap.waitForFunction((id) => window.__leeway.store.get('games', id)?.title === 'Zweites Spiel', failed.id, { timeout: 15000 });
      // Die 401-Antwort oben ist gewollt und landet als Ladefehler in der Konsole.
      ap.errors = ap.errors.filter((e) => !e.includes('401'));
    });

    await test('Automatisch (Claude API): Suchfeld behält Fokus, während im Hintergrund erkannt wird', async () => {
      await ap.goto(BASE + '#/games');
      await ap.waitForSelector('.game-card');
      delay = 800;
      await ap.setInputFiles('.page-actions [data-g="photos"]', { name: 'c.png', mimeType: 'image/png', buffer: await photo(600, 900) });
      await ap.waitForSelector('.recog-bar.is-busy');
      await ap.focus('[data-g="search"]');
      await ap.keyboard.type('crew');
      await ap.waitForFunction(() => !document.querySelector('.recog-bar.is-busy'), null, { timeout: 15000 });
      await ap.keyboard.type(' x');
      assert((await ap.inputValue('[data-g="search"]')) === 'crew x', 'Eingabe ging verloren');
      assert(await ap.evaluate(() => document.activeElement?.dataset.g === 'search'), 'Suchfeld hat den Fokus verloren');
      delay = 0;
      assert(ap.errors.length === 0, 'Konsolenfehler: ' + ap.errors.join(' | '));
    });
    await ac.close();
  }

  // ------------------------------------------------------------------ Spiele: BoardGameGeek (nachgebildet)
  {
    const { ctx: bc, page: bp } = await newPage(browser);
    const games = () => bp.evaluate(() => window.__leeway.store.state.collections.games);
    const one = async (title) => (await games()).find((g) => g.title === title);
    const calls = [];
    let bggMode = 'ok';
    let busyOnce = true;
    const thingXML = `<?xml version="1.0" encoding="utf-8"?><items><item type="boardgame" id="284083">
      <name type="primary" sortindex="1" value="The Crew: The Quest for Planet Nine"/><name type="alternate" value="Die Crew"/>
      <yearpublished value="2019"/><minplayers value="2"/><maxplayers value="5"/>
      <poll name="suggested_numplayers" title="Beste Spielerzahl" totalvotes="400">
        <results numplayers="3"><result value="Best" numvotes="40"/><result value="Recommended" numvotes="50"/><result value="Not Recommended" numvotes="2"/></results>
        <results numplayers="4"><result value="Best" numvotes="300"/><result value="Recommended" numvotes="50"/><result value="Not Recommended" numvotes="2"/></results>
        <results numplayers="5"><result value="Best" numvotes="20"/><result value="Recommended" numvotes="90"/><result value="Not Recommended" numvotes="10"/></results>
      </poll>
      <playingtime value="20"/><minplaytime value="20"/><maxplaytime value="20"/><minage value="10"/>
      <link type="boardgamecategory" id="1" value="Card Game"/><link type="boardgamecategory" id="2" value="Space Exploration"/>
      <link type="boardgamemechanic" id="3" value="Cooperative Game"/><link type="boardgamemechanic" id="4" value="Trick-taking"/><link type="boardgamemechanic" id="5" value="Communication Limits"/>
      <link type="boardgamepublisher" id="6" value="KOSMOS"/>
      <link type="boardgameexpansion" id="401" value="The Crew: Promo Mission"/>
      <link type="boardgameexpansion" id="402" value="The Crew: Bonus Missions"/>
      <link type="boardgameexpansion" id="403" value="The Crew: More Planets (Fan expansion)"/>
      <link type="boardgameexpansion" id="404" value="Base Game X" inbound="true"/>
      <statistics page="1"><ratings><averageweight value="1.98"/></ratings></statistics>
    </item></items>`;
    await bp.route('https://boardgamegeek.com/xmlapi2/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      calls.push({ path: url.pathname + url.search, auth: req.headers().authorization, at: Date.now() });
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization', 'content-type': 'text/xml' };
      if (bggMode === 'auth') return route.fulfill({ status: 401, headers: h, body: '<error/>' });
      if (url.pathname.endsWith('/search')) {
        const q = url.searchParams.get('query').toLowerCase();
        const body = q.includes('crew')
          ? '<items total="1"><item type="boardgame" id="284083"><name type="alternate" value="Die Crew"/><yearpublished value="2019"/></item></items>'
          : '<items total="0"></items>';
        return route.fulfill({ status: 200, headers: h, body });
      }
      if (busyOnce) { busyOnce = false; return route.fulfill({ status: 202, headers: h, body: '<message>Your request has been accepted</message>' }); }
      if (url.searchParams.get('id') === '402') {
        return route.fulfill({ status: 200, headers: h, body: `<?xml version="1.0" encoding="utf-8"?><items><item type="boardgameexpansion" id="402">
          <name type="primary" value="The Crew: Bonus Missions"/><link type="boardgameexpansion" id="284083" value="The Crew" inbound="true"/></item></items>` });
      }
      return route.fulfill({ status: 200, headers: h, body: thingXML });
    });
    const addGame = (data) => bp.evaluate((d) => window.__leeway.store.create('games', { mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'open' }, ...d }), data);

    await test('BoardGameGeek: App-Schlüssel prüfen, nur auf dem Gerät, nicht in Sicherungen', async () => {
      await bp.goto(BASE + '#/settings');
      await bp.waitForSelector('[data-g-form="bgg"]');
      await bp.fill('#bgg-token', 'kurz');
      await bp.click('[data-g-form="bgg"] [type="submit"]');
      await bp.waitForSelector('.toast-danger');
      await bp.fill('#bgg-token', 'bgg-test-token-0000-1234');
      await bp.click('[data-g-form="bgg"] [type="submit"]');
      await bp.waitForSelector('#verbindung-bgg .api-state.is-on');
      assert((await bp.textContent('#verbindung-bgg .api-state')).includes('…1234'), 'Schlüsselende nicht angezeigt');
      const backup = await bp.evaluate(() => JSON.stringify(window.__leeway.store.exportData()));
      assert(!backup.includes('bgg-test-token'), 'Schlüssel steht in der Sicherung');
      assert(calls.length === 0, 'Ohne Spiele darf nichts abgefragt werden');
      await bp.goto(BASE + '#/games');
    });

    await test('BoardGameGeek: Spiel mit Titel → Suche, Fakten, beste Spielerzahl; Spielart und Kompetenzen per Regeln', async () => {
      const g0 = await addGame({ title: 'Die Crew' });
      await bp.goto(BASE + '#/games/' + g0.id);
      await bp.waitForSelector('[data-g="bgg"]');
      await bp.click('[data-g="bgg"]');
      await bp.waitForFunction((id) => window.__leeway.store.get('games', id)?.bgg?.status === 'done', g0.id, { timeout: 20000 });
      const g = await one('Die Crew');
      assert(g.playersMin === 2 && g.playersMax === 5 && g.playersBest === '4' && g.durationMin === 20 && g.ageMin === 10, 'Fakten falsch: ' + JSON.stringify(g));
      assert(g.weight === 1.98 && g.year === 2019 && g.publisher === 'KOSMOS' && g.bggUrl === 'https://boardgamegeek.com/boardgame/284083', 'Eckdaten falsch');
      assert(g.title === 'Die Crew', 'Deutscher Titel wurde überschrieben');
      assert(g.expansions.map((x) => x.bggId).join() === '401,402' && g.expansions.every((x) => !x.owned), 'Erweiterungen von BGG falsch: ' + JSON.stringify(g.expansions));
      assert(g.mechanics.includes('kooperativ') && g.mechanics.includes('stichspiel'), 'Mechaniken: ' + g.mechanics.join());
      assert(g.category === 'kenner', 'Spielart: ' + g.category);
      assert(g.competences[0] === 'zusammenarbeit' && g.competences.includes('kommunikation') && g.competences.length <= 6, 'Kompetenzen: ' + g.competences.join());
      assert(g.recognition.status === 'done' && g.recognition.source === 'bgg', 'Gilt nicht als erkannt');
      assert(calls.every((c) => c.auth === 'Bearer bgg-test-token-0000-1234'), 'App-Schlüssel fehlt in der Anfrage');
      assert(calls[0].path.includes('/search') && calls[0].path.includes('exact=1') && calls.filter((c) => c.path.includes('/thing')).length === 2, 'Ablauf (Suche, 202, Wiederholung): ' + calls.map((c) => c.path).join(' '));
      for (let n = 1; n < calls.length; n += 1) assert(calls[n].at - calls[n - 1].at >= 1400, 'Zu schnell hintereinander abgefragt');
      await bp.waitForSelector('.game-fact');
      assert((await bp.textContent('.game-facts-grid')).includes('1,98 von 5'), 'Komplexität fehlt in der Ansicht');
      assert(!(await bp.$('[data-bgg-hint]')), 'Hinweis sollte nach dem Abgleich weg sein');
    });

    await test('BoardGameGeek: Antwort aus der Claude-App mit BGG-Nummer → direkt abgeglichen, Einordnung bleibt', async () => {
      calls.length = 0;
      const g0 = await addGame({ title: 'Neues Spiel' });
      const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, spiele: [{ kennung: g0.id, titel: 'Die Crew – Mission Tiefsee', bgg_id: 284083,
        spieler_min: 2, spieler_max: 6, alter_ab: 8, kategorie: 'familie', mechaniken: ['stichspiel'], kompetenzen: ['empathie'], sicherheit: 'hoch',
        erweiterungen: [{ name: 'Die Crew – Bonus-Missionen', bgg_id: 402, jahr: 2021 }, { name: 'Die Crew – Sammelbox' }, 'Fan-Erweiterung XY'] }] }) + '\n```';
      await bp.goto(BASE + '#/games/' + g0.id);
      await bp.click('[data-g="recognize"]');
      await bp.waitForSelector('dialog[open] [data-r-answer]');
      await bp.fill('dialog[open] [data-r-answer]', answer);
      await bp.click('dialog[open] [data-r="apply"]');
      await bp.waitForFunction((id) => window.__leeway.store.get('games', id)?.bgg?.status === 'done', g0.id, { timeout: 20000 });
      const g = (await games()).find((x) => x.id === g0.id);
      assert(calls.length === 1 && calls[0].path.startsWith('/xmlapi2/thing?id=284083'), 'Hätte direkt nachschlagen sollen: ' + calls.map((c) => c.path).join(' '));
      assert(g.playersMax === 5 && g.ageMin === 8, 'Fakten von BGG bzw. Schachtel falsch');
      assert(g.category === 'familie' && g.competences.join() === 'empathie', 'Vorhandene Einordnung wurde überschrieben');
      assert(g.mechanics.includes('stichspiel') && g.mechanics.includes('kooperativ'), 'Mechaniken nicht ergänzt');
    });

    await test('Erweiterungen: aus Antwort und BGG zusammengeführt, besitzen ankreuzen, von Hand ergänzen', async () => {
      const id = await bp.evaluate(() => window.__leeway.store.list('games').find((x) => x.title === 'Die Crew – Mission Tiefsee').id);
      let g = (await games()).find((x) => x.id === id);
      const names = g.expansions.map((x) => x.name);
      assert(g.expansions.length === 3 && names.includes('Die Crew – Bonus-Missionen') && names.includes('Die Crew – Sammelbox') && names.includes('The Crew: Promo Mission'),
        'Zusammenführung falsch: ' + JSON.stringify(g.expansions));
      assert(g.expansions.find((x) => x.bggId === 402).name === 'Die Crew – Bonus-Missionen', 'Deutscher Name sollte Vorrang haben');
      await bp.goto(BASE + '#/games/' + id);
      // Im Spiel nur eine kurze Zusammenfassung, die Liste steht im Pop-up
      await bp.waitForSelector('.game-expansions [data-g="exp-open"]');
      assert((await bp.textContent('[data-exp-count]')).includes('0 von 3'), 'Zähler falsch');
      assert(!(await bp.$('.game-expansions .exp-item')), 'Liste sollte nicht im Spiel stehen');
      await bp.click('[data-g="exp-open"]');
      await bp.waitForSelector('dialog[open].sheet-expansions .exp-item');
      await bp.click('dialog[open] [data-x="own"]:has-text("Bonus-Missionen")');
      await bp.waitForFunction(() => document.querySelector('[data-exp-dlg-count]')?.textContent.includes('1 von 3'));
      assert((await bp.getAttribute('dialog[open] .exp-item:first-child [data-x="own"]', 'aria-pressed')) === 'true', 'Vorhandene stehen nicht oben');
      await bp.fill('dialog[open] #exp-name', 'Eigene Promokarte');
      await bp.click('dialog[open] .exp-add [type="submit"]');
      await bp.waitForFunction(() => document.querySelector('[data-exp-dlg-count]')?.textContent.includes('2 von 4'));
      g = (await games()).find((x) => x.id === id);
      assert(g.expansions.find((x) => x.name === 'Eigene Promokarte')?.source === 'hand', 'Eigene Erweiterung fehlt');
      await bp.click('dialog[open] .exp-item:has-text("Eigene Promokarte") [data-x="del"]');
      await bp.waitForFunction(() => document.querySelector('[data-exp-dlg-count]')?.textContent.includes('1 von 3'));
      await bp.click('dialog[open] .sheet-foot [data-close]');
      await bp.waitForFunction(() => !document.querySelector('dialog[open]'));
      await bp.waitForFunction(() => document.querySelector('[data-exp-count]')?.textContent.includes('1 von 3'));
      assert((await bp.textContent('.exp-owned')).includes('Bonus-Missionen'), 'Vorhandene Erweiterung fehlt in der Zusammenfassung');
      // Erneuter BGG-Abgleich behält das Häkchen
      await bp.evaluate((gid) => window.__leeway.store.update('games', gid, { bgg: { status: 'open' } }), id);
      await bp.click('[data-g="exp-open"]');
      await bp.click('dialog[open] [data-x="bgg"]');
      await bp.waitForFunction((gid) => window.__leeway.store.get('games', gid)?.bgg?.status === 'done', id, { timeout: 20000 });
      g = (await games()).find((x) => x.id === id);
      assert(g.expansions.length === 3 && g.expansions.find((x) => x.bggId === 402).owned === true, 'Häkchen ging beim Abgleich verloren');
      assert(g.expansionsAt, 'Abgleich sollte die Liste als nachgeschlagen markieren');
      await bp.goto(BASE + '#/games');
      await bp.waitForSelector(`.game-card[data-id="${id}"]`);
      assert((await bp.textContent(`.game-card[data-id="${id}"]`)).includes('+ 1 Erweiterung'), 'Hinweis an der Karte fehlt');
      await bp.fill('[data-g="search"]', 'bonus-missionen');
      assert((await bp.locator('.game-card').count()) === 1, 'Suche findet vorhandene Erweiterung nicht');
      await bp.fill('[data-g="search"]', '');
    });

    await test('BoardGameGeek: unbekannter Titel und abgelehnter Schlüssel zeigen Hinweise', async () => {
      const g0 = await addGame({ title: 'Ganz unbekanntes Spiel' });
      await bp.goto(BASE + '#/games/' + g0.id);
      await bp.click('[data-g="bgg"]');
      await bp.waitForFunction(() => document.querySelector('[data-bgg-hint]')?.textContent.includes('nicht gefunden'), null, { timeout: 15000 });
      bggMode = 'auth';
      await bp.click('[data-g="bgg"]');
      await bp.waitForFunction(() => document.querySelector('[data-bgg-hint]')?.textContent.includes('abgelehnt'), null, { timeout: 15000 });
      bggMode = 'ok';
      bp.errors = bp.errors.filter((e) => !e.includes('401') && !e.includes('202'));
      assert(bp.errors.length === 0, 'Konsolenfehler: ' + bp.errors.join(' | '));
    });

    // Regalfoto: Bildserver von BoardGameGeek nachgebildet (eines mit CORS, eines ohne)
    const png = Buffer.from(await bp.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 300, height: 400 });
      const x = c.getContext('2d'); x.fillStyle = '#c8a66d'; x.fillRect(0, 0, 300, 400);
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const imgCalls = [];
    await bp.route('https://cf.geekdo-images.com/**', async (route) => {
      const url = route.request().url();
      imgCalls.push({ url, referer: route.request().headers().referer || '' });
      // „ohne-cors“: Bildserver erlaubt die Kopie nicht (anderer Ursprung freigegeben)
      const cors = { 'access-control-allow-origin': url.includes('mit-cors') ? '*' : 'https://anderer.example' };
      return route.fulfill({ status: 200, headers: { 'content-type': 'image/png', ...cors }, body: png });
    });
    const shelfAnswer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'regal', unlesbar: 1, spiele: [
      { titel: 'Die Crew', bgg_id: 284083, sicherheit: 'hoch', gelesen: 'DIE CREW · KOSMOS',
        erweiterungen_im_regal: [{ name: 'Die Crew – Bonus-Missionen', bgg_id: 402 }] },
      { titel: 'Kingdomino', verlag: 'Pegasus', spieler_min: 2, spieler_max: 4, alter_ab: 8, kategorie: 'familie', sicherheit: 'hoch',
        gelesen: 'KINGDOMINO', bild_url: 'https://cf.geekdo-images.com/mit-cors/pic1.png',
        erweiterungen_im_regal: [{ name: 'Queendomino' }],
        einsatz: { kurz: 'Reiche aus Dominos bauen.', varianten: [{ stufe: 'einstieg', text: 'Ohne Punkte.' }], barriere: { lesen: { stufe: 'gut' } } },
        politik: { eignung: 'nicht', begruendung: 'Legespiel ohne gesellschaftlichen Kern.' } },
      { titel: 'Azul', sicherheit: 'niedrig', gelesen: 'AZ…', bild_url: 'https://cf.geekdo-images.com/ohne-cors/pic2.png' },
      { titel: 'azul', sicherheit: 'niedrig' },
      { titel: 'Böses Bild', sicherheit: 'hoch', bild_url: 'http://example.org/x.png' },
    ] }) + '\n```';

    await test('Regalfoto: Knopf, Dialog mit Auftrag (Rücken lesen, Grundspiel statt Erweiterung)', async () => {
      await bp.goto(BASE + '#/games');
      await bp.waitForSelector('.page-actions [data-g="shelf"]');
      await bp.setInputFiles('.page-actions [data-g="shelf"]', { name: 'regal.png', mimeType: 'image/png', buffer: png });
      await bp.waitForSelector('dialog[open].sheet-shelf');
      assert((await bp.locator('dialog[open] .shelf-thumbs img').count()) === 1, 'Vorschau des Regalfotos fehlt');
      const prompt = await bp.textContent('dialog[open] .recog-prompt pre');
      assert(prompt.includes('"auftrag": "regal"') && prompt.includes('Grundspiel') && prompt.includes('erweiterungen_im_regal') && prompt.includes('bild_url'), 'Auftrag unvollständig');
      assert(!prompt.includes('zuschnitt'), 'Regalfoto braucht keinen Zuschnitt');
      // Ein Auftrag für alles: Einsatzkarte und politische Einordnung (ehrlich, mit Debriefing) kommen gleich mit
      assert(prompt.includes('"einsatz"') && prompt.includes('"politik"') && prompt.includes('debriefing') && prompt.includes('Nicht jedes Spiel taugt'), 'Regal-Auftrag holt nicht alles auf einmal');
      assert(prompt.includes('spielekompass-antwort.json'), 'Hinweis auf Antwort-Datei fehlt');
      assert(await bp.locator('dialog[open].sheet-shelf [data-r-file]').count() === 1, 'Knopf „Antwort-Datei wählen“ fehlt');
    });

    await test('Regalfoto: Antwort übernehmen → neue Grundspiele, keine Duplikate, Erweiterungen abgehakt, „bitte prüfen“', async () => {
      const before = (await games()).length;
      await bp.fill('dialog[open] [data-r-answer]', 'irgendwas');
      await bp.click('dialog[open] [data-r="apply"]');
      await bp.waitForSelector('.toast-danger');
      await bp.fill('dialog[open] [data-r-answer]', shelfAnswer);
      await bp.click('dialog[open] [data-r="apply"]');
      await bp.waitForSelector('dialog[open].sheet-shelf', { state: 'detached' });
      await bp.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('neu in der Kartei'));
      const toastText = await bp.textContent('.toast:last-child');
      assert(toastText.includes('3 Spiele neu') && toastText.includes('1 schon vorhanden') && toastText.includes('1 bitte prüfen') && toastText.includes('1 Rücken nicht lesbar'), 'Rückmeldung: ' + toastText);
      const all = await games();
      assert(all.length === before + 3, 'Anzahl neuer Spiele falsch: ' + (all.length - before));
      assert(all.filter((g) => g.title.toLowerCase() === 'azul').length === 1, 'Azul doppelt angelegt');
      assert(all.filter((g) => g.title === 'Die Crew').length === 1, 'Die Crew doppelt angelegt');
      const crew = await one('Die Crew');
      assert(crew.expansions.find((x) => x.bggId === 402)?.owned, 'Erweiterung am vorhandenen Grundspiel nicht abgehakt');
      const kd = await one('Kingdomino');
      assert(kd.shelf?.seen === 'KINGDOMINO' && kd.check === false && kd.recognition.status === 'done', 'Kingdomino falsch: ' + JSON.stringify(kd));
      assert(kd.expansions.some((x) => x.name === 'Queendomino' && x.owned), 'Queendomino nicht als vorhanden eingetragen');
      assert(kd.einsatz?.kurz === 'Reiche aus Dominos bauen.' && kd.politik?.eignung === 'nicht', 'Einsatzkarte/Einordnung aus dem Regal-Auftrag fehlen: ' + JSON.stringify([kd.einsatz, kd.politik]));
      const az = await one('Azul');
      assert(az.check === true, 'Unsicherer Treffer nicht als „bitte prüfen“ markiert');
      const bad = await one('Böses Bild');
      assert(!bad.coverUrl && !bad.cover, 'Fremde Bildadresse übernommen');
    });

    await test('Regalfoto: was fehlt → ein Auftrag „Alles ergänzen“ nur für die neuen Spiele, weiter mit den nächsten', async () => {
      // Die Crew war schon da (bleibt außen vor). Kingdomino ist vollständig. Offen: Azul (Einsatz, Politik) und „Böses Bild“ (alles).
      await bp.waitForSelector('dialog[open].sheet-batch', { timeout: 40000 });
      const prompt = await bp.textContent('dialog[open].sheet-batch .recog-prompt pre');
      const bad = await one('Böses Bild');
      const az = await one('Azul');
      assert(prompt.includes('"auftrag": "komplett"') && prompt.includes('Böses Bild') && prompt.includes('Azul'), 'Ergänzungs-Auftrag falsch: ' + prompt.slice(0, 400));
      assert(!prompt.includes('Kingdomino') && !prompt.includes('Die Crew'), 'Vollständige oder alte Spiele im Auftrag');
      assert(/Böses Bild“ – bitte: bild_url, einsatz, politik/.test(prompt) && /Azul“ – bitte: einsatz, politik/.test(prompt), 'Je Spiel nicht nur das Fehlende angefragt');
      assert((await bp.textContent('dialog[open].sheet-batch .hint')).includes('fehlt noch'), 'Hinweis auf Fehlendes fehlt');
      // Erste Runde: nur „Böses Bild“ (als Datei), Azul bleibt offen → das Fenster öffnet sich gleich wieder
      const answer = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'komplett', spiele: [
        { kennung: bad.id, bild_url: 'https://cf.geekdo-images.com/ohne-cors/boeses.png', einsatz: { kurz: 'Von Claude.' }, politik: { eignung: 'bedingt', begruendung: 'Nur mit Intervention.', debriefing: { erleben: [{ frage: 'Wann kippte es?', ziel: 'Erleben benennen' }] } } },
      ] });
      await bp.setInputFiles('dialog[open].sheet-batch [data-r-file]', { name: 'spielekompass-antwort.json', mimeType: 'application/json', buffer: Buffer.from(answer) });
      await bp.waitForFunction((id) => window.__leeway.store.get('games', id).coverUrl, bad.id, { timeout: 10000 });
      const after = await one('Böses Bild');
      assert(after.coverUrl.includes('boeses.png') && after.bggImage.includes('boeses.png'), 'Cover aus dem Ergänzungs-Auftrag nicht übernommen');
      assert(after.einsatz.kurz === 'Von Claude.' && after.politik.eignung === 'bedingt' && after.politik.debriefing.erleben[0].frage === 'Wann kippte es?', 'Einsatz/Politik nicht übernommen');
      await bp.waitForFunction(() => document.querySelector('dialog[open].sheet-batch .recog-prompt pre')?.textContent.includes('Azul') && !document.querySelector('dialog[open].sheet-batch .recog-prompt pre').textContent.includes('Böses Bild'), null, { timeout: 5000 });
      assert((await bp.textContent('dialog[open].sheet-batch .hint')).includes('Weiter geht'), 'Nächste Runde nicht angekündigt');
      await bp.click('dialog[open].sheet-batch [data-close]');
      await bp.waitForSelector('dialog[open].sheet-batch', { state: 'detached' });
      assert(!(await one('Azul')).einsatz, 'Azul ohne Antwort verändert');
      assert((await bp.evaluate(() => import('./js/components/game-ui.js').then((ui) => ui.shelfSummary({ added: [1, 2], known: [], noCover: ['x'], incomplete: ['y'] })))).includes('1 noch ohne Cover'), 'Rückmeldung nennt fehlende Cover nicht');
    });

    await test('Regalfoto: Titelbild von BoardGameGeek (Kopie auf dem Gerät, sonst direkt angezeigt, ohne Referrer)', async () => {
      await bp.waitForFunction(() => {
        const gs = window.__leeway.store.state.collections.games;
        return gs.find((g) => g.title === 'Kingdomino')?.cover && gs.find((g) => g.title === 'Azul')?.coverUrl;
      }, null, { timeout: 10000 });
      const kd = await one('Kingdomino');
      assert(kd.cover === true && !kd.coverUrl, 'Titelbild mit CORS nicht als Kopie gespeichert');
      const az = await one('Azul');
      assert(!az.cover && az.coverUrl.includes('ohne-cors'), 'Titelbild ohne CORS nicht als Adresse gemerkt');
      assert(imgCalls.every((c) => !c.referer), 'Referrer an den Bildserver gesendet');
      await bp.goto(BASE + '#/games/' + az.id);
      await bp.waitForSelector('.cover-large.has-image img[referrerpolicy="no-referrer"]');
    });

    await test('Regalfoto: „Bitte prüfen“ in Karte, Filter und Detail; „Passt“ nimmt es weg', async () => {
      const az = await one('Azul');
      await bp.waitForSelector('[data-check-hint]');
      assert((await bp.textContent('[data-check-hint]')).includes('AZ…'), 'Gelesener Text fehlt im Hinweis');
      assert((await bp.locator('.recog-hint:not(.check-hint)').filter({ hasText: 'unsicher' }).count()) === 0, 'Doppelter Unsicher-Hinweis');
      await bp.goto(BASE + '#/games');
      await bp.waitForSelector('[data-kind="labels"][data-id="pruefen"]');
      await bp.click('[data-kind="labels"][data-id="pruefen"]');
      assert((await bp.locator('.game-card').count()) === 1, 'Filter „Bitte prüfen“ falsch');
      assert((await bp.textContent('.game-card')).includes('bitte prüfen'), 'Karte ohne Hinweis');
      await bp.click('[data-g="reset"]');
      await bp.goto(BASE + '#/games/' + az.id);
      await bp.click('[data-g="check-ok"]');
      await bp.waitForFunction((id) => window.__leeway.store.get('games', id).check === false, az.id);
      await bp.waitForSelector('[data-check-hint]', { state: 'detached' });
    });

    await test('Regalfoto: Antwort übernehmen ohne Dialog (aus der Zwischenablage) und BGG ersetzt Erweiterung durch Grundspiel', async () => {
      const n0 = (await games()).length;
      const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'regal', spiele: [
        { titel: 'Kingdomino', bgg_id: 204583, sicherheit: 'hoch' },
        { titel: 'Die Crew – Bonus-Missionen', sicherheit: 'mittel', bgg_id: 402 },
      ] }) + '\n```';
      const r = await bp.evaluate(async (a) => {
        const ui = await import('./js/components/game-ui.js');
        const res = await ui.applyShelf(window.__leeway.store, a);
        return { added: res.added.map((g) => g.title), known: res.known.map((g) => g.title) };
      }, answer);
      assert(r.known.join() === 'Kingdomino' && r.added.join() === 'Die Crew – Bonus-Missionen', 'Zuordnung: ' + JSON.stringify(r));
      // BGG meldet: 402 ist eine Erweiterung von 284083 (Die Crew, schon in der Kartei) → Eintrag verschwindet, Häkchen dort
      await bp.waitForFunction((n) => window.__leeway.store.state.collections.games.length === n, n0, { timeout: 20000 });
      const crew = await one('Die Crew');
      assert(crew.expansions.find((x) => x.bggId === 402)?.owned, 'Erweiterung nicht am Grundspiel abgehakt');
      // Erwartet: Der nachgebildete Bildserver ohne Freigabe blockiert die Kopie (danach wird das Bild direkt gezeigt).
      bp.errors = bp.errors.filter((e) => !e.includes('Failed to load resource') && !e.includes('ohne-cors'));
      assert(bp.errors.length === 0, 'Konsolenfehler: ' + bp.errors.join(' | '));
    });
    await bc.close();
  }


  await test('Keine Konsolenfehler im gesamten Ablauf', async () => {
    const relevant = page.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
    assert(relevant.length === 0, relevant.join(' | '));
  });
  await ctx.close();

  // ---- Darstellung auf verschiedenen Geräten ----
  await test('iPhone: untere Leiste sichtbar, Seitenleiste verborgen, kein seitliches Scrollen', async () => {
    const { ctx: c, page: p } = await newPage(browser, { ...devices['iPhone 13'], locale: 'de-DE' });
    assert(await p.isVisible('#tabbar'), 'Tabbar fehlt');
    assert(!(await p.isVisible('.sidebar')), 'Sidebar sichtbar');
    await p.click('[data-g="sample"]');
    for (const r of ['games', 'settings', 'impressum', 'datenschutz']) {
      await p.goto(BASE + '#/' + r);
      await p.waitForTimeout(150);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `Seitliches Scrollen auf ${r}: ${overflow}px`);
    }
    await p.click('[data-more]');
    await p.click('dialog[open] .more-legal a[href="#/impressum"]');
    await p.waitForSelector('.view-impressum .legal-text');
    const small = await p.evaluate(() => [...document.querySelectorAll('.tab')]
      .map((e) => e.getBoundingClientRect().height).filter((h) => h > 0 && h < 44));
    assert(!small.length, 'Tabs kleiner als 44 px');
    await c.close();
  });

  await test('iPad hochkant: Symbolleiste; iPad quer: volle Seitenleiste', async () => {
    const { ctx: c, page: p } = await newPage(browser, { viewport: { width: 820, height: 1180 } });
    assert(await p.isVisible('.sidebar') && !(await p.isVisible('.brand-full')), 'Symbolleiste falsch');
    await p.setViewportSize({ width: 1180, height: 820 });
    assert(await p.isVisible('.brand-full'), 'Volle Seitenleiste fehlt');
    assert(!(await p.isVisible('#tabbar')), 'Tabbar sollte verborgen sein');
    await c.close();
  });

  await test('Verleih-Link: Momentaufnahme ohne private Angaben, Gast filtert und fragt an, Anfrage wird zum Verleih', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.replace(/\/$/, '') });
    await p.evaluate(async () => {
      const s = window.__leeway.store;
      await s.create('games', { title: 'Pandemie', playersMin: 2, playersMax: 4, durationMin: 45, ageMin: 8, category: 'kenner', mechanics: ['kooperativ'], competences: ['zusammenarbeit'], notes: 'NOTIZ-GEHEIM', labels: ['favorit'], recognition: { status: 'done' },
        description: 'Gemeinsam gegen vier Seuchen. BESCHREIBUNG-OK', pedagogy: 'Gut für Absprachen im Team. PAEDAGOGIK-OK', publisher: 'Z-Man', weight: 2.4,
        videoUrl: 'https://www.youtube.com/watch?v=abc', videoChannel: 'Brettspiel-Kanal', expansions: [{ name: 'Auf Messers Schneide', owned: true }, { name: 'NICHT-DA', owned: false }],
        bggId: 30549, bggUrl: 'https://boardgamegeek.com/boardgame/30549', sources: ['https://boardgamegeek.com/boardgame/30549', 'https://www.spielbox.de/pandemie', 'javascript:alert(1)'] });
      const d = await s.create('games', { title: 'Dixit', playersMin: 3, playersMax: 8, durationMin: 30, ageMin: 8, category: 'familie', competences: ['kreativitaet'], recognition: { status: 'done' } });
      await s.update('games', d.id, { loan: { personId: 'x', name: 'NAME-GEHEIM', since: '2026-11-01', until: '2099-12-24', remindDays: 0 } });
      await s.create('games', { title: 'Beispiel', sample: true });
    });
    // Auffindbar: Knopf oben in der Kartei und Eintrag in den Einstellungen springen zum Verleih-Link.
    // Seit 1.12.0 stehen Verbindungen und Verleih-Link in den Einstellungen, nicht mehr unten in der Kartei.
    assert((await p.locator('.view-games [data-api], .view-games .kartei-panel').count()) === 0, 'Verbindungen stehen noch in der Kartei');
    await p.click('.page-head [data-g="verleih-goto"]');
    await p.waitForFunction(() => location.hash === '#/settings' && document.activeElement?.id === 'verleih-titel');
    assert(await p.isVisible('#verbindung-verleih.is-flash'), 'Verleih-Link wird nicht hervorgehoben');
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.click('[data-s="verleih"]');
    await p.waitForFunction(() => document.activeElement?.id === 'verleih-titel');
    // Kurzer Link: einmal GitHub verbinden (Schlüssel prüfen, Repo finden), dann verschlüsselt hochladen.
    const gh = await mockGithub(c);
    assert(await p.isDisabled('[data-g-form="verleih"] [type="submit"]'), 'Ohne GitHub sollte „Kurzen Link erstellen“ gesperrt sein');
    await p.fill('#github-token', 'falsch');
    await p.click('[data-g-form="github"] [type="submit"]');
    await p.waitForSelector('.toast-danger');
    const token = 'github_pat_' + 'A1b2'.repeat(10);
    await p.fill('#github-token', token);
    await p.click('[data-g-form="github"] [type="submit"]');
    await p.waitForSelector('#verbindung-verleih .api-state:has-text("test/spielekompass")');
    // Alte Einstellung aus 1.11.0 („Kurzer Link ohne Beschreibungen“) darf den kurzen Link nicht mehr kürzen.
    await p.evaluate(() => localStorage.setItem('leeway-spielekompass-verleih', JSON.stringify({ kurz: true })));
    await p.fill('#verleih-titel', 'Spiele von Anna');
    await p.fill('#verleih-kontakt', '0171 1234567');
    await p.click('[data-g-form="verleih"] [type="submit"]');
    await p.waitForSelector('[data-verleih-link]');
    const url = await p.inputValue('[data-verleih-link]');
    assert(/\/leihen\.html#k\.[\w-]+\.[\w-]+\.[\w-]+$/.test(url) && url.length < 200, 'Kein kurzer Link: ' + url);
    assert(gh.commits.length === 1 && gh.commits[0].paths.length === 1 && /^verleih\/[\w-]+\.txt$/.test(gh.commits[0].paths[0]), 'Upload falsch: ' + JSON.stringify(gh.commits));
    const stored = [...gh.files.values()][0];
    assert(stored.startsWith('SK1.') && !/GEHEIM|Pandemie|Anna|0171/.test(stored), 'Datei bei GitHub ist nicht verschlüsselt');
    assert(!url.includes(token) && gh.auth.every((a) => a === 'Bearer ' + token), 'Schlüssel falsch verwendet');
    await p.waitForSelector('[data-live]:has-text("Für Gäste bereit")', { timeout: 15000 });
    const backup = await p.evaluate(() => JSON.stringify(window.__leeway.store.exportData()));
    assert(!backup.includes('github_pat_'), 'GitHub-Schlüssel steht in der Sicherung');
    // Aktualisieren: gleicher Link, Datei wird überschrieben (mit sha).
    await p.click('[data-g-form="verleih"] [type="submit"]');
    for (let i = 0; i < 50 && gh.commits.length < 2; i++) await p.waitForTimeout(100);
    assert(gh.commits.length === 2 && gh.commits[1].paths[0] === gh.commits[0].paths[0], 'Aktualisieren überschreibt nicht dieselbe Datei');
    await p.waitForSelector('[data-verleih-link]');
    assert((await p.inputValue('[data-verleih-link]')) === url, 'Link hat sich beim Aktualisieren geändert');

    // Website liefert noch einen alten Stand aus: Gäste dürfen ihn nicht sehen, sie lesen zuerst aus dem GitHub-Repo.
    const [, linkId, linkKey] = /#k\.([\w-]+)\.([\w-]+)\./.exec(url);
    const stale = await p.evaluate(async (key) => (await import('./js/components/verleih-github.js')).seal({ v: 1, t: 'ALT-STAND', g: [['abc', 'Altes Spiel']] }, key), linkKey);
    fs.writeFileSync(path.join(__dirname, '..', 'verleih', linkId + '.txt'), stale);
    // Spiele ohne Beschreibung: Sammel-Auftrag an Claude füllt nur leere Felder.
    assert((await p.textContent('[data-verleih-notext]')).includes('1 Spiel hat'), 'Hinweis auf fehlende Beschreibung fehlt');
    const ids = await p.evaluate(() => Object.fromEntries(window.__leeway.store.list('games').map((x) => [x.title, x.id])));
    await p.click('[data-g="verleih-texte"]');
    await p.waitForSelector('dialog[open] [data-r-answer]');
    assert((await p.textContent('dialog[open] .recog-prompt pre')).includes('Dixit') && !(await p.textContent('dialog[open] .recog-prompt pre')).includes('Pandemie'), 'Auftrag enthält falsche Spiele');
    await p.fill('dialog[open] [data-r-answer]', '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'texte', spiele: [
      { kennung: ids.Dixit, beschreibung: 'Bilder deuten und raten. DIXIT-TEXT', paedagogik: 'Fördert Fantasie.' },
      { kennung: ids.Pandemie, beschreibung: 'ÜBERSCHREIBT-NICHT' }] }) + '\n```');
    await p.click('dialog[open] [data-r="apply"]');
    await p.waitForFunction(() => window.__leeway.store.list('games').some((x) => x.title === 'Dixit' && x.description));
    const texts = await p.evaluate(() => window.__leeway.store.list('games').map((x) => x.title + ':' + (x.description || '') + '|' + (x.pedagogy || '')).join(' / '));
    assert(texts.includes('DIXIT-TEXT') && texts.includes('Fördert Fantasie') && !texts.includes('ÜBERSCHREIBT-NICHT'), 'Beschreibungen falsch übernommen: ' + texts);
    await p.waitForSelector('[data-verleih-notext]', { state: 'detached' });
    await p.click('[data-g-form="verleih"] [type="submit"]');
    for (let i = 0; i < 50 && gh.commits.length < 3; i++) await p.waitForTimeout(100);
    fs.writeFileSync(path.join(__dirname, '..', 'verleih', linkId + '.txt'), stale);

    const g = await c.newPage();
    const errs = [];
    g.on('pageerror', (e) => errs.push(e.message));
    await g.goto(url);
    await g.waitForSelector('.guest-card');
    const html = await g.content();
    assert(!/GEHEIM|favorit|Beispiel/.test(html), 'Gast sieht private Angaben oder Beispielspiele');
    assert((await g.textContent('h1')) === 'Spiele von Anna', 'Überschrift fehlt');
    assert((await g.locator('.guest-card').count()) === 2, 'Anzahl Spiele falsch');
    assert((await g.textContent('.guest-card:has-text("Dixit")')).includes('verliehen bis'), 'Verliehen-Status fehlt');
    assert((await g.textContent('.guest-card:has-text("Pandemie") .guest-teaser')).includes('Gemeinsam gegen vier Seuchen'), 'Karte zeigt nicht, worum es geht');
    assert((await g.textContent('.guest-card:has-text("Dixit") .guest-teaser')).includes('DIXIT-TEXT'), 'Ergänzte Beschreibung kommt nicht bei Gästen an');
    assert(!html.includes('ALT-STAND') && gh.raw.length >= 1 && (await g.textContent('.guest-foot')).includes('GitHub'), 'Gast sieht den alten Stand der Website');
    // Blättern in der Detailansicht, ohne zu schließen: Pfeil und Wischen
    await g.click('.guest-card >> nth=0');
    const first = await g.textContent('dialog[open] .sheet-head h2');
    assert((await g.textContent('dialog[open] [data-pager-pos]')) === '1 von 2', 'Position fehlt');
    await g.click('dialog[open] [data-pager="next"]');
    const second = await g.textContent('dialog[open] .sheet-head h2');
    assert(second !== first && (await g.textContent('dialog[open] [data-pager-pos]')) === '2 von 2', 'Blättern geht nicht');
    await g.keyboard.press('ArrowRight');
    assert((await g.textContent('dialog[open] .sheet-head h2')) === first, 'Pfeiltaste blättert nicht (rundherum)');
    await g.click('dialog[open] [data-close]');
    // Filter ist eingeklappt, Suche bleibt sichtbar.
    assert(!(await g.isVisible('[data-t="frei"]')) && await g.isVisible('[data-search]'), 'Filter sollte eingeklappt sein');
    await g.click('[data-fold]');
    await g.click('[data-t="frei"]');
    assert((await g.textContent('[data-fold]')).includes('1 aktiv'), 'Zahl der aktiven Filter fehlt');
    await g.click('[data-fold]');
    assert(!(await g.isVisible('[data-t="frei"]')), 'Filter lässt sich nicht einklappen');
    assert((await g.locator('.guest-card').count()) === 1, 'Filter „Nur freie Spiele“ wirkt nicht');
    await g.click('.guest-card:has-text("Pandemie")');
    // Volle Info in der Detailansicht der Gäste
    const det = await g.textContent('dialog[open]');
    for (const t of ['Worum geht es?', 'BESCHREIBUNG-OK', 'Pädagogisch', 'PAEDAGOGIK-OK', 'Z-Man', '2,4 von 5', 'Auf Messers Schneide', 'Brettspiel-Kanal']) assert(det.includes(t), 'Detail ohne ' + t);
    assert(!det.includes('NICHT-DA'), 'Nicht vorhandene Erweiterung angezeigt');
    assert((await g.getAttribute('dialog[open] [data-guest-video]', 'href')) === 'https://www.youtube.com/watch?v=abc', 'Erklärvideo fehlt');
    assert((await g.getAttribute('dialog[open] [data-guest-video-search]', 'href')).startsWith('https://www.youtube.com/results?'), 'Videosuche fehlt');
    const quellen = await g.$$eval('dialog[open] [data-guest-sources] a', (as) => as.map((a) => a.getAttribute('href')));
    assert(quellen.length === 2 && quellen.includes('https://www.spielbox.de/pandemie') && quellen.includes('https://boardgamegeek.com/boardgame/30549'), 'Quellen falsch: ' + quellen);
    assert(!/Meine Labels|Gespielt|Heute gespielt/.test(det), 'Labels oder Spielprotokoll sichtbar');
    await g.click('[data-ask]');
    await g.fill('dialog[open] [name="name"]', 'Ben Gast');
    await g.fill('dialog[open] [name="von"]', '2099-01-05');
    await g.fill('dialog[open] [name="bis"]', '2099-01-12');
    await g.fill('dialog[open] [name="nachricht"]', 'Für die Jugendgruppe');
    await g.click('dialog[open] [type="submit"]');
    await g.waitForSelector('.sheet-send');
    const text = await g.evaluate(() => window.__leihen.lastText);
    assert(text.includes('„Pandemie“') && text.includes('Ben Gast') && text.includes('#/anfrage/'), 'Nachricht unvollständig: ' + text);
    const wa = await g.getAttribute('[data-send="whatsapp"]', 'href');
    assert(wa.startsWith('https://wa.me/491711234567?text='), 'WhatsApp-Link falsch: ' + wa);
    assert(errs.length === 0, errs.join(' | '));

    // Weg 1: Anfrage-Link antippen
    await p.goto(text.match(/http\S+#\/anfrage\/\S+/)[0]);
    await p.waitForSelector('.sheet-anfrage');
    assert((await p.textContent('.sheet-anfrage')).includes('Ben Gast'), 'Anfrage zeigt den Namen nicht');
    await p.click('[data-anfrage-ok]');
    await p.waitForFunction(() => window.__leeway.store.list('games').some((x) => x.title === 'Pandemie' && x.loan));
    const loan = await p.evaluate(() => window.__leeway.store.list('games').find((x) => x.title === 'Pandemie').loan);
    assert(loan.name === 'Ben Gast' && loan.since === '2099-01-05' && loan.until === '2099-01-12' && loan.remindDays === 8, 'Verleih falsch: ' + JSON.stringify(loan));
    assert(await p.evaluate(() => window.__leeway.store.list('people').some((x) => x.name === 'Ben Gast')), 'Person nicht angelegt');
    assert(p.url().endsWith('#/games'), 'Nach der Anfrage nicht in der Kartei: ' + p.url());

    // Ausleihliste: oben in der Kartei und in den Einstellungen
    await p.click('.page-head [data-g="loan-list"]');
    await p.waitForSelector('dialog.sheet-loanlist[open]');
    let list = await p.textContent('dialog.sheet-loanlist');
    assert(list.includes('2 Spiele sind gerade verliehen') && list.includes('NAME-GEHEIM') && list.includes('Ben Gast') && list.includes('zurück bis'), 'Ausleihliste unvollständig: ' + list);
    assert((await p.locator('dialog.sheet-loanlist .loan-row').first().textContent()).includes('Dixit'), 'Am längsten verliehenes Spiel nicht zuerst');
    await p.click('dialog.sheet-loanlist .loan-row:has-text("Pandemie") [data-loan-back]');
    await p.click('dialog.sheet-return[open] [data-ret-save]');
    await p.waitForFunction(() => document.querySelector('dialog.sheet-loanlist')?.textContent.includes('1 Spiel ist gerade verliehen'));
    list = await p.textContent('dialog.sheet-loanlist');
    assert(list.includes('1 Spiel ist gerade verliehen'), 'Zähler nach Rückgabe falsch: ' + list);
    await p.click('dialog.sheet-loanlist .loan-row:has-text("Dixit") [data-loan-open]');
    await p.waitForFunction(() => /#\/games\/./.test(location.hash) && !document.querySelector('dialog.sheet-loanlist[open]'));
    await p.goto(BASE + '#/settings');
    assert((await p.textContent('[data-s="loan-list"]')).includes('(1)'), 'Ausleihliste fehlt in den Einstellungen');
    await p.click('[data-s="loan-list"]');
    await p.waitForSelector('dialog.sheet-loanlist[open] .loan-row.is-past');
    await p.click('dialog.sheet-loanlist [data-close]');
    // Pandemie wieder verliehen für Weg 2 (Anfrage übernehmen steht in den Einstellungen)
    await p.goto(BASE + '#/settings');
    await p.evaluate(() => { const s = window.__leeway.store; const x = s.list('games').find((y) => y.title === 'Pandemie'); return s.update('games', x.id, { loan: { personId: 'y', name: 'Ben Gast', since: '2099-01-05' } }); });

    // Weg 2: Nachricht kopieren und „Anfrage übernehmen“
    await p.evaluate((t) => navigator.clipboard.writeText(t), text);
    await p.click('[data-g="anfrage-paste"]');
    await p.waitForSelector('.sheet-anfrage .due-warn');
    await p.click('dialog[open] [data-close]');
    // Weg 3: von Hand einfügen, fremder Text wird abgewiesen
    await p.click('.anfrage-more summary').catch(() => {});
    await p.fill('#anfrage-text', 'Hallo, nur eine normale Nachricht');
    await p.click('[data-g-form="anfrage"] [type="submit"]');
    assert((await p.locator('dialog.sheet-anfrage[open]').count()) === 0, 'Fremder Text sollte keine Anfrage öffnen');
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Ausleihkorb: Gast merkt Spiele, prüft den Korb und fragt gesammelt an; Besitzer nimmt einzeln an', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.replace(/\/$/, '') });
    const url = await p.evaluate(async () => {
      const s = window.__leeway.store;
      for (const t of ['Azul', 'Carcassonne', 'Dixit']) await s.create('games', { title: t, playersMin: 2, playersMax: 4, recognition: { status: 'done' } });
      const m = await import('./js/components/verleih.js');
      return (await m.buildShareLink(s, { titel: 'Korb-Test' })).url;
    });
    const g = await c.newPage();
    await g.goto(url);
    await g.waitForSelector('.guest-card');
    assert((await g.locator('.korb-bar').count()) === 0, 'Leerer Korb sollte keine Leiste zeigen');
    await g.click('.guest-card-wrap:has-text("Azul") [data-korb]');
    await g.click('.guest-card-wrap:has-text("Dixit") [data-korb]');
    await g.waitForSelector('.korb-bar:has-text("2 Spiele")');
    assert((await g.getAttribute('.guest-card-wrap:has-text("Azul") [data-korb]', 'aria-pressed')) === 'true', 'Merken nicht sichtbar');
    // Merken in der Detailansicht
    await g.click('.guest-card:has-text("Carcassonne")');
    await g.click('dialog[open] [data-detail-korb] [data-korb]');
    await g.waitForSelector('dialog[open] [data-detail-korb] [aria-pressed="true"]');
    await g.click('dialog[open] [data-close]');
    await g.waitForSelector('.korb-bar:has-text("3 Spiele")');
    // Der Korb bleibt beim Neuladen erhalten.
    await g.reload();
    await g.waitForSelector('.korb-bar:has-text("3 Spiele")');
    // Korb prüfen, eines herausnehmen, gesammelt anfragen
    await g.click('[data-korb-open]');
    await g.waitForSelector('dialog.sheet-korb[open] .korb-item');
    assert((await g.locator('dialog.sheet-korb .korb-item').count()) === 3, 'Korb zeigt nicht alle Spiele');
    await g.click('dialog.sheet-korb .korb-item:has-text("Carcassonne") [data-korb-remove]');
    await g.waitForFunction(() => document.querySelectorAll('dialog.sheet-korb .korb-item').length === 2);
    assert((await g.textContent('dialog.sheet-korb [data-korb-ask]')).includes('2 Spiele anfragen'), 'Knopf nennt die Zahl nicht');
    await g.click('dialog.sheet-korb [data-korb-ask]');
    await g.fill('dialog[open] [name="name"]', 'Clara Korb');
    await g.fill('dialog[open] [name="von"]', '2099-02-01');
    await g.fill('dialog[open] [name="bis"]', '2099-02-10');
    await g.click('dialog[open] [type="submit"]');
    await g.waitForSelector('.sheet-send');
    const text = await g.evaluate(() => window.__leihen.lastText);
    assert(text.includes('diese 2 Spiele') && text.includes('• Azul') && text.includes('• Dixit') && !text.includes('Carcassonne'), 'Nachricht falsch: ' + text);
    await g.click('.sheet-send [data-send="copy"]');
    await g.waitForFunction(() => !document.querySelector('.korb-bar'));
    assert((await g.evaluate(() => window.__leihen.korb.length)) === 0, 'Korb nach dem Verschicken nicht geleert');

    // Besitzer: gesammelte Anfrage, ein Spiel abwählen
    await p.goto(text.match(/http\S+#\/anfrage\/\S+/)[0]);
    await p.waitForSelector('.sheet-anfrage [data-anfrage-item]');
    assert((await p.locator('.sheet-anfrage [data-anfrage-item]').count()) === 2, 'Nicht beide Spiele in der Anfrage');
    assert((await p.textContent('.sheet-anfrage [data-anfrage-ok]')).includes('2 Spiele verleihen'), 'Knopf falsch');
    await p.click('.sheet-anfrage .anfrage-item:has-text("Dixit") input');
    assert((await p.textContent('.sheet-anfrage [data-anfrage-ok]')).includes('1 Spiel verleihen'), 'Abwählen wirkt nicht');
    await p.click('.sheet-anfrage [data-anfrage-ok]');
    await p.waitForFunction(() => window.__leeway.store.list('games').some((x) => x.title === 'Azul' && x.loan));
    const loans = await p.evaluate(() => window.__leeway.store.list('games').map((x) => [x.title, x.loan?.name || '', x.loan?.until || '']));
    assert(JSON.stringify(loans.find((x) => x[0] === 'Azul')) === JSON.stringify(['Azul', 'Clara Korb', '2099-02-10']), 'Azul nicht verliehen: ' + JSON.stringify(loans));
    assert(!loans.find((x) => x[0] === 'Dixit')[1], 'Abgewähltes Spiel wurde verliehen');
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Verleih-Link mit Bildern: BGG- und Web-Bilder im Link, fehlende werden gesammelt geholt, unsichere Adressen abgewiesen', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
    const bggCalls = [];
    await c.route('https://boardgamegeek.com/xmlapi2/**', async (route) => {
      const url = new URL(route.request().url());
      bggCalls.push(url.pathname + url.search);
      const ids = (url.searchParams.get('id') || '').split(',');
      const body = `<?xml version="1.0" encoding="utf-8"?><items>${ids.map((id) => `<item type="boardgame" id="${id}">
        <thumbnail>https://cf.geekdo-images.com/abc${id}__thumb/img/sig=/fit-in/200x150/filters:strip_icc()/pic${id}.jpg</thumbnail>
        <image>https://cf.geekdo-images.com/abc${id}__original/img/sig=/0x0/filters:format(jpeg)/pic${id}.jpg</image></item>`).join('')}</items>`;
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization', 'content-type': 'text/xml' }, body });
    });
    const imgs = [];
    const imgHead = { 'content-type': 'image/png', 'access-control-allow-origin': '*' };
    await c.route('https://cf.geekdo-images.com/**', (route) => { imgs.push(route.request().url()); return route.fulfill({ status: 200, headers: imgHead, body: png }); });
    await c.route('https://verlag.example/**', (route) => { imgs.push(route.request().url()); return route.fulfill({ status: 200, headers: imgHead, body: png }); });
    // Bildserver liefert nicht (z. B. Bild gelöscht oder Kopieren nicht erlaubt): Cover fehlt bei Gästen, der Rest klappt.
    await c.route('https://gesperrt.example/**', (route) => route.fulfill({ status: 404, body: 'weg' }));
    await p.evaluate(async () => {
      localStorage.setItem('leeway-spielekompass-bgg', 'testtoken1234567890abcd');
      const s = window.__leeway.store;
      await s.create('games', { title: 'Mit Bild', bggId: 11, bggImage: 'https://cf.geekdo-images.com/vorhanden__thumb/img/x=/fit-in/200x150/pic1.jpg', recognition: { status: 'done' } });
      await s.create('games', { title: 'Ohne Bild', bggId: 22, recognition: { status: 'done' } });
      await s.create('games', { title: 'Verlagsbild', bggImage: 'https://verlag.example/azul.jpg', recognition: { status: 'done' } });
      await s.create('games', { title: 'Unsicher', bggImage: 'http://unsicher.example/a.jpg', recognition: { status: 'done' } });
      await s.create('games', { title: 'Gesperrt', bggImage: 'https://gesperrt.example/b.jpg', recognition: { status: 'done' } });
      // Eigenes Foto (ohne Web-Adresse) wird nie hochgeladen.
      await s.create('games', { title: 'Eigenes Foto', cover: true, coverAt: '2026-01-01', recognition: { status: 'done' } });
    });
    const gh = await mockGithub(c);
    await p.evaluate(() => localStorage.setItem('leeway-spielekompass-github', JSON.stringify({ token: 'github_pat_test', repo: 'test/spielekompass', branch: 'main' })));
    await p.goto(BASE + '#/settings');
    await p.reload();
    await p.click('[data-g-form="verleih"] [type="submit"]');
    await p.waitForSelector('[data-verleih-link]');
    const url = await p.inputValue('[data-verleih-link]');
    assert(bggCalls.length === 1 && bggCalls[0].includes('id=22'), 'Nur das fehlende Bild sollte geholt werden: ' + bggCalls.join(' | '));
    const stored = await p.evaluate(() => window.__leeway.store.list('games').find((g) => g.title === 'Ohne Bild').bggImage);
    assert(stored.includes('__thumb'), 'Vorschaubild nicht gemerkt: ' + stored);
    // Cover: drei Bilder verkleinert und verschlüsselt im selben Commit wie die Kartei, gesperrtes und eigenes Foto nicht.
    const covers = gh.commits[0].paths.filter((x) => /^verleih\/[\w-]+\/[\w-]{16}\.txt$/.test(x));
    assert(gh.commits.length === 1 && covers.length === 3, 'Cover falsch hochgeladen: ' + JSON.stringify(gh.commits));
    assert(covers.every((x) => gh.files.get(x).startsWith('SK1B.')), 'Cover nicht verschlüsselt');
    // Was der Browser nicht holen konnte, geht als verschlüsselter Auftrag an die GitHub-Action (nur das gesperrte Bild).
    const auftragPath = gh.commits[0].paths.find((x) => x.endsWith('/auftrag.txt'));
    assert(auftragPath && gh.files.get(auftragPath).startsWith('SK1.') && !gh.files.get(auftragPath).includes('gesperrt'), 'Auftrag fehlt oder ist lesbar');
    const linkKey = /#k\.[\w-]+\.([\w-]+)\./.exec(url)[1];
    const auftrag = await p.evaluate(async ([t, k]) => (await import('./js/components/verleih-github.js')).unseal(t, k), [gh.files.get(auftragPath), linkKey]);
    assert(auftrag.jobs.length === 1 && auftrag.jobs[0].url === 'https://gesperrt.example/b.jpg', 'Auftrag falsch: ' + JSON.stringify(auftrag));
    await p.waitForSelector('[data-cover-state]:has-text("GitHub holt gerade 1 Cover")');
    // Noch einmal aktualisieren: vorhandene Cover werden nicht erneut hochgeladen.
    await p.click('[data-g-form="verleih"] [type="submit"]');
    for (let i = 0; i < 50 && gh.commits.length < 2; i++) await p.waitForTimeout(100);
    assert(gh.commits.length === 2 && !gh.commits[1].paths.some((x) => /\/[\w-]{16}\.txt$/.test(x)), 'Cover doppelt hochgeladen: ' + JSON.stringify(gh.commits[1]));
    await p.waitForSelector('[data-verleih-link]');
    // Die Action meldet: Geheimnis fehlt → Anleitung zum Einrichten erscheint.
    const statusPath = auftragPath.replace('auftrag.txt', 'status.json');
    gh.files.set(statusPath, JSON.stringify({ stand: 'kein-schluessel', at: '2999-01-01T00:00:00Z' }));
    await p.reload();
    await p.waitForSelector('[data-cover-state] .cover-setup[open]');
    assert((await p.textContent('[data-cover-state]')).includes('VERLEIH_SCHLUESSEL'), 'Anleitung für das Geheimnis fehlt');
    gh.files.set(statusPath, JSON.stringify({ stand: 'fertig', fertig: 3, alle: 4, fehlt: 1, at: '2999-01-01T00:00:00Z' }));
    await p.reload();
    // Zählt Spiele, nicht Aufträge: 6 Spiele, 2 ohne Bild aus dem Web (unsichere Adresse, eigenes Foto), 1 Bild nicht ladbar.
    await p.waitForSelector('[data-cover-state]:has-text("Cover für 3 von 6 Spielen bereit")');
    const ohne = await p.textContent('[data-cover-ohne]');
    assert(ohne.includes('„Eigenes Foto“ (nur eigenes Foto') && ohne.includes('„Unsicher“ (noch kein Bild aus dem Web)'), 'Spiele ohne Cover nicht genannt: ' + ohne);

    imgs.length = 0;
    const g = await c.newPage();
    await g.goto(url);
    await g.waitForSelector('.guest-card');
    await g.waitForFunction(() => document.querySelectorAll('.guest-card .cover.has-image').length === 3);
    const srcs = await g.$$eval('.guest-card img', (els) => els.map((e) => e.getAttribute('src')));
    assert(srcs.length === 3 && srcs.every((x) => x.startsWith('blob:')), 'Cover kommen nicht aus dem Repo: ' + srcs.join(' | '));
    assert(imgs.length === 0, 'Gast lädt Bilder von fremden Seiten: ' + imgs.join(' | '));
    const foot = await g.textContent('.guest-foot');
    assert(foot.includes('verschlüsselt') && foot.includes('GitHub') && foot.includes('An BoardGameGeek, Verlage oder andere Seiten geht beim Ansehen nichts') && foot.includes('YouTube'), 'Datenschutz-Hinweis unvollständig: ' + foot);
    // Detailansicht zeigt das Cover ebenfalls aus dem Repo.
    await g.click('.guest-card:has-text("Mit Bild")');
    await g.waitForFunction(() => document.querySelector('dialog[open] .cover.has-image img')?.src.startsWith('blob:'));
    // Manipulierte Bildangaben im Link führen nicht zu fremden Servern.
    const bad = await g.evaluate(async () => {
      const m = await import('./js/components/verleih.js');
      return ['../x', '//boese.example/a.jpg', 'a"onerror="x', 'http://boese.example/a.jpg', 'javascript:alert(1)', 'https://user:pw@boese.example/a.jpg', 'https://boese.example/a b.jpg'].map(m.imageUrl);
    });
    assert(bad.every((x) => x === ''), 'Manipulierte Bildadresse durchgelassen: ' + bad.join(' | '));
    // Erwartet: 404 für das gesperrte Bild und für die noch leere Cover-Liste beim ersten Hochladen.
    const echte = p.errors.filter((e) => !/Failed to load resource: the server responded with a status of 404/.test(e));
    assert(echte.length === 0 && p.errors.length <= 3, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Bilder ohne BGG-Schlüssel: Sammel-Auftrag an Claude, Antwort setzt Bildadresse und Titelbild', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
    await c.route('https://cf.geekdo-images.com/**', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'image/png' }, body: png }));
    await c.route('https://commons.example/**', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'image/png' }, body: png }));
    const ids = await p.evaluate(async () => {
      const s = window.__leeway.store;
      const a = await s.create('games', { title: 'Azul', recognition: { status: 'done' } });
      const b = await s.create('games', { title: 'Dixit', bggId: 39856, cover: false, recognition: { status: 'done' } });
      const k = await s.create('games', { title: 'Kaputt', recognition: { status: 'done' } });
      return [a.id, b.id, k.id];
    });
    await p.goto(BASE + '#/settings');
    await p.reload();
    await p.waitForSelector('#verbindung-verleih');
    assert((await p.textContent('#verbindung-verleih')).includes('3 Spiele haben noch kein Bild'), 'Hinweis auf fehlende Bilder fehlt');
    await p.click('[data-g="verleih-bilder"]');
    await p.waitForSelector('.sheet-batch');
    const prompt = await p.textContent('.sheet-batch .recog-prompt pre');
    assert(prompt.includes('"auftrag": "bilder"') && prompt.includes('og:image') && prompt.includes('Azul') && prompt.includes('39856'), 'Auftrag unvollständig');
    const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'bilder', spiele: [
      { kennung: ids[0], bgg_id: 230802, bild_url: 'https://cf.geekdo-images.com/azul__original/img/x=/0x0/pic3718275.jpg' },
      { kennung: ids[1], bild_url: 'https://commons.example/dixit.png' },
      { kennung: ids[2], bild_url: 'http://unsicher.example/x.jpg' },
    ] }) + '\n```';
    await p.fill('[data-r-answer]', answer);
    await p.click('[data-r="apply"]');
    await p.waitForFunction(() => window.__leeway.store.list('games').filter((g) => g.bggImage).length === 2);
    const games = await p.evaluate(() => window.__leeway.store.list('games'));
    const azul = games.find((g) => g.title === 'Azul');
    assert(azul.bggId === 230802 && azul.bggImage.includes('pic3718275'), 'Azul falsch: ' + JSON.stringify(azul));
    assert(games.find((g) => g.title === 'Dixit').bggId === 39856, 'Vorhandene BGG-Nummer überschrieben');
    assert(!games.find((g) => g.title === 'Kaputt').bggImage, 'Bild ohne https übernommen');
    await p.waitForFunction(() => window.__leeway.store.list('games').filter((g) => g.cover || g.coverUrl).length === 2);
    await p.waitForFunction(() => document.querySelector('#verbindung-verleih')?.textContent.includes('1 Spiel hat noch kein Bild'), null, { timeout: 5000 })
      .catch(() => { throw new Error('Zähler nicht aktualisiert'); });
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Einsatzkarte: Auftrag an Claude, Varianten und Barrierefreiheit ausklappbar, Filter, Ausgabe-Check, Gäste', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const id = await p.evaluate(async () => {
      const s = window.__leeway.store;
      await s.create('games', { title: 'Halli Galli', playersMin: 2, playersMax: 6, durationMin: 15, ageMin: 6, category: 'kinder', mechanics: ['reaktion'], competences: ['reaktion', 'impulskontrolle'], tags: [], cover: false, recognition: { status: 'done' } });
      await s.create('games', { title: 'Ohne Karte', playersMin: 2, playersMax: 4, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' } });
      return s.list('games').find((g) => g.title === 'Halli Galli').id;
    });
    // Kartei: Hinweis auf fehlende Einsatzkarten, noch kein Barrierefreiheits-Filter
    await p.goto(BASE + '#/games');
    await p.waitForSelector('[data-komplett-bar]');
    assert(!(await p.locator('[data-barrier-filter]').count()), 'Filter ohne Angaben sichtbar');
    // Detail: Knopf erstellt den Auftrag nur für dieses Spiel
    await p.goto(BASE + '#/games/' + id);
    await p.click('[data-einsatz] [data-g="einsatz-make"]');
    await p.waitForSelector('dialog[open].sheet-batch');
    const prompt = await p.textContent('dialog[open] .recog-prompt pre');
    assert(prompt.includes('"auftrag": "einsatz"') && prompt.includes('Halli Galli') && !prompt.includes('Ohne Karte') && prompt.includes('barriere'), 'Auftrag falsch');
    const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'einsatz', spiele: [{ kennung: id, titel: 'Darf nicht übernommen werden', einsatz: {
      kurz: 'Fruchtkarten aufdecken, bei 5 gleichen läuten.', rolle: 'Erst mitspielen, dann beobachten.', stolpersteine: 'Schnelle dominieren.',
      fragen: ['Wie war es, zu früh zu läuten?', 'Was hilft dir, ruhig zu bleiben?'],
      varianten: [{ stufe: 'Einstieg', text: 'Nur zwei Fruchtsorten.', ziel: 'Genau hinsehen', minuten: 10 }, { stufe: 'original', text: 'Wie in der Spielregel.' }, { stufe: 'profi', text: 'Läuten bei 7.' }, { stufe: 'kooperativ', text: 'Alle gegen die Uhr.', ziel: 'Weniger Frust' }],
      barriere: { lesen: { stufe: 'gut', text: 'Kein Lesen nötig' }, farben: { stufe: 'gut', text: 'Formen helfen' }, reize: { stufe: 'schwer', text: 'Laut und hektisch' }, motorik: 'unsinn' },
      anpassung: 'Auf den Tisch tippen statt läuten.',
      material: [{ text: '56 Fruchtkarten', detail: 'je 14 pro Frucht' }, { text: '1 Glocke' }, 'Spielregel'],
    } }] }) + '\n```';
    await p.fill('dialog[open] [data-r-answer]', answer);
    await p.click('dialog[open] [data-r="apply"]');
    await p.waitForFunction((gid) => !!window.__leeway.store.get('games', gid).einsatz, id);
    const g = await p.evaluate((gid) => window.__leeway.store.get('games', gid), id);
    assert(g.title === 'Halli Galli' && g.einsatz.varianten.length === 4 && g.einsatz.varianten[0].stufe === 'einstieg' && g.einsatz.material.length === 3, 'Einsatzkarte falsch gelesen: ' + JSON.stringify(g.einsatz));
    assert(g.einsatz.barriere.lesen.stufe === 'gut' && !g.einsatz.barriere.motorik, 'Barrierefreiheit falsch gelesen');
    // Einsatzkarte offen, Varianten und Barrierefreiheit eingeklappt
    await p.waitForSelector('[data-einsatz]:not([open])');
    await p.click('[data-einsatz] > summary');
    await p.waitForSelector('[data-einsatz] [data-g="einsatz-print"]');
    const card = await p.textContent('[data-einsatz]');
    assert(card.includes('Fruchtkarten aufdecken') && card.includes('Erst mitspielen') && card.includes('Was hilft dir'), 'Einsatzkarte unvollständig: ' + card);
    assert(!(await p.getAttribute('[data-variants]', 'open')) && !(await p.getAttribute('[data-barriers]', 'open')), 'Varianten oder Barrierefreiheit nicht eingeklappt');
    await p.click('[data-variants] > summary');
    assert(await p.isVisible('[data-variant="einstieg"]') && !(await p.isVisible('[data-variant="profi"]')), 'Einstieg nicht zuerst');
    await p.click('[data-variant-pick="profi"]');
    assert(await p.isVisible('[data-variant="profi"]') && !(await p.isVisible('[data-variant="einstieg"]')), 'Stufe wechselt nicht');
    await p.click('[data-barriers] > summary');
    assert((await p.textContent('[data-barriers]')).includes('Auf den Tisch tippen'), 'Anpassungstipp fehlt');
    // Anpassen: eigene Änderung bleibt auch bei erneuter Erkennung
    await p.click('[data-g="einsatz-edit"]');
    await fillDialog(p, { kurz: 'Eigener Text' });
    await submitDialog(p);
    await p.waitForFunction((gid) => window.__leeway.store.get('games', gid).einsatz.kurz === 'Eigener Text' && window.__leeway.store.get('games', gid).einsatz.edited, id);
    // Filter Barrierefreiheit in der Kartei
    await p.goto(BASE + '#/games');
    await p.waitForSelector('[data-barrier-filter]');
    await p.click('[data-barrier-filter] [data-id="lesen"]');
    await p.waitForFunction(() => document.querySelectorAll('.game-card').length === 1);
    assert((await p.textContent('.game-card')).includes('Halli Galli'), 'Filter Ohne Lesen falsch');
    await p.click('[data-barrier-filter] [data-id="reize"]');
    await p.waitForFunction(() => document.querySelectorAll('.game-card').length === 0);
    // Verleihen mit Ausgabe-Check; Rückgabe zeigt, was schon fehlte
    await p.evaluate(() => window.__leeway.store.create('people', { name: 'Klasse 2b' }));
    await p.goto(BASE + '#/games/' + id);
    await p.click('[data-g="loan"]');
    await p.waitForSelector('dialog.sheet-loan[open] input[name="ausgabe"]');
    assert(await p.locator('dialog.sheet-loan input[name="ausgabe"]').count() === 3, 'Materialliste fehlt');
    await p.locator('dialog.sheet-loan input[name="ausgabe"]').nth(1).uncheck();
    await p.click('dialog.sheet-loan [data-person]:has-text("Klasse 2b")');
    await p.click('dialog.sheet-loan[open] [data-loan-save]');
    await p.waitForFunction((gid) => window.__leeway.store.get('games', gid).loan?.ausgabe, id);
    const loan = await p.evaluate((gid) => window.__leeway.store.get('games', gid).loan, id);
    assert(JSON.stringify(loan.ausgabe.fehlt) === '["1 Glocke"]', 'Ausgabe-Check falsch: ' + JSON.stringify(loan.ausgabe));
    await p.click('.game-loan [data-g="loan-back"]');
    await p.waitForSelector('dialog.sheet-return[open]');
    assert((await p.textContent('dialog.sheet-return')).includes('Bei der Ausgabe fehlte schon: 1 Glocke'), 'Hinweis aus der Ausgabe fehlt');
    await p.click('dialog.sheet-return [data-ret-save]');
    await p.waitForSelector('.game-loan:not(.is-loaned)');
    // Gäste: Einsatzkarte offen, Varianten und Barrierefreiheit ausklappbar, ohne Schachtelinhalt, Notizen und Rückmeldungen
    const url = await p.evaluate(async () => (await (await import('./js/components/verleih.js')).buildShareLink(window.__leeway.store, { titel: 'Test' })).url);
    const gp = await c.newPage();
    await gp.goto(url);
    await gp.waitForSelector('.guest-card');
    await gp.click('.guest-card:has-text("Halli Galli")');
    await gp.waitForSelector('dialog[open] [data-einsatz]');
    assert(!(await gp.getAttribute('dialog[open] [data-einsatz]', 'open')), 'Einsatzkarte beim Gast nicht eingeklappt');
    const guest = await gp.textContent('dialog[open] .sheet-body');
    assert(guest.includes('Eigener Text') && guest.includes('Varianten') && guest.includes('Barrierefreiheit') && !guest.includes('56 Fruchtkarten'), 'Gast-Ansicht falsch: ' + guest);
    assert(!(await gp.locator('dialog[open] [data-g="einsatz-edit"]').count()), 'Gast kann anpassen');
    assert(!(await gp.getAttribute('dialog[open] [data-variants]', 'open')), 'Varianten beim Gast nicht eingeklappt');
    await gp.click('dialog[open] [data-variants] > summary');
    await gp.click('dialog[open] [data-variant-pick="kooperativ"]');
    assert(await gp.isVisible('dialog[open] [data-variant="kooperativ"]'), 'Gast kann Stufe nicht wechseln');
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Einsatzkarten-Datei über „Kartei einspielen“: kurze Kennung, nur Einsatzkarte, eigene bleibt', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const ids = await p.evaluate(async () => {
      const s = window.__leeway.store;
      const mk = (title, extra = {}) => s.create('games', { title, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' }, ...extra });
      const a = await mk('Dixit'); const b = await mk('Hanabi', { einsatz: { kurz: 'Meins', edited: true, varianten: [], barriere: {}, fragen: [], material: [] } });
      return [a.id, b.id];
    });
    const short = (id) => id.replace(/-/g, '').slice(0, 8);
    const body = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'einsatz', spiele: [
      { kennung: short(ids[0]), titel: 'Falsch', einsatz: { kurz: 'Bilder deuten.', varianten: [{ stufe: 'einstieg', text: 'Weniger Karten.' }], barriere: { lesen: { stufe: 'gut' } } } },
      { kennung: short(ids[1]), einsatz: { kurz: 'Von Claude' } },
      { kennung: 'unbekannt1', einsatz: { kurz: 'Gibt es nicht' } },
    ] });
    await p.goto(BASE + '#/settings');
    await p.setInputFiles('input[data-s="import"]', { name: 'einsatzkarten.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await p.waitForFunction((id) => window.__leeway.store.get('games', id).einsatz?.kurz === 'Bilder deuten.', ids[0]);
    const [a, b] = await p.evaluate((x) => x.map((id) => window.__leeway.store.get('games', id)), ids);
    assert(a.title === 'Dixit' && a.einsatz.barriere.lesen.stufe === 'gut', 'Mehr als die Einsatzkarte geändert');
    assert(b.einsatz.kurz === 'Meins', 'Eigene Einsatzkarte überschrieben');
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Kurzanleitung: ansehen, Auftrag an Claude, PDF, anpassen, Datei über „Kartei einspielen“', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const ids = await p.evaluate(async () => {
      const s = window.__leeway.store;
      const mk = (title, extra = {}) => s.create('games', { title, playersMin: 2, playersMax: 5, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' }, ...extra });
      const a = await mk('Azul'); const b = await mk('Carcassonne'); const d = await mk('Hanabi', { anleitung: { ziel: 'Meins', zug: ['Eigener Zug'], aufbau: [], vergessen: [], edited: true } });
      return [a.id, b.id, d.id];
    });
    // Ohne Kurzanleitung: zugeklappt, „noch keine“, Knopf erstellt den Auftrag nur für dieses Spiel
    await p.goto(BASE + '#/games/' + ids[0]);
    await p.waitForSelector('[data-anleitung]');
    assert(!(await p.evaluate(() => document.querySelector('[data-anleitung]').open)), 'Kurzanleitung nicht zugeklappt');
    assert((await p.textContent('[data-anleitung] > summary')).includes('noch keine'), 'Hinweis „noch keine“ fehlt');
    await p.click('[data-anleitung] > summary');
    await p.click('[data-anleitung] [data-g="anleitung-make"]');
    await p.waitForSelector('dialog[open].sheet-batch');
    const prompt = await p.textContent('dialog[open] .recog-prompt pre');
    assert(prompt.includes('"auftrag": "anleitung"') && prompt.includes('Azul') && !prompt.includes('Carcassonne') && prompt.includes('eigenen Worten') && prompt.includes('vergessen'), 'Auftrag falsch: ' + prompt.slice(0, 200));
    const answer = '```json\n' + JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'anleitung', spiele: [{ kennung: ids[0], titel: 'Falsch', anleitung: {
      ziel: 'Die meisten Punkte nach dem Fliesen der Wand.', aufbau: ['Je Person ein Spielertableau.', '1. Manufakturen: 5/7/9 bei 2/3/4 Personen.'],
      zug: ['Alle Fliesen einer Farbe aus einer Manufaktur oder der Mitte nehmen.', 'Rest in die Mitte legen.'], ende: 'Ende nach der Runde, in der jemand eine waagerechte Reihe vollendet.',
      vergessen: ['Wer zuerst aus der Mitte nimmt, nimmt den Startspieler-Stein und verliert 1 Punkt.'], quelle: 'javascript:alert(1)',
    } }] }) + '\n```';
    await p.fill('dialog[open] [data-r-answer]', answer);
    await p.click('dialog[open] [data-r="apply"]');
    await p.waitForFunction((gid) => !!window.__leeway.store.get('games', gid).anleitung, ids[0]);
    const g = await p.evaluate((gid) => window.__leeway.store.get('games', gid), ids[0]);
    assert(g.title === 'Azul' && g.anleitung.aufbau.length === 2 && g.anleitung.aufbau[1].startsWith('Manufakturen') && g.anleitung.quelle === '', 'Kurzanleitung falsch gelesen: ' + JSON.stringify(g.anleitung));
    // Ansehen: aufgeklappt (der Zustand bleibt nach dem Neuzeichnen), alle Teile da
    await p.waitForSelector('[data-anleitung] [data-g="anleitung-print"]');
    assert(await p.evaluate(() => document.querySelector('[data-anleitung]').open), 'Kurzanleitung nach dem Erstellen nicht offen');
    const view = await p.textContent('[data-anleitung]');
    assert(['Spielziel', 'Aufbau', 'Dein Zug', 'Spielende', 'Oft vergessen', 'Startspieler-Stein'].every((w) => view.includes(w)), 'Ansicht unvollständig: ' + view);
    // Als PDF sichern: echte PDF-Datei (kein Druckdialog, der in der installierten iOS-App nichts tut)
    await p.evaluate(() => { window.__printed = false; window.print = () => { window.__printed = true; }; });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-g="anleitung-print"]')]);
    assert(dl.suggestedFilename() === 'Kurzanleitung Azul.pdf', 'Dateiname falsch: ' + dl.suggestedFilename());
    const pdf = fs.readFileSync(await dl.path()).toString('latin1');
    assert(pdf.startsWith('%PDF-1.4') && pdf.includes('%%EOF') && pdf.includes('/WinAnsiEncoding'), 'Keine gültige PDF-Datei');
    assert(pdf.includes('Fliesen einer Farbe') && pdf.includes('ersetzt nicht die Spielregel') && pdf.includes('SPIELZIEL'), 'PDF-Inhalt fehlt');
    const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
    assert(pdf.slice(xref, xref + 4) === 'xref', 'Verweistabelle der PDF zeigt an die falsche Stelle');
    assert(!(await p.evaluate(() => window.__printed)), 'Druckdialog statt PDF-Datei');
    // Anpassen: eigene Änderung bleibt auch bei einer neuen Antwort
    await p.click('[data-g="anleitung-edit"]');
    await fillDialog(p, { ziel: 'Eigenes Ziel', quelle: 'https://www.example.org/azul-regel.pdf' });
    await submitDialog(p);
    await p.waitForFunction((gid) => window.__leeway.store.get('games', gid).anleitung.edited, ids[0]);
    assert((await p.textContent('[data-anleitung]')).includes('example.org'), 'Link zur Spielregel fehlt');
    // Datei über „Kartei einspielen“: kurze Kennung, eigene bleibt, Unbekanntes wird ignoriert
    const short = (id) => id.replace(/-/g, '').slice(0, 8);
    const body = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'anleitung', spiele: [
      { kennung: short(ids[1]), anleitung: { ziel: 'Die meisten Punkte.', zug: ['Karte legen.', 'Gefolgsmann einsetzen.', 'Wertung.'], quelle: 'https://www.hans-im-glueck.de/regel.pdf' } },
      { kennung: short(ids[2]), anleitung: { ziel: 'Von Claude' } },
      { kennung: short(ids[0]), anleitung: { ziel: 'Von Claude' } },
      { kennung: 'unbekannt1', anleitung: { ziel: 'Gibt es nicht' } },
    ] });
    await p.goto(BASE + '#/settings');
    await p.setInputFiles('input[data-s="import"]', { name: 'spielekompass-antwort.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await p.waitForFunction((id) => window.__leeway.store.get('games', id).anleitung?.zug?.length === 3, ids[1]);
    const [a, b, d] = await p.evaluate((x) => x.map((id) => window.__leeway.store.get('games', id)), ids);
    assert(b.title === 'Carcassonne' && b.anleitung.quelle.startsWith('https://www.hans-im-glueck.de'), 'Datei falsch übernommen: ' + JSON.stringify(b.anleitung));
    assert(a.anleitung.ziel === 'Eigenes Ziel' && d.anleitung.ziel === 'Meins', 'Eigene Kurzanleitung überschrieben');
    // Gäste im Verleih-Link: Kurzanleitung zum Ausklappen und als PDF, ohne Anpassen; ohne Kurzanleitung kein Abschnitt
    await p.evaluate(() => window.__leeway.store.create('games', { title: 'Ohne Anleitung', mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' } }));
    const url = await p.evaluate(async () => (await (await import('./js/components/verleih.js')).buildShareLink(window.__leeway.store, { titel: 'Test' })).url);
    const gp = await c.newPage();
    await gp.goto(url);
    await gp.waitForSelector('.guest-card');
    await gp.click('.guest-card:has-text("Carcassonne")');
    await gp.waitForSelector('dialog[open] [data-anleitung]');
    assert(!(await gp.evaluate(() => document.querySelector('dialog[open] [data-anleitung]').open)), 'Kurzanleitung beim Gast nicht zugeklappt');
    await gp.click('dialog[open] [data-anleitung] > summary');
    const gtext = await gp.textContent('dialog[open] [data-anleitung]');
    assert(gtext.includes('Gefolgsmann einsetzen') && gtext.includes('hans-im-glueck.de'), 'Kurzanleitung beim Gast unvollständig: ' + gtext);
    assert(!(await gp.locator('dialog[open] [data-g="anleitung-edit"], dialog[open] [data-g="anleitung-make"]').count()), 'Gast kann Kurzanleitung ändern');
    const [gdl] = await Promise.all([gp.waitForEvent('download'), gp.click('dialog[open] [data-g="anleitung-print"]')]);
    assert(gdl.suggestedFilename() === 'Kurzanleitung Carcassonne.pdf', 'Gast-PDF falsch: ' + gdl.suggestedFilename());
    await gp.click('dialog[open] [data-pager="next"]').catch(() => {});
    const order = await gp.evaluate(() => [...document.querySelectorAll('.guest-card')].map((x) => x.textContent));
    await gp.keyboard.press('Escape');
    await gp.click('.guest-card:has-text("Ohne Anleitung")');
    await gp.waitForSelector('dialog[open] .guest-detail');
    assert(!(await gp.locator('dialog[open] [data-anleitung]').count()), 'Leerer Kurzanleitungs-Abschnitt beim Gast: ' + order.length);
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Politische Bildung: Prüf-Datei, Umschalter blendet nicht geeignete aus, Reiter, Filter, eigene Karte bleibt', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const ids = await p.evaluate(async () => {
      const s = window.__leeway.store;
      const mk = (title, extra = {}) => s.create('games', { title, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' }, ...extra });
      const a = await mk('Hellapagos'); const b = await mk('Codenames'); const d = await mk('Pandemie', { politik: { eignung: 'bedingt', begruendung: 'Meins', edited: true } });
      const e = await mk('Dixit');
      return [a.id, b.id, d.id, e.id];
    });
    const short = (id) => id.replace(/-/g, '').slice(0, 8);
    const body = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'politik', spiele: [
      { kennung: short(ids[0]), politik: { eignung: 'gut', begruendung: 'Knappheit eingebaut.', dimensionen: ['Politics', 'polity'], themen: ['ungleichheit'], modi: ['abstimmung'], kontrovers: 'hoch', settings: ['unterricht90'],
        kern: 'Darf eine Mehrheit entscheiden, wer dazugehört?', lernziel: 'Die Teilnehmenden …',
        debriefing: { erleben: [{ frage: 'Wann hast du gemerkt, dass es nicht für alle reicht?', ziel: 'Kipppunkt' }], analysieren: [{ frage: 'Wer wurde nominiert?', ziel: 'Macht' }], uebertragen: ['Wo gibt es das?'], urteilen: [{ frage: 'War das legitim?', ziel: 'Kriterium' }] },
        nachfrage: 'Nach welchem Maßstab?', kontroversen: 'Flucht liegt nahe.', interventionen: [{ titel: 'Grundrecht', text: 'Schutzregel vorab.' }], leitung: 'Du setzt Regeln.', anknuepfung: 'Oberstufe' } },
      { kennung: short(ids[1]), politik: { eignung: 'nicht', begruendung: 'Wortspiel ohne gesellschaftlichen Kern.' } },
      { kennung: short(ids[2]), politik: { eignung: 'gut', begruendung: 'Von Claude' } },
    ] });
    await p.goto(BASE + '#/settings');
    await p.setInputFiles('input[data-s="import"]', { name: 'politik.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await p.waitForFunction((id) => window.__leeway.store.get('games', id).politik?.eignung === 'gut', ids[0]);
    const [a, b, d] = await p.evaluate((x) => x.map((id) => window.__leeway.store.get('games', id)), ids);
    assert(a.politik.dimensionen.join() === 'politics,polity' && a.politik.debriefing.uebertragen[0].frage === 'Wo gibt es das?', 'Politik nicht gelesen');
    assert(b.politik.eignung === 'nicht' && !b.politik.debriefing, 'Nicht geeignet falsch');
    assert(d.politik.begruendung === 'Meins', 'Eigene Einordnung überschrieben');
    // Kartei: umschalten
    await p.goto(BASE + '#/games');
    await p.waitForSelector('.persp-switch');
    assert(await p.locator('.game-card').count() === 4, 'Pädagogisch: alle Spiele');
    await p.click('[data-g="persp"][data-id="pol"]');
    await p.waitForSelector('html.persp-pol');
    await p.waitForSelector('[data-pol-check]');
    const titles = await p.locator('.game-card .game-title').allTextContents();
    assert(titles.length === 2 && titles.includes('Hellapagos') && titles.includes('Pandemie'), 'Politisch: falsche Spiele ' + titles.join());
    assert(await p.locator('[data-pol-hidden]').textContent().then((t) => t.includes('Codenames')), 'Ausgeblendete fehlen');
    assert(await p.locator('#tabbar').textContent().then((t) => t.includes('Einheiten') && !t.includes('Abend')), 'Leiste nicht umgestellt');
    await p.click('[data-g="poltoggle"][data-kind="kontrovers"][data-id="hoch"]');
    assert(await p.locator('.game-card').count() === 1, 'Filter Kontroverspotenzial');
    await p.click('[data-g="reset"] >> nth=0');
    // Spiel: Reiter, politische Karte offen anklickbar, Interventionen
    await p.goto(BASE + '#/games/' + ids[0]);
    await p.waitForSelector('[data-card-tab="pol"][aria-selected="true"]');
    await p.click('[data-politik] > summary');
    assert(await p.locator('[data-politik] .deb-q').count() === 4, 'Debriefing-Fragen fehlen');
    assert(await p.locator('[data-interventions]').count() === 1, 'Interventionen fehlen');
    await p.click('[data-card-tab="paed"]');
    assert(await p.locator('[data-card-pane="pol"]').isHidden(), 'Reiter wechselt nicht');
    // Nicht geeignet: Begründung statt Karte
    await p.goto(BASE + '#/games/' + ids[1]);
    await p.waitForSelector('.pol-not');
    // Zurück zu Pädagogisch: alle wieder da
    await p.goto(BASE + '#/games');
    await p.click('[data-g="persp"][data-id="paed"]');
    await p.waitForFunction(() => !document.documentElement.classList.contains('persp-pol') && document.querySelectorAll('.game-card').length === 4);
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Einheiten: anlegen mit Spiel, Antwort von Claude, Gäste sehen Umschalter, politische Karte und Einheit', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const gid = await p.evaluate(async () => {
      const s = window.__leeway.store;
      await s.setSettings({ perspektive: 'pol' });
      const g = await s.create('games', { title: 'Hellapagos', playersMin: 3, playersMax: 8, mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' },
        politik: { eignung: 'gut', begruendung: 'Knappheit', dimensionen: ['politics'], themen: ['ungleichheit'], modi: [], settings: [], kontrovers: 'hoch', kern: 'Kern?', debriefing: { erleben: [{ frage: 'F1', ziel: 'Z1' }], analysieren: [], uebertragen: [], urteilen: [{ frage: 'Legitim?', ziel: '' }] }, interventionen: [] } });
      await s.create('games', { title: 'Dixit', mechanics: [], competences: [], tags: [], cover: false, recognition: { status: 'done' }, politik: { eignung: 'nicht', begruendung: 'Kein Kern' } });
      return g.id;
    });
    await p.goto(BASE + '#/einheiten');
    await p.click('[data-u="new"]');
    await p.fill('.sheet-unit [name="title"]', 'Knappheit');
    await p.fill('.sheet-unit [name="gruppe"]', '24 Personen');
    await p.selectOption('.sheet-unit [data-step="1"] [name="gameId"]', gid);
    await p.click('.sheet-unit [data-save]');
    await p.waitForSelector('.unit-flow');
    assert(await p.locator('.unit-game').textContent().then((t) => t.includes('Hellapagos')), 'Spiel fehlt im Ablauf');
    assert(await p.locator('.unit-warn').textContent().then((t) => t.includes('8 Personen')), 'Hinweis zu Exemplaren fehlt');
    // Antwort von Claude als Datei
    const short = gid.replace(/-/g, '').slice(0, 8);
    const body = JSON.stringify({ 'spielekompass-antwort': 1, auftrag: 'einheit', einheit: { titel: 'Von Claude', setting: 'unterricht90', schritte: [{ minuten: 10, titel: 'Rahmen' }, { minuten: 25, titel: 'Spiel', kennung: short, intervention: 'Grundrecht' }] } });
    await p.goto(BASE + '#/settings');
    await p.setInputFiles('input[data-s="import"]', { name: 'einheit.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await p.waitForFunction(() => window.__leeway.store.list('units').length === 2);
    const u = await p.evaluate(() => window.__leeway.store.list('units').find((x) => x.title === 'Von Claude'));
    assert(u.schritte[1].gameId === gid && u.schritte[1].intervention === 'Grundrecht', 'Einheit aus Antwort falsch');
    // Gäste
    const url = await p.evaluate(async () => (await (await import('./js/components/verleih.js')).buildShareLink(window.__leeway.store, { titel: 'Test' })).url);
    await p.goto(url);
    await p.waitForSelector('.persp-switch');
    await p.click('[data-persp="pol"]');
    await p.waitForSelector('.guest-units .unit-card');
    assert(await p.locator('.game-card').count() === 1, 'Gast: nicht geeignete nicht ausgeblendet');
    await p.click('.guest-units .unit-card >> nth=0');
    await p.waitForSelector('[data-unit-korb]');
    await p.click('[data-unit-korb]');
    await p.waitForFunction(() => window.__leihen.korb.length === 1);
    await p.click('.game-card');
    await p.waitForSelector('.sheet-guest-game [data-card-tab="pol"][aria-selected="true"]');
    assert(await p.locator('.sheet-guest-game [data-politik] .deb-q').count() === 2, 'Gast: Debriefing fehlt');
    assert(p.errors.length === 0, 'Konsolenfehler: ' + p.errors.join(' | '));
    await c.close();
  });

  await test('Verleih-Link: volle Infos gekürzt, kurzer Link ohne Beschreibungen, alte Links lesbar', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const r = await p.evaluate(async () => {
      const m = await import('./js/components/verleih.js');
      const g = { id: 'abcdef12-3456', title: 'Test', description: 'Wort '.repeat(400), pedagogy: 'P', videoUrl: 'javascript:alert(1)', weight: 9, notes: 'GEHEIM', loanLog: [{ name: 'GEHEIM' }] };
      const full = m.snapshotRow(g);
      const kurz = m.snapshotRow(g, { full: false });
      const back = m.rowToGame(full);
      const alt = m.rowToGame(kurz);
      return { fullLen: full.length, kurzLen: kurz.length, descLen: back.description.length, ends: back.description.endsWith('…'), video: back.videoUrl, weight: back.weight,
        json: JSON.stringify(full), altDesc: alt.description, altExp: alt.expansions.length };
    });
    assert(r.fullLen === 30 && r.kurzLen === 16, 'Spalten falsch: ' + r.fullLen + '/' + r.kurzLen);
    assert(r.descLen <= 900 && r.ends, 'Beschreibung nicht gekürzt: ' + r.descLen);
    assert(r.video === '' && r.weight === null, 'Unsichere Werte durchgelassen');
    assert(!r.json.includes('GEHEIM'), 'Private Angaben in der Zeile');
    assert(r.altDesc === '' && r.altExp === 0, 'Alter Link nicht lesbar');
    await c.close();
  });

  await test('Verleih-Link: unvollständiger Link zeigt einen verständlichen Hinweis', async () => {
    const c = await browser.newContext({ locale: 'de-DE' });
    const g = await c.newPage();
    await g.goto(BASE + 'leihen.html#zkaputt');
    await g.waitForSelector('.empty');
    assert((await g.textContent('.empty')).includes('beschädigt'), 'Hinweis fehlt');
    // Kurzer Link: Datei fehlt (Website noch nicht gebaut) bzw. Schlüssel passt nicht.
    const gh = await mockGithub(c);
    await g.goto('about:blank');
    await g.goto(BASE + 'leihen.html#k.AbCdEfGhIjKl.' + 'x'.repeat(43));
    await g.waitForSelector('.empty');
    assert((await g.textContent('.empty')).includes('(noch) nicht'), 'Hinweis auf fehlende Kartei fehlt');
    const sealed = await g.evaluate(async () => {
      const m = await import('./js/components/verleih-github.js');
      const key = 'A'.repeat(43);
      return m.seal({ v: 1, t: 'X', g: [['abc', 'Spiel']] }, key);
    });
    gh.files.set('verleih/AbCdEfGhIjKl.txt', sealed);
    await g.goto(BASE + 'leihen.html#k.AbCdEfGhIjKl.' + 'B'.repeat(43));
    await g.reload();
    await g.waitForSelector('.empty');
    assert((await g.textContent('.empty')).includes('passt nicht'), 'Falscher Schlüssel nicht erkannt');
    await g.goto(BASE + 'leihen.html#k.AbCdEfGhIjKl.' + 'A'.repeat(43));
    await g.reload();
    await g.waitForSelector('.guest-card:has-text("Spiel")');
    // Website hat die Datei noch nicht: Die Gast-Seite holt sie direkt aus dem öffentlichen GitHub-Repo.
    const rawCalls = [];
    await c.route('https://raw.githubusercontent.com/**', (route) => {
      rawCalls.push(route.request().url());
      return route.request().url().includes('/test/spielekompass/main/verleih/ZyXwVuTsRqPo.txt')
        ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' }, body: sealed })
        : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '404' });
    });
    const src = Buffer.from('test/spielekompass/main').toString('base64url');
    await g.goto(BASE + 'leihen.html#k.ZyXwVuTsRqPo.' + 'A'.repeat(43) + '.' + src);
    await g.reload();
    await g.waitForSelector('.guest-card:has-text("Spiel")');
    assert(rawCalls.length >= 1 && (await g.textContent('.guest-foot')).includes('GitHub'), 'Ausweichweg über GitHub nicht genutzt');
    // Manipulierte Quelle wird ignoriert.
    const evil = Buffer.from('../../boese/x').toString('base64url');
    const parsed = await g.evaluate(async (h) => (await import('./js/components/verleih-github.js')).parseShortHash(h), 'k.ZyXwVuTsRqPo.' + 'A'.repeat(43) + '.' + evil);
    assert(parsed && !parsed.repo, 'Manipulierte Quelle durchgelassen');
    await c.close();
  });

  await test('Cover-Action (tools/verleih-cover.mjs): Auftrag entschlüsseln, Bild holen, verkleinern, verschlüsseln', async () => {
    const { ctx: c, page: p } = await newPage(browser);
    const key = 'Q'.repeat(42) + 'A';
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'verleih-'));
    const id = 'TeStKeNnUnG1';
    fs.mkdirSync(path.join(dir, id));
    const sealed = await p.evaluate(async ([k, base]) => (await import('./js/components/verleih-github.js')).seal({ v: 1, jobs: [
      { name: 'AAAAAAAAAAAAAAAA', url: base + 'assets/brand/panorama.jpg' },
      { name: 'BBBBBBBBBBBBBBBB', url: base + 'gibt-es-nicht.jpg' },
      { name: '../boese/xxxxxxx', url: base + 'assets/brand/panorama.jpg' },
    ] }, k), [key, BASE]);
    fs.writeFileSync(path.join(dir, id, 'auftrag.txt'), sealed);
    // Asynchron starten: Der Test-Server läuft in diesem Prozess und muss die Bilder ausliefern können.
    const run = (env) => new Promise((resolve, reject) => require('child_process').execFile('node', [path.join(__dirname, '../tools/verleih-cover.mjs'), dir],
      { env: { ...process.env, VERLEIH_ERLAUBE_HTTP: '1', ...env } }, (err, out) => (err ? reject(err) : resolve(String(out)))));
    const status = () => JSON.parse(fs.readFileSync(path.join(dir, id, 'status.json'), 'utf8'));
    await run({ VERLEIH_SCHLUESSEL: '' });
    assert(status().stand === 'kein-schluessel', 'Fehlendes Geheimnis nicht gemeldet');
    await run({ VERLEIH_SCHLUESSEL: 'Z'.repeat(42) + 'A' });
    assert(status().stand === 'schluessel-falsch', 'Falsches Geheimnis nicht gemeldet');
    const log = await run({ VERLEIH_SCHLUESSEL: key });
    const st = status();
    assert(st.stand === 'fertig' && st.fertig === 1 && st.alle === 2 && st.fehlt === 1, 'Stand falsch: ' + JSON.stringify(st));
    assert(!log.includes('panorama') && !log.includes('localhost'), 'Protokoll verrät Adressen: ' + log);
    assert(!fs.existsSync(path.join(dir, 'boese')), 'Manipulierter Name durchgelassen');
    const cover = fs.readFileSync(path.join(dir, id, 'AAAAAAAAAAAAAAAA.txt'), 'utf8');
    const size = await p.evaluate(async ([t, k]) => {
      const bytes = await (await import('./js/components/verleih-github.js')).unsealBytes(t, k);
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      return [bmp.width, bmp.height, bytes.length];
    }, [cover, key]);
    assert(Math.max(size[0], size[1]) === 400 && size[2] < 80000, 'Cover nicht verkleinert: ' + size.join('×'));
    fs.rmSync(dir, { recursive: true, force: true });
    await c.close();
  });

  await test('Einzeldatei (dist/Spielekompass.html) läuft ohne Server, Daten bleiben erhalten', async () => {
    require('child_process').execFileSync('node', [path.join(__dirname, '../tools/build-single-html.cjs')]);
    const file = 'file://' + path.join(__dirname, '../dist/Spielekompass.html');
    const c = await browser.newContext({ locale: 'de-DE' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(file);
    await p.waitForSelector('.view-games .empty');
    assert(await p.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)), 'Bilder fehlen');
    await p.click('[data-g="sample"]');
    await p.waitForSelector('.game-card');
    await p.reload();
    await p.waitForSelector('.game-card');
    assert(errs.length === 0, errs.join(' | '));
    await c.close();
  });

  await browser.close();
  server.close();
  console.log('\nSpielekompass – Funktionstests\n');
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures} von ${results.length} Tests bestanden.`);
  process.exit(failures ? 1 : 0);
})();
