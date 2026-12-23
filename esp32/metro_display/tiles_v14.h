// V14 (OBJ-05, maquettes validées le 23/12) : les cases de l'écran, dessinées pour chacune des 16 tailles (de 1 × 1 à 4 × 4).
// Règle : le texte grandit avec la case ; quand la place manque, on montre moins de choses, jamais un mot coupé.
// Même code, ligne pour ligne, que frontend/src/components/EinkTiles.tsx : toute correction se fait dans les deux.
#pragma once
#include <vector>
#include "icons_v14.h"
typedef const String& Str;
void drawText2x(int x, int base, const char* s, const uint8_t* font, uint16_t color);  // clock_alarm.h

// ------------------------------------------------------------------ mesures
// Six tailles de texte : les trois de la police choisie (elles suivent « Taille du texte »), puis les mêmes deux fois plus grandes
const uint8_t* fontOf(int l, bool bold) {
  if (l == 6) return gInter ? (bold ? INTER_B21 : INTER_R21) : bold ? F0_B18 : F0_R18;  // une taille de plus : 21 px
  if (l == 0) return bold ? F_B14 : F_R14;
  if (l == 1) return bold ? F_B18 : F_R18;
  if (l == 2) return bold ? F_B24 : F_R24;
  if (l == 3) return bold ? F0_B14 : F0_R14;
  if (l == 4) return bold ? F0_B18 : F0_R18;
  return bold ? F0_B24 : F0_R24;
}
bool dbl14(int l) { return l >= 3 && l < 6; }  // dessinée deux fois plus grande
int cap(int l) { u8g2.setFont(fontOf(l, true)); int a = u8g2.getFontAscent(); return dbl14(l) ? 2 * a : a; }
const int ARROW_S = 20, ARROW_L = 30;  // la place de « → » devant une direction
bool arrow0(Str s) { return s.startsWith("→ "); }
int tw(Str s, int l, bool bold) {
  if (!s.length()) return 0;
  bool a = arrow0(s);
  int w = textWidth(a ? s.c_str() + 4 : s.c_str(), fontOf(l, bold));
  return (dbl14(l) ? 2 * w : w) + (a ? (l ? ARROW_L : ARROW_S) : 0);
}
int lh(int l) { return (int)lroundf(cap(l) * 1.72f); }
// Grands chiffres : 184, 156, 116, 84, 58, 42 px ; avec « ° », seulement 116, 84, 58 et 42
const int NCAPS[6] = {184, 156, 116, 84, 58, 42};
const uint8_t* numFont(int c) {
  if (c == 67) return gInter ? INTER_N67 : u8g2_font_logisoso58_tf;
  return c == 184 || c == 92 ? u8g2_font_logisoso92_tn : c == 156 || c == 78 ? u8g2_font_logisoso78_tn : c == 116 || c == 58 ? u8g2_font_logisoso58_tf : u8g2_font_logisoso42_tf;
}
bool num2x(int c) { return c == 184 || c == 156 || c == 116 || c == 84; }
int nw(Str s, int c) { int w = textWidth(s.c_str(), numFont(c)); return num2x(c) ? 2 * w : w; }
bool digitsOnly(Str s) { for (size_t i = 0; i < s.length(); i++) if (!strchr("0123456789:.-", s[i])) return false; return true; }
int numCap(Str s, int max, int w) {
  bool d = digitsOnly(s);
  for (int c : NCAPS) if (c <= max && (d || c < 150) && nw(s, c) <= w) return c;
  return 42;
}

// ------------------------------------------------------------------ dessin
void inkTo(bool inv) { u8g2.setForegroundColor(inv ? PAPER : INK); u8g2.setBackgroundColor(inv ? INK : PAPER); }
String cutTo(String s, int l, bool bold, int w) {
  if (tw(s, l, bold) <= w) return s;
  String t = s;
  while (t.length() > 1 && tw(t, l, bold) > w) popUtf8(t);
  int sp = t.lastIndexOf(' ');
  if (sp > 0) t.remove(sp);
  static const char* D[] = {" et", " de", " du", " des", " la", " le", " les", " à", " au", " aux", " entre", " pour", " sur", " en", " par", " chez"};
  for (bool again = true; again;) {
    again = false;
    while (t.length() > 1 && strchr(" ,;:.-", t[t.length() - 1])) t.remove(t.length() - 1);
    if (t.endsWith(" ·")) { t.remove(t.length() - 3); again = true; }
    for (const char* d : D) if (t.length() > strlen(d) + 1 && t.endsWith(d)) { t.remove(t.length() - strlen(d)); again = true; }
  }
  return t;
}
// Texte sur sa ligne de base (al : 0 gauche, 1 centre, 2 droite) ; w > 0 : une taille en dessous s'il ne tient pas, puis
// coupé à la fin d'un mot ; inv : en clair sur un fond noir. Renvoie la largeur
int tx(int x, int base, String s, int l, bool bold = false, int al = 0, int w = 0, bool inv = false) {
  if (!s.length()) return 0;
  if (w > 0 && tw(s, l, bold) > w) {
    int less = l == 6 ? 1 : l - 1;
    if (l > 0 && l != 3 && tw(s, less, bold) <= w) l = less;
    else s = cutTo(s, l, bold, w);
  }
  int W0 = tw(s, l, bold), x0 = al == 0 ? x : al == 1 ? x - W0 / 2 : x - W0;
  const uint8_t* f = fontOf(l, bold);
  int xs = x0;
  if (arrow0(s)) { if (l) drawArrow(x0, base); else drawArrowS(x0, base); xs += l ? ARROW_L : ARROW_S; s = s.substring(4); }
  if (dbl14(l)) drawText2x(xs, base, s.c_str(), f, inv ? PAPER : INK);
  else { inkTo(inv); u8g2.setFont(f); u8g2.drawUTF8(xs, base, s.c_str()); inkTo(false); }
  return W0;
}
int num(int x, int base, Str s, int c, int al = 0, bool inv = false) {
  int W0 = nw(s, c), e = gInter ? c * 5 / 100 : 0, x0 = al == 0 ? x - 2 : al == 1 ? x - (W0 + e) / 2 : x - W0 - e;  // e : les chiffres sont resserrés, le dernier dépasse un peu
  if (num2x(c)) drawText2x(x0, base, s.c_str(), numFont(c), inv ? PAPER : INK);
  else { inkTo(inv); u8g2.setFont(numFont(c)); drawDigits(x0, base, s.c_str(), numFont(c)); inkTo(false); }
  return W0;
}
void bx(int x, int y, int w, int h, int r = 0, bool fill = true, bool inv = false) {
  if (w <= 0 || h <= 0) return;
  uint16_t k = inv ? PAPER : INK;
  if (2 * r > h) r = h / 2;
  if (2 * r > w) r = w / 2;
  if (fill) { if (r) display.fillRoundRect(x, y, w, h, r, k); else display.fillRect(x, y, w, h, k); return; }
  if (r) { display.drawRoundRect(x, y, w, h, r, k); display.drawRoundRect(x + 1, y + 1, w - 2, h - 2, r - 1, k); }
  else { display.drawRect(x, y, w, h, k); display.drawRect(x + 1, y + 1, w - 2, h - 2, k); }
}
void disc(int cx, int cy, int r, bool inv = false) { display.fillCircle(cx, cy, r, inv ? PAPER : INK); }
void segT(int x0, int y0, int x1, int y1) { for (int k = -1; k <= 2; k++) { display.drawLine(x0, y0 + k, x1, y1 + k, INK); if (abs(y1 - y0) > abs(x1 - x0)) display.drawLine(x0 + k, y0, x1 + k, y1, INK); } }
// Petits dessins : 24 ou 32 px, et le double (bords lissés, comme les grands chiffres)
void pic(const char* n, int x, int y, int s, bool inv = false) {
  const Pic14* p = nullptr;
  for (const Pic14& q : PICS14) if (!strcmp(q.name, n)) p = &q;
  if (!p) p = &PICS14[8];
  bool dbl = s >= 48;
  int b = dbl ? s / 2 : s, bw = (b + 7) / 8;
  const uint8_t* m = b == 32 ? p->s32 : p->s24;
  uint16_t k = inv ? PAPER : INK;
  auto P = [&](int i, int j) -> bool { return i >= 0 && j >= 0 && i < b && j < b && (pgm_read_byte(m + j * bw + i / 8) >> (7 - i % 8) & 1); };
  for (int j = 0; j < b; j++)
    for (int i = 0; i < b; i++) {
      bool c = P(i, j);
      if (!dbl) { if (c) display.drawPixel(x + i, y + j, k); continue; }
      bool A = P(i, j - 1), B = P(i + 1, j), C = P(i - 1, j), D = P(i, j + 1);
      if ((C == A && C != D && A != B) ? A : c) display.drawPixel(x + 2 * i, y + 2 * j, k);
      if ((A == B && A != C && B != D) ? B : c) display.drawPixel(x + 2 * i + 1, y + 2 * j, k);
      if ((D == C && D != B && C != A) ? C : c) display.drawPixel(x + 2 * i, y + 2 * j + 1, k);
      if ((B == D && B != A && D != C) ? D : c) display.drawPixel(x + 2 * i + 1, y + 2 * j + 1, k);
    }
}
int picS(int l) { return cap(l) < 17 ? 24 : 32; }
// Pastille de ligne à la taille du texte (l), centrée en hauteur sur cy
int bdH(int l) { int c = cap(l); return c < 17 ? 30 : c < 23 ? 38 : 46; }
int bdR(Str m, int h) { return m == "metro" ? h / 2 : m == "rer" ? 9 : m == "train" ? 10 : 6; }
int bdW(Str code, Str m, int l) { int a = tw(code, l, true) + (m == "metro" || m == "rer" ? 12 : 20), h = bdH(l); return a > h ? a : h; }
int bd(int x, int cy, Str code, Str m, int l) {
  int h = bdH(l), w = bdW(code, m, l);
  bx(x, cy - h / 2, w, h, bdR(m, h));
  tx(x + w / 2, cy + cap(l) / 2, code, l, true, 1, 0, true);
  return w;
}
// De hauteur h, le code à la taille l ; inv : en clair sur un fond noir ; right : x est son bord droit
int bdS(int x, int cy, Str code, Str m, int h, int l, bool inv = false, bool right = false) {
  int a = tw(code, l, true) + (m == "metro" || m == "rer" ? 14 : 22), w = a > h ? a : h, x0 = right ? x - w : x;
  bx(x0, cy - h / 2, w, h, bdR(m, h), true, inv);
  tx(x0 + w / 2, cy + cap(l) / 2, code, l, true, 1, 0, !inv);
  return w;
}
// Un texte sur plusieurs lignes ; hard : un mot trop large ou trop de lignes, on coupe ; sinon renvoie faux
typedef std::vector<String> Lines;
bool wrapTo(Str s, int l, bool bold, int w, int max, Lines& out, bool hard) {
  out.clear();
  String cur = "", word = "";
  for (size_t i = 0; i <= s.length(); i++) {
    char ch = i < s.length() ? s[i] : ' ';
    if (ch != ' ') { word += ch; continue; }
    if (!word.length()) continue;
    if (tw(word, l, bold) > w) { if (!hard) return false; while (word.length() > 3 && tw(word, l, bold) > w) popUtf8(word); }
    String t = cur.length() ? cur + " " + word : word;
    if (cur.length() && tw(t, l, bold) > w) { out.push_back(cur); cur = word; } else cur = t;
    word = "";
  }
  if (cur.length()) out.push_back(cur);
  if ((int)out.size() > max) {
    if (!hard) return false;
    out.resize(max);
    String x = out[max - 1] + " x";
    out[max - 1] = cutTo(x, l, bold, tw(x, l, bold) - 1);
  }
  return true;
}
void wrapFit(Str s, int l, bool bold, int w, int max, Lines& out) { if (!wrapTo(s, l, bold, w, max, out, false)) wrapTo(s, l, bold, w, max, out, true); }

// ------------------------------------------------------------------ une liste : des rangées réparties sur la hauteur
struct Row {
  String l, mid, r, s, t, n, u, bc, bm;  // nom, précision, à droite, dessous, heure, minutes et unité, pastille et mode
  const char* p = nullptr;               // un dessin devant
  int8_t c = -1;                         // case à cocher
  bool b = false, rb = false, wr = false, dot = false, sec = false, inv = false, w = false;
};
typedef std::vector<Row> Rows;
Row secRow(Str s) { Row r; r.sec = true; r.l = s; return r; }
struct Lay { int h = 0; Lines name, subs; };
int subL(int l) { return l > 0 ? l - 1 : 0; }
int nCap(int l) { return cap(l) >= 23 ? 58 : 42; }
int leadW(const Row& r, int l, int tcol) {
  return r.p ? picS(l) + 10 : r.c >= 0 ? cap(l) + 20 : r.bc.length() ? bdW(r.bc, r.bm, l) + 14 : r.t.length() ? tcol : r.dot ? 22 : 0;
}
int rightW(const Row& r, int l) {
  return r.n.length() ? nw(r.n, nCap(l)) + (r.u.length() ? tw(r.u, subL(l), true) + 8 : 0) + 14 : r.r == "•" ? 24 : r.r.length() ? tw(r.r, l, r.rb) + 14 : 0;
}
int midW(const Row& r, int l) { return r.mid.length() ? tw(r.mid, l, false) + cap(l) * 2 / 5 : 0; }
bool layRow(const Row& r, int l, int w, int tcol, bool soft, Lay& a) {
  a = Lay();
  if (r.sec) { a.h = lh(subL(l)); a.name.push_back(r.l); return true; }
  int room = w - leadW(r, l, tcol) - (r.inv ? 16 : 0), roomN = room - rightW(r, l);
  if (r.l.length() && tw(r.l, l, r.b) + midW(r, l) + (r.w ? 30 : 0) > roomN) {
    if (!soft) return false;
    if (!r.mid.length()) wrapTo(r.l, l, r.b, roomN > 30 ? roomN : 30, 2, a.name, true);
  }
  if (!a.name.size()) a.name.push_back(r.l);
  if (r.s.length()) {
    int ls = subL(l), ws = r.wr ? room : roomN;
    if (r.wr) { if (!wrapTo(r.s, ls, false, ws, 3, a.subs, false)) { if (!soft) return false; wrapTo(r.s, ls, false, ws, 3, a.subs, true); } }
    else a.subs.push_back(cutTo(r.s, ls, false, ws));  // sur une ligne : coupé à la fin d'un mot
  }
  a.h = a.name.size() * lh(l) + a.subs.size() * lh(subL(l)) - (a.subs.size() ? 5 : 0);
  if (r.n.length() && a.h < nCap(l) + 6) a.h = nCap(l) + 6;
  if (r.bc.length() && a.h < bdH(l) + 4) a.h = bdH(l) + 4;
  if (r.inv && a.h < lh(l) + 4) a.h = lh(l) + 4;
  return true;
}
int timeCol(const Rows& rows, int l) { int m = 0; for (const Row& r : rows) if (r.t.length()) { int k = tw(r.t, l, true); if (k > m) m = k; } return m ? m + cap(l) : 0; }
int fitList(const Rows& rows, int w, int h, int max) {
  max += gTextStep <= 2 ? -1 : gTextStep >= 4 ? 1 : 0;  // « Taille du texte » pousse les listes d'un cran, si la place le permet
  max = max < 0 ? 0 : max > 2 ? 2 : max;
  for (int l = max; l > 0; l--) {
    int tcol = timeCol(rows, l), sum = 0;
    bool good = true;
    Lay a;
    for (const Row& r : rows) { if (!layRow(r, l, w, tcol, false, a)) { good = false; break; } sum += a.h; }
    if (good && sum <= h) return l;
  }
  return 0;
}
void drawRow(const Row& r, const Lay& a, int l, int x, int y, int w, int tcol) {
  int cp = cap(l), L = lh(l), ls = subL(l);
  if (r.sec) { tx(x, y + (lh(ls) + cap(ls)) / 2, upperFr(r.l), ls, true, 0, w); return; }
  if (r.inv) { bx(x - 6, y, w + 12, a.h, 9); x += 4; w -= 8; }
  int mid = y + a.h / 2, block = a.name.size() * L + a.subs.size() * lh(ls) - (a.subs.size() ? 5 : 0);
  int top = mid - block / 2, base = top + (L + cp) / 2;
  int cy = r.s.length() || r.n.length() || r.bc.length() ? mid : top + L / 2;
  if (r.p) pic(r.p, x, cy - picS(l) / 2, picS(l), r.inv);
  else if (r.c >= 0) {
    int s = cp + 8;
    bx(x, cy - s / 2, s, s, 5, r.c == 1);
    if (r.c == 1) pic("check", x + (s - 24) / 2, cy - 12, 24, true);
  } else if (r.bc.length()) bd(x, cy, r.bc, r.bm, l);
  else if (r.t.length()) tx(x, base, r.t, l, true, 0, 0, r.inv);
  else if (r.dot) disc(x + 6, base - cp / 2, 5);
  int lx = x + leadW(r, l, tcol), room = w - (lx - x) - rightW(r, l);
  for (size_t k = 0; k < a.name.size(); k++) {
    int W0 = tx(lx, base + k * L, a.name[k], l, r.b, 0, room - midW(r, l) - (r.w ? 30 : 0), r.inv);
    if (r.w && k == 0) pic("alert", lx + W0 + 6, base - cp / 2 - 12, 24, r.inv);
    if (r.c == 1) bx(lx, base + k * L - cp / 2 + 1, W0, 2);
    if (r.mid.length() && k == 0) tx(lx + W0 + cp * 2 / 5, base, r.mid, l);
  }
  for (size_t k = 0; k < a.subs.size(); k++) tx(lx, top + a.name.size() * L - 3 + k * lh(ls) + (lh(ls) + cap(ls)) / 2, a.subs[k], ls, false, 0, 0, r.inv);
  if (r.n.length()) {
    int u = r.u.length() ? tw(r.u, ls, true) + 8 : 0, nb = mid + nCap(l) / 2;
    if (u) tx(x + w, nb, r.u, ls, true, 2);
    num(x + w - u, nb, r.n, nCap(l), 2);
  } else if (r.r == "•") disc(x + w - 8, base - cp / 2, 4, r.inv);
  else if (r.r.length()) tx(x + w, r.s.length() && !r.wr ? mid + cp / 2 : base, r.r, l, r.rb, 2, 0, r.inv);
}
void listAt(Rows rows, int x, int y, int w, int h, int max, int force = -1) {
  int l = force >= 0 ? force : fitList(rows, w, h, max), tcol = timeCol(rows, l), sum = 0;
  std::vector<Lay> lay(rows.size());
  for (size_t i = 0; i < rows.size(); i++) { layRow(rows[i], l, w, tcol, true, lay[i]); sum += lay[i].h; }
  while (rows.size() > 1 && (sum > h || rows.back().sec)) { sum -= lay.back().h; rows.pop_back(); lay.pop_back(); }  // moins de choses plutôt que serrées
  float gap = h > sum ? (h - sum) / (float)(rows.size() + 1) : 0, yy = y;
  for (size_t i = 0; i < rows.size(); i++) { yy += gap; drawRow(rows[i], lay[i], l, x, (int)lroundf(yy), w, tcol); yy += lay[i].h; }
}
void barV(int x, int y, int h) { bx(x, y - 4, 2, h + 4); }
void cols(const Rows& a, const Rows& b, int x, int y, int w, int h, int max) {
  int cw = (w - 54) / 2, l = fitList(a, cw, h, max), l2 = fitList(b, cw, h, max);
  if (l2 < l) l = l2;
  listAt(a, x, y, cw, h, max, l);
  barV(x + cw + 26, y, h);
  listAt(b, x + cw + 54, y, cw, h, max, l);
}
Rows part(const Rows& r, int from, int to) { Rows o; for (int i = from; i < to && i < (int)r.size(); i++) o.push_back(r[i]); return o; }
// Colonnes fines (1 × 3 et 1 × 4, choix du 23/12) : moins de lignes, écrites plus gros ; un mot passe à la ligne, jamais coupé
struct Fine { String a, b, c; };
void fine(std::vector<Fine> rows, int x, int y, int w, int h, String more = "") {
  struct FL { int lt, h; String t; Lines l2; };
  std::vector<FL> ls;
  int S = lh(0) - 1, tot = 0;
  for (const Fine& r : rows) {
    FL f;
    f.lt = r.a.length() && tw(r.a, 1, true) > w ? 0 : 1;
    f.t = r.a.length() ? cutTo(r.a, f.lt, true, w) : String("");
    wrapFit(r.b, 0, !r.a.length(), w, 2, f.l2);
    f.h = (r.a.length() ? lh(f.lt) : 0) + f.l2.size() * S + (r.c.length() ? S : 0);
    ls.push_back(f);
    tot += f.h + 8;
  }
  int m = more.length() ? S : 0;
  while (ls.size() > 1 && tot + m > h) { tot -= ls.back().h + 8; ls.pop_back(); }
  if (tot + m > h) { more = ""; m = 0; }
  float gap = (h - tot - m + (int)ls.size() * 8) / (float)(ls.size() + (m ? 2 : 1)), yy = y;
  if (gap < 0) gap = 0;
  int c0 = (S + cap(0)) / 2;
  for (size_t i = 0; i < ls.size(); i++) {
    yy += gap;
    int b = (int)lroundf(yy);
    if (ls[i].t.length()) { tx(x, b + (lh(ls[i].lt) + cap(ls[i].lt)) / 2, ls[i].t, ls[i].lt, true); b += lh(ls[i].lt); }
    for (const String& s : ls[i].l2) { tx(x, b + c0, s, 0, !ls[i].t.length()); b += S; }
    if (rows[i].c.length()) tx(x, b + c0, rows[i].c, 0, false, 0, w);
    yy += ls[i].h;
  }
  if (more.length()) tx(x, (int)lroundf(yy + gap) + c0, more, 0, false, 0, w);
}
int numU(int x, int base, Str s, int c, Str u, int l, int al = 0) {
  int g = l >= 4 && l < 6 ? 16 : 10, a = nw(s, c), b = u.length() ? tw(u, l, true) + g : 0, x0 = al == 0 ? x : al == 1 ? x - (a + b) / 2 : x - a - b;
  num(x0, base, s, c);
  if (b) tx(x0 + a + g, base, u, l, true);
  return a + b;
}
int headT(int x, int y, int w, int h, char g, String lb, String r = "") {
  if (tw(upperFr(lb), 0, true) > w - 22 - (r.length() ? tw(r, 0, false) + 12 : 0)) {
    int k = lb.indexOf(" à ");
    if (lb == "Anniversaires") lb = "Annivers.";
    else if (lb == "Info trafic") lb = "Trafic";
    else if (lb == "Qualité de l'air") lb = "Air";
    else if (lb == "Fériés et vacances") lb = "Fériés";
    else if (k > 0) lb = lb.substring(k + 4);
  }
  if (r.length() && tw(upperFr(lb), 0, true) + tw(r, 0, false) + 34 > w) r = "";
  cardHead(x, y, w, h, g, lb, r);
  return y + 30;
}
void two(int x, int cy, Str a, Str b, int l, int al, int w, int l2 = -1) {
  if (l2 < 0) l2 = l;
  tx(x, cy - (lh(l2) - cap(l)) / 2 - 1, a, l, true, al, w);
  tx(x, cy + (lh(l) + cap(l2)) / 2 - 1, b, l2, false, al, w);
}
String Up(Str s) {
  if (!s.length()) return s;
  int k = (uint8_t)s[0] == 0xC3 ? 2 : 1;
  return upperFr(s.substring(0, k)) + s.substring(k);
}
String js(JsonVariant v) { return String((const char*)(v | "")); }
String joinDot(Str a, Str b) { return a.length() && b.length() ? a + " · " + b : a + b; }

// ------------------------------------------------------------------ les cases
struct TA { JsonObject d; int x, y, w, h, gw, gh; };
#define TILE_ARGS JsonObject d = A.d; const int x = A.x, y = A.y, w = A.w, h = A.h, gw = A.gw, gh = A.gh; (void)d; (void)x; (void)y; (void)w; (void)h; (void)gw; (void)gh

void line2(int cx, int base, Str a, Str b, int l, int w) {
  while (l > 0 && tw(a, l, true) + tw(b, l, false) + cap(l) * 2 / 5 > w) l--;
  int g = cap(l) * 2 / 5, wa = tw(a, l, true), x0 = cx - (wa + g + tw(b, l, false)) / 2;
  tx(x0, base, a, l, true);
  tx(x0 + wa + g, base, b, l);
}
void tClock(const TA& A) {
  TILE_ARGS;
  String t = js(d["time"]), city = js(d["city"]), dl = js(d["date_long"]), sh = js(d["date"]);
  bool away = city.length() && city != "Paris";
  if (!dl.length()) dl = sh;
  int sp = dl.indexOf(' '), s2 = sh.indexOf(' ');
  String day = away ? city : sp > 0 ? dl.substring(0, sp) : dl, rest = sp > 0 ? dl.substring(sp + 1) : String("");
  if (s2 > 0) sh = sh.substring(s2 + 1);
  int cx = x + w / 2, cy = y + h / 2;
  if (gh == 1) {
    if (gw == 1) { int c = numCap(t, 58, w + 14); num(cx, cy + c / 2, t, c, 1); return; }
    int c = numCap(t, 58, w * 62 / 100), rw = w - nw(t, c) - 16;
    num(x, cy + c / 2, t, c);
    if (gw == 4) { int W0 = tx(x + w, cy + 12, rest, 2, false, 2); tx(x + w - W0 - 10, cy + 12, day, 2, true, 2, rw - W0 - 10); }
    else two(x + w, cy, day, gw == 2 ? sh : rest, gw == 2 ? 0 : 1, 2, rw);
    return;
  }
  if ((gw == 1 && gh >= 3) || (gw == 2 && gh == 4)) {  // les heures au-dessus des minutes
    int k = t.indexOf(':'), foot = gw == 2 ? 44 : 58, mx = (h - foot - 26) / 2, c = numCap("00", mx < 184 ? mx : 184, w + 8), top = y + (h - foot - 2 * c - 22) / 2;
    num(cx, top + c, t.substring(0, k), c, 1);
    num(cx, top + 2 * c + 22, t.substring(k + 1), c, 1);
    if (gw == 1) two(cx, y + h - 28, day, sh, 0, 1, w); else line2(cx, y + h - 10, day, rest, 1, w);
    return;
  }
  if (gw == 4 && gh == 2) {
    int c = numCap(t, 116, w * 66 / 100), wk = d["week"] | 0, n = wk ? 3 : 2, b = cy - n * 19 + 31, rw = w - nw(t, c) - 16;
    num(x, cy + c / 2, t, c);
    tx(x + w, b, Up(day), 2, true, 2, rw);
    tx(x + w, b + 38, rest, 2, false, 2, rw);
    if (wk) tx(x + w, b + 74, String("semaine ") + wk, 1, false, 2);
    return;
  }
  int l = gw == 1 ? 0 : gw == 2 ? 1 : 2, foot = gw == 1 ? 54 : lh(l) + 6, c = numCap(t, h - foot - 14, w + 12);
  num(cx, y + (h - foot + c) / 2, t, c, 1);
  if (gw == 1) two(cx, y + h - 26, day, sh, 0, 1, w); else line2(cx, y + h - 8, day, rest, l, w);
}

String degS(JsonVariant v) { return String((int)lroundf(v.as<float>())) + "°"; }
void wxAt(Str n, int x, int y, int k) { if (n == "moon") pic("moon", x + 2 * k, y + 1, k > 1 ? 48 : 24); else iconWeather(n.c_str(), x, y, k); }
struct WxH { String a, i, t; int v; };
void wxStrip(const std::vector<WxH>& hrs, int x0, int y0, int w0, int h0, int n, int l) {
  int m = n < (int)hrs.size() ? n : hrs.size();
  if (!m) return;
  float cw = w0 / (float)m;
  int H0 = cap(l) * 2 + 46, t0 = y0 + (h0 > H0 ? (h0 - H0) / 2 : 0);
  for (int i = 0; i < m; i++) {
    int cx = x0 + (int)(i * cw + cw / 2);
    tx(cx, t0 + cap(l), hrs[i].a, l, false, 1, (int)cw);
    wxAt(hrs[i].i, cx - 15, t0 + cap(l) + 6, 1);
    tx(cx, t0 + H0, hrs[i].t, l, true, 1);
  }
}
void tWeather(const TA& A) {
  TILE_ARGS;
  JsonObject wd = d["weather"];
  String precip = js(d["precip"]), city = js(d["city"]), mode = js(d["mode"]);
  if (wd.isNull()) { int top = gh > 1 ? headT(x, y, w, h, 's', "Météo") : y; cardEmpty(x, y, w, h, top, gw == 1 ? "Indisponible" : "Météo indisponible"); return; }
  String T = degS(wd["temperature"]), ic = String((const char*)(wd["icon"] | "sun")), range = wd["day"].isNull() ? String("") : degS(wd["day"]["min"]) + " / " + degS(wd["day"]["max"]);
  bool halves = mode == "halves";
  std::vector<WxH> hrs;
  int idx = 0;
  for (JsonObject o : (halves ? wd["halves"] : wd["hourly"]).as<JsonArray>()) {
    if (halves || idx) {
      WxH q; q.a = halves ? String(idx ? "Après-midi" : "Matin") : js(o["label"]); q.i = String((const char*)(o["icon"] | "sun")); q.v = (int)lroundf(o["temperature"].as<float>()); q.t = String(q.v) + "°";
      if (!halves && q.a.length()) { int k = q.a.toInt(); if ((k >= 21 || k < 6) && (q.i == "sun" || q.i == "cloud-sun")) q.i = "moon"; }  // la nuit, le soleil devient une lune
      hrs.push_back(q);
    }
    idx++;
  }
  int IW = gw > 1 || 74 + nw(T, 42) <= w + 8 ? 74 : 42;  // le dessin en grand, sauf si la case est trop étroite
  auto hero = [&](int hx, int base, int c) { int k = IW > 50 ? 2 : 1; wxAt(ic, hx + (k == 2 && ic == "cloud-sun" ? 8 : 0), base - c / 2 - (k == 2 ? 28 : 17), k); num(hx + IW, base, T, c); return IW + nw(T, c); };
  if (gh == 1) {
    int cy = y + h / 2;
    if (gw == 1) { hero(x + (w - IW - nw(T, 42)) / 2, cy + 21, 42); return; }
    int W0 = hero(x, cy + 21, 42) + 18;
    if (gw == 2) { if (precip.length() && range.length()) two(x + w, cy, range, precip, 0, 2, w - W0); else tx(x + w, cy + 9, range.length() ? range : precip, 1, true, 2, w - W0); }
    else wxStrip(hrs, x + W0 + 10, y, w - W0 - 10, h, gw == 3 ? 4 : 6, 0);
    return;
  }
  bool here = d["here"] | true;
  int top = headT(x, y, w, h, 's', here || !city.length() ? String("Météo") : city, here && gw > 1 ? city : String(""));
  if (gw == 1) {
    hero(x, top + 50, 42);
    int b = top + 82;
    if (range.length()) { tx(x, b, range, 0, true, 0, w); b += 25; }
    if (precip.length()) { Lines ls; wrapTo(precip, 0, false, w, gh == 2 ? 2 : 1, ls, true); for (const String& s : ls) { tx(x, b, s, 0); b += 24; } }
    if (gh > 2) {
      int n = (int)hrs.size() < (gh == 3 ? 3 : 6) ? hrs.size() : gh == 3 ? 3 : 6, y0 = b - 8;
      float st = (y + h - y0) / (float)(n ? n : 1);
      for (int i = 0; i < n; i++) { int c = y0 + (int)(st * i + st / 2); tx(x, c + cap(0) / 2, hrs[i].a, 0, false, 0, 60); wxAt(hrs[i].i, x + w / 2 - 15, c - 15, 1); tx(x + w, c + cap(0) / 2, hrs[i].t, 0, true, 2); }
    }
    return;
  }
  int c = gh == 2 ? 42 : gh == 4 && gw > 2 ? 84 : 58, heroH = c + (gh == 2 ? 14 : 22), l = gw == 2 || gh == 2 ? 0 : 2;
  hero(x, top + heroH - 8, c);
  int rw = w - IW - nw(T, c) - 20, mid = top + heroH - 8 - c / 2;
  if (range.length() && precip.length()) two(x + w, mid, range, precip, l, 2, rw); else tx(x + w, mid + cap(l) / 2, range.length() ? range : precip, l, true, 2, rw);
  int mx = gw == 2 ? 5 : gw == 3 ? 7 : 8, n = (int)hrs.size() < mx ? hrs.size() : mx, y1 = top + heroH + 4;
  if (!n) return;
  if (gh == 2 || halves) { wxStrip(hrs, x, y1, w, y + h - y1, n, gh == 2 || gw == 2 ? 0 : 1); return; }
  int sl = gw == 2 ? 0 : 1, sh = cap(sl) * 2 + 60, ch = y + h - y1 - sh, lo = 99, hi = -99;  // la courbe des températures, puis les heures
  for (int i = 0; i < n; i++) { if (hrs[i].v < lo) lo = hrs[i].v; if (hrs[i].v > hi) hi = hrs[i].v; }
  float cw = w / (float)n;
  auto px = [&](int i) { return x + (int)(cw * i + cw / 2); };
  auto py = [&](int i) { return y1 + 10 + (int)((hi == lo ? 0.5f : (hi - hrs[i].v) / (float)(hi - lo)) * (ch - 22)); };
  for (int i = 0; i < n; i++) { if (i) segT(px(i - 1), py(i - 1), px(i), py(i)); disc(px(i), py(i), 6); }
  wxStrip(hrs, x, y + h - sh + 6, w, sh - 6, n, sl);
}

void tAgenda(const TA& A) {
  TILE_ARGS;
  JsonArray ev = d["events"];
  String td = gw > 1 ? js(d["today"]) : String("");
  if (!ev.size()) { int top = gh > 1 ? headT(x, y, w, h, 'c', "Agenda", td) : y - 4; cardEmpty(x, y, w, h, top, "Rien de prévu"); return; }
  auto row = [](JsonObject e) { Row r; r.t = js(e["time"]); r.dot = !r.t.length(); r.l = js(e["title"]); return r; };
  if (gh == 1) {
    if (gw == 1) {
      JsonObject e = ev[0]; String a = js(e["time"]); if (!a.length()) a = js(e["day"]); if (!a.length()) a = "Journée";
      Lines ls; wrapTo(js(e["title"]), 1, false, w, 1, ls, true); two(x + w / 2, y + h / 2, a, ls.size() ? ls[0] : String(""), 1, 1, w); return;
    }
    Rows r;
    for (JsonObject e : ev) { if (r.size() == 2) break; Row q = row(e); String dy = js(e["day"]); q.t = dy.length() ? dy + (q.t.length() ? " " + q.t : String("")) : q.t.length() ? q.t : String("Journée"); q.dot = false; r.push_back(q); }
    listAt(r, x, y, w, h, 1);
    return;
  }
  int top = headT(x, y, w, h, 'c', "Agenda", td), H0 = y + h - top, nT = 0, nL = 0, tom = 0;
  for (JsonObject e : ev) { String q = js(e["day"]); if (!q.length()) nT++; else { nL++; if (q == "Demain") tom++; } }
  if (gw == 1) {
    std::vector<Fine> f;
    size_t n = gh == 2 ? 2 : gh == 3 ? 3 : 4;
    for (JsonObject e : ev) {
      if (f.size() == n) break;
      String t = js(e["time"]), q = js(e["day"]), ti = js(e["title"]);
      if (!q.length()) f.push_back({t.length() ? t : String("Journée"), ti, ""}); else f.push_back({q, t.length() ? ti + " à " + t : ti, ""});
    }
    fine(f, x, top, w, H0, gh == 3 && nT >= 3 && tom ? String("Demain : ") + tom : String(""));
    return;
  }
  Rows a, b;
  if (!nT) { Row r; r.l = "Rien aujourd'hui"; a.push_back(r); }
  String cur = "";
  for (JsonObject e : ev) {
    String q = js(e["day"]);
    Rows& o = q.length() ? b : a;
    if (q != cur) { cur = q; o.push_back(secRow(q)); }
    o.push_back(row(e));
  }
  if (gw == 4 && gh == 2 && nL) { cols(part(a, 0, 3), part(b, 0, 3), x, top, w, H0, 2); return; }
  for (const Row& r : b) a.push_back(r);
  listAt(part(a, 0, gh == 2 ? 3 : gh == 3 ? 6 : 9), x, top, w, H0, gw >= 3 ? 2 : 1);
}

static const char* const MO14[12] = {"janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."};
static const char* const ML14[12] = {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"};
void tBirthday(const TA& A) {
  TILE_ARGS;
  JsonArray nx = d["next"];
  int cy = y + h / 2;
  if (!nx.size()) { int top = gh > 1 ? headT(x, y, w, h, 'b', "Anniversaires") : y - 4; cardEmpty(x, y, w, h, top, "Aucun à venir"); return; }
  auto mo = [](JsonObject o) { int m = o["month"] | 1; return m < 1 || m > 12 ? 0 : m - 1; };
  auto date = [&](JsonObject o) { return String((int)(o["day"] | 1)) + " " + MO14[mo(o)]; };
  auto age = [](JsonObject o) { int a = o["age"] | 0; return a ? String(a) + " ans" : String(""); };
  auto inD = [](int n) { return n == 0 ? String("aujourd'hui") : n == 1 ? String("demain") : String(n) + " jours"; };
  JsonObject b = nx[0];
  int days = b["days"] | 0;
  String name = js(b["name"]);
  if (gh == 1) {
    if (gw == 1) { two(x + w / 2, cy, name, inD(days), 1, 1, w); return; }
    pic("cake", x, cy - 24, 48);
    int l = gw == 2 ? 0 : 1, r1 = tw(date(b), l, true), r2 = tw(inD(days), l, false), rw = r1 > r2 ? r1 : r2;
    two(x + w, cy, date(b), days > 1 ? String(days) + " j" : inD(days), l, 2, rw);
    if (gw == 2) two(x + 62, cy, name, age(b), 1, 0, w - rw - 76, 0);
    else {
      int W0 = tx(x + 62, cy - 8, name, 1, true, 0, w - rw - 76);
      if (age(b).length()) tx(x + 62 + W0 + 6, cy - 8, String("· ") + age(b), 1, false, 0, w - rw - 84 - W0);
      if (nx.size() > 1) tx(x + 62, cy + 24, String("Puis ") + js(nx[1]["name"]) + ", le " + date(nx[1]), 1, false, 0, w - rw - 76);
    }
    return;
  }
  int top = headT(x, y, w, h, 'b', "Anniversaires"), H0 = y + h - top;
  Rows rows;
  if (gw == 1) {
    size_t n = gh == 2 ? 2 : gh == 3 ? 4 : 6;
    for (JsonObject o : nx) { if (rows.size() == n) break; Row r; int k = o["days"] | 0; r.l = js(o["name"]); r.b = true; r.s = k > 1 ? date(o) : inD(k); rows.push_back(r); }
    listAt(rows, x, top, w, H0, 1);
    return;
  }
  bool half = gw == 4 && gh == 2, big = days > 1;
  int wh = half ? (w - 54) / 2 : w, L = gh == 2 ? (gw == 2 ? 2 : 3) : gw == 2 ? 3 : 4, c = gh == 2 || gw == 2 ? 42 : 58, ls = L >= 4 ? 2 : L == 3 && !half ? 1 : 0;
  int hh = (L > 2 ? lh(L) * 86 / 100 : lh(L)) + lh(ls), t0 = half ? top + (H0 - hh) / 2 : top, nR = big ? nw(String(days), c) + tw("jours", ls, true) + 10 : tw(inD(days), 1, true);
  tx(x, t0 + cap(L) + 8, name, L, true, 0, wh - nR - 12);
  String s1 = age(b), s2 = wh > 400 ? String("le ") + (int)(b["day"] | 1) + " " + ML14[mo(b)] : date(b);
  tx(x, t0 + cap(L) + 8 + lh(ls) + 2, s1.length() ? s1 + ", " + s2 : s2, ls, false, 0, wh - (half ? nR + 10 : gw == 2 ? nR + 6 : nR));
  if (big) numU(x + wh, t0 + hh / 2 + c / 2, String(days), c, "jours", ls, 2); else tx(x + wh, t0 + hh / 2 + 9, inD(days), 1, true, 2);
  size_t n = gh == 2 ? (half ? 3 : 2) : gh == 3 ? 3 : 5;
  for (size_t i = 1; i < nx.size() && rows.size() < n; i++) { Row r; r.l = js(nx[i]["name"]); r.b = true; if (gw > 2) r.mid = age(nx[i]); r.r = date(nx[i]); rows.push_back(r); }
  if (!rows.size()) return;
  if (half) { barV(x + wh + 26, top, H0); listAt(rows, x + wh + 54, top, wh, H0, 1); return; }
  if (gh > 2) bx(x, t0 + hh + 8, w, 2);
  int o = gh > 2 ? 14 : 4;
  listAt(rows, x, t0 + hh + o, w, y + h - t0 - hh - o, gh == 2 ? (gw == 3 ? 1 : 0) : gw == 2 ? 1 : 2);
}

void tMonth(const TA& A) {
  TILE_ARGS;
  static const char* const LET[7] = {"L", "M", "M", "J", "V", "S", "D"};
  static const char* const D3[7] = {"lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."};
  int today = d["today"] | 1, first = d["first_weekday"] | 0, n = d["days"] | 30, m0 = (d["month"] | 1) - 1;
  String label = Up(js(d["label"]));
  auto marked = [&](int k) { for (JsonVariant v : d["marks"].as<JsonArray>()) if ((int)v == k) return true; for (JsonVariant v : d["birthdays"].as<JsonArray>()) if ((int)v == k) return true; return false; };
  auto wdOf = [&](int k) { return (first + k - 1) % 7; };
  auto grid = [&](int x0, int y0, int w0, int h0, int max) {
    int rows = (first + n + 6) / 7, l = max;
    float cw = w0 / 7.0f, rh = h0 / (float)(rows + 1);
    while (l > 0 && (cap(l) + 18 > rh || tw("28", l, true) + 14 > cw)) l--;
    int R = cap(l) + 2;
    if (R > rh / 2) R = rh / 2;
    if (R > cw / 2) R = cw / 2;
    for (int i = 0; i < 7; i++) tx(x0 + (int)(cw * i + cw / 2), y0 + (int)(rh / 2) + cap(l) / 2, LET[i], l, true, 1);
    for (int k = 1; k <= n; k++) {
      int p = first + k - 1, cx = x0 + (int)(cw * (p % 7) + cw / 2), cy = y0 + (int)(rh * (p / 7 + 1) + rh / 2);
      if (k == today) disc(cx, cy, R);
      tx(cx, cy + cap(l) / 2, String(k), l, k == today, 1, 0, k == today);
      if (k != today && marked(k)) disc(cx, cy + cap(l) / 2 + 6, 2);
    }
  };
  if (gh == 1) {
    if (gw == 1) {
      String s = String(today), a = D3[wdOf(today)], b = MO14[m0 < 0 || m0 > 11 ? 0 : m0];
      int W0 = nw(s, 42), w1 = tw(a, 0, true), w2 = tw(b, 0, false), W2 = w1 > w2 ? w1 : w2, x0 = x + (w - W0 - 10 - W2) / 2;
      num(x0, y + h / 2 + 21, s, 42);
      two(x0 + W0 + 10, y + h / 2, a, b, 0, 0, W2 + 4);
      return;
    }
    int l = gw == 2 ? 0 : 1, cy = y + h * 66 / 100;
    float cw = w / 7.0f;
    for (int i = 0; i < 7; i++) {
      int k = today - wdOf(today) + i, cx = x + (int)(cw * i + cw / 2);
      tx(cx, y + h * 16 / 100 + 9, LET[i], 0, false, 1);
      if (k < 1 || k > n) continue;
      if (k == today) disc(cx, cy, cap(l) + 4);
      tx(cx, cy + cap(l) / 2, String(k), l, true, 1, 0, k == today);
      if (k != today && marked(k)) disc(cx, cy + cap(l) / 2 + 7, 2);
    }
    return;
  }
  if (gw == 1) {
    int sp = label.indexOf(' '), top = headT(x, y, w, h, 0, sp > 0 ? label.substring(0, sp) : label), m = gh == 2 ? 3 : gh == 3 ? 5 : 7;
    Rows r;
    for (int i = 0; i < m; i++) { int k = today + i; Row q; q.t = String(k > n ? k - n : k); q.l = D3[(wdOf(today) + i) % 7]; q.inv = i == 0; if (i && k <= n && marked(k)) q.r = "•"; r.push_back(q); }
    listAt(r, x, top, w, y + h - top, 1);
    return;
  }
  JsonArray nx = d["next"];
  if (gh == 2 && gw > 2 && nx.size()) {  // le mois à gauche, les deux prochains rendez-vous à droite
    int cw = gw == 3 ? (w - 40) * 58 / 100 : (w - 54) * 52 / 100;
    grid(x, y - 4, cw, h + 6, 0);
    barV(x + cw + 20, y + 4, h - 4);
    Rows r;
    for (JsonObject e : nx) { r.push_back(secRow(js(e["d"]))); Row q; q.l = js(e["t"]); r.push_back(q); }
    listAt(r, x + cw + 42, y, w - cw - 42, h, 1);
    return;
  }
  if (gh == 2) { grid(x, y - 4, w, h + 6, 0); return; }
  int top = headT(x, y, w, h, 'c', label);
  grid(x, top, w, y + h - top + 4, gw == 4 && gh == 4 ? 2 : gw == 2 && gh == 3 ? 0 : 1);
}

void tTodo(const TA& A) {
  TILE_ARGS;
  Rows rows, open;
  for (JsonObject o : d["rows"].as<JsonArray>()) { Row r; r.c = (o["c"] | 0) == 1; r.l = js(o["l"]); if (gw > 1) r.r = js(o["r"]); rows.push_back(r); if (!r.c) open.push_back(r); }
  int left = d["left"] | (int)open.size();
  if (gh == 1 && gw == 1) { String s = String(left); int W0 = nw(s, 42), x0 = x + (w - W0 - 10 - tw("faire", 0, false)) / 2; num(x0, y + h / 2 + 21, s, 42); tx(x0 + W0 + 10, y + h / 2 - 5, "à", 0); tx(x0 + W0 + 10, y + h / 2 + 19, "faire", 0); return; }
  int top = gh > 1 ? headT(x, y, w, h, 't', String((const char*)(d["label"] | "À faire")), gw > 1 ? js(d["right"]) : String("")) : y, H0 = y + h - top;
  if (!rows.size() || (gh == 1 && !open.size())) { cardEmpty(x, y, w, h, gh > 1 ? top : y - 4, rows.size() ? "Tout est fait" : gw == 1 ? "Rien à faire" : (d["empty"] | "Rien à faire")); return; }
  if (gh == 1) { if (gw == 4 && open.size() > 2) cols(part(open, 0, 2), part(open, 2, 4), x, top, w, H0, 1); else listAt(part(open, 0, 2), x, top, w, H0, 1); return; }
  if (gw == 4 && gh == 2 && rows.size() > 3) { cols(part(rows, 0, 2), part(rows, 2, 4), x, top, w, H0, 2); return; }
  listAt(part(rows, 0, gh == 2 ? 3 : gh == 3 ? 5 : gw == 1 ? 6 : 7), x, top, w, H0, gw >= 3 ? 2 : gw == 2 ? 1 : 0);
}

void tChores(const TA& A) {
  TILE_ARGS;
  struct Ch { String l, r, i; int n; };
  std::vector<Ch> live, nxt, all;
  bool any = false, old = d["list"].isNull();
  for (JsonObject o : (old ? d["rows"] : d["list"]).as<JsonArray>()) {
    any = true;
    Ch c; c.l = js(o["l"]); c.r = js(o["r"]); c.i = String((const char*)(o["i"] | "check")); c.n = old ? (c.r.length() ? 1 : 0) : (o["n"] | 0);
    if (!c.r.length()) c.r = "aujourd'hui";
    if (c.n) nxt.push_back(c); else if ((o["c"] | 0) != 1) live.push_back(c);
  }
  all = live;
  for (const Ch& c : nxt) all.push_back(c);
  auto row = [](const Ch& c, bool b, bool rr = true) { Row r; r.p = "check"; for (const Pic14& q : PICS14) if (c.i == q.name) r.p = q.name; r.l = c.l; r.b = b; if (rr) r.r = c.r; return r; };
  int top = gh > 1 ? headT(x, y, w, h, 'k', String((const char*)(d["label"] | "Maison"))) : y, H0 = y + h - top;
  if (!all.size()) { cardEmpty(x, y, w, h, gh > 1 ? top : y - 4, any ? "Tout est fait" : gw == 1 ? "Rien à faire" : (d["empty"] | "Rien à faire")); return; }
  Rows r;
  if (gh == 1) {
    if (gw == 1) { String t = all[0].n ? all[0].r : String("auj."); int t0 = tw(t, 0, true), W0 = t0 < w - 58 ? t0 : w - 58, x0 = x + (w - 58 - W0) / 2; pic(all[0].i.c_str(), x0, y + h / 2 - 24, 48); tx(x0 + 58, y + h / 2 + 7, t, 0, true, 0, w - 58); return; }
    for (size_t i = 0; i < 2 && i < all.size(); i++) r.push_back(row(all[i], true));
    listAt(r, x, top, w, H0, 1);
    return;
  }
  if (gw == 1) {
    std::vector<Fine> f;
    size_t n = gh == 4 ? 3 : 2;
    for (size_t i = 0; i < n && i < all.size(); i++) f.push_back(gh == 2 ? Fine{"", all[i].l, all[i].r} : Fine{Up(all[i].n ? all[i].r : String("aujourd'hui")), all[i].l, ""});
    int more = (int)all.size() - (int)n;
    fine(f, x, top, w, H0, gh == 4 && more > 0 ? String("puis ") + more + (more > 1 ? " autres" : " autre") : String(""));
    return;
  }
  if (gw == 4 && gh == 2 && live.size() && nxt.size()) {
    Rows b;
    r.push_back(secRow("Aujourd'hui")); b.push_back(secRow("Ensuite"));
    for (size_t i = 0; i < 2 && i < live.size(); i++) r.push_back(row(live[i], true, false));
    for (size_t i = 0; i < 3 && i < nxt.size(); i++) b.push_back(row(nxt[i], false));
    cols(r, b, x, top, w, H0, 2);
    return;
  }
  for (size_t i = 0; i < (gh == 2 ? 3 : 4) && i < live.size(); i++) r.push_back(row(live[i], true));
  if (gh > 2 && live.size() && nxt.size()) r.push_back(secRow("Ensuite"));
  for (const Ch& c : nxt) r.push_back(row(c, false));
  listAt(part(r, 0, gh == 2 ? 3 : gh == 3 ? 6 : 8), x, top, w, H0, gw > 2 ? 2 : 1);
}

void tMail(const TA& A, bool msg) {
  TILE_ARGS;
  Rows rows;
  for (JsonObject o : d["rows"].as<JsonArray>()) { Row r; r.l = js(o["l"]); r.b = true; r.r = js(o["r"]); r.s = js(o["s"]); rows.push_back(r); }
  int n = d["count"] | (int)rows.size();
  if (gh == 1 && gw == 1) { String s = String(n); int x0 = x + (w - 60 - nw(s, 42)) / 2; pic(msg ? "message" : "mail", x0, y + h / 2 - 24, 48); num(x0 + 60, y + h / 2 + 21, s, 42); return; }
  int top = gh > 1 ? headT(x, y, w, h, msg ? 'n' : 'e', String((const char*)(d["label"] | "Mails")), gw == 1 ? (n ? String(n) : String("")) : js(d["right"])) : y, H0 = y + h - top;
  if (!rows.size()) { cardEmpty(x, y, w, h, gh > 1 ? top : y - 4, gw == 1 ? "Aucun" : (d["empty"] | "Aucun non lu")); return; }
  if (gh == 1) { if (gw == 4 && rows.size() > 1) cols(part(rows, 0, 1), part(rows, 1, 2), x, top, w, H0, 1); else listAt(part(rows, 0, 1), x, top, w, H0, 1); return; }
  if (gw == 1) {
    std::vector<Fine> f;
    size_t m = gh == 2 ? 1 : gh == 3 ? 2 : 3;
    for (size_t i = 0; i < m && i < rows.size(); i++) { int sp = rows[i].l.indexOf(' '); f.push_back({sp > 0 ? rows[i].l.substring(0, sp) : rows[i].l, rows[i].s, gh > 2 ? rows[i].r : String("")}); }
    fine(f, x, top, w, H0);
    return;
  }
  if (gw == 4 && gh == 2 && rows.size() > 2) { cols(part(rows, 0, 2), part(rows, 2, 4), x, top, w, H0, 1); return; }
  listAt(part(rows, 0, gh == 2 ? 2 : gh == 3 ? 4 : 5), x, top, w, H0, gw > 2 ? 2 : 1);
}

void tAlerts(const TA& A) {
  TILE_ARGS;
  struct Al { String code, mode, k, t, s, w; };
  std::vector<Al> ls;
  int bad = 0, cy = y + h / 2;
  if (!d["lines"].isNull()) for (JsonObject o : d["lines"].as<JsonArray>()) ls.push_back({js(o["code"]), js(o["mode"]), js(o["k"]), js(o["t"]), js(o["s"]), js(o["w"])});
  else for (JsonObject o : d["items"].as<JsonArray>()) { bool wk = o["kind"] == "travaux"; String c = js(o["line_codes"][0]); ls.push_back({c.length() ? c : String("!"), "metro", wk ? "Travaux" : "Perturbé", wk ? "Travaux" : "Trafic perturbé", alertText(o), ""}); }
  for (const Al& a : ls) if (a.k != "Normal") bad++;
  int top = gh > 1 ? headT(x, y, w, h, 'a', "Info trafic", gw > 1 && bad ? String(bad) + " en cours" : String("")) : y, H0 = y + h - top;
  if (!ls.size() || (gh == 1 && !bad)) {
    if (gh == 1) { if (gw == 1) two(x + w / 2, cy, "Trafic", "normal", 1, 1, w); else two(x, cy, "Trafic normal", "sur vos lignes", 1, 0, w, 0); return; }
    tx(x, top + 34, gw == 1 ? "Normal" : "Trafic normal", 1, true, 0, w);
    return;
  }
  auto row = [](const Al& a, bool s) { Row r; r.bc = a.code; r.bm = a.mode; r.l = a.t; r.b = a.k != "Normal"; if (s && r.b) r.s = a.s; r.wr = true; return r; };
  Rows r, q;
  if (gh == 1) {
    const Al* a = &ls[0];
    for (const Al& k : ls) if (k.k != "Normal") { a = &k; break; }
    if (gw == 1) { int x0 = x + (w - 46 - bdW(a->code, a->mode, 1)) / 2; pic("alert", x0, cy - 16, 32); bd(x0 + 46, cy, a->code, a->mode, 1); return; }
    if (gw == 2) { int W0 = bd(x, cy, a->code, a->mode, 1) + 14; two(x + W0, cy, a->k, a->w.length() ? a->w : a->s, 1, 0, w - W0, 0); return; }
    r.push_back(row(*a, true));
    listAt(r, x, top, w, H0, 2);
    return;
  }
  size_t n = gh == 2 ? 3 : 4;
  if (gw == 1) { for (size_t i = 0; i < n && i < ls.size(); i++) { Row k; k.bc = ls[i].code; k.bm = ls[i].mode; k.l = ls[i].k; r.push_back(k); } listAt(r, x, top, w, H0, 1); return; }
  if (gw == 4 && ls.size() > 1) { for (size_t i = 0; i < ls.size(); i++) (i % 2 ? q : r).push_back(row(ls[i], true)); cols(r, q, x, top, w, H0, gh == 2 ? 1 : 2); return; }
  for (size_t i = 0; i < n && i < ls.size(); i++) r.push_back(row(ls[i], gh > 2 || ls.size() == 1));
  listAt(r, x, top, w, H0, gh == 2 || gw == 2 ? 1 : 2);
}

void tVelib(const TA& A) {
  TILE_ARGS;
  JsonObject s = d["station"];
  int cy = y + h / 2;
  if (s.isNull() || !(s["ok"] | true)) { int top = gh > 1 ? headT(x, y, w, h, 'v', "Vélib'") : y - 4; cardEmpty(x, y, w, h, top, !s.isNull() ? "Fermée" : gw == 1 ? "À choisir" : "Choisissez une station"); return; }
  int m = s["mechanical"] | 0, e = s["ebike"] | 0, p = s["docks"] | 0, n = m + e;
  String N = String(n), u = n > 1 ? "vélos" : "vélo", name = js(s["name"]), E1 = String(e) + " élec.", P1 = String(p) + " places";
  if (gh == 1) {
    if (gw == 1) { int x0 = x + (w - 60 - nw(N, 42)) / 2; pic("bike", x0, cy - 24, 48); num(x0 + 60, cy + 21, N, 42); return; }
    int W0 = numU(x, cy + 21, N, 42, u, 1) + 16;
    if (gw == 2) { tx(x + w, cy - 5, E1, 0, false, 2, w - W0); tx(x + w, cy + 20, P1, 0, false, 2, w - W0); }
    else two(x + w, cy, name, E1 + " · " + P1, 1, 2, w - W0);
    return;
  }
  int top = headT(x, y, w, h, 'v', "Vélib'", gw > 1 ? name : String("")), H0 = y + h - top;
  Rows r(3);
  const char *I[3] = {"bike", "zap", "parking"}, *La[3] = {"Mécaniques", "Électriques", "Places libres"}, *Lb[3] = {"Méca.", "Élec.", "Places"};
  int V[3] = {m, e, p};
  for (int i = 0; i < 3; i++) { if (gw > 1) r[i].p = I[i]; r[i].l = gw == 1 ? Lb[i] : La[i]; r[i].r = String(V[i]); r[i].rb = true; }
  if (gw > 2 && gh == 2) { int c = numCap(N, 116, 200), lw = gw == 4 ? 330 : 236; numU(x, top + (H0 + c) / 2, N, c, u, gw == 4 ? 4 : 2); listAt(r, x + w - lw, top, lw, H0, 1); return; }
  int c = gh == 2 ? 42 : gh == 3 || gw == 1 ? 84 : 116;
  if (gw == 1) num(x, top + c + 8, N, c); else numU(x, top + c + 8, N, c, u, gh == 2 ? 1 : gh == 3 ? 3 : 5);
  int y1 = top + c + (gh == 2 ? 10 : 22);
  listAt(r, x, y1, w, y + h - y1, gw == 1 || gh == 2 ? 0 : 2);
}

void tCountdown(const TA& A) {
  TILE_ARGS;
  String T = String((const char*)(d["title"] | "Compte à rebours")), dt = js(d["date"]), dl = js(d["date_long"]);
  if (!dl.length()) dl = dt;
  bool none = d["days"].isNull();
  int days = d["days"] | 0, cy = y + h / 2, cx = x + w / 2;
  if (none || days <= 0) {
    int top = gh > 1 ? headT(x, y, w, h, 'g', T) : y - 4;
    String s = none ? "Choisissez une date" : days == 0 ? "C'est aujourd'hui !" : "C'est passé";
    if (gh == 1) { if (none || gw == 1) cardEmpty(x, y, w, h, top, gw == 1 && !none && !days ? "Aujourd'hui" : s.c_str()); else two(x, cy, T, s, 1, 0, w); return; }
    Lines ls;
    int l = 4;
    for (; l > 0; l--) if (wrapTo(s, l, true, w, 4, ls, false) && (int)ls.size() * lh(l) <= y + h - top) break;
    if (l == 0) wrapTo(s, 0, true, w, 4, ls, true);
    int t0 = top + (y + h - top - (int)ls.size() * lh(l)) / 2;
    for (size_t i = 0; i < ls.size(); i++) tx(cx, t0 + i * lh(l) + (lh(l) + cap(l)) / 2, ls[i], l, true, 1);
    return;
  }
  String N = String(days), u = days > 1 ? "jours" : "jour";
  if (gh == 1) {
    if (gw == 1) { numU(cx, cy + 21, N, 42, nw(N, 42) + tw(u, 1, true) + 10 <= w ? u : String("j"), 1, 1); return; }
    int c = numCap(N, 58, w * 2 / 5), W0 = numU(x + w, cy + c / 2, N, c, "j", 1, 2) + 16;
    two(x, cy, T, dt, gw == 2 ? (tw(T, 1, true) <= w - W0 ? 1 : 0) : 2, 0, w - W0, gw == 2 ? 0 : 1);
    return;
  }
  if (gw == 4 && gh == 2) {
    int c = numCap(N, 116, w * 42 / 100), W0 = numU(x + w, cy + c / 2, N, c, u, 3, 2) + 20;
    pic("hourglass", x, cy - 72, 32);
    tx(x, cy + 6, T, 2, true, 0, w - W0);
    tx(x, cy + 48, dl, 2, false, 0, w - W0);
    return;
  }
  int top = headT(x, y, w, h, 'g', T), l = gw == 1 ? 0 : gw == 2 ? (gh > 2 ? 1 : 0) : 2, foot = gw == 1 ? 52 : lh(l) + 4, H0 = y + h - top - foot, c = 42, lu = 1;
  for (int k : NCAPS) {
    if (gh == 2 && gw == 2 && k > 58) continue;
    int q = k >= 150 ? 5 : k >= 100 ? 4 : k >= 80 ? 3 : 1;
    if (k <= H0 - 12 && nw(N, k) + (gw > 1 ? tw(u, q, true) + 10 : 0) <= w) { c = k; lu = q; break; }
  }
  if (gw == 1) { int sp = dt.lastIndexOf(' '); num(cx, top + (H0 + c) / 2, N, c, 1); two(cx, y + h - 25, u, sp > 0 ? dt.substring(0, sp) : dt, 0, 1, w); return; }
  numU(cx, top + (H0 + c) / 2, N, c, u, lu, 1);
  tx(cx, y + h - 8, dl, l, false, 1, w);
}

void tSky(const TA& A) {
  TILE_ARGS;
  JsonObject sun = d["sun"], moon = d["moon"];
  String len = js(d["day_length"]), rise = js(sun["rise"]), set = js(sun["set"]);
  int dlt = d["delta"] | 0, cx = x + w / 2, cy = y + h / 2;
  if (sun.isNull()) { int top = gh > 1 ? headT(x, y, w, h, 'u', "Ciel") : y - 4; cardEmpty(x, y, w, h, top, gw == 1 ? "Sans adresse" : "Choisissez une adresse"); return; }
  String pct = moon["illumination"].isNull() ? js(moon["name"]) : String((int)lroundf(moon["illumination"].as<float>() * 100)) + " %";
  auto pair = [&](int x0, int base, int w0, int l) {  // lever à gauche, coucher à droite
    int s = picS(l), t = base - cap(l) / 2 - s / 2;
    pic("sunrise", x0, t, s); tx(x0 + s + 8, base, rise, l, true);
    pic("sunset", x0 + w0 - s, t, s); tx(x0 + w0 - s - 8, base, set, l, true, 2);
  };
  if (gh == 1) {
    if (gw == 1) { for (int k = 0; k < 2; k++) { String s = k ? set : rise; int b = cy + (k ? 28 : -8), x0 = x + (w - 32 - tw(s, 1, true)) / 2; pic(k ? "sunset" : "sunrise", x0, b - 21, 24); tx(x0 + 32, b, s, 1, true); } return; }
    if (gw == 2) { pair(x, cy - (len.length() ? 4 : -9), w, 1); if (len.length()) tx(cx, cy + 28, len + " de jour", 0, false, 1, w); return; }
    pair(x, cy + 12, w, 2);
    if (len.length()) tx(cx, cy + 9, len + " de jour", gw == 3 ? 0 : 1, false, 1, w - 330);
    return;
  }
  int top = headT(x, y, w, h, 'u', "Ciel", gh == 2 && gw != 1 && gw != 4 ? len : String(""));
  Rows info;
  auto add = [&](const char* p, Str a, Str b) { Row r; r.p = p; r.l = a; r.r = b; r.rb = true; info.push_back(r); };
  if (gw == 1) {
    for (int k = 0; k < 2; k++) { Row r; r.p = k ? "sunset" : "sunrise"; r.l = k ? set : rise; r.b = true; info.push_back(r); }
    if (gh > 2) { if (len.length()) add("sun", len, ""); if (!moon.isNull()) add("moon", pct, ""); }
    if (gh > 3 && js(moon["name"]).length()) { Row r; r.l = "Lune"; r.b = true; r.s = js(moon["name"]); r.s[0] = tolower(r.s[0]); r.wr = true; info.push_back(r); }
    listAt(info, x, top, w, y + h - top, 1);
    return;
  }
  if (len.length()) add("sun", "Durée du jour", len);
  if (!moon.isNull()) add("moon", "Lune", pct);
  bool half = gw == 4 && gh == 2;
  int w0 = half ? (w - 54) / 2 : w, lp = half || gh == 2 ? 1 : gw == 4 ? 3 : gw == 3 ? 2 : 1, a = gh == 2 ? y + h - top - 58 : gh == 3 ? (gw == 2 ? 74 : 78) : gw == 2 ? 130 : 150;
  {  // l'arc du soleil : des points, l'horizon, et le soleil à sa place (rien la nuit)
    int y0 = top + 8, n = w0 / 13;
    auto px = [&](float t) { return x + 10 + (int)((w0 - 20) * t); };
    auto py = [&](float t) { return y0 + a - (int)(4 * a * t * (1 - t)); };
    bool on = !d["p"].isNull();
    float p = d["p"] | 0.0f;
    int r = a * 12 / 100;
    if (r < 9) r = 9;
    if (r > 13) r = 13;
    for (int i = 0; i <= n; i++) { float t = i / (float)n; int qx = px(t), qy = py(t), dx = qx - px(p), dy = qy - py(p); if (!on || dx * dx + dy * dy > (r + 5) * (r + 5)) display.fillRect(qx - 1, qy - 1, 3, 3, INK); }
    bx(x, y0 + a + 4, w0, 3);
    if (on) disc(px(p), py(p), r);
  }
  int pb = top + 8 + a + 14 + (lp == 3 ? 36 : 30);
  pair(x, pb, w0, lp);
  if (half) { barV(x + w0 + 26, top, y + h - top); listAt(info, x + w0 + 54, top, w - w0 - 54, y + h - top, 1); return; }
  if (gh == 2) return;
  bx(x, pb + 14, w, 2);
  add("trend", "Depuis hier", dlt ? String(dlt > 0 ? "+" : "") + dlt + " min" : String("même durée"));
  listAt(info, x, pb + 20, w, y + h - pb - 20, gw == 2 ? 0 : gh == 3 ? 1 : gw == 4 ? 2 : 1);
}

void tAir(const TA& A) {
  TILE_ARGS;
  String word = js(d["hero"]), pol = js(d["pollen"]);
  int lv = d["level"] | 0, cy = y + h / 2;
  if (!word.length()) { int top = gh > 1 ? headT(x, y, w, h, 'w', "Qualité de l'air") : y - 4; cardEmpty(x, y, w, h, top, gw == 1 ? "Indisponible" : (d["empty"] | "Indisponible")); return; }
  auto gauge = [&](int x0, int y0, int w0, int t) { float s = (w0 - 25) / 6.0f; for (int i = 0; i < 6 && lv; i++) bx(x0 + (int)(i * (s + 5)), y0, (int)s, t, 5, i < lv); };
  Rows r;
  for (JsonObject o : (d["parts"].isNull() ? d["rows"] : d["parts"]).as<JsonArray>()) { Row k; k.l = gw == 1 && js(o["s"]).length() ? js(o["s"]) : js(o["l"]); k.r = js(o["r"]); if (gw == 1 && k.r == "aucun") k.r = "0"; k.rb = true; r.push_back(k); }
  if (gh == 1) {
    if (gw == 1) { int t0 = tw(word, 1, true), W0 = t0 < w - 32 ? t0 : w - 32, x0 = x + (w - 32 - W0) / 2; pic("wind", x0, cy - 31, 24); tx(x0 + 32, cy - 10, word, 1, true, 0, w - 32); gauge(x, cy + 12, w, 14); return; }
    int l = gw == 2 && tw(word, 2, true) > w * 2 / 5 ? 1 : 2;
    pic("wind", x, cy - 16, 32);
    int W0 = 66 + tx(x + 42, cy + cap(l) / 2, word, l, true, 0, w / 2);
    gauge(x + W0, cy - 24, w - W0, 18);
    tx(x + W0, cy + 24, gw == 2 ? Up(pol) : joinDot(lv ? String("Indice ") + lv + " sur 6" : String(""), pol), 0, false, 0, w - W0);
    return;
  }
  int top = headT(x, y, w, h, 'w', "Qualité de l'air", gw > 1 && lv ? String(lv) + " sur 6" : String("")), H0 = y + h - top;
  auto fit = [&](int max, int W0) { int l = max; while (l > 0 && tw(word, l, true) > W0) l--; return l; };
  if (gw == 1) { int l = fit(2, w), c = cap(l), y1 = top + c + 44; tx(x, top + c + 10, word, l, true); gauge(x, top + c + 24, w, 16); listAt(gh == 2 ? part(r, (int)r.size() - 1, r.size()) : r, x, y1, w, y + h - y1, 0); return; }
  if (gh == 2 && gw == 4) { int W0 = (w - 54) / 2, l = fit(4, W0), t0 = top + (H0 - cap(l) - 44) / 2; tx(x, t0 + cap(l), word, l, true); gauge(x, t0 + cap(l) + 20, W0, 24); barV(x + W0 + 26, top, H0); listAt(r, x + W0 + 54, top, W0, H0, 1); return; }
  if (gh == 2) { int l = fit(3, w / 2), W0 = tx(x, top + 38, word, l, true); gauge(x + W0 + 20, top + 38 - cap(l) / 2 - 10, w - W0 - 20, 20); listAt(gw == 2 ? part(r, 0, 2) : r, x, top + 50, w, H0 - 50, 0); return; }
  int l = fit(gw == 2 && gh == 3 ? 4 : 5, w), g = gh == 3 ? 22 : 32, c = cap(l), y1 = top + c + 34 + g;
  tx(x, top + c + 10, word, l, true);
  gauge(x, top + c + 28, w, g);
  listAt(r, x, y1, w, y + h - y1, 2);
}

void tHoliday(const TA& A) {
  TILE_ARGS;
  JsonArray ls = d["list"];
  int cy = y + h / 2;
  auto inD = [](int n) { return n < 0 ? String("en cours") : n == 0 ? String("aujourd'hui") : n == 1 ? String("demain") : String("dans ") + n + " jours"; };
  auto j = [](int n) { return n < 0 ? String("en cours") : n == 0 ? String("auj.") : String(n) + " j"; };
  auto nod = [](String s) { int k = s.indexOf(' '); return k > 0 ? s.substring(k + 1) : s; };
  if (!ls.size()) { int top = gh > 1 ? headT(x, y, w, h, 'p', "Fériés et vacances") : y - 4; cardEmpty(x, y, w, h, top, "Rien à venir"); return; }
  JsonObject a = ls[0];
  String al = js(a["l"]), ad = js(a["d"]);
  int an = a["n"] | 0;
  if (gh == 1) {
    if (gw == 1) { two(x + w / 2, cy, al, an > 1 ? String("dans ") + an + " j" : inD(an), 1, 1, w); return; }
    pic("party", x, cy - 24, 48);
    int l = gw == 2 ? 0 : 1;
    String rs = gw == 2 ? j(an) : Up(inD(an));
    int rw = tw(rs, l, true);
    if (gw == 4 && ls.size() > 1) { String s = String("Puis ") + js(ls[1]["l"]) + ", " + js(ls[1]["d"]); int mx = w - 80 - tw(ad, 1, false), sw = tw(s, 1, false); two(x + w, cy, rs, s, 1, 2, mx); two(x + 62, cy, al, ad, 1, 0, w - 86 - (mx < sw ? mx : sw)); return; }
    tx(x + w, cy + cap(l) / 2, rs, l, true, 2);
    two(x + 62, cy, al, ad, 1, 0, w - rw - 78, gw == 2 ? 0 : 1);
    return;
  }
  int top = headT(x, y, w, h, 'p', "Fériés et vacances", gw > 2 ? js(d["right"]) : String("")), H0 = y + h - top;
  if (gw == 1) {
    std::vector<Fine> f;
    for (JsonObject o : ls) { if (f.size() == (gh == 4 ? 3 : 2)) break; int n = o["n"] | 0; String q = nod(js(o["d"])); if (gh == 2) f.push_back({js(o["l"]), q + " · " + j(n), ""}); else f.push_back({js(o["l"]), q, inD(n)}); }
    fine(f, x, top, w, H0);
    return;
  }
  Rows r;
  if (gw == 4) {
    int W0 = (w - 54) / 2, l = gh == 2 ? 4 : 5;
    while (l > 1 && tw(al, l, true) > W0) l--;
    int t0 = top + (H0 - lh(l) - 2 * lh(1)) / 2, c1 = (lh(1) + cap(1)) / 2;
    String dl = js(a["dl"]);
    tx(x, t0 + (lh(l) + cap(l)) / 2, al, l, true, 0, W0);
    tx(x, t0 + lh(l) + c1, dl.length() ? dl : ad, 1, false, 0, W0);
    tx(x, t0 + lh(l) + lh(1) + c1, inD(an), 1, true, 0, W0);
    for (size_t i = 1; i < ls.size() && i < (gh == 2 ? 4 : 5); i++) { Row q; q.l = js(ls[i]["l"]); q.b = true; q.r = j(ls[i]["n"] | 0); if (gh > 2) q.s = js(ls[i]["d"]); r.push_back(q); }
    if (r.size()) { barV(x + W0 + 26, top, H0); listAt(r, x + W0 + 54, top, W0, H0, 1); }
    return;
  }
  for (JsonObject o : ls) { if (r.size() == (gh == 2 ? 3 : 5)) break; Row q; q.l = js(o["l"]); q.b = true; if (gw == 2) q.r = js(o["d"]); else { q.mid = js(o["d"]); q.r = j(o["n"] | 0); } r.push_back(q); }
  listAt(r, x, top, w, H0, gw == 2 ? 1 : 2);
}

void tQuote(const TA& A) {
  TILE_ARGS;
  String s = js(d["para"]), alt = gw * gh <= 1 ? js(d["tiny"]) : gw * gh <= 2 ? js(d["mid"]) : String("");
  if (alt.length()) s = alt;
  s = String("«\xC2\xA0") + s + "\xC2\xA0»";
  Lines r;
  for (int l = gh == 1 ? 1 : gw * gh > 8 ? 5 : 4; l >= 0; l--) {
    int L = l ? (int)lroundf(cap(l) * 1.78f) : lh(0), mx = h / L;
    if (!wrapTo(s, l, true, w, l ? 9 : (mx < 1 ? 1 : mx), r, l == 0) || (l && (int)r.size() * L > h)) continue;
    int t0 = y + (h - (int)r.size() * L) / 2;
    for (size_t i = 0; i < r.size(); i++) tx(x + w / 2, t0 + i * L + (L + cap(l)) / 2, r[i], l, true, 1);
    return;
  }
}

String thenN(JsonObject e, int n) { String s = ""; if (gCaseStyle == 1) return s; int i = 0; for (JsonVariant v : e["following"].as<JsonArray>()) { if (i++ >= n) break; if (s.length()) s += " · "; s += v.as<const char*>(); } return s; }
String leaveE(JsonObject e) { return gCaseStyle == 1 ? String("") : !entryOkE(e) ? String("Aucun départ") : e["leave"].isNull() ? String("") : leaveTextE(e); }
String codeE(JsonObject e) { return String((const char*)(e["line"]["code"] | "?")); }
String modeE(JsonObject e) { return String((const char*)(e["line"]["mode"] | "metro")); }
String arrowE(JsonObject e) { String s = js(e["direction"]); return s.length() ? String("→ ") + s : s; }
void tNext(const TA& A) {
  TILE_ARGS;
  JsonObject e = d;
  String N = minNum(e), u = minUnit(e), lv = leaveE(e), th = thenN(e, 2), th1 = thenN(e, 1), code = codeE(e), m = modeE(e), st = js(e["station"]), wk = walkText(e);
  bool good = entryOkE(e), warn = entryWarn(e);
  int cy = y + h / 2, cx = x + w / 2;
  auto title = [&](int l, int t0, int W0) {
    int b = bd(x, t0 + bdH(l) / 2, code, m, l) + 12, s = tx(x + b, t0 + bdH(l) / 2 + cap(l) / 2, st, l, true, 0, W0 - b - (warn ? 32 : 0));
    if (warn) pic("alert", x + b + s + 8, t0 + bdH(l) / 2 - 12, 24);
    return t0 + bdH(l);
  };
  if (gh == 1) {
    if (gw == 1) { int W0 = bdW(code, m, 1) + 10, c = numCap(N, 58, w - W0), x0 = x + (w - W0 - nw(N, c)) / 2; bd(x0, cy, code, m, 1); num(x0 + W0, cy + c / 2, N, c); return; }
    int c = numCap(N, 58, w * 2 / 5), W0 = numU(x + w, cy + c / 2, N, c, u, 1, 2) + 14, l = gw == 2 ? 0 : 1;
    if (!lv.length() && !th.length()) { title(1, cy - bdH(1) / 2, w - W0); return; }
    int ls = gw > 2 ? 1 : 0, t0 = y + (h - bdH(l) - lh(ls)) / 2 - 2;
    title(l, t0, w - W0);
    tx(x, t0 + bdH(l) + 4 + (lh(ls) + cap(ls)) / 2, gw > 2 && th.length() ? joinDot(lv, String("puis ") + th1) : lv.length() ? lv : String("Puis ") + th, ls, false, 0, w - W0);
    return;
  }
  if (gw == 1) {
    bd(x, y + 18, code, m, 0);
    Lines t;
    if (u.length()) t.push_back(u);
    size_t bold = t.size();
    if (gh > 2 && lv.length()) { Lines q; String s = lv; int k = s.lastIndexOf(" min"); if (k > 0) s = s.substring(0, k) + "\xC2\xA0min"; wrapFit(s, 0, false, w, 2, q); for (const String& z : q) t.push_back(z); }
    if (gh > 2 && th1.length()) t.push_back(String("Puis ") + th1);
    int foot = t.size() * 24 + 4, mx = gh == 2 ? 84 : 116, c = numCap(N, mx < h - foot - 50 ? mx : h - foot - 50, w);
    num(cx, y + 40 + (h - foot - 40 + c) / 2, N, c, 1);
    for (size_t i = 0; i < t.size(); i++) tx(cx, y + h - foot + i * 24 + 20, t[i], 0, i < bold, 1, w);
    return;
  }
  int t1 = title(gw == 2 || (gh == 2 && gw == 3) ? 1 : 2, y, w);
  if (gh == 2 && gw > 2) {  // la minute à gauche, le reste à droite
    int c = numCap(N, 84, w * 2 / 5), mid = t1 + (y + h - t1) / 2 + 2, W0 = numU(x, mid + c / 2, N, c, u, 2) + 20;
    Lines R;
    if (lv.length()) R.push_back(lv);
    size_t bold = R.size();
    if (arrowE(e).length()) R.push_back(arrowE(e));
    if (th1.length()) R.push_back(String("Puis ") + th1);
    if (wk.length() && R.size() < 3) R.push_back(wk);
    int l = gw == 4 ? 2 : 1, L = lh(l) - (l == 2 ? 3 : 0), b0 = mid - (int)R.size() * L / 2, mn = t1 - (gw == 4 ? 12 : 4);
    if (b0 < mn) b0 = mn;
    for (size_t i = 0; i < R.size(); i++) tx(x + w, b0 + i * L + (L + cap(l)) / 2, R[i], l, i < bold, 2, w - W0);
    return;
  }
  int t2 = t1, lf = gw == 2 && gh < 4 ? 0 : 1;
  if (gh > 2 && arrowE(e).length() && gCaseStyle != 1) { tx(x, t1 + 32, arrowE(e), 1, false, 0, w); t2 += 38; }
  struct FL { String s; int l; bool b; };
  std::vector<FL> F;
  if (lv.length()) F.push_back({lv, lf, true});
  if (th.length()) F.push_back({String("Puis ") + th, lf, false});
  if (wk.length()) F.push_back({wk, gw == 2 ? 0 : 1, false});
  size_t mxF = gh == 2 ? (gCaseStyle == 2 ? 2 : 1) : 3;
  if (F.size() > mxF) F.resize(mxF);
  int foot = 0;
  for (const FL& f : F) foot += lh(f.l);
  bool r2 = gw > 2 && good && !e["time"].isNull();
  int H0 = y + h - foot - t2, mc = gh == 4 ? 156 : gh == 3 ? 84 : 58, c = numCap(N, mc < H0 - 14 ? mc : H0 - 14, r2 ? w / 2 : w - 60), b = t2 + (H0 + c) / 2;
  int nW = numU(x, b, N, c, u, c > 100 ? 3 : c > 60 ? 2 : 1), lm = liveMarkW(e);  // « Direct ou prévu », s'il reste la place
  if (lm && nW + 14 + lm <= (r2 ? w * 55 / 100 : w)) liveMark(x + nW + 12, b, e);
  if (r2) { int tc = c > 100 ? 84 : 58; tx(x + w, b - tc - 14, String("Prochain ") + modeWord(m.c_str()), 1, false, 2); num(x + w, b, js(e["time"]), tc, 2); }
  int yy = y + h - foot;
  for (const FL& f : F) { tx(x, yy + (lh(f.l) + cap(f.l)) / 2, f.s, f.l, f.b, 0, w); yy += lh(f.l); }
}
void tTransit(const TA& A) {
  TILE_ARGS;
  JsonArray es = d["entries"];
  int cy = y + h / 2, ne = es.size();
  if (!ne) { tx(x, cy + 7, gw == 1 ? "À choisir" : "Aucun transport choisi", gw == 1 ? 0 : 1, false, 0, w); return; }
  if (ne == 1 && gh > 1) { TA B = A; B.d = es[0]; tNext(B); return; }
  if (gh == 1) {  // les pastilles et leurs minutes, à la suite
    int n = ne < gw ? ne : gw;
    float cw = w / (float)n;
    for (int i = 0; i < n; i++) {
      JsonObject e = es[i];
      String u = gw == 1 ? String("") : String(minUnit(e)), N = minNum(e), c = codeE(e), m = modeE(e);
      int W0 = bdW(c, m, 1) + 10 + nw(N, 42) + (u.length() ? tw(u, 0, true) + 8 : 0);
      int x0 = n == 1 ? (gw == 1 ? x + (w - W0) / 2 : x) : x + (int)(i * cw) + (i == n - 1 ? (int)cw - W0 : i == 0 ? 0 : ((int)cw - W0) / 2);
      x0 += bd(x0, cy, c, m, 1) + 10;
      x0 += num(x0, cy + 21, N, 42);
      if (u.length()) tx(x0 + 8, cy + 21, u, 0, true);
    }
    return;
  }
  auto sub = [&](JsonObject e) -> String {
    if (gCaseStyle == 1) return String("");
    if (gCaseStyle == 2) { String s = joinDot(leaveE(e), walkText(e)); return s.length() ? s : arrowE(e); }  // « Détaillée » : quand partir, et la marche
    if (gw < 3 && gh <= 2) return String("");
    String t = gw == 4 ? thenN(e, 1) : String("");
    return arrowE(e) + (t.length() ? String(" · puis ") + t : String(""));
  };
  Rows r;
  int n = gh == 2 ? (gw == 1 ? 3 : 2) : 4;
  for (JsonObject e : es) {
    if ((int)r.size() == n) break;
    Row k; k.bc = codeE(e); k.bm = modeE(e); k.n = minNum(e); k.u = minUnit(e);
    if (gw > 1) { k.l = js(e["station"]); k.w = entryWarn(e); k.b = true; k.s = sub(e); }
    r.push_back(k);
  }
  listAt(r, x, y, w, h, gw == 1 ? 0 : gw == 2 ? 1 : 2);
}

// Dessine la case ; faux : ce type n'a pas de dessin ici (texte libre, anciens widgets)
bool drawTileIn(const String& t, const TA& a);
bool drawTile(const String& t, const TA& a) {  // toujours les trois tailles d'origine : le plus grand texte débordait et coupait les mots
  const uint8_t* k[6] = {F_R14, F_R18, F_R24, F_B14, F_B18, F_B24};
  F_R14 = F0_R14; F_R18 = F0_R18; F_R24 = F0_R24; F_B14 = F0_B14; F_B18 = F0_B18; F_B24 = F0_B24;
  bool ok = drawTileIn(t, a);
  F_R14 = k[0]; F_R18 = k[1]; F_R24 = k[2]; F_B14 = k[3]; F_B18 = k[4]; F_B24 = k[5];
  return ok;
}
bool drawTileIn(const String& t, const TA& a) {
  if (t == "transit") tTransit(a);
  else if (t == "next") tNext(a);
  else if (t == "clock") tClock(a);
  else if (t == "weather") tWeather(a);
  else if (t == "agenda") tAgenda(a);
  else if (t == "birthday") tBirthday(a);
  else if (t == "month") tMonth(a);
  else if (t == "todo") tTodo(a);
  else if (t == "chores") tChores(a);
  else if (t == "mail" || t == "messages") tMail(a, t == "messages");
  else if (t == "alerts") tAlerts(a);
  else if (t == "velib") tVelib(a);
  else if (t == "countdown") tCountdown(a);
  else if (t == "sky") tSky(a);
  else if (t == "air") tAir(a);
  else if (t == "holiday") tHoliday(a);
  else if (t == "quote") tQuote(a);
  else return false;
  return true;
}
