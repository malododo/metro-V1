// ------------------------------------------------------------------ horloges, réveil, batterie, bouton, buzzer
// Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.
// Utilise les variables et fonctions définies plus haut dans metro_display.ino (display, u8g2, gMode, gAlarms…).
//
// Trois horloges, toutes dessinées à partir de l'heure interne (aucun réseau nécessaire entre deux synchros) :
//   STYLE_DIGITAL  grands chiffres fins + date
//   STYLE_ANALOG   cadran à aiguilles à gauche, date et réveil à droite
//   STYLE_ALARM    horloge de chevet : heure, prochain réveil (jours, compte à rebours) et météo du jour
#ifndef METRO_CLOCK_ALARM_H
#define METRO_CLOCK_ALARM_H

void render(bool full, void (*draw)(JsonDocument&), JsonDocument& doc);  // défini plus bas dans metro_display.ino

// ------------------------------------------------------------------ buzzer (passif, sur PIN_BUZZER)
#ifndef ALARM_FREQ
#define ALARM_FREQ 2400
#endif
#define BUZZER_CHANNEL 4
const uint8_t BUZZER_DUTY[5] = {0, 6, 20, 60, 128};  // volume 1 (doux) à 4 (fort) : rapport cyclique sur 8 bits

void buzzerBegin() {
  if (PIN_BUZZER < 0) return;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(PIN_BUZZER, ALARM_FREQ, 8);
#else
  ledcSetup(BUZZER_CHANNEL, ALARM_FREQ, 8);
  ledcAttachPin(PIN_BUZZER, BUZZER_CHANNEL);
#endif
}

// volume : 0 = silence, 1 à 4
void buzzerSet(int volume) {
  static int state = 0;
  if (PIN_BUZZER < 0 || volume == state) return;
  state = volume;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_BUZZER, BUZZER_DUTY[volume]);
#else
  ledcWrite(BUZZER_CHANNEL, BUZZER_DUTY[volume]);
#endif
}

// ------------------------------------------------------------------ temps
void setSystemTime(time_t epoch) {
  struct timeval tv;
  tv.tv_sec = epoch;
  tv.tv_usec = 0;
  settimeofday(&tv, nullptr);
}

uint32_t secondsToNextMinute(time_t now) { return 60 - (uint32_t)(now % 60); }

const char* DAYS_LONG[7] = {"lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"};
const char* DAYS_CAP[7] = {"Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"};
const char* DAY_LETTER[7] = {"L", "M", "M", "J", "V", "S", "D"};
const char* MONTHS_LONG[12] = {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"};

String hhmmStr(int h, int m) {
  char buf[8];
  snprintf(buf, sizeof(buf), "%d:%02d", h, m);
  return String(buf);
}

// ------------------------------------------------------------------ réveils : enregistrés dans la mémoire de la carte
// Jusqu'à 4 réveils (semaine, week-end…). Ils sonnent sans Wi-Fi : le serveur ne sert qu'à les régler.
String akey(int i, const char* k) { return String("a") + i + "_" + k; }

void loadAlarms() {
  gAlarmCount = prefs.getInt("al_n", -1);
  if (gAlarmCount < 0) {  // ancien programme : un seul réveil enregistré sous « al_… »
    gAlarmCount = prefs.getBool("al_en", false) ? 1 : 0;
    gAlarms[0].enabled = prefs.getBool("al_en", false);
    gAlarms[0].hour = prefs.getInt("al_h", 7);
    gAlarms[0].minute = prefs.getInt("al_m", 0);
    gAlarms[0].days = (uint8_t)prefs.getUChar("al_d", 0x1F);
    gAlarms[0].snooze = prefs.getInt("al_s", 9);
    gAlarms[0].gentle = prefs.getBool("al_g", true);
    return;
  }
  if (gAlarmCount > MAX_ALARMS) gAlarmCount = MAX_ALARMS;
  for (int i = 0; i < gAlarmCount; i++) {
    AlarmCfg& a = gAlarms[i];
    a.enabled = prefs.getBool(akey(i, "en").c_str(), false);
    a.hour = prefs.getInt(akey(i, "h").c_str(), 7);
    a.minute = prefs.getInt(akey(i, "m").c_str(), 0);
    a.days = (uint8_t)prefs.getUChar(akey(i, "d").c_str(), 0x1F);
    a.snooze = prefs.getInt(akey(i, "s").c_str(), 9);
    a.gentle = prefs.getBool(akey(i, "g").c_str(), true);
    a.adjDay = -1;  // une heure avancée ne survit pas à un redémarrage : le serveur la renverra
  }
}

void saveAlarms() {
  prefs.putInt("al_n", gAlarmCount);
  for (int i = 0; i < gAlarmCount; i++) {
    const AlarmCfg& a = gAlarms[i];
    prefs.putBool(akey(i, "en").c_str(), a.enabled);
    prefs.putInt(akey(i, "h").c_str(), a.hour);
    prefs.putInt(akey(i, "m").c_str(), a.minute);
    prefs.putUChar(akey(i, "d").c_str(), a.days);
    prefs.putInt(akey(i, "s").c_str(), a.snooze);
    prefs.putBool(akey(i, "g").c_str(), a.gentle);
  }
}

bool sameAlarm(const AlarmCfg& a, const AlarmCfg& b) {
  return a.enabled == b.enabled && a.hour == b.hour && a.minute == b.minute && a.days == b.days &&
         a.snooze == b.snooze && a.gentle == b.gentle;
}

AlarmCfg parseAlarm(JsonObject al) {
  AlarmCfg a;
  a.enabled = al["enabled"] | false;
  const char* t = al["time"] | "07:00";
  a.hour = atoi(t);
  const char* colon = strchr(t, ':');
  a.minute = colon ? atoi(colon + 1) : 0;
  a.days = 0;
  for (JsonVariant v : al["days"].as<JsonArray>()) {
    int dd = v.as<int>();
    if (dd >= 0 && dd <= 6) a.days |= (uint8_t)(1 << dd);
  }
  a.snooze = al["snooze_minutes"] | 9;
  a.gentle = al["gentle"] | true;
  JsonObject adj = al["adjusted"];  // trafic perturbé : le serveur avance le réveil pour ce jour-là
  if (!adj.isNull()) {
    a.adjDay = adj["day"] | -1L;
    a.adjMin = adj["minute"] | 0;
  }
  return a;
}

// Réveils reçus du serveur : enregistrés seulement s'ils ont changé (la mémoire flash s'use)
void setAlarms(const AlarmCfg* next, int n, const char* reason) {
  bool changed = n != gAlarmCount;
  for (int i = 0; i < n && !changed; i++) changed = !sameAlarm(next[i], gAlarms[i]);
  time_t nw = time(nullptr);
  struct tm lt;
  localTm(nw, gUtcOffset, &lt);
  for (int i = 0; i < n; i++) {
    // réveil déplacé plus tard dans la journée : il pourra sonner aujourd'hui
    if (changed && timeIsValid(nw) && ringSecOn(next[i], dayNumber(nw, gUtcOffset)) > secOfDay(lt) + 60) gLastRing[i] = -1;
    gAlarms[i] = next[i];
  }
  gAlarmCount = n;
  strlcpy(gTrafficReason, reason ? reason : "", sizeof(gTrafficReason));
  if (changed) {
    saveAlarms();
    gSnoozeUntil = 0;
  }
}

void applyAlarms(JsonArray arr, const char* reason) {
  AlarmCfg next[MAX_ALARMS];
  int n = 0;
  for (JsonObject o : arr) {
    if (n >= MAX_ALARMS) break;
    next[n++] = parseAlarm(o);
  }
  setAlarms(next, n, reason);
}

// Indice du réveil qui doit sonner maintenant (répétition comprise), ou -1
int alarmShouldRing() {
  time_t now = time(nullptr);
  if (!timeIsValid(now)) return -1;
  if (gSnoozeUntil > 0 && now >= gSnoozeUntil) return gSnoozeIdx;
  return dueAlarm(gAlarms, gAlarmCount, now, gUtcOffset, gLastRing);
}

// Le prochain réveil qui sonnera (pour l'affichage), ou -1
int nextAlarmIndex(time_t now) {
  int w = -1;
  secondsToNextRingAll(gAlarms, gAlarmCount, now, gUtcOffset, 0, &w);
  return w;
}

// ------------------------------------------------------------------ bouton
// Court : Transport <-> Horloge · Long (1,2 s) : cadran suivant · Double : Domicile <-> Travail
// Triple : QR code d'appairage · Très long (4 s) : tout redessiner et resynchroniser. Codes : voir buttonEvent (logic.h).
uint32_t holdButton() {  // durée d'un appui déjà commencé (ms)
  uint32_t t0 = millis();
  while (digitalRead(PIN_BUTTON) == LOW && millis() - t0 < 6000) delay(10);
  return millis() - t0;
}

int morePresses(int presses) {  // autres appuis rapprochés après un appui court
  for (;;) {
    uint32_t t0 = millis();
    while (digitalRead(PIN_BUTTON) != LOW && millis() - t0 < 450) delay(10);
    if (digitalRead(PIN_BUTTON) != LOW) return presses;
    delay(30);
    holdButton();
    presses++;
    if (presses >= 3) return presses;
  }
}

int pollButton() {
  if (PIN_BUTTON < 0 || digitalRead(PIN_BUTTON) != LOW) return 0;
  delay(30);  // anti-rebond
  if (digitalRead(PIN_BUTTON) != LOW) return 0;
  uint32_t held = holdButton() + 30;
  if (held >= 1200) return buttonEvent(1, held);
  return buttonEvent(morePresses(1), held);
}

// Réveillé par le bouton (veille profonde) : l'appui a déjà eu lieu, on écoute s'il y en a d'autres
int pressesAfterWake() {
  if (PIN_BUTTON < 0) return BTN_SHORT;
  uint32_t held = digitalRead(PIN_BUTTON) == LOW ? holdButton() : 0;
  if (held >= 1200) return buttonEvent(1, held);
  return buttonEvent(morePresses(1), held);
}

void screenChanged() {
  gModePending = true;  // à signaler au serveur à la prochaine synchro
  gForceFull = true;    // changement de page : rafraîchissement complet
  lastSignature = "";
}

void onButton(int ev) {
  if (ev == BTN_SHORT) nextScreen(gMode, gStyle);
  else if (ev == BTN_LONG) {
    if (gMode != MODE_CLOCK) return;
    gStyle = nextClockStyle(gStyle);
  } else if (ev == BTN_DOUBLE) {  // Domicile <-> Travail : le serveur bascule à la prochaine synchro (tout de suite)
    gProfilePending = true;
    gForceFull = true;
    lastSignature = "";
    return;
  } else if (ev == BTN_TRIPLE) {  // QR code pour ajouter un téléphone
    gQrUntil = time(nullptr) + 180;
    gForceFull = true;
    lastSignature = "";
    return;
  } else if (ev == BTN_VERYLONG) {  // tout redessiner, tout recharger
    gLastSync = 0;
    gHaveDoc = false;
    gForceFull = true;
    lastSignature = "";
    return;
  }
  screenChanged();
}

// ------------------------------------------------------------------ batterie (coin en haut à droite)
int batteryLevel() {
  if (BATTERY_PIN < 0) return -1;
  return liPoPercent((int)analogReadMilliVolts(BATTERY_PIN) * 2);  // pont diviseur 1:2
}

// Icône à 5 barres, sans texte. right = bord droit, y = haut.
void drawBattery(int right, int y, int level) {
  if (!batteryShown(gBatSetting, level)) return;
  const int bw = 34, bh = 16;
  int x = right - bw - 3;
  display.fillRect(x, y, bw, bh, INK);              // contour (2 px)
  display.fillRect(x + 2, y + 2, bw - 4, bh - 4, PAPER);
  display.fillRect(x + bw, y + 5, 3, bh - 10, INK);  // borne
  int bars = batteryBars(level);
  for (int i = 0; i < bars; i++) display.fillRect(x + 4 + i * 6, y + 4, 4, bh - 8, INK);
  // pas de pourcentage : les barres suffisent (une seule barre = à recharger)
}

void drawBatteryCorner() { drawBattery(W - M, 12, batteryLevel()); }

// ------------------------------------------------------------------ chiffres « sept segments » épurés
// Barres à extrémités biseautées, sans cadre ni trait superflu. Fonctionne à n'importe quelle taille.
const uint8_t SEG_BITS[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};  // a b c d e f g = bits 0…6

void segH(int x, int y, int len, int t) {
  int hh = t / 2;
  display.fillRect(x + hh, y, len - t, t, INK);
  display.fillTriangle(x, y + hh, x + hh, y, x + hh, y + t - 1, INK);
  display.fillTriangle(x + len - 1, y + hh, x + len - 1 - hh, y, x + len - 1 - hh, y + t - 1, INK);
}

void segV(int x, int y, int len, int t) {
  int hh = t / 2;
  display.fillRect(x, y + hh, t, len - t, INK);
  display.fillTriangle(x + hh, y, x, y + hh, x + t - 1, y + hh, INK);
  display.fillTriangle(x + hh, y + len - 1, x, y + len - 1 - hh, x + t - 1, y + len - 1 - hh, INK);
}

void drawDigit7(int x, int y, int w, int h, int t, int g, int digit) {
  if (digit < 0 || digit > 9) return;
  uint8_t m = SEG_BITS[digit];
  int half = h / 2;
  int hx = x + t / 2 + g, hl = w - t - 2 * g;
  if (m & 0x01) segH(hx, y, hl, t);                             // a
  if (m & 0x40) segH(hx, y + half - t / 2, hl, t);              // g
  if (m & 0x08) segH(hx, y + h - t, hl, t);                     // d
  int vy1 = y + t / 2 + g, vl1 = half - t / 2 - 2 * g;
  int vy2 = y + half + g, vl2 = h - half - t / 2 - 2 * g;
  if (m & 0x20) segV(x, vy1, vl1, t);                           // f
  if (m & 0x02) segV(x + w - t, vy1, vl1, t);                   // b
  if (m & 0x10) segV(x, vy2, vl2, t);                           // e
  if (m & 0x04) segV(x + w - t, vy2, vl2, t);                   // c
}

// « HH:MM » centré sur cx, haut des chiffres à y. Le « 1 » n'occupe que la largeur d'un trait (comme dans une vraie
// police), pour que l'heure soit visuellement centrée ; sans zéro devant l'heure si l'option est coupée.
int digitW(int d, int dw, int t) { return d == 1 ? t : dw; }

void drawBigTime(int hour, int minute, int cx, int y, int dw, int dh, int t) {
  int g = t / 6 + 2, gap = t + 10, colonW = t;
  if (t <= 8) { g = 2; gap = 22; }  // chiffres fins : plus d'air entre eux
  int d[4] = {hour / 10, hour % 10, minute / 10, minute % 10};
  bool skip = !gClockOpts.zero && hour < 10;
  int total = colonW + gap;
  for (int i = skip ? 1 : 0; i < 4; i++) total += digitW(d[i], dw, t) + gap;
  total -= gap;
  int x = cx - total / 2;
  for (int i = skip ? 1 : 0; i < 4; i++) {
    if (i == 2) {  // les deux points
      display.fillRect(x, y + dh / 3 - t / 2, t, t, INK);
      display.fillRect(x, y + 2 * dh / 3 - t / 2, t, t, INK);
      x += colonW + gap;
    }
    int w = digitW(d[i], dw, t);
    drawDigit7(x, y, w, dh, t, g, d[i]);
    x += w + gap;
  }
}

void centerText(int cx, int y, const String& s, const uint8_t* font) {
  text(cx - textWidth(s.c_str(), font) / 2, y, s.c_str(), font);
}

String dateLong(const struct tm& lt) {
  return String(DAYS_LONG[mondayFirst(lt)]) + " " + lt.tm_mday + " " + MONTHS_LONG[lt.tm_mon];
}

// Heure (h, min) du prochain passage d'un réveil, en tenant compte d'une heure avancée
void nextRingHM(const AlarmCfg& a, time_t now, int* h, int* m) {
  long s = secondsToNextRing(a, now, gUtcOffset, 0);
  struct tm rt;
  localTm(now + (s > 0 ? s : 0), gUtcOffset, &rt);
  *h = rt.tm_hour;
  *m = rt.tm_min;
}

// « Réveil 6:45 » / « Réveil 6:30 · avancé » / « Répétition 7:04 » / "" — la ligne discrète sous les horloges
String alarmLine(time_t now) {
  if (gSnoozeUntil > now) {
    struct tm st;
    localTm(gSnoozeUntil, gUtcOffset, &st);
    return String("Répétition ") + hhmmStr(st.tm_hour, st.tm_min);
  }
  int i = nextAlarmIndex(now);
  if (i < 0) return "";
  int h, m;
  nextRingHM(gAlarms[i], now, &h, &m);
  bool early = gAlarms[i].adjDay >= dayNumber(now, gUtcOffset);
  return String("Réveil ") + hhmmStr(h, m) + (early ? " · avancé (trafic)" : "");
}

// ------------------------------------------------------------------ message envoyé depuis le téléphone
// Une pastille noire, texte blanc, en haut à gauche des horloges (en bas de l'écran Transports, voir drawDisplay)
bool messageActive(time_t now) { return gMsg[0] && gMsgUntil > now; }

void drawMessagePill(int x, int y, int maxW) {
  String t = messageActive(time(nullptr)) ? String(gMsg) : String(gBand);  // message, sinon anniversaire / rendez-vous
  if (!t.length()) return;
  u8g2.setFont(u8g2_font_helvB14_tf);
  while (t.length() > 1 && u8g2.getUTF8Width(t.c_str()) > maxW - 28) popUtf8(t);
  int w = u8g2.getUTF8Width(t.c_str()) + 28;
  display.fillRoundRect(x, y, w, 30, 15, INK);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  u8g2.drawUTF8(x + 14, y + 21, t.c_str());
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

// Ligne d'infos sous l'heure, selon les options : « lundi 2 novembre · 11° » puis « Réveil 6:45 »
String infoLine(time_t now, const struct tm& lt) {
  String out = gClockOpts.date ? dateLong(lt) : String("");
  if (gClockOpts.weather && gWxValid) out += (out.length() ? "  ·  " : "") + String(gWxNow) + "°";
  if (gClockOpts.sun && gSunValid) out += (out.length() ? "  ·  " : "") + String("Soleil ") + gSunRise + " · " + gSunSet;
  return out;
}

// ------------------------------------------------------------------ 1. horloge numérique
void drawDigitalClock(time_t now, const struct tm& lt) {
  String info = infoLine(now, lt);
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  int lines = (info.length() ? 1 : 0) + (al.length() ? 1 : 0);
  int top = lines == 0 ? 122 : lines == 1 ? 96 : 78;  // l'heure reste centrée quand on retire des lignes
  bool thin = gClockOpts.thin;
  drawBigTime(lt.tm_hour, lt.tm_min, W / 2, top, thin ? 118 : 120, 236, thin ? 7 : 18);
  int y = top + 236 + 78;
  if (info.length()) { centerText(W / 2, y, info, u8g2_font_helvR24_tf); y += 50; }
  if (al.length()) centerText(W / 2, info.length() ? y : top + 236 + 70, al, u8g2_font_helvR18_tf);
}

// ------------------------------------------------------------------ 1 bis. horloge classique : de vrais chiffres
// La plus grande police de l'écran (92 px) dessinée deux fois plus grande, bords lissés (algorithme Scale2x) :
// des chiffres d'environ 180 px de haut, sans l'effet « sept segments ».
#ifdef HOST_HARNESS
void drawText2x(int x, int base, const char* s, const uint8_t* font) { u8g2.drawUTF8x2(x, base, s, font); }
#else
void drawText2x(int x, int base, const char* s, const uint8_t* font) {
  u8g2.setFont(font);
  int asc = u8g2.getFontAscent(), desc = -u8g2.getFontDescent();
  int w = u8g2.getUTF8Width(s) + 4, h = asc + desc + 4;
  GFXcanvas1 cv(w, h);  // le texte est d'abord dessiné en petit, hors écran
  cv.fillScreen(0);
  u8g2.begin(cv);
  u8g2.setFontMode(1);
  u8g2.setForegroundColor(1);
  u8g2.setBackgroundColor(0);
  u8g2.setFont(font);
  u8g2.drawUTF8(2, asc + 2, s);
  u8g2.begin(display);
  u8g2.setFontMode(1);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
  auto P = [&](int i, int j) -> bool { return i >= 0 && j >= 0 && i < w && j < h && cv.getPixel(i, j); };
  int ox = x - 4, oy = base - 2 * (asc + 2);
  for (int j = 0; j < h; j++)
    for (int i = 0; i < w; i++) {
      bool p = P(i, j), A = P(i, j - 1), B = P(i + 1, j), C = P(i - 1, j), D = P(i, j + 1);
      bool e0 = (C == A && C != D && A != B) ? A : p, e1 = (A == B && A != C && B != D) ? B : p;
      bool e2 = (D == C && D != B && C != A) ? C : p, e3 = (B == D && B != A && D != C) ? D : p;
      if (e0) display.drawPixel(ox + 2 * i, oy + 2 * j, INK);
      if (e1) display.drawPixel(ox + 2 * i + 1, oy + 2 * j, INK);
      if (e2) display.drawPixel(ox + 2 * i, oy + 2 * j + 1, INK);
      if (e3) display.drawPixel(ox + 2 * i + 1, oy + 2 * j + 1, INK);
    }
}
#endif

void drawClassicClock(time_t now, const struct tm& lt) {
  String t = String(gClockOpts.zero && lt.tm_hour < 10 ? "0" : "") + hhmmStr(lt.tm_hour, lt.tm_min);
  String info = infoLine(now, lt);
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  int lines = (info.length() ? 1 : 0) + (al.length() ? 1 : 0);
  int base = lines == 0 ? 332 : lines == 1 ? 300 : 280;  // l'heure reste centrée quand on retire des lignes
  int tw = 2 * textWidth(t.c_str(), u8g2_font_logisoso92_tn);
  drawText2x((W - tw) / 2, base, t.c_str(), u8g2_font_logisoso92_tn);
  int y = base + 62;
  if (info.length()) { centerText(W / 2, y, info, u8g2_font_helvR24_tf); y += 46; }
  if (al.length()) centerText(W / 2, y, al, u8g2_font_helvR18_tf);
}

// ------------------------------------------------------------------ 4. l'heure en toutes lettres
void drawWordsClock(time_t now, const struct tm& lt) {
  char l2[24], l3[24];
  frenchTime(lt.tm_hour, lt.tm_min, l2, sizeof l2, l3, sizeof l3);
  String info = infoLine(now, lt);
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  int y = info.length() || al.length() ? 132 : 160;
  centerText(W / 2, y, "il est", u8g2_font_helvR24_tf);
  centerText(W / 2, y + 86, String(l2), u8g2_font_logisoso58_tf);
  centerText(W / 2, y + 170, String(l3), u8g2_font_logisoso58_tf);
  String foot = info;
  if (al.length()) foot += (foot.length() ? "  ·  " : "") + al;
  if (foot.length()) centerText(W / 2, H - 34, foot, u8g2_font_helvR18_tf);
}

// ------------------------------------------------------------------ 2. horloge à aiguilles
// Aiguille effilée : quadrilatère de la base (largeur w) à la pointe (largeur w/3)
void hand(int cx, int cy, float angle, int len, int tail, int w) {
  float s = sin(angle), c = -cos(angle);  // 0 rad = midi, sens horaire
  float px = -c, py = s;                   // perpendiculaire
  float bx = cx - s * tail, by = cy - c * tail, tx = cx + s * len, ty = cy + c * len;
  float hw = w / 2.0f, tw = w / 6.0f;
  int x0 = bx + px * hw, y0 = by + py * hw, x1 = bx - px * hw, y1 = by - py * hw;
  int x2 = tx - px * tw, y2 = ty - py * tw, x3 = tx + px * tw, y3 = ty + py * tw;
  display.fillTriangle(x0, y0, x1, y1, x2, y2, INK);
  display.fillTriangle(x0, y0, x2, y2, x3, y3, INK);
}

void drawAnalogClock(time_t now, const struct tm& lt) {
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  bool wx = gClockOpts.weather && gWxValid;
  int infoH = (gClockOpts.date ? 96 : 0) + (wx ? 44 : 0) + (al.length() ? 30 : 0);
  const int r = 196, cy = H / 2;
  const int cx = infoH ? 250 : W / 2;  // sans informations à droite, le cadran est au centre de l'écran
  for (int i = 0; i < 60 && gClockOpts.ticks < 2; i++) {  // graduations : 4 longues, 8 moyennes, minutes en points
    float a = i * PI / 30;
    float s = sin(a), c = -cos(a);
    if (i % 15 == 0) hand(cx + s * (r - 16), cy + c * (r - 16), a, 16, 14, 8);
    else if (i % 5 == 0) hand(cx + s * (r - 10), cy + c * (r - 10), a, 10, 10, 5);
    else if (gClockOpts.ticks == 0) display.fillCircle(cx + s * (r - 2), cy + c * (r - 2), 1, INK);
  }
  for (int n = 1; n <= 12 && gClockOpts.numerals; n++) {  // chiffres : 12 3 6 9, ou tous
    if (gClockOpts.numerals == 1 && n % 3) continue;
    float a = n * PI / 6;
    const uint8_t* f = n % 3 ? u8g2_font_helvR18_tf : u8g2_font_helvB24_tf;
    int rr = r - (gClockOpts.ticks < 2 ? 52 : 30);
    String t(n);
    text(cx + sin(a) * rr - textWidth(t.c_str(), f) / 2, cy - cos(a) * rr + (n % 3 ? 7 : 9), t.c_str(), f);
  }
  float mAngle = (lt.tm_min + lt.tm_sec / 60.0f) * PI / 30;
  float hAngle = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6;
  hand(cx, cy, hAngle, (int)(r * 0.52f), 18, 16);
  hand(cx, cy, mAngle, (int)(r * 0.82f), 22, 11);
  display.fillCircle(cx, cy, 11, INK);
  display.fillCircle(cx, cy, 3, PAPER);

  if (!infoH) return;
  const int tx = 500;  // colonne de droite, centrée verticalement : jour, date, météo, réveil
  int y = H / 2 - infoH / 2 + 26;
  if (gClockOpts.date) {
    text(tx, y, DAYS_CAP[mondayFirst(lt)], u8g2_font_helvB24_tf);
    text(tx, y + 38, (String(lt.tm_mday) + " " + MONTHS_LONG[lt.tm_mon]).c_str(), u8g2_font_helvR24_tf);
    y += 96;
  }
  if (wx) {
    iconWeather(gWxIcon, tx, y - 22);
    text(tx + 40, y, (String(gWxNow) + "°").c_str(), u8g2_font_helvR18_tf);
    y += 44;
  }
  if (al.length()) text(tx, y, al.c_str(), u8g2_font_helvR18_tf);
}

// ------------------------------------------------------------------ 5. grille de lettres
// Les mots de l'heure s'allument en blanc sur une pastille noire ; les autres lettres restent discrètes.
void drawGridClock(time_t, const struct tm& lt) {
  GridWord w[8];
  int n = gridWords(lt.tm_hour, lt.tm_min, w);
  const int x0 = 100, dx = 60, y0 = 64, dy = 39;  // centre de la première case, pas entre les cases
  bool lit[10][11] = {};
  for (int i = 0; i < n; i++) {
    for (int k = 0; k < w[i].n; k++) lit[w[i].r][w[i].c + k] = true;
    int left = x0 + w[i].c * dx - 25, right = x0 + (w[i].c + w[i].n - 1) * dx + 25;
    display.fillRoundRect(left, y0 + w[i].r * dy - 16, right - left, 33, 16, INK);
  }
  char ch[2] = {0, 0};
  for (int r = 0; r < 10; r++)
    for (int c = 0; c < 11; c++) {
      ch[0] = GRID_ROWS[r][c];
      int cx = x0 + c * dx, by = y0 + r * dy;
      if (lit[r][c]) {
        u8g2.setForegroundColor(PAPER);
        u8g2.setBackgroundColor(INK);
        text(cx - textWidth(ch, u8g2_font_helvB18_tf) / 2, by + 9, ch, u8g2_font_helvB18_tf);
        u8g2.setForegroundColor(INK);
        u8g2.setBackgroundColor(PAPER);
      } else {
        text(cx - textWidth(ch, u8g2_font_helvR14_tf) / 2, by + 7, ch, u8g2_font_helvR14_tf);
      }
    }
}

// Lune : disque, partie éclairée selon la phase (0 nouvelle … 4 pleine … 7)
void drawMoon(int cx, int cy, int r, int phase) {
  display.fillCircle(cx, cy, r, INK);
  display.fillCircle(cx, cy, r - 2, PAPER);
  if (phase == 4) return;                     // pleine lune : disque clair cerclé
  if (phase == 0) { display.fillCircle(cx, cy, r, INK); return; }
  float k = cosf(phase * 3.14159f / 4);       // 1 → -1 : forme du terminateur
  bool waxing = phase < 4;
  for (int dy = -r + 2; dy <= r - 2; dy++) {
    int half = (int)sqrtf((float)(r - 2) * (r - 2) - dy * dy);
    int edge = (int)(half * k);
    // partie sombre : du bord non éclairé jusqu'au terminateur
    if (waxing) display.fillRect(cx - half, cy + dy, half + edge + 1 > 0 ? half + edge + 1 : 0, 1, INK);
    else display.fillRect(cx - edge, cy + dy, half + edge + 1 > 0 ? half + edge + 1 : 0, 1, INK);
  }
}

// ------------------------------------------------------------------ 6. calendrier : le jour en grand
void drawCalendarClock(time_t now, const struct tm& lt) {
  centerText(W / 2, 112, DAYS_CAP[mondayFirst(lt)], u8g2_font_helvR24_tf);
  centerText(W / 2, 250, String(lt.tm_mday), u8g2_font_logisoso92_tn);
  centerText(W / 2, 298, MONTHS_LONG[lt.tm_mon], u8g2_font_helvR24_tf);
  centerText(W / 2, 392, hhmmStr(lt.tm_hour, lt.tm_min), u8g2_font_logisoso42_tf);
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  if (al.length()) centerText(W / 2, 440, al, u8g2_font_helvR18_tf);
  if (gClockOpts.moon && gMoon >= 0) drawMoon(W - M - 34, 74, 22, gMoon);  // phase de la lune, discrète, en haut à droite
}

// ------------------------------------------------------------------ 3. horloge + réveil (horloge de chevet)
// La grande heure et la date ; sous le trait, comme l'écran Transport : le réveil à gauche, la météo à droite.
void drawAlarmClock(time_t now, const struct tm& lt) {
  drawBigTime(lt.tm_hour, lt.tm_min, W / 2, 50, 92, 176, 14);
  centerText(W / 2, 278, dateLong(lt), u8g2_font_helvR18_tf);
  const int ruleY = 388, base = 444;
  display.fillRect(M, ruleY, W - 2 * M, 2, INK);
  int ai = nextAlarmIndex(now);
  String al;
  if (gSnoozeUntil > now) {
    struct tm st;
    localTm(gSnoozeUntil, gUtcOffset, &st);
    al = hhmmStr(st.tm_hour, st.tm_min);
    text(M, base, "Répétition", u8g2_font_helvR18_tf);
  } else if (ai >= 0) {
    int h, m;
    nextRingHM(gAlarms[ai], now, &h, &m);
    al = hhmmStr(h, m);
    bool early = gAlarms[ai].adjDay >= dayNumber(now, gUtcOffset);
    text(M, base, early ? "Réveil avancé" : "Réveil", u8g2_font_helvR18_tf);
  } else {
    text(M, base, "Pas de réveil", u8g2_font_helvR18_tf);
  }
  if (al.length()) {
    int lw = textWidth(gSnoozeUntil > now ? "Répétition" : (ai >= 0 && gAlarms[ai].adjDay >= dayNumber(now, gUtcOffset) ? "Réveil avancé" : "Réveil"), u8g2_font_helvR18_tf);
    text(M + lw + 12, base, al.c_str(), u8g2_font_helvB24_tf);
  }
  if (gWxValid) {
    String t = String(gWxMin) + "° / " + gWxMax + "°";
    int tw = textWidth(t.c_str(), u8g2_font_helvB24_tf);
    text(W - M, base, t.c_str(), u8g2_font_helvB24_tf, true);
    iconWeather(gWxIcon, W - M - tw - 40, base - 27);
  }
}

// ------------------------------------------------------------------ choix de l'écran horloge
String pauseLine(time_t now) {
  if (gPausedUntil <= now) return "Quai d'heure · en veille";
  struct tm pt;
  localTm(gPausedUntil, gUtcOffset, &pt);
  return String("Quai d'heure · en pause jusqu'à ") + hhmmStr(pt.tm_hour, pt.tm_min);
}

void drawClockScreen(JsonDocument&) {
  setColors(gClockOpts.dark);
  display.fillScreen(PAPER);
  time_t now = time(nullptr);
  if (!gScreenOn || gPausedUntil > now) {  // interrupteur « Écran » coupé, ou pause rapide
    text(M, H - M, pauseLine(now).c_str(), u8g2_font_helvR14_tf);
    drawBatteryCorner();
    return;
  }
  if (gQrUntil > now) { drawPairing(); return; }
  if (gAwayUntil > now) { drawAway(); return; }
  struct tm lt;
  localTm(now, gUtcOffset, &lt);
  if (gStyle == STYLE_ANALOG) drawAnalogClock(now, lt);
  else if (gStyle == STYLE_ALARM) drawAlarmClock(now, lt);
  else if (gStyle == STYLE_WORDS) drawWordsClock(now, lt);
  else if (gStyle == STYLE_GRID) drawGridClock(now, lt);
  else if (gStyle == STYLE_CALENDAR) drawCalendarClock(now, lt);
  else if (gStyle == STYLE_CLASSIC) drawClassicClock(now, lt);
  else drawDigitalClock(now, lt);
  drawMessagePill(M, 8, W - 2 * M - 190);  // la batterie occupe le coin droit
  drawBatteryCorner();
}

// Affiche l'horloge à partir de l'heure interne (sans réseau). Ne rafraîchit l'écran que si l'affichage change.
void showClock(bool full) {
  time_t now = time(nullptr);
  struct tm lt;
  localTm(now, gUtcOffset, &lt);
  int lv = batteryLevel();
  String sig = String("clk|") + gStyle + "|" + lt.tm_hour + ":" + lt.tm_min + "|" + alarmLine(now) + "|" +
               gScreenOn + "|" + (gPausedUntil > now) + "|" + (batteryShown(gBatSetting, lv) ? batteryBars(lv) : -1) +
               "|" + gWxValid + gWxMin + gWxMax + gWxNow + "|" + (messageActive(now) ? gMsg : "") + "|" + gClockOpts.dark +
               gClockOpts.date + gClockOpts.weather + gClockOpts.alarm + gClockOpts.ticks + gClockOpts.thin +
               gClockOpts.numerals + gClockOpts.zero + "|" + gCorner + "|" + gBand + gClockOpts.sun + gClockOpts.moon + gMoon +
               "|" + (gQrUntil > now) + (gAwayUntil > now);
  if (sig == lastSignature && !full) return;
  lastSignature = sig;
  JsonDocument none;
  render(full, drawClockScreen, none);
}

// ------------------------------------------------------------------ écran de sonnerie
void drawAlarmScreen(JsonDocument&) {
  setColors(gClockOpts.dark);
  display.fillScreen(PAPER);
  time_t now = time(nullptr);
  struct tm lt;
  localTm(now, gUtcOffset, &lt);
  centerText(W / 2, 84, "Réveil", u8g2_font_helvB24_tf);
  if (gAlarms[gRingIdx].adjDay == dayNumber(now, gUtcOffset) && gTrafficReason[0])  // pourquoi il sonne plus tôt
    centerText(W / 2, H - 100, String("Plus tôt : ") + gTrafficReason, u8g2_font_helvB18_tf);
  drawBigTime(lt.tm_hour, lt.tm_min, W / 2, 120, 96, 190, 14);
  if (PIN_BUTTON >= 0) {
    char hint[64];
    snprintf(hint, sizeof(hint), "Appui court : répéter (%d min)   ·   Appui long : arrêter", gAlarms[gRingIdx].snooze);
    centerText(W / 2, H - 60, String(hint), u8g2_font_helvR18_tf);
  }
}

// Fait sonner le réveil jusqu'à un appui (ou ALARM_MAX_SECONDS). Appui court : répétition ; appui long : arrêt.
// Réveil progressif : la sonnerie commence doucement (voir alarmTone dans logic.h).
void ringAlarm(int idx) {
  if (idx < 0 || idx >= gAlarmCount) idx = 0;
  gRingIdx = idx;
  const AlarmCfg& a = gAlarms[idx];
  time_t now = time(nullptr);
  gLastRing[idx] = dayNumber(now, gUtcOffset);
  gSnoozeUntil = 0;
  buzzerSet(alarmTone(0, a.gentle));  // le son commence pendant le rafraîchissement de l'écran
  JsonDocument none;
  render(false, drawAlarmScreen, none);
  uint32_t start = millis();
  while (millis() - start < ALARM_MAX_SECONDS * 1000UL) {
    buzzerSet(alarmTone(millis() - start, a.gentle));
    int ev = pollButton();
    if (ev == 1) {  // répéter
      gSnoozeUntil = time(nullptr) + (time_t)a.snooze * 60;
      gSnoozeIdx = idx;
      break;
    }
    if (ev == 2) break;  // arrêter
    delay(10);
  }
  buzzerSet(0);
  lastSignature = "";
  gForceFull = true;
}

// Attend `seconds` secondes en surveillant le réveil et le bouton.
// Renvoie true si quelque chose demande de redessiner tout de suite (bouton, sonnerie).
bool idleWait(uint32_t seconds) {
  uint32_t t0 = millis();
  while (millis() - t0 < seconds * 1000UL) {
    int ring = alarmShouldRing();
    if (ring >= 0) {
      ringAlarm(ring);
      return true;
    }
    int ev = pollButton();
    if (ev != 0) {
      onButton(ev);
      return true;
    }
    delay(40);
  }
  return false;
}

#endif
