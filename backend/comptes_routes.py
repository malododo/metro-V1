"""Les comptes (V14, ARCH-01) : s'inscrire, se connecter, confirmer son adresse, changer de mot de passe, supprimer son
compte, y ranger ses écrans et les partager. Premier domaine sorti de server.py, mêmes adresses (/api/account/…).

Les jetons, les mots de passe et l'envoi des e-mails restent dans server.py (tout le serveur s'en sert) : on les lit par
`S`, au moment de l'appel. Chargé à la fin de server.py, comme site_routes.py.
"""
import asyncio
import json
import secrets
import time
from typing import Optional
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Header, Request
from pydantic import BaseModel, Field

import server as S

router = APIRouter()


# V14 (SITE-02, 22/12, Malo : « on ne peut pas créer de compte sur le site pour le moment ») : depuis un navigateur, un compte ne
# se crée qu'avec le jeton d'un code d'invitation (les iPhone). L'appli Android, elle, n'envoie ni Origin ni Sec-Fetch-Site.
async def may_create(request: Optional[Request], beta_token: Optional[str]) -> bool:
    h = getattr(request, "headers", None) or {}
    if not (h.get("origin") or h.get("sec-fetch-site")):
        return True
    return isinstance(beta_token, str) and bool(beta_token) and await S.beta_token_ok(beta_token)

NO_CREATE = "Pas de compte avec cette adresse. Pour en créer un, il faut un code d’invitation."

# Les réglages de l'appli gardés dans le compte (la même liste que frontend/src/prefsSync.ts)
APP_PREFS = frozenset((
    "theme_pref", "accent_pref", "accent_icons", "font_pref", "lang_pref", "a11y_prefs", "home_bg_v1",
    "phone_home_v1", "phone_shortcuts_v1", "phone_shortcuts_wide_v1", "phone_shortcuts_grand_v1", "phone_shortcuts_full_v1", "phone_shortcuts_huge_v1", "phone_shortcuts_pos_v1",
    "screen_tiles_v1", "screen_tiles_wide_v1", "my_stations_v1", "timetable_tile_gare_v1",
    "map_look", "map_prefs_v1", "board_opts_v1", "journey_favs_v1", "journey_margin", "trip_warn_prefs_v1"))


class PrefsIn(BaseModel):
    items: dict[str, str] = Field(default_factory=dict, max_length=60)
    first: bool = False  # la première fois de cet appareil : il propose, il n'écrase pas
    source: str = Field(default="app", pattern="^(app|web)$")


@router.post("/account/prefs")
async def account_prefs(body: PrefsIn, authorization: Optional[str] = Header(default=None)):
    """Range les réglages changés sur un appareil et rend ceux du compte. Une ligne par réglage : le dernier changé gagne."""
    acc = await S.current_account(authorization)
    have = dict(acc.get("app_prefs") or {})
    new = {}
    for k, v in body.items.items():
        if k not in APP_PREFS or len(v) > 24000:
            continue
        old = have.get(k)
        if body.first and old and not (body.source == "app" and old.get("by") == "web"):
            continue
        new[k] = {"v": v, "by": body.source, "at": datetime.now(timezone.utc)}
    if new:
        await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {f"app_prefs.{k}": x for k, x in new.items()}})
        have.update(new)
    return {"prefs": {k: x["v"] for k, x in have.items() if k in APP_PREFS}}


@router.post("/account/signup")
async def signup(body: S.SignupIn, request: Request = None, x_beta_token: Optional[str] = Header(default=None)):
    await S.account_secret()
    if not await may_create(request, x_beta_token):
        raise HTTPException(403, "Pour créer un compte ici, il faut un code d’invitation.")
    email = S.clean_email(body.email)
    if await S.db.accounts.find_one({"email": email}):
        raise HTTPException(409, "Un compte existe déjà avec cette adresse")
    doc = {"email": email, "name": body.name.strip(), "pw": S.hash_password(body.password), "ver": 0,
           "created_at": datetime.now(timezone.utc).isoformat(), "devices": [], "prefs": {}}
    res = await S.db.accounts.insert_one(doc)
    acc = await S.db.accounts.find_one({"_id": res.inserted_id})
    await S.send_verify_code(acc)
    return {**S._auth_out(acc), "account": await S.account_public(acc)}


@router.post("/account/login")
async def login(body: S.LoginIn, request: Request = None):
    await S.account_secret()
    email = S.clean_email(body.email)
    ip = S.caller_ip(request) if request is not None else "?"
    fails = [t for t in S._login_fails.get(email, []) if t > time.time() - 600]
    if len(fails) >= 10 or (not S.guard.local(ip) and S._login_ip.blocked(ip)):
        raise HTTPException(429, "Trop d'essais : réessayez dans 10 minutes")
    acc = await S.db.accounts.find_one({"email": email})
    if not acc or not S.password_ok(body.password, acc.get("pw", "")):
        S._login_fails[email] = fails + [time.time()]
        S._login_ip.hit(ip)
        raise HTTPException(401, "E-mail ou mot de passe incorrect")
    S._login_fails.pop(email, None)
    if acc.get("verified"):  # prévenir d'une connexion (on la voit si ce n'est pas nous)
        asyncio.create_task(S.send_mail(email, "Nouvelle connexion à votre compte OptiGo",
                                      f"Bonjour {acc.get('name', '')},\n\nUn téléphone vient de se connecter à votre compte "
                                      f"(le {datetime.now(S.PARIS).strftime('%d/%m à %H:%M')}).\n\nSi ce n'est pas vous : "
                                      "changez votre mot de passe dans l'appli (Compte), puis « Déconnecter les autres appareils »."))
    return {**S._auth_out(acc), "account": await S.account_public(acc)}


@router.post("/account/verify")
async def verify_email(body: S.CodeIn, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    v = acc.get("verify")
    if not S.code_ok(v, body.code) and not S.code_ok(acc.get("verify_old"), body.code):  # 10.0 : le code du mail d'avant marche aussi
        if v:
            await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verify.n": v.get("n", 0) + 1}})
        raise HTTPException(400, "Code incorrect ou expiré")
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verified": True}, "$unset": {"verify": "", "verify_old": "", "verify_mail": ""}})
    acc["verified"] = True
    return await S.account_public(acc)
    S._acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite


@router.post("/account/verify/send")
@router.post("/account/verify/resend")
async def verify_resend(authorization: Optional[str] = Header(default=None)):
    """Renvoyer le mail de confirmation (10.0 : /account/verify/resend ; l'ancienne adresse reste). Au plus un envoi par
    minute et cinq par heure : au-delà, rien ne part et la réponse dit combien de secondes attendre."""
    acc = await S.current_account(authorization)
    if acc.get("verified"):
        return {"sent": False, "verified": True}
    wait = S.resend_wait(acc.get("verify_sends", []), time.time())
    if wait:
        return {"sent": False, "retry_after": wait, "mail_ready": S.mail_ready(), "error": f"Patientez {wait} s avant de renvoyer le code"}
    r = await S.send_verify_code(acc)
    return {"sent": r["ok"], "via": r["via"], "sent_at": r["sent_at"], "error": r["error"], "mail_ready": S.mail_ready(),
            "retry_after": S.resend_wait(acc.get("verify_sends", []), time.time())}


@router.post("/account/reset/request")
async def reset_request(body: S.ResetRequestIn):
    """Mot de passe oublié : un code par e-mail. La réponse est la même que le compte existe ou non."""
    email = S.clean_email(body.email)
    acc = await S.db.accounts.find_one({"email": email})
    if acc and (acc.get("reset") or {}).get("t", 0) < time.time() - 60:  # au plus un e-mail par minute
        c = S.new_code()
        await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"reset": {**{k: v for k, v in c.items() if k != "code"}, "t": time.time()}}})
        await S.send_mail(email, f"{c['code']} : réinitialiser votre mot de passe",
                        f"Bonjour {acc.get('name', '')},\n\nVoici votre code pour choisir un nouveau mot de passe : <b>{c['code']}</b>\n\n"
                        "Il est valable 30 minutes. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.")
    return {"ok": True, "mail_ready": S.mail_ready()}


@router.post("/account/reset/confirm")
async def reset_confirm(body: S.ResetConfirmIn):
    email = S.clean_email(body.email)
    acc = await S.db.accounts.find_one({"email": email})
    r = (acc or {}).get("reset")
    if not acc or not S.code_ok(r, body.code):
        if acc and r:
            await S.db.accounts.update_one({"_id": acc["_id"]}, {"$inc": {"reset.n": 1}})
        raise HTTPException(400, "Code incorrect ou expiré")
    ver = acc.get("ver", 0) + 1  # tous les téléphones connectés doivent se reconnecter
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"pw": S.hash_password(body.password), "ver": ver, "verified": True},
                                                       "$unset": {"reset": ""}})
    acc.update(ver=ver, verified=True)
    return {**S._auth_out(acc), "account": await S.account_public(acc)}
    S._acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite


class MailCodeIn(BaseModel):
    email: str


class MailCodeConfirmIn(BaseModel):
    email: str
    code: str = Field(min_length=4, max_length=12)
    name: str = Field(default="", max_length=40)


@router.post("/account/code")
async def mail_code_request(body: MailCodeIn, request: Request = None, x_beta_token: Optional[str] = Header(default=None)):
    """8.0 : se connecter (ou créer son compte) avec un code reçu par e-mail, sans mot de passe à retenir."""
    await S.account_secret()
    email = S.clean_email(body.email)
    if not S.mail_ready():
        raise HTTPException(503, "L'envoi d'e-mails n'est pas activé sur le serveur")
    rec = await S.db.mail_codes.find_one({"_id": email}) or {}
    if rec.get("t", 0) > time.time() - 45:  # un e-mail toutes les 45 s au plus
        raise HTTPException(429, "Un code vient d'être envoyé : patientez un instant")
    ip = S.caller_ip(request) if request is not None else "?"
    if S._mail_codes_mail.blocked(email) or (not S.guard.local(ip) and S._mail_codes_ip.blocked(ip)) or S._code_fails_mail.blocked(email):
        raise HTTPException(429, "Trop de codes demandés : réessayez dans une heure")
    S._mail_codes_mail.hit(email)
    S._mail_codes_ip.hit(ip)
    if not await S.db.accounts.find_one({"email": email}, {"_id": 1}) and not await may_create(request, x_beta_token):
        raise HTTPException(403, NO_CREATE)
    c = S.new_code()
    await S.db.mail_codes.update_one({"_id": email}, {"$set": {**{k: v for k, v in c.items() if k != "code"}, "t": time.time()}}, upsert=True)
    acc = await S.db.accounts.find_one({"email": email})
    hello = f"Bonjour {acc.get('name', '')}," if acc else "Bonjour,"
    ok = await S.send_mail(email, f"{c['code']} : votre code OptiGo",
                         f"{hello}\n\nVoici votre code pour {'vous connecter' if acc else 'créer votre compte'} : <b>{c['code']}</b>\n\n"
                         "Il est valable 30 minutes. Si vous n'avez rien demandé, ignorez ce message.")
    if not ok:
        raise HTTPException(502, "L'e-mail n'est pas parti : réessayez dans un instant")
    return {"sent": True, "exists": bool(acc)}


@router.post("/account/code/confirm")
async def mail_code_confirm(body: MailCodeConfirmIn, request: Request = None, x_beta_token: Optional[str] = Header(default=None)):
    await S.account_secret()
    email = S.clean_email(body.email)
    rec = await S.db.mail_codes.find_one({"_id": email})
    if S._code_fails_mail.blocked(email) or not S.code_ok(rec, body.code):
        if rec:
            await S.db.mail_codes.update_one({"_id": email}, {"$inc": {"n": 1}})
            S._code_fails_mail.hit(email)
        raise HTTPException(400, "Code incorrect ou expiré")
    await S.db.mail_codes.delete_one({"_id": email})
    acc = await S.db.accounts.find_one({"email": email})
    if not acc and not await may_create(request, x_beta_token):
        raise HTTPException(403, NO_CREATE)
    if not acc:  # premier passage : le compte est créé (l'e-mail est confirmé, puisque le code y est arrivé)
        doc = {"email": email, "name": (body.name or email.split("@")[0]).strip()[:40], "pw": S.hash_password(secrets.token_urlsafe(24)),
               "ver": 0, "verified": True, "created_at": datetime.now(timezone.utc).isoformat(), "devices": [], "prefs": {}}
        res = await S.db.accounts.insert_one(doc)
        acc = await S.db.accounts.find_one({"_id": res.inserted_id})
    elif not acc.get("verified"):
        # V11 (Q01) : la vraie propriétaire de l'adresse arrive. Un compte jamais confirmé a pu être créé par quelqu'un
        # d'autre avec son adresse : ses sessions sont fermées et son mot de passe ne sert plus
        ver = acc.get("ver", 0) + 1
        await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verified": True, "ver": ver, "pw": S.hash_password(secrets.token_urlsafe(24))}})
        acc.update(verified=True, ver=ver)
        S._acc_state.pop(str(acc["_id"]), None)
    return {**S._auth_out(acc), "account": await S.account_public(acc)}


@router.post("/account/logout_others")
async def logout_others(authorization: Optional[str] = Header(default=None)):
    """Déconnecte tous les autres téléphones (et le site) ; celui-ci reçoit un nouveau jeton."""
    acc = await S.current_account(authorization)
    ver = acc.get("ver", 0) + 1
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"ver": ver}})
    acc["ver"] = ver
    S._acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return S._auth_out(acc)


@router.get("/account")
async def get_account(authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    await S.auto_backup(acc)  # 10.0 : une fois par jour au plus, la copie des réglages de ses écrans
    return await S.account_public(acc)


@router.put("/account")
async def update_account(body: S.AccountUpdate, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.prefs is not None:
        if len(json.dumps(body.prefs)) > 4000:
            raise HTTPException(422, "Préférences trop longues")
        upd["prefs"] = body.prefs
    if body.avatar is not None:
        try:
            upd["avatar"] = S.avatar_jpeg(body.avatar) if body.avatar else None
        except Exception:
            raise HTTPException(422, "Image illisible")
    if body.birthday is not None:
        upd["birthday"] = body.birthday.model_dump()
    if body.clear_birthday:
        upd["birthday"] = None
    for k in ("city", "bio", "color"):
        if getattr(body, k) is not None:
            upd[k] = getattr(body, k).strip()
    if body.auto_backup is not None:
        upd["auto_backup"] = body.auto_backup
    if body.last_device is not None:
        upd["last_device"] = body.last_device
    if upd:
        await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": upd})
        acc.update(upd)
    if "birthday" in upd or "name" in upd:
        await S.spread_birthday(acc)
    return await S.account_public(acc)


@router.post("/account/password")
async def change_password(body: S.PasswordIn, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    if not S.password_ok(body.old, acc.get("pw", "")):
        raise HTTPException(401, "Mot de passe actuel incorrect")
    ver = acc.get("ver", 0) + 1  # les autres téléphones devront se reconnecter
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"pw": S.hash_password(body.new), "ver": ver}})
    acc["ver"] = ver
    S._acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return S._auth_out(acc)


class DeleteAccountIn(BaseModel):
    email: str
    password: str = Field(default="", max_length=200)
    # V14 (sécurité, point 11) : un compte créé avec un code par e-mail (8.0) n'a pas de mot de passe connu de son
    # propriétaire ; il prouve que c'est lui avec un code reçu à son adresse (POST /account/code)
    code: str = Field(default="", max_length=12)


@router.post("/account/delete")
async def delete_account(body: DeleteAccountIn, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    if S.clean_email(body.email) != acc["email"]:
        raise HTTPException(401, "Mot de passe incorrect")
    if body.code:
        rec = await S.db.mail_codes.find_one({"_id": acc["email"]})
        if S._code_fails_mail.blocked(acc["email"]) or not S.code_ok(rec, body.code):
            if rec:
                await S.db.mail_codes.update_one({"_id": acc["email"]}, {"$inc": {"n": 1}})
                S._code_fails_mail.hit(acc["email"])
            raise HTTPException(401, "Code incorrect ou expiré")
        await S.db.mail_codes.delete_one({"_id": acc["email"]})
    elif not S.password_ok(body.password, acc.get("pw", "")):
        raise HTTPException(401, "Mot de passe incorrect")
    aid = str(acc["_id"])
    # V14 (point 11) : son anniversaire quitte aussi les écrans où il avait été recopié (le sien et ceux qu'on lui partage)
    acc["birthday"] = None
    await S.spread_birthday(acc)
    async for doc in S.db.devices.find({"account_ids": aid}, {"device_id": 1, "account_ids": 1}):
        await S.db.devices.update_one({"_id": doc["_id"]}, {"$set": {"account_ids": [x for x in doc.get("account_ids", []) if x != aid]}})
    await S.db.backups.delete_many({"account_id": aid})  # 10.0 : ses sauvegardes automatiques partent avec lui
    await S.db.accounts.delete_one({"_id": acc["_id"]})
    S._acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return {"deleted": True}


@router.post("/account/devices")
async def link_device(body: S.AccountDeviceIn, request: Request = None, authorization: Optional[str] = Header(default=None),
                      x_pin: Optional[str] = Header(default=None)):
    """Relie un écran au compte (avec son code PIN s'il en a un) : on le retrouvera sur tous ses téléphones."""
    acc = await S.current_account(authorization)
    dev = await S.load_device(body.device_id, request)
    S.check_pin(dev, x_pin)
    aid = str(acc["_id"])
    if aid not in dev.account_ids:
        dev.account_ids.append(aid)
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"account_ids": dev.account_ids[-20:]}})
    devices = [d for d in acc.get("devices", []) if d["id"] != dev.device_id]
    old = next((d for d in acc.get("devices", []) if d["id"] == dev.device_id), None)
    devices.append({"id": dev.device_id, "name": body.name.strip() or (old or {}).get("name") or "Mon écran"})
    acc["devices"] = devices[-20:]
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": acc["devices"]}})
    if acc.get("birthday"):
        await S.spread_birthday(acc)
    return await S.account_public(acc)


@router.delete("/account/devices/{device_id}")
async def unlink_device(device_id: str, authorization: Optional[str] = Header(default=None)):
    """Retire un écran du compte ; si on l'avait reçu en partage, le partage s'arrête."""
    acc = await S.current_account(authorization)
    device_id = device_id.upper()
    aid = str(acc["_id"])
    acc["devices"] = [d for d in acc.get("devices", []) if d["id"] != device_id]
    await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": acc["devices"]}})
    doc = await S.db.devices.find_one({"device_id": device_id})
    if doc:
        await S.db.devices.update_one({"device_id": device_id}, {"$set": {
            "account_ids": [x for x in doc.get("account_ids", []) if x != aid],
            "shares": [sh for sh in doc.get("shares", []) if sh.get("email") != acc["email"]]}})
    return await S.account_public(acc)


@router.post("/devices/{device_id}/share")
async def share_device(device_id: str, body: S.ShareIn, request: Request = None, x_pin: Optional[str] = Header(default=None),
                       authorization: Optional[str] = Header(default=None)):
    """Partage l'écran avec quelqu'un, par son e-mail : il apparaît dans son appli dès qu'il se connecte."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    email = S.clean_email(body.email)
    by = ""
    t = S.read_token(authorization[7:]) if authorization and authorization.lower().startswith("bearer ") else None
    if t:
        me = await S.db.accounts.find_one({"_id": ObjectId(t["a"])})
        by = (me or {}).get("name", "")
        if me and me["email"] == email:
            raise HTTPException(422, "C'est votre propre adresse")
    if not any(sh.email == email for sh in dev.shares):
        if len(dev.shares) >= 20:
            raise HTTPException(422, "Trop de partages")
        dev.shares.append(S.Share(email=email, by=by))
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"shares": [sh.model_dump() for sh in dev.shares]}})
    return S.device_public(dev)


@router.delete("/devices/{device_id}/share/{email}")
async def unshare_device(device_id: str, email: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    email = email.strip().lower()
    dev.shares = [sh for sh in dev.shares if sh.email != email]
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"shares": [sh.model_dump() for sh in dev.shares]}})
    return S.device_public(dev)
