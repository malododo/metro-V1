"""Génère les pages du site (en-tête et pied communs)."""
import hashlib
import pathlib
OUT = pathlib.Path(__file__).resolve().parent.parent
BRAND = "OptiGo"
SVG_S = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'

def icon(path):
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{path}</svg>'

ICONS = {
    "nav": icon('<path d="M21 3 3 10.5l7.5 3L14 21z"/>'),
    "chev": icon('<path d="m9 6 6 6-6 6"/>'),
    "phone": icon('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>'),
    "add": icon('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>'),
    "screen": icon('<rect x="3" y="4" width="18" height="13" rx="3"/><path d="M8 21h8M12 17v4"/>'),
    "home": icon('<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>'),
    "battery": icon('<rect x="2" y="7" width="17" height="10" rx="2.5"/><path d="M22 11v2M6 10.5v3M9.5 10.5v3"/>'),
    "cal": icon('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
    "cloud": icon('<path d="M7 18a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1.5A3.3 3.3 0 0 1 17 18z"/>'),
    "warn": icon('<path d="M12 4 2.8 20h18.4zM12 10v4M12 17.3v.01"/>'),
}

def search(ph, idn="q"):
    return (f'<div class="search" id="{idn}"><label>{SVG_S}<span class="sr">Rechercher une station</span>'
            f'<input type="search" placeholder="{ph}" autocomplete="off" enterkeyhint="search" spellcheck="false"></label>'
            f'<div class="results" role="listbox" hidden></div></div>')

def asset_url(name):
    digest = hashlib.sha256((OUT / "assets" / name).read_bytes()).hexdigest()[:10]
    return f"/assets/{name}?v={digest}"

def eink(kind="t"):
    """L'écran de l'objet dans son cadre, dessiné en HTML : net à toutes les tailles, jamais étiré (SITE-06)."""
    body = {
        "t": ('<div role="img" aria-label="L’écran en Transport : ligne 12 à Abbesses, le métro dans 6 minutes, partir dans 2 minutes">'
              '<span class="st"><i>12</i>Abbesses</span><span class="mid"><span class="n">6<small>min</small></span><span class="nx">Prochain métro<b>08:13</b></span></span>'
              '<span class="go"><b>Partir dans 2 min</b>Puis 08:17 · 08:21</span><span class="ft"><span>08:07</span><span>8°</span></span></div>'),
        "h": '<div class="clock" role="img" aria-label="L’écran en Horloge : 14 h 32"><b>14:32</b><span>Samedi 26 décembre</span></div>',
        "m": '<div class="msg" role="img" aria-label="L’écran en Maison : un message de Maman">Message de Maman<b>Je rentre à 20 h, le gratin est au four</b><strong>18:50</strong></div>',
    }[kind]
    return f'<div class="eink">{body}</div>'

def bar(cur=""):
    """La seule barre du site : le nom, trois liens, et l'appli."""
    links = "".join(f'<a href="{h}"{" aria-current=page" if k == cur else ""}>{t}</a>' for t, h, k in
                    [("Carte", "/app/carte", "carte"), ("L’objet", "/objet", "objet"), ("iPhone", "/aide#iphone", "iphone")])
    return (f'<a class="skip-link" href="#contenu">Aller au contenu</a>\n<header class="W nav"><a class="home" href="/" aria-label="{BRAND}, accueil">{BRAND}</a>'
            f'<nav class="links" aria-label="Pages du site" style="display:contents">{links.replace("<a ", chr(60) + "a class=only-pc ")}</nav><a class="in" href="/app/">Se connecter</a></header>')

def rows(items):
    out = ""
    for ic, color, title, sub, href, val in items:
        tag, end = (f'a href="{href}"', "a") if href else ("div", "div")
        out += (f'<{tag}><span class="i" style="background:{color}">{ICONS[ic]}</span><span class="x">{title}{f"<small>{sub}</small>" if sub else ""}</span>'
                + (f'<span class="v">{val}</span>' if val else "") + (f'<span class="chev" aria-hidden="true">›</span>' if href else "") + f'</{end}>')
    return f'<div class="card set">{out}</div>'

def page(name, title, desc, body, script, cur="", nav=True, foot=True, extra_head=""):
    """`{NAV}` dans le corps : la barre est dans le bandeau (accueil, objet) ; sinon elle est au-dessus de la page."""
    navh = bar(cur) if nav else ""
    footh = ""
    if foot:
        footh = ('<footer class="foot"><div class="W"><a class="only-tel" href="/app/carte">Carte</a><a href="/objet">L’objet</a><a href="/aide">Aide</a>'
                 '<a href="/mentions">Mentions légales</a><a href="/confidentialite">Confidentialité</a><span class="src">Horaires : Île-de-France Mobilités (PRIM) et les données ouvertes '
                 'des réseaux de transport. Fond de carte : © contributeurs OpenStreetMap.</span></div></footer>')
    script_tag = f'<script src="{asset_url(script)}" defer></script>' if script else ""
    full_title = f"{title} · {BRAND}" if title else f"{BRAND} · À quelle heure partir ?"
    band = "#2388F3" if name == "index" else "#0B7D4F" if name == "objet" else "#EBEBF0"
    html = f'''<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{full_title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="{band}">
<meta property="og:title" content="{full_title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="/assets/img/og.png">
<meta property="og:type" content="website">
<link rel="icon" href="/assets/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/img/icon-180.png">
<link rel="preload" href="/assets/fonts/Inter-Bold.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="{asset_url("site.css")}">
{extra_head}<script src="{asset_url("site.js")}" defer></script>
{script_tag}
</head>
<body class="page-{name}">
{(body.replace('{NAV}', navh) if '{NAV}' in body else navh + chr(10) + body).replace('<main ', '<main id="contenu" tabindex="-1" ', 1)}
{footh}
</body>
</html>
'''
    (OUT / f"{name}.html").write_text(html, encoding="utf-8")

def moved(name, to, label):
    """Une ancienne adresse du site : la même chose est maintenant dans l'appli (SITE-02). Le lien marche toujours."""
    (OUT / f"{name}.html").write_text(f'''<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>{BRAND}</title>
<link rel="stylesheet" href="{asset_url("site.css")}">
<script src="{asset_url("ancien.js")}"></script>
</head>
<body data-to="{to}"><main class="W" style="padding-top:40px"><a class="pill go" href="{to}">{label}</a></main></body>
</html>
''', encoding="utf-8")

PHONE = f'''<div class="phone only-pc" aria-hidden="true"><div class="scr">
<div class="top"><div class="t1">Mes transports</div><div class="t2">Où allez-vous ?</div><div class="f">{SVG_S}Une adresse, une station…</div></div>
<div class="c l"><div class="r"><i class="bul l12" style="font-style:normal">12</i><span><b>Abbesses</b><small>● Trafic normal</small></span><em>6 <i>min</i></em></div>
<div class="r"><i class="bul l2" style="font-style:normal">2</i><span><b>Anvers</b><small>● Trafic normal</small></span><em>2 <i>min</i></em></div>
<div class="r"><i style="width:26px;display:flex;justify-content:center;color:var(--sky)"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 3 3 10.5l7.5 3L14 21z"/></svg></i><span><b>Autour de moi</b><small style="color:var(--mut)">Pigalle, 6 min à pied</small></span><em>1 <i>min</i></em></div></div>
<div class="c g"><div class="tall"><span class="n" style="color:#00798C">Horaires</span><p><strong>Mairie d’Issy</strong>6 min puis 10</p><p><strong>Aubervilliers</strong>3 min puis 7</p></div><div><span class="n" style="color:var(--blue)">Météo</span><b>8°</b></div><div><span class="n" style="color:#C4001A">Trafic</span><b style="font-size:14px;color:var(--ok)">Tout roule</b></div></div>
</div></div>'''
POCHE = [("phone", "#34A853", "Android", "L’appli complète, avec les alertes", "/aide#android", ""),
         ("add", "#0A84FF", "iPhone", "À garder sur l’écran d’accueil, sans rien installer", "/aide#iphone", "")]

page("index", "", "OptiGo calcule à quelle heure partir, marche jusqu’à la station comprise. La carte, vos trajets, et un écran dans l’entrée.", f'''<div class="hero">
{{NAV}}
<div class="W start"><div><h1>À quelle heure partir&nbsp;?</h1><p>OptiGo compte aussi la marche jusqu’à la station.</p>
{search("Une adresse, une station…")}
<a class="around" href="/app/carte?near=1">{ICONS["nav"]}Autour de moi</a></div></div>
</div>
<main class="W home-main">
{PHONE}
<div class="only-tel">{rows([("nav", "#0A84FF", "Autour de moi", "Les stations proches et la marche", "/app/carte?near=1", "")])}</div>
<div class="duo">
<section class="card" aria-labelledby="h-carte"><div class="cap"><h2 class="h2" id="h-carte">La carte</h2><a class="pill" href="/app/carte" aria-label="Ouvrir la carte">Ouvrir</a></div><a class="map" href="/app/carte" tabindex="-1" aria-hidden="true"></a></section>
<section class="card obj" aria-labelledby="h-objet"><h2 class="h2" id="h-objet">L’écran, dans l’entrée</h2><p>On le regarde en mettant ses chaussures.</p>{eink()}<a class="pill" href="/objet">Voir l’objet</a></section>
</div>
<section id="mine" hidden><h2 class="h2">Mes stations</h2><div id="mineList"></div></section>
<h2 class="h2 after">Sur votre téléphone</h2>
<div id="poche">{rows(POCHE)}</div>
</main>''', "home.js")

moved("station", "/app/carte", "Ouvrir la station dans OptiGo")
moved("trafic", "/app/dashboard?info=trafic", "Voir l’info trafic dans OptiGo")
moved("compte", "/app/reglages/compte?mode=connexion", "Ouvrir mon compte dans OptiGo")
moved("app", "/app/", "Ouvrir OptiGo")

page("plein", "Plein écran", "Le tableau des départs d’une station, en grand.", '''<main class="board">
<header><h1 id="name">Station</h1><span class="clock" id="clock"></span></header>
<div class="rows" id="rows"></div>
<footer><span id="upd"></span><a href="#" id="back">Quitter le plein écran</a></footer>
</main>''', "plein.js", nav=False, foot=False)

page("chez", "Chez moi", "Pour venir, et pour rentrer : les transports depuis chez votre hôte.", '''<main class="W">
<div id="chez" hidden>
<h1 class="H" id="title">Chez</h1>
<p class="S" id="where"></p>
<div class="g2">
<div>
<h2 class="lab">Venir</h2>
<div class="card pad" id="come">
<p style="margin:0 0 14px" id="comeTxt">Votre trajet jusqu’à la station, depuis là où vous êtes.</p>
<button class="btn" id="comeBtn" type="button">Utiliser ma position</button>
<p class="err" id="comeErr" hidden></p>
</div>
<h2 class="lab" id="motLab">Laisser un mot</h2>
<form id="mot" class="card pad">
<label class="sr" for="motText">Votre mot</label>
<textarea class="field" id="motText" maxlength="60" required placeholder="On arrive dans 10 min !"></textarea>
<div style="display:flex;gap:8px;margin-top:8px"><label class="sr" for="motFrom">Votre prénom</label>
<input class="field" id="motFrom" maxlength="20" placeholder="Votre prénom" autocomplete="given-name">
<button class="btn2" type="submit" style="height:50px">Envoyer</button></div>
<p class="note" id="motNote" style="margin:10px 0 0">Il s’affiche sur son écran pendant 3 heures.</p>
</form>
</div>
<div>
<h2 class="lab">Rentrer ce soir</h2>
<div class="card" id="home"><div class="sk"><i></i></div><div class="sk"><i></i></div><div class="sk"><i></i></div></div>
<h2 class="lab">Maintenant</h2>
<div class="card" id="now"><div class="sk"><i></i></div><div class="sk"><i></i></div></div>
<p class="note">Cette page ne montre pas d’adresse, seulement la station. Votre hôte peut la désactiver à tout moment.</p>
</div>
</div>
</div>
<div id="gone" hidden><h1 class="H">Page introuvable</h1><p class="S">Ce lien n’existe pas ou a été désactivé par son propriétaire.</p><a class="btn2" href="/app/carte">Ouvrir la carte</a></div>
</main>''', "chez.js", cur="")

# la photo de l'objet : posée dans assets/img/objet.jpg, elle apparaît toute seule (en attendant : les faits seulement)
PHOTO = (OUT / "assets/img/objet.jpg").exists()
FACTS = rows([("screen", "#0A84FF", "Écran", "", "", "7,5 pouces, encre noire"), ("home", "#8B5E3C", "Coque", "", "", "En bois"),
              ("battery", "#34A853", "Batterie", "", "", "Rechargée en USB-C"), ("phone", "#AF52DE", "Réglages", "", "", "Depuis l’appli")])
page("objet", "L’objet", "Un écran à encre de 7,5 pouces, dans l’entrée : vos transports, l’horloge et la maison.", f'''<div class="hero line">
{{NAV}}
<div class="W start o"><div><h1>Un coup d’œil avant de sortir</h1><p>Un écran à encre dans l’entrée. Toujours visible, jamais allumé.</p></div></div>
</div>
<main class="W obj-main">
<div class="shown">{eink()}</div>
<h2 class="h2 ways">Trois façons de s’en servir</h2>
<div class="trio">
<section class="card">{eink("t")}<h3>Transport</h3><p>Le prochain métro, et quand partir</p></section>
<section class="card">{eink("h")}<h3>Horloge</h3><p>L’heure, et rien d’autre</p></section>
<section class="card">{eink("m")}<h3>Maison</h3><p>Un mot envoyé depuis un téléphone</p></section>
</div>
<div class="facts{"" if PHOTO else " solo"}">{'<img src="/assets/img/objet.jpg" alt="L’écran OptiGo, posé dans l’entrée" loading="lazy">' if PHOTO else ""}{FACTS}</div>
<p style="margin:20px 0 0"><a class="pill" href="/aide#ecran">Comment l’installer</a></p>
</main>''', "", cur="objet")

page("aide", "Aide", "Installer l’appli, relier l’écran, et les réponses aux questions fréquentes.", '''<main class="W"><div class="g2">
<div>
<h1 class="H">Aide</h1>
<p class="S">Ouvrez OptiGo dans votre navigateur pour choisir votre station, consulter vos départs et préparer vos trajets.</p>
<a class="pill go" href="/app/">Ouvrir l’appli</a>
<h2 class="lab" id="iphone">Garder OptiGo sur iPhone</h2>
<p>Dans Safari, ouvrez l’appli, touchez <strong>Partager</strong>, puis <strong>Sur l’écran d’accueil</strong>. Si l’option apparaît, activez « Ouvrir comme app web », puis touchez <strong>Ajouter</strong>.</p>
<h2 class="lab" id="android">Sur Android</h2>
<p id="apkTxt">L’appli complète, avec les alertes et les widgets, est en bêta. En attendant, OptiGo s’ouvre aussi dans le navigateur.</p>
<h2 class="lab" id="ecran">Relier l’écran</h2>
<div class="card pad"><ol class="steps">
<li><span>Dans l’appli, ajoutez un écran. Son code d’appairage est dans Réglages.</span></li>
<li><span>Branchez l’écran. Il ouvre un réseau Wi-Fi « OptiGo » : rejoignez-le avec votre téléphone.</span></li>
<li><span>Choisissez le Wi-Fi de la maison et tapez le code d’appairage. L’écran affiche vos lignes une minute plus tard.</span></li>
</ol></div>
<p class="note">Un proche veut le régler aussi ? Appuyez trois fois sur le bouton de l’écran : il montre un QR code à scanner avec l’appli.</p>
</div>
<div>
<h2 class="lab" style="margin-top:44px">Questions fréquentes</h2>
<div class="card pad">
<details><summary>Faut-il un compte pour le site ?</summary><p>Non. La carte, les départs et les trajets marchent sans compte. Le compte sert à retrouver vos écrans et à créer votre page « Chez moi ».</p></details>
<details><summary>D’où viennent les horaires ?</summary><p>D’Île-de-France Mobilités pour l’Île-de-France, et des données ouvertes des réseaux ailleurs en France. Quand un réseau ne donne pas les minutes en direct, ce sont les horaires prévus.</p></details>
<details><summary>Qu’est-ce que la page « Chez moi » ?</summary><p>Un lien à donner à vos invités : comment venir depuis là où ils sont, le dernier métro pour rentrer, et un mot à laisser sur votre écran. Elle montre la station, jamais l’adresse. <a href="/chez-moi">Créer ou gérer ma page</a></p></details>
<details><summary>Et les alertes sur iPhone ?</summary><p>Il faut iOS 16.4 ou plus récent, et OptiGo gardé sur l’écran d’accueil. Ouvrez-le depuis là, puis touchez « Prévenir » sur un passage : l’iPhone demande votre accord une fois.</p></details>
<details><summary>L’écran a besoin d’une prise ?</summary><p>Il marche sur batterie ou branché. Son niveau de batterie se voit dans l’appli.</p></details>
</div>
</div>
</div></main>''', "aide.js", cur="aide")

page("chez-moi", "Ma page « Chez moi »", "Un lien pour vos invités : venir, rentrer, et un mot sur votre écran.", f'''<main class="W">
<section id="out" hidden><div class="g2"><div>
<h1 class="H">Ma page « Chez moi »</h1>
<p class="S">Un lien pour vos invités : venir, rentrer, et un mot sur votre écran. Connectez-vous avec l’e-mail de votre compte OptiGo, on vous envoie un code.</p>
<form id="f1" class="card pad"><label class="sr" for="email">E-mail</label>
<input class="field" id="email" type="email" required autocomplete="email" placeholder="vous@exemple.fr" inputmode="email">
<button class="btn" type="submit" style="margin-top:10px">Recevoir un code</button><p class="err" hidden></p></form>
<form id="f2" class="card pad" hidden><p style="margin:0 0 12px">Code envoyé à <b id="sentTo"></b>.</p>
<label class="sr" for="code">Code</label><div class="code"><input class="field" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="······"></div>
<label class="sr" for="fname">Prénom</label><input class="field" id="fname" maxlength="40" placeholder="Votre prénom" autocomplete="given-name" style="margin-top:8px" hidden>
<button class="btn" type="submit" style="margin-top:10px">Valider</button><p class="err" hidden></p>
<p class="note" style="margin:10px 0 0"><button class="link" type="button" id="again">Changer d’e-mail</button></p></form>
</div></div></section>
<section id="in" hidden>
<h1 class="H">Ma page « Chez moi »</h1>
<div class="g2">
<div>
<div id="chezList"></div>
<form id="chezForm" class="card pad" hidden>
<p style="margin:0 0 12px">Un lien pour vos invités : venir, rentrer, et un mot sur votre écran.</p>
<label class="lab" style="margin:0 0 6px;display:block" for="cScreen">Écran</label><select class="field" id="cScreen"></select>
<label class="lab" style="margin:14px 0 6px;display:block" for="cName">Votre prénom</label><input class="field" id="cName" maxlength="30" required>
<span class="lab" style="margin:14px 0 6px;display:block">Votre station</span>
{search("Une station près de chez vous", "cSearch")}
<p class="note" id="cPicked" hidden></p>
<label class="lab" style="margin:14px 0 6px;display:block" for="cWalk">Minutes à pied jusqu’à la station</label><input class="field" id="cWalk" type="number" min="0" max="40" value="5" style="width:120px">
<div class="bar"><button class="btn2" type="submit">Créer la page</button></div><p class="err" hidden></p>
</form>
</div>
<div>
<h2 class="lab" style="margin-top:0">Compte</h2>
<div class="card"><div class="row"><span class="dir mut" id="mail"></span><button class="link" id="logout" type="button">Se déconnecter</button></div></div>
</div>
</div>
</section>
</main>''', "chez-moi.js", cur="")

page("confidentialite", "Politique de confidentialité", "Comment OptiGo utilise vos données, Google Tasks et Gmail, et comment gérer vos autorisations.", '''<main class="W" style="max-width:760px">
<h1 class="H">Politique de confidentialité</h1>
<p class="S">OptiGo · Mise à jour le 22 décembre 2026</p>
<div class="card pad">
<p>Cette politique concerne le site optigoing.fr, l’application OptiGo et ses fonctions destinées à l’écran connecté. OptiGo est un projet indépendant qui vous aide à consulter vos transports et à afficher les informations que vous choisissez sur votre écran.</p>
<p>Pour toute question sur vos données ou pour exercer vos droits, contactez l’assistance OptiGo à <a href="mailto:optigoassist@gmail.com">optigoassist@gmail.com</a>.</p>
</div>
<h2 class="lab">Les informations utilisées par OptiGo</h2>
<div class="card pad">
<p>Selon les fonctions activées, OptiGo utilise vos stations et trajets favoris, les lieux que vous enregistrez, les réglages de votre écran et les contenus que vous lui transmettez. Votre position, lorsque vous autorisez son utilisation, sert aux recherches de proximité et aux itinéraires. Les lieux enregistrés dans vos profils peuvent être conservés avec les réglages de l’écran.</p>
<p>La création d’un compte permet de retrouver vos écrans. L’adresse e-mail, le prénom renseigné, les informations d’authentification et les associations avec vos écrans servent à gérer ce compte. Les réglages de l’application (apparence, accueil, gares, trajets favoris) sont rangés dans le compte pour vous suivre d’un appareil à l’autre ; ils disparaissent avec lui. Certaines préférences et informations de session sont également conservées sur votre appareil ou dans votre navigateur.</p>
<p>Si vous activez les alertes dans un navigateur (iPhone ou ordinateur), le serveur garde l’adresse d’envoi donnée par ce navigateur et le texte de chaque alerte jusqu’à son heure, puis les efface. Le message est chiffré : le service d’envoi du navigateur (Apple, Google, Mozilla ou Microsoft) le transporte sans pouvoir le lire.</p>
<p>Les échanges avec le service produisent des informations techniques nécessaires à son fonctionnement et au diagnostic des erreurs, telles que les requêtes, leurs dates et leur résultat.</p>
</div>
<h2 class="lab">Connexion à Google et Google Tasks</h2>
<div class="card pad">
<p>Lorsque vous choisissez « Relier Google Tasks », Google vous présente les autorisations demandées. OptiGo reçoit l’adresse e-mail du compte choisi et une autorisation de lecture des tâches. Le serveur lit les identifiants et noms de vos listes, puis les titres et échéances des tâches de la liste sélectionnée pour les afficher dans l’application et sur votre écran.</p>
<p>Google fournit des jetons d’autorisation au serveur OptiGo. Ils permettent d’actualiser les informations, y compris lorsque votre téléphone est fermé. L’adresse du compte, les informations sur les listes et le jeton de renouvellement sont enregistrés avec l’écran associé.</p>
</div>
<h2 class="lab">Connexion à Gmail</h2>
<div class="card pad">
<p>Lorsque vous activez Gmail, OptiGo demande l’autorisation Google de lecture des e-mails. Cette autorisation couvre la lecture de la boîte Gmail. La fonction actuelle recherche jusqu’à huit messages non lus dans la boîte de réception principale et récupère leur identifiant, leur expéditeur, leur objet et leur date pour les présenter sur l’écran.</p>
<p>Ces informations sont traitées par le serveur et temporairement conservées en mémoire pour actualiser l’affichage. L’accès Google Tasks et l’accès Gmail utilisent la même connexion Google associée à l’écran.</p>
</div>
<h2 class="lab">Finalités et destinataires</h2>
<div class="card pad">
<p>Les données reçues de Google sont utilisées exclusivement pour les fonctions que vous activez, leur affichage, leur actualisation et le fonctionnement technique nécessaire à ces fonctions. L’utilisation des informations reçues des API Google respecte la <a href="https://developers.google.com/terms/api-services-user-data-policy">politique Google API Services User Data Policy</a>, notamment ses exigences d’utilisation limitée, ainsi que la <a href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy">politique relative aux données Google Workspace</a>.</p>
<p>Les données transitent entre Google, le serveur OptiGo, votre application et l’écran associé. Les personnes qui voient physiquement cet écran ou disposent d’un accès à ses réglages peuvent voir les informations que vous y affichez. Choisissez les informations affichées en fonction de cet accès.</p>
<p>Le service est hébergé chez netcup GmbH, Daimlerstraße 25, 76185 Karlsruhe, Allemagne. Les prestataires techniques interviennent pour l’hébergement et le fonctionnement du service. Les e-mails de connexion OptiGo utilisent un service d’envoi distinct de la connexion Gmail destinée à votre écran.</p>
</div>
<h2 class="lab">Conservation et protection</h2>
<div class="card pad">
<p>Vos réglages et l’association à Google sont conservés tant que l’écran concerné existe et que cette association reste enregistrée. Les derniers résultats Google Tasks et Gmail sont mis en cache en mémoire pour limiter les appels et peuvent servir de dernier résultat disponible en cas d’erreur réseau. Ces caches sont renouvelés lors des lectures suivantes et disparaissent au redémarrage du service ou lors de la suppression des données de l’écran.</p>
<p>Le jeton de renouvellement Google est conservé côté serveur pour permettre les actualisations. Les communications publiques avec OptiGo utilisent HTTPS. L’accès à un écran dépend de son association, de son code et, lorsqu’il est activé, de son code PIN.</p>
</div>
<h2 class="lab">Retirer les accès et supprimer les données</h2>
<div class="card pad">
<ul>
<li>Dans les réglages des notifications, délier Gmail arrête sa lecture et efface son cache. La connexion Google reste disponible pour Google Tasks.</li>
<li>Dans les réglages des tâches, « Délier Google Tasks » retire l’association Google enregistrée pour cet écran, y compris son jeton, et demande la révocation de l’autorisation Google. Cela affecte également Gmail pour cet écran.</li>
<li>Vous pouvez retirer directement l’autorisation OptiGo depuis les <a href="https://myaccount.google.com/connections">connexions de votre compte Google</a>.</li>
<li>La suppression des données d’un écran dans OptiGo efface ses réglages, ses connexions, ses caches et ses sauvegardes gérées par l’application. Cette opération concerne aussi les personnes qui partagent cet écran.</li>
<li>La suppression du compte OptiGo efface le compte et ses sauvegardes associées. Les écrans partagés disposent de leur propre suppression. Pour retirer aussi leurs données, supprimez les écrans concernés ou contactez l’assistance.</li>
</ul>
<p>Un écran à encre électronique peut conserver sa dernière image jusqu’à son prochain rafraîchissement. Rafraîchissez-le après avoir retiré une information personnelle.</p>
</div>
<h2 class="lab">Vos choix et vos droits</h2>
<div class="card pad">
<p>Vous choisissez les connexions Google à activer et pouvez retirer votre autorisation à tout moment. Les données de compte et les réglages servent à fournir les fonctions demandées. La sécurité et le diagnostic technique servent au bon fonctionnement du service.</p>
<p>Vous pouvez demander l’accès, la rectification ou la suppression de vos données et, selon votre situation, leur portabilité, la limitation du traitement ou vous y opposer. Écrivez à <a href="mailto:optigoassist@gmail.com">optigoassist@gmail.com</a> en indiquant l’adresse associée à votre compte ou le code de l’écran concerné. Une vérification de votre identité ou de votre accès à l’écran peut être nécessaire.</p>
<p>Vous pouvez également adresser une réclamation à la <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>. Les évolutions de cette politique seront indiquées sur cette page avec leur date de mise à jour.</p>
</div>
</main>''', "", extra_head='<link rel="canonical" href="https://optigoing.fr/confidentialite">\n')

page("mentions", "Mentions légales", "Mentions légales et données personnelles.", '''<main class="W" style="max-width:760px">
<h1 class="H">Mentions légales</h1>
<h2 class="lab">Éditeur</h2><div class="card pad"><p style="margin:0">OptiGo, projet indépendant. Contactez <a href="mailto:optigoassist@gmail.com">optigoassist@gmail.com</a>.</p></div>
<h2 class="lab">Hébergement</h2><div class="card pad"><p style="margin:0">netcup GmbH, Daimlerstraße 25, 76185 Karlsruhe, Allemagne.</p></div>
<h2 class="lab">Données personnelles</h2><div class="card pad"><p style="margin:0">Consultez la <a href="/confidentialite">politique de confidentialité</a> pour connaître les données utilisées par OptiGo, le fonctionnement des connexions Google Tasks et Gmail et les possibilités de suppression.</p></div>
<h2 class="lab">Horaires</h2><div class="card pad"><p style="margin:0">Île-de-France Mobilités (PRIM), et les données ouvertes publiées par les réseaux sur transport.data.gouv.fr, sous leurs licences respectives.</p></div>
</main>''', "", cur="")

page("404", "Page introuvable", "Cette page n’existe pas.", '''<main class="W"><h1 class="H">Page introuvable</h1><p class="S">Le lien est peut-être ancien.</p><a class="btn2" href="/app/carte">Ouvrir la carte</a></main>''', "")
print("ok")
