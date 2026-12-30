// Drawing tools for Wrapped. A slide is one SVG picture, 360 x 640, and the
// same SVG is shown on screen and saved as a picture, so both always match.
// SVG has no line breaking, so text is measured here and shrunk or cut to fit.

import * as tmdb from './tmdb.js';
import { esc } from './ui.js';

export const W = 360, H = 640, M = 28; // M: the margin on both sides
const FAMILY = { A: `"Reel Anton", Impact, "Arial Narrow Bold", sans-serif`, B: `"Reel Archivo", system-ui, sans-serif`, R: `"Reel Archivo", system-ui, sans-serif` };
const WEIGHT = { A: 400, B: 700, R: 400 };
const FONT_FILES = [['Reel Anton', 400, 'fonts/anton-latin-400-normal.woff2'], ['Reel Archivo', 400, 'fonts/archivo-latin-400-normal.woff2'], ['Reel Archivo', 700, 'fonts/archivo-latin-700-normal.woff2']];

let pen = null;
export function widthOf(text, f, s) {
  pen = pen || document.createElement('canvas').getContext('2d');
  pen.font = `${WEIGHT[f]} ${s}px ${FAMILY[f]}`;
  return pen.measureText(String(text)).width;
}
// Text must be measured with the real fonts, so wait for them (briefly: offline
// on a first visit the fallback fonts do the job).
export const fontsReady = () => Promise.race([
  Promise.all(FONT_FILES.map(([n, w]) => document.fonts.load(`${w} 20px "${n}"`))).catch(() => {}),
  new Promise((r) => setTimeout(r, 2500)),
]);

// f: A (big display letters), B (bold) or R (regular). a: start, middle, end.
// max: shrink down to min to fit this width, then cut with "…".
export function T(x, y, text, { f = 'R', s = 16, fill = '#fff', a = 'start', max = 0, min = 0, o = 1 } = {}) {
  let t = String(text), size = s;
  if (max) {
    const least = min || Math.round(s * 0.7);
    while (size > least && widthOf(t, f, size) > max) size -= 1;
    if (widthOf(t, f, size) > max) { while (t.length > 1 && widthOf(`${t}…`, f, size) > max) t = t.slice(0, -1).trimEnd(); t += '…'; }
  }
  return `<text x="${n(x)}" y="${n(y)}" font-family="${esc(FAMILY[f])}" font-weight="${WEIGHT[f]}" font-size="${size}" fill="${fill}" text-anchor="${a}"${o < 1 ? ` opacity="${o}"` : ''}>${esc(t)}</text>`;
}
export const n = (v) => Math.round(v * 100) / 100;

export function lines(text, f, s, max) {
  const out = [];
  let line = '';
  for (const w of String(text).split(' ')) {
    const t = line ? `${line} ${w}` : w;
    if (line && widthOf(t, f, s) > max) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
export const P = (x, y, text, { s = 17, lh = 1.35, max = W - 2 * M, f = 'R', ...o } = {}) => lines(text, f, s, max).map((l, i) => T(x, y + i * s * lh, l, { s, f, ...o })).join('');

// The headline: two lines at the top, the second in the slide's accent colour.
export function head(one, two, c1 = '#fff', c2 = c1) {
  const max = W - 2 * M;
  const s = Math.min(...[one, two].filter(Boolean).map((t) => { let k = 46; while (k > 26 && widthOf(t, 'A', k) > max) k--; return k; }));
  return `<g class="an">${T(M, 98, one, { f: 'A', s, fill: c1, max })}</g>${two ? `<g class="an" style="--d:120ms">${T(M, 98 + s * 1.1, two, { f: 'A', s, fill: c2, max })}</g>` : ''}`;
}

export const rect = (x, y, w, h, fill, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" fill="${fill}" ${extra}/>`;
export const polar = (cx, cy, r, turn) => [n(cx + r * Math.sin(turn * 2 * Math.PI)), n(cy - r * Math.cos(turn * 2 * Math.PI))];

let ids = 0;
const uid = () => `w${++ids}`;

export function poster(m, x, y, w, h, { r = 4, bg = '#2a2f3b', ink = '#fff' } = {}) {
  const id = uid();
  const src = m?.posterPath ? tmdb.img(m.posterPath, w > 130 ? 'w342' : 'w154') : '';
  const label = lines(m?.title || '', 'B', Math.max(8, w / 8), w - 8).slice(0, 4);
  const s = Math.max(8, w / 8);
  return `<clipPath id="${id}"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}"/></clipPath><g clip-path="url(#${id})">${rect(x, y, w, h, bg)}
    ${label.map((l, i) => T(x + w / 2, y + h / 2 + (i - (label.length - 1) / 2) * s * 1.2, l, { f: 'B', s, a: 'middle', fill: ink })).join('')}
    ${src ? `<image href="${esc(src)}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="xMidYMid slice"/>` : ''}</g>`;
}

export function face(name, photo, cx, cy, r, { ring = '#fff', bg = '#24456b', ink = '#fff' } = {}) {
  const id = uid();
  const initials = String(name).split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r + 4)}" fill="${ring}"/><clipPath id="${id}"><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/></clipPath><g clip-path="url(#${id})">${rect(cx - r, cy - r, 2 * r, 2 * r, bg)}
    ${T(cx, cy + r * 0.28, initials, { f: 'A', s: Math.round(r * 0.8), a: 'middle', fill: ink })}
    ${photo ? `<image href="${esc(tmdb.img(photo, 'w185'))}" x="${n(cx - r)}" y="${n(cy - r * 1.05)}" width="${n(2 * r)}" height="${n(3 * r)}" preserveAspectRatio="xMidYMin slice"/>` : ''}</g>`;
}

// Bars going across, with a name above each: rows of { label, v, text }.
export function bars(rows, x, y, w, { step = 52, h = 14, fill = '#fff', ink = '#fff', dim = 'rgba(255,255,255,.14)' } = {}) {
  const max = Math.max(...rows.map((r) => r.v), 1e-9);
  return rows.map((r, i) => `<g class="an" style="--d:${200 + i * 90}ms">${T(x, y + i * step, r.label, { f: 'B', s: 17, fill: ink, max: w - widthOf(r.text, 'B', 17) - 12 })}${T(x + w, y + i * step, r.text, { f: 'B', s: 17, fill: ink, a: 'end' })}
    ${rect(x, y + i * step + 8, w, h, dim)}${rect(x, y + i * step + 8, Math.max(3, (w * r.v) / max), h, fill, 'class="gx"')}</g>`).join('');
}

export function wrapSvg(inner, bg, who, { ink = '#fff', label = '' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">${rect(0, 0, W, H, bg)}${inner}
    ${T(M, 40, who, { f: 'B', s: 13, fill: ink, o: 0.8, max: 220 })}${T(W - M, 40, 'Reel Log', { f: 'B', s: 13, fill: ink, a: 'end', o: 0.8 })}</svg>`;
}

// ---- Saving as a picture ----------------------------------------------------------

const toDataUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });

let fontCss = null;
async function embeddedFonts() {
  if (fontCss != null) return fontCss;
  try {
    const parts = await Promise.all(FONT_FILES.map(async ([name, w, file]) => `@font-face{font-family:"${name}";font-weight:${w};src:url(${await toDataUrl(await (await fetch(file)).blob())}) format("woff2")}`));
    fontCss = parts.join('');
  } catch { return ''; }
  return fontCss;
}

// A picture inside an SVG can't load anything from outside, so the fonts and
// every poster are put into it first. A poster that can't be fetched is left
// out and its title shows instead.
export async function toPng(svg, width = 1080) {
  const urls = [...new Set([...svg.matchAll(/<image href="([^"]+)"/g)].map((m) => m[1]))];
  const data = new Map(await Promise.all(urls.map(async (u) => {
    // The extra "?" keeps clear of the copy the offline cache holds, which a page may show but not read.
    try { const res = await fetch(`${u.replace(/&amp;/g, '&')}?copy=1`); return [u, res.ok ? await toDataUrl(await res.blob()) : '']; } catch { return [u, '']; }
  })));
  const full = svg.replace(/<image href="([^"]+)"([^>]*)\/>/g, (all, u, rest) => (data.get(u) ? `<image href="${data.get(u)}"${rest}/>` : ''))
    .replace(/(<svg[^>]*?) width="\d+" height="\d+"([^>]*>)/, `$1 width="${width}" height="${(width * H) / W}"$2<style>${await embeddedFonts()}</style>`);
  const url = URL.createObjectURL(new Blob([full], { type: 'image/svg+xml' }));
  try {
    const im = new Image();
    await new Promise((resolve, reject) => { im.onload = resolve; im.onerror = () => reject(new Error('picture')); im.src = url; });
    const cv = document.createElement('canvas');
    cv.width = width; cv.height = (width * H) / W;
    const ctx = cv.getContext('2d');
    // iPhones call the picture ready before the posters inside it are: draw,
    // wait a moment, and draw again.
    ctx.drawImage(im, 0, 0, cv.width, cv.height);
    if (/iP(hone|ad|od)|Macintosh.*Safari(?!.*Chrom)/.test(navigator.userAgent)) for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 200)); ctx.drawImage(im, 0, 0, cv.width, cv.height); }
    return await new Promise((resolve) => cv.toBlob(resolve, 'image/png'));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
