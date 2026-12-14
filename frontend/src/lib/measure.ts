// Misure dei capi dalla foto, sul telefono.
// 1. trova il foglio A4 (o la carta di credito) accanto al capo;
// 2. raddrizza il ritaglio con la prospettiva del foglio, così 1 pixel vale sempre gli stessi millimetri;
// 3. legge lunghezza, petto, vita, interno gamba dalla sagoma.
// La stima vale ±2-3 cm. Con 3-5 capi misurati a mano l'app corregge l'errore sistematico.
// Questo file non usa il DOM: le funzioni lavorano su pixel grezzi e si possono provare anche fuori dal browser.

export type Pt = { x: number; y: number };
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type Reference = { name: "a4" | "carta"; long: number; short: number }; // millimetri
export const REFERENCES: Record<Reference["name"], Reference> = {
  a4: { name: "a4", long: 297, short: 210 },
  carta: { name: "carta", long: 85.6, short: 53.98 },
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------- 1. il foglio ----------------

function median(values: number[]) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function polyArea(p: Pt[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return Math.abs(a) / 2;
}

/** Quattro angoli di una macchia quasi rettangolare: punti estremi lungo le diagonali, su più rotazioni;
 * tiene il quadrilatero più grande (funziona anche se il foglio è girato). */
function quadOf(points: Pt[]): Pt[] {
  let best: Pt[] = [];
  let bestArea = -1;
  for (const rot of [0, Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) {
    const c = Math.cos(rot), s = Math.sin(rot);
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    const pick: Pt[] = [points[0], points[0], points[0], points[0]];
    for (const p of points) {
      const u = p.x * c + p.y * s, v = -p.x * s + p.y * c;
      const a = u + v, b = u - v;
      if (a < minA) { minA = a; pick[0] = p; }
      if (b > maxB) { maxB = b; pick[1] = p; }
      if (a > maxA) { maxA = a; pick[2] = p; }
      if (b < minB) { minB = b; pick[3] = p; }
    }
    const area = polyArea(pick);
    if (area > bestArea) { bestArea = area; best = pick; }
  }
  return orderCorners(best);
}

/** Ordina gli angoli: in alto a sinistra, in alto a destra, in basso a destra, in basso a sinistra. */
export function orderCorners(p: Pt[]): Pt[] {
  const c = { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length };
  const sorted = [...p].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  // in ordine orario sullo schermo; il primo è quello da cui parte il lato più vicino all'orizzontale verso destra
  let start = 0, bestScore = -Infinity;
  sorted.forEach((q, i) => {
    const n = sorted[(i + 1) % 4];
    const len = Math.hypot(n.x - q.x, n.y - q.y) || 1;
    const score = (n.x - q.x) / len;
    if (score > bestScore) { bestScore = score; start = i; }
  });
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]);
}

/**
 * Angoli più precisi: per ogni lato del foglio, retta che passa meglio per tutti i pixel di bordo vicini
 * (centinaia di punti invece di uno), spostata di mezzo pixel verso l'esterno; gli angoli sono gli incroci.
 */
function refine(quad: Pt[], edge: Pt[]): Pt[] {
  const c = { x: quad.reduce((s, q) => s + q.x, 0) / 4, y: quad.reduce((s, q) => s + q.y, 0) / 4 };
  const lines: { n: Pt; d: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const len = dist(a, b);
    if (len < 4) return quad;
    const tx = (b.x - a.x) / len, ty = (b.y - a.y) / len;
    // solo i punti vicini al lato e lontani dagli angoli (lì il bordo è arrotondato)
    const pts = edge.filter((p) => {
      const t = (p.x - a.x) * tx + (p.y - a.y) * ty;
      const off = Math.abs((p.x - a.x) * ty - (p.y - a.y) * tx);
      return t > len * 0.12 && t < len * 0.88 && off < Math.max(2.5, len * 0.04);
    });
    if (pts.length < 6) return quad;
    const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of pts) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); // direzione della retta
    let n = { x: -Math.sin(ang), y: Math.cos(ang) };
    if ((c.x - mx) * n.x + (c.y - my) * n.y > 0) n = { x: -n.x, y: -n.y }; // normale verso l'esterno
    lines.push({ n, d: mx * n.x + my * n.y + 0.5 });
  }
  const out: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const l1 = lines[(i + 3) % 4], l2 = lines[i];
    const det = l1.n.x * l2.n.y - l1.n.y * l2.n.x;
    if (Math.abs(det) < 1e-6) return quad;
    out.push({ x: (l1.d * l2.n.y - l2.d * l1.n.y) / det, y: (l1.n.x * l2.d - l2.n.x * l1.d) / det });
  }
  // sicurezza: se l'affinamento sposta troppo un angolo, teniamo quello grezzo
  return out.every((p, i) => dist(p, quad[i]) < 6) ? out : quad;
}

export type SheetFound = { corners: Pt[]; fill: number; ratio: number };

/**
 * Cerca il foglio: la macchia chiara e poco colorata più "rettangolare", con proporzioni da A4 o da carta.
 * `px` è la foto rimpicciolita (lato lungo 500-700 px). Gli angoli tornano in pixel di `px`.
 */
export function findSheet(px: Pixels, ref: Reference = REFERENCES.a4): SheetFound | null {
  const { data, width: w, height: h } = px;
  const n = w * h;
  const val = new Uint8Array(n), light = new Uint8Array(n);
  const border: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    val[i] = mx;
    const x = i % w, y = (i / w) | 0;
    if (x < 3 || y < 3 || x >= w - 3 || y >= h - 3) border.push(mx);
    light[i] = mx - mn < 0.14 * mx ? 1 : 0; // poco colorato
  }
  const bg = median(border);
  const thr = Math.max(150, bg + 0.4 * (255 - bg));
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = light[i] && val[i] >= thr ? 1 : 0;

  const label = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  const target = ref.long / ref.short;
  let best: SheetFound | null = null, bestScore = 0;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || label[s] !== -1) continue;
    let head = 0, tail = 0, touches = false;
    queue[tail++] = s; label[s] = s;
    const pts: Pt[] = [];
    while (head < tail) {
      const i = queue[head++];
      const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      // per gli angoli bastano i pixel di bordo della macchia
      if (!mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) pts.push({ x, y });
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= n || !mask[j] || label[j] !== -1) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        label[j] = s; queue[tail++] = j;
      }
    }
    const area = tail;
    if (touches || area < n * 0.004 || pts.length < 8) continue;
    const quad = quadOf(pts);
    const qa = polyArea(quad);
    if (!qa) continue;
    const fill = area / qa;
    const sides = [dist(quad[0], quad[1]), dist(quad[1], quad[2]), dist(quad[2], quad[3]), dist(quad[3], quad[0])];
    const a = (sides[0] + sides[2]) / 2, b = (sides[1] + sides[3]) / 2;
    const ratio = Math.max(a, b) / Math.min(a, b);
    const ratioErr = Math.abs(ratio - target) / target;
    if (fill < 0.88 || fill > 1.08 || ratioErr > 0.22) continue;
    const score = fill * (1 - ratioErr) * Math.sqrt(area);
    if (score > bestScore) { bestScore = score; best = { corners: refine(quad, pts), fill, ratio }; }
  }
  return best;
}

// ---------------- 2. prospettiva ----------------

/** Omografia 3x3 che porta 4 punti `src` su 4 punti `dst`. */
export function homography(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // eliminazione di Gauss con pivot
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return [...h, 1];
}

export function project(H: number[], p: Pt): Pt {
  const d = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / d, y: (H[3] * p.x + H[4] * p.y + H[5]) / d };
}

export type SheetFrame = {
  toMm: number[]; fromMm: number[]; widthMm: number; heightMm: number;
  pxPerMm: number;   // densità media del foglio nella foto
  skew: number;      // 0 = foto perfettamente dall'alto; 0,2 = lati opposti diversi del 20%
};

/** Sistema di riferimento del foglio: angoli in pixel → millimetri veri. */
export function sheetFrame(corners: Pt[], ref: Reference = REFERENCES.a4): SheetFrame {
  const c = orderCorners(corners);
  const top = dist(c[0], c[1]), right = dist(c[1], c[2]), bottom = dist(c[2], c[3]), left = dist(c[3], c[0]);
  const landscape = top + bottom > left + right;
  const W = landscape ? ref.long : ref.short, Hm = landscape ? ref.short : ref.long;
  const dst = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: Hm }, { x: 0, y: Hm }];
  const skew = Math.max(Math.abs(top - bottom) / Math.max(top, bottom), Math.abs(left - right) / Math.max(left, right));
  return {
    toMm: homography(c, dst), fromMm: homography(dst, c), widthMm: W, heightMm: Hm,
    pxPerMm: ((top + bottom) / 2 / W + (left + right) / 2 / Hm) / 2, skew,
  };
}

/**
 * Raddrizza il ritaglio (RGBA, stessa inquadratura della foto ma scala `k` = larghezza ritaglio / larghezza foto).
 * Ritorna i pixel raddrizzati e quanti pixel fanno un centimetro. Il foglio viene cancellato dal ritaglio.
 */
export function rectify(cut: Pixels, k: number, frame: SheetFrame, maxSide = 1400): { px: Pixels; pxPerCm: number } {
  const { data, width: w, height: h } = cut;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error("Nel ritaglio non c'è il capo");
  // Il capo va tenuto dritto rispetto alla foto, non rispetto al foglio (che può essere un po' girato):
  // giriamo i millimetri in modo che la verticale della foto, al centro del capo, resti verticale.
  const mid = { x: (x0 + x1) / 2 / k, y: (y0 + y1) / 2 / k };
  const a = project(frame.toMm, mid), b = project(frame.toMm, { x: mid.x, y: mid.y + 50 });
  const th = Math.atan2(b.x - a.x, b.y - a.y);
  const cos = Math.cos(th), sin = Math.sin(th);
  const rot = (p: Pt): Pt => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });     // mm foglio → mm dritti
  const unrot = (p: Pt): Pt => ({ x: p.x * cos + p.y * sin, y: -p.x * sin + p.y * cos });  // inverso
  const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
    .map((p) => rot(project(frame.toMm, { x: p.x / k, y: p.y / k })));
  const mx0 = Math.min(...corners.map((p) => p.x)) - 5, mx1 = Math.max(...corners.map((p) => p.x)) + 5;
  const my0 = Math.min(...corners.map((p) => p.y)) - 5, my1 = Math.max(...corners.map((p) => p.y)) + 5;
  let s = frame.pxPerMm * k; // pixel di uscita per millimetro: stessa risoluzione del ritaglio
  s = Math.min(s, maxSide / (mx1 - mx0), maxSide / (my1 - my0));
  const W = Math.round((mx1 - mx0) * s), H = Math.round((my1 - my0) * s);
  const out = new Uint8ClampedArray(W * H * 4);
  const pad = 12; // il foglio più poco più di un centimetro intorno: via, se lo scontorno l'ha tenuto
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const mm = unrot({ x: mx0 + u / s, y: my0 + v / s });
      if (mm.x > -pad && mm.x < frame.widthMm + pad && mm.y > -pad && mm.y < frame.heightMm + pad) continue;
      const p = project(frame.fromMm, mm);
      const sx = p.x * k, sy = p.y * k;
      const xi = Math.floor(sx), yi = Math.floor(sy);
      if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) continue;
      const fx = sx - xi, fy = sy - yi;
      const o = (v * W + u) * 4;
      const i00 = (yi * w + xi) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
      for (let ch = 0; ch < 4; ch++) {
        out[o + ch] = (data[i00 + ch] * (1 - fx) + data[i10 + ch] * fx) * (1 - fy)
          + (data[i01 + ch] * (1 - fx) + data[i11 + ch] * fx) * fy;
      }
    }
  }
  return { px: { data: out, width: W, height: H }, pxPerCm: s * 10 };
}

// ---------------- 3. le misure ----------------

type Mask = { m: Uint8Array; w: number; h: number };

/** La sagoma più grande (via le briciole che lo scontorno a volte lascia). */
export function mainShape(px: Pixels): Mask & { top: number; bottom: number; left: number; right: number } {
  const { data, width: w, height: h } = px;
  const n = w * h;
  const on = new Uint8Array(n);
  for (let i = 0; i < n; i++) on[i] = data[i * 4 + 3] > 128 ? 1 : 0;
  const label = new Int32Array(n).fill(0);
  const queue = new Int32Array(n);
  let bestLabel = 0, bestSize = 0, next = 1;
  for (let s = 0; s < n; s++) {
    if (!on[s] || label[s]) continue;
    let head = 0, tail = 0;
    queue[tail++] = s; label[s] = next;
    while (head < tail) {
      const i = queue[head++], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || !on[j] || label[j]) continue;
        label[j] = next; queue[tail++] = j;
      }
    }
    if (tail > bestSize) { bestSize = tail; bestLabel = next; }
    next++;
  }
  const m = new Uint8Array(n);
  let top = h, bottom = -1, left = w, right = -1;
  for (let i = 0; i < n; i++) {
    if (label[i] !== bestLabel || !bestLabel) continue;
    m[i] = 1;
    const x = i % w, y = (i / w) | 0;
    if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x;
  }
  return { m, w, h, top, bottom, left, right };
}

/** Tratto pieno della riga y che contiene la colonna x (0 se x è vuota). */
function runAt(k: Mask, y: number, x: number): [number, number] | null {
  const row = y * k.w;
  if (!k.m[row + x]) return null;
  let a = x, b = x;
  while (a > 0 && k.m[row + a - 1]) a--;
  while (b < k.w - 1 && k.m[row + b + 1]) b++;
  return [a, b];
}

function rowRuns(k: Mask, y: number): [number, number][] {
  const out: [number, number][] = [];
  const row = y * k.w;
  for (let x = 0; x < k.w; x++) {
    if (!k.m[row + x]) continue;
    const a = x;
    while (x < k.w - 1 && k.m[row + x + 1]) x++;
    out.push([a, x]);
  }
  return out;
}

const round05 = (cm: number) => Math.round(cm * 2) / 2;

export type Slot = "top" | "strato" | "giacca" | "capospalla" | "sotto" | "cravatta" | "scarpe" | "accessorio";

/**
 * Misure stimate in cm, "da steso". Per i capi sopra servono le maniche aperte, staccate dal corpo;
 * per i pantaloni le gambe stese e accostate, non sovrapposte.
 */
export function estimate(px: Pixels, pxPerCm: number, slot: Slot): Record<string, number> {
  const k = mainShape(px);
  if (k.bottom < 0) return {};
  const cm = (p: number) => p / pxPerCm;
  const height = k.bottom - k.top + 1;
  const out: Record<string, number> = {};

  if (slot === "top" || slot === "strato" || slot === "giacca" || slot === "capospalla") {
    // centro del busto: mediana dei pixel pieni nella parte bassa
    const xs: number[] = [];
    for (let y = Math.round(k.bottom - height * 0.15); y <= k.bottom; y++)
      for (let x = k.left; x <= k.right; x++) if (k.m[y * k.w + x]) xs.push(x);
    const cx = Math.round(median(xs));
    const band = Math.max(2, Math.round(2 * pxPerCm));
    let top = k.bottom, bottom = k.top;
    for (let x = cx - band; x <= cx + band; x++) for (let y = k.top; y <= k.bottom; y++) {
      if (!k.m[y * k.w + x]) continue;
      if (y < top) top = y; if (y > bottom) bottom = y;
    }
    out.lunghezza = round05(cm(bottom - top + 1));
    // petto: dal fondo verso l'alto il busto ha larghezza quasi costante; all'ascella si allarga di colpo (manica)
    const width = (y: number) => { const r = runAt(k, y, cx); return r ? r[1] - r[0] + 1 : 0; };
    const ref = median(Array.from({ length: Math.max(1, Math.round(height * 0.12)) }, (_, i) => width(Math.round(top + (bottom - top) * 0.7) + i)));
    let armpit = -1;
    for (let y = Math.round(top + (bottom - top) * 0.6); y > top + (bottom - top) * 0.12; y--) {
      if (width(y) > ref * 1.3 && width(y - 1) > ref * 1.3) { armpit = y; break; }
    }
    if (armpit > 0 && ref > 0) {
      const from = armpit + Math.round(2 * pxPerCm), to = armpit + Math.round(5 * pxPerCm);
      const ws = [];
      for (let y = from; y <= to && y <= bottom; y++) ws.push(width(y));
      const chest = median(ws);
      if (chest > 0) out.petto = round05(cm(chest));
    }
  } else if (slot === "sotto") {
    out.lunghezza = round05(cm(height));
    const waist: number[] = [];
    for (let y = k.top + Math.round(1 * pxPerCm); y <= k.top + Math.round(4 * pxPerCm); y++) {
      const runs = rowRuns(k, y);
      if (runs.length) waist.push(runs[runs.length - 1][1] - runs[0][0] + 1);
    }
    if (waist.length) out.vita = round05(cm(median(waist)));
    // cavallo: scendendo dal centro, la prima riga in cui fra le gambe c'è vuoto (per almeno 1 cm sotto)
    const cx = Math.round((k.left + k.right) / 2);
    const need = Math.round(1 * pxPerCm);
    let crotch = -1;
    for (let y = k.top + Math.round(height * 0.15); y < k.bottom - need; y++) {
      let empty = true;
      for (let d = 0; d < need && empty; d += 2) if (k.m[(y + d) * k.w + cx]) empty = false;
      if (empty) { crotch = y; break; }
    }
    if (crotch > 0) out.interno_gamba = round05(cm(k.bottom - crotch));
    const hem: number[] = [];
    for (let y = k.bottom - Math.round(3 * pxPerCm); y <= k.bottom - Math.round(1 * pxPerCm); y++) {
      const runs = rowRuns(k, y).filter(([a, b]) => b - a > pxPerCm * 5);
      if (runs.length >= 2) hem.push(runs[0][1] - runs[0][0] + 1);
    }
    if (hem.length) out.fondo = round05(cm(median(hem)));
  } else if (slot === "cravatta") {
    const vertical = height >= k.right - k.left;
    out.lunghezza = round05(cm(vertical ? height : k.right - k.left + 1));
    let widest = 0;
    if (vertical) for (let y = k.top; y <= k.bottom; y++) {
      const runs = rowRuns(k, y);
      for (const [a, b] of runs) widest = Math.max(widest, b - a + 1);
    }
    if (widest) out.larghezza = round05(cm(widest));
  }
  return out;
}

/** Persona scontornata: riga della testa, riga dei piedi, centro del corpo (in pixel di `px`). */
export function bodyBox(px: Pixels): { top: number; bottom: number; cx: number } | null {
  const k = mainShape(px);
  if (k.bottom < 0) return null;
  const minRun = Math.max(2, Math.round(px.width * 0.004)); // ignora i capelli sparsi e le briciole
  const count = (y: number) => { let c = 0; for (let x = k.left; x <= k.right; x++) c += k.m[y * k.w + x]; return c; };
  let top = k.top, bottom = k.bottom;
  while (top < bottom && count(top) < minRun) top++;
  while (bottom > top && count(bottom) < minRun) bottom--;
  const xs: number[] = [];
  for (let y = top; y <= bottom; y += 2) for (let x = k.left; x <= k.right; x += 2) if (k.m[y * k.w + x]) xs.push(x);
  return { top, bottom, cx: median(xs) };
}
