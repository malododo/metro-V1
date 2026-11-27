"""Génère les pages du site (en-tête et pied communs)."""
import hashlib
import pathlib
OUT = pathlib.Path(__file__).resolve().parent.parent
BRAND = "OptiGo"
SVG_S = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'

def icon(path):
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{path}</svg>'

ICONS = {
    "home": icon('<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>'),
    "route": icon('<circle cx="6" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v6a3 3 0 0 0 3 3h6a3 3 0 0 0 0-6h-2"/>'),
    "map": icon('<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16"/>'),
    "account": icon('<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>'),
    "screen": icon('<rect x="3" y="4" width="18" height="13" rx="3"/><path d="M8 21h8M12 17v4"/>'),
    "menu": icon('<path d="M5 8h14M5 16h14"/>'),
}

def search(ph, idn="q"):
    return (f'<div class="search" id="{idn}"><label>{SVG_S}<span class="sr">Rechercher une station</span>'
            f'<input type="search" placeholder="{ph}" autocomplete="off" enterkeyhint="search" spellcheck="false"></label>'
            f'<div class="results" role="listbox" hidden></div></div>')

def asset_url(name):
    digest = hashlib.sha256((OUT / "assets" / name).read_bytes()).hexdigest()[:10]
    return f"/assets/{name}?v={digest}"

def page(name, title, desc, body, script, cur="", nav=True, foot=True, extra_head=""):
    links = [("Stations", "/#stations", "home"), ("L’objet", "/objet", "objet"), ("Aide", "/aide", "aide")]
    navh = ""
    mobileh = ""
    if nav:
        items = "".join(f'<a href="{h}"{" aria-current=page" if k == cur else ""}{" class=opt" if k in ("aide", "home") else ""}>{t}</a>' for t, h, k in links)
        menu_items = [("Stations", "/#stations"), ("Itinéraires", "/app/itineraire"), ("Carte", "/app/carte"), ("Mon écran", "/app/dashboard"), ("Info trafic", "/trafic"), ("L’objet", "/objet"), ("Mon compte", "/compte"), ("Aide", "/aide")]
        menu = ''.join(f'<a href="{url}">{label}<span aria-hidden="true">›</span></a>' for label, url in menu_items)
        navh = f'''<a class="skip-link" href="#contenu">Aller au contenu</a>
<header class="site-header"><div class="W nav">
<a class="home" href="/" aria-label="OptiGo, accueil"><img src="/assets/img/icon.svg" alt="" width="30" height="30">{BRAND}</a>
<nav class="desktop-links" aria-label="Navigation principale">{items}<a class="in" href="/compte"{" aria-current=page" if cur == "compte" else ""}>Se connecter</a></nav>
<a class="nav-app" href="/app/">Ouvrir l’appli</a>
<details class="mobile-menu"><summary aria-label="Menu de navigation">{ICONS['menu']}</summary><nav aria-label="Toutes les pages">{menu}</nav></details>
</div></header>'''
        tabs = [("Accueil", "/", "home"), ("Trajets", "/app/itineraire", "route"), ("Carte", "/app/carte", "map"), ("Compte", "/compte", "account")]
        mobileh = '<nav class="mobile-tabs" aria-label="Navigation mobile">' + ''.join(
            f'<a href="{url}"' + (' aria-current="page"' if (key == "home" and name == "index") or (key == "account" and name == "compte") else '') + f'>{ICONS[key]}<span>{label}</span></a>'
            for label, url, key in tabs) + '</nav>'
    footh = ""
    if foot:
        footh = (f'<footer class="foot"><div class="W"><span>{BRAND}</span><a href="/objet">L’objet</a><a href="/aide">Aide</a>'
                 '<a href="/mentions">Mentions légales</a><a href="/confidentialite">Confidentialité</a><span class="src">Horaires : Île-de-France Mobilités (PRIM) et les données ouvertes '
                 'des réseaux de transport, mis à jour en continu.</span></div></footer>')
    script_tag = f'<script src="{asset_url(script)}" defer></script>' if script else ""
    full_title = f"{title} · {BRAND}" if title else f"{BRAND} · L’heure de partir"
    html = f'''<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{full_title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#F2F2F7">
<meta property="og:title" content="{full_title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="/assets/img/og.png">
<meta property="og:type" content="website">
<link rel="icon" href="/assets/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/img/icon-180.png">
<link rel="preload" href="/assets/fonts/Inter-Regular.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="{asset_url("site.css")}">
{extra_head}<script src="{asset_url("site.js")}" defer></script>
{script_tag}
</head>
<body class="page-{name}{' has-mobile-nav' if nav else ''}">
{(body.replace('{NAV}', navh) if '{NAV}' in body else navh + chr(10) + body).replace('<main ', '<main id="contenu" tabindex="-1" ', 1)}
{footh}
{mobileh}
</body>
</html>
'''
    (OUT / f"{name}.html").write_text(html, encoding="utf-8")

OBJ = ('<figure class="objet"><div class="fr"><img src="/assets/img/epure.png" width="800" height="480" '
       'alt="L’écran en style Épuré : trois lignes de Nation et Bastille, les minutes restantes, l’heure et la météo"></div>{cap}</figure>')

SC_TRAFIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>'
SC_FULL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg>'
SC_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/></svg>'
SC_APP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18.5h2"/></svg>'
LOC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="#0A84FF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3L14 21z"/></svg>'
SHORTCUTS = (f'<nav class="card sc" aria-label="Raccourcis">'
  f'<a href="/trafic"><i style="background:#FF3B30">{SC_TRAFIC}</i>Trafic</a>'
  f'<a href="/plein" id="scFull"><i style="background:#0A84FF">{SC_FULL}</i>Plein écran</a>'
  f'<a href="/compte#chez"><i style="background:#34C759">{SC_HOME}</i>Chez moi</a>'
  f'<a href="/app/itineraire"><i style="background:#295CBA">{SC_APP}</i>Itinéraire</a></nav>')

page("index", "", "Consultez les passages de votre station et retrouvez vos trajets dans OptiGo, directement sur votre téléphone.", f'''{{NAV}}
<main class="W front">
<section class="intro-grid" aria-labelledby="headline">
  <div class="intro-copy">
    <p class="eyebrow">Vos transports, au bon moment</p>
    <h1 id="headline">Le bon moment<br><em>pour partir.</em></h1>
    <p>Votre tram dans 9 minutes. L’arrêt à 4 minutes à pied. OptiGo vous dit quand prendre vos clés.</p>
    <div class="intro-actions"><a class="launch" href="/app/">{SC_APP} Ouvrir l’appli</a><a class="plain-link" href="/app/itineraire">Préparer un trajet</a></div>
    <p class="availability">Sur iPhone, Android et ordinateur, dans votre navigateur.</p>
  </div>
  <figure class="departure-example" aria-label="Exemple de calcul du départ">
    <figcaption>Exemple de trajet</figcaption>
    <p>Partez dans <strong>5 <small>min</small></strong></p>
    <div class="trip-ruler"><span>Maison</span><span>4 min à pied</span><span>Arrêt</span></div>
    <div class="trip-summary"><span>Prochain tram</span><b>dans 9 min</b></div>
  </figure>
</section>
<div class="tools-grid">
<section class="station-panel" id="stations" aria-labelledby="station-heading">
  <h2 id="station-heading">Les départs en station</h2>
  {search("Rechercher un arrêt ou une ville")}
  <section id="mine" hidden><h3>Mes stations</h3><div id="mineList"></div></section>
  <section id="nearBox"><div id="nearAsk">{LOC}<button class="link" id="locBtn" type="button">Trouver les arrêts autour de moi</button></div>
  <p class="err" id="locErr" role="status" hidden></p><div id="near"></div></section>
  <div class="card tonight" id="tonight" hidden><span class="mut" id="tonightTxt"></span><span class="t" id="tonightT"></span></div>
  {SHORTCUTS}
</section>
<a class="object-teaser" href="/objet"><div><h2>L’écran d’entrée</h2><p>Vos départs sur un écran<br>qui se lit comme du papier.</p><span>Découvrir l’objet</span></div>
<img src="/assets/img/epure.png" width="800" height="480" loading="lazy" alt="Les prochains départs sur l’écran OptiGo"></a>
</div>
<section class="app-section" aria-labelledby="app-heading">
<div class="section-heading"><div><p class="eyebrow">Votre quotidien</p><h2 id="app-heading">Retrouvez votre appli.</h2></div><a class="plain-link" href="/app/">Tout ouvrir dans OptiGo</a></div>
<div class="feature-links">
<a href="/app/itineraire"><span class="feature-icon blue">{ICONS['route']}</span><span><strong>Mes trajets</strong><small>Préparer le départ et les correspondances.</small></span><span class="chev" aria-hidden="true">›</span></a>
<a href="/app/carte"><span class="feature-icon purple">{ICONS['map']}</span><span><strong>La carte</strong><small>Repérer les stations et les lignes.</small></span><span class="chev" aria-hidden="true">›</span></a>
<a href="/app/dashboard"><span class="feature-icon green">{ICONS['screen']}</span><span><strong>Mon écran</strong><small>Retrouver l’affichage et ses réglages.</small></span><span class="chev" aria-hidden="true">›</span></a>
<a href="/compte"><span class="feature-icon orange">{ICONS['account']}</span><span><strong>Mon compte</strong><small>Mes écrans et ma page « Chez moi ».</small></span><span class="chev" aria-hidden="true">›</span></a>
</div>
<details class="install-guide"><summary>{SC_APP}<span>OptiGo sur l’écran d’accueil de mon iPhone</span></summary><p>Ouvrez <a href="/app/">l’application web</a> dans Safari. Touchez <strong>Partager</strong>, puis <strong>Sur l’écran d’accueil</strong> et <strong>Ajouter</strong>. Si l’option apparaît, activez « Ouvrir comme app web ».</p></details>
</section>
</main>''', "home.js", cur="home")

page("trafic", "Info trafic", "L’état du trafic sur les lignes de vos stations.", f'''<main class="W" style="max-width:820px">
<h1 class="H">Info trafic</h1>
<p class="S" id="trSub">Les lignes de vos stations et de la station la plus proche.</p>
<div id="tr"><div class="card"><div class="sk"><i></i></div><div class="sk"><i></i></div><div class="sk"><i></i></div></div></div>
<p class="note">Source : Île-de-France Mobilités. Mis à jour toutes les 5 minutes.</p>
</main>''', "trafic.js", cur="home")

page("station", "Station", "Les prochains passages en direct, ligne par ligne, et les derniers de ce soir.", f'''<main class="W">
<div class="head"><div><h1 class="H" id="name">Station</h1><div class="live" id="live"><span class="dot off"></span>Chargement…</div></div>{search("Une autre station")}</div>
<div class="g75">
<div id="board"><div class="card">{"".join('<div class="sk"><i></i></div>' for _ in range(5))}</div></div>
<aside class="side stick">
<h2 class="lab">Derniers passages ce soir</h2>
<div class="card" id="last"><div class="sk"><i></i></div><div class="sk"><i></i></div></div>
<div class="bar"><a class="btn2" id="full" href="#">Plein écran</a><button class="btn2" id="fav" type="button">Ajouter à mes stations</button><button class="btn2" id="share" type="button">Partager</button></div>
<p class="note" id="src"></p>
</aside>
</div></main>''', "station.js", cur="home")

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
<div id="gone" hidden><h1 class="H">Page introuvable</h1><p class="S">Ce lien n’existe pas ou a été désactivé par son propriétaire.</p><a class="btn2" href="/">Chercher une station</a></div>
</main>''', "chez.js", nav=True, cur="")

page("objet", "L’objet", "Un écran d’encre de 7,5 pouces qui affiche vos transports en direct, l’horloge et la maison.", f'''<main class="W"><div class="g57" style="grid-template-columns:6fr 5fr">
<div class="hero-obj" style="padding-top:44px">{OBJ.format(cap='<figcaption>Le style « Épuré », tel que l’écran l’affiche.</figcaption>')}</div>
<div>
<h1 class="H">L’objet</h1>
<p class="S">Un écran d’encre de 7,5 pouces, posé dans l’entrée. Il ne brille pas et se lit comme du papier.</p>
<h2 class="lab">Il change avec la journée</h2>
<div class="card">
<div class="row"><span class="dir">Le matin</span><span class="mut">vos transports, en direct</span></div>
<div class="row"><span class="dir">La journée</span><span class="mut">l’horloge et la météo</span></div>
<div class="row"><span class="dir">Le soir</span><span class="mut">la maison</span></div>
</div>
<h2 class="lab">Bon à savoir</h2>
<div class="card">
<div class="row"><span class="dir">Mis à jour</span><span class="mut">chaque minute</span></div>
<div class="row"><span class="dir">Réseaux</span><span class="mut">314 en France, du métro au TER</span></div>
<div class="row"><span class="dir">Langues</span><span class="mut">22</span></div>
<div class="row"><span class="dir">Réglages</span><span class="mut">depuis l’appli</span></div>
</div>
<div class="bar"><a class="btn2" href="/aide">Comment l’installer</a></div>
</div>
</div></main>''', "", cur="objet")

page("aide", "Aide", "Installer l’appli, relier l’écran, et les réponses aux questions fréquentes.", '''<main class="W"><div class="g2">
<div>
<h1 class="H">Aide</h1>
<p class="S">Ouvrez OptiGo dans votre navigateur pour choisir votre station, consulter vos départs et préparer vos trajets.</p>
<a class="launch" href="/app/">Ouvrir l’appli</a>
<h2 class="lab">Garder OptiGo sur iPhone</h2>
<p>Dans Safari, ouvrez l’appli, touchez <strong>Partager</strong>, puis <strong>Sur l’écran d’accueil</strong>. Si l’option apparaît, activez « Ouvrir comme app web », puis touchez <strong>Ajouter</strong>.</p>
<h2 class="lab">Relier l’écran</h2>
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
<details><summary>Faut-il un compte pour le site ?</summary><p>Non. Les stations, les départs et le plein écran marchent sans compte. Le compte sert à retrouver vos écrans et à créer votre page « Chez moi ».</p></details>
<details><summary>D’où viennent les horaires ?</summary><p>D’Île-de-France Mobilités pour l’Île-de-France, et des données ouvertes des réseaux ailleurs en France. Quand un réseau ne donne pas les minutes en direct, ce sont les horaires prévus.</p></details>
<details><summary>Qu’est-ce que la page « Chez moi » ?</summary><p>Un lien à donner à vos invités : comment venir depuis là où ils sont, le dernier métro pour rentrer, et un mot à laisser sur votre écran. Elle montre la station, jamais l’adresse.</p></details>
<details><summary>L’écran a besoin d’une prise ?</summary><p>Il marche sur batterie ou branché. Son niveau de batterie se voit dans l’appli.</p></details>
</div>
</div>
</div></main>''', "", cur="aide")

page("compte", "Compte", "Votre compte : vos écrans, vos stations et votre page « Chez moi ».", f'''<main class="W">
<section id="out" hidden><div class="g2"><div>
<h1 class="H">Se connecter</h1>
<p class="S">Avec votre e-mail : on vous envoie un code. C’est le même compte que dans l’appli.</p>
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
<div class="head" style="justify-content:space-between"><h1 class="H" id="hello">Bonjour</h1><a class="btn auto" id="openApp" href="/app/">Ouvrir l’appli</a></div>
<div class="g2">
<div>
<h2 class="lab">Mes écrans</h2><div class="card" id="screens"></div>
<h2 class="lab">Page « Chez moi »</h2>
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
<h2 class="lab">Mes stations</h2><div class="card" id="favs"></div>
<h2 class="lab">Compte</h2>
<div class="card"><div class="row"><span class="dir mut" id="mail"></span><button class="link" id="logout" type="button">Se déconnecter</button></div></div>
</div>
</div>
</section>
</main>''', "compte.js", cur="compte")

page("confidentialite", "Politique de confidentialité", "Comment OptiGo utilise vos données, Google Tasks et Gmail, et comment gérer vos autorisations.", '''<main class="W" style="max-width:760px">
<h1 class="H">Politique de confidentialité</h1>
<p class="S">OptiGo · Mise à jour le 27 novembre 2026</p>
<div class="card pad">
<p>Cette politique concerne le site optigoing.fr, l’application OptiGo et ses fonctions destinées à l’écran connecté. OptiGo est un projet indépendant qui vous aide à consulter vos transports et à afficher les informations que vous choisissez sur votre écran.</p>
<p>Pour toute question sur vos données ou pour exercer vos droits, contactez l’assistance OptiGo à <a href="mailto:optigoassist@gmail.com">optigoassist@gmail.com</a>.</p>
</div>
<h2 class="lab">Les informations utilisées par OptiGo</h2>
<div class="card pad">
<p>Selon les fonctions activées, OptiGo utilise vos stations et trajets favoris, les lieux que vous enregistrez, les réglages de votre écran et les contenus que vous lui transmettez. Votre position, lorsque vous autorisez son utilisation, sert aux recherches de proximité et aux itinéraires. Les lieux enregistrés dans vos profils peuvent être conservés avec les réglages de l’écran.</p>
<p>La création d’un compte permet de retrouver vos écrans. L’adresse e-mail, le prénom renseigné, les informations d’authentification et les associations avec vos écrans servent à gérer ce compte. Certaines préférences et informations de session sont également conservées sur votre appareil ou dans votre navigateur.</p>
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

page("404", "Page introuvable", "Cette page n’existe pas.", '''<main class="W"><h1 class="H">Page introuvable</h1><p class="S">Le lien est peut-être ancien.</p><a class="btn2" href="/">Chercher une station</a></main>''', "")
print("ok")
