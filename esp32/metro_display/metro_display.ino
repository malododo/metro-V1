/*
  OptiGo — écran e-ink 7,5" (800×480) pour ESP32
  ------------------------------------------------
  Matériel : Waveshare 7.5" e-Paper V2 noir/blanc (GxEPD2_750_T7)
             + FireBeetle ESP32 / FireBeetle 2 ESP32-E (réglage par défaut), carte "Waveshare e-Paper ESP32 Driver Board"
             ou un ESP32 classique (voir BOARD plus bas).
  Optionnel : un bouton (appui court : Transport <-> Horloge ; appui long en mode Horloge : cadran suivant ;
              pendant le réveil : appui court = répéter, appui long = arrêter)
              et un buzzer passif (sonnerie du réveil, progressive si activée dans l'app).

  Câblage FireBeetle (noms écrits sur la carte) :
    Écran e-Paper (HAT 8 broches) :  VCC → 3V3 · GND → GND · DIN → MOSI · CLK → SCK
                                     CS → D7 · DC → D2 · RST → D3 · BUSY → A1
    Bouton  : entre D4 et GND (la FireBeetle 2 ESP32-E a déjà un bouton sur D4)
    Buzzer passif : broche + → MISO, broche − → GND
    Batterie Li-Po : sur le connecteur JST de la carte (vérifier la polarité +/− avant de brancher)

  Bibliothèques (Arduino IDE > Gestionnaire de bibliothèques) :
    - GxEPD2                 (Jean-Marc Zingg)
    - U8g2_for_Adafruit_GFX  (olikraus)     → polices avec accents (é, è, ô…)
    - ArduinoJson            (Benoit Blanchon, v7)
  Carte : "ESP32 Dev Module" (paquet esp32 by Espressif).

  À modifier : rien d'obligatoire. Le code d'appairage et l'URL sont déjà remplis si vous avez
  téléchargé ce fichier depuis l'app (Réglages > Code ESP32). Le Wi-Fi se règle depuis votre
  téléphone grâce au réseau « OptiGo » (bibliothèque WiFiManager de tzapu à installer).
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <GxEPD2_BW.h>
#include <Adafruit_GFX.h>    // GFXcanvas1 : image hors écran (horloge classique)
#include <U8g2_for_Adafruit_GFX.h>
#include <WiFiManager.h>   // bibliothèque "WiFiManager" (tzapu) : portail Wi-Fi sans modifier le code
#include <Preferences.h>
#ifndef HOST_HARNESS
#include <HTTPUpdate.h>    // mise à jour du programme sans câble
#include <LittleFS.h>      // sur batterie : la dernière réponse du serveur est gardée pendant la veille profonde
#endif
#include <sys/time.h>
#include <time.h>
#include "driver/rtc_io.h"
#include "esp_sleep.h"
#include "logic.h"

// ------------------------------------------------------------------ réglages
// Plus besoin de saisir le Wi-Fi ici : au premier démarrage, l'écran crée le réseau
// « OptiGo ». Connectez-y votre téléphone, choisissez votre Wi-Fi et validez.
// Pour recommencer : maintenez le bouton BOOT pendant 3 s au démarrage.
const char* DEFAULT_PAIRING_CODE = "{{PAIRING_CODE}}";
const char* DEFAULT_API_BASE = "{{API_BASE}}";    // ex. https://optigoing.fr/api
// 9/12 : installé depuis le navigateur (programme compilé par GitHub, sans code ni adresse écrits dedans) : l'adresse du
// serveur est donnée à la compilation (public_api.h, écrit par .github/workflows/firmware.yml) ; le code se tape dans
// le portail Wi-Fi « OptiGo »
#if __has_include("public_api.h")
#include "public_api.h"
#endif
#ifndef PUBLIC_API_BASE
#define PUBLIC_API_BASE ""
#endif
String API_BASE;                                  // gardée dans la carte : un programme mis à jour à distance la retrouve
#ifndef FW_VERSION
#define FW_VERSION 0                              // numéro donné par GitHub (Actions › Programme de l'objet) ; 0 = téléversé à la main
#endif
const char* SETUP_AP_NAME  = "OptiGo";
const int   RESET_BUTTON_PIN = 0;                // bouton BOOT de l'ESP32
char PAIRING_CODE[7] = "";

const uint32_t REFRESH_SECONDS     = 60;   // mode Transports : fréquence de mise à jour
const uint32_t LOW_POWER_REFRESH   = 180;  // batterie sous LOW_POWER_LEVEL % : mises à jour espacées pour tenir plus longtemps
const int      LOW_POWER_LEVEL     = 15;
const bool     USE_DEEP_SLEEP      = false; // true sur batterie : veille profonde entre deux mises à jour (rafraîchissement complet à chaque réveil)
const int      FULL_REFRESH_EVERY  = 30;   // (ancien réglage, remplacé par « Nettoyage de l'écran » dans l'appli)
const uint32_t CLOCK_SYNC_SECONDS  = 900;  // mode Horloge : le Wi-Fi n'est utilisé que toutes les 15 min (réglage de l'heure et du réveil)
const uint32_t ALARM_MAX_SECONDS   = 120;  // durée maximale de la sonnerie

// ------------------------------------------------------------------ câblage
#define BOARD_FIREBEETLE        1   // FireBeetle ESP32 (DFR0478) ou FireBeetle 2 ESP32-E (DFR0654)
#define BOARD_WAVESHARE_DRIVER  2   // carte "Waveshare e-Paper ESP32 Driver Board"
#define BOARD_GENERIC           3   // ESP32 classique câblé à la main
#define BOARD BOARD_FIREBEETLE

#if BOARD == BOARD_FIREBEETLE
  #define EPD_SCK  18   // SCK
  #define EPD_MOSI 23   // MOSI
  #define EPD_CS   13   // D7
  #define EPD_DC   25   // D2
  #define EPD_RST  26   // D3
  #define EPD_BUSY 39   // A1 (entrée seule)
  #define PIN_BUTTON 27 // D4 (bouton, vers GND)
  #define PIN_BUZZER 19 // MISO (buzzer passif)
  #define BATTERY_PIN 36 // A0 : tension batterie via un pont diviseur 1:2 (-1 pour désactiver)
  #define LIGHT_PIN 34   // A2 : capteur de lumière facultatif (photorésistance vers 3,3 V, 10 kΩ vers GND)
#elif BOARD == BOARD_WAVESHARE_DRIVER
  #define EPD_CS   15
  #define EPD_DC   27
  #define EPD_RST  26
  #define EPD_BUSY 25
  #define EPD_SCK  13
  #define EPD_MOSI 14
  #define PIN_BUTTON 0  // bouton BOOT
  #define PIN_BUZZER -1 // à choisir selon votre montage (-1 : pas de buzzer)
  #define BATTERY_PIN -1
  #define LIGHT_PIN -1
#else
  #define EPD_CS   5
  #define EPD_DC   17
  #define EPD_RST  16
  #define EPD_BUSY 4
  #define EPD_SCK  18
  #define EPD_MOSI 23
  #define PIN_BUTTON 0  // bouton BOOT
  #define PIN_BUZZER 22
  #define BATTERY_PIN -1
  #define LIGHT_PIN -1
#endif

GxEPD2_BW<GxEPD2_750_T7, GxEPD2_750_T7::HEIGHT> display(GxEPD2_750_T7(EPD_CS, EPD_DC, EPD_RST, EPD_BUSY));
U8G2_FOR_ADAFRUIT_GFX u8g2;

// Polices de l'écran (appli › Affichage › Police) : le texte en 3 tailles, normal et gras.
// Les grands chiffres (minutes, heure) restent en Logisoso, la police des chiffres de l'objet.
const uint8_t *F_R14 = u8g2_font_helvR14_tf, *F_R18 = u8g2_font_helvR18_tf, *F_R24 = u8g2_font_helvR24_tf;
const uint8_t *F_B14 = u8g2_font_helvB14_tf, *F_B18 = u8g2_font_helvB18_tf, *F_B24 = u8g2_font_helvB24_tf;
enum : uint8_t { FONT_HELV = 0, FONT_MODERNE = 1, FONT_CLASSIQUE = 2, FONT_MACHINE = 3, FONT_LUCIDA = 4,
                 FONT_JOURNAL = 5, FONT_DACTYLO = 6, FONT_ELEGANTE = 7, FONT_PIXEL = 8 };
uint8_t fontFromName(const char* s) {
  if (!s) return FONT_HELV;
  static const char* names[] = {"helvetica", "moderne", "classique", "machine", "lucida", "journal", "dactylo", "elegante", "pixel"};
  for (uint8_t i = 0; i < 9; i++)
    if (strcmp(s, names[i]) == 0) return i;
  return FONT_HELV;
}
// 10.0 : la taille à 6 crans (textStepRoles, logic.h) choisit, pour chacun des trois textes (petit, moyen, grand),
// l'une des trois tailles de la police : aucune police de plus dans l'objet.
// Les petites et moyennes tailles d'origine de la police (cran 3), pour les grilles qui ne grandissent pas
const uint8_t *F0_R14 = u8g2_font_helvR14_tf, *F0_R18 = u8g2_font_helvR18_tf, *F0_B14 = u8g2_font_helvB14_tf, *F0_B18 = u8g2_font_helvB18_tf;
const uint8_t *F0_R24 = u8g2_font_helvR24_tf, *F0_B24 = u8g2_font_helvB24_tf;
void setScreenFont(uint8_t f, uint8_t step = 3) {
  const uint8_t *R[3], *B[3];
  switch (f) {
    case FONT_MODERNE:   // FreeUniversal : géométrique, aérée
      R[0] = u8g2_font_fur14_tf; R[1] = u8g2_font_fur17_tf; R[2] = u8g2_font_fur25_tf;
      B[0] = u8g2_font_fub14_tf; B[1] = u8g2_font_fub17_tf; B[2] = u8g2_font_fub25_tf; break;
    case FONT_CLASSIQUE: // New Century Schoolbook : à empattements, pour une chambre
      R[0] = u8g2_font_ncenR14_tf; R[1] = u8g2_font_ncenR18_tf; R[2] = u8g2_font_ncenR24_tf;
      B[0] = u8g2_font_ncenB14_tf; B[1] = u8g2_font_ncenB18_tf; B[2] = u8g2_font_ncenB24_tf; break;
    case FONT_MACHINE:   // Inconsolata : chasse fixe, comme un tableau des départs
      R[0] = u8g2_font_inr16_mf; R[1] = u8g2_font_inr19_mf; R[2] = u8g2_font_inr24_mf;
      B[0] = u8g2_font_inb16_mf; B[1] = u8g2_font_inb19_mf; B[2] = u8g2_font_inb24_mf; break;
    // 13.0.1 (12/12, place dans le programme) : Lucida, Journal, Dactylo, Élégante et Pixel retirées ; un écran qui
    // en avait une (ancienne appli, réglage gardé) prend Helvetica
    default:             // Helvetica
      R[0] = u8g2_font_helvR14_tf; R[1] = u8g2_font_helvR18_tf; R[2] = u8g2_font_helvR24_tf;
      B[0] = u8g2_font_helvB14_tf; B[1] = u8g2_font_helvB18_tf; B[2] = u8g2_font_helvB24_tf;
  }
  F0_R14 = R[0]; F0_R18 = R[1]; F0_B14 = B[0]; F0_B18 = B[1]; F0_R24 = R[2]; F0_B24 = B[2];  // tailles d'origine (grilles fixes : calendrier)
  uint8_t r[3];
  textStepRoles(step, r);
  // FreeUniversal 25 dépasse 24 px : les petits textes des listes (22 px d'écart) se toucheraient, ils restent à 17
  if (f == FONT_MODERNE && r[0] == 2) r[0] = 1;
  F_R14 = R[r[0]]; F_R18 = R[r[1]]; F_R24 = R[r[2]];
  F_B14 = B[r[0]]; F_B18 = B[r[1]]; F_B24 = B[r[2]];
}

// Les textes de l'appli le temps d'un dessin (voir gInter, plus bas), puis ceux d'avant
extern bool gInter;
extern const uint8_t INTER_R14[], INTER_R18[], INTER_R24[], INTER_B14[], INTER_B18[], INTER_B24[];
extern uint8_t gFont, gTextStep;
const uint8_t* gKeep[12];
void interBegin() {
  if (gInter || gFont != 0) return;  // une autre police choisie dans l'appli : elle reste
  const uint8_t* k[12] = {F_R14, F_R18, F_R24, F_B14, F_B18, F_B24, F0_R14, F0_R18, F0_R24, F0_B14, F0_B18, F0_B24};
  memcpy(gKeep, k, sizeof k);
  const uint8_t *R[3] = {INTER_R14, INTER_R18, INTER_R24}, *B[3] = {INTER_B14, INTER_B18, INTER_B24};
  uint8_t r[3];
  textStepRoles(gTextStep, r);
  F_R14 = R[r[0]]; F_R18 = R[r[1]]; F_R24 = R[r[2]]; F_B14 = B[r[0]]; F_B18 = B[r[1]]; F_B24 = B[r[2]];
  F0_R14 = R[0]; F0_R18 = R[1]; F0_R24 = R[2]; F0_B14 = B[0]; F0_B18 = B[1]; F0_B24 = B[2];
  gInter = true;
}
void interEnd() {
  if (!gInter) return;
  F_R14 = gKeep[0]; F_R18 = gKeep[1]; F_R24 = gKeep[2]; F_B14 = gKeep[3]; F_B18 = gKeep[4]; F_B24 = gKeep[5];
  F0_R14 = gKeep[6]; F0_R18 = gKeep[7]; F0_R24 = gKeep[8]; F0_B14 = gKeep[9]; F0_B18 = gKeep[10]; F0_B24 = gKeep[11];
  gInter = false;
}

// Couleurs du dessin : encre et papier. Le « fond noir » (réglage de l'appli) les échange.
uint16_t INK = GxEPD_BLACK, PAPER = GxEPD_WHITE;
void setColors(bool dark) {
  INK = dark ? GxEPD_WHITE : GxEPD_BLACK;
  PAPER = dark ? GxEPD_BLACK : GxEPD_WHITE;
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);
}

Preferences prefs;

// Ces variables survivent à la veille profonde (RTC) ; elles valent leur valeur initiale à la mise sous tension.
// Écrans : MODE_TRANSPORT ou MODE_CLOCK + un style d'horloge (STYLE_DIGITAL / STYLE_ANALOG / STYLE_ALARM), voir logic.h.
RTC_DATA_ATTR uint32_t gBootCount = 0;
RTC_DATA_ATTR uint8_t  gMode = MODE_TRANSPORT;   // écran en cours (Transports, Horloge ou Maison)
RTC_DATA_ATTR bool     gHomeOn = false;          // écran Maison activé dans l'appli : le bouton passe par trois écrans
RTC_DATA_ATTR uint8_t  gStyle = STYLE_DIGITAL;   // style d'horloge
RTC_DATA_ATTR bool     gModePending = false;     // un changement fait avec le bouton reste à envoyer au serveur
RTC_DATA_ATTR int      gUtcOffset = 3600;        // décalage horaire local en secondes (donné par le serveur)
// 10.0 : le décalage donné par le serveur, l'instant où il valait, et la règle européenne d'heure d'été : gardés aussi
// dans la mémoire de la carte (coupure de courant) pour que le réveil sonne à la bonne heure même sans serveur
RTC_DATA_ATTR int      gSyncOffset = 3600;
RTC_DATA_ATTR time_t   gOffsetAt = 0;
RTC_DATA_ATTR bool     gEuDst = false;
RTC_DATA_ATTR time_t   gLastSync = 0;            // dernière synchronisation réussie avec le serveur
RTC_DATA_ATTR int      gApiFails = 0;            // 10.0 : synchros ratées de suite (Wi-Fi connecté) depuis un changement de serveur
RTC_DATA_ATTR long     gLastRing[MAX_ALARMS] = {-1, -1, -1, -1};  // jour de la dernière sonnerie de chaque réveil
RTC_DATA_ATTR time_t   gSnoozeUntil = 0;         // heure de la prochaine répétition (0 : aucune)
RTC_DATA_ATTR int      gSnoozeIdx = 0;           // réveil répété
RTC_DATA_ATTR time_t   gNextSwitch = 0;          // « écran selon l'heure » : prochain changement prévu (0 : aucun)
RTC_DATA_ATTR char     gMsg[84] = "";            // message envoyé depuis le téléphone
RTC_DATA_ATTR time_t   gMsgUntil = 0;
RTC_DATA_ATTR char     gTrafficReason[48] = "";  // pourquoi un réveil est avancé
RTC_DATA_ATTR ClockOpts gClockOpts;              // personnalisation de l'horloge (fond noir, date, météo…)
RTC_DATA_ATTR uint8_t  gMine[MINE_MAX];          // V13 : « Mes cadrans » (ordre de l'appli), pour l'appui long
RTC_DATA_ATTR uint8_t  gMineN = 0;
RTC_DATA_ATTR uint8_t  gFaceOpt[STYLE_ALL][6];  // V14 : [5] date longue (2) ou courte (1)
RTC_DATA_ATTR uint8_t  gFaceX[STYLE_ALL][5];     // V14 : les 5 réglages de chaque cadran (clock_alarm.h, faces_v14.h)
RTC_DATA_ATTR char     gMetroCode[5] = "";        // V14 : « Prochain métro » sur l'horloge — la ligne
RTC_DATA_ATTR uint16_t gMetroMin[6];             // … et ses prochains passages (minutes depuis minuit)
RTC_DATA_ATTR uint8_t  gMetroN = 0;
RTC_DATA_ATTR uint16_t gEvMin[5];                // V14 (La frise) : les rendez-vous du jour
RTC_DATA_ATTR char     gEvTxt[5][16];
RTC_DATA_ATTR uint8_t  gEvN = 0;
RTC_DATA_ATTR char     gStationName[30] = "";      // V14 (Gare, famille 1900) : le nom de ta station
RTC_DATA_ATTR char     gFete[40] = "";             // V14 (Calendrier) : la fête du jour
RTC_DATA_ATTR char     gRainHour[32] = "";         // V14 (Chevet) : « Pluie vers 17h » dans l'heure  // 10.0 : réglages propres à chaque cadran (logic.h : faceWeightCode…) ; V13 : aussi les 1900, et leur variante
int gFaceWeight = 1, gFaceSep = 0, gFaceAlt = 0;              // pendant le dessin d'un cadran : épaisseur (0 fine, 1, 2 grasse), séparateur
RTC_DATA_ATTR bool     gScreenOn = true;         // interrupteur « Écran » de l'app
RTC_DATA_ATTR time_t   gPausedUntil = 0;         // pause rapide demandée dans l'app (0 : aucune)
RTC_DATA_ATTR uint8_t  gBatSetting = BAT_ALWAYS; // affichage de la batterie (toujours / si faible / jamais)
RTC_DATA_ATTR bool     gWxValid = false;         // météo du jour, pour l'horloge + réveil (gardée entre deux synchros)
RTC_DATA_ATTR int      gWxMin = 0, gWxMax = 0, gWxNow = 0;
RTC_DATA_ATTR char     gWxIcon[12] = "sun";
RTC_DATA_ATTR uint8_t  gCorner = 24;             // rayon des coins arrondis de l'écran (px), réglé dans l'appli
RTC_DATA_ATTR uint16_t gRefreshSec = 60;         // mode Transport : connexion au serveur toutes les 1, 2 ou 5 min
RTC_DATA_ATTR time_t   gLiveUntil = 0;           // 7.0 : appli ouverte (ou réglage tout juste changé) : synchro toutes les 15 s
#define LIVE_SECONDS 15
RTC_DATA_ATTR uint16_t gCleanMin = 60;           // rafraîchissement complet (anti-traces) toutes les N minutes
RTC_DATA_ATTR long     gCleanReq = 0;            // V11 suite : dernière demande « Rafraîchir » de l'appli (horodatage)
RTC_DATA_ATTR time_t   gLastFull = 0;
RTC_DATA_ATTR char     gBand[96] = "";           // bandeau du jour : anniversaire ou prochain rendez-vous
RTC_DATA_ATTR char     gMusic[84] = "";          // « En écoute » : morceau lancé sur le téléphone (« Titre · Artiste »)
RTC_DATA_ATTR time_t   gMusicUntil = 0;          // le bandeau s'efface à cette heure
RTC_DATA_ATTR time_t   gAwayUntil = 0;           // mode absence
RTC_DATA_ATTR char     gAwayText[64] = "";
RTC_DATA_ATTR time_t   gQrUntil = 0;             // QR code d'appairage affiché jusqu'à…
RTC_DATA_ATTR bool     gProfilePending = false;  // double appui : pause d'une heure (ou reprise), à envoyer au serveur
RTC_DATA_ATTR bool     gPicPause = false;        // la photo s'affiche aussi pendant la pause (réglage « Pendant la pause »)
RTC_DATA_ATTR bool     gSunValid = false;        // lever / coucher du soleil, phase de lune (horloges)
RTC_DATA_ATTR char     gSunRise[6] = "", gSunSet[6] = "";
RTC_DATA_ATTR int8_t   gMoon = -1;
RTC_DATA_ATTR uint8_t  gFont = FONT_HELV;        // police de l'écran
RTC_DATA_ATTR uint8_t  gBoard = 0;               // style de l'écran Transport : 0 épuré, 1 tableau, 2 Londres, 3 gare ; 10.0 : 4 quai, 5 magazine
RTC_DATA_ATTR uint8_t  gBatStyle = 0;            // forme de la batterie : 0 barres, 1 jauge, 2 chiffres, 3 anneau
RTC_DATA_ATTR bool     gBatPercent = false;      // « 58 % » à côté de l'icône
RTC_DATA_ATTR uint8_t  gTone = 0;                // sonnerie (TONE_… dans logic.h)
RTC_DATA_ATTR uint8_t  gVolume = 5;              // volume de 1 à 5 (5 : le plus fort)
RTC_DATA_ATTR bool     gButtonBeep = false;      // petit clic à chaque appui
RTC_DATA_ATTR bool     gChime = false;           // carillon des heures
RTC_DATA_ATTR int16_t  gChimeStart = 480, gChimeEnd = 1260;  // minutes depuis minuit
RTC_DATA_ATTR long     gLastChime = -1;          // heure (depuis 1970) du dernier carillon
RTC_DATA_ATTR long     gLastSoundTest = 0;       // « Écouter sur l'objet » déjà joué
RTC_DATA_ATTR bool     gBigText = false;         // petit texte agrandi (cran 4 et plus) : plus d'air dans les listes
RTC_DATA_ATTR uint8_t  gTextStep = 3;            // 10.0 : taille du texte, 6 crans (3 : d'origine ; 5 : l'ancien « Grand »)
RTC_DATA_ATTR bool     gBoldDigits = false;      // 10.0 : « chiffres plus gras » (minutes et valeurs des cases)
RTC_DATA_ATTR bool     gCardsBlack = false;      // en-têtes des cases en bandeau noir (Affichage › Cases)
RTC_DATA_ATTR bool     gCardsFrame = false;      // 6.0 : chaque case dans un cadre arrondi (écran Maison, Affichage › Cases)
RTC_DATA_ATTR uint8_t  gCardsMode = 0;           // 8.0 : 0 traits, 1 bandeaux noirs, 2 cadres, 3 pointillés, 4 relief, 5 étiquettes, 6 aéré (espace seul) ; 10.0 : 7 filets fins
RTC_DATA_ATTR bool     gLightSensor = false;     // capteur de lumière branché : fond noir quand la pièce est sombre
RTC_DATA_ATTR bool     gRoomDark = false;
RTC_DATA_ATTR bool     gPicClock = false;         // 10.0 (Labo, « Le grain de l'encre ») : l'heure dans un coin de la photo
RTC_DATA_ATTR uint8_t  gPicKind = 0;             // image à montrer : 0 aucune, 1 photo de la semaine, 2 dessin du téléphone
RTC_DATA_ATTR long     gPicVer = 0;              // version de l'image (pour ne la télécharger qu'une fois)
RTC_DATA_ATTR char     gPicPath[56] = "";
RTC_DATA_ATTR long     gSndVer = 0;              // son de réveil envoyé du téléphone (/snd.bin)
RTC_DATA_ATTR char     gSndPath[64] = "";
JsonDocument gLastDoc;                           // dernière réponse du serveur : les minutes sont recalculées dessus
bool gHaveDoc = false;
String gUpdatePath = "";                         // mise à jour du programme demandée (chemin sur le serveur)
AlarmCfg gAlarms[MAX_ALARMS];                    // réveils, enregistrés dans la mémoire de la carte
int gAlarmCount = 0;
int gRingIdx = 0;                                // réveil en train de sonner
bool gForceFull = false;                         // prochain affichage en rafraîchissement complet
RTC_DATA_ATTR bool gDarkDrawn = false;           // fond noir à l'écran en ce moment
String lastSignature = "";
uint32_t updateCount = 0;

const int W = 800, H = 480, M = 40;  // marges

// 10.0 (Labo, « Lucioles ») : la demi-heure avant le réveil, le fond noir s'éclaircit par étapes de trame (1 à 5 : des
// points blancs de plus en plus serrés, trame de Bayer 8 × 8), puis l'écran passe en blanc les 5 dernières minutes (6).
// Le serveur envoie l'étape (« fireflies ») et revient toutes les 5 minutes pendant cette demi-heure.
int gFireflies = 0;
bool gSnow = false;  // 10.0 (easter egg) : la première neige de l'hiver (voir drawSnowEdge)
void paperFill() {
  if (gFireflies >= 6 && PAPER == GxEPD_BLACK) setColors(false);
  display.fillScreen(PAPER);
  if (gFireflies <= 0 || gFireflies >= 6 || PAPER != GxEPD_BLACK) return;
  static const uint8_t B[8][8] = {{0, 32, 8, 40, 2, 34, 10, 42}, {48, 16, 56, 24, 50, 18, 58, 26}, {12, 44, 4, 36, 14, 46, 6, 38},
                                  {60, 28, 52, 20, 62, 30, 54, 22}, {3, 35, 11, 43, 1, 33, 9, 41}, {51, 19, 59, 27, 49, 17, 57, 25},
                                  {15, 47, 7, 39, 13, 45, 5, 37}, {63, 31, 55, 23, 61, 29, 53, 21}};
  static const uint8_t DENS[6] = {0, 1, 2, 4, 8, 16};  // points blancs sur 64
  const uint8_t th = DENS[gFireflies];
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++)
      if (B[y & 7][x & 7] < th) display.drawPixel(x, y, INK);
}

// ------------------------------------------------------------------ petits outils de dessin
// 10.0 : « chiffres plus gras » (page Police) : les grands chiffres des écrans Transport et Maison sont dessinés une
// seconde fois, un pixel plus loin (deux pour les plus grands). Les cadrans de l'horloge ont leur propre épaisseur.
bool digitFont(const uint8_t* f) { return f == u8g2_font_logisoso92_tn || f == u8g2_font_logisoso58_tf || f == u8g2_font_logisoso42_tf; }
#include "inter_v14.h"
// V14 (OBJ-05, Malo le 23/12 : « je veux les mêmes ») : les écrans de transport et les cases s'écrivent avec les caractères
// de l'appli (Inter), quand la police choisie est celle d'origine. Les cadrans de l'Horloge gardent les leurs.
bool gInter = false;
inline bool rawNum(const uint8_t* f) { return f[0] == 0xFF && f[1] == 0x49; }  // grands chiffres en images (inter_v14.h)
const uint8_t* fontNow(const uint8_t* f) {
  if (!gInter) return f;
  return f == u8g2_font_logisoso92_tn ? INTER_N92 : f == u8g2_font_logisoso78_tn ? INTER_N78 : f == u8g2_font_logisoso58_tf ? INTER_N58 : f == u8g2_font_logisoso42_tf ? INTER_N42 : f;
}
const uint8_t* rawGlyph(const uint8_t* f, char c) { for (int i = 0; i < f[3]; i++) if (f[4 + 8 * i] == (uint8_t)c) return f + 4 + 8 * i; return nullptr; }
int rawWidth(const uint8_t* f, const char* s) { int w = 0; for (; *s; s++) { if ((uint8_t)*s == 0xC2) continue; const uint8_t* g = rawGlyph(f, *s); if (g) w += (int8_t)g[5]; } return w; }
// Dessine les chiffres ; k = 2 : deux fois plus grands, bords lissés
void rawDraw(int x, int base, const char* s, const uint8_t* f, int k, uint16_t color) {
  const uint8_t* bits = f + 4 + 8 * f[3];
  for (; *s; s++) {
    if ((uint8_t)*s == 0xC2) continue;  // « ° » : 0xC2 0xB0
    const uint8_t* g = rawGlyph(f, *s);
    if (!g) continue;
    int w = g[1], h = g[2], bw = (w + 7) / 8, ox = x + k * (int8_t)g[3], oy = base - k * (h + (int8_t)g[4]);
    const uint8_t* m = bits + (g[6] << 8 | g[7]);
    auto P = [&](int i, int j) -> bool { return i >= 0 && j >= 0 && i < w && j < h && (m[j * bw + i / 8] >> (7 - i % 8) & 1); };
    for (int j = 0; j < h; j++)
      for (int i = 0; i < w; i++) {
        bool p = P(i, j);
        if (k == 1) { if (p) display.drawPixel(ox + i, oy + j, color); continue; }
        bool A = P(i, j - 1), B = P(i + 1, j), C = P(i - 1, j), D = P(i, j + 1);
        if ((C == A && C != D && A != B) ? A : p) display.drawPixel(ox + 2 * i, oy + 2 * j, color);
        if ((A == B && A != C && B != D) ? B : p) display.drawPixel(ox + 2 * i + 1, oy + 2 * j, color);
        if ((D == C && D != B && C != A) ? C : p) display.drawPixel(ox + 2 * i, oy + 2 * j + 1, color);
        if ((B == D && B != A && D != C) ? D : p) display.drawPixel(ox + 2 * i + 1, oy + 2 * j + 1, color);
      }
    x += k * (int8_t)g[5];
  }
}
void drawDigits(int x, int y, const char* s, const uint8_t* font) {
  font = fontNow(font);
  if (rawNum(font)) { rawDraw(x, y, s, font, 1, u8g2.u8g2.font_decode.fg_color); return; }
  u8g2.drawUTF8(x, y, s);
  if (!gBoldDigits || gMode == MODE_CLOCK || !digitFont(font)) return;
  u8g2.drawUTF8(x + 1, y, s);
  if (font == u8g2_font_logisoso92_tn) u8g2.drawUTF8(x + 2, y, s);
}
void text(int x, int y, const char* s, const uint8_t* font, bool alignRight = false) {
  font = fontNow(font);
  if (rawNum(font)) { drawDigits(alignRight ? x - rawWidth(font, s) - font[2] * 5 / 100 : x, y, s, font); return; }
  u8g2.setFont(font);
  if (alignRight) x -= u8g2.getUTF8Width(s);
  drawDigits(x, y, s, font);
}

int textWidth(const char* s, const uint8_t* font) {
  font = fontNow(font);
  if (rawNum(font)) return rawWidth(font, s);
  u8g2.setFont(font);
  return u8g2.getUTF8Width(s);
}

// Icônes météo simples (taille ~28 px × k), (x, y) = coin haut gauche ; k = 2 pour les grandes cases
void thickLine(int x0, int y0, int x1, int y1, int k) {
  for (int i = 0; i < k; i++) { display.drawLine(x0 + i, y0, x1 + i, y1, INK); display.drawLine(x0, y0 + i, x1, y1 + i, INK); }
}
void iconSun(int x, int y, int k = 1) {
  int cx = x + 14 * k, cy = y + 14 * k;
  for (int r = 6 * k; r <= 7 * k + (k - 1); r++) display.drawCircle(cx, cy, r, INK);
  for (int i = 0; i < 8; i++) {
    float a = i * PI / 4;
    thickLine(cx + cos(a) * 10 * k, cy + sin(a) * 10 * k, cx + cos(a) * 13 * k, cy + sin(a) * 13 * k, k);
  }
}
void iconCloud(int x, int y, int k = 1) {
  display.fillCircle(x + 9 * k, y + 17 * k, 6 * k, INK);
  display.fillCircle(x + 16 * k, y + 12 * k, 8 * k, INK);
  display.fillCircle(x + 22 * k, y + 17 * k, 6 * k, INK);
  display.fillRect(x + 9 * k, y + 17 * k, 13 * k, 6 * k, INK);
  int t = k == 1 ? 2 : 3;  // épaisseur du contour
  display.fillCircle(x + 9 * k, y + 17 * k, 6 * k - t, PAPER);
  display.fillCircle(x + 16 * k, y + 12 * k, 8 * k - t, PAPER);
  display.fillCircle(x + 22 * k, y + 17 * k, 6 * k - t, PAPER);
  display.fillRect(x + 9 * k, y + 15 * k, 13 * k, 6 * k + (k == 1 ? 0 : 2 * k - t - 1), PAPER);
}
void pic(const char* n, int x, int y, int s, bool inv);  // tiles_v14.h
void iconWeather(const char* icon, int x, int y, int k = 1) {
  String s = icon ? icon : "sun";
  if (gInter) {  // V14 (OBJ-05) : les mêmes dessins que l'appli
    if (s != "moon" && s != "cloud-sun" && s != "cloud" && s != "fog" && s != "rain" && s != "snow" && s != "storm") s = "sun";
    s.replace("-", "_");
    pic(s.c_str(), x, y - 2 * k, 32 * k, false);
    return;
  }
  if (s == "sun") { iconSun(x, y, k); return; }
  if (s == "cloud-sun") { iconSun(x - 4 * k, y - 5 * k, k); display.fillRect(x + 2 * k, y + 8 * k, 26 * k, 18 * k, PAPER); iconCloud(x + 2 * k, y + 2 * k, k); return; }
  iconCloud(x, y, k);
  if (s == "rain")  for (int i = 0; i < 3; i++) thickLine(x + (8 + i * 6) * k, y + 25 * k, x + (5 + i * 6) * k, y + 31 * k, k);
  if (s == "snow")  for (int i = 0; i < 3; i++) display.fillCircle(x + (8 + i * 6) * k, y + 28 * k, k, INK);
  if (s == "storm") { thickLine(x + 16 * k, y + 23 * k, x + 12 * k, y + 29 * k, k); thickLine(x + 12 * k, y + 29 * k, x + 17 * k, y + 29 * k, k); thickLine(x + 17 * k, y + 29 * k, x + 13 * k, y + 35 * k, k); }
  if (s == "fog")   for (int i = 0; i < 2; i++) thickLine(x + 4 * k, y + (26 + i * 4) * k, x + 26 * k, y + (26 + i * 4) * k, k);
}

// ------------------------------------------------------------------ écran principal
void drawMessage(const char* title, const char* sub) {
  display.fillScreen(PAPER);
  text(M, 220, title, F_B24);
  text(M, 265, sub, F_R18);
}

// Pièce sombre ? (capteur facultatif ; hystérésis pour ne pas basculer sans cesse au crépuscule)
#ifdef HOST_HARNESS
extern int g_light_raw;
#endif
bool roomDark() {
  if (!gLightSensor || LIGHT_PIN < 0) return false;
#ifdef HOST_HARNESS
  int v = g_light_raw;
#else
  int v = analogRead(LIGHT_PIN);
#endif
  if (gRoomDark && v > 900) gRoomDark = false;
  else if (!gRoomDark && v < 500) gRoomDark = true;
  return gRoomDark;
}

#include "widgets_minimal.h"
#include "clock_alarm.h"

// Écran Transports, à partir de la réponse du serveur
void drawDisplay(JsonDocument& d) {
  setColors((d["dark"] | false) || gRoomDark);  // fond noir en mode Transport (réglage de l'appli, ou pièce sombre)
  paperFill();
  const char* state = d["state"] | "ok";
  time_t now = time(nullptr);
  if (gQrUntil > now) {
    drawPairing();
  } else if (gAwayUntil > now) {
    drawAway();
  } else if (strcmp(state, "not_configured") == 0) {
    drawPairing();
  } else if (!(d["screen_on"] | true)) {
    if (d["paused"] | false) text(M, H - M, pauseLine(time(nullptr)).c_str(), F_R14);  // pause rapide
    else if (!d["night"].isNull()) drawNight(d["night"]);                                              // mode nuit doux
    else text(M, H - M, "OptiGo · en veille", F_R14);                                     // heures calmes
  } else if (d["widgets"].size() > 0) {
    if (!d["trip"].isNull()) drawTrip(d);                                  // 10.0 : « En route » (trajet lancé par « Partir »)
    else if (interBegin(), gBoard == 3) drawGare(d);                                      // grande gare : trains au départ
    else if (gBoard == 1 && !(d["custom_layout"] | false)) drawBoard(d);   // tableau des départs
    else if (gBoard == 2 && !(d["custom_layout"] | false)) drawLondon(d);  // matrice londonienne (fond noir ou blanc)
    else if (gBoard == 4 && !(d["custom_layout"] | false)) drawQuai(d);      // 10.0 : thèmes
    else if (gBoard == 5 && !(d["custom_layout"] | false)) drawMagazine(d);
    else drawWidgets(d);
    interEnd();
  } else {
    drawMessage("OptiGo", "Rien à afficher : activez au moins une information dans l'app.");
  }
  drawBatteryCorner();
}

// ------------------------------------------------------------------ appairage par QR code, absence
// QR code « QUAIDHEURE:ABC123 » : dans l'appli, Réglages › Famille › Scanner l'écran.
void drawQr(const char* txt, int x, int y, int scale) {
  QrCode q;
  if (!qrEncode(txt, q)) return;
  display.fillRect(x - 4 * scale, y - 4 * scale, (QrCode::N + 8) * scale, (QrCode::N + 8) * scale, GxEPD_WHITE);  // marge blanche
  for (int r = 0; r < QrCode::N; r++)
    for (int c = 0; c < QrCode::N; c++)
      if (q.m[r][c]) display.fillRect(x + c * scale, y + r * scale, scale, scale, GxEPD_BLACK);
}

void drawPairing() {
  setColors(false);
  display.fillScreen(PAPER);
  String payload = String("QUAIDHEURE:") + PAIRING_CODE;
  drawQr(payload.c_str(), 96, 103, 11);               // 275 px, à gauche
  text(460, 170, "OptiGo", F_B24);
  text(460, 214, "Scannez avec l'appli", F_R18);
  text(460, 244, "Réglages > Famille", F_R18);
  text(460, 318, PAIRING_CODE, u8g2_font_logisoso42_tf);
}

void drawAway() {
  centerText(W / 2, 226, "Bon voyage", F_B24);
  centerText(W / 2, 270, String(gAwayText), F_R18);
}

// ------------------------------------------------------------------ réseau
void showMessage(const char* title, const char* sub, bool full);
bool portalShown = false;

bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);

  if (WiFi.SSID().length() > 0) {
    // Un Wi-Fi est déjà enregistré : on s'y reconnecte sans ouvrir le portail
    // (un portail bloquerait l'écran, l'horloge et le réveil pendant 5 minutes).
    WiFi.begin();
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
      if (alarmShouldRing()) return false;  // la sonnerie passe avant le Wi-Fi
      delay(250);
    }
    return WiFi.status() == WL_CONNECTED;
  }

  // Aucun Wi-Fi enregistré (première utilisation ou bouton BOOT maintenu au démarrage) : portail « OptiGo »
  WiFiManager wm;
  WiFiManagerParameter codeParam("code", "Code d'appairage (dans l'app OptiGo > Réglages)", PAIRING_CODE, 6);
  wm.addParameter(&codeParam);
  wm.setTitle("OptiGo");
  wm.setConfigPortalTimeout(300);  // 5 min puis nouvel essai
  wm.setAPCallback([](WiFiManager*) {
    showMessage("Configurer le Wi-Fi",
                "Sur votre téléphone, rejoignez le réseau « OptiGo », puis choisissez votre Wi-Fi.", true);
  });
  auto saveCode = [&codeParam]() {
    String c = String(codeParam.getValue());
    c.trim();
    c.toUpperCase();
    if (c.length() == 6) {
      c.toCharArray(PAIRING_CODE, sizeof(PAIRING_CODE));
      prefs.putString("code", c);
    }
  };
  wm.setSaveParamsCallback(saveCode);
  wm.setSaveConfigCallback(saveCode);
  return wm.autoConnect(SETUP_AP_NAME);
}

// ------------------------------------------------------------------ une seule requête par cycle
// POST /device/{code}/sync : envoie l'état (batterie, Wi-Fi, écran choisi avec le bouton) et reçoit de quoi dessiner.
// Remplace les 3 requêtes d'avant (status, mode, display) : moins de temps en Wi-Fi, donc moins de batterie.
int syncServer(JsonDocument& doc) {
  WiFiClientSecure client;
  client.setInsecure();  // simplification : pas de vérification du certificat
  HTTPClient http;
  String url = API_BASE + "/device/" + PAIRING_CODE + "/sync";
  if (!http.begin(client, url)) return -1;
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");
  String body = "{\"wifi_ok\":true";
  int pct = batteryLevel();
  if (pct >= 0) body += String(",\"battery_level\":") + pct;
  if (gModePending)
    body += String(",\"display_mode\":\"") + modeName(gMode) +
            "\",\"clock_style\":\"" + styleName(gStyle) + "\"";
  if (gProfilePending) body += ",\"toggle_profile\":true";
  body += String(",\"firmware\":") + FW_VERSION;
  body += "}";
  int code = http.POST(body);
  if (code == 200 && deserializeJson(doc, http.getString())) code = -2;
  http.end();
  return code;
}

// 10.0 (V10, point A) : changer de serveur à distance. Le serveur donne une nouvelle adresse (« api ») ; l'objet la
// teste (/status doit répondre) avant de la garder. L'ancienne reste en secours tant que la nouvelle n'a jamais répondu
// à une synchro : après 10 échecs de suite, retour à l'ancienne (logic.h, apiShouldRevert).
#ifdef HOST_HARNESS
bool apiAnswers(const String&) { return false; }
#else
bool apiAnswers(const String& base) {
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (!http.begin(client, base + "/status")) return false;
  http.setTimeout(8000);
  int code = http.GET();
  http.end();
  return code == 200;
}
#endif

void maybeSwitchApi(JsonDocument& d) {
  const char* nu = d["api"] | "";
  if (!apiCandidate(nu, API_BASE.c_str())) return;
  if (!apiAnswers(String(nu))) return;  // le nouveau serveur ne répond pas : on garde l'adresse actuelle
  prefs.putString("api_prev", API_BASE);
  prefs.putString("api", nu);
  prefs.putString("api_def", DEFAULT_API_BASE);  // le programme en place : son adresse ne doit plus écraser celle-ci
  prefs.putBool("api_ok", false);
  API_BASE = nu;
  gApiFails = 0;
  Serial.printf("Nouveau serveur : %s\n", nu);
}

void noteSyncResult(bool wifi, int code) {
  if (!wifi || code == 404) return;  // sans Wi-Fi, ou code inconnu : ce n'est pas une question d'adresse
  if (code == 200) {
    gApiFails = 0;
    if (!prefs.getBool("api_ok", true)) {  // la nouvelle adresse a répondu : l'ancienne n'est plus utile
      prefs.putBool("api_ok", true);
      prefs.remove("api_prev");
    }
    return;
  }
  gApiFails++;
  String prev = prefs.getString("api_prev", "");
  if (apiShouldRevert(gApiFails, prev.length() > 0, prefs.getBool("api_ok", true))) {
    Serial.printf("Retour à l'ancien serveur : %s\n", prev.c_str());
    prefs.putString("api", prev);
    prefs.remove("api_prev");
    prefs.putBool("api_ok", true);
    API_BASE = prev;
    gApiFails = 0;
  }
}

// 10.0 : décalage horaire gardé dans la carte (survit à une coupure de courant), écrit seulement quand il change
void rememberOffset(int off, bool eu) {
  time_t now = time(nullptr);
  if (!timeIsValid(now)) return;
  if (off == gSyncOffset && eu == gEuDst && timeIsValid(gOffsetAt)) return;
  gSyncOffset = off;
  gEuDst = eu;
  gOffsetAt = now;
  prefs.putInt("utc_o", off);
  prefs.putBool("utc_eu", eu);
  prefs.putLong64("utc_t", (int64_t)now);
}
void loadOffset() {
  if (!prefs.isKey("utc_o")) return;
  gSyncOffset = prefs.getInt("utc_o", gSyncOffset);
  gEuDst = prefs.getBool("utc_eu", false);
  gOffsetAt = (time_t)prefs.getLong64("utc_t", 0);
  gUtcOffset = gSyncOffset;
}
// Décalage du moment : celui du serveur, corrigé si l'heure d'été a changé depuis (objet resté sans Wi-Fi)
void refreshOffset() {
  time_t now = time(nullptr);
  if (timeIsValid(now) && timeIsValid(gOffsetAt)) gUtcOffset = offsetNow(now, gSyncOffset, gOffsetAt, gEuDst);
}
// 10.0 : après une coupure de courant, l'heure ne venait que du serveur. S'il ne répond pas (il dort, ou il est en
// panne), l'objet n'avait pas d'heure, donc pas de réveil. On la demande à Internet (NTP), en UTC : le décalage est
// celui gardé dans la carte.
void ntpFallback() {
  if (timeIsValid(time(nullptr)) || WiFi.status() != WL_CONNECTED) return;
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  uint32_t t0 = millis();
  while (!timeIsValid(time(nullptr)) && millis() - t0 < 5000) delay(100);
  refreshOffset();
}

// Reprend ce que dit le serveur : heure, réveil, écran choisi, pause, batterie, météo
void applyServerState(JsonDocument& d) {
  JsonObject clk = d["clock"];
  if (!clk.isNull()) {
    gUtcOffset = clk["utc_offset"] | gUtcOffset;
    time_t srv = (time_t)(clk["epoch"] | 0L);
    time_t now = time(nullptr);
    if (srv > 0 && (!timeIsValid(now) || labs((long)(now - srv)) > 2)) setSystemTime(srv);  // l'heure vient du serveur : pas besoin de NTP
    gLastSync = time(nullptr);
    rememberOffset(gUtcOffset, strcmp(clk["dst"] | "", "eu") == 0);
  }

  if (!d["alarms"].isNull()) applyAlarms(d["alarms"].as<JsonArray>(), d["disruption"] | "");
  else if (!d["alarm"].isNull()) {  // serveur plus ancien : un seul réveil
    AlarmCfg one = parseAlarm(d["alarm"]);
    setAlarms(&one, 1, "");
  }

  JsonObject msg = d["message"];  // message envoyé depuis le téléphone
  if (!msg.isNull() && (msg["minutes_left"] | 0) > 0) {
    strlcpy(gMsg, msg["text"] | "", sizeof(gMsg));
    gMsgUntil = time(nullptr) + (time_t)(msg["minutes_left"] | 0) * 60;
  } else {
    gMsg[0] = 0;
    gMsgUntil = 0;
  }
  JsonObject mus = d["music"];  // musique du téléphone : un bandeau le temps choisi dans l'appli
  if (!mus.isNull() && (long)(mus["until"] | 0L) > (long)time(nullptr)) {
    strlcpy(gMusic, mus["text"] | "", sizeof(gMusic));
    gMusicUntil = (time_t)(mus["until"] | 0L);
  } else {
    gMusic[0] = 0;
    gMusicUntil = 0;
  }
  gNextSwitch = (time_t)(d["next_switch"] | 0L);
  // V14 : le prochain métro sur l'horloge (« 22:54 »… → minutes depuis minuit) et les rendez-vous du jour (La frise)
  {
    JsonObject nm = d["next_metro"];
    gMetroN = 0;
    gMetroCode[0] = 0;
    if (!nm.isNull()) {
      strlcpy(gMetroCode, nm["code"] | "", sizeof(gMetroCode));
      for (JsonVariant t : nm["times"].as<JsonArray>()) {
        if (gMetroN >= 6) break;
        int h = 0, mi = 0;
        if (sscanf(t | "", "%d:%d", &h, &mi) == 2) gMetroMin[gMetroN++] = (uint16_t)(h * 60 + mi);
      }
    }
    strlcpy(gStationName, d["station_name"] | "", sizeof(gStationName));
    strlcpy(gFete, d["fete"] | "", sizeof(gFete));
    JsonArray ev = d["day_events"];
    gEvN = 0;
    for (JsonVariant e : ev) {
      if (gEvN >= 5) break;
      gEvMin[gEvN] = (uint16_t)(e["m"] | 0);
      strlcpy(gEvTxt[gEvN], e["t"] | "", sizeof(gEvTxt[0]));
      gEvN++;
    }
  }

  gScreenOn = d["screen_on"] | true;
  JsonObject co = d["clock_options"];
  if (!co.isNull()) {
    gClockOpts.dark = co["dark"] | false;
    gClockOpts.date = co["show_date"] | true;
    gClockOpts.weather = co["show_weather"] | false;
    gClockOpts.alarm = co["show_alarm"] | true;
    const char* tk = co["ticks"] | "hours";
    gClockOpts.ticks = tk[0] == 'h' ? 1 : (tk[0] == 'n' ? 2 : 0);
    gClockOpts.thin = strcmp(co["digits"] | "segments", "thin") == 0;
    const char* nu = co["numerals"] | "none";
    gClockOpts.numerals = nu[0] == 'q' ? 1 : (nu[0] == 'a' ? 2 : 0);
    gClockOpts.zero = co["leading_zero"] | true;
    gClockOpts.sun = co["show_sun"] | false;
    gClockOpts.moon = co["show_moon"] | true;
    gClockOpts.metro = co["show_metro"] | false;  // V14
    gClockOpts.tempF = strcmp(co["temp_unit"] | "c", "f") == 0;
    gClockOpts.wordsEn = strcmp(co["words_lang"] | "fr", "en") == 0;
    gClockOpts.daysEn = strcmp(co["days_lang"] | "fr", "en") == 0;
    gClockOpts.station1900 = co["station_1900"] | false;
    gClockOpts.msg1900 = co["msg_1900"] | true;
    JsonArray mine = co["mine"];  // V13 : « Mes cadrans »
    gMineN = 0;
    for (JsonVariant v : mine) {
      if (gMineN >= MINE_MAX) break;
      const char* nm = v | "";
      if (nm[0]) gMine[gMineN++] = styleFromName(nm);
    }
    JsonObject faces = co["faces"];  // 10.0 : épaisseur, séparateur, fond noir et date de chaque cadran
    for (int k = 0; k < STYLE_ALL; k++) {
      JsonObject f = faces[styleName(k)];
      gFaceOpt[k][0] = faceWeightCode(f["weight"] | "");
      gFaceOpt[k][1] = faceSepCode(f["sep"] | "");
      gFaceOpt[k][2] = f["dark"].isNull() ? 0 : (f["dark"].as<bool>() ? 2 : 1);
      gFaceOpt[k][3] = f["show_date"].isNull() ? 0 : (f["show_date"].as<bool>() ? 2 : 1);
      gFaceOpt[k][4] = faceAltCode(f["bg"] | "", f["bulbs"] | "");  // V13 : plaque sur fond uni, indicateur à une ampoule
      gFaceOpt[k][5] = f["date_long"].isNull() ? 0 : (f["date_long"].as<bool>() ? 2 : 1);  // V14
      JsonArray x = f["x"];
      for (int i = 0; i < 5; i++) gFaceX[k][i] = (uint8_t)((i < (int)x.size() ? (int)(x[i] | 0) : 0) & 3);
    }
  }
  int live = d["live"] | 0;  // l'appli est ouverte : on revient vite voir le serveur (au plus 5 min)
  gLiveUntil = live > 0 ? time(nullptr) + (time_t)(live > 300 ? 300 : live) : 0;
  int left = d["pause_minutes_left"] | 0;
  gPausedUntil = (d["paused"] | false) && left > 0 ? time(nullptr) + (time_t)left * 60 : 0;
  gBatSetting = batterySettingFromName(d["battery"]["display"] | "always");  // réglage choisi dans l'app
  JsonObject scr = d["screen"];  // coins arrondis, fréquence de mise à jour
  if (!scr.isNull()) {
    int c = scr["corners"] | 24;
    gCorner = (uint8_t)(c < 0 ? 0 : (c > 60 ? 60 : c));
    int rs = scr["refresh"] | 60;
    gRefreshSec = (uint16_t)(rs < 60 ? 60 : (rs > 600 ? 600 : rs));
    int cl = scr["clean"] | 60;
    gCleanMin = (uint16_t)(cl < 15 ? 15 : (cl > 240 ? 240 : cl));
    long ca = scr["clean_at"] | 0L;  // V11 suite : « Rafraîchir » dans l'appli → tout l'écran redessiné une fois
    if (ca > gCleanReq) { if (gCleanReq != 0) gForceFull = true; gCleanReq = ca; }
  }
  if (!scr.isNull()) {
    uint8_t f = fontFromName(scr["font"] | "helvetica");
    uint8_t step = (uint8_t)textStepFrom(scr["text_step"] | 0, strcmp(scr["size"] | "normal", "grand") == 0);
    if (f != gFont || step != gTextStep) { gFont = f; gTextStep = step; setScreenFont(f, step); }
    gBigText = gTextStep >= 4;
    gBoldDigits = scr["bold_digits"] | false;
    const char* cs = scr["cards"] | "discret";
    gCardsMode = !strcmp(cs, "noir") ? 1 : !strcmp(cs, "cadre") ? 2 : !strcmp(cs, "pointille") ? 3 : !strcmp(cs, "relief") ? 4
               : !strcmp(cs, "etiquette") ? 5 : !strcmp(cs, "aere") ? 6 : !strcmp(cs, "filets") ? 7 : 0;
    gCardsBlack = gCardsMode == 1;
    gCardsFrame = gCardsMode >= 2 && gCardsMode <= 4;  // cadres, pointillés et relief : un cadre autour de chaque case
    gLightSensor = scr["light_sensor"] | false;
  }
  JsonObject pic = d["picture"];  // photo de la semaine ou dessin du téléphone
  if (pic.isNull()) {
    gPicKind = 0;
    gPicPause = false;
    gPicClock = false;
  } else {
    gPicKind = strcmp(pic["kind"] | "photo", "drawing") == 0 ? 2 : 1;
    gPicPause = pic["pause"] | false;
    gPicClock = pic["clock"] | false;
    gPicVer = pic["v"] | 0L;
    strlcpy(gPicPath, pic["path"] | "", sizeof(gPicPath));
  }
  gFireflies = d["fireflies"] | 0;
  gSnow = d["snow"] | false;
  const char* ts = d["transport_style"] | "epure";
  // 10.0 : thèmes Quai (4), Magazine (5). V10 : Minimal et Gros texte retirés ; reçus d'un ancien serveur → Quai
  gBoard = !strcmp(ts, "tableau") ? 1 : !strcmp(ts, "londres") ? 2 : !strcmp(ts, "gare") ? 3 : !strcmp(ts, "quai") ? 4
         : !strcmp(ts, "magazine") ? 5 : (!strcmp(ts, "minimal") || !strcmp(ts, "gros")) ? 4 : 0;
  const char* bs = d["battery"]["style"] | "barres";
  gBatStyle = bs[0] == 'j' ? 1 : (bs[0] == 'c' ? 2 : (bs[0] == 'a' ? 3 : 0));
  gBatPercent = d["battery"]["percent"] | false;
  JsonObject snd = d["sound"];
  if (!snd.isNull()) {
    uint8_t tone = toneFromName(snd["ringtone"] | "bips");
    int vol = snd["volume"] | 5;
    if (tone != gTone || vol != gVolume) {  // gardés dans la carte : le réveil sonne pareil sans Wi-Fi
      gTone = tone;
      gVolume = (uint8_t)(vol < 1 ? 1 : (vol > 5 ? 5 : vol));
      prefs.putUChar("tone", gTone);
      prefs.putUChar("vol", gVolume);
    }
    gSndVer = snd["file_v"] | 0L;
    strlcpy(gSndPath, snd["file"] | "", sizeof(gSndPath));
    gButtonBeep = snd["button_beep"] | false;
    gChime = snd["hourly_chime"] | false;
    gChimeStart = hhmmToMin(snd["chime_start"] | "08:00");
    gChimeEnd = hhmmToMin(snd["chime_end"] | "21:00");
  }
  long test = d["sound_test"] | 0L;
  if (test > 0 && test != gLastSoundTest) {  // « Écouter sur l'objet » : une seule fois
    gLastSoundTest = test;
    playTone(gTone, 6000, false);
  }
  gModePending = false;
  gProfilePending = false;
  strlcpy(gBand, d["day_band"] | "", sizeof(gBand));
  JsonObject aw = d["away"];
  gAwayUntil = aw.isNull() ? 0 : (time_t)(aw["until"] | 0L);
  strlcpy(gAwayText, aw.isNull() ? "" : (aw["text"] | ""), sizeof(gAwayText));
  if (!d["qr"].isNull()) { if (gQrUntil < time(nullptr)) gQrUntil = time(nullptr) + 180; }
  JsonObject sun = d["sun"];
  gSunValid = !sun.isNull();
  if (gSunValid) { strlcpy(gSunRise, sun["rise"] | "", sizeof(gSunRise)); strlcpy(gSunSet, sun["set"] | "", sizeof(gSunSet)); }
  gMoon = d["moon"].isNull() ? -1 : (int8_t)(d["moon"]["index"] | -1);
  JsonObject up = d["update"];
  gUpdatePath = up.isNull() ? String("") : String((const char*)(up["path"] | ""));

  JsonObject wx = d["weather"];  // envoyée avec l'horloge + réveil
  if (!wx.isNull() && !wx["day"].isNull()) {
    gWxValid = true;
    gWxMin = wx["day"]["min"] | 0;
    gWxMax = wx["day"]["max"] | 0;
    gWxNow = wx["temperature"] | gWxMin;
    strlcpy(gWxIcon, wx["day"]["icon"] | "sun", sizeof(gWxIcon));
    strlcpy(gRainHour, wx["rain_hour"] | "", sizeof(gRainHour));  // V14 (Chevet)
  }

  // Écran : la réponse tient déjà compte d'un changement fait avec le bouton (envoyé dans la requête)
  uint8_t m = modeFromName(d["display_mode"] | "transport");
  gHomeOn = d["home_on"] | false;
  uint8_t st = styleFromName(d["clock_style"] | "digital");
  if (m != gMode || (m == MODE_CLOCK && st != gStyle)) {
    gForceFull = true;
    lastSignature = "";
  }
  gMode = m;
  gStyle = st;
}

// ------------------------------------------------------------------ cycle
// Coins arrondis : les quatre coins sont noircis, comme le bord d'un écran de téléphone
void drawCorners() {
  int r = gCorner;
  if (r <= 0) return;
  for (int dy = 0; dy < r; dy++) {
    float yy = r - dy - 0.5f;
    int inside = (int)(r - sqrtf((float)r * r - yy * yy) + 0.5f);  // largeur hors de l'arc sur cette ligne
    if (inside <= 0) continue;
    display.fillRect(0, dy, inside, 1, GxEPD_BLACK);
    display.fillRect(W - inside, dy, inside, 1, GxEPD_BLACK);
    display.fillRect(0, H - 1 - dy, inside, 1, GxEPD_BLACK);
    display.fillRect(W - inside, H - 1 - dy, inside, 1, GxEPD_BLACK);
  }
}

// 10.0 (easter egg) : le jour de la première neige de l'hiver (le serveur le sait), un liseré de neige en haut de
// l'écran, toute la journée : des bosses irrégulières, blanches sur fond noir, ourlées de noir sur fond blanc.
void drawSnowEdge() {
  bool dark = PAPER == GxEPD_BLACK;
  for (int x = -8, i = 0; x < W + 22; x += 22, i++) {
    int rr = 10 + (i * 7) % 5;
    if (dark) display.fillCircle(x, -2, rr, INK);
    else {
      display.fillCircle(x, -2, rr, PAPER);
      display.drawCircle(x, -2, rr, INK);
    }
  }
}

void render(bool full, void (*draw)(JsonDocument&), JsonDocument& doc) {
  if (full) display.setFullWindow();
  else display.setPartialWindow(0, 0, W, H);
  display.firstPage();
  do {
    draw(doc);
    if (gSnow) drawSnowEdge();
    drawCorners();
  } while (display.nextPage());
  display.powerOff();
}

JsonDocument msgDoc;
void drawMsgDoc(JsonDocument& d) { setColors(false); drawMessage(d["t"], d["s"]); drawBatteryCorner(); }

void showMessage(const char* title, const char* sub, bool full) {
  String sig = String(title) + sub;
  if (sig == lastSignature) return;
  lastSignature = sig;
  msgDoc.clear();
  msgDoc["t"] = title;
  msgDoc["s"] = sub;
  render(full, drawMsgDoc, msgDoc);
}

// Empreinte de ce qui est réellement dessiné : on ignore l'heure exacte du serveur, le compte à rebours du réveil…
// (sinon l'écran serait redessiné à chaque requête même quand rien n'a changé)
String transportSignature(JsonDocument& d) {
  String sig, part;
  const char* keys[] = {"state", "screen_on", "paused", "night", "widgets", "alert_banner", "dark", "transport_style", "screen", "gare", "london_light",
                        "info_bar", "trip", "fireflies", "snow"};  // 10.0 : « trip » (« En route »), « fireflies » (Lucioles), « snow »
  for (const char* k : keys) {
    part = "";
    serializeJson(d[k], part);
    sig += part;
    sig += '|';
  }
  int lv = batteryLevel();
  sig += batteryShown(gBatSetting, lv) ? batteryBars(lv) : -1;
  sig += String("|") + gBatStyle + gBatPercent + (gBatStyle == 0 && !gBatPercent ? String("") : String(lv));  // formes au pourcentage près
  sig += String("|") + gCorner;
  sig += messageActive(time(nullptr)) ? gMsg : "";
  sig += musicActive(time(nullptr)) ? gMusic : "";
  sig += String("|c") + gCardsMode;
  sig += String("|") + gBand + "|" + (gAwayUntil > time(nullptr)) + (gQrUntil > time(nullptr));
  sig += String("|") + roomDark() + gBigText + gTextStep + gBoldDigits;
  sig += String("|i") + barState(d);  // 10.0 : barre d'info (l'info montrée change toutes les 5 min au plus)
  return sig;
}

// ------------------------------------------------------------------ mise à jour du programme sans câble
// Demandée dans l'appli (Réglages › Objet › Mettre à jour) : l'objet télécharge le programme compilé par GitHub.
#ifdef HOST_HARNESS
bool g_ota_called = false;
void runUpdate() { g_ota_called = true; gUpdatePath = ""; }
#else
void runUpdate() {
  showMessage("Mise à jour…", "Ne débranchez pas l'objet : il redémarre tout seul.", true);
  WiFiClientSecure client;
  client.setInsecure();
  httpUpdate.rebootOnUpdate(true);
  t_httpUpdate_return r = httpUpdate.update(client, API_BASE + gUpdatePath);
  gUpdatePath = "";
  if (r != HTTP_UPDATE_OK) showMessage("Mise à jour impossible", "Nouvel essai à la prochaine demande.", true);
}
#endif

// Sur batterie (veille profonde), la mémoire vive s'efface : la dernière réponse est gardée dans la carte.
// Une écriture par synchro (toutes les 1 à 5 min), lue à chaque réveil pour recompter les minutes sans Wi-Fi.
void saveLastDoc() {
#ifndef HOST_HARNESS
  if (!USE_DEEP_SLEEP || !LittleFS.begin(true)) return;
  File f = LittleFS.open("/last.json", "w");
  if (f) { serializeJson(gLastDoc, f); f.close(); }
#endif
}

void loadLastDoc() {
#ifndef HOST_HARNESS
  if (!USE_DEEP_SLEEP || !LittleFS.begin(true) || !LittleFS.exists("/last.json")) return;
  File f = LittleFS.open("/last.json", "r");
  if (f && !deserializeJson(gLastDoc, f)) gHaveDoc = true;
  if (f) f.close();
#endif
}

// ------------------------------------------------------------------ photo de la semaine, dessin du téléphone
// Image 1 bit de 800 × 480 (48 000 octets) préparée par le serveur, gardée dans la carte (/pic.bin) :
// téléchargée une seule fois par version, elle reste à l'écran sans consommer (l'encre garde l'image).
const size_t PIC_BYTES = (size_t)W * H / 8;
uint8_t* gPicBuf = nullptr;
#ifdef HOST_HARNESS
extern std::vector<uint8_t> g_test_pic;
bool pictureCached() { return g_test_pic.size() == PIC_BYTES; }
bool downloadPicture() { return pictureCached(); }
bool loadPicture() {
  if (!pictureCached()) return false;
  gPicBuf = (uint8_t*)malloc(PIC_BYTES);
  if (gPicBuf) memcpy(gPicBuf, g_test_pic.data(), PIC_BYTES);
  return gPicBuf != nullptr;
}
#else
bool soundCached() {
  return gSndPath[0] && LittleFS.begin(true) && LittleFS.exists("/snd.bin") && prefs.getLong("sndv", 0) == gSndVer;
}
// Son de réveil (au plus 12 s, 96 000 octets) : téléchargé une fois par version
bool downloadSound() {
  if (soundCached()) return true;
  if (!gSndPath[0] || !LittleFS.begin(true)) return false;
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (!http.begin(client, API_BASE + gSndPath)) return false;
  http.setTimeout(15000);
  bool ok = false;
  int len = 0;
  if (http.GET() == 200 && (len = http.getSize()) > 0 && len <= 96000) {
    File f = LittleFS.open("/snd.tmp", "w");
    WiFiClient* st = http.getStreamPtr();
    uint8_t buf[512];
    int got = 0;
    uint32_t t0 = millis();
    while (f && got < len && millis() - t0 < 30000) {
      size_t n = st->available();
      if (!n) { if (!http.connected()) break; delay(2); continue; }
      int r = st->readBytes(buf, n < sizeof(buf) ? n : sizeof(buf));
      if (r <= 0) break;
      f.write(buf, r);
      got += r;
    }
    if (f) f.close();
    ok = got == len;
    if (ok) {
      LittleFS.remove("/snd.bin");
      LittleFS.rename("/snd.tmp", "/snd.bin");
      prefs.putLong("sndv", gSndVer);
    }
  }
  http.end();
  return ok;
}
bool pictureCached() {
  return LittleFS.begin(true) && LittleFS.exists("/pic.bin") && prefs.getLong("picv", 0) == gPicVer && prefs.getUChar("pick", 0) == gPicKind;
}
bool downloadPicture() {
  if (pictureCached()) return true;
  if (!gPicPath[0] || !LittleFS.begin(true)) return false;
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (!http.begin(client, API_BASE + gPicPath)) return false;
  http.setTimeout(15000);
  bool ok = false;
  if (http.GET() == 200) {
    File f = LittleFS.open("/pic.tmp", "w");
    WiFiClient* st = http.getStreamPtr();
    uint8_t buf[512];
    size_t got = 0;
    uint32_t t0 = millis();
    while (f && got < PIC_BYTES && millis() - t0 < 20000) {
      size_t n = st->available();
      if (!n) { if (!http.connected()) break; delay(2); continue; }
      int r = st->readBytes(buf, n < sizeof(buf) ? n : sizeof(buf));
      if (r <= 0) break;
      f.write(buf, r);
      got += r;
    }
    if (f) f.close();
    ok = got == PIC_BYTES;
    if (ok) {
      LittleFS.remove("/pic.bin");
      LittleFS.rename("/pic.tmp", "/pic.bin");
      prefs.putLong("picv", gPicVer);
      prefs.putUChar("pick", gPicKind);
    }
  }
  http.end();
  return ok;
}
bool loadPicture() {
  if (!pictureCached()) return false;
  File f = LittleFS.open("/pic.bin", "r");
  if (!f) return false;
  gPicBuf = (uint8_t*)malloc(PIC_BYTES);
  bool ok = gPicBuf && f.read(gPicBuf, PIC_BYTES) == PIC_BYTES;
  f.close();
  if (!ok && gPicBuf) { free(gPicBuf); gPicBuf = nullptr; }
  return ok;
}
#endif

// L'heure dans le coin bas droit, sur une étiquette blanche (« Le grain de l'encre »)
void drawPictureClock() {
  time_t now = time(nullptr);
  if (!gPicClock || !timeIsValid(now)) return;
  struct tm lt;
  localtime_r(&now, &lt);
  char hm[8];
  snprintf(hm, sizeof(hm), "%d:%02d", lt.tm_hour, lt.tm_min);
  int tw = textWidth(hm, F_B24);
  int bw = tw + 28, bh = 44, bx = W - 16 - bw, by = H - 16 - bh;
  display.fillRoundRect(bx, by, bw, bh, 10, GxEPD_WHITE);
  display.drawRoundRect(bx, by, bw, bh, 10, GxEPD_BLACK);
  text(bx + 14, by + 33, hm, F_B24);
}

void drawPictureDoc(JsonDocument&) {
  setColors(false);
  display.fillScreen(GxEPD_WHITE);
  if (gPicBuf) display.drawBitmap(0, 0, gPicBuf, W, H, GxEPD_BLACK);
  drawPictureClock();
}

// Montre l'image si elle est demandée et prête ; false : on dessine l'écran habituel
bool showPicture(bool full) {
  time_t now = time(nullptr);
  if (!gPicKind || (gPausedUntil > now && !gPicPause) || gAwayUntil > now || gQrUntil > now) return false;
  String sig = String("pic|") + gPicKind + "|" + gPicVer + "|" + gCorner;
  if (gPicClock) sig += String("|") + (long)(now / 60);  // l'heure dans un coin : redessinée chaque minute
  if (sig == lastSignature && !full) return true;
  if (!loadPicture()) return false;
  lastSignature = sig;
  render(full, drawPictureDoc, gLastDoc);
  free(gPicBuf);
  gPicBuf = nullptr;
  return true;
}

// Minutes recalculées sur la dernière réponse du serveur (heures de passage + temps de marche)
void refreshEntry(JsonObject e, time_t now) {
  JsonArray ep = e["epochs"];
  if (ep.isNull() || ep.size() == 0) return;
  long t[10];
  int n = 0;
  for (JsonVariant v : ep) { if (n < 10) t[n++] = (long)(v | 0L); }
  int minutes = 0, leave = -1;
  int idx = localDeparture(t, n, (long)now, e["walk"] | 0, e["use_walk"] | false, &minutes, &leave);
  if (idx < 0) { e["state"] = "no_service"; e["minutes"] = nullptr; return; }
  char buf[8];
  struct tm lt;
  localTm((time_t)t[idx], gUtcOffset, &lt);
  snprintf(buf, sizeof(buf), "%d:%02d", lt.tm_hour, lt.tm_min);
  e["minutes"] = minutes;
  e["time"] = String(buf);
  if (leave >= 0 && !e["leave"].isNull()) e["leave"] = leave;
  // passage lointain (≥ 100 min) : l'écran montre l'heure, et « Partir à … » plutôt que « Partir dans 724 min »
  if (minutes >= 100 && (e["use_walk"] | false)) {
    localTm((time_t)(t[idx] - (long)(e["walk"] | 0) * 60L), gUtcOffset, &lt);
    snprintf(buf, sizeof(buf), "%d:%02d", lt.tm_hour, lt.tm_min);
    e["leave_at"] = String(buf);
  } else e.remove("leave_at");
  int keep = e["following"].size();  // même nombre de passages suivants qu'envoyé par le serveur
  if (keep > 0) {
    JsonArray f = e["following"].to<JsonArray>();
    for (int k = idx + 1; k < n && k <= idx + keep; k++) {
      localTm((time_t)t[k], gUtcOffset, &lt);
      snprintf(buf, sizeof(buf), "%d:%02d", lt.tm_hour, lt.tm_min);
      f.add(String(buf));
    }
  }
}

void refreshDepartures(JsonDocument& d, time_t now) {
  for (JsonVariant w : d["widgets"].as<JsonArray>()) {
    String type = w["type"] | "";
    if (type == "transit") for (JsonVariant e : w["data"]["entries"].as<JsonArray>()) refreshEntry(e, now);
    else if (type == "next") refreshEntry(w["data"], now);
  }
}

// Sans réseau : l'horloge continue avec l'heure interne ; sinon un message
void offlineFallback(bool full, const char* title, const char* sub) {
  if (gMode == MODE_CLOCK && timeIsValid(time(nullptr))) {
    showClock(full || gForceFull);
    gForceFull = false;
    return;
  }
  showMessage(title, sub, full);
}

// ------------------------------------------------------------------ 10.0 : easter eggs de l'objet
// Le tableau à palettes (7 touchers sur la version dans l'appli) : le serveur envoie « easter » une minute, avec les
// prochains départs en lettres capitales ; chaque lettre sur sa palette, fendue au milieu, comme les anciens
// tableaux de gare.
void flapCells(int x, int y, const char* s, int n) {
  for (int i = 0; i < n; i++) {
    int cx = x + i * 40;
    display.fillRoundRect(cx, y, 36, 56, 5, INK);
    char ch[2] = {(s && i < (int)strlen(s)) ? s[i] : ' ', 0};
    if (ch[0] != ' ') {
      u8g2.setForegroundColor(PAPER);
      u8g2.setBackgroundColor(INK);
      u8g2.setFont(u8g2_font_helvB24_tf);
      u8g2.drawUTF8(cx + (36 - u8g2.getUTF8Width(ch)) / 2, y + 42, ch);
      u8g2.setForegroundColor(INK);
      u8g2.setBackgroundColor(PAPER);
    }
    display.drawFastHLine(cx, y + 28, 36, PAPER);  // la fente de la palette
  }
}
void drawFlapDoc(JsonDocument& d) {
  setColors(false);
  display.fillScreen(PAPER);
  text(24, 62, "DEPARTS", u8g2_font_helvB24_tf);
  text(W - 24, 62, "OPTIGO", F0_R18, true);
  int y = 92;
  for (JsonArray row : d["easter"]["rows"].as<JsonArray>()) {
    if (y > H - 70) break;
    flapCells(24, y, row[0] | "", 3);  // ligne (3), destination (13), minutes (2) : 752 px
    flapCells(24 + 3 * 40 + 16, y, row[1] | "", 13);
    flapCells(24 + 16 * 40 + 32, y, row[2] | "", 2);
    y += 76;
  }
}
bool flapNow(JsonDocument& d) { return strcmp(d["easter"]["kind"] | "", "flap") == 0; }
bool showFlap(bool full) {
  if (!gHaveDoc || !flapNow(gLastDoc)) return false;
  String part, sig = "flap|";
  serializeJson(gLastDoc["easter"], part);
  sig += part;
  if (sig == lastSignature && !full) return true;
  lastSignature = sig;
  render(true, drawFlapDoc, gLastDoc);
  return true;
}

// Le 31 décembre à 23:59 : « Bonne année dans … » et les secondes, une par une (rafraîchissement partiel), puis
// « Bonne année » et l'année, jusqu'à 00:01. Une minute éveillée par an.
int gNyCount = 0, gNyYear = 0;
void drawNewYear(JsonDocument&) {
  setColors(false);
  display.fillScreen(PAPER);
  const uint8_t* F = u8g2_font_logisoso92_tn;
  if (gNyCount > 0) {
    centerText(W / 2, 110, String("Bonne année dans"), F_R24);
    String n = String(gNyCount);
    drawText2x((W - 2 * textWidth(n.c_str(), F)) / 2, 330, n.c_str(), F);
  } else {
    centerText(W / 2, 200, String("Bonne année"), u8g2_font_logisoso58_tf);
    String y = String(gNyYear);
    drawText2x((W - 2 * textWidth(y.c_str(), F)) / 2, 420, y.c_str(), F);
    for (int i = 0; i < 5; i++) drawStar(110 + i * 145, 60 + (i % 2) * 30, 10 + (i % 3) * 4);
  }
}
bool newYearScreen(time_t now) {
  if (!timeIsValid(now)) return false;
  struct tm lt;
  localtime_r(&now, &lt);
  if (newYearFirst(lt.tm_mon, lt.tm_mday, lt.tm_hour, lt.tm_min)) {
    if (lastSignature == "newyear") return true;
    gNyCount = 0;
    gNyYear = lt.tm_year + 1900;
    lastSignature = "newyear";
    render(true, drawNewYear, msgDoc);
    return true;
  }
  if (!newYearMinute(lt.tm_mon, lt.tm_mday, lt.tm_hour, lt.tm_min)) return false;
  gNyYear = lt.tm_year + 1901;
#ifdef HOST_HARNESS
  gNyCount = 60 - lt.tm_sec;
  render(true, drawNewYear, msgDoc);
#else
  bool first = true;
  for (;;) {
    time_t t = time(nullptr);
    struct tm x;
    localtime_r(&t, &x);
    if (!newYearMinute(x.tm_mon, x.tm_mday, x.tm_hour, x.tm_min)) break;
    gNyCount = 60 - x.tm_sec;
    render(first, drawNewYear, msgDoc);
    first = false;
    while (time(nullptr) == t) delay(20);
  }
  gNyCount = 0;
  render(true, drawNewYear, msgDoc);
#endif
  lastSignature = "newyear";
  return true;
}

void updateOnce(bool full) {
  refreshOffset();  // 10.0 : heure d'été passée sans Wi-Fi
  time_t now = time(nullptr);
  if (newYearScreen(now)) return;  // 10.0 : le compte à rebours du Nouvel An
  // Horloges : on dessine tout de suite avec l'heure interne (réaction immédiate au bouton), le réseau vient après.
  if (gMode == MODE_CLOCK && timeIsValid(now) && !gPicKind && !(gHaveDoc && flapNow(gLastDoc))) {
    showClock(full || gForceFull);
    gForceFull = false;
    full = false;
  }
  // Le réseau seulement quand il le faut : les horloges toutes les CLOCK_SYNC_SECONDS, les transports selon le réglage
  // de l'appli (1, 2 ou 5 min). Entre deux, l'objet recompte lui-même les minutes à partir des heures de passage.
  bool transportDue = isBoard(gMode) && (!gHaveDoc || (now - gLastSync) >= (time_t)gRefreshSec - 5);
  bool liveDue = gLiveUntil > now && (now - gLastSync) >= LIVE_SECONDS - 3;  // appli ouverte : les réglages arrivent vite
  bool needNet = transportDue || liveDue || gModePending || gProfilePending || !timeIsValid(now) ||
                 (gMode == MODE_CLOCK && (now - gLastSync) > (time_t)CLOCK_SYNC_SECONDS) ||
                 (gNextSwitch > 0 && now >= gNextSwitch) ||           // « écran selon l'heure »
                 (gMsgUntil > 0 && now >= gMsgUntil);                 // fin du message
  bool stale = gHaveDoc && isBoard(gMode) && (now - gLastSync) < 20 * 60;  // réponse récente : utilisable sans réseau
  if (needNet) {
    int code = -1;
    bool wifi = connectWifi();
    if (wifi) code = syncServer(gLastDoc);
    noteSyncResult(wifi, code);  // 10.0 : retour à l'ancien serveur si le nouveau ne répond jamais
    if (code != 200) ntpFallback();  // 10.0 : serveur muet après une coupure de courant : l'heure d'Internet
    if (code == 404) {
      gHaveDoc = false;
      showMessage("Code inconnu", "Ouvrez l'app OptiGo pour vérifier le code d'appairage.", full);
      return;
    }
    if (code == 200) {
      gHaveDoc = true;
      applyServerState(gLastDoc);
      maybeSwitchApi(gLastDoc);  // 10.0 : nouvelle adresse du serveur, prise pour la prochaine synchro
      saveLastDoc();
      if (gPicKind) downloadPicture();         // nouvelle photo ou nouveau dessin : une seule fois par version
      if (gSndPath[0]) downloadSound();        // son de réveil envoyé du téléphone : une fois par version
      if (gUpdatePath.length()) runUpdate();  // mise à jour demandée dans l'appli
    } else if (!stale) {
      gHaveDoc = false;
      offlineFallback(full, code == -1 ? "Pas de Wi-Fi" : "Serveur injoignable", "Nouvel essai dans 1 min.");
      return;
    }
    // sans réseau mais avec une réponse récente : on continue avec elle (les minutes restent justes)
  }

  bool f = full || gForceFull;
  gForceFull = false;
  // passage du fond blanc au fond noir (ou l'inverse) : rafraîchissement complet, sinon l'encre garde des traces
  bool dk = gHaveDoc && ((gLastDoc["dark"] | false) || (isBoard(gMode) && gRoomDark));
  if (dk != gDarkDrawn) {
    f = true;
    gDarkDrawn = dk;
  }
  if (showDepart(f)) return;   // V13 (point 32) : le panneau de départ (et la maison) passe avant le reste
  if (showFlap(f)) return;     // 10.0 : le tableau à palettes, une minute
  if (showPicture(f)) return;  // photo de la semaine ou dessin : à la place de l'écran habituel
  if (gMode == MODE_CLOCK) {  // nouvelles infos (réveil, météo…) : redessiné seulement si quelque chose a changé
    showClock(f);
    return;
  }
  if (!gHaveDoc) return;
  refreshDepartures(gLastDoc, now);
  String sig = transportSignature(gLastDoc);
  if (sig == lastSignature && !f) return;  // rien n'a changé : on n'use pas l'écran
  lastSignature = sig;
  render(f, drawDisplay, gLastDoc);
}

// Secondes avant la prochaine mise à jour : les horloges se calent sur le début de chaque minute
uint32_t cycleSeconds() {
  time_t now = time(nullptr);
  uint32_t secs;
  if (timeIsValid(now)) secs = secondsToNextMinute(now) + 1;  // les minutes changent au début de chaque minute
  else secs = REFRESH_SECONDS;
  int lv = batteryLevel();
  if (isBoard(gMode) && lv >= 0 && lv < LOW_POWER_LEVEL && secs < LOW_POWER_REFRESH) secs = LOW_POWER_REFRESH;  // batterie faible
  if (gAwayUntil > now) secs = (uint32_t)(gAwayUntil - now < 3600 ? gAwayUntil - now + 1 : 3600);  // absence : rien à afficher
  if (gNextSwitch > now && (uint32_t)(gNextSwitch - now) < secs) secs = (uint32_t)(gNextSwitch - now) + 1;  // changement d'écran prévu
  if (gLiveUntil > now && secs > LIVE_SECONDS) secs = LIVE_SECONDS;  // appli ouverte : on revient dans 15 s
  return secs;
}

// Veille profonde jusqu'à la prochaine mise à jour, en restant éveillé si le réveil approche
void sleepCycle() {
  uint32_t secs = cycleSeconds();
  for (int guard = 0; guard < 3; guard++) {
    refreshOffset();
    time_t now = time(nullptr);
    // 10.0 : réveillé 10 s avant la sonnerie, l'objet passait d'abord par le Wi-Fi, le serveur et l'écran (souvent plus
    // de 10 s) : l'heure était passée, le prochain réveil devenait celui du lendemain, et il se rendormait sans sonner.
    int due = alarmShouldRing();
    if (due >= 0) {
      ringAlarm(due);
      continue;
    }
    long toRing = timeIsValid(now) ? secondsToNextRingAll(gAlarms, gAlarmCount, now, gUtcOffset, gSnoozeUntil) : -1;
    if (toRing >= 0 && toRing <= 12) {   // sonnerie imminente : on attend éveillé
      idleWait((uint32_t)toRing + 130);
      continue;
    }
    if (toRing > 12 && toRing <= (long)secs + 15) secs = (uint32_t)toRing - 10;  // réveil 10 s avant
    break;
  }
  if (gForceFull) updateOnce(true);  // bouton ou sonnerie : on redessine avant de dormir
  if (secs < 1) secs = 1;
  display.hibernate();
  WiFi.disconnect(true);
  esp_sleep_enable_timer_wakeup((uint64_t)secs * 1000000ULL);
  if (PIN_BUTTON >= 0 && rtc_gpio_is_valid_gpio((gpio_num_t)PIN_BUTTON)) {  // le bouton réveille la carte
    rtc_gpio_pullup_en((gpio_num_t)PIN_BUTTON);
    rtc_gpio_pulldown_dis((gpio_num_t)PIN_BUTTON);
    esp_sleep_enable_ext0_wakeup((gpio_num_t)PIN_BUTTON, 0);
  }
  esp_deep_sleep_start();
}

void setup() {
  Serial.begin(115200);
  prefs.begin("metro", false);
  gTone = prefs.getUChar("tone", gTone);   // sonnerie et volume gardés dans la carte
  gVolume = prefs.getUChar("vol", gVolume);
  setScreenFont(gFont, gTextStep);
  // code d'appairage : celui saisi dans le portail Wi-Fi, sinon celui écrit dans le programme (gardé pour les mises à jour)
  String saved = prefs.getString("code", "");
  if (DEFAULT_PAIRING_CODE[0] != '{' && saved != DEFAULT_PAIRING_CODE) {  // programme téléchargé pour ce code : il l'emporte
    saved = DEFAULT_PAIRING_CODE;
    prefs.putString("code", saved);
  }
  saved.toCharArray(PAIRING_CODE, sizeof(PAIRING_CODE));
  // programme téléchargé depuis l'appli : l'adresse y est écrite ; programme mis à jour à distance : on reprend celle gardée
  // 10.0 : sauf si le serveur a changé l'adresse depuis ce même programme (logic.h, bootApi)
  {
    String savedApi = prefs.getString("api", ""), defAtSwitch = prefs.getString("api_def", "");
    API_BASE = bootApi(DEFAULT_API_BASE, savedApi.c_str(), defAtSwitch.c_str());
    if (!API_BASE.length()) API_BASE = PUBLIC_API_BASE;  // 9/12 : premier démarrage après une installation par le navigateur
    if (savedApi != API_BASE) prefs.putString("api", API_BASE);
  }
  loadAlarms();
  loadOffset();  // 10.0 : décalage horaire gardé dans la carte (coupure de courant)

  if (PIN_BUTTON >= 0) pinMode(PIN_BUTTON, INPUT_PULLUP);
  buzzerBegin();
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT0) onButton(pressesAfterWake());  // réveillé par le bouton

  // Bouton BOOT maintenu 3 s au démarrage : efface le Wi-Fi enregistré
  pinMode(RESET_BUTTON_PIN, INPUT_PULLUP);
  uint32_t t0 = millis();
  while (digitalRead(RESET_BUTTON_PIN) == LOW && millis() - t0 < 3000) delay(10);
  if (digitalRead(RESET_BUTTON_PIN) == LOW) {
    WiFiManager wm;
    wm.resetSettings();
  }
  SPI.end();
  SPI.begin(EPD_SCK, -1, EPD_MOSI, EPD_CS);
  display.init(115200, true, 2, false);
  display.setRotation(0);
  u8g2.begin(display);
  u8g2.setFontMode(1);
  u8g2.setForegroundColor(INK);
  u8g2.setBackgroundColor(PAPER);

  if (USE_DEEP_SLEEP) {
    loadLastDoc();
    gBootCount++;
    updateOnce(true);
    sleepCycle();
  }
}

void loop() {
  time_t now = time(nullptr);
  bool full = updateCount == 0 || (timeIsValid(now) && now - gLastFull >= (time_t)gCleanMin * 60);  // nettoyage anti-traces
  if (full) gLastFull = now;
  updateOnce(full);
  maybeChime(time(nullptr));  // carillon des heures, si choisi
  updateCount++;
  idleWait(cycleSeconds());  // surveille le bouton et le réveil pendant l'attente
}
