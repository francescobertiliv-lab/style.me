import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { type Garment } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { media } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Empty, Field, PageTitle, inputCls } from "@/components/Section";
import type { BodyPhoto } from "./BodyCard";

type Prof = { height_cm: number | null; body: Record<string, number>; body_photos: Partial<Record<"fronte" | "profilo", BodyPhoto>> };

// Ordine dal basso verso l'alto: i pantaloni sotto la camicia, la giacca sopra a tutto.
const LAYER: Record<string, number> = { scarpe: 0, sotto: 1, top: 2, cravatta: 3, strato: 4, giacca: 5, capospalla: 6, accessorio: 7 };
// Un capo steso è più largo di come appare addosso: il tessuto gira intorno al corpo.
// Per busto e fianchi la parte che si vede di fronte è circa il 72% della larghezza da steso.
const WORN_WIDTH = 0.72;

/** Altezza da terra (in cm) del bordo alto del capo, se non lo sposti tu. Proporzioni medie del corpo maschile. */
function topFromFloor(g: Garment, height: number, body: Record<string, number>): number {
  switch (g.slot) {
    case "sotto": {
      const inseam = body.interno_gamba ?? height * 0.45;
      const rise = g.measures?.lunghezza && g.measures?.interno_gamba ? g.measures.lunghezza - g.measures.interno_gamba : height * 0.15;
      return inseam + rise;
    }
    case "giacca": case "capospalla": return height * 0.87;
    default: return height * 0.865; // colletto: alla base del collo
  }
}

/** Pixel per cm del ritaglio: dalla foto col foglio A4, o dalla lunghezza misurata. */
function garmentScale(g: Garment, natural: { w: number; h: number } | undefined): number | null {
  if (g.cutout_px_cm) return g.cutout_px_cm;
  if (natural && g.measures?.lunghezza) return natural.h / g.measures.lunghezza;
  return null;
}

export default function FitView() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const extra = (params.get("con") ?? "").split(",").filter(Boolean);
  const ids = Array.from(new Set([id!, ...extra]));
  const { data: p } = useApi<Prof>("/profile");
  const { data: all } = useApi<Garment[]>("/garments");
  const [photoSize, setPhotoSize] = useState<{ w: number; h: number } | null>(null);
  const [natural, setNatural] = useState<Record<number, { w: number; h: number }>>({});
  const [offset, setOffset] = useState<Record<number, { x: number; y: number }>>({});
  const [worn, setWorn] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ gid: number; x: number; y: number; ox: number; oy: number } | null>(null);

  const front = p?.body_photos?.fronte;
  if (!p || !all) return null;
  if (!p.height_cm || !front) {
    return (
      <div>
        <PageTitle title="Addosso" back />
        <Empty>
          Per vedere i capi addosso servono la tua altezza e una tua foto intera di fronte.{" "}
          <Link to="/stile/profilo" className="underline">Vai al profilo</Link>
        </Empty>
      </div>
    );
  }

  const pieces = ids.map((x) => all.find((g) => String(g.id) === x)).filter((g): g is Garment => !!g && !!g.cutout)
    .sort((a, b) => (LAYER[a.slot] ?? 9) - (LAYER[b.slot] ?? 9));
  const shown = box.current?.clientWidth ?? 0;
  const ds = photoSize && shown ? shown / photoSize.w : 0; // pixel a schermo per pixel della foto
  const unscaled = pieces.filter((g) => !garmentScale(g, natural[g.id]));

  function onDown(e: React.PointerEvent, gid: number) {
    const o = offset[gid] ?? { x: 0, y: 0 };
    drag.current = { gid, x: e.clientX, y: e.clientY, ox: o.x, oy: o.y };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !ds) return;
    setOffset((o) => ({ ...o, [d.gid]: { x: d.ox + (e.clientX - d.x) / ds, y: d.oy + (e.clientY - d.y) / ds } }));
  }

  const others = all.filter((g) => g.cutout && !ids.includes(String(g.id)) && g.slot !== "accessorio");

  return (
    <div className="space-y-3">
      <PageTitle title="Addosso" back />
      <div ref={box} className="relative touch-none select-none overflow-hidden rounded-lg border border-border bg-muted"
        onPointerMove={onMove} onPointerUp={() => (drag.current = null)}>
        <img src={media(front.photo)} alt="Tu" className="w-full"
          onLoad={(e) => setPhotoSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        {ds > 0 && pieces.map((g) => {
          const nat = natural[g.id];
          const gpx = garmentScale(g, nat);
          const o = offset[g.id] ?? { x: 0, y: 0 };
          // dimensioni del capo in pixel della tua foto: cm del capo × pixel per cm della tua foto
          const k = gpx && nat ? front.px_cm / gpx : 0;
          const squeeze = worn && g.slot !== "cravatta" && g.slot !== "scarpe" ? WORN_WIDTH : 1;
          const w = nat ? nat.w * k * squeeze : 0, h = nat ? nat.h * k : 0;
          const top = g.slot === "scarpe" ? front.bottom - h : front.bottom - topFromFloor(g, p.height_cm!, p.body) * front.px_cm;
          return (
            <img key={g.id} src={media(g.cutout)} alt={g.name} draggable={false}
              onLoad={(e) => { const t = e.currentTarget; setNatural((n) => ({ ...n, [g.id]: { w: t.naturalWidth, h: t.naturalHeight } })); }}
              onPointerDown={(e) => onDown(e, g.id)}
              className="absolute cursor-grab"
              style={k ? {
                left: (front.cx - w / 2 + o.x) * ds, top: (top + o.y) * ds, width: w * ds, height: h * ds, opacity: 0.93,
              } : { left: 0, top: 0, width: 1, height: 1, opacity: 0 }} />
          );
        })}
      </div>
      {unscaled.length > 0 && (
        <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">
          Non so la scala di: {unscaled.map((g) => g.name).join(", ")}. Rifai la foto col foglio A4 o scrivi la lunghezza nella scheda.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Le lunghezze sono in scala vera: vedi dove arriva la giacca, la manica, l'orlo. La larghezza è una stima, perché il capo è
        fotografato steso. Non si vedono le pieghe del tessuto: quelle arrivano con il 3D. Trascina un capo per spostarlo.
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={worn} onChange={(e) => setWorn(e.target.checked)} />Larghezza da indossato</label>
        {Object.keys(offset).length > 0 && <Button size="sm" variant="ghost" onClick={() => setOffset({})}>Rimetti a posto</Button>}
      </div>
      <Field label="Aggiungi un capo">
        <select className={inputCls} value="" onChange={(e) => {
          if (!e.target.value) return;
          setParams({ con: [...extra, e.target.value].join(",") }, { replace: true });
        }}>
          <option value="">Scegli…</option>
          {others.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </Field>
      {extra.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {extra.map((x) => {
            const g = all.find((y) => String(y.id) === x);
            return g ? (
              <button key={x} className="rounded-full border border-border bg-card px-3 py-1 text-xs"
                onClick={() => setParams({ con: extra.filter((y) => y !== x).join(",") }, { replace: true })}>
                {g.name} ✕
              </button>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}
