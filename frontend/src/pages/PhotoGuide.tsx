import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageTitle } from "@/components/Section";
import { measureLabel } from "@/components/Measures";

type Cal = { calibration: Record<string, { n: number; factor: number; raw_factor: number; spread_pct: number; active: boolean }>;
  min_samples: number };

// Colori degli schemi: tenui, leggibili anche stampati.
const FLOOR = "#E9E4DA", SHEET = "#FFFFFF", CLOTH = "#5B6E8C", INK = "currentColor";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card><CardContent className="space-y-2 pt-4 text-sm leading-relaxed">
      <p className="flex items-center gap-2 font-medium">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>
        {title}
      </p>
      {children}
    </CardContent></Card>
  );
}

function Sheet({ x, y, w = 42, h = 59 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={SHEET} stroke={INK} strokeWidth="1" />
      <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" fontSize="11" fill={INK}>A4</text>
    </g>
  );
}

/** Camicia o giacca stesa vista dall'alto, maniche aperte, foglio accanto. */
function TopView() {
  return (
    <svg viewBox="0 0 320 220" className="w-full text-foreground" role="img" aria-label="Camicia stesa vista dall'alto con il foglio A4 accanto">
      <rect x="4" y="4" width="312" height="212" rx="6" fill={FLOOR} />
      <path d="M150 28 L176 28 L188 36 L214 40 L258 120 L240 130 L214 92 L214 196 L112 196 L112 92 L86 130 L68 120 L112 40 L138 36 Z"
        fill={CLOTH} opacity="0.85" />
      <path d="M150 28 L163 44 L176 28" fill="none" stroke="#fff" strokeWidth="2" />
      <line x1="112" y1="100" x2="214" y2="100" stroke="#fff" strokeDasharray="4 3" />
      <text x="163" y="96" textAnchor="middle" fontSize="9" fill="#fff">ascella – ascella</text>
      <Sheet x={20} y={140} />
      <text x="270" y="170" fontSize="10" fill={INK}>fondo</text>
      <text x="270" y="182" fontSize="10" fill={INK}>uniforme</text>
      <text x="236" y="146" fontSize="9" fill={INK}>maniche staccate</text>
    </svg>
  );
}

function TrousersView() {
  return (
    <svg viewBox="0 0 320 220" className="w-full text-foreground" role="img" aria-label="Pantaloni stesi con le gambe un po' aperte e il foglio accanto">
      <rect x="4" y="4" width="312" height="212" rx="6" fill={FLOOR} />
      <path d="M130 20 L210 20 L214 80 L232 204 L196 204 L172 92 L168 92 L144 204 L108 204 L126 80 Z" fill={CLOTH} opacity="0.85" />
      <text x="170" y="120" textAnchor="middle" fontSize="9" fill={INK}>spazio</text>
      <Sheet x={30} y={130} />
      <text x="244" y="60" fontSize="10" fill={INK}>gambe un po'</text>
      <text x="244" y="72" fontSize="10" fill={INK}>aperte a V</text>
    </svg>
  );
}

/** Di lato: telefono parallelo al pavimento, dall'alto. */
function SideView() {
  return (
    <svg viewBox="0 0 320 200" className="w-full text-foreground" role="img" aria-label="Telefono tenuto parallelo al pavimento sopra il capo">
      <line x1="10" y1="180" x2="310" y2="180" stroke={INK} />
      <rect x="70" y="172" width="150" height="8" fill={CLOTH} opacity="0.85" />
      <rect x="232" y="176" width="40" height="4" fill={SHEET} stroke={INK} strokeWidth="0.8" />
      <rect x="120" y="30" width="60" height="7" rx="2" fill={INK} />
      <line x1="150" y1="40" x2="150" y2="166" stroke={INK} strokeDasharray="5 4" />
      <path d="M144 158 L150 168 L156 158" fill="none" stroke={INK} />
      <text x="190" y="36" fontSize="11" fill={INK}>telefono parallelo</text>
      <text x="190" y="50" fontSize="11" fill={INK}>al pavimento</text>
      <text x="18" y="100" fontSize="11" fill={INK}>circa 1,5–2 m</text>
      <text x="18" y="114" fontSize="11" fill={INK}>(su una sedia per</text>
      <text x="18" y="128" fontSize="11" fill={INK}>giacche e pantaloni)</text>
    </svg>
  );
}

function BodyView() {
  return (
    <svg viewBox="0 0 320 200" className="w-full text-foreground" role="img" aria-label="Foto del corpo intero: telefono a un metro da terra, a tre metri di distanza">
      <line x1="10" y1="186" x2="310" y2="186" stroke={INK} />
      <line x1="300" y1="20" x2="300" y2="186" stroke={INK} strokeWidth="3" />
      <circle cx="272" cy="44" r="10" fill="none" stroke={INK} strokeWidth="2" />
      <path d="M272 54 L272 120 M272 70 L258 104 M272 70 L286 104 M272 120 L262 184 M272 120 L282 184" stroke={INK} strokeWidth="2" fill="none" />
      <text x="288" y="16" fontSize="9" fill={INK}>muro</text>
      <rect x="40" y="96" width="6" height="22" rx="1" fill={INK} />
      <line x1="43" y1="118" x2="43" y2="186" stroke={INK} />
      <line x1="34" y1="186" x2="52" y2="186" stroke={INK} strokeWidth="3" />
      <text x="54" y="112" fontSize="10" fill={INK}>1 m da terra</text>
      <line x1="43" y1="196" x2="262" y2="196" stroke={INK} />
      <text x="152" y="194" textAnchor="middle" fontSize="10" fill={INK}>3 m</text>
      <text x="200" y="150" fontSize="9" fill={INK}>30 cm</text>
    </svg>
  );
}

export default function PhotoGuide() {
  const { hash } = useLocation();
  const { data: cal, reload } = useApi<Cal>("/measures/calibration");
  const [fixed, setFixed] = useState("");
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash, cal]);

  const rows = Object.entries(cal?.calibration ?? {});

  return (
    <div className="space-y-4">
      <PageTitle title="Come fare le foto" back />
      <p className="text-sm text-muted-foreground">
        Con il foglio A4 accanto, l'app ricava le misure del capo dalla foto, con un margine di 2-3 cm. Non devi misurare a mano
        80 capi: bastano 3-5 capi col metro per tarare la stima (ultimo passo).
      </p>

      <Step n={1} title="Prepara lo spazio, una volta sola">
        <ul className="list-disc space-y-1 pl-5">
          <li>Un tratto di pavimento libero di circa 1,5 × 2 m, vicino a una finestra. Luce di giorno, senza sole diretto e senza flash.</li>
          <li>Un fondo uniforme grigio chiaro o beige: un lenzuolo o un telo tirato bene. Non bianco, se no il foglio non si vede. Non a fantasia.</li>
          <li>Un foglio A4 bianco, nuovo, senza pieghe. Per cravatte e cinture basta una carta di credito.</li>
          <li>Una sedia stabile per salire quando fotografi giacche, cappotti e pantaloni.</li>
          <li>Metti due pezzi di scotch di carta: uno dove va il foglio, uno dove ti metti tu. Così tutte le foto vengono uguali.</li>
        </ul>
        <p className="rounded-md bg-muted p-2 text-xs">Niente gruccia per le misure: appeso, il capo si allunga e cambia forma. Si stende sempre.</p>
      </Step>

      <Step n={2} title="Stendi il capo">
        <TopView />
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Camicie, maglie, giacche, cappotti</b>: davanti verso l'alto, abbottonati, colletto a posto. Apri le maniche in diagonale verso il basso, staccate dal busto di qualche centimetro: così l'app trova l'ascella e misura il petto.</li>
          <li>Liscia le pieghe con la mano dal centro verso i bordi, senza tirare il tessuto.</li>
        </ul>
        <TrousersView />
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Pantaloni</b>: davanti verso l'alto, abbottonati, gambe dritte e un po' aperte a V, così si vede dove inizia il cavallo.</li>
          <li><b>Cravatte</b>: dritte, tutte stese. <b>Scarpe e accessori</b>: solo la foto, le misure non servono.</li>
        </ul>
      </Step>

      <Step n={3} title="Metti il foglio">
        <ul className="list-disc space-y-1 pl-5">
          <li>Accanto al capo, a 5-10 cm, mai sotto o sopra. Deve vedersi tutto, con i quattro angoli.</li>
          <li>Piatto per terra, sullo stesso piano del capo, con i lati paralleli al capo.</li>
          <li>La distanza del telefono non conta: l'app misura il capo rispetto al foglio.</li>
        </ul>
      </Step>

      <Step n={4} title="Scatta dall'alto">
        <SideView />
        <ul className="list-disc space-y-1 pl-5">
          <li>Telefono parallelo al pavimento. Su iPhone attiva la livella: Impostazioni → Fotocamera → Livella. Puntando in basso compare un mirino che diventa giallo quando sei dritto.</li>
          <li>Capo dritto nell'inquadratura, intero, con un po' di margine. Il foglio dentro la foto.</li>
          <li>Obiettivo 1x: niente 0,5x (deforma i bordi) e niente zoom.</li>
          <li>Se la foto è di sbieco l'app se ne accorge dal foglio e te lo segnala.</li>
        </ul>
      </Step>

      <Step n={5} title="Con 80 capi: come organizzarti">
        <ul className="list-disc space-y-1 pl-5">
          <li>Lavora per tipo: prima tutte le camicie, poi le giacche, poi i pantaloni. Il foglio resta fermo, cambi solo il capo.</li>
          <li>Circa un minuto a capo: 80 capi sono un'ora e mezza, anche in due o tre sere.</li>
          <li>Poi in Guardaroba → In serie scegli il tipo e selezioni tutte le foto dal Rullino. Se cade la rete, la coda riparte da sola.</li>
        </ul>
        <Link to="/guardaroba/importa"><Button variant="outline" size="sm">Vai a Importa in serie</Button></Link>
      </Step>

      <div id="taratura" />
      <Step n={6} title="Taratura: 3-5 capi col metro">
        <ul className="list-disc space-y-1 pl-5">
          <li>Scegli 3-5 capi diversi già caricati con il foglio: per esempio due camicie, una giacca e due pantaloni.</li>
          <li>Con il metro da sarta, sul capo steso, misura quello che chiede la scheda: lunghezza e petto per i capi sopra, vita, interno gamba e lunghezza per i pantaloni.</li>
          <li>Scrivi i numeri nella scheda del capo. Le misure scritte da te si segnano “a mano” e vincono sempre.</li>
          <li>Da 3 capi in su l'app calcola di quanto sbaglia la foto e corregge le stime.</li>
        </ul>
        {rows.length > 0 ? (
          <div className="space-y-1 rounded-md bg-muted p-2 text-xs">
            {rows.map(([k, c]) => {
              const pct = Math.round((c.raw_factor - 1) * 1000) / 10;
              return (
                <p key={k}>
                  <b>{measureLabel(k, k === "vita" || k === "interno_gamba" || k === "fondo" ? "sotto" : "top")[0]}</b>: {c.n} capi misurati.{" "}
                  {c.active
                    ? pct === 0 ? "La foto è precisa." : `La foto ${pct > 0 ? "sottostima" : "sovrastima"} del ${Math.abs(pct)}%: correggo.`
                    : c.n < (cal?.min_samples ?? 3) ? `Ne servono ancora ${(cal?.min_samples ?? 3) - c.n}.`
                      : "Lo scarto è troppo grande: controlla che le foto siano dritte e i numeri giusti."}
                  {c.n > 1 && ` Variazione tra i capi: ±${c.spread_pct}%.`}
                </p>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Ancora nessun capo misurato a mano.</p>
        )}
        {rows.some(([, c]) => c.active) && (
          <Button size="sm" variant="outline" onClick={async () => {
            const r = await api.post<{ updated: number }>("/measures/recalibrate");
            setFixed(`Ho corretto le stime di ${r.updated} capi. Le misure prese a mano non le ho toccate.`);
            reload();
          }}>Correggi anche le stime dei capi già caricati</Button>
        )}
        {fixed && <p className="text-xs text-muted-foreground">{fixed}</p>}
      </Step>

      <div id="corpo" />
      <Step n={7} title="Le tue foto, per vedere i capi addosso">
        <BodyView />
        <ul className="list-disc space-y-1 pl-5">
          <li>Scalzo, maglietta e pantaloncini aderenti, davanti a una parete chiara, a 30 cm dal muro. Dritto, braccia un po' staccate dai fianchi.</li>
          <li>Telefono in verticale, all'altezza dei fianchi (circa 1 m da terra, su una mensola o un treppiede, con il timer), a 3 m da te. Obiettivo 1x.</li>
          <li>Testa e piedi interi nella foto. Una foto di fronte e una di profilo.</li>
          <li>Per la scala non serve il foglio: basta la tua altezza, scritta nel profilo. I 3 m servono a non deformare testa e piedi.</li>
          <li>Le misure del corpo (spalle, petto, vita, interno gamba, manica) fattele prendere una volta dalla sarta.</li>
        </ul>
        <Link to="/stile/profilo"><Button variant="outline" size="sm">Vai al profilo</Button></Link>
      </Step>
    </div>
  );
}
