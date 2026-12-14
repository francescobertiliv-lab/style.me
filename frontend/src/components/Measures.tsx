import { Link } from "react-router-dom";
import { inputCls } from "@/components/Section";
import { cn } from "@/lib/utils";

// Misure da steso, in cm. Petto, vita e fondo sono larghezze da lato a lato, non circonferenze.
export const MEASURE_KEYS: Record<string, string[]> = {
  top: ["lunghezza", "spalle", "petto", "manica"], strato: ["lunghezza", "spalle", "petto", "manica"],
  giacca: ["lunghezza", "spalle", "petto", "manica"], capospalla: ["lunghezza", "spalle", "petto", "manica"],
  sotto: ["vita", "interno_gamba", "lunghezza", "fondo"], cravatta: ["lunghezza", "larghezza"], scarpe: [], accessorio: [],
};

export function measureLabel(key: string, slot: string): [string, string] {
  switch (key) {
    case "lunghezza":
      return slot === "sotto" ? ["Lunghezza", "esterna, dalla vita all'orlo"]
        : slot === "cravatta" ? ["Lunghezza", "da punta a punta"] : ["Lunghezza", "dietro, dal colletto al fondo"];
    case "spalle": return ["Spalle", "da cucitura a cucitura"];
    case "petto": return ["Petto", "da ascella ad ascella, steso"];
    case "manica": return ["Manica", "dalla cucitura della spalla al polso"];
    case "vita": return ["Vita", "da lato a lato, steso"];
    case "interno_gamba": return ["Interno gamba", "dal cavallo all'orlo"];
    case "fondo": return ["Fondo gamba", "da lato a lato, steso"];
    case "larghezza": return ["Larghezza", "nel punto più largo"];
    default: return [key, ""];
  }
}

/** Campi delle misure: quelle stimate dalla foto si vedono come stima; se ne correggi una, conta come misurata a mano. */
export function MeasuresEditor({ slot, value, hand, est, onChange }: {
  slot: string; value: Record<string, number>; hand: string[]; est?: Record<string, number>;
  onChange: (value: Record<string, number>, hand: string[]) => void;
}) {
  const keys = MEASURE_KEYS[slot] ?? [];
  if (!keys.length) return null;
  const fromPhoto = keys.some((k) => est?.[k]);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-medium text-muted-foreground">Misure in cm (capo steso)</p>
        <Link to="/guida-foto#taratura" className="text-xs underline">come misurare</Link>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {keys.map((k) => {
          const [label, hint] = measureLabel(k, slot);
          const isHand = hand.includes(k);
          const isEst = !isHand && value[k] != null && est?.[k] != null;
          return (
            <label key={k} className="block space-y-0.5">
              <span className="flex items-center gap-1 text-xs">
                {label}
                {isHand && <span className="rounded bg-primary/10 px-1 text-[10px] text-primary">a mano</span>}
                {isEst && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-900">foto ±2 cm</span>}
              </span>
              <input className={cn(inputCls, "h-10")} inputMode="decimal" placeholder="—"
                value={value[k] ?? ""}
                onChange={(e) => {
                  const raw = e.target.value.replace(",", ".");
                  const next = { ...value };
                  if (raw === "") delete next[k];
                  else if (!Number.isNaN(Number(raw))) next[k] = Number(raw);
                  else return;
                  onChange(next, raw === "" ? hand.filter((h) => h !== k) : Array.from(new Set([...hand, k])));
                }} />
              <span className="block text-[10px] leading-tight text-muted-foreground">{hint}</span>
            </label>
          );
        })}
      </div>
      {fromPhoto && (
        <p className="text-[11px] text-muted-foreground">
          Le misure “foto” sono una stima dal foglio A4. Se ne misuri una col metro e la scrivi, l'app la usa per correggere le stime dei prossimi capi.
        </p>
      )}
    </div>
  );
}
