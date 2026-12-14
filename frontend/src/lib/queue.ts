// Coda di caricamento delle foto in serie.
// Le foto scelte restano salvate sul telefono (IndexedDB) finché non arrivano al server:
// se chiudi l'app o cade la rete, alla riapertura la coda riparte da dove era.
// Ogni foto ha una chiave: se il server l'ha già ricevuta, un nuovo tentativo non crea doppioni.
import { ApiError, api } from "./api";
import { preparePhoto, type Prepared } from "./garmentPhoto";
import type { Slot } from "./measure";

export type JobState = "attesa" | "lavoro" | "invio" | "fatto" | "errore";
export type Job = {
  key: string; added: number; file?: Blob; fileName: string;
  category_id: number | null; slot: Slot | null; city_id: number | null;
  cut: boolean; sheet: boolean; reference: "a4" | "carta";
  state: JobState; attempts: number; nextTry: number; error?: string; step?: string;
  prepared?: Prepared;
  result?: { id: number; name: string; cutout: string | null; source?: string; measures?: Record<string, number> };
};

const DB = "styleme-coda", STORE = "foto";
const MAX_ATTEMPTS = 8;

function open(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((ok, ko) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { ok(req ? req.result : undefined); db.close(); };
    t.onerror = () => { ko(t.error); db.close(); };
  });
}

const save = (j: Job) => tx("readwrite", (s) => { s.put(j); });

let jobs: Job[] = [];
let loaded = false;
let running = false;
let timer: number | undefined;
const listeners = new Set<(j: Job[]) => void>();

function emit() {
  const copy = [...jobs].sort((a, b) => a.added - b.added);
  listeners.forEach((l) => l(copy));
}

async function load() {
  if (loaded) return;
  loaded = true;
  const all = (await tx<Job[]>("readonly", (s) => s.getAll() as IDBRequest<Job[]>)) ?? [];
  // un lavoro interrotto a metà (app chiusa) torna in attesa
  jobs = all.map((j) => (j.state === "lavoro" || j.state === "invio" ? { ...j, state: "attesa", step: undefined } : j));
  emit();
}

async function update(key: string, patch: Partial<Job>) {
  jobs = jobs.map((j) => (j.key === key ? { ...j, ...patch } : j));
  const j = jobs.find((x) => x.key === key);
  emit();
  if (j) await save(j);
}

/** Su Android si può sapere se sei in Wi-Fi; su iPhone il browser non lo dice. */
export function connectionKind(): "wifi" | "cellulare" | "sconosciuta" {
  const c = (navigator as unknown as { connection?: { type?: string } }).connection;
  if (!c?.type) return "sconosciuta";
  return c.type === "cellular" ? "cellulare" : "wifi";
}

let wifiOnly = localStorage.getItem("styleme-solo-wifi") === "1";
export const getWifiOnly = () => wifiOnly;
export function setWifiOnly(v: boolean) {
  wifiOnly = v;
  localStorage.setItem("styleme-solo-wifi", v ? "1" : "0");
  kick();
}

function canSend() {
  if (!navigator.onLine) return false;
  return !(wifiOnly && connectionKind() === "cellulare");
}

function retryable(e: unknown) {
  if (e instanceof ApiError) return e.status >= 500 || e.status === 408 || e.status === 429;
  return true; // rete caduta, timeout
}

async function runOne(j: Job) {
  let prepared = j.prepared;
  if (!prepared) {
    await update(j.key, { state: "lavoro", step: "Preparo la foto…" });
    prepared = await preparePhoto(j.file!, {
      cut: j.cut, sheet: j.sheet, slot: j.slot, reference: j.reference,
      onStep: (step) => { update(j.key, { step }); },
    });
    await update(j.key, { prepared });
  }
  if (!canSend()) {
    await update(j.key, { state: "attesa", step: wifiOnly ? "Aspetto il Wi-Fi" : "Aspetto la connessione" });
    return;
  }
  await update(j.key, { state: "invio", step: "Invio…" });
  const form = new FormData();
  form.append("photo", prepared.photo, "foto.jpg");
  if (prepared.cutout) form.append("cutout", prepared.cutout, "ritaglio.png");
  if (j.category_id) form.append("category_id", String(j.category_id));
  if (j.city_id) form.append("city_id", String(j.city_id));
  if (prepared.pxPerCm) form.append("px_cm", String(prepared.pxPerCm));
  if (prepared.measures) form.append("measures_est", JSON.stringify(prepared.measures));
  form.append("upload_key", j.key);
  const result = await api.post<Job["result"]>("/garments/quick", form);
  // arrivata: sul telefono teniamo solo il risultato, le foto si liberano
  await update(j.key, { state: "fatto", step: undefined, error: undefined, result, file: undefined,
    prepared: { ...prepared, photo: new Blob(), cutout: null } });
}

async function loop() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const now = Date.now();
      const next = jobs.filter((j) => j.state === "attesa").sort((a, b) => a.added - b.added)
        .find((j) => j.nextTry <= now && (j.prepared ? canSend() : true));
      if (!next) {
        const waits = jobs.filter((j) => j.state === "attesa").map((j) => j.nextTry - now).filter((d) => d > 0);
        if (waits.length) timer = window.setTimeout(kick, Math.min(...waits) + 50);
        break;
      }
      try {
        await runOne(next);
      } catch (e) {
        const attempts = next.attempts + 1;
        const msg = (e as Error).message || "errore";
        if (retryable(e) && attempts < MAX_ATTEMPTS) {
          const wait = Math.min(120_000, 2000 * 2 ** attempts);
          await update(next.key, { state: "attesa", attempts, nextTry: Date.now() + wait,
            step: `Non è passata (${msg}). Riprovo tra ${Math.round(wait / 1000)} s`, error: msg });
        } else {
          await update(next.key, { state: "errore", attempts, step: undefined, error: msg });
        }
      }
    }
  } finally {
    running = false;
  }
}

export function kick() {
  window.clearTimeout(timer);
  load().then(loop);
}

window.addEventListener("online", kick);
(navigator as unknown as { connection?: EventTarget }).connection?.addEventListener?.("change", kick);
document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });

export function subscribe(fn: (j: Job[]) => void) {
  listeners.add(fn);
  load().then(() => { fn([...jobs].sort((a, b) => a.added - b.added)); loop(); });
  return () => { listeners.delete(fn); };
}

export async function enqueue(files: File[], opts: Pick<Job, "category_id" | "slot" | "city_id" | "cut" | "sheet" | "reference">) {
  await load();
  const now = Date.now();
  const added: Job[] = files.map((file, i) => ({
    key: `${now.toString(36)}-${i}-${Math.random().toString(36).slice(2, 8)}`, added: now + i, file,
    fileName: file.name, ...opts, state: "attesa", attempts: 0, nextTry: 0,
  }));
  jobs = [...jobs, ...added];
  emit();
  for (const j of added) await save(j);
  kick();
}

/** Riprova a mano quelle ferme in errore. */
export async function retryFailed() {
  for (const j of jobs.filter((x) => x.state === "errore")) {
    await update(j.key, { state: "attesa", attempts: 0, nextTry: 0, error: undefined });
  }
  kick();
}

export async function clearDone() {
  const done = jobs.filter((j) => j.state === "fatto").map((j) => j.key);
  jobs = jobs.filter((j) => j.state !== "fatto");
  emit();
  await tx("readwrite", (s) => { done.forEach((k) => s.delete(k)); });
}

export async function remove(key: string) {
  jobs = jobs.filter((j) => j.key !== key);
  emit();
  await tx("readwrite", (s) => { s.delete(key); });
}
