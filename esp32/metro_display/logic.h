// ------------------------------------------------------------------ logique pure (sans dépendance Arduino)
// Réveil, cycle des écrans, batterie, sonnerie progressive : uniquement des calculs, testables sur un PC
// (voir esp32/host_tests). Inséré automatiquement dans metro_display.ino lors du téléchargement depuis l'app.
#ifndef METRO_LOGIC_H
#define METRO_LOGIC_H

#include <stdint.h>
#include <stdio.h>
#include <time.h>
#include <string.h>
#include <stdlib.h>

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

// ------------------------------------------------------------------ 10.0 : réveils reçus, sans perdre l'état
// Avant, l'état de chaque réveil (« a déjà sonné aujourd'hui ») suivait sa PLACE dans la liste : quand le serveur
// ajoutait le réveil « Téléphone » en tête, un réveil qui venait de sonner pouvait sonner une deuxième fois, et un
// réveil créé une minute après son heure sonnait aussitôt. Et toute modification de la liste (le téléphone qui passe
// au réveil du lendemain juste après avoir sonné…) annulait la répétition en cours : le « répéter dans 9 min » ne
// sonnait jamais. Désormais un réveil est reconnu par son heure et ses jours.
inline bool sameRing(const AlarmCfg& a, const AlarmCfg& b) { return a.hour == b.hour && a.minute == b.minute && a.days == b.days; }

// État « déjà sonné » de la nouvelle liste : repris du même réveil dans l'ancienne liste ; pour un réveil nouveau ou
// déplacé : -1 s'il doit encore sonner aujourd'hui, sinon « aujourd'hui » (il ne sonne pas en retard).
inline void remapLastRing(const AlarmCfg* old, const long* oldLast, int oldN, const AlarmCfg* next, int n,
                          long* outLast, long today, int nowSec) {
  bool used[MAX_ALARMS] = {false, false, false, false};
  for (int i = 0; i < n && i < MAX_ALARMS; i++) {
    int j = -1;
    for (int k = 0; k < oldN && k < MAX_ALARMS; k++)
      if (!used[k] && sameRing(old[k], next[i])) { j = k; break; }
    if (j >= 0) {
      used[j] = true;
      outLast[i] = oldLast[j];
    } else {
      outLast[i] = ringSecOn(next[i], today) > nowSec ? -1 : today;
    }
  }
  for (int i = n; i < MAX_ALARMS; i++) outLast[i] = -1;
}

// Réveil répété (snooze) : sa place dans la nouvelle liste, ou -1 si la répétition doit s'arrêter (plus aucun réveil,
// ou ce réveil-là éteint dans l'appli). Un réveil dont l'heure a changé garde sa répétition (le téléphone suivi est
// passé au lendemain juste après avoir sonné).
inline int remapSnooze(const AlarmCfg* old, int oldN, int idx, const AlarmCfg* next, int n) {
  if (n <= 0 || idx < 0) return -1;
  if (idx < oldN) {
    for (int k = 0; k < n; k++)
      if (sameRing(old[idx], next[k])) return next[k].enabled ? k : -1;
  }
  return idx < n ? idx : n - 1;
}

// ------------------------------------------------------------------ 10.0 : heure d'été européenne, sans Wi-Fi
// L'objet reçoit son décalage horaire du serveur. S'il reste sans Wi-Fi la nuit du changement d'heure (ou après une
// coupure de courant, l'heure venant alors d'Internet), il avançait ou retardait d'une heure, réveil compris.
// Le serveur dit si le fuseau suit la règle européenne (dernier dimanche de mars et d'octobre, à 1 h UTC).
inline long daysFromCivil(int y, unsigned m, unsigned d) {  // jours depuis 1970-01-01 (calendrier grégorien)
  y -= m <= 2;
  const long era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097L + (long)doe - 719468L;
}
inline time_t lastSundayUtc1h(int year, int month) {  // dernier dimanche du mois, 1 h UTC (mois de 31 jours)
  long last = daysFromCivil(year, month, 31);
  int wd = (int)((last + 4) % 7);  // 0 = dimanche (le 1er janvier 1970 était un jeudi)
  if (wd < 0) wd += 7;
  return (time_t)((int64_t)(last - wd) * 86400 + 3600);  // 64 bits : le long de l'ESP32 n'en a que 32
}
inline bool euSummer(time_t utc) {
  struct tm t;
  gmtime_r(&utc, &t);
  int y = t.tm_year + 1900;
  return utc >= lastSundayUtc1h(y, 3) && utc < lastSundayUtc1h(y, 10);
}
// Décalage à utiliser maintenant : celui donné par le serveur (à l'instant offsetAt), corrigé d'une heure si un
// changement d'heure européen est passé depuis.
inline int offsetNow(time_t nowUtc, int serverOffset, time_t offsetAt, bool euRule) {
  if (!euRule || !timeIsValid(offsetAt) || !timeIsValid(nowUtc)) return serverOffset;
  bool was = euSummer(offsetAt), is = euSummer(nowUtc);
  if (was == is) return serverOffset;
  return serverOffset + (is ? 3600 : -3600);
}


// ------------------------------------------------------------------ trois écrans : Transports, Horloge, Maison
// Appui court : Transports -> Horloge -> Maison (si l'écran Maison est activé dans l'appli) -> Transports.
// Appui long en mode Horloge : cadran suivant (numérique -> classique -> empilé -> points -> palettes -> aiguilles -> gare
// -> soleil -> en lettres -> grille -> calendrier -> chevet). Même ordre que transit.py côté serveur.
enum : uint8_t { MODE_TRANSPORT = 0, MODE_CLOCK = 1, MODE_HOME = 2 };
// 10.0 : « Épuré » (un cercle, deux aiguilles) après la gare, « Affiche » (l'heure en lettres, en très grand) après les lettres
enum : uint8_t { STYLE_DIGITAL = 0, STYLE_ANALOG = 1, STYLE_ALARM = 2, STYLE_WORDS = 3, STYLE_GRID = 4, STYLE_CALENDAR = 5, STYLE_CLASSIC = 6,
                 STYLE_FLIP = 7, STYLE_STATION = 8, STYLE_STACK = 9, STYLE_DOTS = 10, STYLE_SUN = 11, STYLE_POSTER = 12, STYLE_EPURE = 13,
                 STYLE_NOUVEAU = 14,     // 10.0 : « 1900 » ; V13 : « L'entrée », de la famille 1900
                 STYLE_CARTOUCHE = 15,   // V13, famille 1900 : « Le cartouche »
                 STYLE_MUGUET = 16,      // V13, famille 1900 : « À aiguilles » (la tige de muguet)
                 STYLE_PLAQUE = 17,      // 9/12, famille 1900 : « La plaque » (plaque émaillée sur le carrelage)
                 STYLE_INDICATEUR = 18,  // 9/12, famille 1900 : « L'indicateur » (le plan lumineux de 1937)
                 // V14 (point 4) : Aiguilles · La ligne, Le temps qui passe ; Mots · Mots croisés, Le ticket ;
                 // Journée · La frise, La journée en %
                 STYLE_LIGNE = 19, STYLE_TEMPS = 20, STYLE_CROISES = 21, STYLE_TICKET = 22, STYLE_FRISE = 23, STYLE_POURCENT = 24 };
const int STYLE_ALL = 25;  // tous les cadrans que l'objet sait dessiner
inline bool isV14(uint8_t style) { return style >= STYLE_LIGNE && style <= STYLE_POURCENT; }
const int STYLE_COUNT = 14;
const uint8_t STYLE_CYCLE[STYLE_COUNT] = {STYLE_DIGITAL, STYLE_CLASSIC, STYLE_STACK, STYLE_DOTS, STYLE_FLIP, STYLE_ANALOG, STYLE_STATION,
                                          STYLE_EPURE, STYLE_SUN, STYLE_WORDS, STYLE_POSTER, STYLE_GRID, STYLE_CALENDAR, STYLE_ALARM};

// Écran de tableau (Transports ou Maison : des cases envoyées par le serveur) plutôt qu'une horloge
inline bool isBoard(uint8_t mode) { return mode != MODE_CLOCK; }

inline void nextScreen(uint8_t& mode, bool homeOn) {
  if (mode == MODE_TRANSPORT) mode = MODE_CLOCK;
  else if (mode == MODE_CLOCK && homeOn) mode = MODE_HOME;
  else mode = MODE_TRANSPORT;
}

inline const char* modeName(uint8_t mode) { return mode == MODE_CLOCK ? "clock" : (mode == MODE_HOME ? "home" : "transport"); }
inline uint8_t modeFromName(const char* s) {
  if (!s) return MODE_TRANSPORT;
  if (s[0] == 'c') return MODE_CLOCK;
  if (s[0] == 'h') return MODE_HOME;
  return MODE_TRANSPORT;
}

inline uint8_t nextClockStyle(uint8_t style) {
  for (int i = 0; i < STYLE_COUNT; i++)
    if (STYLE_CYCLE[i] == style) return STYLE_CYCLE[(i + 1) % STYLE_COUNT];
  return STYLE_DIGITAL;
}

// V13 : « Mes cadrans » — l'appui long fait le tour des cadrans choisis dans l'appli, dans leur ordre ; sans liste
// (ancienne appli), le tour de tous les cadrans. Un cadran hors de la liste repart du premier.
const int MINE_MAX = 12;
inline uint8_t nextMineStyle(uint8_t style, const uint8_t* mine, int n) {
  if (n <= 0) return nextClockStyle(style);
  for (int i = 0; i < n; i++)
    if (mine[i] == style) return mine[(i + 1) % n];
  return mine[0];
}

// V13 : décor 1 bit compressé par plages (esp32/tools/gen_1900b.py) — plages alternées blanc / noir depuis le coin haut
// gauche, longueur sur 1 octet (< 128) ou 2 (bit haut = suite). span(x, y, len) est appelé pour chaque morceau noir.
#ifndef pgm_read_byte
#define pgm_read_byte(p) (*(const uint8_t*)(p))
#endif
template <class F>
inline void rleSpans(const uint8_t* data, int w, int h, F span) {
  uint32_t pos = 0, i = 0;
  const uint32_t total = (uint32_t)w * h;
  bool black = false;
  while (pos < total) {
    uint8_t b = pgm_read_byte(data + i++);
    uint32_t n = b & 0x80 ? ((uint32_t)(b & 0x7F) << 8) | pgm_read_byte(data + i++) : b;
    if (black) {
      uint32_t p = pos, end = pos + n > total ? total : pos + n;
      while (p < end) {  // une plage noire peut passer d'une ligne à la suivante
        int y = p / w, x = p % w;
        int len = (int)(end - p) < w - x ? (int)(end - p) : w - x;
        span(x, y, len);
        p += len;
      }
    }
    pos += n;
    black = !black;
  }
}

// V13 : la famille « 1900 » (dessins d'époque, sans réglages d'épaisseur ni de séparateur)
inline bool is1900(uint8_t style) {
  return style == STYLE_NOUVEAU || style == STYLE_CARTOUCHE || style == STYLE_MUGUET || style == STYLE_PLAQUE || style == STYLE_INDICATEUR;
}

// « L'indicateur » : l'ampoule de la minute en cours (0 à 11, une toutes les 5 minutes) ; celles d'avant sont allumées
inline int indicatorLit(int minute) { return minute < 0 ? 0 : minute > 59 ? 11 : minute / 5; }

inline const char* styleName(uint8_t style) {
  switch (style) {
    case STYLE_ANALOG: return "analog";
    case STYLE_ALARM: return "alarm";
    case STYLE_WORDS: return "words";
    case STYLE_GRID: return "grid";
    case STYLE_CALENDAR: return "calendar";
    case STYLE_CLASSIC: return "classic";
    case STYLE_FLIP: return "flip";
    case STYLE_STATION: return "station";
    case STYLE_STACK: return "stack";
    case STYLE_DOTS: return "dots";
    case STYLE_SUN: return "sun";
    case STYLE_POSTER: return "poster";
    case STYLE_EPURE: return "epure";
    case STYLE_NOUVEAU: return "nouveau";
    case STYLE_CARTOUCHE: return "cartouche";
    case STYLE_MUGUET: return "muguet";
    case STYLE_PLAQUE: return "plaque";
    case STYLE_INDICATEUR: return "indicateur";
    case STYLE_LIGNE: return "ligne";
    case STYLE_TEMPS: return "temps";
    case STYLE_CROISES: return "croises";
    case STYLE_TICKET: return "ticket";
    case STYLE_FRISE: return "frise";
    case STYLE_POURCENT: return "pourcent";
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
  if (s[0] == 'c' && s[1] == 'r') return STYLE_CROISES; // V14 : "croises"
  if (s[0] == 'l') return STYLE_LIGNE;                  // V14 : "ligne"
  if (s[0] == 't' && s[1] == 'e') return STYLE_TEMPS;   // V14 : "temps"
  if (s[0] == 't' && s[1] == 'i') return STYLE_TICKET;  // V14 : "ticket"
  if (s[0] == 'f' && s[1] == 'r') return STYLE_FRISE;   // V14 : "frise" (avant « flip »)
  if (s[0] == 'p' && s[1] == 'o' && s[2] == 'u') return STYLE_POURCENT;  // V14 : "pourcent" (avant « poster »)
  if (s[0] == 'c' && s[1] == 'a' && s[2] == 'r') return STYLE_CARTOUCHE;  // "cartouche" (avant « calendar »)
  if (s[0] == 'm') return STYLE_MUGUET;                 // "muguet"
  if (s[0] == 'f') return STYLE_FLIP;                   // "flip"
  if (s[0] == 's' && s[1] == 't' && s[2] == 'a' && s[3] == 'c') return STYLE_STACK;  // "stack"
  if (s[0] == 's' && s[1] == 'u') return STYLE_SUN;     // "sun"
  if (s[0] == 'd' && s[1] == 'o') return STYLE_DOTS;    // "dots"
  if (s[0] == 's') return STYLE_STATION;                // "station"
  if (s[0] == 'c') return STYLE_CALENDAR;               // "calendar"
  if (s[0] == 'p' && s[1] == 'l') return STYLE_PLAQUE;  // "plaque" (avant « poster »)
  if (s[0] == 'p') return STYLE_POSTER;                 // "poster"
  if (s[0] == 'i') return STYLE_INDICATEUR;             // "indicateur"
  if (s[0] == 'e') return STYLE_EPURE;                  // "epure"
  if (s[0] == 'n') return STYLE_NOUVEAU;                // "nouveau"
  return STYLE_DIGITAL;
}

// ------------------------------------------------------------------ 10.0 : petits secrets de l'horloge
// 12:00 et 00:00 : « Midi », « Minuit » en toutes lettres (cadrans à chiffres) ; 11:11 : une petite étoile ;
// le 31 décembre à 23:59 : un compte à rebours, puis « Bonne année » (jusqu'à 00:01).
inline const char* noonWord(int hour, int minute) {
  if (minute != 0) return nullptr;
  return hour == 12 ? "Midi" : hour == 0 ? "Minuit" : nullptr;
}
inline bool elevenEleven(int hour, int minute) { return hour == 11 && minute == 11; }
inline bool newYearMinute(int mon, int mday, int hour, int minute) { return mon == 11 && mday == 31 && hour == 23 && minute == 59; }
inline bool newYearFirst(int mon, int mday, int hour, int minute) { return mon == 0 && mday == 1 && hour == 0 && minute == 0; }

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

// V14 (réglage « Langue » de la famille Mots) : l'heure en anglais, arrondie aux 5 minutes, dans le même ordre de
// lecture que frenchTime (« It's / ten to / eleven », « It's / eleven / o'clock ») : line2 puis line3
inline void englishTime(int hour, int minute, char* line2, int n2, char* line3, int n3) {
  static const char* NUM[13] = {"twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"};
  int m5 = ((minute + 2) / 5) * 5;
  int h = hour;
  if (m5 == 60) { m5 = 0; h = (h + 1) % 24; }
  bool to = m5 > 30;
  if (to) h = (h + 1) % 24;
  const char* hw = h == 0 ? "midnight" : h == 12 ? "noon" : NUM[h % 12];
  if (m5 == 0) {
    snprintf(line2, n2, "%s", hw);
    snprintf(line3, n3, "%s", (h == 0 || h == 12) ? "" : "o'clock");
    return;
  }
  int m = to ? 60 - m5 : m5;
  static const char* MIN[7] = {"", "five", "ten", "quarter", "twenty", "twenty-five", "half"};
  snprintf(line2, n2, "%s %s", MIN[m / 5], to ? "to" : "past");
  snprintf(line3, n3, "%s", hw);
}

// V14 (Mots croisés) : les mots de l'heure (« ONZE », « MOINS », « DIX »), en capitales sans accent, au plus 4
inline int timeKeyWords(int hour, int minute, bool en, char out[4][12]) {
  char a[32], b[32];
  if (en) englishTime(hour, minute, a, sizeof a, b, sizeof b);
  else frenchTime(hour, minute, a, sizeof a, b, sizeof b);
  int n = 0;
  char all[66];
  snprintf(all, sizeof all, "%s %s", a, b);
  for (char* p = all; *p && n < 4;) {
    while (*p == ' ' || *p == '-' || *p == '\'') p++;
    if (!*p) break;
    char w[16];
    int k = 0;
    while (*p && *p != ' ' && *p != '-' && *p != '\'' && k < 11) {
      unsigned char c = (unsigned char)*p;
      if (c == 0xC3) { p++; c = (unsigned char)*p; c = (c >= 0xA8 && c <= 0xAB) ? 'e' : (c >= 0xA0 && c <= 0xA5) ? 'a' : 'e'; }  // é è ê à…
      w[k++] = (char)(c >= 'a' && c <= 'z' ? c - 32 : c);
      p++;
    }
    while (*p && *p != ' ' && *p != '-' && *p != '\'') p++;  // un mot trop long : coupé
    w[k] = 0;
    // les petits mots ne font pas de bonnes cases : on ne garde que les mots de 3 lettres et plus (sauf s'il n'y en a pas)
    if (k >= 3 && strcmp(w, "HEURES") && strcmp(w, "HEURE") && strcmp(w, "PAST") && strcmp(w, "CLOCK")) { strncpy(out[n], w, 12); out[n][11] = 0; n++; }
  }
  return n;
}

// La grille des mots croisés : chaque mot posé en croisant le précédent sur une lettre commune (en travers, puis en bas,
// puis en travers…) ; un mot sans lettre commune est posé à part, sous les autres. x, y en cases (peuvent être < 0).
struct CrossWord { int8_t x, y; bool down; uint8_t n; char w[12]; };
inline int crossLayout(char words[4][12], int n, CrossWord out[4]) {
  int k = 0;
  for (int i = 0; i < n; i++) {
    CrossWord c;
    strncpy(c.w, words[i], 12);
    c.n = (uint8_t)strlen(c.w);
    bool placed = false;
    if (k == 0) { c.x = 0; c.y = 0; c.down = false; placed = true; }
    // croiser le mot d'avant (le sens change) : la première lettre commune qui ne touche pas un autre mot
    for (int j = k - 1; j >= 0 && !placed; j--) {
      const CrossWord& p = out[j];
      for (int a = 0; a < p.n && !placed; a++)
        for (int b = 0; b < c.n && !placed; b++) {
          if (p.w[a] != c.w[b]) continue;
          c.down = !p.down;
          c.x = p.down ? p.x - b : p.x + a;
          c.y = p.down ? p.y + a : p.y - b;
          // pas de case occupée par une autre lettre (sauf le croisement)
          bool ok = true;
          for (int q = 0; q < k && ok; q++)
            for (int u = 0; u < c.n && ok; u++) {
              int cx = c.down ? c.x : c.x + u, cy = c.down ? c.y + u : c.y;
              for (int v = 0; v < out[q].n && ok; v++) {
                int ox = out[q].down ? out[q].x : out[q].x + v, oy = out[q].down ? out[q].y + v : out[q].y;
                if (ox == cx && oy == cy && out[q].w[v] != c.w[u]) ok = false;
              }
            }
          if (ok) placed = true;
        }
    }
    if (!placed) {  // pas de lettre commune : en travers, sous tout le reste
      int maxY = 0;
      for (int q = 0; q < k; q++) { int by = out[q].down ? out[q].y + out[q].n - 1 : out[q].y; if (by > maxY) maxY = by; }
      int minX = 0;
      for (int q = 0; q < k; q++) if (out[q].x < minX) minX = out[q].x;
      c.x = minX; c.y = maxY + 2; c.down = false;
    }
    out[k++] = c;
  }
  return k;
}

// V14 (La journée en %) : la part de la journée passée, en % (0 à 100), en comptant depuis minuit ou 6 h
inline int dayPercent(int hour, int minute, int fromHour) {
  int m = hour * 60 + minute - fromHour * 60;
  if (m < 0) m += 24 * 60;
  return m * 100 / (24 * 60);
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
  bool sun = false;       // lever et coucher du soleil sous l'heure
  bool moon = true;       // phase de la lune (calendrier)
  // V14 (réglages de famille) : prochain métro sur l'horloge, °F, l'anglais des cadrans Mots et des jours (Journée)
  bool metro = false;
  bool tempF = false;
  bool wordsEn = false;
  bool daysEn = false;
  bool station1900 = false;  // V14 (famille 1900) : le nom de ta station avant la date
  bool msg1900 = true;       // … et le message du téléphone à la place de la date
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

// ------------------------------------------------------------------ sonneries (buzzer passif)
// Chaque sonnerie est une petite boucle de notes { fréquence en Hz (0 = silence), durée en ms }.
enum : uint8_t { TONE_BIPS = 0, TONE_CARILLON = 1, TONE_OISEAUX = 2, TONE_MONTEE = 3, TONE_QUAI = 4, TONE_PULSATION = 5,
                 TONE_ELISE = 6, TONE_JOIE = 7, TONE_AUBE = 8, TONE_VALSE = 9, TONE_FICHIER = 10 };
const int TONE_COUNT = 10;  // sonneries intégrées (TONE_FICHIER : le son envoyé depuis le téléphone)
struct Note { uint16_t f, ms; };
const Note TONE_CARILLON_N[] = {{659, 380}, {523, 380}, {587, 380}, {392, 700}, {0, 300}, {392, 380}, {587, 380}, {659, 380}, {523, 700}, {0, 1400}};
const Note TONE_OISEAUX_N[] = {{3200, 40}, {3800, 40}, {4300, 50}, {0, 90}, {3400, 40}, {4100, 60}, {0, 90}, {3600, 40}, {4400, 70}, {0, 900}};
const Note TONE_MONTEE_N[] = {{523, 150}, {659, 150}, {784, 150}, {1047, 260}, {0, 700}};
const Note TONE_QUAI_N[] = {{880, 320}, {698, 320}, {523, 520}, {0, 1600}};  // « ding-dang-dong » (motif original)
const Note TONE_PULSATION_N[] = {{1800, 90}, {0, 60}, {2200, 90}, {0, 60}, {1800, 90}, {0, 60}, {2200, 90}, {0, 700}};
// Airs classiques du domaine public, une octave plus haut (le buzzer chante mieux dans l'aigu)
// Beethoven, « Lettre à Élise » (début)
const Note TONE_ELISE_N[] = {{1319, 170}, {0, 15}, {1245, 170}, {0, 15}, {1319, 170}, {0, 15}, {1245, 170}, {0, 15}, {1319, 170}, {0, 15},
                             {988, 170}, {0, 15}, {1175, 170}, {0, 15}, {1047, 170}, {0, 15}, {880, 420}, {0, 120},
                             {523, 170}, {0, 15}, {659, 170}, {0, 15}, {880, 170}, {0, 15}, {988, 420}, {0, 120},
                             {659, 170}, {0, 15}, {831, 170}, {0, 15}, {988, 170}, {0, 15}, {1047, 420}, {0, 1300}};
// Beethoven, « Ode à la joie »
const Note TONE_JOIE_N[] = {{1319, 280}, {0, 25}, {1319, 280}, {0, 25}, {1397, 280}, {0, 25}, {1568, 280}, {0, 25},
                            {1568, 280}, {0, 25}, {1397, 280}, {0, 25}, {1319, 280}, {0, 25}, {1175, 280}, {0, 25},
                            {1047, 280}, {0, 25}, {1047, 280}, {0, 25}, {1175, 280}, {0, 25}, {1319, 280}, {0, 25},
                            {1319, 420}, {0, 20}, {1175, 140}, {0, 20}, {1175, 560}, {0, 1300}};
// Grieg, « Au matin » (Peer Gynt) : la flûte du lever de soleil
const Note TONE_AUBE_N[] = {{1568, 230}, {1319, 230}, {1175, 230}, {1047, 230}, {1175, 230}, {1319, 230},
                            {1568, 230}, {1319, 230}, {1175, 230}, {1047, 230}, {1175, 160}, {1319, 160}, {1175, 160}, {1319, 160},
                            {1568, 300}, {1319, 230}, {1568, 300}, {1760, 300}, {1319, 300}, {1760, 300}, {1568, 300},
                            {1319, 300}, {1175, 300}, {1047, 700}, {0, 1400}};
// Tárrega, « Gran Vals » : l'air que tout le monde connaît
const Note TONE_VALSE_N[] = {{1319, 140}, {1175, 140}, {740, 280}, {831, 280}, {1109, 140}, {988, 140}, {587, 280}, {659, 280},
                             {988, 140}, {880, 140}, {554, 280}, {659, 280}, {880, 560}, {0, 1300}};

inline uint8_t toneFromName(const char* s) {
  if (!s) return TONE_BIPS;
  if (s[0] == 'c') return TONE_CARILLON;
  if (s[0] == 'o') return TONE_OISEAUX;
  if (s[0] == 'm') return TONE_MONTEE;
  if (s[0] == 'q') return TONE_QUAI;
  if (s[0] == 'p') return TONE_PULSATION;
  if (s[0] == 'e') return TONE_ELISE;
  if (s[0] == 'j') return TONE_JOIE;
  if (s[0] == 'a') return TONE_AUBE;
  if (s[0] == 'v') return TONE_VALSE;
  if (s[0] == 'f') return TONE_FICHIER;
  return TONE_BIPS;
}

template <int N>
inline int noteAt(const Note (&n)[N], uint32_t ms) {
  uint32_t total = 0;
  for (int i = 0; i < N; i++) total += n[i].ms;
  uint32_t t = total ? ms % total : 0;
  for (int i = 0; i < N; i++) {
    if (t < n[i].ms) return n[i].f;
    t -= n[i].ms;
  }
  return 0;
}

// Fréquence à jouer à l'instant ms (0 : silence). Bips : le motif du réveil progressif (1, 2, 3 puis 4 bips).
inline int ringtoneFreq(uint8_t tone, uint32_t ms, bool gentle) {
  switch (tone) {
    case TONE_CARILLON: return noteAt(TONE_CARILLON_N, ms);
    case TONE_OISEAUX: return noteAt(TONE_OISEAUX_N, ms);
    case TONE_MONTEE: return noteAt(TONE_MONTEE_N, ms);
    case TONE_QUAI: return noteAt(TONE_QUAI_N, ms);
    case TONE_PULSATION: return noteAt(TONE_PULSATION_N, ms);
    case TONE_ELISE: return noteAt(TONE_ELISE_N, ms);
    case TONE_JOIE: return noteAt(TONE_JOIE_N, ms);
    case TONE_AUBE: return noteAt(TONE_AUBE_N, ms);
    case TONE_VALSE: return noteAt(TONE_VALSE_N, ms);
    default: return alarmTone(ms, gentle) ? 2400 : 0;
  }
}

// Volume de 1 à maxVol (5 au plus) : réveil progressif = on commence à 1 et on monte d'un cran toutes les 15 s
inline int ringVolume(uint32_t ms, bool gentle, int maxVol) {
  if (maxVol < 1) maxVol = 1;
  if (maxVol > 5) maxVol = 5;
  if (!gentle) return maxVol;
  int v = 1 + (int)(ms / 15000);  // le plus fort au bout d'une minute
  return v < maxVol ? v : maxVol;
}

// « 08:30 » -> 510 (minutes depuis minuit)
inline int hhmmToMin(const char* s) {
  if (!s || strlen(s) < 5) return 0;
  return ((s[0] - '0') * 10 + (s[1] - '0')) * 60 + (s[3] - '0') * 10 + (s[4] - '0');
}

// Carillon des heures : à l'heure pile, entre start et end (minutes depuis minuit, fin exclue)
inline bool chimeNow(int hour, int minute, int startMin, int endMin) {
  if (minute != 0) return false;
  int m = hour * 60;
  return startMin <= endMin ? (m >= startMin && m < endMin) : (m >= startMin || m < endMin);
}

// Écrit « dans 7 h 39 » / « dans 12 min » dans buf
inline void formatCountdown(long seconds, char* buf, int n) {
  if (seconds < 0) { buf[0] = 0; return; }
  long m = (seconds + 59) / 60;
  if (m < 60) snprintf(buf, n, "dans %ld min", m);
  else if (m < 24 * 60) snprintf(buf, n, "dans %ld h %02ld", m / 60, m % 60);
  else snprintf(buf, n, "dans %ld j", m / (24 * 60));
}

// ------------------------------------------------------------------ minutes recalculées par l'objet
// Le serveur envoie les heures de passage (secondes depuis 1970) ; entre deux synchros, l'objet recompte lui-même
// les minutes chaque minute, avec exactement la règle du serveur (transit.summarize_departures) :
// on saute les rames qu'on ne peut plus attraper à pied, sinon on garde la dernière.
// Renvoie l'indice de la rame recommandée (-1 : plus aucun passage), minutes et « partir dans ».
inline int localDeparture(const long* epochs, int n, long now, int walk, bool useWalk, int* minutes, int* leave) {
  int first = 0;
  while (first < n && epochs[first] < now - 30) first++;  // passages déjà partis
  if (first >= n) return -1;
  int idx = first;
  auto until = [&](int k) { long d = epochs[k] - now; return d <= 0 ? 0 : (int)(d / 60); };
  if (useWalk) {
    idx = n - 1;
    for (int k = first; k < n; k++)
      if (until(k) >= walk) { idx = k; break; }
  }
  *minutes = until(idx);
  *leave = useWalk ? (*minutes - walk > 0 ? *minutes - walk : 0) : -1;
  return idx;
}

// ------------------------------------------------------------------ 10.0 : barre d'info (priorités)
// Le serveur range les infos qui comptent (« info_bar » : perturbation grave sur mes lignes, puis prochain rendez-vous
// dans l'heure). S'il y en a deux, elles alternent toutes les `period` secondes (5 min), calées sur l'heure : l'appli
// fait le même calcul (Math.floor(now / period) % n). Jamais chaque minute : l'encre clignoterait.
inline int infoBarIndex(long now, int n, int period) {
  if (n <= 1 || now <= 0) return 0;
  if (period < 60) period = 60;
  return (int)((now / period) % n);
}
// V14 (OBJ-02) : le bas de l'écran n'a qu'une place. Le message du téléphone d'abord (il vient d'être envoyé), sinon l'info la
// plus urgente du serveur, sinon la musique ou le mot du jour sur le trait.
enum FootPlace : uint8_t { FOOT_RULE = 0, FOOT_BAR = 1 };
inline FootPlace footPlace(bool phoneMessage, bool barItem) { return barItem && !phoneMessage ? FOOT_BAR : FOOT_RULE; }
// Rendez-vous : « partir à 19:41 » tant qu'il est temps, « partez maintenant » une fois l'heure passée (0 : pas d'heure)
inline bool leaveNow(long now, long leaveTs) { return leaveTs > 0 && now >= leaveTs; }

// ------------------------------------------------------------------ 10.0 : réglages propres à chaque cadran (page Horloge)
// Chaque cadran garde 4 réglages, 0 = « comme les autres cadrans » : épaisseur (1 fine, 2 normale, 3 grasse),
// séparateur (1 « : », 2 « · », 3 aucun), fond noir (1 non, 2 oui), date (1 non, 2 oui).
inline uint8_t faceWeightCode(const char* s) { return !s || !*s ? 0 : s[0] == 'f' ? 1 : s[0] == 'g' ? 3 : 2; }
inline uint8_t faceSepCode(const char* s) { return !s || !*s ? 0 : s[0] == 'c' ? 1 : s[0] == 'd' ? 2 : 3; }
// Épaisseur en vigueur (0 fine, 1 normale, 2 grasse) : celle du cadran, sinon « Chiffres fins » de l'ancien réglage
inline int faceWeight(uint8_t code, bool thin) { return code ? code - 1 : (thin ? 0 : 1); }
// Séparateur en vigueur (0 « : », 1 « · », 2 aucun)
inline int faceSep(uint8_t code) { return code ? code - 1 : 0; }
// Un réglage oui/non : celui du cadran s'il en a un, sinon celui de tous les cadrans
inline bool faceBool(uint8_t code, bool all) { return code ? code == 2 : all; }
// V13 (10/12) : la variante d'un cadran 1900 (0 : celle de départ ; 1 : la plaque sur fond uni, ou l'indicateur à une seule
// ampoule allumée). « bg » et « bulbs » viennent des réglages du cadran (« plain », « one »).
inline uint8_t faceAltCode(const char* bg, const char* bulbs) {
  return (bg && bg[0] == 'p') || (bulbs && bulbs[0] == 'o') ? 1 : 0;
}

// ------------------------------------------------------------------ 10.0 : taille du texte à 6 crans (page Police)
// Les trois tailles de texte de l'écran (petite, moyenne, grande : 14, 18 et 24 px dans chaque police) prennent
// chacune l'une de ces trois tailles selon le cran : 3 = la taille d'origine, 5 = l'ancien « Grand ». Aucune police
// de plus dans l'objet : chaque cran grossit au moins un texte. r[i] : 0 petite, 1 moyenne, 2 grande.
inline void textStepRoles(int step, uint8_t r[3]) {
  static const uint8_t T[6][3] = {{0, 0, 1}, {0, 1, 1}, {0, 1, 2}, {1, 1, 2}, {1, 2, 2}, {2, 2, 2}};
  if (step < 1 || step > 6) step = 3;
  for (int i = 0; i < 3; i++) r[i] = T[step - 1][i];
}
// Le cran d'après la réponse du serveur : « text_step » (1 à 6), sinon l'ancien réglage (« grand » = 5, « normal » = 3)
inline int textStepFrom(int step, bool grand) { return step >= 1 && step <= 6 ? step : (grand ? 5 : 3); }

// ------------------------------------------------------------------ boutons : un, deux ou trois appuis
// presses : appuis courts rapprochés (< 450 ms entre deux) ; heldMs : durée du dernier appui.
// 1 court, 2 long (≥ 1,2 s), 3 très long (≥ 4 s), 4 double, 5 triple.
enum : uint8_t { BTN_NONE = 0, BTN_SHORT = 1, BTN_LONG = 2, BTN_VERYLONG = 3, BTN_DOUBLE = 4, BTN_TRIPLE = 5 };
inline uint8_t buttonEvent(int presses, uint32_t heldMs) {
  if (presses <= 0) return BTN_NONE;
  if (presses == 1 && heldMs >= 4000) return BTN_VERYLONG;
  if (presses == 1 && heldMs >= 1200) return BTN_LONG;
  if (presses == 2) return BTN_DOUBLE;
  if (presses >= 3) return BTN_TRIPLE;
  return BTN_SHORT;
}

// ------------------------------------------------------------------ QR code (version 2, correction M, mode octet)
// Assez pour « QUAIDHEURE:ABC123 » (26 caractères au plus). Construction d'après la norme ISO/IEC 18004
// (même méthode que le générateur de Project Nayuki) : données, Reed-Solomon, motifs fixes, masque 0.
struct QrCode { static const int N = 25; uint8_t m[N][N]; };  // 1 = module noir

inline uint8_t qrMul(uint8_t a, uint8_t b) {
  uint8_t r = 0;
  for (int i = 7; i >= 0; i--) {
    r = (uint8_t)((r << 1) ^ ((r >> 7) * 0x1D));
    if ((b >> i) & 1) r ^= a;
  }
  return r;
}

inline bool qrEncode(const char* text, QrCode& q) {
  const int N = QrCode::N, DATA = 28, ECC = 16;
  int len = (int)strlen(text);
  if (len > 26) return false;
  uint8_t cw[DATA + ECC] = {0};
  int bit = 0;
  auto put = [&](uint32_t v, int nbits) {
    for (int i = nbits - 1; i >= 0; i--, bit++) if ((v >> i) & 1) cw[bit >> 3] |= (uint8_t)(0x80 >> (bit & 7));
  };
  put(0x4, 4);                               // mode octet
  put((uint32_t)len, 8);
  for (int i = 0; i < len; i++) put((uint8_t)text[i], 8);
  int room = DATA * 8 - bit;
  put(0, room < 4 ? room : 4);               // fin
  if (bit & 7) put(0, 8 - (bit & 7));
  for (uint8_t pad = 0xEC; bit < DATA * 8; pad ^= 0xEC ^ 0x11) put(pad, 8);
  // correction d'erreurs (Reed-Solomon, 16 octets)
  uint8_t gen[ECC] = {0};
  gen[ECC - 1] = 1;
  uint8_t root = 1;
  for (int i = 0; i < ECC; i++) {
    for (int j = 0; j < ECC; j++) {
      gen[j] = qrMul(gen[j], root);
      if (j + 1 < ECC) gen[j] ^= gen[j + 1];
    }
    root = qrMul(root, 0x02);
  }
  uint8_t* ecc = cw + DATA;
  for (int i = 0; i < DATA; i++) {
    uint8_t f = cw[i] ^ ecc[0];
    for (int j = 0; j < ECC - 1; j++) ecc[j] = ecc[j + 1];
    ecc[ECC - 1] = 0;
    for (int j = 0; j < ECC; j++) ecc[j] ^= qrMul(gen[j], f);
  }
  // motifs fixes
  bool fn[N][N] = {};
  memset(q.m, 0, sizeof(q.m));
  auto set = [&](int x, int y, bool dark) { q.m[y][x] = dark; fn[y][x] = true; };
  for (int i = 0; i < N; i++) { set(6, i, i % 2 == 0); set(i, 6, i % 2 == 0); }
  const int fc[3][2] = {{3, 3}, {N - 4, 3}, {3, N - 4}};
  for (auto& c : fc)
    for (int dy = -4; dy <= 4; dy++)
      for (int dx = -4; dx <= 4; dx++) {
        int x = c[0] + dx, y = c[1] + dy, d = abs(dx) > abs(dy) ? abs(dx) : abs(dy);
        if (x >= 0 && x < N && y >= 0 && y < N) set(x, y, d != 2 && d != 4);
      }
  for (int dy = -2; dy <= 2; dy++)
    for (int dx = -2; dx <= 2; dx++) set(18 + dx, 18 + dy, (abs(dx) > abs(dy) ? abs(dx) : abs(dy)) != 1);
  // informations de format (correction M = 0, masque 0)
  int data = 0 << 3 | 0, rem = data;
  for (int i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  int fb = ((data << 10) | rem) ^ 0x5412;
  auto fbit = [&](int i) { return ((fb >> i) & 1) != 0; };
  for (int i = 0; i <= 5; i++) set(8, i, fbit(i));
  set(8, 7, fbit(6));
  set(8, 8, fbit(7));
  set(7, 8, fbit(8));
  for (int i = 9; i < 15; i++) set(14 - i, 8, fbit(i));
  for (int i = 0; i < 8; i++) set(N - 1 - i, 8, fbit(i));
  for (int i = 8; i < 15; i++) set(8, N - 15 + i, fbit(i));
  set(8, N - 8, true);
  // données en zigzag, puis masque 0 ((x + y) pair)
  int i = 0, total = (DATA + ECC) * 8;
  for (int right = N - 1; right >= 1; right -= 2) {
    if (right == 6) right = 5;
    for (int vert = 0; vert < N; vert++)
      for (int j = 0; j < 2; j++) {
        int x = right - j;
        bool up = ((right + 1) & 2) == 0;
        int y = up ? N - 1 - vert : vert;
        if (fn[y][x]) continue;
        bool dark = i < total && ((cw[i >> 3] >> (7 - (i & 7))) & 1);
        i++;
        q.m[y][x] = dark ^ ((x + y) % 2 == 0);
      }
  }
  return true;
}

// ------------------------------------------------------------------ 10.0 (V10, point A) : changer de serveur à distance
// Le serveur peut donner une nouvelle adresse dans sa réponse (champ « api » de /sync). L'objet ne la prend que si elle
// a la bonne forme (https://…/api, sans espace ni guillemet), qu'elle change vraiment, et qu'elle répond (voir le .ino).
inline bool apiCandidate(const char* proposed, const char* current) {
  if (!proposed) return false;
  size_t n = strlen(proposed);
  if (n < 13 || n > 120) return false;                       // « https://x.y/api » au moins, pas d'adresse sans fin
  if (strncmp(proposed, "https://", 8) != 0) return false;
  if (strcmp(proposed + n - 4, "/api") != 0) return false;
  for (size_t i = 0; i < n; i++)
    if ((unsigned char)proposed[i] <= ' ' || proposed[i] == '"' || proposed[i] == '\\' || proposed[i] == '{') return false;
  return !current || strcmp(proposed, current) != 0;
}

// Tant que la nouvelle adresse n'a jamais répondu à une synchro, l'ancienne reste en secours : après API_FAILS_BACK
// échecs de suite (Wi-Fi bien connecté), l'objet y revient. Une fois que la nouvelle a répondu, plus de retour en
// arrière : l'ancien serveur peut être éteint.
const int API_FAILS_BACK = 10;
inline bool apiShouldRevert(int failsInARow, bool havePrev, bool newConfirmed) {
  return havePrev && !newConfirmed && failsInARow >= API_FAILS_BACK;
}

// Au démarrage : l'adresse écrite dans le programme (programme téléchargé depuis l'appli) l'emporte, sauf si c'est le
// même programme qu'au moment où le serveur a changé l'adresse (sinon le changement serait perdu au redémarrage).
// Programme mis à jour par le Wi-Fi (adresse non remplie, elle commence par « { ») : l'adresse gardée dans la carte.
inline const char* bootApi(const char* builtin, const char* saved, const char* builtinAtSwitch) {
  bool hasBuiltin = builtin && builtin[0] && builtin[0] != '{';
  if (!hasBuiltin) return saved ? saved : "";
  if (saved && saved[0] && builtinAtSwitch && builtinAtSwitch[0] && strcmp(builtin, builtinAtSwitch) == 0) return saved;
  return builtin;
}

#endif

// ------------------------------------------------------------------ V13 (point 32) : le panneau de départ
// Le serveur envoie « depart » (backend/departs.py) ; l'objet le fait vivre entre deux passages : le compte à rebours
// avance chaque minute, « C'est l'heure » arrive à 1 min du départ, tout s'efface 3 min après ; « réveil avancé » laisse
// la place au compte à rebours 20 min avant le départ ; « qui rentre » et « ce matin à la maison » jusqu'à `until`.
enum { DEP_NONE = 0, DEP_COUNTDOWN = 1, DEP_GO = 2, DEP_WAKE = 3, DEP_INCOMING = 4, DEP_HOUSE = 5 };
inline int departKindOf(const char* k) {
  if (!k || !*k) return DEP_NONE;
  if (!strcmp(k, "countdown")) return DEP_COUNTDOWN;
  if (!strcmp(k, "go")) return DEP_GO;
  if (!strcmp(k, "wake")) return DEP_WAKE;
  if (!strcmp(k, "incoming")) return DEP_INCOMING;
  if (!strcmp(k, "house")) return DEP_HOUSE;
  return DEP_NONE;
}
inline int departKind(int kind, long now, long dep, long until) {
  if (kind == DEP_INCOMING || kind == DEP_HOUSE) return (until > 0 && now <= until) ? kind : DEP_NONE;
  if (kind < DEP_COUNTDOWN || kind > DEP_WAKE || dep <= 0) return DEP_NONE;
  long d = dep - now;
  if (d < -180) return DEP_NONE;
  if (d <= 60) return DEP_GO;
  if (d <= 1200) return DEP_COUNTDOWN;
  return kind == DEP_WAKE ? DEP_WAKE : DEP_NONE;
}
// Minutes restantes, arrondies au-dessus (« Partez dans 6 min » jusqu'à 5 min 01 s)
inline int departLeft(long now, long dep) { long s = dep - now; return s <= 0 ? 0 : (int)((s + 59) / 60); }

