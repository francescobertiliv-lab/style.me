import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ImagePlus, Ruler, X } from "lucide-react";
import { type Category, type City } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { clearDone, connectionKind, enqueue, getWifiOnly, remove, retryFailed, setWifiOnly, subscribe, type Job } from "@/lib/queue";
import type { Slot } from "@/lib/measure";
import { cn, media } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, PageTitle, inputCls } from "@/components/Section";

const SHEET_LABEL: Record<string, string> = {
  trovato: "", assente: "foglio non trovato: niente misure", storto: "foto storta: misure poco affidabili", spento: "",
};

/** Importa in serie: selezioni tante foto dal Rullino, l'app le lavora una per una e le carica anche se la rete va e viene. */
export default function Import() {
  const { data: cats } = useApi<Category[]>("/categories");
  const { data: cities } = useApi<City[]>("/cities");
  const { data: cal } = useApi<{ vision: boolean }>("/measures/calibration");
  const [cat, setCat] = useState<number | "auto" | null>(null);
  const [city, setCity] = useState<number | "">("");
  const [cut, setCut] = useState(true);
  const [sheet, setSheet] = useState(true);
  const [reference, setReference] = useState<"a4" | "carta">("a4");
  const [wifi, setWifi] = useState(getWifiOnly());
  const [jobs, setJobs] = useState<Job[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => subscribe(setJobs), []);

  const busy = jobs.some((j) => j.state === "attesa" || j.state === "lavoro" || j.state === "invio");
  const done = jobs.filter((j) => j.state === "fatto").length;
  const failed = jobs.filter((j) => j.state === "errore");
  const current = jobs.find((j) => j.state === "lavoro" || j.state === "invio") ?? jobs.find((j) => j.state === "attesa" && j.step);
  const chosen = typeof cat === "number" ? cats?.find((c) => c.id === cat) : null;
  const knowsWifi = connectionKind() !== "sconosciuta";

  async function pick(files: FileList | null) {
    if (!files?.length || cat === null) return;
    await enqueue(Array.from(files), {
      category_id: typeof cat === "number" ? cat : null, slot: (chosen?.slot as Slot) ?? null,
      city_id: city || null, cut, sheet: sheet && cut, reference,
    });
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Importa in serie" back />
      {!jobs.length && (
        <p className="text-sm text-muted-foreground">
          Scegli il tipo di capo e seleziona dal Rullino tutte le foto di quel tipo, anche 50 insieme.
          Nome, colore, tessuto e misure li propongo io; dopo li controlli in “Da sistemare”.{" "}
          <Link to="/guida-foto" className="underline">Come fare le foto</Link>
        </p>
      )}

      <Field label="Che cosa importi">
        <div className="flex flex-wrap gap-2">
          {cal?.vision && (
            <button onClick={() => setCat("auto")}
              className={cn("rounded-full border px-3 py-1 text-sm", cat === "auto" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              Capi misti: decide l'app
            </button>
          )}
          {cats?.map((c) => (
            <button key={c.id} onClick={() => setCat(c.id)}
              className={cn("rounded-full border px-3 py-1 text-sm capitalize",
                cat === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              {c.name}
            </button>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Dove sono">
          <select className={inputCls} value={city} onChange={(e) => setCity(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Città di casa</option>
            {cities?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Riferimento per le misure">
          <select className={inputCls} value={sheet ? reference : ""} onChange={(e) => {
            if (!e.target.value) setSheet(false);
            else { setSheet(true); setReference(e.target.value as "a4" | "carta"); }
          }}>
            <option value="a4">Foglio A4</option>
            <option value="carta">Carta di credito</option>
            <option value="">Nessuno, niente misure</option>
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} />Togli lo sfondo</label>
        {knowsWifi && (
          <label className="flex items-center gap-2"><input type="checkbox" checked={wifi} onChange={(e) => { setWifi(e.target.checked); setWifiOnly(e.target.checked); }} />Invia solo in Wi-Fi</label>
        )}
      </div>
      {sheet && !cut && <p className="text-xs text-muted-foreground">Le misure servono lo sfondo tolto: senza, carico solo le foto.</p>}

      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      <Button className="w-full" disabled={cat === null} onClick={() => input.current?.click()}>
        <ImagePlus className="h-4 w-4" />
        {cat === null ? "Prima scegli il tipo di capo" : cat === "auto" ? "Scegli le foto" : `Scegli le foto: ${chosen?.name ?? ""}`}
      </Button>

      {jobs.length > 0 && (
        <Card><CardContent className="space-y-3 pt-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">{done} di {jobs.length} caricate{failed.length ? `, ${failed.length} ferme` : ""}</p>
            <div className="h-1.5 rounded-full bg-muted">
              <div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: `${(100 * (done + failed.length)) / jobs.length}%` }} />
            </div>
            {current?.step && <p className="text-xs text-muted-foreground">{current.step}</p>}
            {busy && (
              <p className="text-xs text-muted-foreground">
                Tieni l'app aperta e lo schermo acceso. Se la chiudi o cade la rete, le foto restano sul telefono e la coda riparte quando la riapri.
              </p>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {jobs.map((j) => <Thumb key={j.key} job={j} />)}
          </div>
          <div className="flex flex-wrap gap-2">
            {failed.length > 0 && <Button variant="outline" size="sm" onClick={retryFailed}>Riprova le {failed.length} ferme</Button>}
            {done > 0 && !busy && <Button variant="ghost" size="sm" onClick={clearDone}>Togli dalla lista le caricate</Button>}
          </div>
          {done > 0 && (
            <Link to="/guardaroba/da-sistemare"><Button className="w-full">Controlla i capi importati</Button></Link>
          )}
        </CardContent></Card>
      )}
    </div>
  );
}

function Thumb({ job: j }: { job: Job }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (j.result?.cutout || !j.file) return;
    const u = URL.createObjectURL(j.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [j.file, j.result?.cutout]);
  const warn = j.prepared ? SHEET_LABEL[j.prepared.sheet] : "";
  const hasMeasures = j.result?.measures && Object.keys(j.result.measures).length > 0;
  return (
    <div className="space-y-0.5">
      <div className="relative aspect-square overflow-hidden rounded-md border border-border bg-muted">
        {(j.result?.cutout || url) && (
          <img src={j.result?.cutout ? media(j.result.cutout) : url} alt=""
            className={cn("h-full w-full object-contain", j.state === "attesa" && "opacity-40")} />
        )}
        {(j.state === "lavoro" || j.state === "invio") && <span className="absolute inset-0 animate-pulse bg-primary/20" />}
        {j.state === "fatto" && <Check className="absolute right-1 top-1 h-4 w-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
        {hasMeasures && <Ruler className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-card p-0.5" />}
        {j.state === "errore" && (
          <button onClick={() => remove(j.key)} aria-label="Togli">
            <X className="absolute right-1 top-1 h-4 w-4 rounded-full bg-destructive p-0.5 text-white" />
          </button>
        )}
      </div>
      {j.state === "errore" && <p className="truncate text-[10px] text-destructive" title={j.error}>{j.error}</p>}
      {warn && j.state !== "errore" && <p className="text-[10px] leading-tight text-amber-700">{warn}</p>}
    </div>
  );
}
