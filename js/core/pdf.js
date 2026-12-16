/**
 * Spielekompass: kleine PDF-Erzeugung ohne fremde Bibliothek.
 *
 * Warum: In der installierten App (Startbildschirm auf iPhone und iPad) tut window.print() nichts.
 * Darum bauen wir die PDF-Datei selbst und geben sie über das Teilen-Menü (Sichern in Dateien, AirDrop,
 * Drucken) oder als Download aus.
 *
 * Grenzen: Schrift Helvetica (in jedem PDF-Programm vorhanden), Zeichen aus dem westeuropäischen Zeichensatz
 * (Umlaute, ß, „…“, –, •). Andere Zeichen werden ersetzt. Nur Text, keine Bilder.
 */

// Zeichenbreiten (1/1000 em) für Helvetica und Helvetica-Bold, Zeichen 32 bis 126.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Zeichen außerhalb von Latin-1, die WinAnsi trotzdem kennt.
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
const SWAP = { '→': '->', '←': '<-', '≈': '~', '≤': '<=', '≥': '>=', '½': '1/2', ' ': ' ', ' ': ' ' };

/** Text → Bytes im WinAnsi-Zeichensatz (als Zeichenkette mit Codes 0–255). */
function winAnsi(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    if (SWAP[ch]) { out += SWAP[ch]; continue; }
    const c = ch.codePointAt(0);
    if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else if (c >= 32 && c <= 126) out += ch;
    else if (c >= 0xa0 && c <= 0xff) out += ch;
    else if (c === 10 || c === 9) out += ' ';
    else out += '?';
  }
  return out;
}

/** Breite eines (bereits umgewandelten) Textes in Punkt. */
function width(s, size, bold) {
  const tbl = bold ? W_BOLD : W_REG;
  let w = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c >= 32 && c <= 126) w += tbl[c - 32];
    else if (c === 0x84 || c === 0x93 || c === 0x94) w += bold ? 500 : 333;
    else if (c === 0x91 || c === 0x92 || c === 0x82) w += bold ? 278 : 222;
    else if (c === 0x95) w += 350;
    else if (c === 0x96) w += 556;
    else if (c === 0x97 || c === 0x85) w += 1000;
    else if (c === 0xdf) w += 611; // ß
    else if (c === 0xb7) w += 278;
    else w += bold ? 611 : 556; // Umlaute und Akzente etwa wie ihre Grundbuchstaben
  }
  return (w * size) / 1000;
}

/** Zeilenumbruch nach Wörtern. Überlange Wörter werden hart getrennt. */
function wrap(s, size, bold, max) {
  const words = s.split(/ +/).filter(Boolean);
  const lines = [];
  let line = '';
  for (let word of words) {
    while (width(word, size, bold) > max) {
      let cut = word.length - 1;
      while (cut > 1 && width(word.slice(0, cut), size, bold) > max) cut -= 1;
      if (line) { lines.push(line); line = ''; }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const next = line ? `${line} ${word}` : word;
    if (width(next, size, bold) <= max) line = next;
    else { if (line) lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => (x / 255).toFixed(3)).join(' '); };

/**
 * Baut ein PDF (A4) aus einfachen Blöcken und liefert die Bytes.
 * blocks: [{ type: 'brand'|'title'|'meta'|'h'|'p'|'ol'|'ul'|'foot', text | items }]
 */
export function buildPdf(blocks, { title = '' } = {}) {
  const PW = 595.28; const PH = 841.89; const M = 54; const MAXW = PW - 2 * M;
  const STYLE = {
    brand: { size: 8, bold: false, color: '#8A6A2F', before: 0, lead: 11 },
    title: { size: 22, bold: true, color: '#193126', before: 4, lead: 26 },
    meta: { size: 10, bold: false, color: '#555555', before: 2, lead: 13 },
    h: { size: 9.5, bold: true, color: '#8A6A2F', before: 14, lead: 13 },
    p: { size: 10.5, bold: false, color: '#171B18', before: 3, lead: 14.5 },
    li: { size: 10.5, bold: false, color: '#171B18', before: 3, lead: 14.5 },
    foot: { size: 8, bold: false, color: '#555555', before: 18, lead: 10.5 },
  };
  const pages = [];
  let ops = [];
  let y = PH - M;
  const newPage = () => { if (ops.length) pages.push(ops); ops = []; y = PH - M; };
  const text = (s, x, st) => {
    ops.push(`BT /${st.bold ? 'F2' : 'F1'} ${st.size} Tf ${rgb(st.color)} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(s)}) Tj ET`);
  };
  // Platz prüfen: passt der Block (mindestens die erste Zeile) nicht mehr, neue Seite.
  const room = (h) => { if (y - h < M) newPage(); };
  for (const b of blocks) {
    if (b.type === 'ol' || b.type === 'ul') {
      const st = STYLE.li;
      (b.items || []).forEach((item, n) => {
        const mark = b.type === 'ol' ? `${n + 1}.` : '\u0095';
        const indent = 16;
        const lines = wrap(winAnsi(item), st.size, false, MAXW - indent);
        room(st.before + st.lead);
        y -= st.before;
        lines.forEach((l, i) => {
          if (i) room(st.lead);
          y -= st.lead;
          if (!i) text(mark, M + 2, st);
          text(l, M + indent, st);
        });
      });
      continue;
    }
    const st = STYLE[b.type] || STYLE.p;
    let s = winAnsi(b.text);
    if (b.type === 'h' || b.type === 'brand') s = s.toUpperCase();
    const lines = wrap(s, st.size, st.bold, MAXW);
    // Überschrift nicht allein am Seitenende stehen lassen
    room(st.before + st.lead * (b.type === 'h' ? 3 : 1));
    y -= st.before;
    lines.forEach((l, i) => {
      if (i) room(st.lead);
      y -= st.lead;
      text(l, M, st);
    });
    if (b.type === 'title') y -= 2;
  }
  newPage();

  // PDF zusammensetzen: 1 Katalog, 2 Seitenbaum, 3/4 Schriften, 5 Info, dann je Seite Inhalt + Seite.
  const objs = [];
  const kids = pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[5] = `<< /Title (${esc(winAnsi(title))}) /Producer (Spielekompass) >>`;
  pages.forEach((p, i) => {
    const stream = p.join('\n');
    objs[6 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objs[7 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
  });
  let out = '%PDF-1.4\n%âãÏÓ\n';
  const offsets = [];
  for (let n = 1; n < objs.length; n += 1) {
    offsets[n] = out.length;
    out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objs.length; n += 1) out += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}

/** Dateiname ohne Zeichen, die Dateisysteme nicht mögen. */
export const pdfName = (s) => `${String(s || 'Spielekompass').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}.pdf`;

/**
 * PDF ausgeben: auf iPhone und iPad über das Teilen-Menü (dort „In Dateien sichern“ oder „Drucken“),
 * sonst als Download. Muss direkt im Klick aufgerufen werden (das Teilen-Menü braucht den Tipp).
 * Liefert 'share', 'download' oder 'cancel'.
 */
export async function savePdf(bytes, name) {
  const file = new File([bytes], name, { type: 'application/pdf' });
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name.replace(/\.pdf$/, '') });
      return 'share';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancel';
      // sonst unten als Download versuchen
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'download';
}
