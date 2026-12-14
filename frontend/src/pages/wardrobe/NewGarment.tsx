import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Camera } from "lucide-react";
import { api } from "@/lib/api";
import { preparePhoto } from "@/lib/garmentPhoto";
import { media } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/Section";
import { GarmentForm, toPayload, type GarmentDraft } from "./GarmentForm";

type Upload = {
  photo: string; cutout: string;
  proposal: { color_hex: string; color_family: string; colors: { hex: string; share: number }[]; pattern: string;
    category_id: number | null; formality: number; weight: number; name?: string; material?: string; source: string;
    measures: Record<string, number>; measures_est: Record<string, number>; measures_raw: string | null; cutout_px_cm: number | null };
};

export default function NewGarment() {
  const [step, setStep] = useState<"foto" | "lavoro" | "dati">("foto");
  const [msg, setMsg] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<GarmentDraft | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wishlistId = params.get("desiderio");
  const presetCategory = params.get("categoria");  // dal primo avvio: so già cosa stai fotografando
  const after = params.get("dopo");
  const presetSet = params.get("completo") ?? "";

  async function onFile(file: File) {
    try {
      await prepare(file);
    } catch (e) {
      setStep("foto");
      setMsg((e as Error).message);
    }
  }

  async function prepare(file: File) {
    setStep("lavoro");
    setMsg("Preparo la foto…");
    const p = await preparePhoto(file, { cut: true, sheet: true, onStep: setMsg });
    setNote(p.sheet === "assente" ? "Non ho visto il foglio A4: niente misure dalla foto. Puoi scriverle tu."
      : p.sheet === "storto" ? "La foto è presa di sbieco: le misure sono poco affidabili. Controllale." : "");
    setMsg("Leggo colori e tessuto…");
    const form = new FormData();
    form.append("photo", p.photo, "foto.jpg");
    if (p.cutout) form.append("cutout", p.cutout, "ritaglio.png");
    if (p.pxPerCm) form.append("px_cm", String(p.pxPerCm));
    if (p.measures) form.append("measures_est", JSON.stringify(p.measures));
    const up = await api.post<Upload>("/garments/photo", form);
    const cities = await api.get<{ id: number; is_home: number }[]>("/cities");
    const pr = up.proposal;
    setDraft({
      name: pr.name ?? "", category_id: presetCategory ? Number(presetCategory) : pr.category_id ?? "", color_hex: pr.color_hex,
      color_family: pr.color_family, colors: pr.colors, pattern: pr.pattern, formality: pr.formality, weight: pr.weight,
      material: pr.material ?? "", rain_ok: 1, rain_gear: 0, set_key: presetSet, size: "", brand: "", price_eur: "", status: "pulito",
      city_id: cities.find((c) => c.is_home)?.id ?? cities[0].id, photo: up.photo, cutout: up.cutout, notes: "",
      measures: pr.measures, measures_hand: [], measures_est: pr.measures_est, measures_raw: pr.measures_raw,
      cutout_px_cm: pr.cutout_px_cm,
    });
    setStep("dati");
  }

  async function save(d: GarmentDraft) {
    const r = await api.post<{ id: number }>(`/garments${wishlistId ? `?wishlist_id=${wishlistId}` : ""}`, toPayload(d));
    navigate(after?.startsWith("/") ? after : `/guardaroba/${r.id}`, { replace: true });
  }

  return (
    <div>
      <PageTitle title="Nuovo capo" back />
      {step === "foto" && (
        <div className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">
            Stendi il capo su un fondo uniforme, metti un foglio A4 accanto e scatta dall'alto.{" "}
            <Link to="/guida-foto" className="underline">Guida passo passo</Link>
          </p>
          <input ref={input} type="file" accept="image/*" className="hidden"
            onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <Button className="w-full" onClick={() => input.current?.click()}><Camera className="h-4 w-4" />Scatta o scegli la foto</Button>
          {msg && <p className="text-sm text-destructive">Non sono riuscito a caricare la foto: {msg}</p>}
          <p className="text-xs text-muted-foreground">La prima volta lo scontorno scarica il modello sul telefono: ci vuole qualche secondo in più.</p>
        </div>
      )}
      {step === "lavoro" && <p className="py-10 text-center text-muted-foreground">{msg}</p>}
      {step === "dati" && draft && (
        <div className="space-y-4">
          <img src={media(draft.cutout)} alt="Ritaglio" className="mx-auto h-56 object-contain" />
          <p className="text-sm text-muted-foreground">Ti propongo questi dati. Correggi quello che non va.</p>
          {note && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">{note}</p>}
          <GarmentForm initial={draft} onSubmit={save} submitLabel="Aggiungi al guardaroba" />
        </div>
      )}
    </div>
  );
}
