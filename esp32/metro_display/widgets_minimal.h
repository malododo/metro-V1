// ------------------------------------------------------------------ widgets — design minimaliste
// Même système que l'aperçu de l'app : en-tête (station), lignes larges, pied de page discret.
// Règles de design : 4 tailles de texte seulement, aucun trait entre les blocs (juste de l'espace),
// un seul trait fin au-dessus du pied de page, pastille de ligne ronde (métro), carrée (RER) ou allongée (bus).
// Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.

const int PX = 36, PY = 28, GAP = 28, BANNER_H = 46;
const float ROW_F[4] = {0.25, 0.3, 0.3, 0.15};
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
    directionLine(cx, y + 2 * r + 34, cw, e, u8g2_font_helvR14_tf);
    int base = y + h - 96;
    bigMinutes(cx, base, e, u8g2_font_logisoso58_tf, u8g2_font_helvB18_tf);
    if (e["minutes"].isNull()) { line(cx, base + 44, cw, "Aucun départ", u8g2_font_helvR14_tf); continue; }
    if (!e["leave"].isNull()) line(cx, base + 44, cw, leaveText(e["leave"]), u8g2_font_helvB18_tf);
    line(cx, base + 78, cw, followingText(e), u8g2_font_helvR14_tf);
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

// Vélib' : station la plus proche (ou choisie), vélos mécaniques, électriques et places libres
void drawVelib(JsonObject st, int x, int y, int w, int h, bool footer) {
  int bottom = y + h - 6;
  if (st.isNull()) { line(x, footer ? bottom : y + h / 2, w, "Vélib' indisponible", u8g2_font_helvR14_tf); return; }
  int mech = st["mechanical"] | 0, eb = st["ebike"] | 0, docks = st["docks"] | 0;
  String bikes = String(mech) + " vélos · " + eb + " élec.";
  if (footer) { line(x, bottom, w, String("Vélib' ") + bikes, u8g2_font_helvB18_tf); return; }
  line(x, y + 24, w, String("Vélib' · ") + (const char*)(st["name"] | ""), u8g2_font_helvR14_tf);
  if (!(st["ok"] | true)) { line(x, y + h / 2 + 14, w, "Station fermée", u8g2_font_helvB24_tf); return; }
  line(x, y + h / 2 + 14, w, bikes, h > 120 ? u8g2_font_helvB24_tf : u8g2_font_helvB18_tf);
  line(x, y + h / 2 + 46, w, String(docks) + " places libres", u8g2_font_helvR14_tf);
}

void drawWidget(JsonObject wd) {
  int gx = wd["x"], gy = wd["y"], gw = wd["w"], gh = wd["h"];
  int x = PX + gx * (COL_W + GAP), y = rowTop(gy);
  int w = gw * COL_W + (gw - 1) * GAP, h = rowsH(gy, gh);
  String type = wd["type"] | "";
  JsonObject d = wd["data"];
  bool right = gx == 1 && gw == 1;
  bool footer = gy == 3 && gh == 1;
  int bottom = y + h - 6;

  if (type == "transit" && !footer) { drawTransit(d["entries"].as<JsonArray>(), x, y, w, h); return; }
  if (type == "velib") { drawVelib(d["station"], x, y, w, h, footer); return; }

  if (footer) {  // une seule ligne discrète
    String s;
    if (type == "clock") {
      s = String((const char*)(d["time"] | ""));
      String city = d["city"] | "Paris";
      if (city != "Paris") s += "  " + city;
      if (d["show_date"] | false) s += String("  ·  ") + (const char*)(d["date"] | "");
    } else if (type == "weather") { weatherText(d, gw == 2 ? 6 : 3, true, x, bottom, right, w); return; }
    else if (type == "next") s = d["minutes"].isNull() ? String("Prochain -") : String("Prochain ") + (int)d["minutes"] + " min · " + (const char*)(d["time"] | "");
    else if (type == "leave") s = leaveText(d["minutes"]);
    else if (type == "following") s = "Puis " + joinTimes(d["times"], " · ");
    else if (type == "station") s = String((const char*)(d["station"] | ""));
    else if (type == "alerts") s = d["items"].size() ? String((const char*)d["items"][0]["text"]) : String("Trafic normal");
    else if (type == "text") s = String((const char*)(d["text"] | ""));
    else if (type == "transit") {
      JsonVariant e0 = d["entries"][0];
      s = e0.isNull() ? String("-") : String((const char*)(e0["line"]["code"] | "")) + "  " + (e0["minutes"].isNull() ? String("-") : String((int)e0["minutes"]) + " min");
    }
    line(x, bottom, w, s, u8g2_font_helvB18_tf, right);
    return;
  }

  if (type == "station") {
    const char* code = d["line"]["code"] | "?";
    int r = 24;
    int bw = badge(x, y + r, r, code, d["line"]["mode"] | "metro");
    line(x + bw + 14, y + r + 10, w - bw - 14, String((const char*)(d["station"] | "")), gw == 2 ? u8g2_font_helvB24_tf : u8g2_font_helvB18_tf);
    String dir = d["direction"].isNull() ? "Les deux directions" : String((const char*)d["direction"]);
    drawArrow(x, y + 2 * r + 32);
    line(x + 30, y + 2 * r + 32, w - 30, dir, u8g2_font_helvR18_tf);
    return;
  }

  if (type == "next" && gh == 2) {  // bloc principal, comme l'écran d'origine
    String mins = d["minutes"].isNull() ? String("-") : String((int)d["minutes"]);
    int base = y + 100;
    if (gw == 1 && !d["line"].isNull()) {  // demi-largeur (ex. « prochain RER » à côté de « prochain bus ») : on dit lequel
      int bw = badge(x, y + 16, 15, d["line"]["code"] | "?", d["line"]["mode"] | "metro");
      line(x + bw + 10, y + 22, w - bw - 10, String("Prochain ") + modeWord(d["mode"] | "metro") + "  " + (const char*)(d["time"] | ""),
           u8g2_font_helvR14_tf);
      base = y + 134;
    }
    u8g2.setFont(u8g2_font_logisoso92_tn);
    u8g2.drawUTF8(x - 4, base, mins.c_str());
    text(x + u8g2.getUTF8Width(mins.c_str()) + 10, base, "min", u8g2_font_helvB24_tf);
    if (gw == 2) {
      text(x + w, y + 40, (String("Prochain ") + modeWord(d["mode"] | "metro")).c_str(), u8g2_font_helvR14_tf, true);
      text(x + w, y + 84, d["time"] | "", u8g2_font_helvB24_tf, true);
    }
    int ly = base + 50;
    if (!d["leave"].isNull()) { line(x, ly, w, leaveText(d["leave"]), u8g2_font_helvB24_tf); ly += 44; }
    if (d["following"].size()) line(x, ly, w, "Puis " + joinTimes(d["following"], "   ·   "), u8g2_font_helvR18_tf);
    return;
  }

  // lignes du milieu : petite étiquette + valeur
  bool tall = gh == 2;
  const uint8_t* big = tall ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf;
  int ly = y + 30, vy = y + (tall ? 110 : 90);
  if (type == "next") { line(x, ly, w, String("Prochain ") + modeWord(d["mode"] | "metro") + "  " + (const char*)(d["time"] | ""), u8g2_font_helvR14_tf); line(x, vy, w, d["minutes"].isNull() ? String("-") : String((int)d["minutes"]) + " min", big); }
  else if (type == "leave") { line(x, ly, w, "Partir dans", u8g2_font_helvR14_tf); line(x, vy, w, d["minutes"].isNull() ? String("-") : ((int)d["minutes"] <= 0 ? String("Maintenant") : String((int)d["minutes"]) + " min"), big); }
  else if (type == "following") { line(x, ly, w, "Puis", u8g2_font_helvR14_tf); line(x, vy - 10, w, joinTimes(d["times"], "  ·  "), u8g2_font_helvB24_tf); }
  else if (type == "clock") {
    String sub = String((const char*)(d["city"] | ""));
    if (d["show_date"] | false) sub += String(" · ") + (const char*)(d["date"] | "");
    line(x, vy - 20, w, String((const char*)(d["time"] | "")), big);
    line(x, vy + 18, w, sub, u8g2_font_helvR14_tf);
  } else if (type == "weather") {
    line(x, ly, w, String((const char*)(d["city"] | "")), u8g2_font_helvR14_tf);
    weatherText(d, gw == 2 ? 5 : 3, true, x, vy - 12, false, w);
  } else if (type == "alerts") {
    JsonArray items = d["items"];
    if (!items.size()) { line(x, ly, w, "Info trafic", u8g2_font_helvR14_tf); line(x, vy - 20, w, "Trafic normal", u8g2_font_helvB18_tf); return; }
    line(x, ly, w, String(items[0]["kind"] == "travaux" ? "Travaux" : "Perturbation"), u8g2_font_helvR14_tf);
    drawWrapped(x, ly + 30, w, 22, tall ? 8 : 3, String((const char*)(items[0]["text"] | "")), u8g2_font_helvR14_tf);
  } else if (type == "text") {
    drawWrapped(x, ly + 10, w, 32, tall ? 6 : 3, String((const char*)(d["text"] | "")), u8g2_font_helvB24_tf);
  }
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
  bool footerRow = false, spans = false;
  for (JsonObject wd : ws) {
    int y = wd["y"], h = wd["h"];
    if (y == 3) footerRow = true;
    if (y < 3 && y + h > 3) spans = true;
  }
  (void)footerRow; (void)spans;  // plus de trait au-dessus du pied de page : l'espace suffit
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
