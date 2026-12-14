// Dalla foto del Rullino al capo pronto da caricare: rimpicciolisce, scontorna, trova il foglio A4,
// raddrizza e stima le misure. Tutto sul telefono: al server arrivano solo foto e ritaglio.
import { cutout, resize } from "./image";
import { REFERENCES, estimate, findSheet, rectify, sheetFrame, type Pixels, type Slot } from "./measure";

export type Prepared = {
  photo: Blob;
  cutout: Blob | null;
  pxPerCm: number | null;
  measures: Record<string, Record<string, number>> | null; // per gruppo: top, sotto, cravatta
  sheet: "trovato" | "assente" | "storto" | "spento";
};

async function pixels(blob: Blob, maxSide?: number): Promise<Pixels> {
  const bmp = await createImageBitmap(blob);
  const scale = maxSide ? Math.min(1, maxSide / Math.max(bmp.width, bmp.height)) : 1;
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height };
}

function toBlob(px: Pixels): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = px.width;
  c.height = px.height;
  c.getContext("2d")!.putImageData(new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0);
  return new Promise((ok) => c.toBlob((b) => ok(b!), "image/png"));
}

const GROUPS: Slot[] = ["top", "sotto", "cravatta"];
// Oltre questa inclinazione la stima peggiora troppo: meglio rifare la foto più dall'alto.
export const MAX_SKEW = 0.12;

export async function preparePhoto(file: Blob, opts: { cut: boolean; sheet: boolean; slot?: Slot | null;
  reference?: "a4" | "carta"; onStep?: (msg: string) => void }): Promise<Prepared> {
  const photo = await resize(file);
  const cut = opts.cut ? await cutout(photo, opts.onStep) : null;
  const out: Prepared = { photo, cutout: cut, pxPerCm: null, measures: null, sheet: opts.sheet ? "assente" : "spento" };
  if (!opts.sheet || !cut) return out;
  opts.onStep?.("Cerco il foglio…");
  const ref = REFERENCES[opts.reference ?? "a4"];
  const full = await createImageBitmap(photo);
  const small = await pixels(photo, 1000);
  const found = findSheet(small, ref);
  if (!found) return out;
  const f = full.width / small.width;
  const frame = sheetFrame(found.corners.map((p) => ({ x: p.x * f, y: p.y * f })), ref);
  out.sheet = frame.skew > MAX_SKEW ? "storto" : "trovato";
  opts.onStep?.("Raddrizzo e misuro…");
  const cutPx = await pixels(cut);
  const { px, pxPerCm } = rectify(cutPx, cutPx.width / full.width, frame);
  out.cutout = await toBlob(px);
  out.pxPerCm = pxPerCm;
  const groups = opts.slot ? [opts.slot] : GROUPS;
  out.measures = Object.fromEntries(groups.map((g) => [g, estimate(px, pxPerCm, g)]));
  return out;
}

/** Il gruppo di misure di un tipo di capo. */
export function measureGroup(slot: string): Slot | null {
  if (["top", "strato", "giacca", "capospalla"].includes(slot)) return "top";
  if (slot === "sotto" || slot === "cravatta") return slot;
  return null;
}
