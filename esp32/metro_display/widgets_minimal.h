// ------------------------------------------------------------------ écran Transport et cases « Sur mesure »
// Même dessin que l'aperçu de l'appli (EinkCanvas.tsx), au pixel près.
// Pastille de ligne ronde (métro), carrée (RER) ou allongée (bus).
// Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.

#include "icons_v14.h"
const int PX = 40, PY = 30, GAP = 40, BANNER_H = 48;
void drawBigTime(int hour, int minute, int cx, int y, int dw, int dh, int t);  // clock_alarm.h
void drawPairing();  // metro_display.ino
void drawAway();
void centerText(int cx, int y, const String& s, const uint8_t* font);
int gTileW = 0;  // largeur de la case en cours de dessin (0 : pas de limite) : les grands chiffres s'y adaptent
uint8_t gCaseStyle = 0;  // 10.0 : style de la case en cours de dessin (0 normale, 1 compacte, 2 détaillée)
float ROW_F[4] = {0.25, 0.25, 0.25, 0.25};  // fixé par drawWidgets() selon la disposition
int gridH = H - 2 * PY;

int rowTop(int y) { float t = 0; for (int i = 0; i < y; i++) t += ROW_F[i]; return PY + (int)(t * gridH); }
int rowsH(int y, int h) { float t = 0; for (int i = y; i < y + h; i++) t += ROW_F[i]; return (int)(t * gridH); }
// Grille 4 × 4 : deux colonnes de cette grille = une colonne de l'ancienne grille 2 × 4 (même dessin)
const int COLS = 4;
const int CW = (W - 2 * PX - (COLS - 1) * GAP) / COLS;
const int COL_W = 2 * CW + GAP;  // une demi-largeur d'écran

void popUtf8(String& s) {
  int i = s.length() - 1;
  while (i > 0 && (((uint8_t)s[i]) & 0xC0) == 0x80) i--;
  s.remove(i);
}

// Police juste en dessous, dans la même famille (pour faire tenir un texte plutôt que le couper)
const uint8_t* smallerFont(const uint8_t* f) {
  if (f == F_B24) return F_B18;
  if (f == F_B18) return F_B14;
  if (f == F_R24) return F_R18;
  if (f == F_R18) return F_R14;
  return nullptr;
}

// Coupe un texte trop long à la fin d'un mot, sans points de suspension (police déjà choisie)
String cutToWidth(String s, int w) {
  if (u8g2.getUTF8Width(s.c_str()) <= w) return s;
  int full = s.length();
  while (s.length() > 1 && u8g2.getUTF8Width(s.c_str()) > w) popUtf8(s);
  int sp = s.lastIndexOf(' ');
  if (sp > full / 3) s.remove(sp);  // on finit sur un mot entier
  while (s.length() > 1 && strchr(" ,;:-·", s[s.length() - 1])) s.remove(s.length() - 1);
  static const char* dangling[] = {" et", " de", " du", " des", " la", " le", " les", " à", " au", " entre", " pour", " sur", " en", " par"};
  for (bool again = true; again;) {  // pas de mot de liaison qui pend à la fin
    again = false;
    for (const char* dw : dangling) {
      int n = strlen(dw), L = s.length();
      if (L > n + 2 && strcmp(s.c_str() + L - n, dw) == 0) { s.remove(L - n); again = true; }
    }
  }
  if (s.length() > 2 && (uint8_t)s[s.length() - 1] == 0xC2) s.remove(s.length() - 1);  // « · » coupé en deux
  return s;
}

// Texte sur une ligne, aligné à gauche ou à droite dans [x, x+w] : une taille en dessous s'il ne tient pas,
// et en dernier recours coupé à la fin d'un mot (jamais de « ... »). Renvoie le bord droit du texte dessiné (10.0).
int line(int x, int y, int w, String s, const uint8_t* font, bool right = false) {
  u8g2.setFont(font);
  if (u8g2.getUTF8Width(s.c_str()) > w) {
    const uint8_t* sm = smallerFont(font);
    if (sm) {
      u8g2.setFont(sm);
      if (u8g2.getUTF8Width(s.c_str()) > w) u8g2.setFont(font);
    }
  }
  s = cutToWidth(s, w);
  int sw = u8g2.getUTF8Width(s.c_str());
  int tx = right ? x + w - sw : x;
  u8g2.drawUTF8(tx, y, s.c_str());
  return tx + sw;
}

// Coupe un texte UTF-8 en lignes qui tiennent dans maxW
int drawWrapped(int x, int y, int maxW, int lineH, int maxLines, const String& s, const uint8_t* font) {
  u8g2.setFont(font);
  String cur = "", word = "";
  int lines = 0;
  for (size_t i = 0; i <= s.length(); i++) {
    char c = i < s.length() ? s[i] : ' ';
    if (c == ' ') {
      String test = cur.length() ? cur + " " + word : word;
      if (u8g2.getUTF8Width(test.c_str()) > maxW && cur.length()) {
        if (lines < maxLines) u8g2.drawUTF8(x, y + lines * lineH, cur.c_str());
        lines++;
        cur = word;
      } else {
        cur = test;
      }
      word = "";
    } else {
      word += c;
    }
  }
  if (cur.length() && lines < maxLines) { u8g2.drawUTF8(x, y + lines * lineH, cur.c_str()); lines++; }
  return y + lines * lineH;
}

String leaveText(JsonVariant m) {
  if (m.isNull()) return "Partir dans -";
  int v = m;
  return v <= 0 ? String("Partez maintenant") : String("Partir dans ") + v + " min";
}

String joinTimes(JsonArray a, const char* sep) {
  String s = "";
  for (size_t i = 0; i < a.size(); i++) { if (i) s += sep; s += a[i].as<const char*>(); }
  return s;
}

// Pastille de ligne : ronde (métro), carré arrondi (RER), rectangle arrondi plus large (bus), coussin (train, 7.0).
// Renvoie sa largeur, pour placer le texte à côté.
// V14 (OBJ-04) : le numéro garde sa taille d'origine quel que soit le texte (en grand, il débordait de la pastille)
int badgeWidth(int r, const char* code, const char* mode) {
  u8g2.setFont(r > 20 ? F0_B18 : F0_B14);
  int bw = 2 * r;
  String m = mode ? mode : "metro";
  if (m == "bus" || m == "tram") bw = u8g2.getUTF8Width(code) + (r > 20 ? 24 : 18) > bw ? u8g2.getUTF8Width(code) + (r > 20 ? 24 : 18) : bw + r / 2;
  if (m == "metro" && u8g2.getUTF8Width(code) + 10 > bw) bw = u8g2.getUTF8Width(code) + (r > 20 ? 26 : 20);  // V14 (VILLE-02) : « TWL » : une pastille large
  if (m == "train" && u8g2.getUTF8Width(code) + 16 > bw) bw = u8g2.getUTF8Width(code) + 16;  // « TER »
  return bw;
}

int badge(int x, int cy, int r, const char* code, const char* mode = "metro") {
  String m = mode ? mode : "metro";
  u8g2.setFont(r > 20 ? F0_B18 : F0_B14);
  int tw = u8g2.getUTF8Width(code);
  int bw = badgeWidth(r, code, mode);
  if (m == "tram") {  // tramway : le numéro entre deux barres, comme sur les plans d'Île-de-France
    display.fillRect(x, cy - r, bw, 4, INK);
    display.fillRect(x, cy + r - 4, bw, 4, INK);
    u8g2.drawUTF8(x + bw / 2 - tw / 2, cy + (r > 20 ? 9 : 7), code);
    return bw;
  }
  if (m == "metro" && bw > 2 * r) display.fillRoundRect(x, cy - r, bw, 2 * r, r - 1, INK);
  else if (m == "metro") display.fillCircle(x + r, cy, r, INK);
  else display.fillRoundRect(x, cy - r, bw, 2 * r, m == "rer" ? 7 : (m == "train" ? r * 2 / 3 : 4), INK);  // RER : carré arrondi ; train : coussin ; bus : rectangle
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  u8g2.drawUTF8(x + bw / 2 - tw / 2, cy + (r > 20 ? 9 : 7), code);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
  return bw;
}

// Mot affiché dans « Prochain … » selon le mode de la ligne
const char* modeWord(const char* mode) {
  String m = mode ? mode : "metro";
  return m == "rer" ? "RER" : (m == "train" ? "train" : (m == "bus" ? "bus" : (m == "tram" ? "tram" : "métro")));
}

// Flèche « → » de 22 px (en-tête de station), y = ligne de base du texte
void drawArrow(int x, int y) {
  if (gInter) { u8g2.setFont(INTER_R18); u8g2.drawUTF8(x, y, "→"); return; }
  int cy = y - 9;
  display.fillRect(x, cy - 1, 18, 3, INK);
  display.fillTriangle(x + 22, cy, x + 14, cy - 7, x + 14, cy + 7, INK);
}

// Petite flèche « → » (pour les directions du tableau), y = ligne de base du texte
void drawArrowS(int x, int y) {
  if (gInter) { u8g2.setFont(INTER_R14); u8g2.drawUTF8(x, y, "→"); return; }
  int cy = y - 5;
  display.fillRect(x, cy - 1, 9, 2, INK);
  display.fillTriangle(x + 13, cy, x + 8, cy - 4, x + 8, cy + 4, INK);
}

// ================================================================== l'écran, d'après la maquette Figma
// Une seule grammaire pour tout l'écran : marges de 40 px, tout aligné à gauche, aucun cadre,
// de l'espace plutôt que des traits (un seul trait : au-dessus du pied de page). Cinq styles de texte :
//   chiffres XL   logisoso92   les minutes, la valeur d'une grande case
//   chiffres L/M  logisoso58 / 42   la valeur d'une case moyenne / petite
//   titre         helvB24 (B18 en colonne)   station, « Partir dans … », pied de page
//   texte         helvR18 (R14 en colonne)   direction, « Prochain métro », « Puis … »
//   légende       helvB14   le nom d'une petite case

// Ligne de direction : « → La Défense » ou « Les deux directions »
// « Traits » : le trait passe sous le nom de la station ; la direction descend un peu pour ne pas le toucher
int ruleDrop(const uint8_t* f) { return gCardsMode || gCardsBlack ? 0 : f == F_R24 || gTextStep >= 5 ? 12 : 8; }
void directionLine(int x, int y, int w, JsonObject e, const uint8_t* font) {
  if (e["direction"].isNull()) return;  // les deux directions : rien à préciser
  bool big = font == F_R18;
  if (big) drawArrow(x, y); else drawArrowS(x, y);
  int ax = big ? 32 : 22;
  line(x + ax, y, w - ax, String((const char*)(e["direction"] | "")), font);
}

// 10.0 : une perturbation sur la ligne d'un arrêt (le serveur met « warn » dans l'entrée) : un petit triangle noir
// avec « ! » blanc, juste après le nom de l'arrêt. Légère : ce repère seul ; grave : aussi la barre d'info.
const int WARN_W = 26;  // place gardée au bout du nom
bool entryWarn(JsonObject e) { return e["warn"] | false; }
void warnMark(int x, int base, int s = 18) {  // s : hauteur du triangle (14 pour les petits textes)
  display.fillTriangle(x + s / 2, base - s, x, base, x + s, base, INK);
  display.fillRect(x + s / 2 - 1, base - s + s / 3 + 1, 2, s / 3 + 1, PAPER);
  display.fillRect(x + s / 2 - 1, base - 3, 2, 2, PAPER);
}
// Le nom de l'arrêt (coupé s'il le faut), puis le repère de perturbation
void stationLine(int x, int base, int w, JsonObject e, const uint8_t* font) {
  bool warn = entryWarn(e);
  int end = line(x, base, w - (warn ? WARN_W : 0), String((const char*)(e["station"] | "")), font);
  if (warn) warnMark(end + 8, base, font == F_B14 || font == F_R14 ? 14 : 18);
}

bool entryOk(JsonVariant minutes, const char* state = "ok") { return !minutes.isNull() && String(state) == "ok"; }
bool entryOkE(JsonObject e) { return entryOk(e["minutes"], e["state"] | "ok"); }
// 5.0 : un passage à plus de 99 min s'affiche à son heure (« 21:06 ») ; « 728 min » ne voulait rien dire
bool entryFar(JsonObject e) { return entryOkE(e) && (int)e["minutes"] >= 100; }
String minNum(JsonObject e) {
  if (!entryOkE(e)) return String("-");
  return entryFar(e) ? String((const char*)(e["time"] | "--:--")) : String((int)e["minutes"]);
}
const char* minUnit(JsonObject e) { return entryOkE(e) && !entryFar(e) ? "min" : ""; }
String minWithUnit(JsonObject e) { const char* u = minUnit(e); return *u ? minNum(e) + " " + u : minNum(e); }
String leaveText(JsonVariant m);
// « Partir dans 4 min », ou pour un passage lointain « Partir à 20:58 »
String leaveTextE(JsonObject e) {
  if (entryFar(e)) return e["leave_at"].isNull() ? String("Prochain à ") + (const char*)(e["time"] | "") : String("Partir à ") + (const char*)(e["leave_at"] | "");
  return leaveText(e["leave"]);
}

// Grands chiffres qui tiennent dans la case : 92 -> 58 -> 42 px, et sans l'unité s'il le faut (cases étroites)
const uint8_t* shrinkDigits(const String& num, const uint8_t* f, const char*& unit, const uint8_t* fUnit) {
  if (gTileW <= 0) return f;
  const uint8_t* steps[3] = {u8g2_font_logisoso92_tn, u8g2_font_logisoso58_tf, u8g2_font_logisoso42_tf};
  int i = f == steps[0] ? 0 : (f == steps[1] ? 1 : (f == steps[2] ? 2 : -1));
  if (i < 0) return f;
  auto need = [&](const uint8_t* ff) { return textWidth(num.c_str(), ff) + (unit && *unit ? 10 + textWidth(unit, fUnit) : 0); };
  while (i < 2 && need(steps[i]) > gTileW) i++;
  if (need(steps[i]) > gTileW) unit = "";
  return steps[i];
}

// 10.0 : d'où vient la minute, juste après « min » : en direct (un point et deux ondes) ou prévue (« prévu ») ;
// rien quand on ne le sait pas (le serveur retire l'info si « Direct ou prévu » est éteint)
int liveMarkW(JsonObject e) {
  if (e["realtime"].isNull() || !entryOkE(e) || !*minUnit(e)) return 0;
  return e["realtime"].as<bool>() ? 26 : textWidth("prévu", F_R14);
}
void liveMark(int x, int base, JsonObject e) {
  if (!liveMarkW(e)) return;
  if (!e["realtime"].as<bool>()) { text(x, base, "prévu", F_R14); return; }
  int cx = x + 13, cy = base - 8;  // « ((•)) » : un point et deux ondes de chaque côté (le signal « en direct » de l'appli)
  display.fillCircle(cx, cy, 2, INK);
  for (int r = 6; r <= 11; r += 5)
    for (int a = -50; a <= 50; a += 4) {
      float rad = a * PI / 180;
      for (int k = 0; k < 2; k++) {
        int dx = (int)((r + k) * cos(rad)), dy = (int)((r + k) * sin(rad));
        display.drawPixel(cx + dx, cy + dy, INK);
        display.drawPixel(cx - dx, cy + dy, INK);
      }
    }
}

// « 6 min » : le nombre en très grand, « min » à côté ; renvoie la largeur totale. 10.0 : avec maxX, la marque
// « direct / prévu » à la suite, si elle tient avant maxX
int minutesText(int x, int base, JsonObject e, const uint8_t* font, const uint8_t* unit, int maxX = 0) {
  bool ok = entryOkE(e);
  String num = minNum(e);
  const char* u = minUnit(e);
  font = shrinkDigits(num, font, u, unit);
  int wNum = textWidth(num.c_str(), font);
  drawDigits(x - 2, base, num.c_str(), font);
  if (!ok || !*u) return wNum;
  const int gu = gInter ? 6 : 10;
  text(x + wNum + gu, base, u, unit);
  int tw = wNum + gu + textWidth(u, unit);
  int mw = liveMarkW(e);
  if (maxX && mw && x + tw + 10 + mw <= maxX) liveMark(x + tw + 10, base, e);
  return tw;
}

// « Puis 6:15 · 6:18 » : les deux passages suivants, ou rien
String thenText(JsonObject e) {
  if (gCaseStyle == 1) return String("");  // 10.0 : case « Compacte » : la minute seule
  JsonArray f = e["following"];
  String nx = "";
  for (int i = 0; i < (int)f.size() && i < 2; i++) { if (i) nx += "  ·  "; nx += f[i].as<const char*>(); }
  return nx.length() ? String("Puis ") + nx : String("");
}
// 10.0 : style d'une case de transport (fiche d'une case › Style) : 0 normale, 1 compacte (la minute seule, sans
// « Partir dans » ni « Puis »), 2 détaillée (en plus, le temps de marche jusqu'à l'arrêt). Hors des cases : normale.
bool leaveShown(JsonObject e) { return gCaseStyle != 1 && !e["leave"].isNull(); }
String walkText(JsonObject e) {
  int m = e["walk"] | 0;  // marche et marge, comme « Partir dans » : seulement quand on y va à pied
  return gCaseStyle == 2 && (e["use_walk"] | false) && m > 0 ? String("À ") + m + " min à pied" : String("");
}

// Plus grande police de la liste qui tient dans w
const uint8_t* fitFont(const String& s, int w, const uint8_t* a, const uint8_t* b) {
  return textWidth(s.c_str(), a) <= w ? a : b;
}

// ---------------------------------------------------------------- 1 transport : la maquette Figma
//   (1) Nation                              
//   → La Défense
//   6 min                        Prochain métro
//                                          6:12
//   Partir dans 1 min
//   Puis 6:15 · 6:18 · 6:21
// V13 (Séparation) : une case de transport n'a pas de titre ; le nom de la station en tient lieu pour « Titres inversés »
// (blanc sur bandeau noir), « Traits » (souligné d'un trait fin) et « Étiquettes » (dans un cadre arrondi). Comme
// transitHead de l'appli (EinkCanvas.tsx). Renvoie vrai si le texte doit être écrit en blanc (à remettre après).
bool transitHead(int x, int sx, int base, int w, const char* name, const uint8_t* f) {
  int up = f == F_B24 ? 29 : f == F_B18 ? 23 : 19, hh = f == F_B24 ? 38 : f == F_B18 ? 30 : 26, dn = f == F_B24 ? 19 : f == F_B18 ? 12 : 9;
  int tw = textWidth(name, f) + 4;
  if (tw > x + w - sx) tw = x + w - sx;
  int top = base - up;
  if (gCardsBlack) {
    display.fillRoundRect(sx - 8, top, tw + 16, hh, 4, INK);
    u8g2.setForegroundColor(PAPER);
    u8g2.setBackgroundColor(INK);
    return true;
  }
  if (gCardsMode == 5) {
    display.drawRoundRect(sx - 9, top - 1, tw + 18, hh + 2, (hh + 2) / 2, INK);
    display.drawRoundRect(sx - 8, top, tw + 16, hh, hh / 2, INK);
  } else if (!gCardsFrame && gCardsMode != 6 && gCardsMode != 7) display.fillRect(x, base + dn, w, 1, INK);
  return false;
}
void transitHeadEnd(bool inv) {
  if (!inv) return;
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}
void drawTransitOne(JsonObject e, int x, int y, int w, int h) {
  const char* mode = e["line"]["mode"] | "metro";
  bool ok = entryOkE(e);
  if (h >= 300) {
    if (h > 370) { y += (h - 345) / 2; h = 345; }  // plein écran : le bloc reste groupé, au milieu
    int bw = badge(x, y + 22, 22, e["line"]["code"] | "?", mode);
    bool inv = transitHead(x, x + bw + 14, y + 31, w - 50, e["station"] | "", F_B24);
    stationLine(x + bw + 14, y + 31, w - bw - 14 - 50, e, F_B24);
    transitHeadEnd(inv);
    directionLine(x, y + 74 + ruleDrop(F_R18), w, e, F_R18);
    int yb = y + 206;
    int rw = 0;  // la colonne de droite (« Prochain métro », l'heure) : la marque « direct / prévu » s'arrête avant
    if (!e["time"].isNull()) {
      int a = textWidth((String("Prochain ") + modeWord(mode)).c_str(), F_R18), b = textWidth(e["time"] | "", u8g2_font_logisoso42_tf);
      rw = (a > b ? a : b) + 20;
    }
    minutesText(x, yb, e, u8g2_font_logisoso92_tn, F_B24, x + w - rw);
    if (!ok) { line(x, yb + 64, w, "Aucun départ pour le moment", F_B24); return; }
    if (!e["time"].isNull()) {
      text(x + w, yb - 60, (String("Prochain ") + modeWord(mode)).c_str(), F_R18, true);
      text(x + w, yb, e["time"] | "", u8g2_font_logisoso42_tf, true);
    }
    int ly = yb + 64;
    if (leaveShown(e)) { line(x, ly, w, leaveTextE(e), F_B24); ly += 42; }
    String then = thenText(e);
    if (then.length() && ly <= y + h) { line(x, ly, w, then, F_R18); ly += 30; }
    String wk = walkText(e);
    if (wk.length() && ly <= y + h) line(x, ly, w, wk, F_R18);
    return;
  }
  // Case plus basse (moitié d'écran) : même ordre, en plus petit
  int bw = badge(x, y + 17, 17, e["line"]["code"] | "?", mode);
  bool inv = transitHead(x, x + bw + 12, y + 24, w, e["station"] | "", F_B18);
  stationLine(x + bw + 12, y + 24, w - bw - 12, e, F_B18);
  transitHeadEnd(inv);
  int yb = y + 104;
  int rw = 0;
  if (!e["time"].isNull()) {
    int a = textWidth((String("Prochain ") + modeWord(mode)).c_str(), F_R14), b = textWidth(e["time"] | "", F_B24);
    rw = (a > b ? a : b) + 16;
  }
  minutesText(x, yb, e, u8g2_font_logisoso58_tf, F_B18, x + w - rw);
  if (!ok) { line(x, yb + 36, w, "Aucun départ", F_B18); return; }
  if (!e["time"].isNull()) {
    text(x + w, yb - 34, (String("Prochain ") + modeWord(mode)).c_str(), F_R14, true);
    text(x + w, yb, e["time"] | "", F_B24, true);
  }
  int ly = yb + 38;
  if (leaveShown(e)) { line(x, ly, w, leaveTextE(e), F_B18); ly += 28; }
  String then = thenText(e);
  if (then.length() && ly <= y + h) { line(x, ly, w, then, F_R14); ly += 24; }
  String wk = walkText(e);
  if (wk.length() && ly <= y + h) line(x, ly, w, wk, F_R14);
}

// ---------------------------------------------------------------- un arrêt en colonne (moitié de largeur), même ordre que la maquette
void drawStopColumn(JsonObject e, int cx, int y, int cw, int h, int reserveRight = 0) {
  bool roomy = h >= 300;
  int r = roomy ? 18 : 15;
  int bw = badge(cx, y + r, r, e["line"]["code"] | "?", e["line"]["mode"] | "metro");
  bool inv = transitHead(cx, cx + bw + 12, y + r + 7, cw - reserveRight, e["station"] | "", F_B18);
  stationLine(cx + bw + 12, y + r + 7, cw - bw - 12 - reserveRight, e, F_B18);
  transitHeadEnd(inv);
  if (roomy) directionLine(cx, y + 66 + ruleDrop(F_R14), cw, e, F_R14);
  int yb = roomy ? y + 206 : y + 100;
  minutesText(cx, yb, e, roomy ? u8g2_font_logisoso92_tn : u8g2_font_logisoso58_tf, roomy ? F_B24 : F_B18, cx + cw);
  if (!entryOkE(e)) { line(cx, yb + 40, cw, "Aucun départ", F_B18); return; }
  int ly = yb + (roomy ? 64 : 36);
  if (leaveShown(e)) {
    String l = leaveTextE(e);
    line(cx, ly, cw, l, roomy ? fitFont(l, cw, F_B24, F_B18) : F_B18);
    ly += roomy ? 40 : 28;
  }
  String then = thenText(e);
  if (then.length() && ly <= y + h) { line(cx, ly, cw, then, roomy ? F_R18 : F_R14); ly += roomy ? 30 : 24; }
  String wk = walkText(e);
  if (wk.length() && ly <= y + h) line(cx, ly, cw, wk, roomy ? F_R18 : F_R14);
}

// ---------------------------------------------------------------- 2 transports : deux colonnes
void drawTransitTwo(JsonArray entries, int x, int y, int w, int h) {
  int cw = (w - GAP) / 2;
  for (int i = 0; i < 2 && i < (int)entries.size(); i++) drawStopColumn(entries[i], x + i * (cw + GAP), y, cw, h, i ? 50 : 0);
}

// ---------------------------------------------------------------- 3 transports : trois rangées
// À gauche la pastille, la station et « Partir dans … » ; à droite les minutes, seules.
void drawTransitRows(JsonArray entries, int x, int y, int w, int h) {
  int rows = entries.size() < 4 ? entries.size() : 4;
  int rh = h / rows;
  if (rh > 130) rh = 130;
  bool tight = rows >= 4;  // quatre rangées : minutes un cran plus petites
  int top = y + (h - rh * rows) / 2;
  int r = 22, colW = 2 * r;  // la colonne de texte démarre au même endroit sur toutes les rangées
  for (int i = 0; i < rows; i++) {
    int bw0 = badgeWidth(r, entries[i]["line"]["code"] | "?", entries[i]["line"]["mode"] | "metro");
    if (bw0 > colW) colW = bw0;
  }
  const int RIGHT_W = 200;  // colonne des minutes
  for (int i = 0; i < rows; i++) {
    JsonObject e = entries[i];
    int cy = top + i * rh + rh / 2;
    bool ok = entryOkE(e);
    badge(x, cy - 12, r, e["line"]["code"] | "?", e["line"]["mode"] | "metro");
    int tx = x + colW + 18, tw = w - RIGHT_W - colW - 18;
    stationLine(tx, cy - 3, tw, e, F_B24);
    String cap = !ok ? String("Aucun départ") : (leaveShown(e) ? leaveTextE(e) : String(""));
    if (cap.length()) line(tx, cy + (tight ? 24 : 29), tw, cap, tight ? F_R14 : F_R18);
    String num = minNum(e);
    int wMin = *minUnit(e) ? textWidth("min", F_B18) + 8 : 0;
    int base = cy + (tight ? 16 : 22);
    text(x + w - wMin, base, num.c_str(), tight ? u8g2_font_logisoso42_tf : u8g2_font_logisoso58_tf, true);
    if (*minUnit(e)) text(x + w, base, "min", F_B18, true);
  }
}

void drawTransit(JsonArray entries, int x, int y, int w, int h) {
  int n = entries.size();
  if (n == 0) { line(x, y + 60, w, "Aucun transport choisi", F_R18); return; }
  if (n == 1) drawTransitOne(entries[0], x, y, w, h);
  else if (n == 2) drawTransitTwo(entries, x, y, w, h);
  else drawTransitRows(entries, x, y, w, h);
}

// ---------------------------------------------------------------- les cases « Sur mesure »
// Format d'une case, d'après sa taille dans la grille 4 × 4 (même règle dans l'appli : fmtOf) :
//   bandeau = pied de page ; petite = 1 ou 2 colonnes × 1 rangée ; large = 3 ou 4 colonnes × 1 ;
//   haute = 1 ou 2 colonnes × 2+ ; grande = 3 ou 4 colonnes × 2+. Le texte se coupe à la largeur réelle.
enum Fmt : uint8_t { F_STRIP, F_SMALL, F_WIDE, F_TALL, F_LARGE };
Fmt fmtOf(int gy, int gw, int gh, bool footer) {
  if (footer && gy == 3) return F_STRIP;
  if (gh == 1) return gw >= 3 ? F_WIDE : F_SMALL;
  return gw >= 3 ? F_LARGE : F_TALL;
}

// Anatomie unique d'une case : légende en haut, la valeur en grand juste dessous, un détail sous la valeur.
// Toutes les cases d'une même rangée ont donc leur légende et leur valeur sur les mêmes lignes.
struct Tile {
  int label, value, detail, step;           // lignes de base (relatives au haut de la case)
  const uint8_t *fLabel, *fValue, *fUnit, *fDetail;
  int r;                                    // rayon de la pastille de ligne dans la légende
};
Tile tileOf(Fmt f, int h = 999) {
  if (f == F_TALL && h < 160) return {20, 88, 116, 24, F_B18, u8g2_font_logisoso58_tf, F_B18, F_R14, 15};  // empilées
  if (f == F_SMALL || f == F_WIDE) return {18, 72, 98, 24, F_B14, u8g2_font_logisoso42_tf, F_B18, F_R14, 12};
  if (f == F_TALL) return {22, 104, 140, 32, F_B18, u8g2_font_logisoso58_tf, F_B18, F_R18, 15};
  return {22, 140, 182, 34, F_B18, u8g2_font_logisoso92_tn, F_B24, F_R18, 15};
}

// Pied de page et bandeaux : une seule ligne, titre en gras + complément discret
int stripBase(int y, int h) { return y + h - 8; }

void drawTransitW(JsonArray entries, Fmt f, int x, int y, int w, int h) {
  int n = entries.size();
  if (!n) { line(x, y + 40, w, "Aucun transport choisi", F_R18); return; }
  if (f == F_STRIP) {  // « (1) 4 min   (A) 9 min »
    int cx = x, base = stripBase(y, h);
    for (JsonObject e : entries) {
      if (cx > x + w - 140) break;
      cx += badge(cx, base - 9, 14, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 10;
      String t = minWithUnit(e);
      text(cx, base, t.c_str(), F_B24);
      cx += textWidth(t.c_str(), F_B24) + 36;
    }
    return;
  }
  if (n == 1 && f != F_LARGE) { drawStopColumn(entries[0], x, y, w, h, x > PX ? 50 : 0); return; }  // Épuré avec l'agenda à droite
  drawTransit(entries, x, y, w, h);
}

void drawNextW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  if (f == F_LARGE) { drawTransitOne(d, x, y, w, h); return; }
  if (f == F_STRIP) {
    int base = stripBase(y, h);
    int bw = badge(x, base - 9, 14, d["line"]["code"] | "?", d["line"]["mode"] | "metro") + 12;
    if (!entryOkE(d)) { line(x + bw, base, w - bw, "Aucun départ", F_R18); return; }
    String m = minWithUnit(d);
    text(x + bw, base, m.c_str(), F_B24);
    int mw = textWidth(m.c_str(), F_B24) + 16;
    if (!d["leave"].isNull()) line(x + bw + mw, base, w - bw - mw, leaveTextE(d), F_R18);
    return;
  }
  drawStopColumn(d, x, y, w, h, x > PX ? 50 : 0);
}

// Météo : « ☀ 9° », puis la journée ou les heures
int weatherItems(JsonObject d, int maxItems, int x, int base, int w, bool right, const uint8_t* fT, const uint8_t* fL) {
  JsonObject wx = d["weather"];
  if (wx.isNull()) return 0;
  String mode = d["mode"] | "now";
  struct Item { String label; const char* icon; String t; };
  Item items[6]; int n = 0;
  if (mode == "day") items[n++] = {"", wx["day"]["icon"], String((int)wx["day"]["min"]) + "° / " + String((int)wx["day"]["max"]) + "°"};
  else if (mode == "halves") for (JsonObject hh : wx["halves"].as<JsonArray>()) { if (n < 2) { items[n] = {n == 0 ? "Matin" : "Ap.-midi", hh["icon"], String((int)hh["temperature"]) + "°"}; n++; } }
  else if (mode == "hourly") for (JsonObject hh : wx["hourly"].as<JsonArray>()) { if (n < maxItems) { items[n] = {String((const char*)hh["label"]), hh["icon"], String((int)hh["temperature"]) + "°"}; n++; } }
  else items[n++] = {"", wx["icon"], String((int)wx["temperature"]) + "°"};
  auto itemW = [&](int i) { return (items[i].label.length() ? textWidth(items[i].label.c_str(), fL) + 8 : 0) + 36 + textWidth(items[i].t.c_str(), fT); };
  int total = 0;
  while (n > 0) {  // on retire des heures plutôt que de déborder
    total = 0;
    for (int i = 0; i < n; i++) total += itemW(i) + (i ? 26 : 0);
    if (total <= w || n == 1) break;
    n--;
  }
  int cx = right ? x + w - total : x;
  for (int i = 0; i < n; i++) {
    if (items[i].label.length()) { text(cx, base, items[i].label.c_str(), fL); cx += textWidth(items[i].label.c_str(), fL) + 8; }
    iconWeather(items[i].icon, cx, base - (fT == F_B24 ? 27 : 24));
    cx += 36;
    text(cx, base, items[i].t.c_str(), fT);
    cx += textWidth(items[i].t.c_str(), fT) + 26;
  }
  return total;
}

// ---------------------------------------------------------------- les cases : une seule anatomie pour toutes
// En-tête : un petit pictogramme et le NOM de la case en capitales grasses (une précision à droite),
// puis, dans les cases hautes, un trait fin et le contenu : une valeur en grand, ou une liste claire.
// Les en-têtes des cases voisines tombent sur la même ligne ; les listes ont toutes le même pas (30 px).
// Même dessin dans l'aperçu de l'appli (EinkCanvas.tsx : cardHead, AgendaW, BirthdayW, WeatherW…).
const int HEAD_B = 18;     // ligne de base de l'en-tête
const int HEAD_RULE = 28;  // trait fin sous l'en-tête (cases hautes)
const int TALL_H = 150;    // à partir de cette hauteur : en-tête, trait, puis valeur et liste

// Capitales, accents compris (é → É) : UTF-8 sur deux octets, plage Latin-1
String upperFr(const String& s) {
  String o = "";
  const char* p = s.c_str();
  size_t n = s.length();
  for (size_t i = 0; i < n; i++) {
    uint8_t c = (uint8_t)p[i];
    if (c >= 'a' && c <= 'z') c -= 32;
    else if (c == 0xC3 && i + 1 < n) {
      uint8_t d = (uint8_t)p[i + 1];
      if (d >= 0xA0 && d <= 0xBE && d != 0xB7) d -= 0x20;
      o += (char)c;
      o += (char)d;
      i++;
      continue;
    }
    o += (char)c;
  }
  return o;
}

// Pictogrammes des en-têtes (16 × 16), (x, y) = coin haut gauche ; INK = trait, PAPER = fond (inversés sur bandeau noir)
void glyph(char g, int x, int y, uint16_t INK = ::INK, uint16_t PAPER = ::PAPER) {
  switch (g) {
    case 'c':  // agenda
      display.fillRect(x, y + 2, 16, 14, INK);
      display.fillRect(x + 2, y + 7, 12, 7, PAPER);
      display.fillRect(x + 3, y, 2, 4, INK);
      display.fillRect(x + 11, y, 2, 4, INK);
      for (int k = 0; k < 3; k++) display.fillRect(x + 4 + 3 * k, y + 9, 2, 2, INK);
      break;
    case 'b':  // gâteau
      display.fillRoundRect(x, y + 8, 16, 8, 2, INK);
      display.fillRect(x + 2, y + 11, 12, 1, PAPER);
      display.fillRect(x + 7, y + 3, 2, 5, INK);
      display.fillCircle(x + 8, y + 1, 1, INK);
      break;
    case 's':  // soleil
      display.fillCircle(x + 8, y + 8, 4, INK);
      for (int k = 0; k < 8; k++) {
        float a = k * 0.7853982f;
        display.drawLine(x + 8 + (int)roundf(6 * cosf(a)), y + 8 + (int)roundf(6 * sinf(a)),
                         x + 8 + (int)roundf(8 * cosf(a)), y + 8 + (int)roundf(8 * sinf(a)), INK);
      }
      break;
    case 'h':  // horloge
      display.drawCircle(x + 8, y + 8, 7, INK);
      display.drawCircle(x + 8, y + 8, 6, INK);
      display.fillRect(x + 7, y + 4, 2, 5, INK);
      display.fillRect(x + 8, y + 7, 4, 2, INK);
      break;
    case 'a':  // alerte
      display.fillTriangle(x + 8, y, x, y + 15, x + 16, y + 15, INK);
      display.fillRect(x + 7, y + 5, 2, 6, PAPER);
      display.fillRect(x + 7, y + 12, 2, 2, PAPER);
      break;
    case 'g':  // sablier (compte à rebours)
      display.fillTriangle(x + 2, y, x + 14, y, x + 8, y + 8, INK);
      display.fillTriangle(x + 2, y + 16, x + 14, y + 16, x + 8, y + 8, INK);
      display.fillRect(x + 1, y, 14, 2, INK);
      display.fillRect(x + 1, y + 14, 14, 2, INK);
      display.fillTriangle(x + 5, y + 3, x + 11, y + 3, x + 8, y + 6, PAPER);
      break;
    case 'm':  // lune (ciel)
      display.fillCircle(x + 8, y + 8, 7, INK);
      display.fillCircle(x + 11, y + 6, 6, PAPER);
      break;
    case 'q':  // guillemets (pensée du jour)
      display.fillCircle(x + 4, y + 6, 3, INK);
      display.fillCircle(x + 12, y + 6, 3, INK);
      display.fillTriangle(x + 1, y + 7, x + 7, y + 7, x + 2, y + 14, INK);
      display.fillTriangle(x + 9, y + 7, x + 15, y + 7, x + 10, y + 14, INK);
      break;
    case 'w':  // vent (qualité de l'air)
      display.fillRect(x, y + 4, 11, 2, INK);
      display.fillRect(x, y + 8, 15, 2, INK);
      display.fillRect(x, y + 12, 9, 2, INK);
      display.fillCircle(x + 12, y + 3, 2, INK);
      break;
    case 't':  // case cochée (à faire)
      display.drawRect(x, y + 1, 15, 15, INK);
      display.drawRect(x + 1, y + 2, 13, 13, INK);
      display.drawLine(x + 3, y + 8, x + 6, y + 12, INK);
      display.drawLine(x + 6, y + 12, x + 12, y + 4, INK);
      display.drawLine(x + 4, y + 8, x + 7, y + 12, INK);
      break;
    case 'e':  // enveloppe (mails)
      display.drawRect(x, y + 2, 16, 12, INK);
      display.drawRect(x + 1, y + 3, 14, 10, INK);
      display.drawLine(x + 1, y + 3, x + 8, y + 9, INK);
      display.drawLine(x + 15, y + 3, x + 8, y + 9, INK);
      display.drawLine(x + 2, y + 3, x + 8, y + 8, INK);
      display.drawLine(x + 14, y + 3, x + 8, y + 8, INK);
      break;
    case 'n':  // bulle de conversation (messages, 6.0)
      display.fillRoundRect(x, y + 1, 17, 12, 4, INK);
      display.fillRoundRect(x + 2, y + 3, 13, 8, 2, PAPER);
      display.fillTriangle(x + 3, y + 12, x + 8, y + 12, x + 3, y + 16, INK);
      display.drawPixel(x + 5, y + 7, INK); display.drawPixel(x + 8, y + 7, INK); display.drawPixel(x + 11, y + 7, INK);
      display.drawPixel(x + 6, y + 7, INK); display.drawPixel(x + 9, y + 7, INK); display.drawPixel(x + 12, y + 7, INK);
      break;
    case 'k':  // maison (tâches de la maison)
      display.fillTriangle(x + 8, y, x - 1, y + 8, x + 17, y + 8, INK);
      display.fillRect(x + 2, y + 8, 12, 8, INK);
      display.fillRect(x + 6, y + 10, 4, 6, PAPER);
      break;
    case 'p':  // fête (fériés et vacances)
    case 'u': {  // lever du soleil (ciel)
      const uint8_t* m = g == 'p' ? PIC_party_16 : PIC_sunrise_16;
      for (int j = 0; j < 16; j++) for (int i = 0; i < 16; i++) if (pgm_read_byte(m + j * 2 + i / 8) >> (7 - i % 8) & 1) display.drawPixel(x + i, y + j, INK);
      break;
    }
    case 'v':  // vélo
      display.drawCircle(x + 3, y + 11, 3, INK);
      display.drawCircle(x + 13, y + 11, 3, INK);
      display.drawLine(x + 3, y + 11, x + 7, y + 5, INK);
      display.drawLine(x + 7, y + 5, x + 12, y + 5, INK);
      display.drawLine(x + 12, y + 5, x + 13, y + 11, INK);
      display.drawLine(x + 7, y + 5, x + 8, y + 11, INK);
      display.drawLine(x + 8, y + 11, x + 3, y + 11, INK);
      display.fillRect(x + 5, y + 3, 4, 2, INK);
      break;
  }
}

// 8.0 : un quart de cercle de 2 px (coins des cadres en pointillés) ; q : 0 haut-gauche, 1 haut-droit, 2 bas-droit, 3 bas-gauche
void cornerArc(int cx, int cy, int r, int q) {
  for (int j = 0; j <= r; j++)
    for (int i = 0; i <= r; i++) {
      int d = i * i + j * j;
      if (d > r * r || d < (r - 2) * (r - 2)) continue;
      display.drawPixel((q == 0 || q == 3) ? cx - i : cx + i, (q == 0 || q == 1) ? cy - j : cy + j, INK);
    }
}
// cadre arrondi en pointillés (2 px, traits de 8 px tous les 14 px)
void dashRoundRect(int x, int y, int w, int h, int r) {
  cornerArc(x + r, y + r, r, 0);
  cornerArc(x + w - 1 - r, y + r, r, 1);
  cornerArc(x + w - 1 - r, y + h - 1 - r, r, 2);
  cornerArc(x + r, y + h - 1 - r, r, 3);
  for (int i = x + r + 4; i < x + w - r - 4; i += 14) {
    int l = (x + w - r - 4 - i) < 8 ? (x + w - r - 4 - i) : 8;
    display.fillRect(i, y, l, 2, INK);
    display.fillRect(i, y + h - 2, l, 2, INK);
  }
  for (int j = y + r + 4; j < y + h - r - 4; j += 14) {
    int l = (y + h - r - 4 - j) < 8 ? (y + h - r - 4 - j) : 8;
    display.fillRect(x, j, 2, l, INK);
    display.fillRect(x + w - 2, j, 2, l, INK);
  }
}

// En-tête d'une case ; renvoie le haut de la zone de contenu (sous le trait dans une case haute)
int cardHead(int x, int y, int w, int h, char g, const String& label, const String& right = String("")) {
  int rw = right.length() ? textWidth(right.c_str(), F_R14) : 0;
  if (rw > w / 2) rw = w / 2;
  int lx = x;
  bool black = gCardsBlack;  // style « bandeau noir » : l'en-tête en blanc sur un bandeau, sans trait
  if (black) {
    display.fillRoundRect(x - 6, y - 1, w + 12, 26, 4, INK);
    u8g2.setForegroundColor(PAPER);
    u8g2.setBackgroundColor(INK);
  }
  if (g) { glyph(g, x, y + HEAD_B - 16, black ? PAPER : INK, black ? INK : PAPER); lx += 22; }
  if (gCardsMode == 5) {  // 8.0 · étiquettes : le nom dans un cadre arrondi
    int room = w - (lx - x) - (rw ? rw + 12 : 0);
    int tw = textWidth(upperFr(label).c_str(), F_B14) + 4;
    if (tw > room) tw = room;
    display.drawRoundRect(x - 8, y - 2, tw + (lx - x) + 16, 26, 13, INK);
    display.drawRoundRect(x - 7, y - 1, tw + (lx - x) + 14, 24, 12, INK);
  }
  line(lx, y + HEAD_B, w - (lx - x) - (rw ? rw + 12 : 0), upperFr(label), F_B14);
  if (rw) line(x + w - rw, y + HEAD_B, rw, right, F_R14, true);
  if (black) {
    u8g2.setForegroundColor(INK);
    u8g2.setBackgroundColor(PAPER);
  } else if (h >= TALL_H && !gCardsFrame && gCardsMode < 5) display.fillRect(x, y + HEAD_RULE, w, 1, INK);  // cadre, étiquette, aéré : pas de trait
  return y + (h >= TALL_H ? HEAD_RULE : HEAD_B + (black ? 6 : 0));
}

// Texte d'attente d'une case vide (« Rien de prévu ») : à la place de la valeur
void cardEmpty(int x, int y, int w, int h, int top, const char* s) {
  line(x, h >= TALL_H ? top + 34 : y + 50, w, s, h >= TALL_H ? F_R18 : F_B18);
}

// ---------------------------------------------------------------- Info trafic
String alertText(JsonObject a) {  // la version courte du serveur, sinon le texte complet
  const char* s = a["short"] | "";
  return String(*s ? s : (const char*)(a["text"] | ""));
}
// ---------------------------------------------------------------- le pied de page : chaque case sur une seule ligne
// (les autres tailles sont dans tiles_v14.h). Comme Strip de l'appli (EinkWidgets.tsx).
String agendaWhen(JsonObject e) {
  String t = e["time"] | "", dd = e["day"] | "";
  if (!t.length()) return dd.length() ? dd : String("Aujourd'hui");
  return dd.length() ? dd + " " + t : t;
}
String bdayWhen(JsonObject b) {
  static const char* MO[12] = {"janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."};
  int days = b["days"] | 0, m = b["month"] | 1;
  if (days == 0) return "aujourd'hui";
  if (days == 1) return "demain";
  if (days < 7) return String("dans ") + days + " j";
  return String((int)(b["day"] | 1)) + " " + MO[(m < 1 || m > 12) ? 0 : m - 1];
}

void drawStrip(const String& type, JsonObject d, int x, int y, int w, int h, bool right) {
  int base = stripBase(y, h);
  if (type == "clock") {
    String t = d["time"] | "", city = d["city"] | "", date = d["date"] | "";
    bool away = city.length() && city != "Paris";
    String label = away ? city : (d["show_date"] | false) ? date : String("");
    int tw = textWidth(t.c_str(), F_B24) + 14;
    text(right ? x + w : x, base, t.c_str(), F_B24, right);
    if (label.length()) line(right ? x : x + tw, base, w - tw, label, F_R18, right);
  } else if (type == "weather") {
    String precip = d["precip"] | "";  // « Pluie vers 17h »
    int pw = precip.length() ? textWidth(precip.c_str(), F_R18) + 24 : 0, tw = weatherItems(d, 6, right ? x + pw : x, base, w - pw, right, F_B24, F_R18);
    if (pw && tw) text(right ? x + w - tw - 24 : x + tw + 24, base, precip.c_str(), F_R18, right);
  } else if (type == "alerts") {
    JsonObject a = d["items"][0];
    if (a.isNull()) return;  // trafic normal : rien à dire
    String s = String(a["kind"] == "travaux" ? "Travaux" : "Perturbation");
    if (a["line_labels"].size()) s += String(" · ") + (const char*)(a["line_labels"][0] | "");
    display.fillTriangle(x + 11, base - 21, x, base, x + 22, base, INK);
    display.fillRect(x + 10, base - 14, 2, 8, PAPER);
    display.fillRect(x + 10, base - 4, 2, 2, PAPER);
    line(x + 32, base, w - 32, s + " · " + alertText(a), F_B18);
  } else if (type == "velib") {
    JsonObject st = d["station"];
    if (st.isNull()) { line(x, base, w, "Vélib' : choisissez une station", F_R14); return; }
    int eb = st["ebike"] | 0, n = (st["mechanical"] | 0) + eb;
    String v = String(n) + (n > 1 ? " vélos" : " vélo");
    text(x, base, v.c_str(), F_B24);
    int vw = textWidth(v.c_str(), F_B24) + 14;
    line(x + vw, base, w - vw, String("dont ") + eb + " élec.", F_R18);
  } else if (type == "agenda") {
    JsonObject e = d["events"][0];
    if (e.isNull()) return;
    String when = agendaWhen(e);
    int ww = textWidth(when.c_str(), F_B24) + 14;
    text(x, base, when.c_str(), F_B24);
    line(x + ww, base, w - ww, String((const char*)(e["title"] | "")), F_R18);
  } else if (type == "birthday") {
    JsonObject b = d["next"][0];
    if (b.isNull()) return;
    int age = b["age"] | 0;
    String n = b["name"] | "", s = (b["days"] | 0) == 0 ? String("Anniversaire de ") + n : n + " · " + bdayWhen(b);
    if (age) s += String(" · ") + age + " ans";
    line(x, base, w, s, F_B24);
  } else if (type == "countdown") {
    if (d["days"].isNull()) return;
    int days = d["days"];
    String t = d["title"] | "Compte à rebours";
    line(x, base, w, days == 0 ? t + " : aujourd'hui !" : days > 0 ? t + (days == 1 ? String(" demain") : String(" dans ") + days + " jours") : t + " : passé", F_B24);
  } else if (type == "month") line(x, base, w, String((const char*)(d["label"] | "")), F_B24);
  else if (type == "sky") {
    String len = d["day_length"] | "";
    if (!d["sun"].isNull()) line(x, base, w, String("Soleil ") + (const char*)(d["sun"]["rise"] | "") + " - " + (const char*)(d["sun"]["set"] | "") + (len.length() ? String(" · ") + len : String("")), F_B24);
  } else line(x, base, w, String((const char*)(d["strip"] | "")), F_B24);  // pensée, air, fériés, à faire, maison, mails, messages
}
void drawTextW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  String s = d["text"] | "";
  if (f == F_STRIP) { line(x, stripBase(y, h), w, s, F_B24); return; }
  bool big = f == F_LARGE || f == F_TALL;
  const uint8_t* font = big ? F_B24 : F_B18;
  int lh = big ? 38 : 30, cap = big ? 24 : 18;
  int lines = (h - 6) / lh;
  if (lines < 1) lines = 1;
  int need = textWidth(s.c_str(), font) / (w - 30) + 1;  // centré sur la ligne des valeurs des cases voisines
  if (need > lines) need = lines;
  Tile t = tileOf(f, h);
  int vc = y + t.value - (f == F_LARGE ? 46 : (f == F_TALL && h >= 160 ? 29 : 21));
  int top = vc - (need * lh) / 2;
  if (top < y) top = y;
  drawWrapped(x, top + cap + (lh - cap) / 2, w, lh, lines, s, font);
}

#include "tiles_v14.h"

const int VG = 12;  // demi-espace vertical entre deux cases superposées
int gShiftY = 0;    // décalage vertical de tout le contenu (pied de page vide)

const int FRAME_X = 14, FRAME_Y = 6, FRAME_R = 14;  // cadre des cases (style « cadres »)
void drawWidgetIn(JsonObject wd, bool footer);
void drawWidget(JsonObject wd, bool footer) {
  drawWidgetIn(wd, footer);
  gTileW = 0;
  gCaseStyle = 0;
}
void drawWidgetIn(JsonObject wd, bool footer) {
  int gx = wd["x"], gy = wd["y"], gw = wd["w"], gh = wd["h"];
  int x = PX + gx * (CW + GAP), y = rowTop(gy) + gShiftY;
  int w = gw * CW + (gw - 1) * GAP, h = rowsH(gy, gh);
  if (gy > 0) { y += VG; h -= VG; }
  if (gy + gh < 4) h -= VG;
  String type = wd["type"] | "";
  JsonObject d = wd["data"];
  Fmt f = fmtOf(gy, gw, gh, footer);
  bool right = gx > 0 && gx + gw == COLS && gw <= 2;  // case collée au bord droit : contenu aligné à droite
  gTileW = w;
  const char* cs = wd["style"] | "normal";  // 10.0 : style de la case (compacte, normale, détaillée)
  gCaseStyle = !strcmp(cs, "compact") ? 1 : !strcmp(cs, "detail") ? 2 : 0;
  // 6.0 : chaque case dans son cadre arrondi (2 px), 12 px d'air entre deux cadres
  if (gCardsFrame) {
    int fx = x - FRAME_X, fy = y - FRAME_Y, fw = w + 2 * FRAME_X, fh = h + 2 * FRAME_Y;
    if (gCardsMode == 4) {  // 8.0 · relief : une ombre portée de 5 px sous le cadre
      display.fillRoundRect(fx + 5, fy + 5, fw, fh, FRAME_R, INK);
      display.fillRoundRect(fx, fy, fw, fh, FRAME_R, PAPER);
    }
    if (gCardsMode == 3) dashRoundRect(fx, fy, fw, fh, FRAME_R);  // 8.0 · pointillés
    else {
      display.drawRoundRect(fx, fy, fw, fh, FRAME_R, INK);
      display.drawRoundRect(fx + 1, fy + 1, fw - 2, fh - 2, FRAME_R - 1, INK);
    }
  }

  // V14 (OBJ-05) : chaque case a son dessin à chaque taille (tiles_v14.h). Deux exceptions : le pied de page, sur une ligne,
  // et le transport en grand de l'écran Épuré, au-dessus de ce pied de page
  bool tr = type == "transit", nx = type == "next";
  bool big = footer && gh == 3 && (tr || nx) && (gw >= 3 || (gw == 2 && (nx || d["entries"].size() < 2)));
  if (f != F_STRIP && !big && drawTile(type, TA{d, x, y, w, h, gw, gh})) return;
  if (tr) drawTransitW(d["entries"].as<JsonArray>(), f, x, y, w, h);
  else if (nx) drawNextW(d, f, x, y, w, h);
  else if (type == "text") drawTextW(d, f, x, y, w, h);
  else if (type != "station" && type != "leave" && type != "following") drawStrip(type, d, x, y, w, h, right);
  else {  // anciens widgets (station, départ, suivants) : une ligne claire
    String s = type == "station" ? String((const char*)(d["station"] | ""))
             : type == "leave" ? leaveText(d["minutes"]) : "Puis " + joinTimes(d["times"], "  ·  ");
    if (type == "station") {
      int bw = badge(x, y + 20, f == F_STRIP ? 14 : 20, d["line"]["code"] | "?", d["line"]["mode"] | "metro") + 12;
      line(x + bw, y + 29, w - bw, s, F_B24);
      if (f != F_STRIP) directionLine(x, y + 70, w, d, F_R18);
      return;
    }
    line(x, f == F_STRIP ? stripBase(y, h) : y + 30, w, s, F_B24, right);
  }
}

bool messageActive(time_t now);  // défini dans clock_alarm.h
String bandText(bool* music);
void noteGlyph(int x, int base, uint16_t c);

// ---------------------------------------------------------------- V14 (OBJ-02) : une seule place en bas de l'écran
// Le serveur choisit l'info la plus urgente (« info_bar ») : ligne coupée, rendez-vous dans l'heure, autre perturbation ;
// à défaut, l'agenda ou le mot du jour va sur le trait (« band »). Le message envoyé depuis le téléphone passe devant
// pendant sa durée. Jamais deux choses à la fois : le bandeau mordait sur l'agenda. L'appli suit la même règle.
// Ancien serveur (pas d'« info_bar ») : le bandeau de perturbation tel quel (« alert_banner »).
JsonObject infoBarAny(JsonDocument& d) {
  JsonObject ib = d["info_bar"];
  if (ib.isNull()) return d["alert_banner"];
  JsonArray items = ib["items"];
  int n = items.size();
  if (n <= 0) return JsonObject();
  return items[infoBarIndex((long)time(nullptr), n, ib["period"] | 300)];
}
JsonObject infoBarItem(JsonDocument& d) {
  JsonObject it = infoBarAny(d);
  return footPlace(messageActive(time(nullptr)), !it.isNull()) == FOOT_BAR ? it : JsonObject();
}
// Ce qui change le dessin de la barre d'une minute à l'autre (pour l'empreinte de l'écran) : l'info montrée, et
// « partir à » devenu « partez maintenant »
String barState(JsonDocument& d) {
  JsonObject it = infoBarItem(d);
  if (it.isNull()) return String("");
  return String((const char*)(it["kind"] | "alert")) + (leaveNow((long)time(nullptr), it["leave_ts"] | 0L) ? "L" : "");
}
// Le texte posé sur le trait : le message, la musique ou le mot du jour. Avec la barre d'info, le mot du jour vient
// d'elle (« band ») : il ne répète pas le rendez-vous déjà dans la barre.
String ruleTextFor(JsonDocument& d, bool* music) {
  String t = bandText(music);
  if (!infoBarItem(d).isNull()) { *music = false; return String(""); }  // la place est prise
  JsonObject ib = d["info_bar"];
  if (!ib.isNull() && !*music && !messageActive(time(nullptr))) t = String((const char*)(ib["band"] | ""));
  return t;
}
// La pilule du bas : 34 px de haut, les deux bouts entièrement arrondis ; noire, seulement pour une perturbation
// 34 px de haut, un peu plus quand le texte choisi est grand (les jambages restent dedans)
int barPill(const uint8_t* f) {
  u8g2.setFont(f);
  int h = u8g2.getFontAscent() - u8g2.getFontDescent() + 14;
  return h > 34 ? h : 34;
}
// « Partir à 13:10  ·  Révision chimie » : le rendez-vous, au milieu du trait (OBJ-03)
String eventText(JsonObject ev) {
  if (ev.isNull() || !(ev["kind"] == "event")) return String("");
  String leave = String((const char*)(ev["leave"] | ""));
  String head = !leave.length() ? String((const char*)(ev["time"] | "")) : leaveNow((long)time(nullptr), ev["leave_ts"] | 0L) ? String("Partez maintenant") : String("Partir à ") + leave;
  return head + "  ·  " + (const char*)(ev["title"] | "");
}

// Perturbation : la pilule noire à la place du trait, texte blanc, sur une seule ligne : la première version qui tient en
// entier (la phrase courte du serveur est écrite pour ça : « Interrompu après Porte de Versailles »).
void drawAlertBand(int y, JsonObject a) {
  y -= 4;  // un peu d'air au-dessus du pied de page
  if (a["kind"] == "event") return;  // le rendez-vous s'écrit sur le trait (eventText)
  const char* txt = a["short"] | "";
  if (!*txt) txt = a["text"] | "";
  const char* tiny = a["tiny"] | "";
  String full = String(txt), t = String(*tiny ? tiny : txt);
  if (a["line_codes"].size() == 1 && full.indexOf("igne ") < 0 && full.length()) {  // « Ligne 12 : trafic perturbé… » : on sait laquelle
    String q = full;
    if ((uint8_t)q[0] < 0x80) q[0] = tolower(q[0]);
    full = String("Ligne ") + a["line_codes"][0].as<const char*>() + " : " + q;
  }
  bool works = (a["kind"] == "travaux" || a["cause"] == "travaux") && !t.startsWith("Travaux");
  String head = String(works ? "Travaux · " : "");  // le triangle dit « perturbation »
  int tw = W - 2 * PX - 70;
  bool one = full.startsWith("Ligne ") && gInter;  // comme la maquette : maigre
  String cand[6] = {head + full, head + full, head + t, head + t, t, t};
  const uint8_t* fs[6] = {one ? F_R14 : F_B14, F_R14, F_B14, F_R14, F_B14, F_R14};
  String s = t;
  const uint8_t* f1 = F_R14;  // à défaut : la plus courte, coupée à la fin d'un mot
  for (int i = 0; i < 6; i++)
    if (textWidth(cand[i].c_str(), fs[i]) <= tw) { s = cand[i]; f1 = fs[i]; break; }
  const int bh = barPill(f1), top = y - bh / 2;
  display.fillRoundRect(PX, top, W - 2 * PX, bh, bh / 2, INK);
  int tx = PX + 18, cy = y;
  if (gInter) pic("alert", tx - 3, cy - 12, 24, true);
  else {
    display.fillTriangle(tx + 9, cy - 9, tx, cy + 8, tx + 18, cy + 8, PAPER);
    display.fillRect(tx + 8, cy - 3, 2, 6, INK);
  }
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  line(tx + 30, y + (gInter ? (f1 == INTER_R14 || f1 == INTER_B14 ? 7 : f1 == INTER_R18 || f1 == INTER_B18 ? 9 : 12) : 6), tw, s, f1);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

void drawMessageOnRule(int y, const String& msg, bool music = false) {
  int nw = music ? 20 : 0;  // la note de musique devant le titre
  int maxW = W - 2 * PX - 90 - nw;
  u8g2.setFont(textWidth(msg.c_str(), F_B18) > maxW ? F_B14 : F_B18);
  String s = cutToWidth(msg, maxW);
  int tw = u8g2.getUTF8Width(s.c_str()) + nw;
  int x = (W - tw) / 2;
  display.fillRect(x - 16, y - 14, tw + 32, 28, PAPER);  // coupe le trait
  if (music) noteGlyph(x, y + 8, INK);
  u8g2.drawUTF8(x + nw, y + 9, s.c_str());
}

// Bas des styles Magazine et En route : la perturbation en bandeau noir tout en bas, le message posé sur un trait
// juste au-dessus. Hauteur à réserver sous le contenu :
int bandsReserve(bool alert, bool msg) { return (alert ? 44 : 0) + (msg ? 38 : 0); }
void drawBands(JsonObject a, bool alert, const String& msg, bool music) {
  const int bottom = H - 14;
  if (alert) drawAlertBand(bottom - 13, a);                             // pilule de 34 px qui finit en « bottom »
  if (msg.length()) {
    int ry = alert ? bottom - 52 : bottom - 16;
    display.fillRect(PX, ry, W - 2 * PX, 2, INK);
    drawMessageOnRule(ry, msg, music);
  }
}

// 10.0 · « filets fins » : un trait d'un pixel entre deux cases voisines, au milieu de l'espace qui les sépare
// (pas vers le pied de page : il a déjà son trait). Les en-têtes n'ont pas de trait dans ce style.
void drawFilets(JsonArray ws, bool footer) {
  for (JsonObject a : ws) {
    int ax = a["x"], ay = a["y"], aw = a["w"], ah = a["h"];
    if (footer && ay == 3) continue;
    for (JsonObject b : ws) {
      int bx = b["x"], by = b["y"], bw = b["w"], bh = b["h"];
      if (footer && by == 3) continue;
      if (bx == ax + aw) {  // b juste à droite de a : trait vertical sur leur hauteur commune
        int y0 = ay > by ? ay : by, y1 = ay + ah < by + bh ? ay + ah : by + bh;
        if (y1 > y0) {
          int top = rowTop(y0) + gShiftY + (y0 > 0 ? VG : 0), bot = rowTop(y1) + gShiftY - (y1 < 4 ? VG : 0);
          display.fillRect(PX + bx * (CW + GAP) - GAP / 2, top, 1, bot - top, INK);
        }
      }
      if (by == ay + ah) {  // b juste sous a : trait horizontal sur leur largeur commune
        int x0 = ax > bx ? ax : bx, x1 = ax + aw < bx + bw ? ax + aw : bx + bw;
        if (x1 > x0) {
          int left = PX + x0 * (CW + GAP), right = PX + x1 * (CW + GAP) - GAP;
          display.fillRect(left, rowTop(by) + gShiftY, right - left, 1, INK);
        }
      }
    }
  }
}

void epureFoot(JsonDocument& d);  // boards_v14.h
void drawWidgets(JsonDocument& d) {
  // texte posé sur le trait : le message du téléphone, sinon la musique, sinon le mot du jour (anniversaire, rendez-vous)
  bool music;
  String ruleText = ruleTextFor(d, &music);
  bool msg = ruleText.length() > 0;
  JsonObject a = infoBarItem(d);  // 10.0 : l'info du moment (perturbation grave ou rendez-vous), sinon l'ancien bandeau
  bool alert = !a.isNull();
  JsonArray ws = d["widgets"];
  // Pied de page (heure, météo… sous un trait) quand la dernière rangée ne contient que des bandeaux
  bool strip = false, other = false;
  for (JsonObject wd : ws) {
    int y = wd["y"], h = wd["h"];
    if (y == 3 && h == 1) strip = true;
    else if (y + h > 3) other = true;
  }
  bool footer = strip && !other && !gCardsFrame;  // en cadres : toutes les rangées pareilles, pas de pied de page
  int reserve = !footer && (msg || alert) ? BANNER_H : 0;  // V14 (OBJ-02) : l'un ou l'autre, jamais les deux
  gridH = H - 2 * PY - reserve;
  const float FOOT[4] = {0.28, 0.28, 0.29, 0.15}, EVEN[4] = {0.25, 0.25, 0.25, 0.25};
  for (int i = 0; i < 4; i++) ROW_F[i] = footer ? FOOT[i] : EVEN[i];
  // pied de page vide (seulement « Info trafic » et tout va bien) : pas de trait seul, le contenu se centre en hauteur
  bool footEmpty = footer;
  for (JsonObject wd : ws)
    if ((int)wd["y"] == 3 && !(String((const char*)(wd["type"] | "")) == "alerts" && wd["data"]["items"].size() == 0)) footEmpty = false;
  gShiftY = footEmpty && !alert ? rowsH(3, 1) / 2 : 0;
  // V14 (OBJ-03) : Épuré avec trois lignes ou plus : l'info descend à gauche de l'heure et de la météo, sur la même ligne
  if (footer && (alert || msg)) {
    JsonObject tr;
    bool only = true;
    for (JsonObject wd : ws) {
      String t = String((const char*)(wd["type"] | ""));
      if (t == "transit" && (int)wd["y"] == 0 && (int)wd["w"] == COLS && (int)wd["h"] == 3) tr = wd;
      else if (!((int)wd["y"] == 3 && (t == "clock" || t == "weather"))) only = false;
    }
    if (only && !tr.isNull() && tr["data"]["entries"].size() >= 3) {
      gTileW = W - 2 * PX;
      drawTransitRows(tr["data"]["entries"], PX, 14, W - 2 * PX, 360);
      gTileW = 0;
      epureFoot(d);
      return;
    }
  }
  for (JsonObject wd : ws) drawWidget(wd, footer);
  if (gCardsMode == 7) drawFilets(ws, footer);
  gShiftY = 0;
  int ruleY = footer ? rowTop(3) + 1 : H - PY - BANNER_H / 2 + 6;
  String ev = eventText(a);  // OBJ-03 : le bandeau noir pour les perturbations ; le rendez-vous, comme le message, sur le trait
  if (alert && !ev.length()) { drawAlertBand(ruleY, a); return; }
  bool onRule = msg || ev.length();
  if (((footer && !footEmpty) || onRule) && gCardsMode != 6) display.fillRect(PX, ruleY, W - 2 * PX, 2, INK);  // 10.0 : « espace seul », sans trait
  if (onRule) drawMessageOnRule(ruleY, ev.length() ? ev : ruleText, !ev.length() && music);
}

// ---------------------------------------------------------------- styles de l'écran Transport (hors « Sur mesure »)
// Les transports de l'écran par défaut, l'heure et la température : pris dans les cases calculées par le serveur.
JsonArray boardEntries(JsonDocument& d) {
  for (JsonObject wd : d["widgets"].as<JsonArray>())
    if (String((const char*)(wd["type"] | "")) == "transit") return wd["data"]["entries"].as<JsonArray>();
  return JsonArray();
}
String boardClock(JsonDocument& d) {
  for (JsonObject wd : d["widgets"].as<JsonArray>())
    if (String((const char*)(wd["type"] | "")) == "clock") return String((const char*)(wd["data"]["time"] | ""));
  return String("");
}
String boardTemp(JsonDocument& d) {
  for (JsonObject wd : d["widgets"].as<JsonArray>()) {
    if (String((const char*)(wd["type"] | "")) != "weather") continue;
    JsonVariant t = wd["data"]["weather"]["temperature"];
    if (!t.isNull()) return String((int)t) + "°";
  }
  return String("");
}

String destOf(JsonObject e) {
  return e["direction"].isNull() ? String((const char*)(e["station"] | "")) : String((const char*)(e["direction"] | ""));
}
#include "boards_v14.h"

// Mode nuit doux : grande heure + météo de demain
void drawNight(JsonObject n) {
  paperFill();
  u8g2.setFont(u8g2_font_logisoso92_tn);
  const char* t = n["time"] | "";
  u8g2.drawUTF8((W - u8g2.getUTF8Width(t)) / 2, 230, t);
  String date = n["date"] | "";
  text((W - textWidth(date.c_str(), F_R18)) / 2, 280, date.c_str(), F_R18);
  if (!n["tomorrow"].isNull()) {
    String s = String((const char*)(n["label"] | "Demain")) + "  " + (int)n["tomorrow"]["min"] + "° / " + (int)n["tomorrow"]["max"] + "°";
    int tw = textWidth(s.c_str(), F_R18) + 36;
    int x = (W - tw) / 2;
    iconWeather(n["tomorrow"]["icon"], x, 306);
    text(x + 36, 330, s.c_str(), F_R18);
  }
  String wake = String("Reprise à ") + (const char*)(n["wake"] | "");
  text((W - textWidth(wake.c_str(), F_R14)) / 2, H - PY, wake.c_str(), F_R14);
}
