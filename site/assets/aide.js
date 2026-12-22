"use strict";
/* Aide : le lien de l'appli Android, quand le serveur en donne un. */
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const url = (await api("/status")).apk_url;
    if (url && /^https:\/\//.test(url)) $("#apkTxt").innerHTML = `L’appli complète, avec les alertes et les widgets. <a href="${esc(url)}">Télécharger pour Android</a>`;
  } catch (e) { /* sans réponse, la phrase d'origine reste vraie */ }
});
