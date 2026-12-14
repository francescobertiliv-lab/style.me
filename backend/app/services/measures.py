"""Misure dei capi: quali servono per ogni tipo di capo e taratura della stima dalla foto.

La stima dalla foto (foglio A4 accanto al capo) la fa il telefono. Qui la correggiamo con i capi
che hai misurato anche a mano: se la foto sbaglia sempre di un 3% sulla lunghezza, lo togliamo.
"""
import json
from statistics import median

# Misure "da steso", in cm. Petto e vita sono larghezze da lato a lato, non circonferenze.
BY_SLOT = {
    "top": ["lunghezza", "spalle", "petto", "manica"],
    "strato": ["lunghezza", "spalle", "petto", "manica"],
    "giacca": ["lunghezza", "spalle", "petto", "manica"],
    "capospalla": ["lunghezza", "spalle", "petto", "manica"],
    "sotto": ["vita", "interno_gamba", "lunghezza", "fondo"],
    "cravatta": ["lunghezza", "larghezza"],
    "scarpe": [],
    "accessorio": [],
}

# Il telefono, quando non sa ancora che capo è, manda le stime per gruppo.
GROUP = {"top": "top", "strato": "top", "giacca": "top", "capospalla": "top", "sotto": "sotto", "cravatta": "cravatta"}

MIN_SAMPLES = 3          # servono almeno 3 capi misurati a mano per correggere una misura
MAX_CORRECTION = 0.12    # oltre il 12% la foto è sbagliata, non va corretta: va rifatta


def _ratios(conn) -> dict[str, list[float]]:
    out: dict[str, list[float]] = {}
    for r in conn.execute("SELECT measures, measures_est, measures_hand FROM garments WHERE archived = 0 "
                          "AND measures_hand <> '[]' AND measures_est <> '{}'").fetchall():
        real, est, hand = json.loads(r["measures"]), json.loads(r["measures_est"]), json.loads(r["measures_hand"])
        for k in hand:
            if real.get(k) and est.get(k):
                out.setdefault(k, []).append(float(real[k]) / float(est[k]))
    return out


def calibration(conn) -> dict[str, dict]:
    """Per ogni misura: quanti capi misurati a mano e il fattore di correzione (1 = nessuna)."""
    out = {}
    for k, rs in _ratios(conn).items():
        f = median(rs)
        usable = len(rs) >= MIN_SAMPLES and abs(f - 1) <= MAX_CORRECTION
        spread = max(abs(r - f) for r in rs) if rs else 0
        out[k] = {"n": len(rs), "factor": round(f, 4) if usable else 1.0, "raw_factor": round(f, 4),
                  "spread_pct": round(spread * 100, 1), "active": usable}
    return out


def apply(conn, est: dict) -> dict:
    """Stima corretta e arrotondata al mezzo centimetro."""
    cal = calibration(conn)
    return {k: round(float(v) * cal.get(k, {}).get("factor", 1.0) * 2) / 2 for k, v in est.items() if v}


def from_phone(raw: str | None, slot: str | None) -> dict:
    """Stima arrivata dal telefono: piatta ({"lunghezza": 74}) o per gruppo ({"top": {...}, "sotto": {...}})."""
    try:
        d = json.loads(raw or "{}")
    except ValueError:
        return {}
    if not isinstance(d, dict):
        return {}
    if d and all(isinstance(v, dict) for v in d.values()):
        if not slot:
            return {}
        d = d.get(slot) or d.get(GROUP.get(slot, "")) or {}
    return clean(d, slot)


def clean(values: dict, slot: str | None = None) -> dict:
    allowed = set(BY_SLOT.get(slot, [])) if slot else {k for ks in BY_SLOT.values() for k in ks}
    out = {}
    for k, v in (values or {}).items():
        try:
            f = float(v)
        except (TypeError, ValueError):
            continue
        if k in allowed and 0 < f < 400:
            out[k] = round(f, 1)
    return out
