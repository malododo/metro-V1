// ------------------------------------------------------------------ logique pure (sans dépendance Arduino)
// Réveil, cycle des écrans, batterie, sonnerie progressive : uniquement des calculs, testables sur un PC
// (voir esp32/host_tests). Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.
#ifndef METRO_LOGIC_H
#define METRO_LOGIC_H

#include <stdint.h>
#include <stdio.h>
#include <time.h>

const int MAX_ALARMS = 4;

struct AlarmCfg {
  bool enabled = false;
  int hour = 7;
  int minute = 0;
  uint8_t days = 0x1F;   // bit 0 = lundi … bit 6 = dimanche (0x1F = lundi–vendredi)
  int snooze = 9;        // minutes de répétition
  bool gentle = true;    // sonnerie progressive (douce au début)
  long adjDay = -1;      // réveil avancé (trafic perturbé) : jour local concerné, -1 si aucun
  int adjMin = 0;        //   … et nouvelle heure, en minutes depuis minuit
};

// Jour de la semaine façon lundi = 0 … dimanche = 6 (struct tm : dimanche = 0)
inline int mondayFirst(const struct tm& t) { return (t.tm_wday + 6) % 7; }

inline bool alarmDayOn(const AlarmCfg& a, int mondayFirstDay) { return (a.days >> mondayFirstDay) & 1; }

// Secondes locales écoulées depuis le début de la journée
inline int secOfDay(const struct tm& t) { return t.tm_hour * 3600 + t.tm_min * 60 + t.tm_sec; }

// Heure locale = heure UTC + décalage (secondes). Évite tout fuseau système.
inline void localTm(time_t utc, int offsetSec, struct tm* out) {
  time_t t = utc + offsetSec;
  gmtime_r(&t, out);
}

inline long dayNumber(time_t nowUtc, int offsetSec) { return (long)((nowUtc + offsetSec) / 86400); }

// Heure de sonnerie (secondes depuis minuit) un jour donné : l'heure avancée si le serveur l'a demandée pour ce jour-là
inline int ringSecOn(const AlarmCfg& a, long day) {
  return (a.adjDay == day) ? a.adjMin * 60 : a.hour * 3600 + a.minute * 60;
}

// Nombre de secondes avant la prochaine sonnerie de ce réveil, ou -1 s'il n'y en a pas dans les 8 jours.
// snoozeUntilUtc : heure UTC de la prochaine répétition (0 si aucune).
inline long secondsToNextRing(const AlarmCfg& a, time_t nowUtc, int offsetSec, time_t snoozeUntilUtc) {
  long best = -1;
  if (snoozeUntilUtc > nowUtc) best = (long)(snoozeUntilUtc - nowUtc);
  if (!a.enabled) return best;
  struct tm lt;
  localTm(nowUtc, offsetSec, &lt);
  int nowSec = secOfDay(lt);
  long today = dayNumber(nowUtc, offsetSec);
  for (int add = 0; add < 8; add++) {
    int day = (mondayFirst(lt) + add) % 7;
    if (!alarmDayOn(a, day)) continue;
    long delta = (long)add * 86400L + ringSecOn(a, today + add) - nowSec;
    if (delta <= 0) continue;  // déjà passé aujourd'hui
    if (best < 0 || delta < best) best = delta;
    break;
  }
  return best;
}

// Vrai pendant la minute où le réveil doit sonner (une seule fois par jour grâce à lastRingDay).
// lastRingDay : numéro de jour (epoch locale / 86400) de la dernière sonnerie déjà jouée.
inline bool alarmDueNow(const AlarmCfg& a, time_t nowUtc, int offsetSec, long lastRingDay) {
  if (!a.enabled) return false;
  struct tm lt;
  localTm(nowUtc, offsetSec, &lt);
  if (!alarmDayOn(a, mondayFirst(lt))) return false;
  long today = dayNumber(nowUtc, offsetSec);
  if (lastRingDay == today) return false;
  int nowSec = secOfDay(lt);
  int ringSec = ringSecOn(a, today);
  return nowSec >= ringSec && nowSec < ringSec + 120;  // fenêtre de 2 min (au cas où on se réveille en retard)
}

// ------------------------------------------------------------------ plusieurs réveils
// Indice du réveil qui doit sonner maintenant, ou -1
inline int dueAlarm(const AlarmCfg* a, int n, time_t nowUtc, int offsetSec, const long* lastRingDay) {
  for (int i = 0; i < n; i++)
    if (alarmDueNow(a[i], nowUtc, offsetSec, lastRingDay[i])) return i;
  return -1;
}

// Secondes avant la prochaine sonnerie, tous réveils confondus (répétition comprise), -1 si aucune ; *which = indice
inline long secondsToNextRingAll(const AlarmCfg* a, int n, time_t nowUtc, int offsetSec, time_t snoozeUntilUtc, int* which = nullptr) {
  long best = snoozeUntilUtc > nowUtc ? (long)(snoozeUntilUtc - nowUtc) : -1;
  int w = -1;
  for (int i = 0; i < n; i++) {
    long s = secondsToNextRing(a[i], nowUtc, offsetSec, 0);
    if (s >= 0 && (best < 0 || s < best)) { best = s; w = i; }
  }
  if (which) *which = w;
  return best;
}


// Heure plausible ? (l'horloge de l'ESP32 vaut 1970 tant qu'elle n'a pas été réglée)
inline bool timeIsValid(time_t t) { return t > 1700000000L; }  // novembre 2023


// ------------------------------------------------------------------ deux modes : Transport et Horloge
// Appui court : Transport <-> Horloge. Appui long en mode Horloge : cadran suivant
// (numérique -> classique -> aiguilles -> en lettres -> grille -> calendrier -> chevet). Même ordre que transit.py côté serveur.
enum : uint8_t { MODE_TRANSPORT = 0, MODE_CLOCK = 1 };
enum : uint8_t { STYLE_DIGITAL = 0, STYLE_ANALOG = 1, STYLE_ALARM = 2, STYLE_WORDS = 3, STYLE_GRID = 4, STYLE_CALENDAR = 5, STYLE_CLASSIC = 6 };
const int STYLE_COUNT = 7;
const uint8_t STYLE_CYCLE[STYLE_COUNT] = {STYLE_DIGITAL, STYLE_CLASSIC, STYLE_ANALOG, STYLE_WORDS, STYLE_GRID, STYLE_CALENDAR, STYLE_ALARM};

inline void nextScreen(uint8_t& mode, uint8_t&) { mode = (mode == MODE_CLOCK) ? MODE_TRANSPORT : MODE_CLOCK; }

inline uint8_t nextClockStyle(uint8_t style) {
  for (int i = 0; i < STYLE_COUNT; i++)
    if (STYLE_CYCLE[i] == style) return STYLE_CYCLE[(i + 1) % STYLE_COUNT];
  return STYLE_DIGITAL;
}

inline const char* styleName(uint8_t style) {
  switch (style) {
    case STYLE_ANALOG: return "analog";
    case STYLE_ALARM: return "alarm";
    case STYLE_WORDS: return "words";
    case STYLE_GRID: return "grid";
    case STYLE_CALENDAR: return "calendar";
    case STYLE_CLASSIC: return "classic";
    default: return "digital";
  }
}

inline uint8_t styleFromName(const char* s) {
  if (!s) return STYLE_DIGITAL;
  if (s[0] == 'a' && s[1] == 'n') return STYLE_ANALOG;  // "analog"
  if (s[0] == 'a' && s[1] == 'l') return STYLE_ALARM;   // "alarm"
  if (s[0] == 'w') return STYLE_WORDS;                  // "words"
  if (s[0] == 'g') return STYLE_GRID;                   // "grid"
  if (s[0] == 'c' && s[1] == 'l') return STYLE_CLASSIC; // "classic"
  if (s[0] == 'c') return STYLE_CALENDAR;               // "calendar"
  return STYLE_DIGITAL;
}

// ------------------------------------------------------------------ l'heure en toutes lettres
// « Il est / sept heures / vingt-cinq », arrondi aux 5 minutes, comme on le dit à voix haute (midi, minuit,
// et quart, et demie, moins le quart…). line2 = heures, line3 = minutes (« pile » à l'heure juste).
inline void frenchTime(int hour, int minute, char* line2, int n2, char* line3, int n3) {
  static const char* NUM[12] = {"", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze"};
  int m5 = ((minute + 2) / 5) * 5;  // arrondi au plus proche
  int h = hour;
  if (m5 == 60) { m5 = 0; h = (h + 1) % 24; }
  bool before = m5 > 30;            // « huit heures moins vingt »
  if (before) h = (h + 1) % 24;
  if (h == 0) snprintf(line2, n2, "minuit");
  else if (h == 12) snprintf(line2, n2, "midi");
  else snprintf(line2, n2, "%s heure%s", NUM[h % 12], (h % 12) == 1 ? "" : "s");
  bool noon = (h == 0 || h == 12);  // « midi et demi » (sans e)
  switch (before ? 60 - m5 : m5) {
    case 0: snprintf(line3, n3, "pile"); break;
    case 15: snprintf(line3, n3, before ? "moins le quart" : "et quart"); break;
    case 30: snprintf(line3, n3, noon ? "et demi" : "et demie"); break;
    default: {
      static const char* MIN[6] = {"", "cinq", "dix", "", "vingt", "vingt-cinq"};
      int k = (before ? 60 - m5 : m5) / 5;
      snprintf(line3, n3, "%s%s", before ? "moins " : "", MIN[k]);
    }
  }
}

// ------------------------------------------------------------------ grille de lettres
// 10 lignes de 11 lettres : les mots de l'heure (arrondie aux 5 minutes) s'allument, comme frenchTime().
const char* const GRID_ROWS[10] = {
  "ILAESTBDEUX", "QUATRETROIS", "NEUFUNESEPT", "HUITSIXCINQ", "DIXMIDIONZE",
  "MINUITXEPLA", "HEURESMOINS", "LEETQUARTKO", "VINGT-CINQU", "ETDEMIEDIXP"};

struct GridWord { int8_t r, c, n; };  // un mot allumé : ligne, colonne, nombre de lettres

inline void gridAdd(GridWord* w, int& k, int r, int c, int n) { w[k].r = r; w[k].c = c; w[k].n = n; k++; }

// Mots allumés, dans l'ordre de lecture (au plus 8). Renvoie leur nombre.
inline int gridWords(int hour, int minute, GridWord out[8]) {
  int k = 0;
  gridAdd(out, k, 0, 0, 2);  // IL
  gridAdd(out, k, 0, 3, 3);  // EST
  int m5 = ((minute + 2) / 5) * 5;
  int h = hour;
  if (m5 == 60) { m5 = 0; h = (h + 1) % 24; }
  bool before = m5 > 30;
  if (before) h = (h + 1) % 24;
  // {ligne, colonne, longueur} des heures 1 à 11
  static const int8_t HOURS[12][3] = {{0, 0, 0}, {2, 4, 3}, {0, 7, 4}, {1, 6, 5}, {1, 0, 6}, {3, 7, 4},
                                      {3, 4, 3}, {2, 7, 4}, {3, 0, 4}, {2, 0, 4}, {4, 0, 3}, {4, 7, 4}};
  bool noon = (h == 0 || h == 12);
  if (h == 0) gridAdd(out, k, 5, 0, 6);        // MINUIT
  else if (h == 12) gridAdd(out, k, 4, 3, 4);  // MIDI
  else {
    gridAdd(out, k, HOURS[h % 12][0], HOURS[h % 12][1], HOURS[h % 12][2]);
    gridAdd(out, k, 6, 0, h % 12 == 1 ? 5 : 6);  // HEURE(S), d'un seul tenant
  }
  int m = before ? 60 - m5 : m5;
  if (before) gridAdd(out, k, 6, 6, 5);        // MOINS
  if (m == 15) {
    if (before) gridAdd(out, k, 7, 0, 2);      // LE
    else gridAdd(out, k, 7, 2, 2);             // ET
    gridAdd(out, k, 7, 4, 5);                  // QUART
  } else if (m == 30) {
    gridAdd(out, k, 9, 0, 2);                  // ET
    gridAdd(out, k, 9, 2, noon ? 4 : 5);       // DEMI(E)
  } else if (m == 5) gridAdd(out, k, 8, 6, 4); // CINQ
  else if (m == 10) gridAdd(out, k, 9, 7, 3);  // DIX
  else if (m == 20) gridAdd(out, k, 8, 0, 5);  // VINGT
  else if (m == 25) gridAdd(out, k, 8, 0, 10); // VINGT-CINQ
  return k;
}

// ------------------------------------------------------------------ personnalisation de l'horloge
struct ClockOpts {
  bool dark = false;      // fond noir
  bool date = true;
  bool weather = false;
  bool alarm = true;
  uint8_t ticks = 1;      // 0 toutes, 1 heures, 2 aucune (cadran)
  uint8_t numerals = 0;   // 0 aucun, 1 12·3·6·9, 2 tous (cadran)
  bool thin = false;      // chiffres fins (horloge numérique)
  bool zero = true;       // « 07:05 » plutôt que « 7:05 »
};

// ------------------------------------------------------------------ batterie
enum : uint8_t { BAT_ALWAYS = 0, BAT_LOW = 1, BAT_NEVER = 2 };
const int LOW_BATTERY = 20;  // %, même seuil que le serveur

inline int batteryBars(int level) {  // 0 à 5 barres (paliers de 20 %)
  if (level < 0) return -1;
  if (level > 100) level = 100;
  return (level * 2 + 20) / 40;      // arrondi au plus proche : 10 → 1, 30 → 2, 90 → 5
}

inline bool batteryShown(uint8_t setting, int level) {
  if (level < 0 || setting == BAT_NEVER) return false;
  return setting == BAT_ALWAYS || level <= LOW_BATTERY;
}

inline uint8_t batterySettingFromName(const char* s) {
  if (!s) return BAT_ALWAYS;
  if (s[0] == 'l') return BAT_LOW;
  if (s[0] == 'n') return BAT_NEVER;
  return BAT_ALWAYS;
}

// Millivolts (après le pont diviseur) → pourcentage, courbe de décharge Li-Po simplifiée. -1 si pas de batterie.
inline int liPoPercent(int mv) {
  if (mv < 3000 || mv > 4500) return -1;  // broche non reliée, ou alimentation USB sans batterie
  static const int MV[] = {3300, 3500, 3600, 3700, 3750, 3800, 3850, 3900, 4000, 4100, 4200};
  static const int PCT[] = {0, 5, 10, 20, 30, 40, 50, 60, 75, 90, 100};
  if (mv <= MV[0]) return 0;
  for (int i = 1; i < 11; i++)
    if (mv <= MV[i]) return PCT[i - 1] + (PCT[i] - PCT[i - 1]) * (mv - MV[i - 1]) / (MV[i] - MV[i - 1]);
  return 100;
}

// ------------------------------------------------------------------ sonnerie progressive
// elapsedMs : temps depuis le début de la sonnerie. Renvoie 0 (silence) ou un volume de 1 (doux) à 4 (fort).
// Réveil progressif : 1 bip doux toutes les 2 s, puis 2, puis 3 bips plus forts, puis le motif complet (4 bips forts).
inline int alarmTone(uint32_t elapsedMs, bool gentle) {
  int stage = gentle ? (int)(elapsedMs / 20000) : 3;   // une étape toutes les 20 s
  if (stage > 3) stage = 3;
  uint32_t start = gentle ? (uint32_t)stage * 20000 : 0;  // chaque étape commence par un bip
  uint32_t period = stage == 0 ? 2000 : 1600;
  uint32_t ph = (elapsedMs - start) % period;
  int beeps = stage + 1;
  for (int b = 0; b < beeps; b++)
    if (ph >= (uint32_t)b * 240 && ph < (uint32_t)b * 240 + 120) return stage + 1;
  return 0;
}

// Écrit « dans 7 h 39 » / « dans 12 min » dans buf
inline void formatCountdown(long seconds, char* buf, int n) {
  if (seconds < 0) { buf[0] = 0; return; }
  long m = (seconds + 59) / 60;
  if (m < 60) snprintf(buf, n, "dans %ld min", m);
  else if (m < 24 * 60) snprintf(buf, n, "dans %ld h %02ld", m / 60, m % 60);
  else snprintf(buf, n, "dans %ld j", m / (24 * 60));
}

#endif
