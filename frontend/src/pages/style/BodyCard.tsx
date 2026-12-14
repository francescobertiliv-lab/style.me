import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Camera } from "lucide-react";
import { api } from "@/lib/api";
import { cutout, resize } from "@/lib/image";
import { bodyBox } from "@/lib/measure";
import { media } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, inputCls } from "@/components/Section";

export type BodyPhoto = { photo: string; top: number; bottom: number; cx: number; px_cm: number };
type View = "fronte" | "profilo";

// Circonferenze del corpo, in cm (quelle che prende la sarta).
const BODY: [string, string][] = [
  ["spalle", "Spalle (da spalla a spalla, dietro)"], ["petto", "Petto (giro, nel punto più ampio)"],
  ["vita", "Vita (giro, dove porti i pantaloni)"], ["fianchi", "Fianchi (giro)"],
  ["interno_gamba", "Interno gamba (dal cavallo a terra, scalzo)"], ["manica", "Braccio (dalla spalla al polso)"],
  ["collo", "Collo (giro)"],
];

export function BodyMeasures({ value, onChange }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {BODY.map(([k, label]) => (
        <Field key={k} label={label}>
          <input className={inputCls} inputMode="decimal" value={value[k] ?? ""} placeholder="cm" onChange={(e) => {
            const raw = e.target.value.replace(",", ".");
            const next = { ...value };
            if (raw === "") delete next[k];
            else if (!Number.isNaN(Number(raw))) next[k] = Number(raw);
            onChange(next);
          }} />
        </Field>
      ))}
    </div>
  );
}

/** Foto intera di fronte e di profilo: l'app trova testa e piedi; se sbaglia, sposti le due linee. */
export function BodyPhotos({ height, photos, onSaved }: {
  height: number | null; photos: Partial<Record<View, BodyPhoto>>; onSaved: () => void;
}) {
  return (
    <Card><CardContent className="space-y-3 pt-4">
      <p className="font-medium">Le tue foto</p>
      <p className="text-xs text-muted-foreground">
        Servono per vedere i capi addosso, in scala. Scalzo, vestiti aderenti, telefono a 1 m da terra e a 3 m da te.{" "}
        <Link to="/guida-foto#corpo" className="underline">Guida</Link>
      </p>
      {!height && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">Prima scrivi la tua altezza qui sopra e salva: è la scala delle foto.</p>}
      <div className="grid grid-cols-2 gap-3">
        {(["fronte", "profilo"] as View[]).map((v) => (
          <OnePhoto key={v} view={v} saved={photos[v]} disabled={!height} onSaved={onSaved} />
        ))}
      </div>
    </CardContent></Card>
  );
}

function OnePhoto({ view, saved, disabled, onSaved }: { view: View; saved?: BodyPhoto; disabled: boolean; onSaved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ blob: Blob; url: string; w: number; h: number; top: number; bottom: number; cx: number } | null>(null);
  const [msg, setMsg] = useState("");

  async function pick(file: File) {
    setMsg("Preparo la foto…");
    try {
      const photo = await resize(file);
      const bmp = await createImageBitmap(photo);
      let box = { top: bmp.height * 0.04, bottom: bmp.height * 0.97, cx: bmp.width / 2 };
      const cut = await cutout(photo, setMsg);
      if (cut) {
        const cb = await createImageBitmap(cut);
        const c = document.createElement("canvas");
        c.width = cb.width; c.height = cb.height;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(cb, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        const found = bodyBox({ data: d.data, width: d.width, height: d.height });
        const f = bmp.width / cb.width;
        if (found) box = { top: found.top * f, bottom: found.bottom * f, cx: found.cx * f };
      }
      setDraft({ blob: photo, url: URL.createObjectURL(photo), w: bmp.width, h: bmp.height, ...box });
      setMsg(cut ? "Controlla le due linee: testa e pianta dei piedi. Se non sono giuste, spostale." : "Non riesco a trovarti nella foto: sposta tu le due linee su testa e piedi.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function save() {
    if (!draft) return;
    const form = new FormData();
    form.append("view", view);
    form.append("photo", draft.blob, `${view}.jpg`);
    form.append("top", String(Math.round(draft.top)));
    form.append("bottom", String(Math.round(draft.bottom)));
    form.append("cx", String(Math.round(draft.cx)));
    try {
      await api.post("/profile/body-photo", form);
      URL.revokeObjectURL(draft.url);
      setDraft(null);
      setMsg("");
      onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const label = view === "fronte" ? "Di fronte" : "Di profilo";
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {draft ? (
        <>
          <div className="relative overflow-hidden rounded-md border border-border bg-muted">
            <img src={draft.url} alt={label} className="w-full" />
            <span className="absolute inset-x-0 h-0.5 bg-red-500" style={{ top: `${(100 * draft.top) / draft.h}%` }} />
            <span className="absolute inset-x-0 h-0.5 bg-red-500" style={{ top: `${(100 * draft.bottom) / draft.h}%` }} />
          </div>
          <label className="block text-[11px]">Testa
            <input type="range" min={0} max={draft.h * 0.5} value={draft.top} className="w-full"
              onChange={(e) => setDraft({ ...draft, top: Number(e.target.value) })} />
          </label>
          <label className="block text-[11px]">Piedi
            <input type="range" min={draft.h * 0.5} max={draft.h} value={draft.bottom} className="w-full"
              onChange={(e) => setDraft({ ...draft, bottom: Number(e.target.value) })} />
          </label>
          <div className="flex gap-1">
            <Button size="sm" className="flex-1" onClick={save}>Salva</Button>
            <Button size="sm" variant="ghost" onClick={() => { URL.revokeObjectURL(draft.url); setDraft(null); setMsg(""); }}>Annulla</Button>
          </div>
        </>
      ) : saved ? (
        <button onClick={() => input.current?.click()} disabled={disabled} className="block w-full">
          <img src={media(saved.photo)} alt={label} className="w-full rounded-md border border-border" />
          <span className="text-[11px] underline">Rifai</span>
        </button>
      ) : (
        <Button variant="outline" className="w-full" disabled={disabled} onClick={() => input.current?.click()}>
          <Camera className="h-4 w-4" />{label}
        </Button>
      )}
      {msg && <p className="text-[11px] leading-tight text-muted-foreground">{msg}</p>}
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) pick(e.target.files[0]); e.target.value = ""; }} />
    </div>
  );
}
