"use strict";
/* Les anciennes adresses (V14, SITE-02) : la même chose est dans l'appli. Le lien d'une station garde sa station ; la page
   « Chez moi » (/compte#chez) a sa propre adresse. */
(() => {
  const P = new URLSearchParams(location.search), page = location.pathname.replace(/^\/|\.html$/g, "");
  let to = "/app/";
  if (page === "station") {
    const q = new URLSearchParams();
    for (const [de, vers] of [["id", "stop"], ["n", "nom"], ["lat", "lat"], ["lon", "lon"]]) if (P.get(de)) q.set(vers, P.get(de));
    to = "/app/carte" + (q.size || [...q].length ? "?" + q : "");
  } else if (page === "trafic") to = "/app/dashboard?info=trafic";
  else if (page === "compte") to = location.hash === "#chez" ? "/chez-moi" : "/app/reglages/compte?mode=connexion";
  location.replace(to);
})();
