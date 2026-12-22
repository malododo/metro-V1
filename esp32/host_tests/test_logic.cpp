#include <string>
#include <cstring>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <ctime>
#include "logic.h"

static int fails = 0;
#define CHECK(c) do { if (!(c)) { printf("FAIL line %d: %s\n", __LINE__, #c); fails++; } } while (0)

// epoch UTC pour une date locale Paris hiver (UTC+1) : on construit via timegm
static time_t utc(int y, int mo, int d, int h, int mi, int s = 0) {
  struct tm t = {}; t.tm_year = y - 1900; t.tm_mon = mo - 1; t.tm_mday = d; t.tm_hour = h; t.tm_min = mi; t.tm_sec = s;
  return timegm(&t);
}

int main() {
  const int OFF = 3600;  // CET
  AlarmCfg a; a.enabled = true; a.hour = 7; a.minute = 0; a.days = 0x1F; a.snooze = 9;

  // lundi 2 novembre 2026, 06:00 locale = 05:00 UTC → sonne dans 3600 s
  time_t now = utc(2026, 11, 2, 5, 0);
  CHECK(secondsToNextRing(a, now, OFF, 0) == 3600);
  CHECK(!alarmDueNow(a, now, OFF, -1));

  // 07:00:00 locale pile → due ; 07:01:59 → encore due ; 07:02:00 → plus due
  CHECK(alarmDueNow(a, utc(2026, 11, 2, 6, 0, 0), OFF, -1));
  CHECK(alarmDueNow(a, utc(2026, 11, 2, 6, 1, 59), OFF, -1));
  CHECK(!alarmDueNow(a, utc(2026, 11, 2, 6, 2, 0), OFF, -1));
  // déjà sonné aujourd'hui → pas deux fois
  long today = dayNumber(utc(2026, 11, 2, 6, 0, 0), OFF);
  CHECK(!alarmDueNow(a, utc(2026, 11, 2, 6, 0, 30), OFF, today));
  // le lendemain, on peut resonner
  CHECK(alarmDueNow(a, utc(2026, 11, 3, 6, 0, 5), OFF, today));

  // vendredi 6 nov 20:00 locale → prochaine sonnerie lundi 9 nov 07:00 = 2 j 11 h = 3*86400 - 13h
  time_t fri = utc(2026, 11, 6, 19, 0);
  long expect = 2L * 86400 + 11 * 3600;
  CHECK(secondsToNextRing(a, fri, OFF, 0) == expect);

  // samedi : jour coupé, jamais due
  CHECK(!alarmDueNow(a, utc(2026, 11, 7, 6, 0, 5), OFF, -1));

  // 07:00:30 → la prochaine est demain (mardi) 07:00 → 86400 - 30 s
  CHECK(secondsToNextRing(a, utc(2026, 11, 2, 6, 0, 30), OFF, 0) == 86400 - 30);

  // répétition (snooze) plus proche que le réveil
  time_t snooze = utc(2026, 11, 2, 6, 9, 0);
  CHECK(secondsToNextRing(a, utc(2026, 11, 2, 6, 3, 0), OFF, snooze) == 6 * 60);

  // réveil coupé : seule la répétition compte
  AlarmCfg off = a; off.enabled = false;
  CHECK(secondsToNextRing(off, now, OFF, 0) == -1);
  CHECK(secondsToNextRing(off, utc(2026, 11, 2, 6, 3, 0), OFF, snooze) == 6 * 60);
  CHECK(!alarmDueNow(off, utc(2026, 11, 2, 6, 0, 5), OFF, -1));

  // aucun jour → jamais
  AlarmCfg none = a; none.days = 0;
  CHECK(secondsToNextRing(none, now, OFF, 0) == -1);

  // dimanche seul (bit 6) : depuis lundi, prochaine = dimanche 8 nov 07:00 local
  AlarmCfg sun = a; sun.days = 1 << 6;
  CHECK(secondsToNextRing(sun, utc(2026, 11, 2, 5, 0), OFF, 0) == 6L * 86400 + 3600);

  // mondayFirst
  struct tm t; localTm(utc(2026, 11, 8, 12, 0), OFF, &t); CHECK(mondayFirst(t) == 6);  // dimanche
  localTm(utc(2026, 11, 2, 12, 0), OFF, &t); CHECK(mondayFirst(t) == 0);               // lundi
  // minuit local : 23:30 UTC (= 00:30 local lendemain) → jour local suivant
  localTm(utc(2026, 11, 1, 23, 30), OFF, &t); CHECK(t.tm_mday == 2 && t.tm_hour == 0);

  CHECK(!timeIsValid(0)); CHECK(timeIsValid(utc(2026, 1, 1, 0, 0)));

  // ---- deux modes (comme next_screen / next_clock_style du serveur)
  {
    uint8_t m = MODE_TRANSPORT;
    nextScreen(m, false); CHECK(m == MODE_CLOCK);
    nextScreen(m, false); CHECK(m == MODE_TRANSPORT);
    nextScreen(m, true); CHECK(m == MODE_CLOCK);  // écran Maison activé : trois écrans
    nextScreen(m, true); CHECK(m == MODE_HOME && isBoard(m));
    nextScreen(m, true); CHECK(m == MODE_TRANSPORT);
    m = MODE_HOME; nextScreen(m, false); CHECK(m == MODE_TRANSPORT);  // Maison désactivée entre-temps
    CHECK(modeFromName("home") == MODE_HOME && modeFromName("clock") == MODE_CLOCK && modeFromName("transport") == MODE_TRANSPORT);
    CHECK(strcmp(modeName(MODE_HOME), "home") == 0 && !isBoard(MODE_CLOCK));
    CHECK(nextClockStyle(STYLE_DIGITAL) == STYLE_CLASSIC && nextClockStyle(STYLE_CLASSIC) == STYLE_STACK && nextClockStyle(STYLE_STACK) == STYLE_DOTS &&
        nextClockStyle(STYLE_DOTS) == STYLE_FLIP && nextClockStyle(STYLE_FLIP) == STYLE_ANALOG &&
        nextClockStyle(STYLE_ANALOG) == STYLE_STATION && nextClockStyle(STYLE_STATION) == STYLE_EPURE && nextClockStyle(STYLE_EPURE) == STYLE_SUN &&
        nextClockStyle(STYLE_SUN) == STYLE_WORDS);
    CHECK(styleFromName("stack") == STYLE_STACK && styleFromName("dots") == STYLE_DOTS && styleFromName("sun") == STYLE_SUN);
    CHECK(styleFromName("classic") == STYLE_CLASSIC && strcmp(styleName(STYLE_CLASSIC), "classic") == 0);
    CHECK(nextClockStyle(STYLE_WORDS) == STYLE_POSTER && nextClockStyle(STYLE_POSTER) == STYLE_GRID && nextClockStyle(STYLE_GRID) == STYLE_CALENDAR);
    CHECK(styleFromName("poster") == STYLE_POSTER && styleFromName("epure") == STYLE_EPURE && strcmp(styleName(STYLE_EPURE), "epure") == 0);
    CHECK(nextClockStyle(STYLE_CALENDAR) == STYLE_ALARM && nextClockStyle(STYLE_ALARM) == STYLE_DIGITAL);
    CHECK(styleFromName("grid") == STYLE_GRID && styleFromName("calendar") == STYLE_CALENDAR);
    CHECK(strcmp(styleName(STYLE_GRID), "grid") == 0 && strcmp(styleName(STYLE_CALENDAR), "calendar") == 0);
    {  // grille de lettres : les mots allumés se lisent dans l'ordre
      auto said = [](int h, int m) {
        GridWord w[8];
        int n = gridWords(h, m, w);
        std::string out;
        for (int i = 0; i < n; i++) {
          if (i) out += ' ';
          out += std::string(GRID_ROWS[w[i].r] + w[i].c, w[i].n);
        }
        return out;
      };
      for (int r = 0; r < 10; r++) CHECK(strlen(GRID_ROWS[r]) == 11);
      CHECK(said(13, 44) == "IL EST DEUX HEURES MOINS LE QUART");
      CHECK(said(7, 15) == "IL EST SEPT HEURES ET QUART");
      CHECK(said(1, 25) == "IL EST UNE HEURE VINGT-CINQ");
      CHECK(said(12, 30) == "IL EST MIDI ET DEMI");
      CHECK(said(23, 58) == "IL EST MINUIT");
      CHECK(said(9, 30) == "IL EST NEUF HEURES ET DEMIE");
      CHECK(said(10, 50) == "IL EST ONZE HEURES MOINS DIX");
      CHECK(said(4, 40) == "IL EST CINQ HEURES MOINS VINGT");
      CHECK(said(6, 5) == "IL EST SIX HEURES CINQ");
      CHECK(said(22, 10) == "IL EST DIX HEURES DIX");
      for (int h = 0; h < 24; h++)
        for (int m = 0; m < 60; m++) {  // jamais deux mots qui se chevauchent
          GridWord w[8];
          int n = gridWords(h, m, w);
          uint16_t used[10] = {0};
          for (int i = 0; i < n; i++) {
            uint16_t bits = (uint16_t)(((1u << w[i].n) - 1) << w[i].c);
            CHECK((used[w[i].r] & bits) == 0 && w[i].c + w[i].n <= 11);
            if (i) CHECK(w[i].r > w[i - 1].r || (w[i].r == w[i - 1].r && w[i].c > w[i - 1].c));  // ordre de lecture
            used[w[i].r] |= bits;
          }
        }
    }
    CHECK(styleFromName("analog") == STYLE_ANALOG && styleFromName("alarm") == STYLE_ALARM && styleFromName("words") == STYLE_WORDS);
    CHECK(styleFromName(nullptr) == STYLE_DIGITAL && styleFromName("???") == STYLE_DIGITAL);
    for (uint8_t k = 0; k < STYLE_COUNT; k++) CHECK(styleFromName(styleName(k)) == k);
  }
  // ---- l'heure en toutes lettres
  {
    struct Case { int h, m; const char* l2; const char* l3; };
    Case cs[] = {
      {7, 0, "sept heures", "pile"}, {7, 2, "sept heures", "pile"}, {7, 3, "sept heures", "cinq"},
      {7, 15, "sept heures", "et quart"}, {7, 25, "sept heures", "vingt-cinq"}, {7, 30, "sept heures", "et demie"},
      {7, 35, "huit heures", "moins vingt-cinq"}, {7, 45, "huit heures", "moins le quart"}, {7, 50, "huit heures", "moins dix"},
      {7, 58, "huit heures", "pile"}, {12, 30, "midi", "et demi"}, {0, 10, "minuit", "dix"}, {23, 45, "minuit", "moins le quart"},
      {13, 5, "une heure", "cinq"}, {11, 40, "midi", "moins vingt"}, {20, 20, "huit heures", "vingt"},
    };
    for (auto& c : cs) {
      char a[24], b[24];
      frenchTime(c.h, c.m, a, sizeof a, b, sizeof b);
      if (strcmp(a, c.l2) || strcmp(b, c.l3)) { printf("  %d:%02d -> « %s / %s »\n", c.h, c.m, a, b); fails++; }
    }
  }
  // ---- batterie (mêmes paliers que battery_view() du serveur)
  {
    int lv[] = {0, 9, 10, 20, 40, 60, 80, 100}, bars[] = {0, 0, 1, 1, 2, 3, 4, 5};
    for (int k = 0; k < 8; k++) CHECK(batteryBars(lv[k]) == bars[k]);
    CHECK(batteryBars(-1) == -1 && batteryBars(150) == 5);
    CHECK(batteryShown(BAT_ALWAYS, 80) && !batteryShown(BAT_LOW, 80) && batteryShown(BAT_LOW, 20));
    CHECK(!batteryShown(BAT_NEVER, 5) && !batteryShown(BAT_ALWAYS, -1));
    CHECK(batterySettingFromName("low") == BAT_LOW && batterySettingFromName("never") == BAT_NEVER && batterySettingFromName("always") == BAT_ALWAYS);
    CHECK(liPoPercent(2000) == -1 && liPoPercent(4700) == -1);
    CHECK(liPoPercent(3200) == 0 && liPoPercent(4200) == 100 && liPoPercent(4300) == 100);
    CHECK(liPoPercent(3850) == 50 && liPoPercent(3700) == 20);
    int prev = -1; bool mono = true;
    for (int mv = 3000; mv <= 4500; mv += 10) { int p = liPoPercent(mv); if (p < prev) mono = false; prev = p; }
    CHECK(mono);  // jamais de saut vers le bas quand la tension monte
  }
  // ---- sonnerie progressive
  {
    CHECK(alarmTone(0, true) == 1 && alarmTone(130, true) == 0);           // étape 1 : un bip doux
    CHECK(alarmTone(250, true) == 0);                                       // pas de 2e bip au début
    CHECK(alarmTone(20000, true) == 2 && alarmTone(20250, true) == 2);      // étape 2 : 2 bips
    CHECK(alarmTone(40490, true) == 3);                                     // étape 3 : 3e bip
    CHECK(alarmTone(60730, true) == 4 && alarmTone(600000, true) == 4);     // ensuite : 4 bips forts
    CHECK(alarmTone(0, false) == 4 && alarmTone(730, false) == 4 && alarmTone(900, false) == 0);  // non progressif : fort tout de suite
    int on = 0; for (uint32_t t = 0; t < 2000; t += 10) if (alarmTone(t, true)) on++;
    CHECK(on == 12);  // 120 ms de son sur 2 s au début
  }
  // ---- compte à rebours
  {
    char b[24];
    formatCountdown(39 * 60, b, sizeof b); CHECK(strcmp(b, "dans 39 min") == 0);
    formatCountdown(7 * 3600 + 39 * 60, b, sizeof b); CHECK(strcmp(b, "dans 7 h 39") == 0);
    formatCountdown(3 * 86400, b, sizeof b); CHECK(strcmp(b, "dans 3 j") == 0);
    formatCountdown(1, b, sizeof b); CHECK(strcmp(b, "dans 1 min") == 0);
    formatCountdown(-1, b, sizeof b); CHECK(b[0] == 0);
  }

  // ---- réveil avancé par le serveur (trafic perturbé)
  {
    AlarmCfg b; b.enabled = true; b.hour = 7; b.minute = 0; b.days = 0x7F;
    time_t mon5 = utc(2026, 11, 2, 4, 0);                 // lundi 5:00 locale
    long today = dayNumber(mon5, OFF);
    b.adjDay = today; b.adjMin = 6 * 60 + 40;             // aujourd'hui seulement : 6:40
    CHECK(secondsToNextRing(b, mon5, OFF, 0) == 100 * 60);
    CHECK(alarmDueNow(b, utc(2026, 11, 2, 5, 40, 10), OFF, -1));   // 6:40:10 locale
    CHECK(!alarmDueNow(b, utc(2026, 11, 2, 6, 0, 10), OFF, -1));   // 7:00 : l'heure normale ne sonne pas en plus
    CHECK(!alarmDueNow(b, utc(2026, 11, 2, 5, 40, 10), OFF, today)); // déjà sonné aujourd'hui
    CHECK(secondsToNextRing(b, utc(2026, 11, 2, 6, 30), OFF, 0) == 86400 - 30 * 60);  // demain : heure normale
  }
  // ---- plusieurs réveils
  {
    AlarmCfg al[3];
    al[0].enabled = true; al[0].hour = 6; al[0].minute = 45; al[0].days = 0x1F;  // semaine
    al[1].enabled = true; al[1].hour = 9; al[1].minute = 30; al[1].days = 0x60;  // week-end
    al[2].enabled = false;
    long last[3] = {-1, -1, -1};
    int w = -2;
    time_t fri = utc(2026, 11, 6, 19, 0);                  // vendredi 20:00 → samedi 9:30
    CHECK(secondsToNextRingAll(al, 3, fri, OFF, 0, &w) == 13L * 3600 + 30 * 60 && w == 1);
    time_t sun = utc(2026, 11, 8, 19, 0);                  // dimanche 20:00 → lundi 6:45
    CHECK(secondsToNextRingAll(al, 3, sun, OFF, 0, &w) == 10L * 3600 + 45 * 60 && w == 0);
    CHECK(dueAlarm(al, 3, utc(2026, 11, 7, 8, 30, 5), OFF, last) == 1);   // samedi 9:30
    CHECK(dueAlarm(al, 3, utc(2026, 11, 7, 5, 45, 5), OFF, last) == -1);  // samedi 6:45 : pas le réveil de semaine
    CHECK(secondsToNextRingAll(al, 0, sun, OFF, 0, &w) == -1 && w == -1);
    CHECK(secondsToNextRingAll(al, 3, sun, OFF, sun + 300, &w) == 300 && w == -1);  // la répétition passe avant
  }

  {  // minutes recalculées par l'objet entre deux synchros (même règle que le serveur)
    long now = 1800000000L;
    long ep[4] = {now - 120, now + 4 * 60 + 10, now + 9 * 60, now + 15 * 60};
    int m = 0, l = 0;
    CHECK(localDeparture(ep, 4, now, 5, true, &m, &l) == 2 && m == 9 && l == 4);   // la rame de 4 min est trop proche à pied
    CHECK(localDeparture(ep, 4, now, 5, false, &m, &l) == 1 && m == 4 && l == -1);  // sans marche : la prochaine
    CHECK(localDeparture(ep, 4, now + 20 * 60, 5, true, &m, &l) == -1);             // plus aucun passage
    CHECK(localDeparture(ep, 4, now, 30, true, &m, &l) == 3 && m == 15 && l == 0);  // aucune n'est attrapable : la dernière
  }
  {  // boutons
    CHECK(buttonEvent(1, 100) == BTN_SHORT && buttonEvent(1, 1500) == BTN_LONG && buttonEvent(1, 5000) == BTN_VERYLONG);
    CHECK(buttonEvent(2, 100) == BTN_DOUBLE && buttonEvent(3, 100) == BTN_TRIPLE && buttonEvent(0, 0) == BTN_NONE);
  }
  {  // QR code : motifs de repérage aux trois coins, module sombre, trop long refusé
    QrCode q;
    CHECK(qrEncode("QUAIDHEURE:ABC123", q));
    CHECK(q.m[0][0] && q.m[0][6] && q.m[6][0] && !q.m[1][1] && q.m[2][2] && q.m[0][24] && q.m[24][0] && q.m[17][8]);
    CHECK(!qrEncode("cette phrase est bien trop longue pour un QR v2", q));
  }
  // sonneries : notes, volume progressif, carillon des heures, « 08:30 »
  CHECK(ringtoneFreq(TONE_QUAI, 0, false) == 880 && ringtoneFreq(TONE_QUAI, 330, false) == 698 && ringtoneFreq(TONE_QUAI, 1400, false) == 0);
  CHECK(ringtoneFreq(TONE_BIPS, 0, false) == 2400 && toneFromName("carillon") == TONE_CARILLON && toneFromName("pulsation") == TONE_PULSATION);
  CHECK(toneFromName("elise") == TONE_ELISE && toneFromName("joie") == TONE_JOIE && toneFromName("aube") == TONE_AUBE && toneFromName("valse") == TONE_VALSE);
  CHECK(ringtoneFreq(TONE_ELISE, 0, false) == 1319 && ringtoneFreq(TONE_ELISE, 175, false) == 0 && ringtoneFreq(TONE_ELISE, 190, false) == 1245);
  CHECK(ringtoneFreq(TONE_JOIE, 0, false) == 1319 && ringtoneFreq(TONE_VALSE, 145, false) == 1175 && ringtoneFreq(TONE_AUBE, 0, false) == 1568);
  CHECK(ringVolume(0, true, 5) == 1 && ringVolume(61000, true, 5) == 5 && ringVolume(0, false, 3) == 3 && ringVolume(90000, true, 2) == 2);
  CHECK(chimeNow(8, 0, 480, 1260) && !chimeNow(21, 0, 480, 1260) && chimeNow(23, 0, 1320, 360) && hhmmToMin("08:30") == 510);
  CHECK(styleFromName("flip") == STYLE_FLIP && styleFromName("station") == STYLE_STATION && styleFromName("classic") == STYLE_CLASSIC);

  // 10.0 : réveils reçus du serveur — l'état suit le réveil (heure + jours), plus sa place dans la liste
  {
    AlarmCfg r7; r7.enabled = true; r7.hour = 7; r7.minute = 0; r7.days = 0x1F;
    AlarmCfg tel; tel.enabled = true; tel.hour = 7; tel.minute = 0; tel.days = 0x02;  // « Téléphone », mardi
    long today = dayNumber(utc(2026, 11, 2, 6, 1, 0), OFF);  // lundi 7:01 locale
    int nowSec = 7 * 3600 + 60;
    long oldLast[MAX_ALARMS] = {today, -1, -1, -1};          // r7 vient de sonner
    AlarmCfg old1[1] = {r7};
    AlarmCfg next2[2] = {tel, r7};                           // le serveur ajoute « Téléphone » en tête
    long out[MAX_ALARMS];
    remapLastRing(old1, oldLast, 1, next2, 2, out, today, nowSec);
    CHECK(out[1] == today);                                   // r7 ne sonne pas une deuxième fois
    CHECK(!alarmDueNow(next2[1], utc(2026, 11, 2, 6, 1, 0), OFF, out[1]));
    // un réveil créé une minute après son heure ne sonne pas aussitôt ; un réveil plus tard dans la journée, si
    AlarmCfg r8 = r7; r8.hour = 8;
    AlarmCfg fresh[2] = {r7, r8};
    long none[MAX_ALARMS] = {-1, -1, -1, -1};
    AlarmCfg empty[1];
    remapLastRing(empty, none, 0, fresh, 2, out, today, nowSec);
    CHECK(out[0] == today && out[1] == -1);
    CHECK(!alarmDueNow(fresh[0], utc(2026, 11, 2, 6, 1, 0), OFF, out[0]));
    // la répétition survit à une liste modifiée, suit son réveil, s'arrête s'il est éteint
    CHECK(remapSnooze(old1, 1, 0, next2, 2) == 1);
    AlarmCfg off7 = r7; off7.enabled = false;
    AlarmCfg nextOff[1] = {off7};
    CHECK(remapSnooze(old1, 1, 0, nextOff, 1) == -1);
    AlarmCfg moved = tel; moved.days = 0x04;                  // le téléphone est passé au lendemain
    AlarmCfg oldTel[1] = {tel}, newTel[1] = {moved};
    CHECK(remapSnooze(oldTel, 1, 0, newTel, 1) == 0);
    CHECK(remapSnooze(oldTel, 1, 0, newTel, 0) == -1);
  }
  // 10.0 : heure d'été européenne sans Wi-Fi
  {
    CHECK(lastSundayUtc1h(2026, 3) == utc(2026, 3, 29, 1, 0, 0));
    CHECK(lastSundayUtc1h(2026, 10) == utc(2026, 10, 25, 1, 0, 0));
    CHECK(lastSundayUtc1h(2027, 3) == utc(2027, 3, 28, 1, 0, 0));
    CHECK(!euSummer(utc(2026, 3, 29, 0, 59, 59)) && euSummer(utc(2026, 3, 29, 1, 0, 0)));
    CHECK(euSummer(utc(2026, 10, 25, 0, 59, 59)) && !euSummer(utc(2026, 10, 25, 1, 0, 0)));
    time_t sat = utc(2026, 3, 28, 20, 0, 0);                 // dernière synchro : samedi soir, UTC+1
    CHECK(offsetNow(utc(2026, 3, 29, 5, 0, 0), 3600, sat, true) == 7200);  // dimanche matin : UTC+2
    CHECK(offsetNow(utc(2026, 3, 29, 5, 0, 0), 3600, sat, false) == 3600); // fuseau sans la règle : inchangé
    CHECK(offsetNow(utc(2026, 10, 26, 5, 0, 0), 7200, utc(2026, 10, 24, 20, 0, 0), true) == 3600);
    CHECK(offsetNow(utc(2026, 6, 1, 5, 0, 0), 7200, utc(2026, 5, 1, 5, 0, 0), true) == 7200);
    CHECK(offsetNow(utc(2026, 6, 1, 5, 0, 0), 7200, 0, true) == 7200);     // jamais réglé : on ne touche à rien
    // réveil de 7:00 le dimanche du passage à l'heure d'été, objet hors ligne depuis samedi
    AlarmCfg sun7; sun7.enabled = true; sun7.hour = 7; sun7.minute = 0; sun7.days = 0x40;
    time_t ring = utc(2026, 3, 29, 5, 0, 0);                  // 7:00 à Paris = 5:00 UTC
    CHECK(alarmDueNow(sun7, ring, offsetNow(ring, 3600, sat, true), -1));
    CHECK(!alarmDueNow(sun7, ring, 3600, -1));                // avant la 10.0 : il aurait sonné à 8:00
  }
  // 10.0 : barre d'info — deux infos alternent toutes les 5 min, jamais chaque minute
  {
    long t0 = 1794000000L;  // multiple de 300
    CHECK(infoBarIndex(t0, 1, 300) == 0 && infoBarIndex(t0 + 299, 1, 300) == 0);
    CHECK(infoBarIndex(t0, 0, 300) == 0);
    int a = infoBarIndex(t0, 2, 300), changes = 0;
    for (long s = 60; s < 300; s += 60) CHECK(infoBarIndex(t0 + s, 2, 300) == a);  // même info pendant 5 min
    for (long s = 0; s < 3600; s += 60) if (infoBarIndex(t0 + s + 60, 2, 300) != infoBarIndex(t0 + s, 2, 300)) changes++;
    CHECK(changes == 12);                                  // une heure : 12 changements, pas 60
    CHECK(infoBarIndex(t0 + 300, 2, 300) == 1 - a);
    CHECK(infoBarIndex(t0 + 30, 2, 10) == infoBarIndex(t0 + 59, 2, 10));  // période trop courte : au moins 1 min
    CHECK(footPlace(false, true) == FOOT_BAR && footPlace(true, true) == FOOT_RULE && footPlace(false, false) == FOOT_RULE && footPlace(true, false) == FOOT_RULE);
    CHECK(!leaveNow(t0, t0 + 60) && leaveNow(t0 + 60, t0 + 60) && !leaveNow(t0, 0));
  }
  // 10.0 : réglages par cadran (0 : comme les autres cadrans)
  {
    CHECK(faceWeightCode("fin") == 1 && faceWeightCode("normal") == 2 && faceWeightCode("gras") == 3 && faceWeightCode("") == 0 && faceWeightCode(nullptr) == 0);
    // V13 (point 32) : le panneau de départ vit entre deux passages du serveur
    CHECK(departKindOf("countdown") == DEP_COUNTDOWN && departKindOf("house") == DEP_HOUSE && departKindOf("x") == DEP_NONE && departKindOf(nullptr) == DEP_NONE);
    CHECK(departKind(DEP_COUNTDOWN, 1000, 1000 + 360, 0) == DEP_COUNTDOWN && departLeft(1000, 1000 + 360) == 6 && departLeft(1000, 1000 + 301) == 6);
    CHECK(departKind(DEP_COUNTDOWN, 1000, 1000 + 50, 0) == DEP_GO && departKind(DEP_GO, 1000, 1000 - 170, 0) == DEP_GO);
    CHECK(departKind(DEP_GO, 1000, 1000 - 200, 0) == DEP_NONE && departKind(DEP_COUNTDOWN, 1000, 1000 + 1300, 0) == DEP_NONE);
    CHECK(departKind(DEP_WAKE, 1000, 1000 + 2400, 0) == DEP_WAKE && departKind(DEP_WAKE, 1000, 1000 + 1100, 0) == DEP_COUNTDOWN);
    CHECK(departKind(DEP_INCOMING, 1000, 0, 1500) == DEP_INCOMING && departKind(DEP_INCOMING, 1600, 0, 1500) == DEP_NONE && departKind(DEP_HOUSE, 1000, 0, 0) == DEP_NONE);
    CHECK(faceAltCode("plain", "") == 1 && faceAltCode("tiles", "") == 0 && faceAltCode("", "one") == 1 && faceAltCode("", "fill") == 0 && faceAltCode(nullptr, nullptr) == 0);
    CHECK(faceSepCode("colon") == 1 && faceSepCode("dot") == 2 && faceSepCode("none") == 3 && faceSepCode("") == 0);
    CHECK(faceWeight(0, true) == 0 && faceWeight(0, false) == 1 && faceWeight(3, true) == 2 && faceWeight(1, false) == 0);
    CHECK(faceSep(0) == 0 && faceSep(2) == 1 && faceSep(3) == 2);
    CHECK(faceBool(0, true) && !faceBool(0, false) && faceBool(2, false) && !faceBool(1, true));
  }
  // 10.0 : taille du texte à 6 crans — 3 = d'origine, 5 = l'ancien « Grand », chaque cran grossit au moins un texte
  {
    uint8_t r[3], p[3] = {0, 0, 0};
    textStepRoles(3, r); CHECK(r[0] == 0 && r[1] == 1 && r[2] == 2);
    textStepRoles(5, r); CHECK(r[0] == 1 && r[1] == 2 && r[2] == 2);
    for (int s = 1; s <= 6; s++) {
      textStepRoles(s, r);
      CHECK(r[0] <= r[1] && r[1] <= r[2]);                       // petite ≤ moyenne ≤ grande
      if (s > 1) CHECK(r[0] + r[1] + r[2] > p[0] + p[1] + p[2]);  // chaque cran grossit quelque chose
      p[0] = r[0]; p[1] = r[1]; p[2] = r[2];
    }
    textStepRoles(0, r); CHECK(r[0] == 0 && r[1] == 1 && r[2] == 2);  // hors bornes : d'origine
    textStepRoles(9, r); CHECK(r[0] == 0 && r[1] == 1 && r[2] == 2);
    CHECK(textStepFrom(0, false) == 3 && textStepFrom(0, true) == 5 && textStepFrom(2, true) == 2 && textStepFrom(7, false) == 3);
  }
  // 10.0 (easter eggs) : midi/minuit en toutes lettres, 11:11, le Nouvel An, le cadran 1900 (hors du cycle)
  {
    CHECK(strcmp(noonWord(12, 0), "Midi") == 0 && strcmp(noonWord(0, 0), "Minuit") == 0);
    CHECK(noonWord(12, 1) == nullptr && noonWord(11, 59) == nullptr && noonWord(23, 0) == nullptr);
    CHECK(elevenEleven(11, 11) && !elevenEleven(23, 11) && !elevenEleven(11, 12));
    CHECK(newYearMinute(11, 31, 23, 59) && !newYearMinute(11, 31, 23, 58) && !newYearMinute(0, 31, 23, 59));
    CHECK(newYearFirst(0, 1, 0, 0) && !newYearFirst(0, 1, 0, 1) && !newYearFirst(11, 31, 0, 0));
    CHECK(styleFromName("nouveau") == STYLE_NOUVEAU && strcmp(styleName(STYLE_NOUVEAU), "nouveau") == 0);
    for (int i = 0; i < (int)(sizeof(STYLE_CYCLE) / sizeof(STYLE_CYCLE[0])); i++) CHECK(STYLE_CYCLE[i] != STYLE_NOUVEAU);
  }
  // V13 : la famille « 1900 » et « Mes cadrans »
  {
    CHECK(styleFromName("cartouche") == STYLE_CARTOUCHE && styleFromName("muguet") == STYLE_MUGUET);
    CHECK(styleFromName("calendar") == STYLE_CALENDAR && styleFromName("classic") == STYLE_CLASSIC);
    for (uint8_t k = 0; k < STYLE_ALL; k++) CHECK(styleFromName(styleName(k)) == k);
    CHECK(is1900(STYLE_NOUVEAU) && is1900(STYLE_CARTOUCHE) && is1900(STYLE_MUGUET) && !is1900(STYLE_DIGITAL));
    // 9/12 : la plaque et l'indicateur ; « plaque » ne doit pas devenir l'affiche, ni l'inverse
    CHECK(styleFromName("plaque") == STYLE_PLAQUE && styleFromName("poster") == STYLE_POSTER && styleFromName("indicateur") == STYLE_INDICATEUR);
    CHECK(is1900(STYLE_PLAQUE) && is1900(STYLE_INDICATEUR) && !is1900(STYLE_POSTER));
    CHECK(indicatorLit(0) == 0 && indicatorLit(4) == 0 && indicatorLit(5) == 1 && indicatorLit(29) == 5 && indicatorLit(59) == 11);
    const uint8_t mine[3] = {STYLE_CLASSIC, STYLE_CARTOUCHE, STYLE_CALENDAR};
    CHECK(nextMineStyle(STYLE_CLASSIC, mine, 3) == STYLE_CARTOUCHE && nextMineStyle(STYLE_CALENDAR, mine, 3) == STYLE_CLASSIC);
    CHECK(nextMineStyle(STYLE_SUN, mine, 3) == STYLE_CLASSIC);           // hors de la liste : le premier
    CHECK(nextMineStyle(STYLE_DIGITAL, mine, 0) == STYLE_CLASSIC);       // pas de liste : le tour de tous
    const uint8_t one[1] = {STYLE_MUGUET};
    CHECK(nextMineStyle(STYLE_MUGUET, one, 1) == STYLE_MUGUET);
    // le décor compressé : une plage noire qui passe à la ligne, une longue plage sur 2 octets
    const uint8_t rle[] = {3, 4, 0x80 | 1, 2};  // 3 blancs, 4 noirs, 258 blancs, (reste noir)
    int spans = 0, px = 0, firstX = -1, lastY = -1;
    rleSpans(rle, 5, 54, [&](int x, int y, int len) { spans++; px += len; if (firstX < 0) firstX = x; lastY = y; });
    CHECK(firstX == 3 && px == 4 + (5 * 54 - 3 - 4 - 258) && lastY == 53);
  }
  // 10.0 (V10, point A) : changer de serveur à distance
  {
    const char* RENDER = "https://metro-api-tsrm.onrender.com/api";
    const char* NETCUP = "https://62.83.133.222.sslip.io/api";
    CHECK(apiCandidate(NETCUP, RENDER));
    CHECK(!apiCandidate(NETCUP, NETCUP));                                   // déjà la bonne adresse
    CHECK(!apiCandidate("http://62.83.133.222.sslip.io/api", RENDER));      // pas de https
    CHECK(!apiCandidate("https://62.83.133.222.sslip.io", RENDER));         // il manque /api
    CHECK(!apiCandidate("https://62.83.133.222.sslip.io/api/", RENDER));
    CHECK(!apiCandidate("https://x y.io/api", RENDER) && !apiCandidate("https://a\"b.io/api", RENDER));
    CHECK(!apiCandidate("", RENDER) && !apiCandidate(nullptr, RENDER) && !apiCandidate("https://{{X}}/api", RENDER));
    std::string tooLong = "https://" + std::string(200, 'a') + ".io/api";
    CHECK(!apiCandidate(tooLong.c_str(), RENDER));
    CHECK(apiCandidate(NETCUP, nullptr));
    // retour à l'ancienne adresse : seulement si la nouvelle n'a jamais répondu, après 10 échecs de suite
    CHECK(!apiShouldRevert(9, true, false) && apiShouldRevert(10, true, false));
    CHECK(!apiShouldRevert(50, true, true));    // la nouvelle a déjà répondu : on y reste
    CHECK(!apiShouldRevert(50, false, false));  // pas d'ancienne adresse
    // au démarrage
    CHECK(strcmp(bootApi("{{API}}", NETCUP, ""), NETCUP) == 0);               // mis à jour par Wi-Fi : l'adresse gardée
    CHECK(strcmp(bootApi("", NETCUP, ""), NETCUP) == 0);
    CHECK(strcmp(bootApi(RENDER, RENDER, ""), RENDER) == 0);                  // téléchargé depuis l'appli, jamais changé
    CHECK(strcmp(bootApi(RENDER, NETCUP, RENDER), NETCUP) == 0);              // même programme, adresse changée : gardée
    CHECK(strcmp(bootApi(NETCUP, RENDER, "https://autre.io/api"), NETCUP) == 0);  // programme neuf : son adresse
    CHECK(strcmp(bootApi("{{API}}", nullptr, nullptr), "") == 0);
  }
  printf(fails ? "ECHECS: %d\n" : "logic.h : tous les tests passent\n", fails);
  return fails ? 1 : 0;
}
