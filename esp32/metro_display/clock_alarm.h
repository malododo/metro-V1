#include "art_1900b.h"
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
const uint8_t BUZZER_DUTY[6] = {0, 4, 12, 30, 70, 128};  // volume 1 (doux) à 5 (fort) : rapport cyclique sur 8 bits

void buzzerBegin() {
  if (PIN_BUZZER < 0) return;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(PIN_BUZZER, ALARM_FREQ, 8);
#else
  ledcSetup(BUZZER_CHANNEL, ALARM_FREQ, 8);
  ledcAttachPin(PIN_BUZZER, BUZZER_CHANNEL);
#endif
}

// Une note : fréquence en Hz (0 = silence) et volume de 1 à 5
static int curF = 0, curV = 0;
void buzzerTone(int freq, int volume) {
  if (PIN_BUZZER < 0) return;
  if (freq <= 0) volume = 0;
  if (volume < 0) volume = 0;
  if (volume > 5) volume = 5;
  if (freq > 0 && freq != curF) {
    curF = freq;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcChangeFrequency(PIN_BUZZER, freq, 8);
#else
    ledcChangeFrequency(BUZZER_CHANNEL, freq, 8);
#endif
    curV = -1;  // le rapport cyclique est à réécrire après un changement de fréquence
  }
  if (volume == curV) return;
  curV = volume;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_BUZZER, BUZZER_DUTY[volume]);
#else
  ledcWrite(BUZZER_CHANNEL, BUZZER_DUTY[volume]);
#endif
}
void buzzerSet(int volume) { buzzerTone(volume ? ALARM_FREQ : 0, volume); }  // ancien bip

// ------------------------------------------------------------------ son envoyé depuis le téléphone (/snd.bin)
// 8 000 échantillons par seconde, 8 bits : joués en faisant varier le rapport cyclique d'une porteuse à 62,5 kHz
// (inaudible). Un buzzer passif rend un son grêle mais reconnaissable ; un petit haut-parleur fait bien mieux.
const uint32_t SND_RATE = 8000;
bool soundCached();
int pollButton();
void pcmCarrier(bool on) {
  if (PIN_BUZZER < 0) return;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcChangeFrequency(PIN_BUZZER, on ? 62500 : ALARM_FREQ, 8);
  ledcWrite(PIN_BUZZER, 0);
#else
  ledcChangeFrequency(BUZZER_CHANNEL, on ? 62500 : ALARM_FREQ, 8);
  ledcWrite(BUZZER_CHANNEL, 0);
#endif
  curF = 0;  // la prochaine note réécrit fréquence et volume
  curV = -1;
}
inline void pcmWrite(uint8_t sample, int volume) {
  int v = 128 + ((int)sample - 128) * (volume < 1 ? 1 : volume) / 5;
  v = v < 0 ? 0 : (v > 255 ? 255 : v);
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_BUZZER, (uint32_t)v / 2);
#else
  ledcWrite(BUZZER_CHANNEL, (uint32_t)v / 2);
#endif
}
#ifdef HOST_HARNESS
bool soundCached() { return false; }
bool downloadSound() { return false; }
int playSoundSlice(uint32_t& pos, uint32_t ms, int volume) { delay(ms); return 0; }
#else
// Joue `ms` millisecondes du son à partir de pos (le son reboucle). Renvoie l'événement du bouton (0 : rien).
int playSoundSlice(uint32_t& pos, uint32_t ms, int volume) {
  if (!soundCached()) { delay(ms); return 0; }
  File f = LittleFS.open("/snd.bin", "r");
  if (!f || f.size() < 800) { if (f) f.close(); delay(ms); return 0; }
  uint32_t size = f.size();
  f.seek(pos % size);
  uint8_t buf[256];
  uint32_t t0 = millis();
  uint32_t next = micros();
  int ev = 0;
  while (millis() - t0 < ms && !ev) {
    int n = f.read(buf, sizeof(buf));
    if (n <= 0) { f.seek(0); pos = 0; continue; }
    for (int i = 0; i < n; i++) {
      while ((int32_t)(micros() - next) < 0) {}
      pcmWrite(buf[i], volume);
      next += 1000000 / SND_RATE;
    }
    pos += n;
    ev = pollButton();
  }
  f.close();
  return ev;
}
#endif

// Joue la sonnerie choisie pendant ms (écoute depuis l'appli, carillon des heures)
void playTone(uint8_t tone, uint32_t ms, bool gentle) {
  if (tone == TONE_FICHIER && soundCached()) {
    uint32_t pos = 0;
    pcmCarrier(true);
    playSoundSlice(pos, ms, gVolume);
    pcmCarrier(false);
    buzzerTone(0, 0);
    return;
  }
  uint32_t t0 = millis();
  while (millis() - t0 < ms) {
    uint32_t e = millis() - t0;
    buzzerTone(ringtoneFreq(tone, e, gentle), ringVolume(e, gentle, gVolume));
    delay(5);
  }
  buzzerTone(0, 0);
}
void clickBeep() {
  if (!gButtonBeep) return;
  buzzerTone(3800, gVolume > 2 ? 2 : 1);
  delay(25);
  buzzerTone(0, 0);
}
// À l'heure pile (dans la plage choisie) : les deux premières notes du carillon
void maybeChime(time_t now) {
  if (!gChime || !timeIsValid(now)) return;
  time_t loc = now + gUtcOffset;
  long hourId = (long)(loc / 3600);
  struct tm lt;
  gmtime_r(&loc, &lt);
  if (hourId == gLastChime || !chimeNow(lt.tm_hour, lt.tm_min, gChimeStart, gChimeEnd)) return;
  gLastChime = hourId;
  playTone(TONE_CARILLON, 760, false);
}

// ------------------------------------------------------------------ temps
void setSystemTime(time_t epoch) {
  struct timeval tv;
  tv.tv_sec = epoch;
  tv.tv_usec = 0;
  settimeofday(&tv, nullptr);
}

uint32_t secondsToNextMinute(time_t now) { return 60 - (uint32_t)(now % 60); }

const char* DAYS_LONG_FR[7] = {"lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"};
const char* DAYS_CAP_FR[7] = {"Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"};
const char* DAY_LETTER[7] = {"L", "M", "M", "J", "V", "S", "D"};
const char* MONTHS_LONG_FR[12] = {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"};
const char* MONTHS_SHORT_FR[12] = {"janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."};  // 10.0 : cadran Épuré
// V14 (« Langue des jours », famille Journée) : les mêmes en anglais ; les noms en vigueur pendant le dessin d'un cadran
const char* DAYS_LONG_EN[7] = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"};
const char* MONTHS_LONG_EN[12] = {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"};
const char* MONTHS_SHORT_EN[12] = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
const char* const* DAYS_LONG = DAYS_LONG_FR;
const char* const* DAYS_CAP = DAYS_CAP_FR;
const char* const* MONTHS_LONG = MONTHS_LONG_FR;
const char* const* MONTHS_SHORT = MONTHS_SHORT_FR;
bool gDateShort = false;  // V14 : la date courte (« mer. 9 déc. ») plutôt qu'en entier

String tempTxt(int c);  // V14 : °C ou °F (faces_v14.h)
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
// 10.0 : l'état « déjà sonné aujourd'hui » et la répétition en cours suivent chaque réveil (heure + jours) et non plus
// sa place dans la liste (voir remapLastRing / remapSnooze dans logic.h) : plus de double sonnerie quand le réveil
// « Téléphone » arrive en tête, plus de réveil qui sonne aussitôt créé, plus de répétition perdue.
void setAlarms(const AlarmCfg* next, int n, const char* reason) {
  bool changed = n != gAlarmCount;
  for (int i = 0; i < n && !changed; i++) changed = !sameAlarm(next[i], gAlarms[i]);
  time_t nw = time(nullptr);
  if (changed && timeIsValid(nw)) {
    struct tm lt;
    localTm(nw, gUtcOffset, &lt);
    long last[MAX_ALARMS];
    remapLastRing(gAlarms, gLastRing, gAlarmCount, next, n, last, dayNumber(nw, gUtcOffset), secOfDay(lt));
    if (gSnoozeUntil > 0) {
      int k = remapSnooze(gAlarms, gAlarmCount, gSnoozeIdx, next, n);
      if (k < 0) gSnoozeUntil = 0;
      else gSnoozeIdx = k;
    }
    for (int i = 0; i < MAX_ALARMS; i++) gLastRing[i] = last[i];
  } else if (changed) {
    gSnoozeUntil = 0;
  }
  for (int i = 0; i < n; i++) gAlarms[i] = next[i];
  gAlarmCount = n;
  strlcpy(gTrafficReason, reason ? reason : "", sizeof(gTrafficReason));
  if (changed) saveAlarms();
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
// Court : Transport <-> Horloge · Long (1,2 s) : cadran suivant · Double : pause d'une heure (ou reprise)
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
  clickBeep();
  if (ev == BTN_SHORT) nextScreen(gMode, gHomeOn);
  else if (ev == BTN_LONG) {
    if (gMode != MODE_CLOCK) return;
    gStyle = nextMineStyle(gStyle, gMine, gMineN);  // V13 : le tour de « Mes cadrans »
  } else if (ev == BTN_DOUBLE) {  // pause d'une heure, ou reprise : le serveur s'en charge à la synchro (tout de suite)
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
// Batterie en haut à droite, dans la forme choisie (appli › Objet › Batterie) :
// barres (5 crans), jauge (remplie au prorata), chiffres (le pourcentage dans la pile, comme iOS) ou anneau.
void drawBattery(int right, int y, int level) {
  if (!batteryShown(gBatSetting, level)) return;
  int pct = level < 0 ? 0 : (level > 100 ? 100 : level);
  int left = right;  // bord gauche de l'icône (pour « 58 % » à côté)
  if (gBatStyle == 3) {  // anneau
    int cx = right - 11, cy = y + 8;
    display.drawCircle(cx, cy, 10, INK);
    for (int a = 0; a < pct * 36 / 10; a += 3) {
      float r = (a - 90) * 3.14159f / 180;
      display.fillCircle(cx + (int)(8 * cosf(r)), cy + (int)(8 * sinf(r)), 2, INK);
    }
    left = cx - 11;
  } else if (gBatStyle == 2) {  // chiffres dans la pile
    const int bw = 40, bh = 20;
    int x = right - bw - 3;
    display.fillRoundRect(x, y - 2, bw, bh, 5, INK);
    display.fillRect(x + bw, y + 4, 3, bh - 12, INK);
    String t = String(pct);
    u8g2.setForegroundColor(PAPER);
    u8g2.setBackgroundColor(INK);
    u8g2.setFont(F_B14);
    u8g2.drawUTF8(x + (bw - u8g2.getUTF8Width(t.c_str())) / 2, y + 14, t.c_str());
    u8g2.setForegroundColor(INK);
    u8g2.setBackgroundColor(PAPER);
    left = x;
  } else {
    const int bw = 34, bh = 16;
    int x = right - bw - 3;
    display.fillRect(x, y, bw, bh, INK);              // contour (2 px)
    display.fillRect(x + 2, y + 2, bw - 4, bh - 4, PAPER);
    display.fillRect(x + bw, y + 5, 3, bh - 10, INK);  // borne
    if (gBatStyle == 1) {  // jauge
      int fw = (bw - 8) * pct / 100;
      if (fw > 0) display.fillRect(x + 4, y + 4, fw < 2 ? 2 : fw, bh - 8, INK);
    } else {
      int bars = batteryBars(level);
      for (int i = 0; i < bars; i++) display.fillRect(x + 4 + i * 6, y + 4, 4, bh - 8, INK);
    }
    left = x;
  }
  if (gBatPercent && gBatStyle != 2) {
    String t = String(pct) + " %";
    u8g2.setFont(F_B14);
    u8g2.drawUTF8(left - 8 - u8g2.getUTF8Width(t.c_str()), y + 14, t.c_str());
  }
}

bool gBatOnInk = false;  // 10.0 : le coin est dans un bandeau noir (thème Quai) : la pile s'y dessine en blanc
void drawBatteryCorner() {
  if (gBatOnInk) { uint16_t t = INK; INK = PAPER; PAPER = t; }
  drawBattery(W - M, 12, batteryLevel());
  if (gBatOnInk) { uint16_t t = INK; INK = PAPER; PAPER = t; }
  gBatOnInk = false;
}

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
    if (i == 2) {  // les deux points (10.0 : ou un point au milieu, ou rien — réglage du cadran)
      if (gFaceSep == 0) {
        display.fillRect(x, y + dh / 3 - t / 2, t, t, INK);
        display.fillRect(x, y + 2 * dh / 3 - t / 2, t, t, INK);
      } else if (gFaceSep == 1) display.fillRect(x, y + dh / 2 - t / 2, t, t, INK);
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
  if (gDateShort) {  // V14 : « mer. 9 déc. » (« Wed 9 Dec »)
    String d = String(DAYS_LONG[mondayFirst(lt)]).substring(0, 3);
    return d + (DAYS_LONG == DAYS_LONG_EN ? " " : ". ") + lt.tm_mday + " " + MONTHS_SHORT[lt.tm_mon];
  }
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
bool musicActive(time_t now) { return gMusic[0] && gMusicUntil > now; }

// Texte posé sur le trait (ou dans la pastille des horloges) : le message, sinon la musique, sinon la bande du jour
String bandText(bool* music) {
  time_t now = time(nullptr);
  *music = false;
  if (messageActive(now)) return String(gMsg);
  if (musicActive(now)) { *music = true; return String(gMusic); }
  return String(gBand);
}

// Petite note de musique (13 px de haut), (x, base) = bas gauche
void noteGlyph(int x, int base, uint16_t c) {
  display.fillCircle(x + 3, base - 3, 3, c);
  display.fillRect(x + 5, base - 14, 2, 12, c);
  display.fillTriangle(x + 7, base - 14, x + 12, base - 10, x + 7, base - 9, c);
}

// Pastille centrée en haut (loin des coins arrondis et de la batterie)
void drawMessagePill(int cx, int y, int maxW) {
  bool music;
  String t = bandText(&music);  // message, sinon musique, sinon anniversaire / rendez-vous
  if (!t.length()) return;
  int nw = music ? 18 : 0;
  u8g2.setFont(F_B14);
  t = cutToWidth(t, maxW - 28 - nw);
  int w = u8g2.getUTF8Width(t.c_str()) + 28 + nw;
  int x = cx - w / 2;
  display.fillRoundRect(x, y, w, 30, 15, INK);
  if (music) noteGlyph(x + 14, y + 22, PAPER);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  u8g2.drawUTF8(x + 14 + nw, y + 21, t.c_str());
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

// ------------------------------------------------------------------ informations sous l'heure (4.0)
// Deux lignes au plus, qui tiennent toujours dans la largeur : « lundi 2 novembre · 11° » puis « Réveil 6:45 · Soleil 7:40 – 17:20 ».
// Le message du téléphone (ou le mot du jour) va tout en bas, posé sur un trait, comme sur l'écran Transport.
const char* SEP = "  ·  ";
void clockInfo(time_t now, const struct tm& lt, String& l1, String& l2) {
  l1 = gClockOpts.date ? dateLong(lt) : String("");
  if (gClockOpts.weather && gWxValid) l1 += (l1.length() ? SEP : "") + tempTxt(gWxNow);
  l2 = gClockOpts.alarm ? alarmLine(now) : String("");
  if (gClockOpts.sun && gSunValid) l2 += (l2.length() ? SEP : "") + String("Soleil ") + gSunRise + " · " + gSunSet;
}

// Texte centré qui tient dans la largeur : la police demandée, sinon plus petite, sinon coupé à la fin d'un mot
void centerFit(int cx, int y, const String& s, const uint8_t* f, int maxW) {
  const uint8_t* g = textWidth(s.c_str(), f) <= maxW ? f : smallerFont(f);
  String t = textWidth(s.c_str(), g) <= maxW ? s : cutToWidth(s, maxW);
  centerText(cx, y, t, g);
}

const int CLOCK_MSG_H = 66;  // hauteur réservée en bas pour le message
// Où va le message sur chaque cadran (5.0) : en bas sur un trait (la plupart), dans la colonne de droite (aiguilles,
// gare, empilé : le cadran garde toute sa taille), sous la courbe (soleil), jamais sur la grille de lettres.
bool msgInColumn() { return gStyle == STYLE_ANALOG || gStyle == STYLE_STATION || gStyle == STYLE_STACK; }
bool msgNever() { return gStyle == STYLE_GRID || is1900(gStyle); }  // V13 : 1900 → à la place de la date
int clockMsgH() {
  bool music;
  if (msgInColumn() || msgNever() || gStyle == STYLE_SUN) return 0;
  return bandText(&music).length() ? CLOCK_MSG_H : 0;
}

// Le message en bloc dans une colonne (cadrans à aiguilles, empilé) : un petit trait, puis deux ou trois lignes en gras.
// Renvoie la hauteur prise (0 sans message).
int columnMessageH(int w) {
  bool music;
  String t = bandText(&music);
  if (!t.length()) return 0;
  int n = 1, lw = 0;
  for (int i = 0, start = 0; i <= (int)t.length(); i++) {  // nombre de lignes, en coupant aux espaces
    if (i == (int)t.length() || t[i] == ' ') {
      int ww = textWidth(t.substring(start, i).c_str(), F_B18);
      if (lw && lw + ww > w) { n++; lw = ww; } else lw += ww;
      start = i;
    }
  }
  return 22 + (n > 3 ? 3 : n) * 28;
}
void drawColumnMessage(int x, int y, int w) {
  bool music;
  String t = bandText(&music);
  if (!t.length()) return;
  display.fillRect(x, y, 36, 3, INK);
  int nx = x;
  if (music) { noteGlyph(x, y + 40, INK); nx += 22; }
  drawWrapped(nx, y + 40, w - (nx - x), 28, 3, t, F_B18);
}
void drawClockMessage(int y) {  // sur un trait, en gras : lisible de loin
  bool music;
  String t = bandText(&music);
  if (!t.length()) return;
  display.fillRect(M, y, W - 2 * M, 2, INK);
  int nw = music ? 22 : 0;
  int maxW = W - 2 * M - 120 - nw;
  const uint8_t* f = textWidth(t.c_str(), F_B24) <= maxW ? F_B24 : F_B18;
  u8g2.setFont(f);
  t = cutToWidth(t, maxW);
  int tw = u8g2.getUTF8Width(t.c_str()) + nw;
  int x = (W - tw) / 2;
  display.fillRect(x - 18, y - 20, tw + 36, 40, PAPER);
  if (music) noteGlyph(x, y + 9, INK);
  u8g2.drawUTF8(x + nw, y + (f == F_B24 ? 11 : 9), t.c_str());
}

void drawStar(int cx, int cy, int r);  // 10.0 : les petits secrets (plus bas, après drawText2x)
void drawNoonWord(const char* w, int cx, int base);

// ------------------------------------------------------------------ 1. horloge numérique
void drawDigitalClock(time_t now, const struct tm& lt) {
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  int area = H - clockMsgH();
  int info = (l1.length() ? 50 : 0) + (l2.length() ? 40 : 0);
  int dh = 236;
  if (dh + info + 30 > area - 36) dh = area - 36 - info - 30;  // chiffres un peu moins hauts s'il le faut
  int top = (area - dh - info - (info ? 10 : 0)) / 2;
  bool thin = gFaceWeight == 0;  // 10.0 : épaisseur du cadran (fine 7, normale 18, grasse 26 px)
  int tt = (thin ? 7 : gFaceWeight == 2 ? 26 : 18) * dh / 236;
  if (const char* nw = noonWord(lt.tm_hour, lt.tm_min)) drawNoonWord(nw, W / 2, top + dh * 3 / 4);  // 10.0 : « Midi »
  else {
    drawBigTime(lt.tm_hour, lt.tm_min, W / 2, top, (thin ? 118 : gFaceWeight == 2 ? 124 : 120) * dh / 236, dh, tt < 5 ? 5 : tt);
    if (elevenEleven(lt.tm_hour, lt.tm_min)) drawStar(W - M - 6, top + 18, 16);  // 10.0 : 11:11
  }
  int y = top + dh + 52;
  if (l1.length()) { centerFit(W / 2, y, l1, F_R24, W - 2 * M); y += 40; }
  if (l2.length()) centerFit(W / 2, y, l2, F_R18, W - 2 * M);
}

// ------------------------------------------------------------------ 1 bis. horloge classique : de vrais chiffres
// La plus grande police de l'écran (92 px) dessinée deux fois plus grande, bords lissés (algorithme Scale2x) :
// des chiffres d'environ 180 px de haut, sans l'effet « sept segments ».
#ifdef HOST_HARNESS
void drawText2x(int x, int base, const char* s, const uint8_t* font, uint16_t color = GxEPD_BLACK + 2) {
  int prev = u8g2.fg;
  if (color != GxEPD_BLACK + 2) u8g2.setForegroundColor(color);
  u8g2.drawUTF8x2(x, base, s, font);
  u8g2.setForegroundColor(prev);
}
#else
// color : INK par défaut ; PAPER pour écrire en clair sur une plaque noire (horloge à palettes)
void drawText2x(int x, int base, const char* s, const uint8_t* font, uint16_t color = GxEPD_BLACK + 2) {
  if (color == GxEPD_BLACK + 2) color = INK;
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
      if (e0) display.drawPixel(ox + 2 * i, oy + 2 * j, color);
      if (e1) display.drawPixel(ox + 2 * i + 1, oy + 2 * j, color);
      if (e2) display.drawPixel(ox + 2 * i, oy + 2 * j + 1, color);
      if (e3) display.drawPixel(ox + 2 * i + 1, oy + 2 * j + 1, color);
    }
}
#endif

// ------------------------------------------------------------------ 10.0 : les petits secrets des cadrans à chiffres
// Une étoile à cinq branches (11:11), dessinée en triangles depuis son centre
void drawStar(int cx, int cy, int r) {
  int px[10], py[10];
  for (int i = 0; i < 10; i++) {
    float rr = (i % 2) ? r * 0.42f : (float)r;
    float a = -1.5707963f + i * 0.6283185f;
    px[i] = cx + (int)(rr * cosf(a));
    py[i] = cy + (int)(rr * sinf(a));
  }
  for (int i = 0; i < 10; i++) display.fillTriangle(cx, cy, px[i], py[i], px[(i + 1) % 10], py[(i + 1) % 10], INK);
}
// « Midi » / « Minuit » à la place des chiffres, aussi grand que possible dans la largeur
void drawNoonWord(const char* w, int cx, int base) {
  const uint8_t* F = u8g2_font_logisoso58_tf;
  int tw = 2 * textWidth(w, F);
  if (tw <= W - 2 * M) drawText2x(cx - tw / 2, base, w, F);
  else centerText(cx, base, String(w), F);
}

void drawClassicClock(time_t now, const struct tm& lt) {
  const uint8_t* F = u8g2_font_logisoso92_tn;
  String hh = String(gClockOpts.zero && lt.tm_hour < 10 ? "0" : "") + lt.tm_hour;
  String mm = String(lt.tm_min < 10 ? "0" : "") + lt.tm_min;
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  int area = H - clockMsgH();
  int info = (l1.length() ? 54 : 0) + (l2.length() ? 40 : 0);
  int base = (area - 184 - info) / 2 + 184;  // chiffres de 184 px, centrés avec leurs lignes
  // 10.0 : les heures et les minutes dessinées à part, le séparateur entre elles (« : », un point, ou rien) ;
  // « grasse » : chaque chiffre repassé 3 px plus loin
  int bold = gFaceWeight == 2 ? 3 : 0;
  int sw = 2 * textWidth(":", F);
  int tw = 2 * textWidth(hh.c_str(), F) + sw + 2 * textWidth(mm.c_str(), F) + bold;
  int x = (W - tw) / 2;
  if (const char* nw = noonWord(lt.tm_hour, lt.tm_min)) {  // 10.0 : « Midi », « Minuit »
    drawNoonWord(nw, W / 2, base - 20);
    int y = base + 54;
    if (l1.length()) { centerFit(W / 2, y, l1, F_R24, W - 2 * M); y += 40; }
    if (l2.length()) centerFit(W / 2, y, l2, F_R18, W - 2 * M);
    return;
  }
  if (elevenEleven(lt.tm_hour, lt.tm_min)) drawStar(W / 2, base - 216, 16);  // 10.0 : 11:11, une petite étoile au-dessus
  for (int k = 0; k <= bold; k += 3) drawText2x(x + k, base, hh.c_str(), F);
  x += 2 * textWidth(hh.c_str(), F);
  if (gFaceSep == 0) for (int k = 0; k <= bold; k += 3) drawText2x(x + k, base, ":", F);
  else if (gFaceSep == 1) display.fillCircle(x + sw / 2, base - 92, 13 + bold, INK);
  x += sw;
  for (int k = 0; k <= bold; k += 3) drawText2x(x + k, base, mm.c_str(), F);
  int y = base + 54;
  if (l1.length()) { centerFit(W / 2, y, l1, F_R24, W - 2 * M); y += 40; }
  if (l2.length()) centerFit(W / 2, y, l2, F_R18, W - 2 * M);
}

// ------------------------------------------------------------------ 4. l'heure en toutes lettres
void drawWordsClock(time_t now, const struct tm& lt) {
  char w2[24], w3[24];
  if (gClockOpts.wordsEn) englishTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);  // V14 : « Langue »
  else frenchTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  int area = H - clockMsgH();
  int info = (l1.length() ? 52 : 0) + (l2.length() ? 36 : 0);
  int block = 24 + 170 + info;
  int y = (area - block) / 2 + 24;
  centerText(W / 2, y, gClockOpts.wordsEn ? "it's" : "il est", F_R24);
  for (int k = 0; k <= (gFaceWeight == 2 ? 2 : 0); k += 2) {  // 10.0 : « grasse » : les mots repassés 2 px plus loin
    centerFit(W / 2 + k, y + 86, String(w2), u8g2_font_logisoso58_tf, W - 2 * M);
    centerFit(W / 2 + k, y + 170, String(w3), u8g2_font_logisoso58_tf, W - 2 * M);
  }
  int b = y + 170 + 52;
  if (l1.length()) { centerFit(W / 2, b, l1, F_R18, W - 2 * M); b += 36; }
  if (l2.length()) centerFit(W / 2, b, l2, F_R18, W - 2 * M);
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

// Bâton droit (horloge de gare) : de la distance « from » à « to » du centre, largeur w
void baton(int cx, int cy, float angle, int from, int to, int w) {
  float s = sin(angle), c = -cos(angle), px = -c, py = s, hw = w / 2.0f;
  float ax = cx + s * from, ay = cy + c * from, bx = cx + s * to, by = cy + c * to;
  int x0 = ax + px * hw, y0 = ay + py * hw, x1 = ax - px * hw, y1 = ay - py * hw;
  int x2 = bx - px * hw, y2 = by - py * hw, x3 = bx + px * hw, y3 = by + py * hw;
  display.fillTriangle(x0, y0, x1, y1, x2, y2, INK);
  display.fillTriangle(x0, y0, x2, y2, x3, y3, INK);
}

// station = true : horloge de gare (bâtons épais, aiguilles rectangulaires, aucun chiffre), à la manière des horloges suisses
void drawAnalogClock(time_t now, const struct tm& lt, bool station = false) {
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  bool wx = gClockOpts.weather && gWxValid;
  bool sun = gClockOpts.sun && gSunValid;
  const int colW = W - M - 500;
  int msgH = columnMessageH(colW);
  int infoH = (gClockOpts.date ? 96 : 0) + (wx ? 44 : 0) + (al.length() ? 34 : 0) + (sun ? 34 : 0);
  if (msgH) infoH += (infoH ? 18 : 0) + msgH;
  int area = H - clockMsgH();
  const int r = area / 2 - 14 < 196 ? area / 2 - 14 : 196, cy = area / 2;  // message en bas : un cadran un peu plus petit
  const int cx = infoH ? 250 : W / 2;  // sans informations à droite, le cadran est au centre de l'écran
  if (station) {
    for (int i = 0; i < 60; i++) {  // 12 bâtons épais pour les heures, 48 fins pour les minutes
      float a = i * PI / 30;
      if (i % 5 == 0) baton(cx, cy, a, r - 44, r - 4, 13);
      else baton(cx, cy, a, r - 16, r - 4, 5);
    }
    float mA = lt.tm_min * PI / 30;
    float hA = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6;
    float k = gFaceWeight == 0 ? 0.6f : gFaceWeight == 2 ? 1.4f : 1.0f;  // 10.0 : épaisseur des aiguilles
    baton(cx, cy, hA, -36, (int)(r * 0.62f), (int)(24 * k));  // aiguilles droites, avec une petite queue
    baton(cx, cy, mA, -46, (int)(r * 0.92f), (int)(17 * k));
    display.fillCircle(cx, cy, 9, INK);
  }
  for (int i = 0; i < 60 && gClockOpts.ticks < 2 && !station; i++) {  // graduations : 4 longues, 8 moyennes, minutes en points
    float a = i * PI / 30;
    float s = sin(a), c = -cos(a);
    if (i % 15 == 0) hand(cx + s * (r - 16), cy + c * (r - 16), a, 16, 14, 8);
    else if (i % 5 == 0) hand(cx + s * (r - 10), cy + c * (r - 10), a, 10, 10, 5);
    else if (gClockOpts.ticks == 0) display.fillCircle(cx + s * (r - 2), cy + c * (r - 2), 1, INK);
  }
  for (int n = 1; n <= 12 && gClockOpts.numerals && !station; n++) {  // chiffres : 12 3 6 9, ou tous
    if (gClockOpts.numerals == 1 && n % 3) continue;
    float a = n * PI / 6;
    const uint8_t* f = n % 3 ? F_R18 : F_B24;
    int rr = r - (gClockOpts.ticks < 2 ? 52 : 30);
    String t(n);
    text(cx + sin(a) * rr - textWidth(t.c_str(), f) / 2, cy - cos(a) * rr + (n % 3 ? 7 : 9), t.c_str(), f);
  }
  if (!station) {
    float mAngle = (lt.tm_min + lt.tm_sec / 60.0f) * PI / 30;
    float hAngle = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6;
    float k = gFaceWeight == 0 ? 0.6f : gFaceWeight == 2 ? 1.5f : 1.0f;  // 10.0 : épaisseur des aiguilles
    hand(cx, cy, hAngle, (int)(r * 0.52f), 18, (int)(16 * k));
    hand(cx, cy, mAngle, (int)(r * 0.82f), 22, (int)(11 * k));
    display.fillCircle(cx, cy, 11, INK);
    display.fillCircle(cx, cy, 3, PAPER);
  }

  if (!infoH) return;
  const int tx = 500;  // colonne de droite, centrée verticalement : jour, date, météo, réveil, soleil
  int y = cy - infoH / 2 + 26;
  if (gClockOpts.date) {
    text(tx, y, DAYS_CAP[mondayFirst(lt)], F_B24);
    text(tx, y + 38, (String(lt.tm_mday) + " " + MONTHS_LONG[lt.tm_mon]).c_str(), F_R24);
    y += 96;
  }
  if (wx) {
    iconWeather(gWxIcon, tx, y - 22);
    text(tx + 40, y, (tempTxt(gWxNow)).c_str(), F_R18);
    y += 44;
  }
  if (al.length()) { line(tx, y, W - M - tx, al, F_R18); y += 34; }
  if (sun) { line(tx, y, W - M - tx, String("Soleil ") + gSunRise + " · " + gSunSet, F_R18); y += 34; }
  if (msgH) drawColumnMessage(tx, y - 18 + (y > cy - infoH / 2 + 26 ? 10 : -8), colW);
}

// ------------------------------------------------------------------ 10.0 · Affiche : l'heure en lettres, en très grand
// « Il est » en petit, puis chaque mot de l'heure sur sa ligne, à gauche (« neuf / heures / moins dix »), en chiffres de
// 84 px (la police de 42 px dessinée deux fois plus grande) ; en 58 px si une ligne ne tient pas. La date et la météo dessous.
// ------------------------------------------------------------------ V13 : la famille « 1900 » (Hector Guimard)
// Trois cadrans d'après les entrées de métro de 1900 : « L'entrée » (deux candélabres, l'heure sur l'enseigne, la date
// dans son cartouche, la balustrade à écussons), « Le cartouche » (l'heure dans un cadre en coup de fouet) et
// « À aiguilles » (une tige fait le tour du cadran et tient sa lampe). Le décor est une image 1 bit compressée par
// plages (art_1900b.h, esp32/tools/gen_1900b.py) ; l'objet y pose l'heure (chiffres à la plume, images aussi), la date
// en capitales espacées, et les aiguilles. Le message du téléphone prend la place de la date.

void drawRle(const uint8_t* data) {
  rleSpans(data, W, H, [](int x, int y, int len) { display.drawFastHLine(x, y, len, INK); });
}

// Les chiffres « 1900 » : grands (cartouche) ou moyens (enseigne)
void digitsNV(int cx, int cy, const String& s, bool large, int32_t inkArg = -1) {
  uint16_t ink = inkArg < 0 ? INK : (uint16_t)inkArg;  // 9/12 : la plaque les veut en blanc sur l'émail
  const uint8_t* data = large ? DIGNVL : DIGNV;
  const uint16_t* off = large ? DIGNVL_OFF : DIGNV_OFF;
  const uint8_t* wd = large ? DIGNVL_W : DIGNV_W;
  int h = large ? DIGNVL_H : DIGNV_H;
  int w = 0;
  for (unsigned i = 0; i < s.length(); i++) {
    int g = s[i] == ':' ? 10 : s[i] - '0';
    if (g >= 0 && g <= 10) w += wd[g] - 2;
  }
  int x = cx - w / 2, top = cy - h / 2;
  for (unsigned i = 0; i < s.length(); i++) {
    int g = s[i] == ':' ? 10 : s[i] - '0';
    if (g < 0 || g > 10) continue;
    // 12/12 (place dans l'objet) : chaque chiffre est compressé par plages, comme les décors (30 Ko → 7 Ko)
    const int x0 = x - 1;
    rleSpans(data + off[g], wd[g], h, [&](int px, int py, int len) { display.drawFastHLine(x0 + px, top + py, len, ink); });
    x += wd[g] - 2;
  }
}

// En capitales (upperFr, widgets_minimal.h : é → É), espacées de « track » px, centrées ; plus serré si trop large
void spacedCaps(int cx, int base, const String& s0, int maxW, int track) {
  String s = upperFr(s0);
  const uint8_t* f = u8g2_font_ncenR14_tf;
  u8g2.setFont(f);
  int n = 0, w0 = u8g2.getUTF8Width(s.c_str());
  for (unsigned i = 0; i < s.length(); i++) if (((uint8_t)s[i] & 0xC0) != 0x80) n++;
  while (track > 0 && w0 + (n - 1) * track > maxW) track--;
  if (w0 > maxW) { centerFit(cx, base, s, f, maxW); return; }
  int x = cx - (w0 + (n - 1) * track) / 2;
  char ch[5];
  for (unsigned i = 0; i < s.length();) {  // lettre par lettre (UTF-8)
    int len = 1;
    uint8_t c = s[i];
    if (c >= 0xF0) len = 4; else if (c >= 0xE0) len = 3; else if (c >= 0xC0) len = 2;
    for (int k = 0; k < len && i + k < s.length(); k++) ch[k] = s[i + k];
    ch[len] = 0;
    u8g2.drawUTF8(x, base, ch);
    x += u8g2.getUTF8Width(ch) + track;
    i += len;
  }
}

// La ligne de la date (ou le message, s'il y en a un), à sa place dans le décor
void line1900(int cx, int base, int maxW, const struct tm& lt, bool shortDate) {
  bool music;
  String m = bandText(&music);
  if (m.length()) { centerFit(cx, base, m, u8g2_font_ncenB14_tf, maxW); return; }
  if (!gClockOpts.date) return;
  String d = shortDate ? String(DAYS_LONG[mondayFirst(lt)]) + " " + lt.tm_mday : dateLong(lt);
  spacedCaps(cx, base, d, maxW, shortDate ? 4 : 3);
}

String hm1900(const struct tm& lt) { return String(lt.tm_hour) + ":" + (lt.tm_min < 10 ? "0" : "") + lt.tm_min; }

void drawNouveauClock(time_t, const struct tm& lt) {  // « L'entrée »
  drawRle(ART1900_NOUVEAU);
  digitsNV(W / 2, NV_TIME_CY, hm1900(lt), false);
  line1900(W / 2, NV_DATE_Y + 6, NV_DATE_W, lt, false);
}

void drawCartoucheClock(time_t, const struct tm& lt) {  // « Le cartouche »
  drawRle(ART1900_CARTOUCHE);
  digitsNV(W / 2, CA_TIME_CY, hm1900(lt), true);
  line1900(W / 2, CA_DATE_Y + 6, CA_DATE_W, lt, false);
}

void drawMuguetClock(time_t, const struct tm& lt) {  // « À aiguilles »
  drawRle(ART1900_MUGUET);
  line1900(MU_CX, MU_DATE_Y, 190, lt, true);
  float ma = lt.tm_min * 6 * PI / 180, ha = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * 30 * PI / 180;
  hand(MU_CX, MU_CY, ma, 140, 22, 9);
  hand(MU_CX, MU_CY, ha, 86, 18, 14);
  display.fillCircle(MU_CX + sin(ha) * 92, MU_CY - cos(ha) * 92, 7, INK);
  display.fillCircle(MU_CX, MU_CY, 10, INK);
  display.fillCircle(MU_CX, MU_CY, 3, PAPER);
}

// 9/12 (Malo : « la plaque et l'indicateur ») — « La plaque » : l'heure et la date en blanc sur la plaque émaillée
void drawPlaqueClock(time_t, const struct tm& lt) {
  drawRle(gFaceAlt ? ART1900_PLAQUE_UNI : ART1900_PLAQUE);  // V13 (10/12) : « Fond » carrelage ou uni
  digitsNV(W / 2, PQ_TIME_CY, hm1900(lt), true, PAPER);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  line1900(W / 2, PQ_DATE_Y + 6, PQ_DATE_W, lt, false);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

// « L'indicateur » : d'après le plan lumineux de 1937 ; 12 ampoules, une toutes les 5 minutes (indicatorLit, logic.h) :
// celles des minutes passées sont pleines, celle de la minute en cours est cerclée avec un point
void drawIndicateurClock(time_t, const struct tm& lt) {
  drawRle(ART1900_INDICATEUR);
  digitsNV(W / 2, IN_TIME_CY, hm1900(lt), true);
  line1900(W / 2, IN_DATE_Y, IN_DATE_W, lt, false);
  int lit = indicatorLit(lt.tm_min);
  for (int i = gFaceAlt ? lit : 0; i <= lit && i < 12; i++) {  // V13 (10/12) : « Une seule » : seulement l'ampoule en cours
    int x = IN_X0 + (IN_X1 - IN_X0) * i / 11;
    display.fillCircle(x, IN_LINE_Y, 15, INK);
    if (i == lit && !gFaceAlt) {  // « Une seule » : l'ampoule est pleine
      display.fillCircle(x, IN_LINE_Y, 10, PAPER);
      display.fillCircle(x, IN_LINE_Y, 5, INK);
    }
  }
}

void drawPosterClock(time_t now, const struct tm& lt) {
  char w2[24], w3[24];
  if (gClockOpts.wordsEn) englishTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);  // V14 : « Langue »
  else frenchTime(lt.tm_hour, lt.tm_min, w2, sizeof w2, w3, sizeof w3);
  String lines[4];
  int n = 0;
  String a(w2);
  while (a.length() && n < 3) {  // les mots de l'heure (« neuf heures »), un par ligne
    int sp = a.indexOf(' ');
    lines[n++] = sp < 0 ? a : a.substring(0, sp);
    a = sp < 0 ? String("") : a.substring(sp + 1);
  }
  if (a.length()) lines[n - 1] += " " + a;
  if (w3[0]) lines[n++] = String(w3);  // « moins dix », « et quart » : sur une seule ligne
  String l1 = gClockOpts.date ? dateLong(lt) : String("");
  if (gClockOpts.weather && gWxValid) l1 += (l1.length() ? SEP : "") + tempTxt(gWxNow);
  String l2 = gClockOpts.alarm ? alarmLine(now) : String("");
  int area = H - clockMsgH();
  int info = (l1.length() ? 46 : 0) + (l2.length() ? 34 : 0);
  const uint8_t* F = u8g2_font_logisoso42_tf;
  bool big = true;
  int lh = 96;
  int wmax = 0;
  for (int i = 0; i < n; i++) { int tw = textWidth(lines[i].c_str(), F); if (tw > wmax) wmax = tw; }
  if (2 * wmax > W - 2 * M || 34 + n * lh + info + 30 > area) { big = false; F = u8g2_font_logisoso58_tf; lh = 70; }
  int bold = gFaceWeight == 2 ? 3 : 0;
  int y = (area - (34 + n * lh + (info ? 16 + info : 0))) / 2 + 28;
  text(M, y, gClockOpts.wordsEn ? "It's" : "Il est", F_R24);
  for (int i = 0; i < n; i++) {
    y += lh;
    for (int k = 0; k <= bold; k += 3) {
      if (big) drawText2x(M + k, y, lines[i].c_str(), F);
      else line(M + k, y, W - 2 * M, lines[i], F);
    }
  }
  y += 16;
  if (l1.length()) { y += 38; line(M, y, W - 2 * M, l1, F_R24); }
  if (l2.length()) { y += 34; line(M, y, W - 2 * M, l2, F_R18); }
}

// ------------------------------------------------------------------ 10.0 · Épuré : un cercle, deux aiguilles
// Un cercle de 3 px, un seul repère à midi, deux aiguilles droites aux bouts arrondis ; la date et la météo, courtes,
// dans le bas du cadran.
void drawEpureClock(time_t now, const struct tm& lt) {
  int area = H - clockMsgH();
  int r = area / 2 - 16 < 200 ? area / 2 - 16 : 200, cx = W / 2, cy = area / 2;
  for (int k = 0; k < 3; k++) display.drawCircle(cx, cy, r - k, INK);
  baton(cx, cy, 0, r - 36, r - 10, 8);  // le seul repère : midi
  float k = gFaceWeight == 0 ? 0.6f : gFaceWeight == 2 ? 1.5f : 1.0f;
  float mA = lt.tm_min * PI / 30, hA = ((lt.tm_hour % 12) + lt.tm_min / 60.0f) * PI / 6;
  int wh = (int)(14 * k), wm = (int)(9 * k);
  int lh = (int)(r * 0.5f), lm = (int)(r * 0.8f);
  baton(cx, cy, hA, 0, lh, wh);
  display.fillCircle(cx + sin(hA) * lh, cy - cos(hA) * lh, wh / 2, INK);
  baton(cx, cy, mA, 0, lm, wm);
  display.fillCircle(cx + sin(mA) * lm, cy - cos(mA) * lm, wm / 2, INK);
  display.fillCircle(cx, cy, wh / 2 + 5, INK);
  String info = gClockOpts.date ? String(lt.tm_mday) + " " + MONTHS_SHORT[lt.tm_mon] : String("");
  if (gClockOpts.weather && gWxValid) info += (info.length() ? SEP : "") + tempTxt(gWxNow);
  // en bas du cadran, sauf si une aiguille y passe : alors en haut
  auto down = [](float a) { return a > PI * 0.6f && a < PI * 1.4f; };
  bool top = down(hA) || down(mA);
  if (info.length()) centerFit(cx, top ? cy - r / 2 + 4 : cy + r / 2 + 14, info, F_R24, r);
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
        text(cx - textWidth(ch, F_B18) / 2, by + 9, ch, F_B18);
        u8g2.setForegroundColor(INK);
        u8g2.setBackgroundColor(PAPER);
      } else {
        text(cx - textWidth(ch, F_R14) / 2, by + 7, ch, F_R14);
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
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  bool small = clockMsgH() > 0;  // message en bas : tout remonte un peu
  int k = small ? 26 : 0;
  centerText(W / 2, 112 - k, DAYS_CAP[mondayFirst(lt)], F_R24);
  centerText(W / 2, 250 - k, String(lt.tm_mday), u8g2_font_logisoso92_tn);
  centerText(W / 2, 298 - k, MONTHS_LONG[lt.tm_mon], F_R24);
  centerText(W / 2, 384 - 2 * k, hhmmStr(lt.tm_hour, lt.tm_min), u8g2_font_logisoso42_tf);
  if (l2.length()) centerFit(W / 2, 430 - 2 * k - (small ? 4 : 0), l2, F_R18, W - 2 * M);
  if (gClockOpts.weather && gWxValid) {  // la météo du moment, discrète, en haut à gauche
    iconWeather(gWxIcon, M + 4, 52);
    text(M + 44, 76, (tempTxt(gWxNow)).c_str(), F_R18);
  }
  if (gClockOpts.moon && gMoon >= 0) drawMoon(W - M - 34, 74, 22, gMoon);  // phase de la lune, discrète, en haut à droite
}

// ------------------------------------------------------------------ 3. horloge + réveil (horloge de chevet)
// La grande heure et la date ; sous le trait : le réveil à gauche, le soleil au milieu, la météo à droite.
// Le message du téléphone se pose sur le trait.
void drawAlarmClock(time_t now, const struct tm& lt) {
  drawBigTime(lt.tm_hour, lt.tm_min, W / 2, 44, 108, 208, 15);
  if (gClockOpts.date) centerText(W / 2, 302, dateLong(lt), F_R24);
  const int ruleY = 356, base = 424;
  display.fillRect(M, ruleY, W - 2 * M, 2, INK);
  int ai = nextAlarmIndex(now);
  String lab, al;
  if (gSnoozeUntil > now) {
    struct tm st;
    localTm(gSnoozeUntil, gUtcOffset, &st);
    lab = "Répétition";
    al = hhmmStr(st.tm_hour, st.tm_min);
  } else if (ai >= 0) {
    int h, m;
    nextRingHM(gAlarms[ai], now, &h, &m);
    lab = gAlarms[ai].adjDay >= dayNumber(now, gUtcOffset) ? "Réveil avancé" : "Réveil";
    al = hhmmStr(h, m);
  } else {
    lab = "Pas de réveil";
  }
  text(M, base, lab.c_str(), F_R18);
  int lx = M + textWidth(lab.c_str(), F_R18) + 12;
  if (al.length()) text(lx, base, al.c_str(), F_B24);
  int left = lx + (al.length() ? textWidth(al.c_str(), F_B24) : 0), right = W - M;
  if (gWxValid) {
    String t = tempTxt(gWxMin) + " / " + tempTxt(gWxMax);
    int tw = textWidth(t.c_str(), F_B24);
    text(W - M, base, t.c_str(), F_B24, true);
    iconWeather(gWxIcon, W - M - tw - 40, base - 27);
    right = W - M - tw - 48;
  }
  if (gClockOpts.sun && gSunValid) {  // lever et coucher, au milieu s'il y a la place
    String sun = String(gSunRise) + " · " + gSunSet;
    int sw = textWidth(sun.c_str(), F_R18) + 36;  // le petit soleil devant
    if (right - left > sw + 40) {
      int sx = (left + right - sw) / 2;
      iconWeather("sun", sx, base - 25);
      text(sx + 36, base, sun.c_str(), F_R18);
    }
  }
  drawClockMessage(ruleY);  // le message, posé sur le trait
}

// ------------------------------------------------------------------ choix de l'écran horloge
String pauseLine(time_t now) {
  if (gPausedUntil <= now) return "OptiGo · en veille";
  struct tm pt;
  localTm(gPausedUntil, gUtcOffset, &pt);
  return String("OptiGo · en pause jusqu'à ") + hhmmStr(pt.tm_hour, pt.tm_min);
}

// Palettes (tableaux d'aéroport à volets) : chaque chiffre sur sa plaque noire, fendue en son milieu
void drawFlipClock(time_t now, const struct tm& lt) {
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  int area = H - clockMsgH();
  const int cw = 160, gap = 12, mid = 44;
  int info = (l1.length() ? 50 : 0) + (l2.length() ? 38 : 0);
  int ch = 228;
  if (ch + info + 30 > area - 20) ch = area - 50 - info;
  if (ch < 200) ch = 200;
  int total = 4 * cw + 2 * gap + mid;
  int x0 = (W - total) / 2, y0 = (area - ch - info) / 2 + 2;
  int dg[4] = {lt.tm_hour / 10, lt.tm_hour % 10, lt.tm_min / 10, lt.tm_min % 10};
  for (int i = 0; i < 4; i++) {
    int x = x0 + i * (cw + gap) + (i >= 2 ? mid - gap : 0);
    display.fillRoundRect(x, y0, cw, ch, 16, INK);
    String t(dg[i]);
    int tw = 2 * textWidth(t.c_str(), u8g2_font_logisoso92_tn);
    drawText2x(x + (cw - tw) / 2 + 4, y0 + (ch + 184) / 2, t.c_str(), u8g2_font_logisoso92_tn, PAPER);
    display.fillRect(x, y0 + ch / 2 - 2, cw, 4, PAPER);  // la fente du volet
    display.fillRect(x - 3, y0 + ch / 2 - 9, 6, 18, PAPER);  // charnières
    display.fillRect(x + cw - 3, y0 + ch / 2 - 9, 6, 18, PAPER);
  }
  int cx = x0 + 2 * cw + gap + mid / 2;
  display.fillCircle(cx, y0 + ch / 2 - 36, 7, INK);
  display.fillCircle(cx, y0 + ch / 2 + 36, 7, INK);
  int y = y0 + ch + 44;
  if (l1.length()) { centerFit(W / 2, y, l1, F_R24, W - 2 * M); y += 38; }
  if (l2.length()) centerFit(W / 2, y, l2, F_R18, W - 2 * M);
}

// ------------------------------------------------------------------ 5.0 · empilé : les heures au-dessus des minutes
// Deux grands nombres l'un sur l'autre, alignés à gauche ; à droite, le jour, la date, la météo, le réveil et le message.
void drawStackClock(time_t now, const struct tm& lt) {
  // toujours deux chiffres l'un sur l'autre (« 06 » sur « 05 ») : les deux nombres ont la même largeur
  String hh = String(lt.tm_hour < 10 ? "0" : "") + lt.tm_hour, mm = String(lt.tm_min < 10 ? "0" : "") + lt.tm_min;
  const uint8_t* big = u8g2_font_logisoso92_tn;
  int wh = textWidth(hh.c_str(), big), wm = textWidth(mm.c_str(), big);
  int tw = 2 * (wh > wm ? wh : wm);
  int x = M + 24, b1 = 26 + 184, b2 = b1 + 18 + 184;  // deux lignes de 184 px (police doublée)
  drawText2x(x, b1, hh.c_str(), big);
  drawText2x(x, b2, mm.c_str(), big);
  int cx = x + tw + 56, cw = W - M - cx;
  display.fillRect(cx - 28, 46, 3, H - 92, INK);  // un trait vertical sépare l'heure des informations
  int y = 92;
  if (gClockOpts.date) {
    line(cx, y, cw, DAYS_CAP[mondayFirst(lt)], F_B24);
    line(cx, y + 38, cw, String(lt.tm_mday) + " " + MONTHS_LONG[lt.tm_mon], F_R24);
    y += 92;
  }
  if (gClockOpts.weather && gWxValid) {
    iconWeather(gWxIcon, cx, y - 22);
    text(cx + 40, y, (tempTxt(gWxNow) + "  " + tempTxt(gWxMin) + " / " + tempTxt(gWxMax)).c_str(), F_R18);
    y += 44;
  }
  String al = gClockOpts.alarm ? alarmLine(now) : String("");
  if (al.length()) { line(cx, y, cw, al, F_R18); y += 34; }
  if (gClockOpts.sun && gSunValid) { line(cx, y, cw, String("Soleil ") + gSunRise + " · " + gSunSet, F_R18); y += 34; }
  int mh = columnMessageH(cw);
  if (mh) drawColumnMessage(cx, y > H - 40 - mh ? y : H - 40 - mh, cw);
}

// ------------------------------------------------------------------ 5.0 · points : chiffres en matrice de points
// Chaque chiffre sur une matrice de 5 × 7 points ; les points éteints restent en minuscules repères (comme un panneau).
const uint8_t DOT_FONT[10][7] = {
  {0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E}, {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E}, {0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F},
  {0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E}, {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02}, {0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E},
  {0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E}, {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08}, {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E},
  {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C}};
void dotDigit(int x, int y, int d, int step, int r) {
  for (int row = 0; row < 7; row++)
    for (int col = 0; col < 5; col++) {
      int cx = x + col * step + step / 2, cy = y + row * step + step / 2;
      if (DOT_FONT[d][row] & (0x10 >> col)) display.fillCircle(cx, cy, r, INK);
      else display.fillCircle(cx, cy, 1, INK);
    }
}
void drawDotsClock(time_t now, const struct tm& lt) {
  String l1, l2;
  clockInfo(now, lt, l1, l2);
  int area = H - clockMsgH();
  int info = (l1.length() ? 50 : 0) + (l2.length() ? 40 : 0);
  int step = 28;
  if (7 * step + info + 40 > area) step = (area - info - 40) / 7;
  int r = step * 2 / 5;
  int dw = 5 * step, gap = step, colon = 2 * step;
  int d[4] = {lt.tm_hour / 10, lt.tm_hour % 10, lt.tm_min / 10, lt.tm_min % 10};
  bool skip = !gClockOpts.zero && lt.tm_hour < 10;
  int total = (skip ? 3 : 4) * dw + (skip ? 2 : 3) * gap + colon;
  int x = (W - total) / 2, y = (area - 7 * step - info) / 2;
  for (int i = skip ? 1 : 0; i < 4; i++) {
    if (i == 2) {  // 10.0 : séparateur du cadran (deux points, un point, ou rien)
      if (gFaceSep == 0) {
        display.fillCircle(x + colon / 2 - gap / 2, y + 2 * step + step / 2, r, INK);
        display.fillCircle(x + colon / 2 - gap / 2, y + 4 * step + step / 2, r, INK);
      } else if (gFaceSep == 1) display.fillCircle(x + colon / 2 - gap / 2, y + 3 * step + step / 2, r, INK);
      x += colon;
    }
    dotDigit(x, y, d[i], step, r);
    x += dw + gap;
  }
  int b = y + 7 * step + 46;
  if (l1.length()) { centerFit(W / 2, b, l1, F_R24, W - 2 * M); b += 40; }
  if (l2.length()) centerFit(W / 2, b, l2, F_R18, W - 2 * M);
}

// ------------------------------------------------------------------ 5.0 · soleil : la course du jour
// Une grande courbe du lever au coucher : le soleil y avance au fil de la journée (la lune, la nuit), l'heure dessous.
int hmToMin(const char* s) {
  int h = 0, m = 0;
  if (!s || sscanf(s, "%d:%d", &h, &m) != 2) return -1;
  return h * 60 + m;
}
void drawSunClock(time_t now, const struct tm& lt) {
  const int cx = W / 2, hy = 236, rx = 300, ry = 190;  // demi-ellipse posée sur l'horizon
  int rise = gSunValid ? hmToMin(gSunRise) : 7 * 60, set = gSunValid ? hmToMin(gSunSet) : 19 * 60;
  if (rise < 0 || set <= rise) { rise = 7 * 60; set = 19 * 60; }
  int nowM = lt.tm_hour * 60 + lt.tm_min;
  bool day = nowM >= rise && nowM < set;
  float f = day ? (float)(nowM - rise) / (set - rise) : 0;
  for (int k = 0; k <= 90; k++) {  // la courbe : en pointillés, en trait plein pour le chemin déjà fait
    float a = PI * k / 90;
    int px = cx - (int)(rx * cosf(a)), py = hy - (int)(ry * sinf(a));
    if (day && k <= f * 90) display.fillCircle(px, py, 3, INK);
    else if (k % 3 == 0) display.fillCircle(px, py, 2, INK);
  }
  display.fillRect(M, hy, W - 2 * M, 2, INK);  // l'horizon
  if (day) {
    float a = PI * f;
    int sx = cx - (int)(rx * cosf(a)), sy = hy - (int)(ry * sinf(a));
    display.fillCircle(sx, sy, 22, PAPER);
    display.fillCircle(sx, sy, 15, INK);
    for (int k = 0; k < 8; k++) {
      float b = k * PI / 4;
      display.drawLine(sx + (int)(19 * cosf(b)), sy + (int)(19 * sinf(b)), sx + (int)(25 * cosf(b)), sy + (int)(25 * sinf(b)), INK);
    }
  } else {
    drawMoon(cx, hy - ry / 2 - 6, 26, gMoon >= 0 ? gMoon : 4);
    int toRise = nowM < rise ? rise - nowM : 24 * 60 - nowM + rise;
    String t = String("Lever dans ") + (toRise >= 60 ? String(toRise / 60) + " h " + (toRise % 60 < 10 ? "0" : "") + toRise % 60
                                                     : String(toRise) + " min");
    centerText(cx, hy - 26, t, F_R18);
  }
  if (gSunValid) {
    text(cx - rx - 30, hy + 30, gSunRise, F_B18);
    text(cx + rx + 30, hy + 30, gSunSet, F_B18, true);
  }
  drawBigTime(lt.tm_hour, lt.tm_min, cx, hy + 24, 66, 124, 11);
  bool music;
  if (bandText(&music).length()) drawClockMessage(H - 34);
  else if (gClockOpts.date) centerFit(cx, H - 26, dateLong(lt) + (gClockOpts.weather && gWxValid ? String(SEP) + tempTxt(gWxNow) : String("")), F_R18, W - 2 * M);
}

#include "faces_v14.h"
void drawClockScreenIn();
// 10.0 : chaque cadran a ses réglages (épaisseur, séparateur, fond noir, date), sinon ceux de tous les cadrans
void drawClockScreen(JsonDocument&) {
  ClockOpts all = gClockOpts;
  static const uint8_t SAME[6] = {0, 0, 0, 0, 0, 0};
  const uint8_t* fo = gStyle < STYLE_ALL ? gFaceOpt[gStyle] : SAME;  // V13 (10/12) : les cadrans 1900 aussi
  gClockOpts.dark = faceBool(fo[2], all.dark);
  gClockOpts.date = faceBool(fo[3], all.date);
  gFaceWeight = faceWeight(fo[0], all.thin);
  gFaceSep = faceSep(fo[1]);
  gFaceAlt = fo[4];
  gDateShort = fo[5] == 1;  // V14 : la date courte
  for (int k = 0; k < 5; k++) gX[k] = isV14(gStyle) ? gFaceX[gStyle - STYLE_LIGNE][k] : 0;
  // V14 : la langue des jours pour la famille Journée (soleil, calendrier, chevet, frise, journée en %)
  bool day = gStyle == STYLE_SUN || gStyle == STYLE_CALENDAR || gStyle == STYLE_ALARM || gStyle == STYLE_FRISE || gStyle == STYLE_POURCENT;
  bool en = (day && all.daysEn) || ((gStyle == STYLE_TICKET || gStyle == STYLE_CROISES) && all.wordsEn);
  DAYS_LONG = en ? DAYS_LONG_EN : DAYS_LONG_FR;
  DAYS_CAP = en ? DAYS_LONG_EN : DAYS_CAP_FR;
  MONTHS_LONG = en ? MONTHS_LONG_EN : MONTHS_LONG_FR;
  MONTHS_SHORT = en ? MONTHS_SHORT_EN : MONTHS_SHORT_FR;
  drawClockScreenIn();
  gClockOpts = all;
  gFaceWeight = 1;
  gFaceSep = 0;
  gFaceAlt = 0;
  gDateShort = false;
  DAYS_LONG = DAYS_LONG_FR;
  DAYS_CAP = DAYS_CAP_FR;
  MONTHS_LONG = MONTHS_LONG_FR;
  MONTHS_SHORT = MONTHS_SHORT_FR;
}
void drawClockScreenIn() {
  setColors(gClockOpts.dark || gRoomDark);  // fond noir choisi, ou pièce sombre (capteur de lumière)
  paperFill();
  time_t now = time(nullptr);
  if (!gScreenOn || gPausedUntil > now) {  // interrupteur « Écran » coupé, ou pause rapide
    text(M, H - M, pauseLine(now).c_str(), F_R14);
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
  else if (gStyle == STYLE_FLIP) drawFlipClock(now, lt);
  else if (gStyle == STYLE_STATION) drawAnalogClock(now, lt, true);
  else if (gStyle == STYLE_STACK) drawStackClock(now, lt);
  else if (gStyle == STYLE_DOTS) drawDotsClock(now, lt);
  else if (gStyle == STYLE_SUN) drawSunClock(now, lt);
  else if (gStyle == STYLE_POSTER) drawPosterClock(now, lt);
  else if (gStyle == STYLE_EPURE) drawEpureClock(now, lt);
  else if (gStyle == STYLE_NOUVEAU) drawNouveauClock(now, lt);
  else if (gStyle == STYLE_CARTOUCHE) drawCartoucheClock(now, lt);
  else if (gStyle == STYLE_MUGUET) drawMuguetClock(now, lt);
  else if (gStyle == STYLE_PLAQUE) drawPlaqueClock(now, lt);
  else if (gStyle == STYLE_INDICATEUR) drawIndicateurClock(now, lt);
  else if (gStyle == STYLE_LIGNE) drawLigneClock(now, lt);        // V14
  else if (gStyle == STYLE_TEMPS) drawTempsClock(now, lt);
  else if (gStyle == STYLE_CROISES) drawCroisesClock(now, lt);
  else if (gStyle == STYLE_TICKET) drawTicketClock(now, lt);
  else if (gStyle == STYLE_FRISE) drawFriseClock(now, lt);
  else if (gStyle == STYLE_POURCENT) drawPourcentClock(now, lt);
  else drawDigitalClock(now, lt);
  drawNextMetroCorner(lt);  // V14 : « Prochain métro » (si on l'a allumé)
  // le message en bas, sur un trait — sauf la grille de lettres (rien : elle prend tout l'écran), le chevet (sur son
  // trait), les cadrans qui le posent dans leur colonne (aiguilles, gare, empilé) et le soleil (sous sa courbe)
  if (!msgNever() && !msgInColumn() && gStyle != STYLE_ALARM && gStyle != STYLE_SUN) drawClockMessage(H - 44);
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
               "|" + gWxValid + gWxMin + gWxMax + gWxNow + "|" + (messageActive(now) ? gMsg : "") + (musicActive(now) ? gMusic : "") + "|" + gClockOpts.dark +
               gClockOpts.date + gClockOpts.weather + gClockOpts.alarm + gClockOpts.ticks + gClockOpts.thin +
               gClockOpts.numerals + gClockOpts.zero + "|" + gCorner + "|" + gBand + gClockOpts.sun + gClockOpts.moon + gMoon +
               "|" + (gQrUntil > now) + (gAwayUntil > now) + "|" + gFont + gBatStyle + gBatPercent + "|" + roomDark() + gBigText;
  if (gStyle < STYLE_ALL) for (int k = 0; k < 6; k++) sig += String(gFaceOpt[gStyle][k]);  // 10.0 : réglages du cadran
  if (isV14(gStyle)) for (int k = 0; k < 5; k++) sig += String(gFaceX[gStyle - STYLE_LIGNE][k]);  // V14
  // V14 : les réglages de famille, le prochain métro (les minutes changent), les rendez-vous du jour
  sig += String("|") + gClockOpts.metro + gClockOpts.tempF + gClockOpts.wordsEn + gClockOpts.daysEn + gMetroCode + (gClockOpts.metro ? nextMetroMinutes(lt) : -1) + "|" + gEvN;
  if (sig == lastSignature && !full) return;
  lastSignature = sig;
  JsonDocument none;
  render(full, drawClockScreen, none);
}

// ------------------------------------------------------------------ 10.0 · thèmes de l'écran Transport
// Quai (bandeaux noirs et majuscules, comme un panneau de quai), Magazine (serif, des phrases plutôt que des cases),
// Minimal (beaucoup de blanc, une ligne d'info) et Gros texte (deux infos, énormes, pour lire de loin).
// Mêmes données que le tableau des départs (boardEntries…), la perturbation et le message en bas (boardBands).

// (majuscules françaises : upperFr, dans widgets_minimal.h)
const char* DAYS_UP[7] = {"LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"};
const char* MONTHS_UP[12] = {"JANV", "FÉVR", "MARS", "AVR", "MAI", "JUIN", "JUIL", "AOÛT", "SEPT", "OCT", "NOV", "DÉC"};

// Quai : un bandeau noir (l'heure, le jour et la météo), puis une rangée par ligne : pastille, DESTINATION, la minute
// en grand, la suivante en plus petit à droite ; un trait épais entre les rangées.
void drawQuai(JsonDocument& d) {
  int reserve = boardBands(d);
  struct tm lt;
  localTm(time(nullptr), gUtcOffset, &lt);
  JsonArray es = boardEntries(d);
  int n = es.size() < 4 ? es.size() : 4;
  const int BAND = 96;
  display.fillRect(0, 0, W, BAND, INK);
  u8g2.setForegroundColor(PAPER);
  u8g2.setBackgroundColor(INK);
  String clk = boardClock(d), tmp = boardTemp(d);
  text(PX, 72, clk.c_str(), u8g2_font_logisoso42_tf);
  String day = String(DAYS_UP[mondayFirst(lt)]) + " " + lt.tm_mday + " " + MONTHS_UP[lt.tm_mon] + (tmp.length() ? String(" · ") + tmp : String(""));
  text(W - PX, 62, day.c_str(), F_B24, true);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
  gBatOnInk = true;
  if (!n) { line(PX, BAND + 70, W - 2 * PX, "Aucun transport choisi", F_R18); return; }
  int avail = H - BAND - 10 - (reserve ? reserve - 6 : 0);
  // V13 (Malo : « l'écran ne prend pas toute la place ») : les rangées se partagent toute la hauteur ; grandes (une ou deux
  // lignes), les minutes en plus grand et, sous le terminus, la station et les passages suivants
  int rh = avail / n;
  bool tall = rh >= 150, huge = rh >= 300;
  for (int i = 0; i < n; i++) {
    JsonObject e = es[i];
    bool ok = entryOkE(e);
    int y = BAND + i * rh, cy = y + rh / 2 - (tall ? 12 : 0);
    int bw = badge(PX, cy, tall ? 24 : 20, e["line"]["code"] | "?", e["line"]["mode"] | "metro") + 18;
    JsonArray f = e["following"];
    String nxt = ok && f.size() ? String(f[0].as<const char*>()) : String("");
    const int NEXT_W = 96, MIN_W = tall ? (huge ? 220 : 160) : 120;
    line(PX + bw, cy + 9, W - 2 * PX - bw - NEXT_W - MIN_W, upperFr(destOf(e)), F_B24);
    String num = ok ? minNum(e) : String("-");
    if (huge) text(W - PX - NEXT_W, cy + 46, num.c_str(), u8g2_font_logisoso92_tn, true);
    else if (tall) text(W - PX - NEXT_W, cy + 29, num.c_str(), u8g2_font_logisoso58_tf, true);
    else text(W - PX - NEXT_W, cy + 21, num.c_str(), u8g2_font_logisoso42_tf, true);
    if (nxt.length()) line(W - PX - NEXT_W + 16, cy + 9, NEXT_W - 16, nxt, F_B18, true);
    if (tall) {
      String st = String((const char*)(e["station"] | ""));
      String then = thenOf(e, 2);
      String sub = st + (st.length() && then.length() ? "  ·  " : "") + then;
      if (sub.length()) line(PX + bw, cy + 46, W - 2 * PX - bw - NEXT_W - MIN_W, sub, F_R18);
    }
    if (i < n - 1 || !tall) display.fillRect(PX, y + rh - 2, W - 2 * PX, 3, INK);
  }
}

// Magazine : la date et la météo sur un filet, l'heure en grand (« 8 h 42 »), puis une phrase par ligne de transport :
// « La 12 vers Mairie d'Issy passe dans 3 minutes, puis à 8:51. » (la minute en gras). Police Journal (Times).
String lineArticle(JsonObject e) {
  String code = e["line"]["code"] | "?", mode = e["line"]["mode"] | "metro";
  if (mode == "metro") return String("La ") + code;
  if (mode == "rer") return String("Le RER ") + code;
  if (mode == "train") return String("Le train ") + code;
  if (mode == "tram") return String("Le ") + code;
  return String("Le bus ") + code;
}
// Un paragraphe à la ligne, mots en romain ou en gras (« ** » ouvre et ferme le gras) ; renvoie la ligne de base suivante
int richPara(int x, int y, int w, const String& s, const uint8_t* fr, const uint8_t* fb, int lh, int maxY) {
  int cx = x;
  bool bold = false;
  unsigned i = 0;
  while (i < s.length()) {
    if (s[i] == '*' && i + 1 < s.length() && s[i + 1] == '*') { bold = !bold; i += 2; continue; }
    int j = i;
    while (j < (int)s.length() && s[j] != ' ' && !(s[j] == '*' && j + 1 < (int)s.length() && s[j + 1] == '*')) j++;
    String word = s.substring(i, j);
    const uint8_t* f = bold ? fb : fr;
    int ww = textWidth(word.c_str(), f);
    if (cx > x && cx + ww > x + w) { cx = x; y += lh; if (y > maxY) return y; }
    text(cx, y, word.c_str(), f);
    cx += ww;
    if (j < (int)s.length() && s[j] == ' ') { cx += textWidth(" ", fr); j++; }
    i = j;
  }
  return y + lh;
}
// V10 · Magazine (version B) : « Départs » et l'heure en grand, la station et la date en italique, puis une ligne par
// transport — sa pastille, le terminus, des pointillés jusqu'aux minutes, les passages suivants en italique dessous —
// et, en bas, une phrase (« Partez maintenant pour la 1. », ou le message du moment) et le prochain rendez-vous.
// Une perturbation garde son bandeau noir à la place du bas de page.
String hFr(const String& t) {  // « 6:05 » → « 6 h 05 »
  int c = t.indexOf(':');
  return c > 0 ? t.substring(0, c) + " h " + t.substring(c + 1) : t;
}
String lineArticleLow(JsonObject e) {
  String s = lineArticle(e);
  if (s.length() && s[0] >= 'A' && s[0] <= 'Z') s[0] = s[0] - 'A' + 'a';
  return s;
}
void drawMagazine(JsonDocument& d) {
  const uint8_t *TB = u8g2_font_timB18_tf, *DB = u8g2_font_timB24_tf, *IT = u8g2_font_lubI14_tf;
  JsonObject a = infoBarItem(d);
  bool event = !a.isNull() && strcmp(a["kind"] | "", "event") == 0;
  bool alert = !a.isNull() && !event;
  bool music = false;
  String msg = ruleTextFor(d, &music);
  int reserve = 0;
  if (alert) {
    drawBands(a, true, String(""), false);
    reserve = bandsReserve(true, false);
  }
  struct tm lt;
  localTm(time(nullptr), gUtcOffset, &lt);
  // en-tête
  drawText2x(PX, PY + 42, "Départs", TB);
  String clk = hFr(boardClock(d));
  if (clk.length()) drawText2x(W - PX - 2 * textWidth(clk.c_str(), TB), PY + 42, clk.c_str(), TB);
  JsonArray es = boardEntries(d);
  String sub = es.size() ? String((const char*)(es[0]["station"] | "")) : String("");
  String day = String(DAYS_LONG[mondayFirst(lt)]) + " " + lt.tm_mday + " " + MONTHS_LONG[lt.tm_mon];
  sub = sub.length() ? sub + " · " + day : day;
  String tmp = boardTemp(d);
  if (tmp.length()) sub += String(" · ") + tmp;
  u8g2.setFont(IT);
  text(PX, PY + 72, cutToWidth(sub, W - 2 * PX).c_str(), IT);
  display.fillRect(PX, PY + 84, W - 2 * PX, 3, INK);
  // une ligne par transport
  int footTop = alert ? H - reserve - 6 : H - 62;
  int top = PY + 98;
  if (!es.size()) { text(PX, top + 40, "Aucun transport choisi.", DB); }
  int n = es.size() < 3 ? es.size() : 3;
  int rowH = n ? (footTop - top) / n : 0;
  if (rowH > 100) rowH = 100;
  int k = 0;
  for (JsonObject e : es) {
    if (k++ >= 3) break;
    bool more = e["following"].size() > 0 && rowH >= 70;
    int base = top + (more ? 36 : rowH / 2 + 12);
    String code = e["line"]["code"] | "?";
    int bw = badge(PX, base - 10, 17, code.c_str(), e["line"]["mode"] | "metro");
    int dx = PX + bw + 14;
    String mn = entryOkE(e) ? minWithUnit(e) : String("—");
    int mw = 2 * textWidth(mn.c_str(), TB);
    drawText2x(W - PX - mw, base + 6, mn.c_str(), TB);
    u8g2.setFont(DB);
    String dest = cutToWidth(destOf(e), W - PX - mw - 48 - dx);
    text(dx, base, dest.c_str(), DB);
    for (int x = dx + textWidth(dest.c_str(), DB) + 12; x < W - PX - mw - 14; x += 7) display.fillRect(x, base - 2, 2, 2, INK);
    if (more) {
      String f = "puis";
      int i = 0;
      for (JsonVariant t : e["following"].as<JsonArray>()) {
        if (i++ >= 3) break;
        f += String(i == 1 ? " " : " · ") + hFr(String((const char*)(t | "")));
      }
      text(dx, base + 28, f.c_str(), IT);
    }
    top += rowH;
  }
  // bas de page : une phrase et le prochain rendez-vous
  if (alert) return;
  display.fillRect(PX, H - 62, W - 2 * PX, 1, INK);
  String right = "";
  if (event) {
    String t = a["time"] | "";
    right = String((const char*)(a["title"] | "")) + (t.length() ? String(" ") + hFr(t) : String(""));
  }
  int rw = right.length() ? textWidth(right.c_str(), u8g2_font_timB14_tf) : 0;
  if (rw > (W - 2 * PX) / 2) { u8g2.setFont(u8g2_font_timB14_tf); right = cutToWidth(right, (W - 2 * PX) / 2); rw = textWidth(right.c_str(), u8g2_font_timB14_tf); }
  if (rw) text(W - PX, H - 30, right.c_str(), u8g2_font_timB14_tf, true);
  String left = msg;
  if (!left.length() && es.size() && entryOkE(es[0]) && !es[0]["leave"].isNull()) {
    int v = es[0]["leave"] | 0;
    left = (v <= 0 ? String("Partez maintenant pour ") : String("Partez dans ") + v + " min pour ") + lineArticleLow(es[0]) + ".";
  }
  if (left.length()) {
    u8g2.setFont(IT);
    left = cutToWidth(String("« ") + left + " »", W - 2 * PX - rw - 24);
    text(PX, H - 30, left.c_str(), IT);
  }
}

// ------------------------------------------------------------------ 10.0 · « En route » : le trajet lancé par « Partir »
// En haut « EN ROUTE · arrivée 9:08 » ; la ligne en cours (pastille, « Abbesses → Pasteur ») et, à droite, les minutes
// (avant de partir, puis avant de descendre) ; une barre qui avance du départ à l'arrivée et, dessous, la frise (départ,
// changements, arrivée) ; en bas, où monter dans la rame. Remplace l'écran Transport jusqu'à 5 min après l'arrivée.
void drawTrip(JsonDocument& d) {
  JsonObject tp = d["trip"];
  // une perturbation en bas, rien d'autre : ni le message « Partez dans… » ni un rendez-vous (l'écran est au trajet)
  JsonObject a = infoBarItem(d);
  bool alert = !a.isNull() && strcmp(a["kind"] | "alert", "event") != 0;
  drawBands(a, alert, String(""), false);
  int reserve = bandsReserve(alert, false);
  const char* ph = tp["phase"] | "ride";
  String head = !strcmp(ph, "before") ? String("PARTEZ") : !strcmp(ph, "arrived") ? String("ARRIVÉ") : String("EN ROUTE");
  String arr = tp["arr"] | "";
  if (!strcmp(ph, "arrived")) { String to = tp["to"] | ""; if (to.length()) head += String(" · ") + to; }
  else if (arr.length()) head += String(" · arrivée ") + arr;
  line(PX, PY + 26, W - 2 * PX, head, F_B18);
  // la ligne en cours et les minutes
  int y = PY + 118;
  JsonObject ln = tp["line"];
  int mins = tp["mins"] | 0;
  String num = String(mins);
  int numW = textWidth(num.c_str(), u8g2_font_logisoso58_tf), unitW = textWidth("min", F_B24);
  int right = W - PX - numW - 10 - unitW;
  if (strcmp(ph, "arrived")) {
    text(right, y + 20, num.c_str(), u8g2_font_logisoso58_tf);
    text(W - PX - unitW, y + 20, "min", F_B24);
  }
  int x = PX;
  if (!ln.isNull()) x += badge(PX, y, 22, ln["code"] | "?", ln["mode"] | "metro") + 14;
  String board = tp["board"] | "", alight = tp["alight"] | "";
  int room = right - 20 - x;
  if (board.length()) {
    int end = line(x, y + 9, room, board, F_B24);  // (line renvoie où le texte s'arrête)
    if (alight.length() && end + 60 < x + room) {  // la flèche est dessinée (les polices de l'objet n'ont pas « → »)
      drawArrow(end + 12, y + 9);
      line(end + 44, y + 9, x + room - end - 44, alight, F_R24);
    }
  } else if (alight.length()) line(x, y + 9, room, String("jusqu'à ") + alight, F_B24);
  // la barre d'avancée
  int by = y + 70, bh = 12;
  float pr = tp["progress"] | 0.0f;
  display.drawRoundRect(PX, by, W - 2 * PX, bh, bh / 2, INK);
  int fw = (int)((W - 2 * PX) * pr);
  if (fw > bh) display.fillRoundRect(PX, by, fw, bh, bh / 2, INK);
  // la frise : départ à gauche, arrivée à droite, les changements entre les deux
  JsonArray st = tp["steps"];
  int n = st.size();
  for (int i = 0; i < n; i++) {
    JsonObject s0 = st[i];
    String lab = String((const char*)(s0["t"] | "")) + (String((const char*)(s0["t"] | "")).length() ? "  " : "") + (const char*)(s0["label"] | "");
    int sy = by + bh + 34;
    int lw = (W - 2 * PX) / (n < 2 ? 1 : n);
    if (i > 0 && i < n - 1) lw = (W - 2 * PX) / (n - 1);  // un changement : la place entre ses voisins
    if (i == 0) line(PX, sy, lw, lab, F_R18);
    else if (i == n - 1) line(W - PX - lw, sy, lw, lab, F_R18, true);
    else {
      int cx = PX + (W - 2 * PX) * i / (n - 1), tw = textWidth(lab.c_str(), F_R18);
      line(cx - (tw < lw ? tw : lw) / 2, sy, lw, lab, F_R18);
    }
  }
  // où monter
  String car = tp["car"] | "";
  if (car.length() && by + bh + 96 <= H - 16 - reserve) line(PX, by + bh + 96, W - 2 * PX, car, F_R18);
}

// ------------------------------------------------------------------ écran de sonnerie
void drawAlarmScreen(JsonDocument&) {
  setColors(gClockOpts.dark);
  display.fillScreen(PAPER);
  time_t now = time(nullptr);
  struct tm lt;
  localTm(now, gUtcOffset, &lt);
  centerText(W / 2, 84, "Réveil", F_B24);
  if (gAlarms[gRingIdx].adjDay == dayNumber(now, gUtcOffset) && gTrafficReason[0])  // pourquoi il sonne plus tôt
    centerText(W / 2, H - 100, String("Plus tôt : ") + gTrafficReason, F_B18);
  drawBigTime(lt.tm_hour, lt.tm_min, W / 2, 120, 96, 190, 14);
  if (PIN_BUTTON >= 0) {
    char hint[64];
    snprintf(hint, sizeof(hint), "Appui court : répéter (%d min)   ·   Appui long : arrêter", gAlarms[gRingIdx].snooze);
    centerText(W / 2, H - 60, String(hint), F_R18);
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
  bool file = gTone == TONE_FICHIER && soundCached();
  if (!file) buzzerTone(ringtoneFreq(gTone, 0, a.gentle), ringVolume(0, a.gentle, gVolume));  // le son commence pendant le rafraîchissement
  JsonDocument none;
  render(false, drawAlarmScreen, none);
  if (file) pcmCarrier(true);
  uint32_t start = millis(), pos = 0;
  while (millis() - start < ALARM_MAX_SECONDS * 1000UL) {
    uint32_t e = millis() - start;
    int ev;
    if (file) ev = playSoundSlice(pos, 250, ringVolume(e, a.gentle, gVolume));
    else {
      buzzerTone(ringtoneFreq(gTone, e, a.gentle), ringVolume(e, a.gentle, gVolume));
      ev = pollButton();
    }
    if (ev == 1) {  // répéter
      gSnoozeUntil = time(nullptr) + (time_t)a.snooze * 60;
      gSnoozeIdx = idx;
      break;
    }
    if (ev == 2) break;  // arrêter
    if (!file) delay(10);
  }
  if (file) pcmCarrier(false);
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

// ------------------------------------------------------------------ V13 (point 32) : le panneau de départ
// « L'heure de partir » : d'après les maquettes du 10/12 (B1 à B3, C1, C2). Dessiné à la place de l'écran habituel
// tant qu'il a quelque chose à dire (departKind, logic.h), redessiné chaque minute pour le compte à rebours.
void depHead(const String& s) { text(36, 52, upperFr(s).c_str(), F_B18); }
void depRule(int y) { display.fillRect(36, y, W - 72, 3, INK); }

// Le cercle qui se vide : la part qui reste des 20 min, en arc épais, l'heure du départ au milieu
void depRing(int cx, int cy, int r, float frac, const String& mid) {
  display.drawCircle(cx, cy, r, INK);
  display.drawCircle(cx, cy, r - 1, INK);
  int steps = (int)(frac * 180);
  for (int i = 0; i <= steps; i++) {
    float a = -PI / 2 + i * 2 * PI / 180;
    display.fillCircle(cx + (int)(cos(a) * (r - 1)), cy + (int)(sin(a) * (r - 1)), 8, INK);
  }
  centerText(cx, cy + 9, mid, F_B18);
}

// La ligne (rond noir) puis un texte ; renvoie où le texte s'arrête
int depLine(int y, JsonObject l, const String& s, const uint8_t* f, int r = 20) {
  int x = 36;
  if (!l.isNull()) x += badge(36, y - 9, r, l["code"] | "?", l["mode"] | "metro") + 12;
  return line(x, y, W - 36 - x, s, f);
}

void drawDepartCountdown(JsonObject p, int left) {
  String to = p["to"] | "", by = p["arrive_by"] | "";
  depHead(by.length() ? to + " · arriver à " + by : to);
  text(36, 104, "Partez dans", F_R24);
  String big = String(left) + " min";
  drawText2x(32, 250, big.c_str(), u8g2_font_logisoso58_tf);
  int total = p["total"] | 20;
  depRing(W - 118, 132, 64, constrain((float)left / total, 0.f, 1.f), String((const char*)(p["dep"] | "")));
  depRule(292);
  String nx = p["next"] | "";
  JsonArray ls = p["lines"];
  String board = p["board"] | "";
  depLine(340, ls[0], (board.length() ? board + " " : String("")) + (const char*)(p["dep"] | "") + (nx.length() ? String(", puis ") + nx : String("")), F_B24);
  String safe = p["safe_by"] | "";
  text(36, 392, (String("Arrivée ") + (const char*)(p["arr"] | "") + (safe.length() ? String(" · sûre avant ") + safe : String(""))).c_str(), F_R24);
}

void drawDepartGo(JsonObject p) {
  depHead("C'est l'heure");
  drawText2x(32, 214, "Partez", u8g2_font_logisoso58_tf);
  int walk = p["walk"] | 0;
  String board = p["board"] | "";
  if (walk > 0 && board.length()) text(36, 262, (String(walk) + " min à pied jusqu'à " + board).c_str(), F_R24);
  depRule(282);
  JsonArray ls = p["lines"];
  depLine(328, ls[0], String((const char*)(p["dep"] | "")) + " · arrivée " + (const char*)(p["arr"] | ""), F_B24);
  String nx = p["next"] | "", na = p["next_arr"] | "";
  if (nx.length()) depLine(374, ls[0], String("sinon ") + nx + (na.length() ? String(" · arrivée ") + na : String("")) + ((p["next_ok"] | false) ? ", encore sûr" : ""), F_R18, 14);
  bool phone = p["phone"] | false;
  display.drawRoundRect(36, 404, W - 72, 46, 23, INK);
  display.drawRoundRect(37, 405, W - 74, 44, 22, INK);
  centerFit(W / 2, 435, phone ? String("Ton téléphone suit le trajet") : String("Bon trajet !"), F_B18, W - 120);
}

void drawDepartWake(JsonObject p) {
  depHead(String("Réveil avancé de ") + (int)(p["advance"] | 0) + " min");
  drawText2x(32, 214, (const char*)(p["ring"] | ""), u8g2_font_logisoso58_tf);
  depRule(234);
  String rl = p["reason_line"] | "", rs = p["reason"] | "";
  JsonDocument tmp;
  JsonObject l = tmp.to<JsonObject>();
  if (rl.length()) { l["code"] = rl; l["mode"] = "metro"; }
  depLine(282, rl.length() ? l : JsonObject(), rs, F_B24);
  String lt = p["lines_text"] | "";
  text(36, 330, (String("Partez à ") + (const char*)(p["dep"] | "") + (lt.length() ? String(" : ") + lt : String(""))).c_str(), F_R24);
  String safe = p["safe_by"] | "";
  int prep = p["prep"] | 0;
  String l3 = safe.length() ? String("Arrivée sûre avant ") + safe : String("Arrivée ") + (const char*)(p["arr"] | "");
  if (prep > 0) l3 += String(" · tu as ") + prep + " min pour te préparer";
  line(36, 372, W - 72, l3, F_R18);
  // V13 (maquette B2) : la météo du jour en bas, quand l'objet l'a (envoyée avec l'horloge et le réveil)
  if (gWxValid) {
    iconWeather(gWxIcon, 36, 404);
    text(76, 428, (tempTxt(gWxNow) + " maintenant · " + tempTxt(gWxMin) + " à " + tempTxt(gWxMax) + " aujourd'hui").c_str(), F_R18);
  }
}

void drawDepartIncoming(JsonObject p) {
  depHead("Qui rentre");
  line(36, 110, W - 72, String((const char*)(p["who"] | "")) + " arrive", F_B24);
  drawText2x(32, 262, (String("à ") + (const char*)(p["arr"] | "")).c_str(), u8g2_font_logisoso58_tf);
  depRule(290);
  JsonArray bw = p["between"];
  JsonObject ln = p["line"];
  String where = !bw.isNull() && bw.size() == 2 ? String("entre ") + (const char*)(bw[0] | "") + " et " + (const char*)(bw[1] | "") : String("en route");
  String code = ln.isNull() ? String("") : String((const char*)(ln["code"] | ""));
  depLine(336, ln, (code.length() ? String("dans la ") + code + ", " : String("")) + where, F_B24);
  int we = p["walk_end"] | 0;
  String l2 = we > 0 ? String("Puis ") + we + " min à pied · partagé à " + (const char*)(p["shared"] | "") : String("Partagé à ") + (const char*)(p["shared"] | "");
  line(36, 380, W - 72, l2, F_R18);
  float pr = p["progress"] | 0.0f;
  display.drawRoundRect(36, 420, W - 72, 14, 7, INK);
  int fw = (int)((W - 76) * pr);
  if (fw > 12) display.fillRoundRect(38, 422, fw, 10, 5, INK);
}

void drawDepartHouse(JsonObject p) {
  depHead("Ce matin à la maison");
  text(W - 36, 52, (const char*)(p["now"] | ""), F_B24, true);
  JsonArray rows = p["rows"];
  int y = 92, i = 0;
  for (JsonObject r : rows) {
    if (i) display.fillRect(36, y, W - 72, 2, INK);
    int cy = y + 58;
    line(36, cy + 10, 150, String((const char*)(r["who"] | "")), F_B24);
    int x = 196;
    JsonObject l = r["line"];
    if (!l.isNull()) x += badge(196, cy, 22, l["code"] | "?", l["mode"] | "metro") + 14;
    String dep = r["dep"] | "";
    int dw = textWidth(dep.c_str(), u8g2_font_logisoso42_tf);
    line(x, cy + 8, W - 36 - dw - 20 - x, String((const char*)(r["note"] | "")), F_R18);
    text(W - 36 - dw, cy + 21, dep.c_str(), u8g2_font_logisoso42_tf);
    y += 120;
    if (++i >= 3) break;
  }
}

JsonObject gDepNow;  // le panneau en cours (dans gLastDoc), pour drawDepartDoc
int gDepKindNow = 0;
void drawDepartDoc(JsonDocument&) {
  setColors(false);
  paperFill();
  time_t now = time(nullptr);
  long dep = gDepNow["dep_ts"] | 0L;
  if (gDepKindNow == DEP_COUNTDOWN) drawDepartCountdown(gDepNow, departLeft((long)now, dep));
  else if (gDepKindNow == DEP_GO) drawDepartGo(gDepNow);
  else if (gDepKindNow == DEP_WAKE) drawDepartWake(gDepNow);
  else if (gDepKindNow == DEP_INCOMING) drawDepartIncoming(gDepNow);
  else if (gDepKindNow == DEP_HOUSE) drawDepartHouse(gDepNow);
  drawBatteryCorner();
}

// À la place de l'écran habituel, tant que le panneau a quelque chose à dire. Renvoie true s'il est montré.
bool showDepart(bool full) {
  if (!gHaveDoc) return false;
  time_t now = time(nullptr);
  if (gAwayUntil > now || gQrUntil > now || !gScreenOn) return false;
  JsonObject p = gLastDoc["depart"];
  if (p.isNull()) return false;
  int k = departKind(departKindOf(p["kind"] | ""), (long)now, p["dep_ts"] | 0L, p["until"] | 0L);
  if (k == DEP_NONE) return false;
  gDepNow = p;
  gDepKindNow = k;
  String sig = String("dep|") + k + "|" + departLeft((long)now, p["dep_ts"] | 0L) + "|";
  String part;
  serializeJson(p, part);
  sig += part;
  int lv = batteryLevel();
  sig += batteryShown(gBatSetting, lv) ? batteryBars(lv) : -1;
  if (sig == lastSignature && !full) return true;
  lastSignature = sig;
  render(full, drawDepartDoc, gLastDoc);
  return true;
}

