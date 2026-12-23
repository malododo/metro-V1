// V14 (OBJ-03, OBJ-04, maquettes validées le 23/12) : Tableau, Quai, Londres et Gare, et l'info du moment (perturbation,
// rendez-vous, message) à la place libre de chacun, au lieu d'une même pilule serrée en bas. Même code que
// frontend/src/components/EinkInfo.tsx : toute correction se fait dans les deux.
#pragma once
bool batteryCornerShown();  // clock_alarm.h
bool gBatOnInk = false;     // 10.0 : le coin est dans un bandeau noir (Quai, Gare) : la pile s'y dessine en blanc
// La place que prend la pile dans le coin en haut à droite (0 : pas affichée) ; l'heure se décale d'autant
int cornerW() { return !batteryCornerShown() ? 0 : gBatPercent && gBatStyle != 2 ? 112 : 58; }

// L'info du moment, prête à écrire : 1 perturbation, 2 rendez-vous, 3 message, 0 rien
struct Info14 {
  uint8_t k = 0;
  String state, head, where, place, time, title, leave;  // leave : « 13:10 », ou « maintenant »
  JsonArray codes;
};
Info14 infoOf(JsonObject b) {
  Info14 i;
  if (b.isNull()) return i;
  if (b["kind"] == "event") {
    i.k = 2; i.time = js(b["time"]); i.title = js(b["title"]); i.leave = js(b["leave"]);
    if (i.leave.length() && leaveNow((long)time(nullptr), b["leave_ts"] | 0L)) i.leave = "maintenant";
    return i;
  }
  i.k = 1; i.codes = b["line_codes"]; i.where = js(b["where"]);
  i.state = String((const char*)(b["state"] | "Perturbé")); i.head = String((const char*)(b["head"] | "Trafic perturbé"));
  int s = i.where.indexOf(" - ");
  String brief = alertText(b);
  i.place = s > 0 ? String("Entre ") + i.where.substring(0, s) + " et " + i.where.substring(s + 3) : i.where.length() ? Up(i.where) : brief == i.head ? String("") : brief;
  return i;
}
Info14 infoNow(JsonDocument& d) {
  JsonObject it = infoBarItem(d);
  if (!it.isNull()) return infoOf(it);
  bool music;
  Info14 i;
  i.title = ruleTextFor(d, &music);
  if (i.title.length()) i.k = 3;
  return i;
}
String code0(const Info14& i) { return i.k == 1 && i.codes.size() ? js(i.codes[0]) : String(""); }
// La perturbation touche-t-elle cette ligne ?
bool hits(const Info14& i, JsonObject e) {
  if (i.k != 1) return false;
  if (!i.codes.size()) return entryWarn(e);
  String c = codeE(e);
  for (JsonVariant v : i.codes) if (c == v.as<const char*>()) return true;
  return false;
}
String codeMode(JsonArray es, Str code) {
  for (JsonObject e : es) if (codeE(e) == code) return modeE(e);
  return code.length() == 1 && code[0] >= 'A' && code[0] <= 'E' ? String("rer") : String("metro");
}
String leaveS(const Info14& i) { return i.leave == "maintenant" ? String("Partez maintenant") : i.leave.length() ? String("Partir à ") + i.leave : String(""); }
String goE(JsonObject e) { return !entryOkE(e) ? String("Aucun départ") : e["leave"].isNull() ? String("") : leaveTextE(e); }
String thenB(JsonObject e, int n) { uint8_t cs = gCaseStyle; gCaseStyle = 0; String s = thenN(e, n); gCaseStyle = cs; return s.length() ? String("Puis ") + s : s; }

// La ligne coupée par un texte au centre (rendez-vous, message) ; ico : un petit dessin devant, ou rien
void ruleText14(int cy, int m, const char* ico, String a, String b, int l) {
  int iw = ico ? 42 : 0;
  while (l > 0 && tw(a, l, true) + (b.length() ? tw(b, l, false) + cap(l) : 0) + iw + 100 > W - 2 * m) l--;
  int room = W - 2 * m - 100 - iw - tw(a, l, true) - (b.length() ? cap(l) : 0);
  if (b.length()) b = room > 40 ? cutTo(b, l, false, room) : String("");
  a = cutTo(a, l, true, W - 2 * m - 100);
  int wa = tw(a, l, true), w = iw + wa + (b.length() ? tw(b, l, false) + cap(l) / 2 : 0), x = (W - w) / 2;
  bx(m, cy - 1, x - 14 - m, 2);
  bx(x + w + 14, cy - 1, W - m - x - w - 14, 2);
  if (ico) { pic(ico, x, cy - 16, 32); x += 42; }
  tx(x, cy + cap(l) / 2, a, l, true);
  if (b.length()) tx(x + wa + cap(l) / 2, cy + cap(l) / 2, b, l);
}
void ruleInfo(const Info14& i, int cy, int m, int l) {
  if (i.k == 3) ruleText14(cy, m, nullptr, i.title, "", l);
  else if (i.k == 2) ruleText14(cy, m, "calendar", i.leave.length() ? leaveS(i) : i.time, i.title, l);
  else if (i.k == 1) ruleText14(cy, m, "alert", i.head, i.where, l);
}

// ------------------------------------------------------------------ Épuré, 3 lignes : l'info à gauche, l'heure et la météo à droite
void epureFoot(JsonDocument& d) {
  Info14 i = infoNow(d);
  const int M0 = 40, cy = 433, c1 = cap(1) / 2;
  String clk = boardClock(d), tmp = boardTemp(d), icon = "sun";
  for (JsonObject wd : d["widgets"].as<JsonArray>()) if (wd["type"] == "weather") icon = String((const char*)(wd["data"]["weather"]["icon"] | "sun"));
  bx(M0, 398, W - 2 * M0, 2);
  int r = W - M0;
  if (tmp.length()) { r -= tx(r, cy + c1, tmp, 1, true, 2) + 37; iconWeather(icon.c_str(), r, cy - 15); }
  if (tmp.length() && clk.length()) { r -= 13; bx(r, cy - 15, 2, 30); r -= 12; }
  if (clk.length()) r -= tx(r, cy + c1, clk, 1, true, 2);
  int x = M0;
  if (i.k == 3) { tx(x, cy + c1, i.title, 1, true, 0, r - 16 - x); return; }
  pic(i.k == 1 ? "alert" : "calendar", x, cy - 12, 24);
  x += 34;
  if (i.k == 2) { x += tx(x, cy + c1, i.leave.length() ? leaveS(i) : i.time, 1, true) + 12; tx(x, cy + c1, i.title, 1, false, 0, r - 16 - x); return; }
  if (code0(i).length()) x += bdS(x, cy, code0(i), codeMode(boardEntries(d), code0(i)), 32, 0) + 10;
  String s = i.head;
  if (i.place.length()) { s = i.place; if ((uint8_t)s[0] < 0x80) s[0] = tolower(s[0]); s = i.state + " " + s; }
  tx(x, cy + c1, s, 1, true, 0, r - 16 - x);
}

// ------------------------------------------------------------------ Quai
// Exactement la hauteur voulue si elle tient, sinon la taille d'en dessous
int capFit(Str s, int c, int w) { return digitsOnly(s) && nw(s, c) <= w ? c : numCap(s, c, w); }
// « Pigalle – Jules Joffrin » : le vrai tiret, que seuls les caractères de l'appli ont
String dashS(String s) { if (gInter) s.replace(" - ", " – "); return s; }
// En bas : l'info prend la place libre (grande avec une ligne, moyenne avec deux)
void quaiFoot(const Info14& i, int y, bool big, Str md) {
  const int M0 = 40;
  bool a = i.k == 1;
  int h = H - y, cy = y + (a ? h / 2 : 3 + (h - 3) / 2), c1 = cap(1);
  if (a) bx(0, y, W, h); else bx(M0, y, W - 2 * M0, 3);
  if (i.k == 3) {
    int l = big ? 3 : 2, L = big ? 52 : 42;
    Lines r;
    wrapTo(i.title, l, true, W - 2 * M0, 2, r, true);
    for (size_t k = 0; k < r.size(); k++) tx(W / 2, cy + (2 * (int)k - (int)r.size() + 1) * L / 2 + cap(l) / 2, r[k], l, true, 1);
    return;
  }
  int s = big ? 64 : 48, x = M0 + s + (big ? 24 : 18), ls = big ? 6 : 1, cs = cap(ls);  // ls : la petite ligne
  pic(a ? "alert" : "calendar", M0, cy - s / 2, s, a);
  if (a) {
    int r = code0(i).length() ? bdS(W - M0, cy, code0(i), md, big ? 64 : 48, big ? 2 : 1, true, true) + 20 : 0, room = W - M0 - r - x, l = big ? 3 : 2;
    if (tw(i.head, l, true) > room) l--;
    if (!i.place.length()) { tx(x, cy + cap(l) / 2, i.head, l, true, 0, room, true); return; }
    tx(x, cy - 5, i.head, l, true, 0, room, true);
    tx(x, cy + 11 + cs, i.place, ls, false, 0, room, true);
    return;
  }
  bool now = i.leave == "maintenant";
  int c = 42, rw = 0;
  if (now) { rw = tw("maintenant", 1, true); tx(W - M0, cy - 5, "Partez", 1, false, 2); tx(W - M0, cy + 10 + c1, "maintenant", 1, true, 2); }
  else if (i.leave.length()) {
    int w1 = tw("Partir à", ls, false), w2 = nw(i.leave, c), hh = cs + 12 + c, t = cy - hh / 2;
    rw = w1 > w2 ? w1 : w2;
    tx(W - M0, t + cs, "Partir à", ls, false, 2);
    num(W - M0, t + hh, i.leave, c, 2);
  }
  int room = W - M0 - rw - (rw ? 22 : 0) - x;
  tx(x, cy - 5, i.title, tw(i.title, 2, true) <= room ? 2 : 1, true, 0, room);
  tx(x, cy + 11 + cs, String("À ") + i.time, ls);
}
// À droite : une colonne, toujours au même endroit
void quaiSide(const Info14& i, int y, int wd, Str md) {
  bool a = i.k == 1;
  int x0 = W - wd, x = x0 + 24, w = wd - 46, h = H - y;
  if (a) bx(x0, y, wd, h); else bx(x0, y + 18, 3, h - 36);
  Lines r;
  if (i.k == 3) {
    int l = wrapTo(i.title, 1, true, w, 9, r, false) ? 1 : 0;
    if (!l) wrapTo(i.title, 0, true, w, 9, r, true);
    int L = cap(l) * 9 / 5;
    for (size_t k = 0; k < r.size(); k++) tx(x, y + h / 2 + (2 * (int)k - (int)r.size() + 1) * L / 2 + cap(l) / 2, r[k], l, true);
    return;
  }
  String txt = a ? i.place : i.title;
  int lt = 1;
  if (txt.length() && !wrapTo(txt, 1, false, w, 4, r, false)) { lt = 0; wrapTo(txt, 0, false, w, 4, r, true); }
  int L = lt ? 31 : 25, n = r.size(), cl = (L + cap(lt)) / 2;
  if (a) {
    int l = tw(i.state, 2, true) <= w ? 2 : 1, hh = 48 + 26 + cap(l) + 16 + n * L, t = y + (h - hh) / 2;
    pic("alert", x, t, 48, true);
    if (code0(i).length()) bdS(x + 60, t + 24, code0(i), md, 48, 1, true);
    t += 48 + 26 + cap(l);
    tx(x, t, i.state, l, true, 0, 0, true);
    for (int k = 0; k < n; k++) tx(x, t + 16 + k * L + cl, r[k], lt, false, 0, 0, true);
    return;
  }
  int c1 = cap(1), hh = 48 + n * L + (i.leave.length() ? 18 + c1 + 54 : 0), t = y + (h - hh) / 2;
  pic("calendar", x, t, 32);
  tx(x + 44, t + 16 + cap(2) / 2, i.time, 2, true);
  t += 48;
  for (int k = 0; k < n; k++) tx(x, t + k * L + cl, r[k], lt);
  t += n * L + 18 + c1;
  if (i.leave == "maintenant") { tx(x, t, "Partez", 1); tx(x, t + 34, "maintenant", 1, true, 0, w); }
  else if (i.leave.length()) { tx(x, t, "Partir à", 1); num(x, t + 54, i.leave, 42); }
}
void drawQuai(JsonDocument& d) {
  JsonArray es = boardEntries(d);
  Info14 i = infoNow(d);
  int n = es.size() < 4 ? es.size() : 4;
  const int M0 = 40, BAND = 80;
  String clk = boardClock(d), tmp = boardTemp(d), day = "";
  for (JsonObject wd : d["widgets"].as<JsonArray>()) if (wd["type"] == "clock") day = js(wd["data"]["date"]);
  day.replace(".", "");
  day = upperFr(day) + (tmp.length() ? String(" · ") + tmp : String(""));
  bx(0, 0, W, BAND);
  num(M0, 61, clk, 42, 0, true);
  tx(W - M0, cornerW() ? 64 : 40 + cap(2) / 2, day, 2, true, 2, 460, true);
  gBatOnInk = true;
  if (!n) { tx(M0, BAND + 70, "Aucun transport choisi", 1); if (i.k) quaiFoot(i, H - 112, false, "metro"); return; }
  bool right = i.k && n >= 3;
  int fh = i.k && !right ? (n == 1 ? 150 : 112) : 0, R = right ? W - 236 : W, rm = right ? 22 : M0;
  float rh = (H - fh - BAND) / (float)n;
  String md = codeMode(es, code0(i));
  int c0 = n == 1 ? 92 : n == 2 ? 78 : 58, bs = n == 1 ? 60 : n == 2 ? 50 : 46, ln = n == 1 ? 3 : n == 2 ? 2 : right ? 1 : 2, ls = right && n > 3 ? 0 : n == 1 ? 6 : 1;
  for (int k = 0; k < n; k++) {
    JsonObject e = es[k];
    bool ok = entryOkE(e);
    int y = BAND + (int)lroundf(k * rh), cy = y + (int)(rh / 2);
    String N = minNum(e);
    int cc = capFit(N, c0, 230);
    if (k) bx(M0, y - 1, R - M0 - rm, 3);
    int x = M0 + bdS(M0, cy, codeE(e), modeE(e), bs, n == 1 ? 2 : 1) + 16, room = R - rm - nw(N, cc) - 20 - x;
    String D = upperFr(destOf(e)), sub = joinDot(right ? String("") : js(e["station"]), ok ? thenB(e, 2) : String("Aucun départ"));
    int l = tw(D, ln, true) <= room ? ln : ln > 0 ? ln - 1 : 0;
    tx(x, cy + (sub.length() ? -4 : cap(l) / 2), D, l, true, 0, room);
    if (sub.length()) tx(x, cy + 12 + cap(ls), sub, ls, false, 0, room);
    num(R - rm, cy + cc / 2, N, cc, 2);
  }
  if (i.k) { if (right) quaiSide(i, BAND, 236, md); else quaiFoot(i, H - fh, n == 1, md); }
}

// ------------------------------------------------------------------ Tableau
// Le bandeau du bas, cerclé pour ne pas le confondre avec une perturbation
void lowBand(const Info14& i, int m) {
  const int y = 408, h = 56, cy = y + h / 2, b = cy + cap(1) / 2;
  bool a = i.k == 1;
  bx(m, y, W - 2 * m, h, 18, a);
  if (i.k == 3) { tx(W / 2, b, i.title, 1, true, 1, W - 2 * m - 40); return; }
  pic(a ? "alert" : "calendar", m + 18, cy - 16, 32, a);
  int x = m + 64, r = W - m - 20;
  if (a) { x += tx(x, b, i.head, 1, true, 0, r - x, true) + 14; if (r - x > 120) tx(x, b, i.where, 1, false, 0, r - x, true); return; }
  String s = leaveS(i);
  if (s.length()) r -= tx(r, b, s, 1, true, 2) + 18;
  x += tx(x, b, i.time, 1, true) + 12;
  tx(x, b, i.title, 1, false, 0, r - x);
}
int markW(Str st, int l) { return 58 + tw(st, l, true); }
int mark14(int x, int cy, Str st, int l) {  // « Perturbé », en blanc dans une pastille noire
  int w = markW(st, l), h = l ? 40 : 32;
  bx(x, cy - h / 2, w, h, h / 2);
  pic("alert", x + 12, cy - 12, 24, true);
  tx(x + 42, cy + cap(l) / 2, st, l, true, 0, 0, true);
  return w + 12;
}
void drawBoard(JsonDocument& d) {
  JsonArray es = boardEntries(d);
  Info14 i = infoNow(d);
  int n = es.size() < 4 ? es.size() : 4;
  const int M0 = 32, c1 = cap(1);
  String clk = boardClock(d), tmp = boardTemp(d);
  tx(M0, 32 + c1 / 2, "Prochains départs", 1, true);
  int R = W - M0 - cornerW();
  if (tmp.length()) R -= tx(R, 32 + c1 / 2, tmp, 1, true, 2) + 16;
  tx(R, 32 + c1 / 2, clk, 1, true, 2);
  bx(M0, 56, W - 2 * M0, 3);
  if (!n) { tx(M0, 140, "Aucun transport choisi", 1); ruleInfo(i, 447, M0, 1); return; }
  if (n == 1) {  // le problème à côté du nom ; le rendez-vous dans un bandeau, en bas ; les deux ont leur place
    JsonObject e = es[0];
    bool al = hits(i, e), full = false;
    Info14 low = al ? infoOf(d["info_bar"]["also"]) : i;
    int b = low.k ? 404 : 470, x = M0 + bdS(M0, 98, codeE(e), modeE(e), 56, 2) + 18, room = W - M0 - x, lw = 0;
    String D = destOf(e), l1 = joinDot(js(e["station"]), goE(e));
    if (al) {  // en entier s'il reste la place, sinon le mot seul
      int w1 = tw(i.state, 6, true), w2 = tw(dashS(i.where), 1, false);
      lw = (w1 > w2 ? w1 : w2) + 98;
      full = tw(D, 3, true) + lw + 26 <= room;
      if (full) {
        int x0 = W - M0 - lw;
        bx(x0, 76, lw, 88, 18);
        pic("alert", x0 + 16, 96, 48, true);
        tx(x0 + 78, i.where.length() ? 114 : 120 + cap(6) / 2, i.state, 6, true, 0, 0, true);
        if (i.where.length()) tx(x0 + 78, 145, dashS(i.where), 1, false, 0, 0, true);
        room -= lw + 26;
      } else { int w = markW(i.state, 1); mark14(W - M0 - w, 98, i.state, 1); room -= w + 20; }
    }
    tx(M0, 150 + c1 / 2, l1, 1, false, 0, full ? W - 2 * M0 - lw - 26 : W - 2 * M0);
    tx(x, 98 + cap(3) / 2, D, tw(D, 3, true) <= room ? 3 : 2, true, 0, room);
    bx(M0, 180, W - 2 * M0, 2);
    String N = minNum(e), u = minUnit(e), t = entryOkE(e) ? js(e["time"]) : String("");
    int lu = low.k ? 4 : 5, cc = numCap(N, 116, (t.length() ? 430 : 730) - (u.length() ? tw(u, lu, true) + 16 : 0)), base = 184 + (b - 62 - 184 + cc) / 2;
    numU(M0, base, N, cc, u, lu);
    if (t.length()) { int ct = gInter ? 67 : 58; num(W - M0, base, t, ct, 2); tx(W - M0, base - ct - 18, "Départ", 1, false, 2); }
    tx(M0, b - (low.k ? 28 : 38) + cap(2) / 2, thenB(e, 3), 2, false, 0, W - 2 * M0);
    if (low.k) lowBand(low, M0);
    return;
  }
  bool any = false, two2 = n == 2;
  for (int k = 0; k < n; k++) if (hits(i, es[k])) any = true;
  bool rule = i.k && !(i.k == 1 && any);
  float rh = ((rule ? 420 : 476) - 59) / (float)n;
  int bs = two2 ? 54 : 48, ld = two2 ? 3 : 2, c0 = two2 ? 78 : n == 3 ? 58 : 42;
  for (int k = 0; k < n; k++) {
    JsonObject e = es[k];
    int y = 59 + (int)lroundf(k * rh), cy = y + (int)(rh / 2);
    bool hit = hits(i, e);
    String N = minNum(e), u = minUnit(e), at = two2 && entryOkE(e) && !e["time"].isNull() ? String("à ") + js(e["time"]) : String("");
    int cc = capFit(N, c0, 200), hN = cc + (at.length() ? 14 + c1 : 0);
    if (k) bx(M0, y, W - 2 * M0, 2);
    int x = M0 + bdS(M0, cy, codeE(e), modeE(e), bs, 1) + 18, nW = numU(W - M0, cy - hN / 2 + cc, N, cc, u, two2 ? 3 : n == 3 ? 2 : 1, 2);
    if (at.length()) tx(W - M0, cy + hN / 2, at, 1, false, 2);
    int room = W - M0 - nW - 24 - x;
    String l1 = joinDot(js(e["station"]), goE(e)), l2 = thenB(e, 3);
    int lb = tw(destOf(e), ld, true) <= room ? ld : 2, c2 = cap(lb), rows = hit ? (two2 ? 2 : 1) : two2 && l2.length() ? 2 : 1, t0 = cy - (c2 + rows * 35 + (hit ? 6 : 0)) / 2, b1 = t0 + c2 + (hit && !two2 ? 41 : 35);
    tx(x, t0 + c2, destOf(e), lb, true, 0, room);
    if (!hit || two2) { tx(x, b1, l1, 1, false, 0, room); b1 += hit ? 41 : 35; }
    if (hit) { int wm = mark14(x, b1 - c1 / 2, i.state, n > 3 ? 0 : 1); tx(x + wm, b1, dashS(i.where), 1, true, 0, room - wm); }
    else if (two2) tx(x, b1, l2, 1, false, 0, room);
  }
  if (rule) ruleInfo(i, 447, M0, 1);
}

// ------------------------------------------------------------------ Londres : fond noir (comme à Londres) ou blanc, chasse fixe
String cutMono(String s, const uint8_t* f, int w) { while (s.length() > 1 && textWidth(s.c_str(), f) > w) { int k = s.lastIndexOf(' '); if (k > 6) s.remove(k); else popUtf8(s); } return s; }
void drawLondon(JsonDocument& d) {
  bool dark = !(d["london_light"] | false);
  setColors(dark);
  display.fillScreen(PAPER);
  JsonArray es = boardEntries(d);
  Info14 i = infoNow(d);
  int n = es.size() < 4 ? es.size() : 4;
  const int M0 = 40, R = W - M0;
  const uint8_t *f = u8g2_font_inb24_mf, *f2 = u8g2_font_inb19_mf;
  if (!n) line(M0, 130, W - 2 * M0, "Aucun transport choisi", f);
  bool any = false;
  for (int k = 0; k < n; k++) if (hits(i, es[k])) any = true;
  bool mid = i.k && !(i.k == 1 && any);
  static const int YA[5] = {0, 155, 119, 80, 52}, YE[5] = {0, 118, 96, 82, 62}, SA[5] = {0, 66, 70, 66, 56}, YM[5] = {262, 262, 276, 304, 316};
  int y = i.k ? (any ? YA[n] : YE[n]) : n <= 2 ? 130 : n == 3 ? 98 : 84, step = i.k ? (any ? SA[n] : n == 4 ? 56 : 62) : 64;
  for (int k = 0; k < n; k++) {
    JsonObject e = es[k];
    String m = modeE(e), code = codeE(e), tag = m == "rer" ? "RER " + code : m == "train" ? "Train " + code : m == "bus" ? "Bus " + code : m == "tram" ? code : "M" + code;
    String r = !entryOkE(e) ? String("--") : (int)e["minutes"] == 0 ? String("À quai") : minWithUnit(e);
    text(R, y, r.c_str(), f, true);
    text(M0, y, cutMono(tag + " " + destOf(e), f, R - textWidth(r.c_str(), f) - 24 - M0).c_str(), f);
    if (hits(i, e)) {
      String s = upperFr(i.state);
      int w = textWidth(s.c_str(), f2) + 20, b = y + (n > 3 ? 38 : 44);
      bx(M0, b - 27, w, 36);
      inkTo(true); u8g2.setFont(f2); u8g2.drawUTF8(M0 + 10, b, s.c_str()); inkTo(false);
      text(M0 + w + 16, b, cutMono(i.where, f2, R - M0 - w - 16).c_str(), f2);
      y += n > 3 ? 46 : 52;
    }
    y += step;
  }
  if (mid) {
    int b = YM[n], w = R - M0;
    for (int q = 0; q < w; q += 10) { display.fillCircle(M0 + q + 1, b - 39, 1, INK); display.fillCircle(M0 + q + 1, b + 21, 1, INK); }
    String s = i.k == 3 ? i.title : i.head + (i.where.length() ? String(" : ") + i.where : String(""));
    if (i.k == 2) {
      String t = i.time + " ", l = i.leave == "maintenant" ? String(", partez maintenant") : i.leave.length() ? String(", partir à ") + i.leave : String("");
      s = t + cutMono(i.title, f2, w - textWidth((t + l).c_str(), f2)) + l;
    }
    centerText(W / 2, b, cutMono(s, f2, w), f2);
  }
  String clk = boardClock(d);
  if (clk.length()) centerText(W / 2, i.k ? H - 48 : H - 70, clk, u8g2_font_inb42_mn);
}

// ------------------------------------------------------------------ Gare (OBJ-04) : la maquette C, un peu agrandie ; les noms en entier
void drawGare(JsonDocument& d) {
  JsonObject g = d["gare"];
  const int M0 = 26;
  bool arr = js(g["board"]) == "arrivees";
  bx(0, 0, W, 58);
  gBatOnInk = true;
  int R = W - M0 - cornerW();
  String clk = boardClock(d), nm = String((const char*)(g["name"] | "Choisissez une gare")) + ((g["demo"] | false) ? " · démo" : "");
  int cw = clk.length() ? tx(R, 41, clk, 2, true, 2, 0, true) : 0, hw = tx(M0, 41, arr ? "Arrivées" : "Départs", 2, true, 0, 0, true);
  tx(M0 + hw + 22, 40, nm, 1, false, 0, R - cw - 24 - M0 - hw - 22, true);
  // V14 (Malo, 23/12) : l'écran Gare ne montre que les trains : ni perturbation, ni rendez-vous, ni message
  JsonArray rows = g["rows"];
  int nA = rows.size() < 6 ? rows.size() : 6;
  if (!nA) { tx(M0, 170, g.isNull() ? "Choisissez une gare dans l'appli (Transport › Style)" : arr ? "Aucune arrivée pour le moment" : "Aucun départ pour le moment", 1, false, 0, W - 2 * M0); return; }
  auto stOf = [](JsonObject r) { int k = r["delay"] | 0; return (r["cancelled"] | false) ? String("Supprimé") : k > 0 ? String("+") + k + " min" : String("À l'heure"); };
  auto pill = [](JsonObject r) { return (r["cancelled"] | false) || (r["delay"] | 0) > 0; };
  int sW = tw("À l'heure", 0, false), vW = 74, tT = 0;
  auto up = [](int& a, int b) { if (b > a) a = b; };
  for (int k = 0; k < nA; k++) {
    JsonObject r = rows[k];
    String p = js(r["platform"]), hn = js(r["hint"]);
    up(sW, pill(r) ? tw(stOf(r), 0, true) + 24 : tw(stOf(r), 0, false));
    up(vW, (p.length() ? tw(p, 1, true) : tw(hn.length() ? hn : String("?"), 0, false)) + 22);
    up(tT, tw(js(r["type"]), 0, true));
    up(tT, tw(js(r["number"]), 0, false));
  }
  if (tT > 170) tT = 170;
  int lt = gInter ? 6 : 2, xV = W - M0 - sW - 20 - vW, xT = M0 + tw("00:00", lt, true) + 14, xD = xT + tT + 14, y0 = 101, bot = 473;
  int n = (bot - y0) / 55 < nA ? (bot - y0) / 55 : nA, c0 = cap(0), c1 = cap(1);
  float rh = (bot - y0) / (float)n;
  if (rh > 96) rh = 96;
  tx(M0, 89, "Heure", 0); tx(xT, 89, "Train", 0); tx(xD, 89, arr ? "Provenance" : "Destination", 0); tx(xV, 89, "Voie", 0); tx(W - M0, 89, "État", 0, false, 2);
  for (int k = 0; k < n; k++) {
    JsonObject r = rows[k];
    int y = y0 + (int)lroundf(k * rh), m = y + (int)(rh / 2), room = xV - 12 - xD;
    if (k) bx(M0, y, W - 2 * M0, 1);
    tx(M0, m + cap(lt) / 2, js(r["time"]), lt, true);
    tx(xT, m - 4, js(r["type"]), 0, true, 0, tT);
    tx(xT, m + 6 + c0, js(r["number"]), 0, false, 0, tT);
    // la destination en entier : sur une ligne, ou sur deux (coupée à un espace ou après un tiret, jamais après « Le »)
    String D = js(r["dest"]);
    if (tw(D, 1, true) <= room) tx(xD, m + c1 / 2, D, 1, true);
    else {
      int best = 0, l = 1;
      for (; l >= 0 && !best; l--)
        for (int q = 1; q < (int)D.length(); q++) {
          bool sp = D[q] == ' ', hy = D[q - 1] == '-';
          if (!sp && !hy) continue;
          String a = D.substring(0, q);
          if (sp) { String z = a.substring(a.lastIndexOf(a.lastIndexOf('-') > a.lastIndexOf(' ') ? '-' : ' ') + 1); z.toLowerCase(); if (z == "le" || z == "la" || z == "les" || z == "de" || z == "du" || z == "des" || z == "en" || z == "sur" || z == "sous" || z == "st" || z == "ste") continue; }
          if (tw(a, l, true) <= room) best = q;
        }
      l++;
      if (!best) tx(xD, m + c1 / 2, D, 1, true, 0, room);
      else {
        String a = D.substring(0, best), b = D.substring(best);
        b.trim();
        tx(xD, m - 5, a, l, true, 0, room);
        tx(xD, m + 5 + cap(l), b, l, true, 0, room);
      }
    }
    // la voie, le hall en attendant (en pointillés), ou « - » pour un RER
    String p = js(r["platform"]), hn = js(r["hint"]);
    if (!p.length() && hn == "—") tx(xV + vW / 2, m + 7, "-", 1, false, 1);
    else {
      if (p.length()) bx(xV, m - 19, vW, 38, 8, false); else dashRoundRect(xV, m - 19, vW, 38, 8);
      if (p.length()) tx(xV + vW / 2, m + c1 / 2, p, 1, true, 1); else tx(xV + vW / 2, m + c0 / 2, hn.length() ? hn : String("?"), 0, false, 1);
    }
    String st = stOf(r);
    if (pill(r)) { int w2 = tw(st, 0, true) + 24; bx(W - M0 - w2, m - 15, w2, 30, 15); tx(W - M0 - 12, m + c0 / 2, st, 0, true, 2, 0, true); }
    else tx(W - M0, m + c0 / 2, st, 0, false, 2);
  }
}
