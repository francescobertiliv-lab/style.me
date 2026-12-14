"""Giro completo delle API su SQLite: login, capi, domani, viaggio, kit, stile, cron."""
import io
import os
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app import auth, config, main
from app.services import jobs, weather


PG_URL = os.environ.get("TEST_PG_URL")


@pytest.fixture(params=["sqlite"] + (["postgres"] if PG_URL else []))
def client(request, tmp_path, monkeypatch):
    if request.param == "sqlite":
        monkeypatch.setattr(config, "DATABASE_URL", f"sqlite:///{tmp_path / 'api.db'}")
    else:
        import psycopg
        monkeypatch.setattr(config, "DATABASE_URL", PG_URL)
        monkeypatch.setattr(config, "DB_SCHEMA", "test_api")
        with psycopg.connect(PG_URL, autocommit=True) as raw:
            raw.execute('DROP SCHEMA IF EXISTS "test_api" CASCADE')
    monkeypatch.setattr(config, "PHOTOS_DIR", tmp_path / "photos")
    monkeypatch.setattr(config, "PASSWORD_HASH", auth.hash_password("segreta"))
    monkeypatch.setattr(config, "CRON_SECRET", "cron")
    monkeypatch.setattr(main, "_ready", False)
    # niente rete nei test: meteo finto
    monkeypatch.setattr(weather, "forecast", lambda conn, lat, lon, day, timeout=10: {
        "ok": True, "tmax": 14, "tmin": 6, "rain_mm": 0, "rain_prob": 20, "wind": 10, "code": 3, "summary": "nuvoloso"})
    c = TestClient(main.app)
    assert c.get("/api/day/tomorrow").status_code == 401
    me = c.get("/api/auth/me").json()
    assert me == {"logged_in": False, "needs_setup": False, "onboarded": False}
    assert c.post("/api/auth/login", json={"password": "no"}).status_code == 401
    assert c.post("/api/auth/login", json={"password": "segreta"}).status_code == 200
    return c


def photo(color, size=(400, 600)):
    im = Image.new("RGB", size, "white")
    ImageDraw.Draw(im).rectangle([60, 60, size[0] - 60, size[1] - 60], fill=color)
    buf = io.BytesIO()
    im.save(buf, "JPEG")
    return buf.getvalue()


def add(c, name, category, color, formality, set_key=None, **kw):
    up = c.post("/api/garments/photo", files={"photo": ("p.jpg", photo(color), "image/jpeg")}).json()
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    p = up["proposal"]
    body = {"name": name, "category_id": cats[category], "color_hex": p["color_hex"],
            "color_family": kw.pop("family", p["color_family"]), "formality": formality, "weight": 2,
            "set_key": set_key, "city_id": 1, "photo": up["photo"], "cutout": up["cutout"], **kw}
    r = c.post("/api/garments", json=body)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def wardrobe(c):
    add(c, "Giacca navy", "giacca completo", (30, 40, 64), 5, "navy")
    add(c, "Pantalone navy", "pantalone completo", (30, 40, 64), 5, "navy")
    add(c, "Camicia bianca", "camicia", (244, 244, 240), 4)
    add(c, "Camicia azzurra", "camicia", (175, 200, 230), 4)
    add(c, "Cravatta bordeaux", "cravatta", (106, 27, 43), 5)
    add(c, "Oxford marroni", "scarpe formali", (91, 58, 36), 5)
    add(c, "Chino beige", "chino", (214, 195, 163), 3)
    add(c, "Jeans scuri", "jeans", (44, 59, 87), 2)
    add(c, "Polo bianca", "polo", (244, 244, 240), 2)
    add(c, "T-shirt navy", "t-shirt", (30, 40, 64), 1)
    add(c, "Sneakers bianche", "sneakers", (244, 244, 240), 1)
    add(c, "Mocassini", "mocassini", (91, 58, 36), 3, material="scamosciato")
    add(c, "Cappotto cammello", "cappotto", (190, 148, 102), 4)


def test_full_flow(client):
    c = client
    wardrobe(c)
    assert c.get("/api/garments").json()[0]["category"]

    plan = c.get("/api/day/tomorrow").json()
    assert plan["outfits"], plan
    first = plan["outfits"][0]
    assert first["image"] and c.get(f"/api/media/{first['image']}").status_code == 200
    assert any(i["slot"] == "capospalla" for i in first["items"])  # 14 gradi: serve il cappotto

    c.put(f"/api/day/{plan['date']}/override", json={"dress_code": "informale"})
    plan2 = c.get("/api/day/tomorrow?refresh=1").json()
    assert plan2["dress_code"] == "informale" and plan2["overridden"]
    assert not any(i["slot"] == "cravatta" for o in plan2["outfits"] for i in o["items"])

    # cambio un pezzo: le alternative rispettano le regole e l'outfit diventa la mia scelta
    o0 = plan2["outfits"][0]
    top = next(i for i in o0["items"] if i["slot"] == "top")
    opts = c.get(f"/api/outfits/{o0['id']}/options?slot=top").json()
    assert opts["current"][0]["id"] == top["id"]
    assert all(o[0]["id"] != top["id"] for o in opts["options"])
    if opts["options"]:
        new = opts["options"][0][0]["id"]
        assert c.post(f"/api/outfits/{o0['id']}/swap", json={"remove_ids": [top["id"]], "add_ids": [new]}).status_code == 200
        plan3 = c.get("/api/day/tomorrow").json()
        assert len(plan3["outfits"]) == 1 and new in {i["id"] for i in plan3["outfits"][0]["items"]}
        assert plan3["chosen"] and plan3["outfits"][0]["source"] == "manuale"
        # ci ripenso: tornano le altre proposte
        c.post(f"/api/outfits/{o0['id']}/unchoose")
        plan4 = c.get("/api/day/tomorrow").json()
        assert not plan4["chosen"] and len(plan4["outfits"]) == len(plan2["outfits"])
        # Ricalcola butta anche la scelta a mano non indossata e rifà le proposte
        plan5 = c.get("/api/day/tomorrow?refresh=1").json()
        assert all(o["source"] == "motore" for o in plan5["outfits"]) and not plan5["chosen"]
        plan2 = plan5

    oid = plan2["outfits"][0]["id"]
    assert c.post(f"/api/outfits/{oid}/worn").status_code == 200
    assert c.post(f"/api/outfits/{oid}/rate", json={"rating": 1}).status_code == 200

    # viaggio fuori UE di 3 notti
    start = date.today() + timedelta(days=5)
    t = c.post("/api/trips", json={"template_id": 3, "destination": "Londra", "lat": 51.5, "lon": -0.12,
                                   "country": "GB", "start_date": start.isoformat(),
                                   "end_date": (start + timedelta(days=3)).isoformat()}).json()
    trip = c.get(f"/api/trips/{t['id']}").json()
    labels = [p["label"] for p in trip["packing"]]
    assert "Passaporto" in labels and "Adattatore per le prese" in labels
    socks = next(p for p in trip["packing"] if p["label"] == "calze")
    assert socks["qty"] == 4
    assert len(trip["days"]) == 4
    # gli oggetti "sempre" bloccano la chiusura della valigia
    assert c.post(f"/api/trips/{t['id']}/packed").status_code == 409
    for p in trip["packing"]:
        c.patch(f"/api/packing/{p['id']}", json={"checked": True})
    assert c.post(f"/api/trips/{t['id']}/packed").status_code == 200
    packed = [p["garment_id"] for p in trip["packing"] if p["garment_id"]]
    if packed:
        assert c.get(f"/api/garments/{packed[0]}").json()["status"] == "valigia"
        c.post(f"/api/trips/{t['id']}/return", json={"choices": {str(packed[0]): "da_lavare"}})
        assert c.get(f"/api/garments/{packed[0]}").json()["status"] == "da_lavare"

    # kit e lista della spesa
    shop = c.get("/api/shopping-list").json()
    assert any(s["name"] == "pettine" for s in shop)
    items = {i["name"]: i for i in c.get("/api/items").json()}
    p = items["pastiglie"]
    p.update(running_low=1, refill_from="la mamma")
    body = {k: p[k] for k in ("name", "owned_qty", "consumable", "running_low", "refill_from", "per_night", "notes")}
    c.put(f"/api/items/{p['id']}", json=body)
    assert any("la mamma" in r["title"] for r in c.get("/api/reminders").json())

    # sarta: il capo esce dagli outfit
    chino = next(g for g in c.get("/api/garments").json() if g["name"] == "Chino beige")
    job = c.post("/api/tailor", json={"garment_id": chino["id"], "kind": "orlo", "note": "tocca appena la scarpa"}).json()
    c.patch(f"/api/tailor/{job['id']}", json={"status": "dalla_sarta"})
    assert c.get(f"/api/garments/{chino['id']}").json()["status"] == "sarta"
    c.patch(f"/api/tailor/{job['id']}", json={"status": "fatto"})
    assert c.get(f"/api/garments/{chino['id']}").json()["status"] == "pulito"

    # stile
    an = c.get("/api/analysis").json()
    assert an["chart"] and an["missing"]
    sug = c.get("/api/suggestions").json()["items"]
    for s in sug:
        assert len(s["outfits"]) >= 3 and "http" not in s["description"]
    tr = c.post("/api/try-on", data={"category": "overshirt", "color_family": "ruggine"}).json()
    assert "outfits" in tr

    # cron: senza segreto no, con il segreto la sera manda (qui senza mail configurata: nessun errore)
    assert c.get("/api/cron/tick").status_code == 401  # con CRON_SECRET impostato
    r = c.get("/api/cron/tick", headers={"Authorization": "Bearer cron"})
    assert r.status_code == 200 and "calendar" in r.json()


def test_evening_once(client, monkeypatch):
    wardrobe(client)
    from app import db
    with db.session() as conn:
        # data fissa in una settimana di commissione a Bruxelles: con date.today() il test cadeva
        # nelle sere prima di una plenaria a Strasburgo, dove il guardaroba di prova non ha capi
        evening = datetime(2026, 12, 1, 20, 35)
        first = jobs.tick(conn, evening)
        second = jobs.tick(conn, evening + timedelta(minutes=10))
        assert "evening" in first and "evening" not in second
        log = conn.execute("SELECT body FROM notification_log WHERE kind = 'sera'").fetchone()
        assert "Outfit:" in log["body"]


def test_first_run_setup(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_URL", f"sqlite:///{tmp_path / 'first.db'}")
    monkeypatch.setattr(config, "PHOTOS_DIR", tmp_path / "photos")
    monkeypatch.setattr(config, "PASSWORD_HASH", "")
    monkeypatch.setattr(main, "_ready", False)
    c = TestClient(main.app)
    assert c.get("/api/auth/me").json()["needs_setup"] is True
    assert c.post("/api/auth/setup", json={"password": "corta"}).status_code == 400
    assert c.post("/api/auth/setup", json={"password": "lunga-abbastanza"}).status_code == 200
    assert c.post("/api/auth/setup", json={"password": "un-altra-ancora"}).status_code == 409
    assert c.get("/api/settings").status_code == 200  # già dentro dopo il setup
    c.put("/api/settings", json={"mail_to": "me@example.com", "onboarded": True})
    c.put("/api/settings/resend-key", json={"key": "re_x"})
    assert "re_x" not in c.get("/api/settings").text
    st = c.get("/api/status").json()
    assert st["mail_to"] == "me@example.com" and st["mail"] is False  # manca il mittente
    c2 = TestClient(main.app)
    assert c2.post("/api/auth/login", json={"password": "lunga-abbastanza"}).status_code == 200


def test_quick_import(client):
    c = client
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    names = []
    for _ in range(2):
        r = c.post("/api/garments/quick", data={"category_id": str(cats["camicia"])},
                   files={"photo": ("p.jpg", photo((175, 200, 230)), "image/jpeg")})
        assert r.status_code == 200, r.text
        names.append(r.json()["name"])
    assert names[0].startswith("Camicia ") and names[1] == names[0] + " 2"
    todo = c.get("/api/garments?to_review=1").json()
    assert len(todo) == 2 and all(g["category"] == "camicia" and g["formality"] == 4 for g in todo)
    # entra subito nel guardaroba
    assert len(c.get("/api/garments").json()) == 2
    c.post(f"/api/garments/{todo[0]['id']}/reviewed")
    g = c.get(f"/api/garments/{todo[1]['id']}").json()
    body = {k: g[k] for k in ("category_id", "color_hex", "color_family", "pattern", "formality", "weight",
                              "city_id", "photo", "cutout")}
    assert c.put(f"/api/garments/{g['id']}", json={**body, "name": "Camicia oxford azzurra"}).status_code == 200
    assert c.get("/api/garments?to_review=1").json() == []


def cutout_png(size=(300, 500)):
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    ImageDraw.Draw(im).rectangle([20, 20, size[0] - 20, size[1] - 20], fill=(30, 40, 90, 255))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def test_measures_and_calibration(client):
    """Misure stimate dalla foto, doppioni evitati, taratura con i capi misurati a mano."""
    import json
    c = client
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    ids = []
    for i, real in enumerate([72.0, 74.0, 76.0]):
        est = real / 1.04  # la foto sottostima del 4% circa
        data = {"category_id": str(cats["camicia"]), "px_cm": "5", "upload_key": f"k{i}",
                "measures_est": json.dumps({"lunghezza": est, "petto": 52, "vita": 40, "falsa": 3})}
        files = {"photo": ("p.jpg", photo((175, 200, 230)), "image/jpeg"),
                 "cutout": ("c.png", cutout_png(), "image/png")}
        r = c.post("/api/garments/quick", data=data, files=files).json()
        assert set(r["measures"]) == {"lunghezza", "petto"}  # vita non è una misura da camicia
        again = c.post("/api/garments/quick", data=data, files=files).json()
        assert again["id"] == r["id"]  # il telefono ha riprovato: niente doppione
        ids.append(r["id"])
        g = c.get(f"/api/garments/{r['id']}").json()
        assert g["cutout_px_cm"] == 5  # ritaglio sotto gli 800 px: stessa scala
        body = {k: g[k] for k in ("name", "category_id", "color_hex", "color_family", "pattern", "formality",
                                  "weight", "city_id", "photo", "cutout")}
        c.put(f"/api/garments/{g['id']}", json={**body, "measures": {"lunghezza": real, "petto": 52},
                                                  "measures_hand": ["lunghezza", "manica"]})
    g = c.get(f"/api/garments/{ids[0]}").json()
    assert g["measures_hand"] == ["lunghezza"] and g["measures"]["lunghezza"] == 72
    cal = c.get("/api/measures/calibration").json()["calibration"]
    assert cal["lunghezza"]["n"] == 3 and cal["lunghezza"]["active"]
    assert abs(cal["lunghezza"]["factor"] - 1.04) < 0.001
    # il capo nuovo arriva già corretto
    r = c.post("/api/garments/quick", data={"category_id": str(cats["camicia"]),
                                           "measures_est": json.dumps({"lunghezza": 70})},
               files={"photo": ("p.jpg", photo((175, 200, 230)), "image/jpeg")}).json()
    assert r["measures"]["lunghezza"] == 73  # 70 × 1,04 = 72,8 → 73


def test_vision_tags(client, monkeypatch):
    from app.services import vision
    c = client
    # senza chiave non si può lasciare la categoria all'app
    r = c.post("/api/garments/quick", files={"photo": ("p.jpg", photo((90, 60, 40)), "image/jpeg")})
    assert r.status_code == 400
    c.put("/api/settings/anthropic-key", json={"key": "sk-ant-prova"})
    assert c.get("/api/status").json()["vision"] is True
    assert "sk-ant-prova" not in c.get("/api/settings").text
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    monkeypatch.setattr(vision, "tag", lambda conn, cut, hint=None: {
        "category_id": cats["chino"], "color_family": "cammello", "pattern": "tinta unita", "material": "cotone",
        "weight": 2, "season": "mezza stagione", "formality": 3, "name": "Chino cammello", "confidence": 0.9,
        "source": "visione"})
    r = c.post("/api/garments/quick", files={"photo": ("p.jpg", photo((190, 150, 100)), "image/jpeg")})
    assert r.status_code == 200, r.text
    g = c.get(f"/api/garments/{r.json()['id']}").json()
    assert (g["category"], g["name"], g["material"], g["to_review"]) == ("chino", "Chino cammello", "cotone", 1)


def test_body_profile(client):
    c = client
    p = c.get("/api/profile").json()
    c.put("/api/profile", json={**p, "height_cm": 180, "body": {"spalle": 46, "interno_gamba": "82", "x": 1}})
    p = c.get("/api/profile").json()
    assert p["body"] == {"spalle": 46, "interno_gamba": 82}
    c.put("/api/profile", json={k: v for k, v in p.items() if k != "body"})  # senza misure: restano
    assert c.get("/api/profile").json()["body"]["spalle"] == 46
    r = c.post("/api/profile/body-photo", data={"view": "fronte", "top": "40", "bottom": "940", "cx": "300"},
               files={"photo": ("me.jpg", photo((200, 180, 160)), "image/jpeg")})
    assert r.status_code == 200, r.text
    assert r.json()["px_cm"] == 5  # 900 px per 180 cm
    assert c.get("/api/profile").json()["body_photos"]["fronte"]["px_cm"] == 5


def test_vision_request(tmp_path, monkeypatch):
    """La richiesta a Claude: modello, formato JSON vincolato, solo il ritaglio; risposta tradotta nei campi."""
    import json
    import types
    import anthropic
    from app import db
    from app.services import vision
    url = f"sqlite:///{tmp_path / 'v.db'}"
    db.init_db(url)
    seen = {}

    class Fake:
        def __init__(self, **kw):
            seen["client"] = kw
            self.beta = types.SimpleNamespace(messages=types.SimpleNamespace(create=self.create))

        def create(self, **kw):
            seen["req"] = kw
            out = {"categoria": "camicia", "famiglia_colore": "azzurro", "fantasia": "righe", "tessuto": "cotone oxford",
                   "stagione": "estate", "formalita": 4, "nome": "Camicia a righe azzurra", "sicurezza": 0.8}
            return types.SimpleNamespace(stop_reason="end_turn",
                                         content=[types.SimpleNamespace(type="text", text=json.dumps(out))])

    monkeypatch.setattr(anthropic, "Anthropic", Fake)
    with db.session(url) as conn:
        assert vision.tag(conn, Image.new("RGBA", (50, 80))) is None  # senza chiave non parte niente
        db.set_setting(conn, "anthropic_api_key", "sk-ant-x")
        t = vision.tag(conn, Image.new("RGBA", (50, 80), (100, 150, 220, 255)))
    assert seen["client"]["api_key"] == "sk-ant-x"
    req = seen["req"]
    assert req["model"] == "claude-opus-5-5" and req["output_config"]["format"]["type"] == "json_schema"
    assert "azzurro" in req["output_config"]["format"]["schema"]["properties"]["famiglia_colore"]["enum"]
    assert t["pattern"] == "righe" and t["weight"] == 1 and t["formality"] == 4 and t["category_id"]


def test_measures_follow_category(client):
    """Stime per gruppo dal telefono; se correggi la categoria, le misure si rileggono per il tipo giusto."""
    import json
    c = client
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    raw = json.dumps({"top": {"lunghezza": 74, "petto": 53}, "sotto": {"lunghezza": 104, "vita": 43, "fondo": 19},
                      "cravatta": {"lunghezza": 140}})
    r = c.post("/api/garments/quick", data={"category_id": str(cats["camicia"]), "measures_est": raw},
               files={"photo": ("p.jpg", photo((175, 200, 230)), "image/jpeg")}).json()
    assert r["measures"] == {"lunghezza": 74, "petto": 53}
    g = c.get(f"/api/garments/{r['id']}").json()
    body = {k: g[k] for k in ("name", "color_hex", "color_family", "pattern", "formality", "weight", "city_id",
                              "photo", "cutout")}
    c.put(f"/api/garments/{g['id']}", json={**body, "category_id": cats["chino"], "measures": g["measures"]})
    g = c.get(f"/api/garments/{g['id']}").json()
    assert g["measures"] == {"lunghezza": 104, "vita": 43, "fondo": 19} and g["measures_est"]["vita"] == 43


def test_recalibrate(client):
    import json
    c = client
    cats = {x["name"]: x["id"] for x in c.get("/api/categories").json()}
    ids = []
    for i in range(4):
        r = c.post("/api/garments/quick", data={"category_id": str(cats["camicia"]),
                                               "measures_est": json.dumps({"lunghezza": 70 + i})},
                   files={"photo": ("p.jpg", photo((175, 200, 230)), "image/jpeg")}).json()
        ids.append(r["id"])
    for gid in ids[:3]:
        g = c.get(f"/api/garments/{gid}").json()
        body = {k: g[k] for k in ("name", "category_id", "color_hex", "color_family", "pattern", "formality",
                                  "weight", "city_id", "photo", "cutout")}
        c.put(f"/api/garments/{gid}", json={**body, "measures": {"lunghezza": round(g["measures_est"]["lunghezza"] * 1.05, 1)},
                                             "measures_hand": ["lunghezza"]})
    assert c.post("/api/measures/recalibrate").json()["updated"] == 1
    assert c.get(f"/api/garments/{ids[3]}").json()["measures"]["lunghezza"] == 76.5  # 73 × 1,05 = 76,65
    assert c.get(f"/api/garments/{ids[0]}").json()["measures"]["lunghezza"] == 73.5  # a mano: non cambia
