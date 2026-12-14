// V14 (point 4 du plan, maquettes validées le 13/12) : les 6 nouveaux cadrans, 5 réglages chacun (gFaceX, le sens de
// chaque case est écrit au-dessus de chaque cadran ; 0 = le réglage d'origine, comme sur la maquette).
//   Aiguilles · La ligne        : la ligne de métro circulaire, les heures en stations, une rame en aiguille des heures
//   Aiguilles · Le temps qui passe : les minutes de l'heure se remplissent en noir, l'aiguille des heures par-dessus
//   Mots · Mots croisés          : les mots de l'heure se croisent dans une grille, avec leurs définitions
//   Mots · Le ticket             : l'heure en mots, imprimée sur un ticket de métro
//   Journée · La frise           : la journée de 0 h à 24 h, le jour en trait épais, les rendez-vous au-dessus
//   Journée · La journée en %    : où en est la journée, une barre et ce qu'il reste avant demain
// Le même dessin est fait par l'appli pour l'aperçu (frontend/src/components/EinkClockV14.tsx).


String tempTxt(int c);  // °C ou °F (plus bas, avec les réglages de la famille)

// la petite ligne d'infos d'un cadran : date, météo, réveil (ce que la famille a allumé)
String v14Info(time_t now, const struct tm& lt) {
  String s = gClockOpts.date ? dateLong(lt) : String("");
  if (gClockOpts.weather && gWxValid) s += (s.length() ? SEP : "") + tempTxt(gWxNow);
  String a = gClockOpts.alarm ? alarmLine(now) : String("");
  if (a.length()) s += (s.length() ? SEP : "") + a;
  return s;
}

// un secteur plein (de l'angle a0 à a1, en radians depuis midi, sens des aiguilles)
void fillSector(int cx, int cy, int r, float a0, float a1, uint16_t c) {
  const float step = 0.035f;
  for (float a = a0; a < a1; a += step) {
    float b = a + step > a1 ? a1 : a + step;
    display.fillTriangle(cx, cy, cx + sinf(a) * r, cy - cosf(a) * r, cx + sinf(b) * r, cy - cosf(b) * r, c);
  }
}

// ------------------------------------------------------------------ Aiguilles · La ligne
// x0 rame : 0 une rame, 1 aucune · x1 stations : 0 toutes, 1 les quatre, 2 aucune · x2 épaisseur de la ligne :
// 0 épaisse, 1 normale, 2 fine · x3 au centre : 0 ta ligne, 1 la date, 2 rien · x4 aiguille des minutes : 0 oui, 1 non
void drawLigneClock(time_t now, const struct tm& lt) {
  int area = H - clockMsgH();
  int r = area / 2 - 34 < 190 ? area / 2 - 34 : 190, cx = W / 2, cy = area / 2;
  int lw = gX[2] == 0 ? 14 : gX[2] == 1 ? 9 : 5;
  for (int k = 0; k < lw; k++) display.drawCircle(cx, cy, r + lw / 2 - k, INK);
  float hA = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6, mA = lt.tm_min * PI / 30;
  // les stations : un rond blanc cerclé à chaque heure (les quatre grandes un peu plus grosses)
  for (int h = 0; h < 12; h++) {
    bool quarter = h % 3 == 0;
    if (gX[1] == 2 || (gX[1] == 1 && !quarter)) continue;
    float a = h * PI / 6;
    int sx = cx + sinf(a) * r, sy = cy - cosf(a) * r, sr = quarter ? 13 : 9;
    display.fillCircle(sx, sy, sr, INK);
    display.fillCircle(sx, sy, sr - 4, PAPER);
  }
  // les chiffres 12, 3, 6, 9 à l'intérieur
  static const char* Q[4] = {"12", "3", "6", "9"};
  for (int q = 0; q < 4; q++) {
    float a = q * PI / 2;
    int tx = cx + sinf(a) * (r - 42), ty = cy - cosf(a) * (r - 42) + 9;
    centerText(tx, ty, Q[q], F_B18);
  }
  // l'aiguille des heures, et la rame sur la ligne (trois voitures le long de la ligne)
  baton(cx, cy, hA, 0, (int)(r * 0.5f), 10);
  if (gX[0] == 0)
    for (int v = -1; v <= 1; v++) {
      float a = hA + v * 0.085f;
      int vx = cx + sinf(a) * r, vy = cy - cosf(a) * r;
      display.fillRoundRect(vx - 11, vy - 11, 22, 22, 6, INK);
      display.fillRect(vx - 6, vy - 4, 12, 5, PAPER);  // la fenêtre
    }
  if (gX[4] == 0) baton(cx, cy, mA, 0, (int)(r * 0.78f), 5);
  display.fillCircle(cx, cy, 9, INK);
  // au centre, sous l'axe : la ligne (celle du prochain métro), ou la date
  String mid = gX[3] == 1 ? String(lt.tm_mday) + " " + MONTHS_SHORT[lt.tm_mon]
             : gX[3] == 0 ? String("LIGNE ") + (gMetroCode[0] ? gMetroCode : "") : String("");
  if (gX[3] == 0 && !gMetroCode[0]) mid = "";
  if (mid.length()) centerText(cx, cy + r / 3 + 8, mid, F_B14);
  String info = v14Info(now, lt);
  if (info.length()) {
    // à droite du cadran, en colonne courte
    int x = cx + r + 34;
    if (x < W - M - 80) line(x, M + 24, W - M - x, info, F_R18);
  }
}

// ------------------------------------------------------------------ Aiguilles · Le temps qui passe
// x0 remplissage : 0 les minutes, 1 les heures · x1 sens : 0 le noir grandit, 1 le blanc grandit ·
// x2 graduations : 0 les heures, 1 toutes, 2 aucune · x3 aiguille des heures : 0 blanche, 1 noire, 2 aucune ·
// x4 minutes écrites : 0 oui, 1 non
void drawTempsClock(time_t now, const struct tm& lt) {
  int area = H - clockMsgH();
  int r = area / 2 - 40 < 180 ? area / 2 - 40 : 180, cx = W / 2, cy = area / 2;
  float hA = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6, mA = lt.tm_min * PI / 30;
  float fillA = gX[0] == 1 ? hA : mA;
  bool whiteGrows = gX[1] == 1;
  // le disque : noir qui grandit (blanc dessous), ou blanc qui grandit (noir dessous)
  display.fillCircle(cx, cy, r, whiteGrows ? INK : PAPER);
  if (!whiteGrows) for (int k = 0; k < 3; k++) display.drawCircle(cx, cy, r - k, INK);
  if (fillA > 0.01f) fillSector(cx, cy, r, 0, fillA, whiteGrows ? PAPER : INK);
  if (whiteGrows) for (int k = 0; k < 3; k++) display.drawCircle(cx, cy, r - k, INK);
  // les graduations, autour du disque
  if (gX[2] != 2)
    for (int i = 0; i < 60; i++) {
      bool hour = i % 5 == 0;
      if (!hour && gX[2] == 0) continue;
      baton(cx, cy, i * PI / 30, r + 12, r + (hour ? 30 : 20), hour ? 4 : 2);
    }
  // l'aiguille des heures par-dessus : blanche cerclée de noir, ou noire
  if (gX[3] != 2) {
    int lh = (int)(r * 0.62f);
    if (gX[3] == 0) {
      baton(cx, cy, hA, 0, lh + 3, 17);
      baton(cx, cy, hA, 0, lh, 9);
      // le blanc dedans : refait en papier (la bordure reste noire sur le blanc, blanche sur le noir)
      float s = sinf(hA), c = -cosf(hA);
      for (int t = 0; t < lh - 4; t += 2) display.fillCircle(cx + s * t, cy + c * t, 3, PAPER);
    } else baton(cx, cy, hA, 0, lh, 10);
    display.fillCircle(cx, cy, 8, gX[3] == 0 ? PAPER : INK);
    display.drawCircle(cx, cy, 8, INK);
  }
  if (gX[4] == 0) {
    String m = String(lt.tm_min) + " min";
    text(cx + r - 10, cy + r + 4, m.c_str(), F_B18, false);
  }
  String info = v14Info(now, lt);
  if (info.length()) line(M, M + 24, cx - r - M - 40 > 120 ? cx - r - M - 40 : 160, info, F_R18);
}

// ------------------------------------------------------------------ Mots · Mots croisés
// x0 cases noires : 0 aucune, 1 la grille pleine · x1 police : 0 Helvetica, 1 classique (à empattements) ·
// x2 taille des cases : 0 moyennes, 1 petites, 2 grandes · x3 définitions : 0 oui, 1 non · x4 numéros : 0 oui, 1 non
void drawCroisesClock(time_t now, const struct tm& lt) {
  bool en = gClockOpts.wordsEn;
  char words[4][12];
  int n = timeKeyWords(lt.tm_hour, lt.tm_min, en, words);
  CrossWord cw[4];
  int k = crossLayout(words, n, cw);
  int minX = 99, minY = 99, maxX = -99, maxY = -99;
  for (int i = 0; i < k; i++) {
    int ex = cw[i].down ? cw[i].x : cw[i].x + cw[i].n - 1, ey = cw[i].down ? cw[i].y + cw[i].n - 1 : cw[i].y;
    if (cw[i].x < minX) minX = cw[i].x;
    if (cw[i].y < minY) minY = cw[i].y;
    if (ex > maxX) maxX = ex;
    if (ey > maxY) maxY = ey;
  }
  int cols = maxX - minX + 1, rows = maxY - minY + 1;
  int area = H - clockMsgH() - 56;  // la ligne du bas (heure et date)
  int leftW = gX[3] == 0 ? W / 2 + 20 : W - 2 * M;
  int s = gX[2] == 1 ? 40 : gX[2] == 2 ? 60 : 50;
  while (s > 26 && (cols * s > leftW - M || rows * s > area - 30)) s -= 2;
  int gx = M + (leftW - M - cols * s) / 2, gy = (area - rows * s) / 2 + 12;
  if (gx < M) gx = M;
  const uint8_t* F = gX[1] == 1 ? (s >= 46 ? u8g2_font_ncenB24_tf : u8g2_font_ncenB18_tf) : (s >= 46 ? F_B24 : F_B18);
  // la grille pleine : toutes les cases du rectangle, noires sauf celles des mots
  if (gX[0] == 1) display.fillRect(gx, gy, cols * s, rows * s, INK);
  // les numéros comme dans une vraie grille : de haut en bas, puis de gauche à droite
  int order[4], rank[4];
  for (int i = 0; i < k; i++) order[i] = i;
  for (int a = 0; a < k; a++)
    for (int b = a + 1; b < k; b++)
      if (cw[order[b]].y < cw[order[a]].y || (cw[order[b]].y == cw[order[a]].y && cw[order[b]].x < cw[order[a]].x)) {
        int t = order[a]; order[a] = order[b]; order[b] = t;
      }
  for (int n = 0; n < k; n++) rank[order[n]] = n + 1;
  char ch[2] = {0, 0};
  for (int pass = 0; pass < 2; pass++)  // les cases et leurs lettres, puis les numéros par-dessus
    for (int i = 0; i < k; i++)
      for (int u = 0; u < cw[i].n; u++) {
        int cx = (cw[i].down ? cw[i].x : cw[i].x + u) - minX, cy = (cw[i].down ? cw[i].y + u : cw[i].y) - minY;
        int x = gx + cx * s, y = gy + cy * s;
        if (pass == 0) {
          display.fillRect(x, y, s, s, PAPER);
          display.drawRect(x, y, s + 1, s + 1, INK);
          display.drawRect(x + 1, y + 1, s - 1, s - 1, INK);
          ch[0] = cw[i].w[u];
          text(x + (s - textWidth(ch, F)) / 2, y + s / 2 + 9, ch, F);
        } else if (u == 0 && gX[4] == 0) {
          char num[3];
          snprintf(num, sizeof num, "%d", rank[i]);
          u8g2.setFont(u8g2_font_helvB08_tf);
          u8g2.drawUTF8(x + 4, y + 12, num);
        }
      }
  // les définitions, à droite
  if (gX[3] == 0) {
    // le sens de chaque mot (crossDef de l'appli) : l'heure (la première en français, la dernière en anglais),
    // « moins », le quart, la demie, puis les minutes (« combien de minutes », « et encore »)
    bool minus = false;
    for (int i = 0; i < k; i++) if (!strcmp(cw[i].w, "MOINS")) minus = true;
    int hourAt = en ? k - 1 : 0, first = -1;
    auto special = [](const char* w) { return !strcmp(w, "MOINS") || !strcmp(w, "QUART") || !strcmp(w, "QUARTER") || !strcmp(w, "DEMIE") || !strcmp(w, "HALF"); };
    for (int i = 0; i < k && first < 0; i++) if (i != hourAt && !special(cw[i].w)) first = i;
    int x = leftW + 30, y = gy + 20;
    for (int n = 0; n < k && y < area; n++) {
      int i = order[n];
      const char* w = cw[i].w;
      const char* def;
      if (i == hourAt) def = en ? "the hour" : minus ? "l'heure qui arrive" : "l'heure";
      else if (!strcmp(w, "MOINS")) def = "il en manque un peu";
      else if (!strcmp(w, "QUART") || !strcmp(w, "QUARTER")) def = en ? "a quarter of an hour" : "un quart d'heure";
      else if (!strcmp(w, "DEMIE") || !strcmp(w, "HALF")) def = en ? "half an hour" : "une demi-heure";
      else def = i == first ? (en ? "how many minutes" : "combien de minutes") : (en ? "and then" : "et encore");
      String head = String(n + 1) + (cw[i].down ? " \xE2\x86\x93" : " \xE2\x86\x92");  // ↓ →
      text(x, y, head.c_str(), F_B18);
      line(x, y + 26, W - M - x, String(def), F_R18);
      y += 70;
    }
  }
  // en bas : l'heure et la date
  String foot = hhmmStr(lt.tm_hour, lt.tm_min);
  String info = v14Info(now, lt);
  if (info.length()) foot += SEP + info;
  centerFit(W / 2, H - clockMsgH() - 22, foot, F_B18, W - 2 * M);
}

// ------------------------------------------------------------------ Mots · Le ticket
// x0 bande noire : 0 oui, 1 non · x1 trou du poinçon : 0 oui, 1 non · x2 police : 0 Helvetica, 1 classique ·
// x3 coins : 0 arrondis, 1 droits · x4 ligne et date en bas : 0 oui, 1 non
void drawTicketClock(time_t now, const struct tm& lt) {
  bool en = gClockOpts.wordsEn;
  char w2[32], w3[32];
  if (en) englishTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);
  else frenchTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);
  int area = H - clockMsgH();
  int tw = W - 2 * M - 40, th = area - 120 > 300 ? 300 : area - 120;
  int tx = (W - tw) / 2, ty = (area - th) / 2 - (gX[4] == 0 ? 14 : 0);
  int rad = gX[3] == 0 ? 22 : 0;
  for (int k = 0; k < 4; k++) display.drawRoundRect(tx + k, ty + k, tw - 2 * k, th - 2 * k, rad > k ? rad - k : 0, INK);
  text(tx + 34, ty + 46, en ? "T I C K E T" : "T I C K E T", F_B14);
  if (gX[1] == 0) for (int k = 0; k < 3; k++) display.drawCircle(tx + tw - 50, ty + 42, 16 - k, INK);
  // l'heure en mots, en grand, sur deux lignes
  const uint8_t* F = gX[2] == 1 ? u8g2_font_ncenB24_tf : u8g2_font_helvB24_tf;
  int bold = gFaceWeight == 2 ? 1 : 0;
  int maxW = tw - 70;
  String l1(w2), l2(w3);
  bool big = 2 * textWidth(l1.c_str(), F) <= maxW && 2 * textWidth(l2.c_str(), F) <= maxW;
  int y = ty + (big ? 132 : 112);
  for (int b = 0; b <= bold; b++) {
    if (big) {
      drawText2x(tx + 34 + b, y, l1.c_str(), F);
      if (l2.length()) drawText2x(tx + 34 + b, y + 70, l2.c_str(), F);
    } else {
      line(tx + 34 + b, y, maxW, l1, F);
      if (l2.length()) line(tx + 34 + b, y + 44, maxW, l2, F);
    }
  }
  if (gX[0] == 0) display.fillRect(tx + 4, ty + th - 56, tw - 8, 22, INK);
  if (gX[4] == 0) {
    String d = gClockOpts.date ? (en ? String("valid ") : String("valable le ")) + dateLong(lt) : String("");
    if (gMetroCode[0]) d += (d.length() ? " \xC2\xB7 " : "") + String(en ? "line " : "ligne ") + gMetroCode;
    if (gClockOpts.weather && gWxValid) d += (d.length() ? " \xC2\xB7 " : "") + tempTxt(gWxNow);
    if (d.length()) line(tx + 34, ty + th + 34, tw - 68, d, F_R18);
  }
}

// ------------------------------------------------------------------ Journée · La frise
// x0 début de la frise : 0 minuit, 1 6 h · x1 le jour en épais : 0 oui, 1 non · x2 heure : 0 en grand, 1 petite ·
// x3 tes rendez-vous : 0 oui, 1 non · x4 heures du soleil : 0 oui, 1 non
int hmMinutes(const char* s) {  // « 8:36 » → 516 ; -1 si illisible
  int h = 0, m = 0;
  if (!s || sscanf(s, "%d:%d", &h, &m) != 2) return -1;
  return h * 60 + m;
}
void drawFriseClock(time_t now, const struct tm& lt) {
  int start = gX[0] == 1 ? 6 * 60 : 0;
  int x0 = M + 10, x1 = W - M - 10, ay = 300;
  auto X = [&](int min) { int m = min - start; if (m < 0) m += 1440; return x0 + (long)(x1 - x0) * m / 1440; };
  // l'heure en haut à gauche, le jour et la météo à droite
  String hm = hhmmStr(lt.tm_hour, lt.tm_min);
  if (gX[2] == 0) text(M, 140, hm.c_str(), u8g2_font_logisoso58_tf);
  else text(M, 110, hm.c_str(), F_B24);
  String day = String(DAYS_CAP[mondayFirst(lt)]) + " " + lt.tm_mday;
  day.toUpperCase();
  if (gClockOpts.date) text(W - M, 92, day.c_str(), F_B18, true);
  if (gClockOpts.weather && gWxValid) text(W - M, 122, tempTxt(gWxNow).c_str(), F_R18, true);
  // l'axe, ses graduations toutes les 3 heures
  display.fillRect(x0, ay, x1 - x0, 3, INK);
  for (int h = 0; h <= 24; h += 3) {
    int x = x0 + (long)(x1 - x0) * h / 24;
    display.fillRect(x - 1, ay - 8, 3, 19, INK);
    int lab = (h + start / 60) % 24;
    if (h == 24) lab = start / 60 == 0 ? 24 : lab;
    String l = String(lab) + "h";
    centerText(x, ay + 40, l, F_R14);
  }
  // le jour : un trait épais du lever au coucher du soleil
  int rise = gSunValid ? hmMinutes(gSunRise) : -1, set = gSunValid ? hmMinutes(gSunSet) : -1;
  if (gX[1] == 0 && rise >= 0 && set > rise) {
    int a = X(rise), b = X(set);
    if (b > a) display.fillRect(a, ay - 7, b - a, 17, INK);
    else { display.fillRect(a, ay - 7, x1 - a, 17, INK); display.fillRect(x0, ay - 7, b - x0, 17, INK); }
  }
  // tes rendez-vous : un repère au-dessus de l'axe, et leur nom
  if (gX[3] == 0)
    for (int i = 0; i < gEvN; i++) {
      int x = X(gEvMin[i]);
      display.fillRect(x - 3, ay - 44, 7, 26, INK);
      centerFit(x, ay - 56, String(gEvTxt[i]), F_B14, 130);
    }
  // maintenant : un triangle au-dessus de l'axe
  int nx = X(lt.tm_hour * 60 + lt.tm_min);
  display.fillTriangle(nx - 11, ay - 34, nx + 11, ay - 34, nx, ay - 16, INK);
  if (gX[4] == 0 && rise >= 0) {
    String l = String(gClockOpts.daysEn ? "Sun " : "Soleil ") + gSunRise + " \xE2\x80\x93 " + gSunSet;
    if (gX[1] == 0 && !(gClockOpts.metro && gMetroN))  // la place du prochain métro, en bas à droite
      l += gClockOpts.daysEn ? " \xC2\xB7 the thick line is the day" : " \xC2\xB7 le trait \xC3\xA9pais, c'est le jour";
    text(M, H - clockMsgH() - 30, l.c_str(), F_R18);
  }
}

// ------------------------------------------------------------------ Journée · La journée en %
// x0 barre : 0 pleine, 1 graduée · x1 pourcentage : 0 en grand, 1 petit · x2 compter depuis : 0 minuit, 1 6 h ·
// x3 ce qu'il reste : 0 oui, 1 non · x4 heure : 0 oui, 1 non
void drawPourcentClock(time_t now, const struct tm& lt) {
  bool en = gClockOpts.daysEn;
  int from = gX[2] == 1 ? 6 : 0;
  int p = dayPercent(lt.tm_hour, lt.tm_min, from);
  text(M, 76, en ? "THE DAY IS" : "LA JOURN\xC3\x89" "E EST PASS\xC3\x89" "E \xC3\x80", F_B18);
  String pc = String(p) + " %";
  if (gX[1] == 0) drawText2x(M, 230, pc.c_str(), u8g2_font_logisoso42_tf);
  else text(M, 190, pc.c_str(), u8g2_font_logisoso58_tf);
  if (en) text(M + 10 + (gX[1] == 0 ? 2 * textWidth(pc.c_str(), u8g2_font_logisoso42_tf) : textWidth(pc.c_str(), u8g2_font_logisoso58_tf)), gX[1] == 0 ? 230 : 190, "done", F_B24);
  // la barre
  int bx = M, by = 290, bw = W - 2 * M, bh = 34;
  if (gX[0] == 0) {
    for (int k = 0; k < 3; k++) display.drawRoundRect(bx + k, by + k, bw - 2 * k, bh - 2 * k, bh / 2 - k, INK);
    int fw = (long)(bw - 12) * p / 100;
    if (fw > bh - 12) display.fillRoundRect(bx + 6, by + 6, fw, bh - 12, (bh - 12) / 2, INK);
  } else {
    int seg = 24, gap = 6, sw = (bw - (seg - 1) * gap) / seg, lit = p * seg / 100;
    for (int i = 0; i < seg; i++) {
      int x = bx + i * (sw + gap);
      if (i < lit) display.fillRect(x, by, sw, bh, INK);
      else for (int k = 0; k < 2; k++) display.drawRect(x + k, by + k, sw - 2 * k, bh - 2 * k, INK);
    }
  }
  // en bas : l'heure, ce qu'il reste
  int left = 24 * 60 - (lt.tm_hour * 60 + lt.tm_min - from * 60 + 1440) % 1440;
  String l;
  if (gX[4] == 0) l = hhmmStr(lt.tm_hour, lt.tm_min);
  if (gX[3] == 0) {
    String r = String(en ? "still " : "encore ") + (left / 60 ? String(left / 60) + " h " : String("")) + String(left % 60) + (en ? " min before tomorrow" : " avant demain");
    if (left / 60 && !en) r = String("encore ") + left / 60 + " h " + (left % 60 < 10 ? "0" : "") + left % 60 + " avant demain";
    l += (l.length() ? SEP : "") + r;
  }
  String info = v14Info(now, lt);
  if (l.length()) text(M, 380, l.c_str(), F_R24);
  if (info.length()) line(M, 420, W - 2 * M, info, F_R18);
}

// ------------------------------------------------------------------ réglages de la famille (V14)
String tempTxt(int c) { return String(gClockOpts.tempF ? (int)lroundf(c * 9.0f / 5 + 32) : c) + "\xC2\xB0"; }

// « Prochain métro » : la pastille de la ligne et les minutes, en bas à droite ; l'objet compte lui-même les minutes
// jusqu'au prochain passage reçu (au plus 6), entre deux visites au serveur
int nextMetroMinutes(const struct tm& lt) {
  int nowM = lt.tm_hour * 60 + lt.tm_min;
  for (int i = 0; i < gMetroN; i++) {
    int d = gMetroMin[i] - nowM;
    if (d < -720) d += 1440;
    if (d >= 0) return d;
  }
  return -1;
}
void drawNextMetroCorner(const struct tm& lt) {
  if (!gClockOpts.metro || !gMetroCode[0] || gStyle == STYLE_GRID || is1900(gStyle)) return;  // pas sur la grille ni les 1900
  int m = nextMetroMinutes(lt);
  if (m < 0 || m > 99) return;
  String t = String(m) + " min";
  int tw = textWidth(t.c_str(), F_B18);
  int x = W - M - 6 - tw, y = H - 24;
  text(x, y, t.c_str(), F_B18);
  // la pilule de la ligne : à la taille du numéro, le numéro centré dedans, sur la même ligne que « 6 min »
  int bw = textWidth(gMetroCode, F_B18) + 20;
  if (bw < 36) bw = 36;
  int bx = x - 10 - bw;
  display.fillRoundRect(bx, y - 21, bw, 28, 14, INK);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  text(bx + (bw - textWidth(gMetroCode, F_B18)) / 2, y, gMetroCode, F_B18);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}
