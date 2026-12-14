"""Tag dei capi letti dalla foto con Claude (solo se hai messo la chiave Anthropic nelle impostazioni).

La visione serve solo a proporre i tag: categoria, colore, tessuto, fantasia, stagione, formalità.
Gli abbinamenti restano a regole. Al servizio va solo il ritaglio del capo, mai le tue foto intere.
Senza chiave, o se la chiamata non va, restano le proposte gratuite (colore dalla foto, forma).
"""
import base64
import io
import json
import logging

from PIL import Image

from ..db import get_setting

log = logging.getLogger(__name__)

DEFAULT_MODEL = "claude-opus-5-5"
PATTERNS = ["tinta unita", "righe", "quadri", "gessato", "regimental", "pois", "fantasia"]
SEASONS = {"estate": 1, "mezza stagione": 2, "tutto l'anno": 2, "inverno": 3}

PROMPT = """Guarda questo capo di abbigliamento maschile, fotografato steso e scontornato.
Proponi i dati per la scheda del guardaroba. Scegli solo tra i valori ammessi.
- categoria: il tipo di capo. Se è una giacca da completo o un pantalone da completo e non puoi capirlo, usa la versione spezzata.
- famiglia_colore: il colore principale, tra le famiglie date.
- fantasia: tinta unita se il disegno non si vede.
- tessuto: una o due parole in italiano (es. "lana", "cotone oxford", "lino", "flanella", "denim", "pelle scamosciata").
- stagione: quando si porta.
- formalita: da 1 (sportivo) a 5 (completo scuro da cerimonia o ufficio formale).
- nome: breve, in italiano, come lo direbbe una persona (es. "Camicia oxford azzurra", "Chino cammello").
- sicurezza: quanto sei sicuro, da 0 a 1."""


def configured(conn) -> bool:
    return bool(get_setting(conn, "anthropic_api_key"))


def _image_b64(cut: Image.Image) -> str:
    """Ritaglio su fondo grigio chiaro, lato massimo 1024: abbastanza per tessuto e fantasia."""
    im = cut.convert("RGBA")
    im.thumbnail((1024, 1024))
    bg = Image.new("RGB", im.size, (236, 234, 230))
    bg.paste(im, mask=im.getchannel("A"))
    buf = io.BytesIO()
    bg.save(buf, "JPEG", quality=85)
    return base64.standard_b64encode(buf.getvalue()).decode()


def _schema(categories: list[str], families: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "categoria": {"type": "string", "enum": categories},
            "famiglia_colore": {"type": "string", "enum": families},
            "fantasia": {"type": "string", "enum": PATTERNS},
            "tessuto": {"type": "string"},
            "stagione": {"type": "string", "enum": list(SEASONS)},
            "formalita": {"type": "integer", "enum": [1, 2, 3, 4, 5]},
            "nome": {"type": "string"},
            "sicurezza": {"type": "number"},
        },
        "required": ["categoria", "famiglia_colore", "fantasia", "tessuto", "stagione", "formalita", "nome", "sicurezza"],
        "additionalProperties": False,
    }


def tag(conn, cut: Image.Image, category_hint: str | None = None) -> dict | None:
    """Ritorna i tag proposti, già tradotti nei campi del capo. None se la visione non è attiva o non va."""
    key = get_setting(conn, "anthropic_api_key")
    if not key:
        return None
    import anthropic

    cats = [r["name"] for r in conn.execute("SELECT name FROM categories ORDER BY sort, name").fetchall()]
    fams = [r["name"] for r in conn.execute("SELECT name FROM color_families ORDER BY name").fetchall()]
    text = PROMPT + (f"\nHai già detto che è: {category_hint}." if category_hint else "")
    client = anthropic.Anthropic(api_key=key, timeout=45, max_retries=1)
    try:
        # Se il modello rifiuta (capita di rado), il servizio ripete la richiesta su un altro modello da solo.
        msg = client.beta.messages.create(
            model=get_setting(conn, "vision_model") or DEFAULT_MODEL,
            max_tokens=4000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": _schema(cats, fams)}},
            messages=[{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _image_b64(cut)}},
                {"type": "text", "text": text},
            ]}],
        )
    except anthropic.AuthenticationError:
        log.warning("Chiave Anthropic non valida")
        return None
    except anthropic.APIError as e:
        log.warning("Visione non disponibile: %s", e)
        return None
    if msg.stop_reason != "end_turn":
        return None
    raw = next((b.text for b in msg.content if b.type == "text"), "")
    try:
        t = json.loads(raw)
    except json.JSONDecodeError:
        return None
    cat = conn.execute("SELECT id FROM categories WHERE name = ?", (t["categoria"],)).fetchone()
    return {
        "category_id": cat["id"] if cat else None,
        "color_family": t["famiglia_colore"],
        "pattern": t["fantasia"],
        "material": t["tessuto"].strip()[:40] or None,
        "weight": SEASONS.get(t["stagione"], 2),
        "season": t["stagione"],
        "formality": int(t["formalita"]),
        "name": t["nome"].strip()[:60],
        "confidence": t["sicurezza"],
        "source": "visione",
    }
