// ------------------------------------------------------------------ écran Transport et cases « Sur mesure »
// Même dessin que l'aperçu de l'appli (EinkCanvas.tsx), au pixel près.
// Pastille de ligne ronde (métro), carrée (RER) ou allongée (bus).
// Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.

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
int badgeWidth(int r, const char* code, const char* mode) {
  u8g2.setFont(r > 20 ? F_B18 : F_B14);
  int bw = 2 * r;
  String m = mode ? mode : "metro";
  if (m == "bus" || m == "tram") bw = u8g2.getUTF8Width(code) + (r > 20 ? 24 : 18) > bw ? u8g2.getUTF8Width(code) + (r > 20 ? 24 : 18) : bw + r / 2;
  if (m == "train" && u8g2.getUTF8Width(code) + 16 > bw) bw = u8g2.getUTF8Width(code) + 16;  // « TER »
  return bw;
}

int badge(int x, int cy, int r, const char* code, const char* mode = "metro") {
  String m = mode ? mode : "metro";
  u8g2.setFont(r > 20 ? F_B18 : F_B14);
  int tw = u8g2.getUTF8Width(code);
  int bw = badgeWidth(r, code, mode);
  if (m == "tram") {  // tramway : le numéro entre deux barres, comme sur les plans d'Île-de-France
    display.fillRect(x, cy - r, bw, 4, INK);
    display.fillRect(x, cy + r - 4, bw, 4, INK);
    u8g2.drawUTF8(x + bw / 2 - tw / 2, cy + (r > 20 ? 9 : 7), code);
    return bw;
  }
  if (m == "metro") display.fillCircle(x + r, cy, r, INK);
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
  int cy = y - 9;
  display.fillRect(x, cy - 1, 18, 3, INK);
  display.fillTriangle(x + 22, cy, x + 14, cy - 7, x + 14, cy + 7, INK);
}

// Petite flèche « → » (pour les directions du tableau), y = ligne de base du texte
void drawArrowS(int x, int y) {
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
  u8g2.setFont(font);
  int wNum = u8g2.getUTF8Width(num.c_str());
  drawDigits(x - 2, base, num.c_str(), font);
  if (!ok || !*u) return wNum;
  text(x + wNum + 10, base, u, unit);
  int tw = wNum + 10 + textWidth(u, unit);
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
    directionLine(x, y + 74, w, e, F_R18);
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
  if (roomy) directionLine(cx, y + 66, cw, e, F_R14);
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

// Légende : [pastille] texte [⚠ si la ligne est perturbée]
void tileLabel(const Tile& t, int x, int y, int w, const String& s, const char* code = nullptr, const char* mode = nullptr, bool warn = false) {
  int dx = 0;
  if (code) dx = badge(x, y + t.label - (t.r > 12 ? 6 : 5), t.r, code, mode) + 10;
  bool inv = code ? transitHead(x, x + dx, y + t.label, w, s.c_str(), t.fLabel) : false;  // V13 : le nom de la station en titre
  int end = line(x + dx, y + t.label, w - dx - (warn ? WARN_W : 0), s, t.fLabel);
  transitHeadEnd(inv);
  if (warn) warnMark(end + 8, y + t.label, t.fLabel == F_B14 ? 14 : 18);
}

// Valeur : « 6 » + « min » (ou « 9° », « 10 » + « vélos ») ; renvoie la largeur
int tileValue(const Tile& t, int x, int y, const String& v, const char* unit) {
  const uint8_t* f = t.fValue;
  String num = v;
  const char* cv = v.c_str();
  size_t L = strlen(cv);
  bool deg = L >= 2 && (uint8_t)cv[L - 2] == 0xC2 && (uint8_t)cv[L - 1] == 0xB0;
  if (deg && f == u8g2_font_logisoso92_tn) popUtf8(num);  // « ° » dessiné à la main (police à chiffres seuls)
  else deg = false;
  if (f == u8g2_font_logisoso92_tn) {
    for (size_t i = 0; i < num.length(); i++) if (!strchr("0123456789:-. ", num[i])) { f = u8g2_font_logisoso58_tf; num = v; deg = false; break; }
  }
  const uint8_t* f0 = f;
  f = shrinkDigits(deg ? v : num, f, unit, t.fUnit);
  if (f != f0 && deg) { num = v; deg = false; }  // case trop étroite : « 9° » écrit tel quel, plus petit
  u8g2.setFont(f);
  int wv = u8g2.getUTF8Width(num.c_str());
  drawDigits(x - 2, y + t.value, num.c_str(), f);
  if (deg) {
    for (int k = 0; k < 5; k++) display.drawCircle(x + wv + 18, y + t.value - 78, 13 - k, INK);
    wv += 36;
  }
  if (!unit || !*unit) return wv;
  text(x + wv + 10, y + t.value, unit, t.fUnit);
  return wv + 10 + textWidth(unit, t.fUnit);
}

// Détail : sous la valeur, ou à droite de la valeur dans une case large (rangée basse)
void tileDetail(const Tile& t, Fmt f, int x, int y, int w, int h, const String& s, int k = 0) {
  if (!s.length()) return;
  if (f == F_WIDE && k == 0) { line(x + w / 2, y + t.value, w / 2, s, F_R18, true); return; }
  int by = y + t.detail + k * t.step;
  if (by > y + h) return;
  line(x, by, w, s, t.fDetail);
}

// Un arrêt dans une case
void tileStop(Fmt f, int x, int y, int w, int h, JsonObject e, bool withThen) {
  Tile t = tileOf(f, h);
  bool ok = entryOkE(e);
  tileLabel(t, x, y, w, String((const char*)(e["station"] | "")), e["line"]["code"] | "?", e["line"]["mode"] | "metro", entryWarn(e));
  int vw = tileValue(t, x, y, minNum(e), minUnit(e));
  int mw = liveMarkW(e);  // 10.0 : « direct / prévu » après « min », s'il tient dans la case
  if (mw && f != F_WIDE && vw + 10 + mw <= w) liveMark(x + vw + 10, y + t.value, e);
  String cap = !ok ? String("Aucun départ") : (leaveShown(e) ? leaveTextE(e) : thenText(e));
  tileDetail(t, f, x, y, w, h, cap);
  if (!ok) return;
  int k = 1;
  if ((withThen || gCaseStyle == 2) && f != F_WIDE && leaveShown(e)) { String th = thenText(e); if (th.length()) tileDetail(t, f, x, y, w, h, th, k++); }
  if (f != F_WIDE) tileDetail(t, f, x, y, w, h, walkText(e), k);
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
  if (f == F_LARGE) { drawTransit(entries, x, y, w, h); return; }
  if (f == F_SMALL) { tileStop(f, x, y, w, h, entries[0], false); return; }
  if (f == F_WIDE) {  // côte à côte
    int k = n < 2 ? n : 2, cw = (w - GAP) / k;
    for (int i = 0; i < k; i++) tileStop(k == 1 ? F_WIDE : F_SMALL, x + i * (cw + GAP), y, cw, h, entries[i], false);
    return;
  }
  // haute : un arrêt en colonne, ou les arrêts l'un sous l'autre
  int k = n < 3 ? n : 3;
  if (k == 1) { if (h >= 300) drawStopColumn(entries[0], x, y, w, h, x > PX ? 50 : 0); else tileStop(F_TALL, x, y, w, h, entries[0], true); return; }
  int sh = h / k;
  for (int i = 0; i < k; i++) tileStop(sh >= 136 ? F_TALL : F_SMALL, x, y + i * sh, w, sh, entries[i], false);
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
  if (f == F_TALL && h >= 300) { drawStopColumn(d, x, y, w, h, x > PX ? 50 : 0); return; }
  tileStop(f, x, y, w, h, d, true);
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
int rowStep() { return gBigText ? 38 : 30; }  // pas des listes (texte « Grand » : plus d'air)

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

// Grands chiffres posés sur une ligne de base (avec « ° » : police complète 42 / 58 px)
int bigNum(int x, int base, const String& s, const uint8_t* f) {
  text(x - 2, base, s.c_str(), f);
  return textWidth(s.c_str(), f);
}

// ---------------------------------------------------------------- Heure
void drawClockW(JsonObject d, Fmt f, int x, int y, int w, int h, bool right) {
  String t = d["time"] | "";
  String city = d["city"] | "";
  String date = String((const char*)(d["date"] | ""));
  bool showDate = d["show_date"] | false;
  bool away = city.length() && city != "Paris";
  if (f == F_STRIP) {
    String label = away ? city : (showDate ? date : String(""));
    int base = stripBase(y, h);
    if (right) {  // colonne de droite : aligné à droite
      text(x + w, base, t.c_str(), F_B24, true);
      if (label.length()) line(x, base, w - textWidth(t.c_str(), F_B24) - 14, label, F_R18, true);
      return;
    }
    text(x, base, t.c_str(), F_B24);
    int tw = textWidth(t.c_str(), F_B24) + 14;
    if (label.length()) line(x + tw, base, w - tw, label, F_R18);
    return;
  }
  bool narrow = w < 300;
  if (h < TALL_H) {  // petite case : l'heure en grand, la ville (ou la date) en en-tête
    cardHead(x, y, w, h, 'h', away ? city : (showDate ? date : String("Heure")));
    const char* u = "";
    const uint8_t* fn = shrinkDigits(t, u8g2_font_logisoso42_tf, u, F_B18);
    bigNum(x, y + 72, t, fn);
    if (away && showDate && !narrow) line(x + w / 2, y + 72, w / 2, date, F_R18, true);
    return;
  }
  bool wide = w >= 450;
  int top = cardHead(x, y, w, h, 'h', away ? city : String("Heure"), narrow || wide ? String("") : date);
  const char* u = "";
  const uint8_t* fn = shrinkDigits(t, (h >= 200 && !narrow) ? u8g2_font_logisoso92_tn : u8g2_font_logisoso58_tf, u, F_B18);
  int cap = fn == u8g2_font_logisoso92_tn ? 92 : (fn == u8g2_font_logisoso58_tf ? 58 : 42);
  int base = top + 16 + cap;
  bigNum(x, base, t, fn);
  if (narrow && base + 30 <= y + h) line(x, base + 30, w, date, F_R14);
  if (wide) {  // « Mardi » / « 3 novembre », alignés à droite, à hauteur des chiffres
    String dl = String((const char*)(d["date_long"] | ""));
    if (dl.length()) date = dl;
    int sp = date.indexOf(' ');
    String day = sp > 0 ? date.substring(0, sp) : date, rest = sp > 0 ? date.substring(sp + 1) : String("");
    String Day = upperFr(day.substring(0, 1)) + day.substring(1);
    line(x + w / 2, base - cap / 2, w / 2, Day, F_B24, true);
    line(x + w / 2, base - cap / 2 + 32, w / 2, rest, F_R18, true);
  }
}

// ---------------------------------------------------------------- Météo
String wxTemp(JsonVariant v) { return String((int)v) + "°"; }

void drawWeatherW(JsonObject d, Fmt f, int x, int y, int w, int h, bool right) {
  JsonObject wx = d["weather"];
  String precip = String((const char*)(d["precip"] | ""));  // « Pluie vers 17h »
  if (f == F_STRIP) {
    int base = stripBase(y, h);
    int pw = precip.length() ? textWidth(precip.c_str(), F_R18) + 24 : 0;
    int tw = weatherItems(d, 6, right ? x + pw : x, base, w - pw, right, F_B24, F_R18);
    if (pw && tw) {
      if (right) text(x + w - tw - 24, base, precip.c_str(), F_R18, true);
      else text(x + tw + 24, base, precip.c_str(), F_R18);
    }
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300, wide = w >= 450;
  bool here = d["here"] | false;
  String city = d["city"] | "";
  String mode = d["mode"] | "now";
  int top = cardHead(x, y, w, h, 's', here ? String("Météo") : city, here && tall && !narrow ? city : String(""));
  if (wx.isNull()) { cardEmpty(x, y, w, h, top, "Météo indisponible"); return; }
  JsonObject dd = wx["day"];
  String range = dd.isNull() ? String("") : wxTemp(dd["min"]) + " / " + wxTemp(dd["max"]);
  String temp = wxTemp(wx["temperature"]);
  if (!tall) {  // l'icône et la température ; à droite la journée (ou les prochaines heures)
    iconWeather(wx["icon"] | "sun", x, y + 36);
    bigNum(x + 40, y + 72, temp, u8g2_font_logisoso42_tf);
    if (narrow) return;
    if (mode == "hourly" && wide) { weatherItems(d, 4, x + w / 2, y + 72, w / 2, true, F_B18, F_R14); return; }
    if (range.length()) line(x + w / 2, y + 50, w / 2, range, F_R18, true);
    if (precip.length()) line(x + w / 2, y + 72, w / 2, precip, F_R14, true);
    return;
  }
  // case haute : la température en grand, la journée à côté, puis les prochaines heures
  int heroB;
  if (narrow) {
    heroB = top + 56;
    iconWeather(wx["icon"] | "sun", x, heroB - 36);
    bigNum(x + 40, heroB, temp, u8g2_font_logisoso42_tf);
    if (range.length()) { heroB += 28; line(x, heroB, w, range, F_R18); }
    if (precip.length() && heroB + 22 <= y + h) { heroB += 22; line(x, heroB, w, precip, F_R14); }
  } else {
    heroB = top + 72;
    iconWeather(wx["icon"] | "sun", x, top + 14, 2);
    bigNum(x + 72, heroB, temp, u8g2_font_logisoso58_tf);
    if (range.length()) line(x + w / 2, top + 36, w / 2, range, F_R18, true);
    if (precip.length()) line(x + w / 2, top + 62, w / 2, precip, F_R14, true);
  }
  JsonArray hours = (mode == "halves" ? wx["halves"] : wx["hourly"]).as<JsonArray>();
  int skip = mode == "halves" ? 0 : 1;  // l'heure en cours est déjà en grand
  int n = (int)hours.size() - skip;
  if (n <= 0) return;
  if (wide) {  // une rangée de colonnes : l'heure, l'icône, la température
    int by = heroB + 32;
    if (by + 60 > y + h + 4) return;
    int cols = w / 80;
    if (cols > n) cols = n;
    if (cols > 8) cols = 8;
    int cw = w / cols;
    for (int i = 0; i < cols; i++) {
      JsonObject it = hours[i + skip];
      int cx = x + i * cw + cw / 2;
      String lb = mode == "halves" ? String(i == 0 ? "Matin" : "Ap.-midi") : String((const char*)(it["label"] | ""));
      centerText(cx, by, lb, F_R14);
      iconWeather(it["icon"] | "sun", cx - 15, by + 6);
      centerText(cx, by + 60, wxTemp(it["temperature"]), F_B18);
    }
    return;
  }
  int b = heroB + (narrow ? 38 : 44);  // une ligne par heure : « 10h  ☁  9° »
  int lc = textWidth(mode == "halves" ? "Ap.-midi" : "00h", F_R18) + 10;  // colonne de l'heure
  for (int i = 0; i < n && b <= y + h; i++, b += (gBigText ? 38 : 34)) {
    JsonObject it = hours[i + skip];
    String lb = mode == "halves" ? String(i == 0 ? "Matin" : "Ap.-midi") : String((const char*)(it["label"] | ""));
    line(x, b, lc, lb, F_R18);
    iconWeather(it["icon"] | "sun", x + (narrow ? lc : w / 2 - 15), b - 24);
    text(x + w, b, wxTemp(it["temperature"]).c_str(), F_B18, true);
  }
}

// ---------------------------------------------------------------- Info trafic
String alertText(JsonObject a) {  // la version courte du serveur, sinon le texte complet
  const char* s = a["short"] | "";
  return String(*s ? s : (const char*)(a["text"] | ""));
}
void drawAlertsW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  JsonArray items = d["items"];
  int n = items.size();
  auto head = [&](JsonObject a) {
    String s = String(a["kind"] == "travaux" ? "Travaux" : "Perturbation");
    JsonArray labels = a["line_labels"].as<JsonArray>();
    if (labels.size()) s += String(" · ") + (const char*)labels[0];
    return s;
  };
  if (f == F_STRIP) {
    int base = stripBase(y, h);
    if (!n) return;  // trafic normal : rien à dire
    display.fillTriangle(x + 11, base - 21, x, base, x + 22, base, INK);
    display.fillRect(x + 10, base - 14, 2, 8, PAPER);
    display.fillRect(x + 10, base - 4, 2, 2, PAPER);
    line(x + 32, base, w - 32, head(items[0]) + " · " + alertText(items[0]), F_B18);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'a', "Info trafic", tall && n ? String(n) + " en cours" : String(""));
  if (!n) {
    line(x, tall ? top + 34 : y + 50, w, "Trafic normal", F_B18);
    if (tall) line(x, top + 60, w, "sur vos lignes", F_R14);
    return;
  }
  if (!tall) {
    line(x, y + 50, w, head(items[0]), F_B18);
    line(x, y + 74, w, alertText(items[0]), F_R14);
    return;
  }
  int b = top + 30;
  const uint8_t* ft = narrow ? F_R14 : F_R18;
  int lh = narrow ? 22 : 26;
  for (int i = 0; i < n && b <= y + h; i++) {
    line(x, b, w, head(items[i]), F_B18);
    int lines = (y + h - b) / lh;
    if (lines > 3) lines = 3;
    if (lines <= 0) break;
    b = drawWrapped(x, b + lh, w, lh, lines, alertText(items[i]), ft) + 12;
  }
}

// ---------------------------------------------------------------- Vélib'
void drawVelibW(JsonObject st, Fmt f, int x, int y, int w, int h) {
  if (st.isNull()) { line(x, y + 30, w, "Vélib' : choisissez une station", F_R14); return; }
  int mech = st["mechanical"] | 0, eb = st["ebike"] | 0, docks = st["docks"] | 0, n = mech + eb;
  if (f == F_STRIP) {
    int base = stripBase(y, h);
    String v = String(n) + (n > 1 ? " vélos" : " vélo");
    text(x, base, v.c_str(), F_B24);
    int vw = textWidth(v.c_str(), F_B24) + 14;
    line(x + vw, base, w - vw, String("dont ") + eb + " élec.", F_R18);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'v', "Vélib'", tall && !narrow ? String((const char*)(st["name"] | "")) : String(""));
  if (!(st["ok"] | true)) { cardEmpty(x, y, w, h, top, "Station fermée"); return; }
  const char* unit = n > 1 ? "vélos" : "vélo";
  if (!tall) {
    const uint8_t* fn = shrinkDigits(String(n), u8g2_font_logisoso42_tf, unit, F_B18);
    int vw = bigNum(x, y + 72, String(n), fn);
    if (*unit) text(x + vw + 10, y + 72, unit, F_B18);
    if (!narrow) line(x + w / 2, y + 72, w / 2, String("dont ") + eb + " élec.", F_R18, true);
    return;
  }
  const uint8_t* fn = shrinkDigits(String(n), u8g2_font_logisoso58_tf, unit, F_B18);
  int vw = bigNum(x, top + 72, String(n), fn);
  if (*unit) text(x + vw + 10, top + 72, unit, F_B18);
  int b = top + 72 + 40;
  const char* labels[3] = {narrow ? "Méca." : "Mécaniques", narrow ? "Élec." : "Électriques", narrow ? "Places" : "Places libres"};
  int vals[3] = {mech, eb, docks};
  for (int i = 0; i < 3 && b <= y + h; i++, b += rowStep()) {
    line(x, b, w - 50, labels[i], narrow ? F_R14 : F_R18);
    text(x + w, b, String(vals[i]).c_str(), F_B18, true);
  }
}

// ---------------------------------------------------------------- Agenda : une liste, jour par jour
String agendaWhen(JsonObject e) {
  String t = e["time"] | "", dd = e["day"] | "";
  if (!t.length()) return dd.length() ? dd : String("Aujourd'hui");
  return dd.length() ? dd + " " + t : t;
}

void drawAgendaW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  JsonArray ev = d["events"];
  if (f == F_STRIP) {
    if (!ev.size()) return;  // rien de prévu : rien à dire
    JsonObject e = ev[0];
    String when = agendaWhen(e);
    int ww = textWidth(when.c_str(), F_B24) + 14;
    text(x, stripBase(y, h), when.c_str(), F_B24);
    line(x + ww, stripBase(y, h), w - ww, String((const char*)(e["title"] | "")), F_R18);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'c', "Agenda", tall && !narrow ? String((const char*)(d["today"] | "")) : String(""));
  if (!ev.size()) { cardEmpty(x, y, w, h, top, "Rien de prévu"); return; }
  if (!tall) {  // le prochain rendez-vous, puis le suivant en petit
    JsonObject e = ev[0];
    String when = agendaWhen(e), title = e["title"] | "";
    if (narrow) { line(x, y + 50, w, when, F_B24); line(x, y + 74, w, title, F_R14); return; }
    int ww = textWidth(when.c_str(), F_B24) + 12;
    if (ww > w / 2) ww = w / 2;
    line(x, y + 50, ww - 12, when, F_B24);
    line(x + ww, y + 50, w - ww, title, F_R18);
    if (ev.size() > 1) { JsonObject e1 = ev[1]; line(x, y + 76, w, agendaWhen(e1) + "  ·  " + (const char*)(e1["title"] | ""), F_R14); }
    return;
  }
  int b = top + rowStep();
  int colT = textWidth("00:00", F_B18) + 14;
  String cur = "";
  bool started = false;
  for (JsonObject e : ev) {
    String dd = e["day"] | "";
    if (!started && dd.length()) { line(x, b, w, "Rien aujourd'hui", F_R14); b += 26; }
    started = true;
    if (dd != cur) {  // nouvelle journée : « DEMAIN », « VEN. 6 » (seulement s'il reste la place d'un rendez-vous)
      b += 4;
      if (b + 26 + (narrow ? 22 : 0) > y + h) break;
      line(x, b, w, upperFr(dd), F_B14);
      b += 26;
      cur = dd;
    }
    String t = e["time"] | "", title = e["title"] | "";
    if (narrow) {
      if (b + 22 > y + h) break;
      line(x, b, w, t.length() ? t : String("Journée"), F_B18);
      line(x, b + 22, w, title, F_R14);
      b += 50;
    } else {
      if (b > y + h) break;
      if (t.length()) line(x, b, colT - 8, t, F_B18);
      else display.fillCircle(x + 5, b - 7, 4, INK);  // toute la journée
      line(x + (t.length() ? colT : 20), b, w - (t.length() ? colT : 20), title, F_R18);
      b += rowStep();
    }
  }
}

// ---------------------------------------------------------------- Anniversaires : le jour J en grand, puis la liste
String bdayWhen(JsonObject b) {
  static const char* MO[12] = {"janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."};
  int days = b["days"] | 0, m = b["month"] | 1;
  if (days == 0) return "aujourd'hui";
  if (days == 1) return "demain";
  if (days < 7) return String("dans ") + days + " j";
  return String((int)(b["day"] | 1)) + " " + MO[(m < 1 || m > 12) ? 0 : m - 1];
}

void drawBirthdayW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  JsonArray nx = d["next"];
  if (f == F_STRIP) {
    if (!nx.size()) return;
    JsonObject b = nx[0];
    int age = b["age"] | 0, days = b["days"] | 0;
    String s = days == 0 ? String("Anniversaire de ") + (const char*)(b["name"] | "") : String((const char*)(b["name"] | "")) + " · " + bdayWhen(b);
    if (age) s += String(" · ") + age + " ans";
    line(x, stripBase(y, h), w, s, F_B24);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'b', "Anniversaires");
  if (!nx.size()) { cardEmpty(x, y, w, h, top, "Aucun à venir"); return; }
  JsonObject b0 = nx[0];
  int age0 = b0["age"] | 0, days0 = b0["days"] | 0;
  if (!tall) {
    String name = b0["name"] | "";
    String when = bdayWhen(b0);
    String age = age0 ? String(age0) + " ans" : String("");
    if (narrow) { line(x, y + 50, w, name, F_B24); line(x, y + 74, w, age.length() ? when + " · " + age : when, F_R14); return; }
    int ww = textWidth(when.c_str(), F_R18);
    if (ww > w / 2) ww = w / 2;
    line(x, y + 50, w - ww - 14, name, F_B24);
    line(x + w - ww, y + 50, ww, when, F_R18, true);
    String sub = age;
    if (nx.size() > 1) { JsonObject b1 = nx[1]; sub += String(sub.length() ? "   ·   " : "") + "Puis " + (const char*)(b1["name"] | "") + ", " + bdayWhen(b1); }
    line(x, y + 76, w, sub, F_R14);
    return;
  }
  int b = top + rowStep();
  size_t i = 0;
  if (days0 == 0) {  // le jour J : le prénom en grand
    line(x, top + 40, w, String((const char*)(b0["name"] | "")), F_B24);
    line(x, top + 68, w, age0 ? String(age0) + " ans aujourd'hui" : String("C'est aujourd'hui !"), narrow ? F_R14 : F_R18);
    b = top + 108;
    i = 1;
  }
  for (; i < nx.size(); i++) {
    JsonObject o = nx[i];
    String name = o["name"] | "", when = bdayWhen(o);
    int age = o["age"] | 0;
    if (narrow) {
      if (b + 22 > y + h) break;
      line(x, b, w, name, F_B18);
      line(x, b + 22, w, when + (age ? String(" · ") + age + " ans" : String("")), F_R14);
      b += 50;
    } else {
      if (b > y + h) break;
      int ww = textWidth(when.c_str(), F_R18);
      int nw = w - ww - 14;
      line(x, b, nw, name, F_B18);
      int used = textWidth(name.c_str(), F_B18);
      String a = age ? String(age) + " ans" : String("");
      if (age && used + 10 + textWidth(a.c_str(), F_R14) <= nw) text(x + used + 10, b, a.c_str(), F_R14);
      text(x + w, b, when.c_str(), F_R18, true);
      b += rowStep();
    }
  }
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


// ---------------------------------------------------------------- Compte à rebours : « Vacances » dans 12 jours
void drawCountdownW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  String title = d["title"] | "Compte à rebours";
  String date = d["date"] | "";
  JsonVariant dv = d["days"];
  int days = dv | 0;
  if (f == F_STRIP) {
    if (dv.isNull()) return;
    String s = days == 0 ? title + " : aujourd'hui !" : (days > 0 ? title + (days == 1 ? " demain" : String(" dans ") + days + " jours") : title + " : passé");
    line(x, stripBase(y, h), w, s, F_B24);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'g', title, narrow ? String("") : date);
  if (dv.isNull()) { cardEmpty(x, y, w, h, top, "Choisissez une date"); return; }
  if (days <= 0) {
    line(x, tall ? top + 44 : y + 52, w, days == 0 ? "C'est aujourd'hui !" : "C'est passé", F_B24);
    if (tall && date.length()) line(x, top + 74, w, date, F_R18);
    return;
  }
  const char* unit = days > 1 ? "jours" : "jour";
  String n = String(days);
  int base = tall ? top + 16 + (h >= 200 && !narrow ? 92 : 58) : y + 72;
  const uint8_t* fn = shrinkDigits(n, tall ? (h >= 200 && !narrow ? u8g2_font_logisoso92_tn : u8g2_font_logisoso58_tf) : u8g2_font_logisoso42_tf, unit, F_B24);
  int vw = bigNum(x, base, n, fn);
  if (*unit) text(x + vw + 10, base, unit, tall ? F_B24 : F_B18);
  if (tall && narrow && date.length() && base + 30 <= y + h) line(x, base + 30, w, date, F_R14);
  if (tall && !narrow && days >= 7 && base + 36 <= y + h) {  // « soit 1 semaine et 5 jours »
    int wk = days / 7, dd = days % 7;
    String s = String("soit ") + wk + (wk > 1 ? " semaines" : " semaine") + (dd ? String(" et ") + dd + (dd > 1 ? " jours" : " jour") : String(""));
    line(x, base + 36, w, s, F_R18);
  }
}

// ---------------------------------------------------------------- Cases « liste » préparées par le serveur
// Pensée du jour, qualité de l'air, jours fériés et vacances, choses à faire : un en-tête, puis un paragraphe,
// ou une valeur en mots (« Bon ») avec son détail, puis des lignes (gauche · droite, case à cocher pour « À faire »).
void checkBox(int x, int base, bool done) {
  display.drawRect(x, base - 15, 16, 16, INK);
  if (done) {
    display.drawLine(x + 3, base - 7, x + 6, base - 3, INK);
    display.drawLine(x + 6, base - 3, x + 13, base - 12, INK);
    display.drawLine(x + 4, base - 7, x + 7, base - 3, INK);
  }
}
void drawListW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  if (f == F_STRIP) { line(x, stripBase(y, h), w, String((const char*)(d["strip"] | "")), F_B24); return; }
  bool tall = h >= TALL_H, narrow = w < 300;
  const char* gs = d["g"] | "c";
  int top = cardHead(x, y, w, h, gs[0], String((const char*)(d["label"] | "")), narrow ? String("") : String((const char*)(d["right"] | "")));
  String para = d["para"] | "", hero = d["hero"] | "", heroSub = d["heroSub"] | "";
  JsonArray rows = d["rows"];
  if (!para.length() && !hero.length() && rows.size() == 0) { cardEmpty(x, y, w, h, top, d["empty"] | "Rien pour le moment"); return; }
  if (para.length()) {  // un texte qui court sur plusieurs lignes
    const uint8_t* font = narrow ? F_R14 : (tall ? F_B24 : F_B18);
    int lh = narrow ? 22 : (tall ? 36 : 27), first = tall ? top + (narrow ? 30 : 38) : y + 50;
    int maxLines = (y + h - first) / lh + 1;
    // un mot plus large que la case (case étroite) : coupé avec un trait d'union
    String fit = "", word = "";
    for (size_t i = 0; i <= para.length(); i++) {
      char ch = i < para.length() ? para[i] : ' ';
      if (ch != ' ') { word += ch; continue; }
      while (word.length() > 5 && textWidth(word.c_str(), font) > w) {
        size_t k = word.length() - 3;  // au moins 3 lettres passent à la ligne
        while (k > 2 && textWidth((word.substring(0, k) + "-").c_str(), font) > w) k--;
        while (k > 2 && (word[k] & 0xC0) == 0x80) k--;  // pas au milieu d'une lettre accentuée
        fit += word.substring(0, k) + "- ";
        word = word.substring(k);
      }
      fit += word + " ";
      word = "";
    }
    fit.trim();
    drawWrapped(x, first, w, lh, maxLines < 1 ? 1 : maxLines, fit, font);
    return;
  }
  int b;
  if (hero.length()) {
    if (!tall) {
      line(x, y + 50, w, hero, F_B24);
      if (heroSub.length()) line(x, y + 74, w, heroSub, F_R14);
      return;
    }
    line(x, top + 40, w, hero, F_B24);
    b = top + 40;
    if (heroSub.length()) { line(x, top + 68, w, heroSub, narrow ? F_R14 : F_R18); b = top + 68; }
    b += rowStep() + 6;
  } else b = tall ? top + rowStep() + 4 : y + 50;
  const uint8_t* fr = narrow || !tall ? F_R14 : F_R18;
  for (JsonObject r : rows) {
    if (b > y + h) break;
    // 6.0 : un mail ou un message tient sur deux lignes (nom, puis texte) ; s'il n'en reste qu'une, on s'arrête là
    if (tall && String((const char*)(r["s"] | "")).length() && b + 24 > y + h) break;
    int lx = x;
    if (!r["c"].isNull()) { checkBox(x, b, (int)r["c"] == 1); lx += 26; }
    String rt = r["r"] | "";
    int rw = rt.length() ? textWidth(rt.c_str(), fr) : 0;
    if (rw > (w - (lx - x)) / 2) rw = (w - (lx - x)) / 2;
    const uint8_t* fl = (int)(r["c"] | 0) == 1 ? F_R14 : (tall ? F_B18 : F_B14);
    int room = w - (lx - x) - (rw ? rw + 12 : 0);
    String lt = String((const char*)(r["l"] | ""));
    line(lx, b, room, lt, fl);
    if (rw) line(x + w - rw, b, rw, rt, fr, true);  // la date à droite, sur la ligne du nom (pas sur celle de l'objet)
    String sub = r["s"] | "";  // mails : l'objet, sous l'expéditeur (case haute) ou à sa suite
    if (sub.length() && tall) {
      b += 24;
      if (b <= y + h) line(lx, b, w - (lx - x), sub, F_R14);
      b += 4;
    } else if (sub.length()) {
      int used = textWidth(lt.c_str(), fl) + 12;
      if (used < room - 40) line(lx + used, b, room - used, sub, fr);
    }
    if ((int)(r["c"] | 0) == 1) display.fillRect(lx, b - 6, textWidth((const char*)(r["l"] | ""), F_R14) < w - (lx - x) ? textWidth((const char*)(r["l"] | ""), F_R14) : w - (lx - x), 1, INK);
    b += tall ? rowStep() : 24;
  }
}

// Texte centré sur cx, sans sortir de [x0, x1]
void centerIn(int cx, int base, const String& s, const uint8_t* font, int x0, int x1) {
  int tw = textWidth(s.c_str(), font);
  int tx = cx - tw / 2;
  if (tx < x0) tx = x0;
  if (tx + tw > x1) tx = x1 - tw;
  text(tx, base, s.c_str(), font);
}

// ---------------------------------------------------------------- Mois : le calendrier, aujourd'hui en rond plein
void drawMonthW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  int today = d["today"] | 1, first = d["first_weekday"] | 0, n = d["days"] | 30;
  JsonArray marks = d["marks"], bds = d["birthdays"];
  auto marked = [&](int day) {
    for (JsonVariant v : marks) if ((int)v == day) return true;
    for (JsonVariant v : bds) if ((int)v == day) return true;
    return false;
  };
  static const char* L[7] = {"L", "M", "M", "J", "V", "S", "D"};
  String label = d["label"] | "";
  if (f == F_STRIP) { line(x, stripBase(y, h), w, label, F_B24); return; }
  bool tall = h >= TALL_H;
  int top = cardHead(x, y, w, h, 'c', label);
  int cw = w / 7;
  // 10.0 : la grille ne grandit pas avec la taille du texte (page Police) : chaque texte garde la taille choisie
  // s'il tient dans sa place, sinon il reprend sa taille d'origine
  const uint8_t* fd = cw >= 40 ? fitOrBase(F_R18, F0_R18, "28", cw - 4, 22) : fitOrBase(F_R14, F0_R14, "28", cw - 4, 18);
  if (!tall) {  // petite case : la semaine en cours
    int col = (first + today - 1) % 7, start = today - col;
    int base = y + 66;
    const uint8_t* fl = fitOrBase(F_R14, F0_R14, "M", cw - 2, 16);
    const uint8_t* fn = fitOrBase(F_B18, F0_B18, "28", cw - 4, 20);
    for (int i = 0; i < 7; i++) {
      int day = start + i, cx = x + i * cw + cw / 2;
      centerIn(cx, y + 40, L[i], fl, x, x + w);
      if (day < 1 || day > n) continue;
      if (day == today) { display.fillCircle(cx, base - 7, 14, INK); u8g2.setForegroundColor(PAPER); u8g2.setBackgroundColor(INK); }
      centerIn(cx, base, String(day), fn, x, x + w);
      if (day == today) { u8g2.setForegroundColor(INK); u8g2.setBackgroundColor(PAPER); }
      else if (marked(day)) display.fillCircle(cx, base + 6, 2, INK);
    }
    return;
  }
  int rows = (first + n + 6) / 7;
  int lettersB = top + 22;
  int rh = (y + h - lettersB - 6) / rows;
  if (rh > 40) rh = 40;
  if (cw >= 40) fd = fitOrBase(F_R18, F0_R18, "28", cw - 4, rh - 6);
  else fd = fitOrBase(F_R14, F0_R14, "28", cw - 4, rh - 4);
  const uint8_t* fh = fitOrBase(F_B14, F0_B14, "M", cw - 2, rh - 4);
  for (int i = 0; i < 7; i++) centerIn(x + i * cw + cw / 2, lettersB, L[i], fh, x, x + w);
  for (int day = 1; day <= n; day++) {
    int pos = first + day - 1, r = pos / 7, c = pos % 7;
    int cx = x + c * cw + cw / 2, base = lettersB + (r + 1) * rh;
    if (day == today) {
      int rad = (rh < cw ? rh : cw) / 2 - 1;
      if (rad > 16) rad = 16;
      display.fillCircle(cx, base - 7, rad, INK);
      u8g2.setForegroundColor(PAPER);
      u8g2.setBackgroundColor(INK);
      centerIn(cx, base, String(day), fd, x, x + w);
      u8g2.setForegroundColor(INK);
      u8g2.setBackgroundColor(PAPER);
    } else {
      centerIn(cx, base, String(day), fd, x, x + w);
      if (marked(day)) display.fillCircle(cx, base + 5, 2, INK);
    }
  }
}

// ---------------------------------------------------------------- Ciel : lever et coucher du soleil, durée du jour, lune
void drawMoon(int cx, int cy, int r, int phase);  // clock_alarm.h
void drawSkyW(JsonObject d, Fmt f, int x, int y, int w, int h) {
  JsonObject sun = d["sun"], moon = d["moon"];
  String rise = sun["rise"] | "", set = sun["set"] | "";
  int delta = d["delta"] | 0;
  String len = d["day_length"] | "";
  if (f == F_STRIP) {
    if (sun.isNull()) return;
    line(x, stripBase(y, h), w, String("Soleil ") + rise + " - " + set + (len.length() ? String(" · ") + len : String("")), F_B24);
    return;
  }
  bool tall = h >= TALL_H, narrow = w < 300;
  int top = cardHead(x, y, w, h, 'm', "Ciel", tall && !narrow ? String((const char*)(moon["name"] | "")) : String(""));
  if (sun.isNull()) { cardEmpty(x, y, w, h, top, "Choisissez une adresse"); return; }
  if (!tall) {
    line(x, y + 50, w, narrow ? rise + " - " + set : String("Lever ") + rise + "   Coucher " + set, F_B18);
    if (len.length()) line(x, y + 74, w, String("Jour : ") + len, F_R14);
    return;
  }
  int base;
  if (w >= 450) {  // large : les deux heures en grand, côte à côte
    base = top + 70;
    line(x, top + 24, w / 2 - 10, "Lever", F_R14);
    bigNum(x, base, rise, u8g2_font_logisoso42_tf);
    line(x + w / 2, top + 24, w / 2 - 10, "Coucher", F_R14);
    bigNum(x + w / 2, base, set, u8g2_font_logisoso42_tf);
  } else if (narrow) {  // étroite : l'étiquette au-dessus de chaque heure
    base = top + 22;
    line(x, base, w, "Lever", F_R14);
    base += 28;
    line(x, base, w, rise, F_B24);
    base += 26;
    line(x, base, w, "Coucher", F_R14);
    base += 28;
    line(x, base, w, set, F_B24);
  } else {  // une ligne chacune
    base = top + 34;
    int lw = textWidth("Coucher ", F_R18) + 6;
    line(x, base, lw, "Lever", F_R18);
    line(x + lw, base, w - lw, rise, F_B24);
    base += 34;
    line(x, base, lw, "Coucher", F_R18);
    line(x + lw, base, w - lw, set, F_B24);
  }
  int b = base + 34;
  if (len.length() && b <= y + h) {
    String s = String("Jour : ") + len;
    if (delta) s += String(" (") + (delta > 0 ? "+" : "") + delta + " min)";
    line(x, b, w - 60, s, F_R18);
  }
  if (!moon.isNull()) {  // la phase de la lune, en haut à droite (sous le reste dans une case étroite)
    int r = narrow ? 14 : 20;
    int cx = narrow ? x + r : x + w - r, cy = narrow ? b + 14 + r : top + 10 + r;
    if (cy + r <= y + h) drawMoon(cx, cy, r, moon["index"] | 0);
  }
}

const int VG = 12;  // demi-espace vertical entre deux cases superposées
int gShiftY = 0;    // décalage vertical de tout le contenu (pied de page vide)
int gFootShift = 0; // pied de page descendu (message + perturbation au-dessus de l'heure et de la météo)

const int FRAME_X = 14, FRAME_Y = 6, FRAME_R = 14;  // cadre des cases (style « cadres »)
void drawWidgetIn(JsonObject wd, bool footer);
void drawWidget(JsonObject wd, bool footer) {
  drawWidgetIn(wd, footer);
  gTileW = 0;
  gCaseStyle = 0;
}
void drawWidgetIn(JsonObject wd, bool footer) {
  int gx = wd["x"], gy = wd["y"], gw = wd["w"], gh = wd["h"];
  int x = PX + gx * (CW + GAP), y = rowTop(gy) + gShiftY + (footer && gy == 3 ? gFootShift : 0);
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

  if (type == "transit") drawTransitW(d["entries"].as<JsonArray>(), f, x, y, w, h);
  else if (type == "next") drawNextW(d, f, x, y, w, h);
  else if (type == "clock") drawClockW(d, f, x, y, w, h, right);
  else if (type == "weather") drawWeatherW(d, f, x, y, w, h, right);
  else if (type == "alerts") drawAlertsW(d, f, x, y, w, h);
  else if (type == "velib") drawVelibW(d["station"], f, x, y, w, h);
  else if (type == "text") drawTextW(d, f, x, y, w, h);
  else if (type == "agenda") drawAgendaW(d, f, x, y, w, h);
  else if (type == "birthday") drawBirthdayW(d, f, x, y, w, h);
  else if (type == "countdown") drawCountdownW(d, f, x, y, w, h);
  else if (type == "month") drawMonthW(d, f, x, y, w, h);
  else if (type == "sky") drawSkyW(d, f, x, y, w, h);
  else if (type == "quote" || type == "air" || type == "holiday" || type == "todo" || type == "mail" || type == "chores" || type == "messages") drawListW(d, f, x, y, w, h);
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

// ---------------------------------------------------------------- 10.0 : la barre d'info, avec des priorités
// Une seule barre, au pied de l'écran. Le serveur y range ce qui compte (« info_bar ») :
//   1. une perturbation grave sur une de mes lignes : bandeau noir, texte blanc (comme avant) ;
//   2. sinon le prochain rendez-vous dans l'heure : bandeau cerclé, « 20:00 · Cours de chimie · partir à 19:41 » ;
//   3. une perturbation légère n'y va pas : c'est le petit ⚠ dans la case de la ligne (warnMark).
// Si les deux premiers comptent, ils alternent toutes les 5 min (infoBarIndex), repère « • 1/2 » à droite.
// Ancien serveur (pas d'« info_bar ») : le bandeau de perturbation tel quel (« alert_banner »).
int gBarIdx = 0, gBarCount = 0;
JsonObject infoBarItem(JsonDocument& d) {
  gBarIdx = 0;
  gBarCount = 0;
  JsonObject ib = d["info_bar"];
  if (ib.isNull()) return d["alert_banner"];
  JsonArray items = ib["items"];
  gBarCount = items.size();
  if (gBarCount <= 0) return JsonObject();
  gBarIdx = infoBarIndex((long)time(nullptr), gBarCount, ib["period"] | 300);
  return items[gBarIdx];
}
// Ce qui change le dessin de la barre d'une minute à l'autre (pour l'empreinte de l'écran) : l'info montrée, et
// « partir à » devenu « partez maintenant »
String barState(JsonDocument& d) {
  JsonObject it = infoBarItem(d);
  if (it.isNull()) return String("");
  return String(gBarIdx) + (leaveNow((long)time(nullptr), it["leave_ts"] | 0L) ? "L" : "");
}
// Le texte posé sur le trait : le message, la musique ou le mot du jour. Avec la barre d'info, le mot du jour vient
// d'elle (« band ») : il ne répète pas le rendez-vous déjà dans la barre.
String ruleTextFor(JsonDocument& d, bool* music) {
  String t = bandText(music);
  JsonObject ib = d["info_bar"];
  if (!ib.isNull() && !*music && !messageActive(time(nullptr))) t = String((const char*)(ib["band"] | ""));
  return t;
}
// « • 1/2 » au bord droit (deux infos qui alternent) ; renvoie la place prise. Couleur du texte déjà réglée.
int barMarker(int right, int base, uint16_t c) {
  if (gBarCount < 2) return 0;
  String s = String(gBarIdx + 1) + "/" + gBarCount;
  u8g2.setFont(F_B14);
  int tw = u8g2.getUTF8Width(s.c_str());
  u8g2.drawUTF8(right - tw, base, s.c_str());
  display.fillCircle(right - tw - 10, base - 5, 3, c);
  return tw + 24;
}
// Rendez-vous : bandeau blanc cerclé de 2 px, l'agenda à gauche, « 20:00 · Titre · partir à 19:41 »
void drawEventBar(int y, JsonObject ev) {
  int top = y - 16, hh = 32;
  display.drawRoundRect(PX, top, W - 2 * PX, hh, 8, INK);
  display.drawRoundRect(PX + 1, top + 1, W - 2 * PX - 2, hh - 2, 7, INK);
  int tx = PX + 14, base = y + 6;
  glyph('c', tx, top + 8);
  tx += 26;
  int right = W - PX - 14;
  right -= barMarker(right, base, INK);
  String when = String((const char*)(ev["time"] | ""));
  String leave = "";
  if (!ev["leave"].isNull())
    leave = leaveNow((long)time(nullptr), ev["leave_ts"] | 0L) ? String("partez maintenant") : String("partir à ") + (const char*)(ev["leave"] | "");
  String head = when.length() ? when + "  ·  " : String("");
  String tail = leave.length() ? String("  ·  ") + leave : String("");
  u8g2.setFont(F_B14);
  int room = right - tx - u8g2.getUTF8Width(head.c_str()) - u8g2.getUTF8Width(tail.c_str());
  String title = cutToWidth(String((const char*)(ev["title"] | "")), room > 60 ? room : 60);
  line(tx, base, right - tx, head + title + tail, F_B14);
}

// Perturbation : le trait du pied de page devient un bandeau noir pleine largeur, texte blanc.
// Message du téléphone : posé au milieu du trait, en gras, sans cadre.
// Le texte court du serveur (« Mar.–sam. 4h30–6h, trafic interrompu… ») ; sur deux lignes s'il y a la place.
void drawAlertBand(int y, JsonObject a, bool canGrow) {
  y -= 4;  // un peu d'air au-dessus du pied de page
  if (a["kind"] == "event") { drawEventBar(y, a); return; }  // 10.0 : le rendez-vous de la barre d'info
  const char* txt = a["short"] | "";
  if (!*txt) txt = a["text"] | "";
  bool works = a["kind"] == "travaux" || a["cause"] == "travaux";
  String head = String(works ? "Travaux · " : "");  // le triangle dit « perturbation »
  String s = head + txt;
  int tw = W - 2 * PX - 58 - (gBarCount > 1 ? 50 : 0);
  bool two = canGrow && textWidth(s.c_str(), F_B14) > tw;
  const uint8_t* f1 = F_B14;
  if (!two && textWidth(s.c_str(), F_B14) > tw) {  // une seule ligne : la première version qui tient en entier
    const char* tiny = a["tiny"] | "";
    String t = String(*tiny ? tiny : txt);
    String cand[5] = {s, head + t, head + t, t, t};
    const uint8_t* fs[5] = {F_R14, F_B14, F_R14, F_B14, F_R14};
    s = t; f1 = F_R14;  // à défaut : la plus courte, coupée à la fin d'un mot
    for (int i = 0; i < 5; i++)
      if (textWidth(cand[i].c_str(), fs[i]) <= tw) { s = cand[i]; f1 = fs[i]; break; }
  }
  int top = two ? y - 26 : y - 16, hh = two ? 44 : 32;
  display.fillRect(PX, top, W - 2 * PX, hh, INK);
  int tx = PX + 14, cy = top + hh / 2;
  display.fillTriangle(tx + 9, cy - 9, tx, cy + 8, tx + 18, cy + 8, PAPER);
  display.fillRect(tx + 8, cy - 3, 2, 6, INK);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  if (two) drawWrapped(tx + 30, top + 19, tw, 18, 2, s, F_B14);
  else line(tx + 30, y + 6, tw, s, f1);
  barMarker(W - PX - 14, two ? cy + 5 : y + 6, PAPER);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

void drawMessageOnRule(int y, const String& msg, bool music = false) {
  int nw = music ? 20 : 0;  // la note de musique devant le titre
  int maxW = W - 2 * PX - 120 - nw;
  u8g2.setFont(textWidth(msg.c_str(), F_B18) > maxW ? F_B14 : F_B18);
  String s = cutToWidth(msg, maxW);
  int tw = u8g2.getUTF8Width(s.c_str()) + nw;
  int x = (W - tw) / 2;
  display.fillRect(x - 16, y - 14, tw + 32, 28, PAPER);  // coupe le trait
  if (music) noteGlyph(x, y + 8, INK);
  u8g2.drawUTF8(x + nw, y + 9, s.c_str());
}

// Bas des styles Tableau, Londres et Gare : la perturbation en bandeau noir tout en bas, le message posé sur un trait
// juste au-dessus. Hauteur à réserver sous le contenu :
int bandsReserve(bool alert, bool msg) { return (alert ? 44 : 0) + (msg ? 38 : 0); }
void drawBands(JsonObject a, bool alert, const String& msg, bool music) {
  const int bottom = H - 14;
  if (alert) drawAlertBand(bottom - 12, a, false);                      // bandeau de 32 px qui finit en « bottom »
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

void drawWidgets(JsonDocument& d) {
  // texte posé sur le trait : le message du téléphone, sinon la musique, sinon le mot du jour (anniversaire, rendez-vous)
  bool music;
  String ruleText = ruleTextFor(d, &music);
  bool msg = ruleText.length() > 0;
  JsonObject a = infoBarItem(d);  // 10.0 : l'info du moment (perturbation grave ou rendez-vous), sinon l'ancien bandeau
  bool alert = !a.isNull();
  // 4.0 : la perturbation ET le message — le message au-dessus, le bandeau noir de la perturbation en dessous
  JsonArray ws = d["widgets"];
  // Pied de page (heure, météo… sous un trait) quand la dernière rangée ne contient que des bandeaux
  bool strip = false, other = false;
  for (JsonObject wd : ws) {
    int y = wd["y"], h = wd["h"];
    if (y == 3 && h == 1) strip = true;
    else if (y + h > 3) other = true;
  }
  bool footer = strip && !other && !gCardsFrame;  // en cadres : toutes les rangées pareilles, pas de pied de page
  bool both = msg && alert;
  int reserve = footer ? (both ? 48 : 0) : (msg || alert ? BANNER_H : 0) + (both ? 44 : 0);
  gridH = H - 2 * PY - reserve;
  gFootShift = footer && both ? 48 : 0;
  const float FOOT[4] = {0.28, 0.28, 0.29, 0.15}, EVEN[4] = {0.25, 0.25, 0.25, 0.25};
  for (int i = 0; i < 4; i++) ROW_F[i] = footer ? FOOT[i] : EVEN[i];
  // pied de page vide (seulement « Info trafic » et tout va bien) : pas de trait seul, le contenu se centre en hauteur
  bool footEmpty = footer;
  for (JsonObject wd : ws)
    if ((int)wd["y"] == 3 && !(String((const char*)(wd["type"] | "")) == "alerts" && wd["data"]["items"].size() == 0)) footEmpty = false;
  gShiftY = footEmpty && !alert ? rowsH(3, 1) / 2 : 0;
  for (JsonObject wd : ws) drawWidget(wd, footer);
  if (gCardsMode == 7) drawFilets(ws, footer);
  gShiftY = 0;
  int ruleY = footer ? rowTop(3) + 1 + gFootShift : H - PY - BANNER_H / 2 + 6;
  if (alert) drawAlertBand(ruleY, a, !footer && !both);
  else if (((footer && !footEmpty) || msg) && gCardsMode != 6) display.fillRect(PX, ruleY, W - 2 * PX, 2, INK);  // 10.0 : « espace seul », sans trait
  if (msg && alert) {  // le message sur son propre trait, au-dessus du bandeau
    int my = footer ? rowTop(3) + 16 : ruleY - 44;
    display.fillRect(PX, my, W - 2 * PX, 2, INK);
    drawMessageOnRule(my, ruleText, music);
  } else if (msg) drawMessageOnRule(ruleY, ruleText, music);
  gFootShift = 0;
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

// Tableau des départs (gares suisses, métro de Tokyo) : 1 à 4 transports, la mise en page suit le nombre.
// 1 : tout l'écran (minutes en très grand, passages suivants dessous) ; 2 : deux grandes rangées ;
// 3 ou 4 : une rangée par ligne, la destination en grand, les minutes puis l'heure à droite.
String destOf(JsonObject e) {
  return e["direction"].isNull() ? String((const char*)(e["station"] | "")) : String((const char*)(e["direction"] | ""));
}
String subOf(JsonObject e, bool ok) {
  String sub = String((const char*)(e["station"] | ""));
  if (ok && !e["leave"].isNull()) sub += String("  ·  ") + leaveTextE(e);
  return sub;
}
String thenOf(JsonObject e, int n) {
  JsonArray f = e["following"];
  String s = "";
  for (int i = 0; i < (int)f.size() && i < n; i++) { if (i) s += "  ·  "; s += f[i].as<const char*>(); }
  return s.length() ? String("Puis ") + s : s;
}
// Message et perturbation en bas des styles Tableau, Londres et Gare (comme sur l'écran épuré)
int boardBands(JsonDocument& d) {
  if (gBoard == 1 || gBoard == 2) return 0;  // Tableau et Londres : des tableaux fixes, sans bandeau ni message
  bool music;
  String msg = ruleTextFor(d, &music);
  JsonObject a = infoBarItem(d);
  drawBands(a, !a.isNull(), msg, music);
  return bandsReserve(!a.isNull(), msg.length() > 0);
}

void drawBoard(JsonDocument& d) {
  JsonArray es = boardEntries(d);
  int n = es.size() < 4 ? es.size() : 4;
  int reserve = boardBands(d);
  text(PX, PY + 22, "Prochains départs", F_B18);
  String clk = boardClock(d), tmp = boardTemp(d);
  String head = clk + (tmp.length() ? String("   ") + tmp : String(""));
  text(W - PX, PY + 22, head.c_str(), F_B18, true);
  display.fillRect(PX, PY + 36, W - 2 * PX, 3, INK);
  if (!n) { line(PX, PY + 110, W - 2 * PX, "Aucun transport choisi", F_R18); return; }
  int top = PY + 39, avail = H - PY - top - (reserve ? reserve - 16 : 0);
  if (n == 1) {  // un seul transport : il prend tout l'écran
    JsonObject e = es[0];
    bool ok = entryOkE(e);
    int bw = badge(PX, top + 50, 26, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 18;
    line(PX + bw, top + 60, W - 2 * PX - bw, destOf(e), F_B24);
    line(PX, top + 104, W - 2 * PX, subOf(e, ok), F_R18);
    display.fillRect(PX, top + 124, W - 2 * PX, 1, INK);
    String num = minNum(e);
    text(PX, top + 262, num.c_str(), u8g2_font_logisoso92_tn);
    if (*minUnit(e)) text(PX + textWidth(num.c_str(), u8g2_font_logisoso92_tn) + 10, top + 262, "min", F_B24);
    if (ok && !e["time"].isNull()) {
      text(W - PX, top + 196, "Départ", F_R18, true);
      text(W - PX, top + 262, e["time"] | "", u8g2_font_logisoso58_tf, true);
    }
    String then = thenOf(e, 3);
    if (then.length() && top + 336 <= H - 14 - reserve) line(PX, top + 330, W - 2 * PX, then, F_R24);
    return;
  }
  if (n == 2) {  // deux grandes rangées
    int rh = avail / 2;
    // V13 (Malo : « l'écran ne prend pas toute la place ») : le bloc de chaque rangée (≈ 120 px) centré dans sa hauteur
    int off = rh > 150 ? (rh - 120) / 2 - 22 : 0;
    for (int i = 0; i < 2; i++) {
      JsonObject e = es[i];
      bool ok = entryOkE(e);
      int y = top + i * rh + off;
      const int RIGHT = 230;
      int bw = badge(PX, y + 44, 22, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 16;
      int tw = W - 2 * PX - bw - RIGHT;
      line(PX + bw, y + 53, tw, destOf(e), F_B24);
      line(PX, y + 92, W - 2 * PX - RIGHT, subOf(e, ok), F_R18);
      String then = thenOf(e, 3);
      if (then.length()) line(PX, y + 132, W - 2 * PX - RIGHT, then, F_R18);
      String num = minNum(e);
      int unitW = *minUnit(e) ? textWidth("min", F_B24) + 8 : 0;
      text(W - PX - unitW, y + 100, num.c_str(), u8g2_font_logisoso58_tf, true);
      if (*minUnit(e)) text(W - PX, y + 100, "min", F_B24, true);
      if (ok && !e["time"].isNull()) text(W - PX, y + 136, (String("à ") + (const char*)(e["time"] | "")).c_str(), F_R18, true);
      if (i == 0) display.fillRect(PX, top + rh - 1, W - 2 * PX, 1, INK);
    }
    return;
  }
  int rh = avail / n;
  for (int i = 0; i < n; i++) {
    JsonObject e = es[i];
    int y = top + i * rh, cy = y + rh / 2;
    bool ok = entryOkE(e);
    int bw = badge(PX, cy - 14, 20, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 16;
    const int TIME_W = 92, MIN_W = 150;
    int tw = W - 2 * PX - bw - TIME_W - MIN_W;
    line(PX + bw, cy - 4, tw, destOf(e), F_B24);
    line(PX + bw, cy + 24, tw, subOf(e, ok), F_R14);
    String num = minNum(e);
    int unitW = *minUnit(e) ? textWidth("min", F_B18) + 6 : 0;
    text(W - PX - TIME_W - unitW - 6, cy + 18, num.c_str(), u8g2_font_logisoso42_tf, true);
    if (*minUnit(e)) text(W - PX - TIME_W - 6, cy + 18, "min", F_B18, true);
    if (ok && !e["time"].isNull()) text(W - PX, cy + 18, e["time"] | "", F_R18, true);
    if (i < n - 1) display.fillRect(PX, y + rh - 1, W - 2 * PX, 1, INK);
  }
}

// Matrice de points (métro de Londres) : chasse fixe, « M1  Nation      5 min » puis l'heure au centre.
// 1 à 4 transports ; fond noir (comme à Londres) ou blanc.
void drawLondon(JsonDocument& d) {
  bool dark = !(d["london_light"] | false);
  setColors(dark);
  display.fillScreen(PAPER);
  JsonArray es = boardEntries(d);
  int n = es.size() < 4 ? es.size() : 4;
  const uint8_t* f = u8g2_font_inb24_mf;
  int reserve = boardBands(d);
  int lh = n >= 4 ? (reserve > 50 ? 54 : 62) : 64;
  int top = (n <= 2 ? 130 : (n == 3 ? 98 : 84)) - reserve / 3;
  if (!n) line(PX, top, W - 2 * PX, "Aucun transport choisi", f);
  for (int i = 0; i < n; i++) {
    JsonObject e = es[i];
    bool ok = entryOkE(e);
    int y = top + i * lh;
    // « M1 », « RER A », « Bus 69 », « T3a » puis la destination, les minutes à droite
    String mode = String((const char*)(e["line"]["mode"] | "metro"));
    String code = String((const char*)(e["line"]["code"] | ""));
    String tag = mode == "rer" ? "RER " + code : (mode == "train" ? "Train " + code : (mode == "bus" ? "Bus " + code : (mode == "tram" ? code : "M" + code)));
    tag += "  ";
    text(PX, y, tag.c_str(), f);
    int nx = PX + textWidth(tag.c_str(), f);
    String right = ok ? (int(e["minutes"]) == 0 ? String("À quai") : minWithUnit(e)) : String("--");
    int rw = textWidth(right.c_str(), f);
    line(nx, y, W - 2 * PX - (nx - PX) - rw - 24, destOf(e), f);
    text(W - PX, y, right.c_str(), f, true);
  }
  String clk = boardClock(d);
  if (clk.length()) centerText(W / 2, H - 70 - reserve, clk, u8g2_font_inb42_mn);
}

// Gare : le tableau des départs d'une grande gare (TGV, TER, Intercités…), comme sur les quais.
// Heure, train, destination, voie, état (« à l'heure », « +10 », « Supprimé »).
void drawGare(JsonDocument& d) {
  JsonObject g = d["gare"];
  bool dk = INK == GxEPD_WHITE;  // fond noir choisi : l'en-tête s'inverse aussi
  // V11 (D17) : l'onglet choisi dans l'appli — départs, ou arrivées (la gare d'origine à la place de la destination)
  bool arr = String((const char*)(g["board"] | "departs")) == "arrivees";
  const char* head = arr ? "Arrivées" : "Départs";
  display.fillRect(0, 0, W, 66, INK);
  setColors(!dk);
  text(PX, 44, head, F_B24);
  int hx = PX + textWidth(head, F_B24) + 16;
  String clk = boardClock(d);
  int cw = clk.length() ? textWidth(clk.c_str(), F_B24) : 0;
  const int CLK_R = W - PX - 56;  // la batterie se dessine dans le coin
  String gname = String((const char*)(g["name"] | "Choisissez une gare")) + ((g["demo"] | false) ? " · démo" : "");
  line(hx, 43, CLK_R - hx - cw - 20, gname, F_R18);
  if (clk.length()) text(CLK_R, 44, clk.c_str(), F_B24, true);
  setColors(dk);
  JsonArray rows = g["rows"];
  // V12 (B4) : plus de bande d'alerte sur l'écran Gare (le message choisi reste) ; 6 trains, rangées plus hautes
  bool music;
  String msg = ruleTextFor(d, &music);
  drawBands(JsonObject(), false, msg, music);
  int reserve = bandsReserve(false, msg.length() > 0);
  if (rows.isNull() || rows.size() == 0) {
    line(PX, 160, W - 2 * PX, g.isNull() ? String("Choisissez une gare dans l'appli (Transport › Style)") : String(arr ? "Aucune arrivée pour le moment" : "Aucun départ pour le moment"), F_R18);
    return;
  }
  // V13 (09/12, Malo) : les colonnes se calent sur ce qu'elles contiennent et sur la taille du texte choisie — avant,
  // des places fixes faisaient chevaucher le nom du train et son numéro (petit texte agrandi), et le hall touchait
  // l'état. Les rangées se partagent toute la hauteur de l'écran.
  int nAll = rows.size() < 6 ? rows.size() : 6;
  auto capOf = [](const uint8_t* f) { u8g2.setFont(f); return (int)u8g2.getFontAscent(); };
  auto stOf = [](JsonObject r) {
    int dl = r["delay"] | 0;
    return (r["cancelled"] | false) ? String("Supprimé") : (dl > 0 ? String("+") + dl + " min" : String("À l'heure"));
  };
  int stW = textWidth("À l'heure", F_R14), voieW = 40, trainW = textWidth("Train", F_R14);
  for (int i = 0; i < nAll; i++) {
    JsonObject r = rows[i];
    String st = stOf(r);
    bool pill = (r["cancelled"] | false) || (r["delay"] | 0) > 0;
    int w = pill ? textWidth(st.c_str(), F_B14) + 14 : textWidth(st.c_str(), F_R14);
    if (w > stW) stW = w;
    String pl = String((const char*)(r["platform"] | "")), hn = String((const char*)(r["hint"] | ""));
    if (pl.length()) w = textWidth(pl.c_str(), F_B18) + 16;
    else if (hn.length() && hn != "—") w = textWidth(hn.c_str(), F_R14) + 16;
    else w = 40;
    if (w > voieW) voieW = w;
    w = textWidth((const char*)(r["type"] | ""), F_B14);
    int w2 = textWidth((const char*)(r["number"] | ""), F_R14);
    if (w2 > w) w = w2;
    if (w > trainW) trainW = w;
  }
  if (trainW > 170) trainW = 170;
  const int X_TRAIN = PX + textWidth("00:00", F_B24) + 14, X_DEST = X_TRAIN + trainW + 16, X_VOIE = W - PX - stW - 18 - voieW;
  int area = H - 12 - reserve - 104;
  int cs = capOf(F_B14), gap = cs * 45 / 100 < 5 ? 5 : cs * 45 / 100;
  int minRow = 2 * cs + gap + 14 < 52 ? 52 : 2 * cs + gap + 14;  // les deux lignes du train tiennent toujours
  int n = area / minRow;
  if (n > nAll) n = nAll;
  if (n < 1) n = 1;
  int H_ROW = area / n;
  if (H_ROW > 96) H_ROW = 96;  // toute la hauteur (au plus 96 px quand il y a peu de trains)
  text(PX, 92, "Heure", F_R14);
  text(X_TRAIN, 92, "Train", F_R14);
  text(X_DEST, 92, arr ? "Provenance" : "Destination", F_R14);
  text(X_VOIE, 92, "Voie", F_R14);
  text(W - PX, 92, "État", F_R14, true);
  int cB24 = capOf(F_B24), cB18 = capOf(F_B18), cR18 = capOf(F_R18), cR14 = capOf(F_R14);
  for (int i = 0; i < n; i++) {
    JsonObject r = rows[i];
    int y = 104 + i * H_ROW, mid = y + H_ROW / 2, base = mid + cB24 / 2;
    bool cancelled = r["cancelled"] | false;
    text(PX, base, r["time"] | "", F_B24);
    int b1 = mid - (2 * cs + gap) / 2 + cs;
    line(X_TRAIN, b1, trainW, String((const char*)(r["type"] | "")), F_B14);
    line(X_TRAIN, b1 + cs + gap, trainW, String((const char*)(r["number"] | "")), F_R14);
    line(X_DEST, base, X_VOIE - X_DEST - 14, String((const char*)(r["dest"] | "")), F_B24);
    // V11 (C05) : voie pas encore affichée → « ? » en pointillés ; V13 : avant la voie, le hall (« Hall 1 ») ; un RER
    // ou un Transilien (jamais de voie dans la source) : un simple « — », sans case
    String voie = String((const char*)(r["platform"] | ""));
    String hint = String((const char*)(r["hint"] | ""));
    bool known = voie.length() > 0;
    int bh = cB18 + 14 < 32 ? 32 : cB18 + 14, by = mid - bh / 2;
    if (!known && hint == "—") {
      centerText(X_VOIE + 20, mid + cR18 / 2, hint, F_R18);
    } else {
      bool hall = !known && hint.length() > 0;
      if (!known) voie = hall ? hint : String("?");
      const uint8_t* vf = known ? F_B18 : (hall ? F_R14 : F_R18);
      int vw = textWidth(voie.c_str(), vf) + 16;
      if (vw < 40) vw = 40;
      if (known) display.drawRoundRect(X_VOIE, by, vw, bh, 5, INK);
      else {
        for (int k = 0; k < vw; k += 6) {  // pointillés
          display.drawFastHLine(X_VOIE + k, by, 3, INK);
          display.drawFastHLine(X_VOIE + k, by + bh - 1, 3, INK);
        }
        for (int k = 0; k < bh; k += 6) { display.drawFastVLine(X_VOIE, by + k, 3, INK); display.drawFastVLine(X_VOIE + vw - 1, by + k, 3, INK); }
      }
      centerText(X_VOIE + vw / 2, mid + (known ? cB18 : hall ? cR14 : cR18) / 2, voie, vf);
    }
    String st = stOf(r);
    if (cancelled || (r["delay"] | 0) > 0) {
      int sw = textWidth(st.c_str(), F_B14) + 14, ph = cs + 12;
      display.fillRoundRect(W - PX - sw, mid - ph / 2, sw, ph, ph / 2, INK);
      setColors(!dk);
      text(W - PX - 7, mid + cs / 2, st.c_str(), F_B14, true);
      setColors(dk);
    } else text(W - PX, mid + cR14 / 2, st.c_str(), F_R14, true);
    if (i < n - 1) display.fillRect(PX, y + H_ROW, W - 2 * PX, 1, INK);
  }
}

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
