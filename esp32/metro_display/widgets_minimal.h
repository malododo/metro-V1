// ------------------------------------------------------------------ widgets — design minimaliste
// Même système que l'aperçu de l'app : en-tête (station), lignes larges, pied de page discret.
// Règles de design : 4 tailles de texte seulement, aucun trait entre les blocs (juste de l'espace),
// un seul trait fin au-dessus du pied de page, pastille de ligne ronde (métro), carrée (RER) ou allongée (bus).
// Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.

const int PX = 36, PY = 28, GAP = 28, BANNER_H = 46;
void drawBigTime(int hour, int minute, int cx, int y, int dw, int dh, int t);  // clock_alarm.h
void centerText(int cx, int y, const String& s, const uint8_t* font);
float ROW_F[4] = {0.25, 0.25, 0.25, 0.25};  // fixé par drawWidgets() selon la disposition
int gridH = H - 2 * PY;

int rowTop(int y) { float t = 0; for (int i = 0; i < y; i++) t += ROW_F[i]; return PY + (int)(t * gridH); }
int rowsH(int y, int h) { float t = 0; for (int i = y; i < y + h; i++) t += ROW_F[i]; return (int)(t * gridH); }
const int COL_W = (W - 2 * PX - GAP) / 2;

void popUtf8(String& s) {
  int i = s.length() - 1;
  while (i > 0 && (((uint8_t)s[i]) & 0xC0) == 0x80) i--;
  s.remove(i);
}

// Texte sur une ligne, tronqué proprement, aligné à gauche ou à droite dans [x, x+w]
void line(int x, int y, int w, String s, const uint8_t* font, bool right = false) {
  u8g2.setFont(font);
  bool cut = false;
  while (s.length() > 1 && u8g2.getUTF8Width((s + (cut ? "..." : "")).c_str()) > w) { popUtf8(s); cut = true; }
  if (cut) s += "...";
  int tx = right ? x + w - u8g2.getUTF8Width(s.c_str()) : x;
  u8g2.drawUTF8(tx, y, s.c_str());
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

// Pastille de ligne : ronde (métro), carré arrondi (RER), rectangle arrondi plus large (bus).
// Renvoie sa largeur, pour placer le texte à côté.
int badgeWidth(int r, const char* code, const char* mode) {
  u8g2.setFont(r > 20 ? u8g2_font_helvB18_tf : u8g2_font_helvB14_tf);
  int bw = 2 * r;
  if (String(mode ? mode : "metro") == "bus" && u8g2.getUTF8Width(code) + 22 > bw) bw = u8g2.getUTF8Width(code) + 22;
  return bw;
}

int badge(int x, int cy, int r, const char* code, const char* mode = "metro") {
  String m = mode ? mode : "metro";
  u8g2.setFont(r > 20 ? u8g2_font_helvB18_tf : u8g2_font_helvB14_tf);
  int tw = u8g2.getUTF8Width(code);
  int bw = badgeWidth(r, code, mode);
  if (m == "metro") display.fillCircle(x + r, cy, r, INK);
  else display.fillRoundRect(x, cy - r, bw, 2 * r, m == "rer" ? 7 : r / 2 + 2, INK);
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
  return m == "rer" ? "RER" : (m == "bus" ? "bus" : "métro");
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

String weatherText(JsonObject d, int maxItems, bool withIcons, int x, int baseline, bool right, int w) {
  // Dessine la météo sur une ligne ; renvoie "" (dessin direct)
  JsonObject wx = d["weather"];
  if (wx.isNull()) return "";  // pas de météo (réseau, réglage) : on n'affiche rien plutôt qu'un tiret
  String mode = d["mode"] | "now";
  struct Item { String label; const char* icon; String t; };
  Item items[6]; int n = 0;
  if (mode == "day") items[n++] = {"", wx["day"]["icon"], String((int)wx["day"]["min"]) + "° / " + String((int)wx["day"]["max"]) + "°"};
  else if (mode == "halves") for (JsonObject h : wx["halves"].as<JsonArray>()) { if (n < 2) { items[n] = {n == 0 ? "Matin" : "Ap.-midi", h["icon"], String((int)h["temperature"]) + "°"}; n++; } }
  else if (mode == "hourly") for (JsonObject h : wx["hourly"].as<JsonArray>()) { if (n < maxItems) { items[n] = {String((const char*)h["label"]), h["icon"], String((int)h["temperature"]) + "°"}; n++; } }
  else items[n++] = {"", wx["icon"], String((int)wx["temperature"]) + "°"};
  // largeur totale pour l'alignement à droite
  int total = 0;
  for (int i = 0; i < n; i++) total += (items[i].label.length() ? textWidth(items[i].label.c_str(), u8g2_font_helvR14_tf) + 8 : 0) + 34 + textWidth(items[i].t.c_str(), u8g2_font_helvB18_tf) + 24;
  int cx = right ? x + w - total + 24 : x;
  for (int i = 0; i < n; i++) {
    if (items[i].label.length()) { text(cx, baseline, items[i].label.c_str(), u8g2_font_helvR14_tf); cx += textWidth(items[i].label.c_str(), u8g2_font_helvR14_tf) + 8; }
    iconWeather(items[i].icon, cx, baseline - 24);
    cx += 34;
    text(cx, baseline, items[i].t.c_str(), u8g2_font_helvB18_tf);
    cx += textWidth(items[i].t.c_str(), u8g2_font_helvB18_tf) + 24;
  }
  return "";
}

// Tableau des transports : une ligne par arrêt (pastille, station, direction ; minutes à droite).
// Pas de traits de séparation : l'espace suffit.
// Ligne de direction : « → La Défense » ou « Les deux directions »
void directionLine(int x, int y, int w, JsonObject e, const uint8_t* font) {
  if (e["direction"].isNull()) { line(x, y, w, "Les deux directions", font); return; }
  drawArrowS(x, y);
  line(x + 22, y, w - 22, String((const char*)(e["direction"] | "")), font);
}

// Minutes en très grand + « min », alignées à gauche ; renvoie la largeur occupée
int bigMinutes(int x, int base, JsonObject e, const uint8_t* font, const uint8_t* unit) {
  bool ok = String((const char*)(e["state"] | "ok")) == "ok" && !e["minutes"].isNull();
  String num = ok ? String((int)e["minutes"]) : String("-");
  u8g2.setFont(font);
  int wNum = u8g2.getUTF8Width(num.c_str());
  u8g2.drawUTF8(x - 3, base, num.c_str());
  if (ok) text(x + wNum + 10, base, "min", unit);
  return wNum;
}

String followingText(JsonObject e) {
  JsonArray f = e["following"];
  if (!f.size()) return String((const char*)(e["time"] | ""));
  return String((const char*)(e["time"] | "")) + "  ·  puis " + joinTimes(f, ", ");
}

// 1 transport : une seule information, en très grand. Ligne et direction discrètes en haut.
void drawTransitOne(JsonObject e, int x, int y, int w, int h) {
  int r = 20;
  int bw = badge(x, y + r, r, e["line"]["code"] | "?", e["line"]["mode"] | "metro");
  line(x + bw + 14, y + r + 8, w - bw - 14, String((const char*)(e["station"] | "")), u8g2_font_helvB18_tf);
  directionLine(x + bw + 14, y + r + 40, w - bw - 14, e, u8g2_font_helvR14_tf);
  int base = y + h - 92;
  bigMinutes(x, base, e, u8g2_font_logisoso92_tn, u8g2_font_helvB24_tf);
  bool ok = !e["minutes"].isNull();
  if (!ok) { line(x, base + 50, w, "Aucun départ pour le moment", u8g2_font_helvR18_tf); return; }
  if (!e["leave"].isNull()) text(x + w, base - 40, leaveText(e["leave"]).c_str(), u8g2_font_helvB24_tf, true);
  line(x + w / 2, base, w / 2, followingText(e), u8g2_font_helvR18_tf, true);
}

// 2 transports : deux colonnes, rien d'autre
void drawTransitTwo(JsonArray entries, int x, int y, int w, int h) {
  int cw = (w - 2 * GAP) / 2;
  int i = 0;
  for (JsonObject e : entries) {
    if (i >= 2) break;
    int cx = x + i * (cw + 2 * GAP);
    i++;
    int r = 17;
    int bw = badge(cx, y + r, r, e["line"]["code"] | "?", e["line"]["mode"] | "metro");
    line(cx + bw + 12, y + r + 7, cw - bw - 12, String((const char*)(e["station"] | "")), u8g2_font_helvB18_tf);
    bool roomy = h >= 300;  // case basse (moitié d'écran) : l'essentiel seulement
    if (roomy) directionLine(cx, y + 2 * r + 34, cw, e, u8g2_font_helvR14_tf);
    int base = roomy ? y + h - 96 : y + h - 40;
    bigMinutes(cx, base, e, roomy ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf, u8g2_font_helvB18_tf);
    if (e["minutes"].isNull()) { line(cx, base + 30, cw, "Aucun départ", u8g2_font_helvR14_tf); continue; }
    if (!e["leave"].isNull()) line(cx, base + (roomy ? 44 : 30), cw, leaveText(e["leave"]), roomy ? u8g2_font_helvB18_tf : u8g2_font_helvR14_tf);
    if (roomy) line(cx, base + 78, cw, followingText(e), u8g2_font_helvR14_tf);
  }
}

void drawTransit(JsonArray entries, int x, int y, int w, int h) {
  int n = entries.size();
  if (n == 0) { line(x, y + h / 2, w, "Aucun transport choisi", u8g2_font_helvR18_tf); return; }
  if (n == 1) { drawTransitOne(entries[0], x, y, w, h); return; }
  if (n == 2) { drawTransitTwo(entries, x, y, w, h); return; }
  int rows = n < 3 ? n : 3;
  int rh = h / rows;
  if (rh > 150) rh = 150;
  int top = y + (h - rh * rows) / 2;
  bool roomy = rh >= 140;
  const uint8_t* bigFont = roomy ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf;
  const uint8_t* titleFont = roomy ? u8g2_font_helvB24_tf : u8g2_font_helvB18_tf;
  int r = roomy ? 26 : 22;
  const int RIGHT_W = 200;  // largeur réservée aux minutes
  int colW = 2 * r;         // la colonne de texte démarre au même endroit sur toutes les lignes
  int k = 0;
  for (JsonObject e : entries) {
    if (k++ >= rows) break;
    int bw0 = badgeWidth(r, e["line"]["code"] | "?", e["line"]["mode"] | "metro");
    if (bw0 > colW) colW = bw0;
  }
  int i = 0;
  for (JsonObject e : entries) {
    if (i >= rows) break;
    int cy = top + i * rh + rh / 2;
    i++;
    const char* mode = e["line"]["mode"] | "metro";
    badge(x, cy, r, e["line"]["code"] | "?", mode);
    int tx = x + colW + 18;
    int leftW = w - RIGHT_W - (colW + 18);

    line(tx, cy - 4, leftW, String((const char*)(e["station"] | "")), titleFont);
    if (e["direction"].isNull()) {
      line(tx, cy + 26, leftW, "Les deux directions", u8g2_font_helvR14_tf);
    } else {
      drawArrowS(tx, cy + 26);
      line(tx + 22, cy + 26, leftW - 22, String((const char*)(e["direction"] | "")), u8g2_font_helvR14_tf);
    }

    bool ok = String((const char*)(e["state"] | "ok")) == "ok" && !e["minutes"].isNull();
    String num = ok ? String((int)e["minutes"]) : String("-");
    u8g2.setFont(bigFont);
    int wNum = u8g2.getUTF8Width(num.c_str());
    u8g2.setFont(u8g2_font_helvR14_tf);
    int wMin = ok ? u8g2.getUTF8Width("min") + 8 : 0;
    int right = x + w;
    int base = cy + (roomy ? 22 : 16);
    text(right - wMin - wNum, base, num.c_str(), bigFont);
    if (ok) text(right, base, "min", u8g2_font_helvR14_tf, true);

    String cap;
    if (!ok) cap = "Aucun départ";
    else if (!e["leave"].isNull()) cap = leaveText(e["leave"]);
    else cap = String((const char*)(e["time"] | ""));
    line(right - RIGHT_W, base + 30, RIGHT_W, cap, u8g2_font_helvR14_tf, true);
  }
}

// ------------------------------------------------------------------ widgets qui s'adaptent à leur case
// Cinq formats selon la case : bandeau (une ligne), petit (1 colonne, 1 rangée), large (2 colonnes, 1 rangée),
// haut (1 colonne, 2+ rangées) et grand (2 colonnes, 2+ rangées). Peu de texte : l'essentiel, en grand.
enum Fmt : uint8_t { F_STRIP, F_SMALL, F_WIDE, F_TALL, F_LARGE };

Fmt fmtOf(int gw, int h) {
  if (h < 90) return F_STRIP;
  if (h < 150) return gw == 2 ? F_WIDE : F_SMALL;
  return gw == 2 ? F_LARGE : F_TALL;
}

bool entryOk(JsonVariant minutes, const char* state = "ok") { return !minutes.isNull() && String(state) == "ok"; }

// Un arrêt dans une case : pastille + nom en haut, minutes en grand en bas, une info discrète à droite
void drawStopBox(int x, int y, int w, int h, const char* code, const char* mode, const String& title, JsonVariant minutes,
                 const String& caption, bool ok) {
  int r = h >= 150 ? 18 : 15;
  if (h < 200) {  // case moyenne : nom et minutes groupés, centrés en hauteur (pas collés au bas)
    int blk = 2 * r + (h >= 150 ? 84 : 64);
    if (h > blk) { y += (h - blk) / 2; h = blk; }
  }
  int bw = badge(x, y + r, r, code, mode);
  line(x + bw + 10, y + r + 6, w - bw - 10, title, h >= 150 ? u8g2_font_helvB18_tf : u8g2_font_helvB14_tf);
  const uint8_t* big = h >= 200 ? u8g2_font_logisoso92_tn : (h >= 150 ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf);
  int base = h >= 200 ? y + h / 2 + 52 : y + h - 8;  // grande case : les minutes au milieu, pas tout en bas
  String num = ok ? String((int)minutes) : String("-");
  u8g2.setFont(big);
  int wn = u8g2.getUTF8Width(num.c_str());
  u8g2.drawUTF8(x - 2, base, num.c_str());
  if (ok) text(x + wn + 8, base, "min", h >= 150 ? u8g2_font_helvB18_tf : u8g2_font_helvB14_tf);
  if (caption.length()) {
    if (h >= 200) line(x, base + 32, w, caption, u8g2_font_helvR14_tf);
    else line(x + wn + 60, base, w - wn - 60, caption, u8g2_font_helvR14_tf, true);
  }
}

String entryCaption(JsonObject e) {
  if (!entryOk(e["minutes"], e["state"] | "ok")) return "Aucun départ";
  if (!e["leave"].isNull()) return leaveText(e["leave"]);
  return String((const char*)(e["time"] | ""));
}

void drawTransitFmt(JsonArray entries, Fmt f, int x, int y, int w, int h) {
  int n = entries.size();
  if (!n) { line(x, y + h / 2 + 8, w, "Aucun transport choisi", u8g2_font_helvR14_tf); return; }
  if (f == F_LARGE) { drawTransit(entries, x, y, w, h); return; }
  if (f == F_STRIP) {  // « [1] 4 min   [A] 9 min »
    int cx = x, base = y + h - 8;
    for (JsonObject e : entries) {
      if (cx > x + w - 120) break;
      cx += badge(cx, base - 10, 13, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 10;
      String t = entryOk(e["minutes"], e["state"] | "ok") ? String((int)e["minutes"]) + " min" : String("-");
      text(cx, base, t.c_str(), u8g2_font_helvB18_tf);
      cx += textWidth(t.c_str(), u8g2_font_helvB18_tf) + 34;
    }
    return;
  }
  int k = f == F_SMALL ? 1 : (n < 3 ? n : 3);
  for (int i = 0; i < k; i++) {
    JsonObject e = entries[i];
    int bx = x, by = y, bw = w, bh = h;
    if (f == F_WIDE) { bw = (w - GAP) / k; bx = x + i * (bw + GAP); }
    if (f == F_TALL) { bh = h / k; by = y + i * bh; if (i < k - 1) bh -= 14; }
    drawStopBox(bx, by, bw, bh, e["line"]["code"] | "?", e["line"]["mode"] | "metro", String((const char*)(e["station"] | "")),
                e["minutes"], entryCaption(e), entryOk(e["minutes"], e["state"] | "ok"));
  }
}

// « 10:56 » en grand, au format de la case (chiffres « sept segments » de l'horloge pour les grandes cases)
void drawClockFmt(JsonObject d, Fmt f, int x, int y, int w, int h) {
  String t = d["time"] | "";
  String city = d["city"] | "";
  String sub = city == "Paris" ? String("") : city;
  if (d["show_date"] | false) sub += (sub.length() ? " · " : "") + String((const char*)(d["date"] | ""));
  if (f == F_STRIP) { line(x, y + h - 8, w, t + (sub.length() ? "  " + sub : ""), u8g2_font_helvB18_tf); return; }
  if (f == F_LARGE) {
    const char* tc = t.c_str();
    const char* colon = strchr(tc, ':');
    int hh = atoi(tc), mm = colon ? atoi(colon + 1) : 0;
    int dh = h - (sub.length() ? 70 : 30);
    if (dh > 200) dh = 200;
    int top = y + (h - dh - (sub.length() ? 50 : 0)) / 2;
    drawBigTime(hh, mm, x + w / 2, top, dh / 2, dh, dh / 13 + 2);
    if (sub.length()) centerText(x + w / 2, top + dh + 46, sub, u8g2_font_helvR18_tf);
    return;
  }
  const uint8_t* big = f == F_TALL || f == F_WIDE ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf;
  int base = y + h / 2 + (f == F_SMALL ? 14 : 26);
  if (f == F_WIDE) {
    text(x, base, t.c_str(), big);
    if (sub.length()) line(x + w / 2, base, w / 2, sub, u8g2_font_helvR18_tf, true);
    return;
  }
  text(x, base, t.c_str(), big);
  if (sub.length()) line(x, base + 32, w, sub, u8g2_font_helvR14_tf);
}

void drawWeatherFmt(JsonObject d, Fmt f, int x, int y, int w, int h, bool right) {
  JsonObject wx = d["weather"];
  if (f == F_STRIP) { weatherText(d, w > 400 ? 6 : 3, true, x, y + h - 8, right, w); return; }
  if (wx.isNull()) return;
  String temp = String((int)wx["temperature"]) + "°";
  const uint8_t* big = f == F_SMALL ? u8g2_font_logisoso42_tf : u8g2_font_logisoso58_tf;
  int base = f == F_SMALL || f == F_WIDE ? y + h / 2 + 18 : (f == F_TALL ? y + h / 2 + 10 : y + 90);  // haute case : centrée
  iconWeather(wx["icon"] | "sun", x, base - (f == F_SMALL ? 34 : 46));
  text(x + 50, base, temp.c_str(), big);
  String mode = d["mode"] | "now";
  if (mode == "now" && f == F_SMALL) return;
  if (mode == "now") {  // le détail de la journée sous la température
    JsonObject dd = wx["day"];
    if (!dd.isNull()) {
      String t = String((int)dd["min"]) + "° / " + String((int)dd["max"]) + "°";
      if (f == F_WIDE) line(x + w / 2, base, w / 2, t, u8g2_font_helvR18_tf, true);
      else line(x, base + 40, w, t, u8g2_font_helvR18_tf);
    }
    return;
  }
  if (f == F_WIDE) weatherText(d, 3, true, x + w / 2 - 20, base, false, w / 2 + 20);
  else weatherText(d, f == F_LARGE ? 5 : 2, true, x, base + 54, false, w);
}

void drawAlertsFmt(JsonObject d, Fmt f, int x, int y, int w, int h) {
  JsonArray items = d["items"];
  bool any = items.size() > 0;
  String head = any ? String(items[0]["kind"] == "travaux" ? "Travaux" : "Perturbation") : String("Trafic normal");
  JsonArray labels = any ? items[0]["line_labels"].as<JsonArray>() : JsonArray();
  if (any && labels.size()) head += String(" · ") + (const char*)labels[0];
  if (f == F_STRIP) {
    int ty = y + h - 8;
    if (!any) { line(x, ty, w, head, u8g2_font_helvR14_tf); return; }  // tout va bien : pas de triangle d'alerte
    display.fillTriangle(x + 9, ty - 17, x, ty, x + 18, ty, INK);
    line(x + 28, ty, w - 28, head + " · " + (const char*)(items[0]["text"] | ""), u8g2_font_helvR14_tf);
    return;
  }
  line(x, y + 26, w, head, u8g2_font_helvB18_tf);
  if (!any) return;
  int lines = (h - 50) / 24;
  drawWrapped(x, y + 56, w, 24, lines < 1 ? 1 : lines, String((const char*)(items[0]["text"] | "")), u8g2_font_helvR14_tf);
}

void drawVelibFmt(JsonObject st, Fmt f, int x, int y, int w, int h) {
  if (st.isNull()) { line(x, y + h - 8, w, "Vélib' : choisissez une station", u8g2_font_helvR14_tf); return; }
  int mech = st["mechanical"] | 0, eb = st["ebike"] | 0, docks = st["docks"] | 0;
  if (f == F_STRIP) { line(x, y + h - 8, w, String("Vélib' ") + mech + " vélos · " + eb + " élec.", u8g2_font_helvB18_tf); return; }
  if (!(st["ok"] | true)) { line(x, y + h / 2 + 10, w, "Station fermée", u8g2_font_helvB24_tf); return; }
  line(x, y + 22, w, String((const char*)(st["name"] | "Vélib'")), u8g2_font_helvR14_tf);
  const uint8_t* big = f == F_SMALL ? u8g2_font_logisoso42_tf : u8g2_font_logisoso58_tf;
  int base = f == F_SMALL || f == F_WIDE ? y + h - 10 : y + h / 2 + 26;
  String n = String(mech + eb);
  text(x, base, n.c_str(), big);
  int nx = x + textWidth(n.c_str(), big) + 10;
  text(nx, base, "vélos", u8g2_font_helvB18_tf);
  String det = String(eb) + " élec. · " + docks + " places";
  if (f == F_SMALL) return;
  if (f == F_WIDE) line(x + w / 2, base, w / 2, det, u8g2_font_helvR14_tf, true);
  else line(x, base + 34, w, det, u8g2_font_helvR14_tf);
}

void drawTextFmt(JsonObject d, Fmt f, int x, int y, int w, int h) {
  String t = d["text"] | "";
  if (f == F_STRIP) { line(x, y + h - 8, w, t, u8g2_font_helvB18_tf); return; }
  const uint8_t* font = f == F_LARGE ? u8g2_font_helvB24_tf : u8g2_font_helvB18_tf;
  int lh = f == F_LARGE ? 36 : 28;
  int lines = (h - 16) / lh;
  if (lines < 1) lines = 1;
  u8g2.setFont(font);  // centré verticalement : on compte d'abord les lignes nécessaires
  int need = u8g2.getUTF8Width(t.c_str()) / (w > 40 ? w - 20 : 1) + 1;
  if (need > lines) need = lines;
  drawWrapped(x, y + (h - need * lh) / 2 + lh - 6, w, lh, lines, t, font);
}

void drawWidget(JsonObject wd) {
  int gx = wd["x"], gy = wd["y"], gw = wd["w"], gh = wd["h"];
  int x = PX + gx * (COL_W + GAP), y = rowTop(gy);
  int w = gw * COL_W + (gw - 1) * GAP, h = rowsH(gy, gh);
  if (gy > 0) { y += 10; h -= 10; }        // un peu d'air entre deux cases superposées
  if (gy + gh < 4) h -= 10;
  String type = wd["type"] | "";
  JsonObject d = wd["data"];
  Fmt f = fmtOf(gw, h);
  bool right = gx == 1 && gw == 1;

  if (type == "transit") { drawTransitFmt(d["entries"].as<JsonArray>(), f, x, y, w, h); return; }
  if (type == "clock") { drawClockFmt(d, f, x, y, w, h); return; }
  if (type == "weather") { drawWeatherFmt(d, f, x, y, w, h, right); return; }
  if (type == "alerts") { drawAlertsFmt(d, f, x, y, w, h); return; }
  if (type == "velib") { drawVelibFmt(d["station"], f, x, y, w, h); return; }
  if (type == "text") { drawTextFmt(d, f, x, y, w, h); return; }

  if (type == "next") {  // un seul arrêt
    bool ok = !d["minutes"].isNull();
    String cap = !ok ? String("Aucun départ") : (!d["leave"].isNull() ? leaveText(d["leave"]) : String((const char*)(d["time"] | "")));
    const char* code = d["line"]["code"] | "?";
    const char* mode = d["line"]["mode"] | (d["mode"] | "metro");
    if (f == F_STRIP) {
      int base = y + h - 8;
      int bw = badge(x, base - 10, 13, code, mode);
      line(x + bw + 10, base, w - bw - 10, ok ? String((int)d["minutes"]) + " min · " + cap : cap, u8g2_font_helvB18_tf);
      return;
    }
    if (f == F_LARGE) {
      int base = y + h / 2 + 46;
      int bw = badge(x, y + 20, 20, code, mode);
      line(x + bw + 14, y + 28, w - bw - 14, String("Prochain ") + modeWord(mode) + " · " + (const char*)(d["time"] | ""), u8g2_font_helvB18_tf);
      String mins = ok ? String((int)d["minutes"]) : String("-");
      u8g2.setFont(u8g2_font_logisoso92_tn);
      u8g2.drawUTF8(x - 4, base, mins.c_str());
      int wn = u8g2.getUTF8Width(mins.c_str());
      if (ok) text(x + wn + 10, base, "min", u8g2_font_helvB24_tf);
      if (!d["leave"].isNull()) text(x + w, base - 40, leaveText(d["leave"]).c_str(), u8g2_font_helvB24_tf, true);
      if (d["following"].size()) line(x + w / 2, base, w / 2, "Puis " + joinTimes(d["following"], ", "), u8g2_font_helvR18_tf, true);
      return;
    }
    drawStopBox(x, y, w, h, code, mode, String("Prochain ") + modeWord(mode), d["minutes"], cap, ok);
    return;
  }

  // anciens widgets (station, départ, suivants) : une ligne claire, au format de la case
  String s;
  if (type == "station") s = String((const char*)(d["station"] | ""));
  else if (type == "leave") s = leaveText(d["minutes"]);
  else if (type == "following") s = "Puis " + joinTimes(d["times"], " · ");
  if (type == "station" && f != F_STRIP) {
    int bw = badge(x, y + 22, 22, d["line"]["code"] | "?", d["line"]["mode"] | "metro");
    line(x + bw + 14, y + 30, w - bw - 14, s, u8g2_font_helvB24_tf);
    directionLine(x, y + 80, w, d, u8g2_font_helvR18_tf);
    return;
  }
  line(x, f == F_STRIP ? y + h - 8 : y + h / 2 + 12, w, s, f == F_STRIP ? u8g2_font_helvB18_tf : u8g2_font_helvB24_tf, right);
}

// Alerte trafic : une ligne discrète avec un petit triangle (plus de bandeau noir)
void drawAlertBanner(JsonObject a) {
  int ty = H - 18;
  display.fillTriangle(PX + 9, ty - 17, PX, ty, PX + 18, ty, INK);
  display.fillRect(PX + 8, ty - 12, 2, 7, PAPER);
  display.fillRect(PX + 8, ty - 4, 2, 2, PAPER);
  line(PX + 30, ty - 1, W - 2 * PX - 30, String(a["kind"] == "travaux" ? "Travaux · " : "Perturbation · ") + (const char*)(a["text"] | ""), u8g2_font_helvR14_tf);
}

bool messageActive(time_t now);  // défini dans clock_alarm.h

// Message envoyé depuis le téléphone : bandeau noir en bas de l'écran Transports (à la place de l'alerte trafic)
void drawMessageBanner() {
  int ty = H - 18;
  display.drawRect(PX, ty - 15, 22, 15, INK);                     // petite enveloppe
  display.drawLine(PX, ty - 15, PX + 11, ty - 7, INK);
  display.drawLine(PX + 21, ty - 15, PX + 10, ty - 7, INK);
  line(PX + 34, ty - 1, W - 2 * PX - 34, String(gMsg), u8g2_font_helvB18_tf);
}

void drawWidgets(JsonDocument& d) {
  bool msg = messageActive(time(nullptr));
  bool banner = msg || !d["alert_banner"].isNull();
  gridH = H - 2 * PY - (banner ? BANNER_H : 0);
  JsonArray ws = d["widgets"];
  // Bandeau fin en bas seulement si la dernière rangée ne contient que des bandeaux (sinon 4 rangées égales)
  bool strip = false, other = false;
  for (JsonObject wd : ws) {
    int y = wd["y"], h = wd["h"];
    if (y == 3 && h == 1) strip = true;
    else if (y + h > 3) other = true;
  }
  bool footer = strip && !other;
  const float FOOT[4] = {0.25, 0.3, 0.3, 0.15}, EVEN[4] = {0.25, 0.25, 0.25, 0.25};
  for (int i = 0; i < 4; i++) ROW_F[i] = footer ? FOOT[i] : EVEN[i];
  for (JsonObject wd : ws) drawWidget(wd);
  if (msg) drawMessageBanner();
  else if (banner) drawAlertBanner(d["alert_banner"]);
}

// Mode nuit doux : grande heure + météo de demain
void drawNight(JsonObject n) {
  display.fillScreen(PAPER);
  u8g2.setFont(u8g2_font_logisoso92_tn);
  const char* t = n["time"] | "";
  u8g2.drawUTF8((W - u8g2.getUTF8Width(t)) / 2, 230, t);
  String date = n["date"] | "";
  text((W - textWidth(date.c_str(), u8g2_font_helvR18_tf)) / 2, 280, date.c_str(), u8g2_font_helvR18_tf);
  if (!n["tomorrow"].isNull()) {
    String s = String((const char*)(n["label"] | "Demain")) + "  " + (int)n["tomorrow"]["min"] + "° / " + (int)n["tomorrow"]["max"] + "°";
    int tw = textWidth(s.c_str(), u8g2_font_helvR18_tf) + 36;
    int x = (W - tw) / 2;
    iconWeather(n["tomorrow"]["icon"], x, 306);
    text(x + 36, 330, s.c_str(), u8g2_font_helvR18_tf);
  }
  String wake = String("Reprise à ") + (const char*)(n["wake"] | "");
  text((W - textWidth(wake.c_str(), u8g2_font_helvR14_tf)) / 2, H - PY, wake.c_str(), u8g2_font_helvR14_tf);
}
