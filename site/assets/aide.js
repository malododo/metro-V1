"use strict";
/* Aide : le lien de l'appli Android vient du serveur (variable APK_URL), pour ne jamais être périmé ici. */
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const s = await api("/status");
    if (s && s.apk_url) { const a = $("#apk"); a.href = s.apk_url; a.hidden = false; $("#apkSoon").hidden = true; }
  } catch (e) {}
});
