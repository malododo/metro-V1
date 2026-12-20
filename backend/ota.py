"""V10, point 8 bis — mises à jour de l'appli sans recompiler (protocole Expo Updates, version 1).

Les mises à jour sont fabriquées par GitHub (workflow « Publier la mise à jour de l'appli ») et rangées dans la branche
« ota » du dépôt ; le serveur netcup la recopie dans OTA_DIR/current (deploy/update.sh) :

    current/updates/<runtime>/<numéro>/metadata.json     ce que « npx expo export » a produit (fichiers par plateforme)
                                      /expoConfig.json   la config de l'appli (extra.expoClient du manifeste)
                                      /info.json         { label, notes, created_at, apk } pour la page de l'appli
                                      /_expo/…, /assets/…

<runtime> est celui de l'APK (« apk-20 ») : une mise à jour ne va qu'aux APK qui savent la lancer. Chaque manifeste est
signé (RSA SHA-256, clé « main ») avec la clé privée gardée sur le serveur ; l'appli le vérifie avec le certificat
qu'elle contient. Spécification : https://docs.expo.dev/technical-specs/expo-updates-1/
"""
from __future__ import annotations

import base64
import hashlib
import json
import mimetypes
import os
import re
import uuid
from pathlib import Path
from typing import Optional
from urllib.parse import quote

RUNTIME_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
PLATFORMS = ("android", "ios")
_cache: dict[str, tuple[float, dict]] = {}  # dossier de la mise à jour → (date du metadata.json, ce qu'on en a calculé)


def root(base: Optional[str] = None) -> Path:
    return Path(base or os.environ.get("OTA_DIR") or "/ota") / "current" / "updates"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def update_id(metadata_bytes: bytes) -> str:
    """Un UUID tiré du contenu de metadata.json : le même fichier donne toujours le même identifiant."""
    return str(uuid.UUID(hashlib.sha256(metadata_bytes).hexdigest()[:32]))


def is_beta(u: Path, promoted: frozenset = frozenset()) -> bool:
    """V12 : une mise à jour publiée « en bêta » (info.json : channel = beta) que Malo n'a pas encore donnée à tout le monde."""
    return read_info(u).get("channel") == "beta" and u.name not in promoted


def updates_for(runtime: str, platform: str, base: Optional[str] = None, beta: bool = False, promoted: frozenset = frozenset()) -> list[Path]:
    """Les mises à jour d'un runtime qui ont des fichiers pour cette plateforme, de la plus récente à la plus ancienne.
    V12 : les mises à jour « bêta » ne vont qu'aux testeurs (beta=True), sauf celles données à tout le monde (promoted)."""
    if not RUNTIME_RE.match(runtime or "") or platform not in PLATFORMS:
        return []
    d = root(base) / runtime
    if not d.is_dir():
        return []
    out = []
    for u in sorted((p for p in d.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True):
        try:
            meta = json.loads((u / "metadata.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if (meta.get("fileMetadata") or {}).get(platform, {}).get("bundle") and (beta or not is_beta(u, promoted)):
            out.append(u)
    return out


def _asset(u: Path, rel: str, ext: Optional[str], launch: bool, url_base: str, runtime: str, platform: str) -> tuple[dict, int]:
    data = (u / rel).read_bytes()
    a = {
        "hash": b64url(hashlib.sha256(data).digest()),
        "key": hashlib.md5(data).hexdigest(),  # noqa: S324 — la « clé » du protocole, pas une sécurité
        "contentType": "application/javascript" if launch else (mimetypes.guess_type(f"x.{ext}")[0] or "application/octet-stream"),
        "url": f"{url_base}/api/updates/asset?runtime={runtime}&update={u.name}&path={quote(rel, safe='/')}",
    }
    if not launch and ext:
        a["fileExtension"] = f".{ext}"
    return a, len(data)


def manifest_for(u: Path, runtime: str, platform: str, url_base: str) -> tuple[dict, int]:
    """Le manifeste d'une mise à jour (et le poids total de ses fichiers), calculé une fois par dossier."""
    meta_path = u / "metadata.json"
    key = f"{u}|{platform}|{url_base}"
    stamp = meta_path.stat().st_mtime
    hit = _cache.get(key)
    if hit and hit[0] == stamp:
        return hit[1]["manifest"], hit[1]["size"]
    raw = meta_path.read_bytes()
    files = json.loads(raw)["fileMetadata"][platform]
    launch, size = _asset(u, files["bundle"], None, True, url_base, runtime, platform)
    assets = []
    sizes = {}
    for f in files.get("assets") or []:
        a, n = _asset(u, f["path"], f.get("ext"), False, url_base, runtime, platform)
        assets.append(a)
        sizes[a["hash"]] = n
        size += n
    info = read_info(u)
    try:
        expo_client = json.loads((u / "expoConfig.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        expo_client = {}
    m = {"id": update_id(raw), "createdAt": info.get("created_at") or "1970-01-01T00:00:00.000Z", "runtimeVersion": runtime,
         "launchAsset": launch, "assets": assets, "metadata": {}, "extra": {"expoClient": expo_client}}
    _cache[key] = (stamp, {"manifest": m, "size": size, "bundle": size - sum(sizes.values()), "sizes": sizes})
    return m, size


def download_size(new: Path, old: Optional[Path], runtime: str, platform: str, url_base: str) -> int:
    """V14 (20/12, Malo : « pourquoi toujours 21,8 Mo ? ») : ce que le téléphone télécharge vraiment. Expo Updates ne
    reprend que les fichiers qu'il n'a pas déjà (même empreinte) : le code, qui change à chaque fois, plus les images,
    polices et icônes nouvelles par rapport à la mise à jour d'avant. Sans mise à jour d'avant connue : le total."""
    m, total = manifest_for(new, runtime, platform, url_base)
    if old is None:
        return total
    manifest_for(old, runtime, platform, url_base)
    had = _cache[f"{old}|{platform}|{url_base}"][1]["sizes"]
    cur = _cache[f"{new}|{platform}|{url_base}"][1]
    return cur["bundle"] + sum(n for h, n in cur["sizes"].items() if h not in had)


def read_info(u: Path) -> dict:
    try:
        return json.loads((u / "info.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def asset_path(runtime: str, update: str, rel: str, base: Optional[str] = None) -> Optional[Path]:
    """Le fichier demandé, seulement s'il est bien dans le dossier de cette mise à jour (pas de « ../ »)."""
    if not RUNTIME_RE.match(runtime or "") or not RUNTIME_RE.match(update or "") or not rel:
        return None
    u = (root(base) / runtime / update).resolve()
    p = (u / rel).resolve()
    if u not in p.parents or not p.is_file():
        return None
    return p


def sign(body: str, key_pem: bytes) -> str:
    """La signature du manifeste (ou de la directive) : RSA PKCS#1 v1.5, SHA-256, en base64."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    key = serialization.load_pem_private_key(key_pem, password=None)
    return base64.b64encode(key.sign(body.encode("utf-8"), padding.PKCS1v15(), hashes.SHA256())).decode()


def signature_header(body: str, key_pem: bytes) -> str:
    return f'sig="{sign(body, key_pem)}", keyid="main"'


def multipart(parts: list[tuple[str, str, Optional[str]]]) -> tuple[bytes, str]:
    """Une réponse multipart/mixed : (nom de la partie, JSON, signature ou None)."""
    boundary = "quaidheure-" + uuid.uuid4().hex
    out = []
    for name, body, sig in parts:
        head = [f"--{boundary}", f'content-disposition: form-data; name="{name}"', "content-type: application/json; charset=utf-8"]
        if sig:
            head.append(f"expo-signature: {sig}")
        out.append("\r\n".join(head) + "\r\n\r\n" + body + "\r\n")
    out.append(f"--{boundary}--\r\n")
    return "".join(out).encode("utf-8"), f"multipart/mixed; boundary={boundary}"


def latest_info(runtime: str, platform: str, url_base: str, base: Optional[str] = None, beta: bool = False, promoted: frozenset = frozenset(), current: Optional[str] = None) -> Optional[dict]:
    """Ce que montre la page « Mise à jour de l'appli » : la dernière version, ses nouveautés et son poids."""
    ups = updates_for(runtime, platform, base, beta, promoted)
    if not ups:
        return None
    m, size = manifest_for(ups[0], runtime, platform, url_base)
    info = read_info(ups[0])
    # le poids à télécharger : par rapport à la mise à jour qu'a le téléphone (`current`, son identifiant), sinon à celle
    # publiée juste avant (bêta comprise : un téléphone à jour l'a déjà), sinon le total
    every = updates_for(runtime, platform, base, beta=True)
    old = None
    if current:
        old = next((u for u in every[:12] if u != ups[0] and manifest_for(u, runtime, platform, url_base)[0]["id"] == current), None)
        if old is None and m["id"] == current:
            old = ups[0]
    if old is None and ups[0] in every and every.index(ups[0]) + 1 < len(every):
        old = every[every.index(ups[0]) + 1]
    size = download_size(ups[0], old, runtime, platform, url_base)
    return {"id": m["id"], "label": info.get("label"), "notes": info.get("notes") or [], "created_at": m["createdAt"], "size": size, "total": manifest_for(ups[0], runtime, platform, url_base)[1],
            "beta": is_beta(ups[0], promoted), "name": ups[0].name}
