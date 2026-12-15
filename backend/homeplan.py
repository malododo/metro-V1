"""V14 (accueil, maquette « le plan de métro en fond du bleu », validée le 15/12) : le plan des lignes de la ville, en
petit, pour le fond du bandeau de Mes transports. On part du réseau lourd déjà préparé pour la carte (/map/network) :
seulement le métro (ou, dans une ville sans métro, le tram), autour d'un point, simplifié — quelques Ko.
Rien n'est inventé : sans tracé, le plan est vide et l'appli garde le cercle."""
import json
import math
from typing import Optional


def _rdp(pts: list, eps: float) -> list:
    """Douglas-Peucker : garde la forme, retire les points en trop (eps en degrés)."""
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1e-12
    far, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / n
        if d > far:
            far, idx = d, i
    if far <= eps:
        return [pts[0], pts[-1]]
    return _rdp(pts[: idx + 1], eps)[:-1] + _rdp(pts[idx:], eps)


def _clip(part: list, box: tuple) -> list:
    """Les morceaux d'un tracé qui passent dans le cadre (un point de plus de chaque côté, pour aller jusqu'au bord)."""
    w, s, e, n = box
    inside = [w <= x <= e and s <= y <= n for x, y in part]
    out, cur = [], []
    for i, p in enumerate(part):
        near = inside[i] or (i > 0 and inside[i - 1]) or (i + 1 < len(part) and inside[i + 1])
        if near:
            cur.append(p)
        elif cur:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return [c for c in out if len(c) >= 2]


def build_plan(feats: list, lat: float, lon: float, half_km: float = 3.2) -> dict:
    """Le plan autour de (lat, lon) : {"mode", "lines": [{code, mode, color, parts}], "stations": [{x, y, codes}]}.
    `parts` en [lon, lat] arrondis à 5 décimales (≈ 1 m)."""
    lines = [f for f in feats if (f.get("properties") or {}).get("kind") == "line"]
    modes = {f["properties"].get("mode") for f in lines}
    mode = "metro" if "metro" in modes else "tram" if "tram" in modes else None
    if not mode:
        return {"mode": None, "lines": [], "stations": []}
    dla = half_km / 111.2
    dlo = half_km / (111.2 * max(0.2, math.cos(math.radians(lat))))
    box = (lon - dlo * 1.15, lat - dla * 1.15, lon + dlo * 1.15, lat + dla * 1.15)
    out = []
    for f in lines:
        pr = f["properties"]
        if pr.get("mode") != mode:
            continue
        parts = []
        for part in f["geometry"]["coordinates"]:
            for c in _clip(part, box):
                q = _rdp([(float(x), float(y)) for x, y in c], 0.00008)
                parts.append([[round(x, 5), round(y, 5)] for x, y in q])
        if parts:
            out.append({"code": pr.get("code") or "", "mode": mode, "color": pr.get("color") or "#888888", "parts": parts})
    stations = []
    for f in feats:
        pr = f.get("properties") or {}
        if pr.get("kind") != "st":
            continue
        x, y = f["geometry"]["coordinates"]
        if not (box[0] <= x <= box[2] and box[1] <= y <= box[3]):
            continue
        try:
            ls = json.loads(pr.get("lines") or "[]")
        except ValueError:
            ls = []
        codes = sorted({l.get("code") or "" for l in ls if l.get("mode") == mode} - {""})
        if codes:
            stations.append({"x": round(x, 5), "y": round(y, 5), "codes": codes})
    return {"mode": mode, "lines": out, "stations": stations}


def plan_net(nets_here: list, heavy: list, chosen: Optional[str]) -> Optional[str]:
    """Le réseau du plan : celui choisi dans Réglages, sinon le premier réseau du point qui a métro ou tram."""
    if chosen:
        return chosen if chosen in heavy else None
    return next((n for n in nets_here if n in heavy), None)
