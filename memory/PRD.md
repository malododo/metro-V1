# Metro — PRD

## Original problem statement
Mobile app "Metro" (Expo + FastAPI + MongoDB): companion app for a wall-mounted ESP32 e-ink display that shows the next metro. The app sets what the display shows. The UI copies the attached Figma file (.fig, 20 screens, light and dark), with labels in French. Flow: Welcome → address (api-adresse.data.gouv.fr + location) → 3 nearest stations → direction → walking time (pace, margin) → dashboard (e-ink preview, toggles, quiet hours, device card) → Domicile/Travail switch, pull to refresh, error states. Data: PRIM IDFM (PRIM_API_KEY, demo fallback), Open-Meteo, refresh every 60 s. Device API: GET /api/display/{id}, POST /api/device/{id}/status. No accounts.

## User choices
- Has a PRIM key (saved as PRIM_API_KEY, real data live)
- Domicile and Travail are two separately configured journeys
- Theme follows the phone, with a manual Auto/Clair/Sombre choice in settings

## Architecture
- Backend: `server.py`. Handles devices, profiles and quiet hours. Pulls PRIM data (Navitia places_nearby, lines and routes; SIRI stop-monitoring for departures, with Navitia departures as a fallback) and Open-Meteo weather, with in-memory caches. Falls back to mock data when no key is set.
- Frontend: expo-router screens `welcome`, `setup/{address,station,direction,walking}`, `dashboard` and `settings`. Uses the Inter font and Lucide icons. Theme tokens come from the Figma file.
- Pairing code: 6 characters, generated on the phone and stored locally. Settings are kept in MongoDB and cached locally.

## Implemented (2026-10-30)
- All 20 Figma screens and states built in French
- Real PRIM stations, directions and departures, plus real weather
- ESP32 display and status endpoints; battery rounded to 20 % steps; screen turned off during quiet hours
- Input checks: quiet hours must be HH:MM, invalid values return 422
- Tested: 25 of 28 backend tests passed in the first run (the 3 failures are fixed), all frontend flows passed

## Iteration 2 (2026-10-30)
- ESP32 sketch at `/app/esp32/metro_display/metro_display.ino` (Waveshare 7.5" V2, GxEPD2 + U8g2 + ArduinoJson). Downloaded pre-filled from `GET /api/esp32/sketch/{code}`; button in Réglages.
- Per-journey display options: clock time zone (12 cities), weather mode (now / day / morning+afternoon / hourly), 2 or 3 next departures. Shown in the preview and in the `/display` JSON.
- Blue "Partir dans X min / Partez maintenant" banner from 2 min before; refresh every 20 s when close.
- The e-ink preview now scales to any screen width.

## Iteration 3 (2026-10-30)
- E-ink screen is now a grid of 2×4 widgets (station, next metro, leave time, next departures 1-4, clock for any city, weather for home or any city with 4 modes, traffic info, free text). Editor at /screen-editor: tap a cell to add, select a widget to resize, move, delete or set it up.
- World cities: ~43 preset cities plus a search over every city (Open-Meteo geocoding), each with its own weather.
- Traffic alerts from PRIM line_reports (works and disruptions; elevator outages excluded; upcoming ones within 48 h). Shown in a dashboard card, the traffic widget, and an automatic banner on the e-ink when no traffic widget is placed (rows shrink to make room).
- Share the preview as an image (react-native-view-shot + expo-sharing, native only).
- ESP32: WiFiManager portal "Metro-Setup" (no Wi-Fi in code), pairing code editable in the portal, BOOT button resets Wi-Fi, widget rendering (widgets.h is inlined when downloaded).

## Iteration 4 (2026-10-30)
- Minimalist e-ink again: no separator lines between widgets, more breathing room (app preview + ESP32).
- Editor: long-press and drag to move a widget; tap to edit; one-tap presets (Minimal, Classique, Info trafic, Voyage · 3 villes, Week-end).
- Separate weekend layout (widgets_weekend + weekend_enabled), used automatically on Saturday and Sunday.
- Phone banner for each new traffic alert, which can be dismissed (remembered locally).

## Iteration 5 (2026-10-30)
- E-ink redesigned to the original minimalist hierarchy: header (line + station + direction), a large "hero" block for the next metro (minutes, time, leave, then next departures), and a quiet footer line (clock | weather) under a single thin separator. Rows are 25/30/30/15 %. Same in the app preview (EinkWidget.tsx) and on the ESP32 (widgets_minimal.h).
- Gentle night mode (night_mode, on by default): during quiet hours, a big clock, the date and tomorrow's weather.
- Layout sharing: POST /api/layouts → 6-character code; GET /api/layouts/{code}; Partager/Importer in the editor; deep link /import?code=.
- Automatic Domicile/Travail switch (auto_switch, work_start, work_end) on working days, used by /display.
- French public holidays (including Easter-based dates) count as weekend days for the weekend layout and the auto switch.

## Iteration 6 (2026-11-02)
- **RER and Paris buses**: `GET /api/stations/nearby?mode=metro|rer|bus` (PRIM physical modes in `backend/transit.py` → `MODE_META`; if the RER id is not recognised the search falls back to lines A–E). `Line.mode` drives the badge shape: round (metro), rounded square (RER), wide rounded rectangle (bus). Demo data for RER and buses when no PRIM key is set.
- **Several stops on one screen**: `Profile.extras` (up to 3 `ExtraStop`: station, line, direction, own walking time). Dashboard → "Transports affichés" → "Ajouter un RER ou un bus" (same setup flow, tabs Métro / RER / Bus, no walking step). New widget `transit` (1–3 rows, only widget allowed 3 rows tall) and a default layout "Transports" when extras exist. `view.transit` lists every stop with minutes, leave-in and following times. The `next` widget now carries `mode` ("Prochain RER", "Prochain bus").
- **Clock mode**: `Device.display_mode` = `transport` | `clock`. Dashboard → "Affichage", or the physical button on the object (`POST /api/device/{code}/mode`). In clock mode `/display` skips PRIM and weather (lean payload) and the object keeps time itself; quiet hours do not blank it (only the "Écran" switch does).
- **Alarm** (`Device.alarm`: enabled, time, days, snooze_minutes), independent from pause (quiet hours / screen off). Stored in the object's memory, so it rings without Wi-Fi. Short press = snooze, long press = stop. Next ring is shown in the app (`alarm.next`, `next_in_minutes`).
- **ESP32 firmware** split in four files inlined on download: `metro_display.ino`, `logic.h` (pure logic, unit-tested on a PC; was `alarm_logic.h`), `widgets_minimal.h` (screens), `clock_alarm.h` (clock, alarm, button, buzzer). Pins for FireBeetle ESP32 / FireBeetle 2 ESP32-E (`BOARD`), button on D4, passive buzzer on MISO, battery voltage on A0 (omitted when not readable → `battery_level` is optional). No more Wi-Fi portal when a network is already saved (it would block the alarm). Clock refreshes on the minute; in clock mode the Wi-Fi is used every 15 min only.
- Design: lighter traffic alert (small triangle instead of a black bar), transit board without separators, large thin 7-segment clock.
- Removed the unused `widgets.h`.
- Tests: `backend/tests/test_transit_unit.py` (offline), `backend/tests/test_transit_modes_alarm.py` (API).

## Iteration 7 (2026-11-02)
- **Choose which stops appear on the screen**: `Profile.main_visible`, `ExtraStop.visible`, `Profile.stop_order` (["main", "x1", …], cleaned on save; "main" is a reserved id). `view.transit` is returned in that order with `visible`; the `transit` widget only shows visible stops (never empty: the first one is kept). Default layout = transit board as soon as 2+ stops are visible. App: "Transports affichés" card with a visibility switch, up/down arrows and live minutes for each stop (`StopsCard.tsx`).
- **Three clock screens**: `Device.clock_style` = `digital` | `analog` | `alarm` (clock + alarm + today's weather). The physical button cycles Transports → digital → analog → alarm (`next_screen()` in `transit.py`, `nextScreen()` in `logic.h`, same order); long press returns to Transports. App: "Écran de l'objet" picker with live thumbnails (`ScreenPicker.tsx`, `EinkClock.tsx`), also used in the preview.
- **Battery**: `battery_view()` (0–5 bars, low ≤ 20 %), `Device.battery_display` = `always` | `low` | `never`. The object draws an icon + percentage in the top-right corner (from its own reading, Li-Po curve `liPoPercent()`), "Batterie faible" when low; the app shows the percentage, a low-battery banner and the setting. Automatic low-power mode on the object under 15 % (Transports refresh every 3 min).
- **Quick pause**: `DeviceUpdate.pause_minutes` (0 = resume) → `Device.paused_until`; `view.pause_minutes_left`. Screen off until then (alarm still rings). App: chips 30 min / 1 h / 3 h / Reprendre.
- **Gentle alarm**: `Alarm.gentle` (default true): 1 soft beep, then 2, 3 louder every 20 s, then the full pattern (`alarmTone()` in `logic.h`, buzzer volume through PWM duty).
- **Optimisation**: `POST /api/device/{code}/sync` = status + button change + display payload in one request (the object made 3 before; `/status`, `/mode`, `/display` are kept). `build_view` runs departures, extra stops, weather and alerts in parallel (`asyncio.gather`). The object's redraw signature now ignores volatile fields (server epoch, alarm countdown), so the e-ink is not refreshed when nothing visible changed; no more NTP request (time comes from the server); the old single-screen layout code was removed from the firmware.
- Tests: `backend/tests/test_transit_unit.py` (27 offline tests), `backend/tests/test_iter7_screens_battery.py` (API), `esp32/host_tests/test_logic.cpp`.

## Iteration 8 (2026-11-02)
- **Widgets per stop**: `station`, `next`, `leave`, `following` accept `settings.stop` ("main" or an extra stop id), so the screen can show e.g. "next RER A" next to "next bus 69" without the full transit board. Unknown stop → falls back to the main trip. `next` data now carries `line` (the object draws the badge in half-width blocks). Editor: "Transport" row. The widget editor itself was never removed; it is now reachable from "Écran de l'objet → Choisir les widgets".
- **Traffic alerts for every displayed line** (`lines_alerts(shown_lines(p))`, in parallel) with readable labels `line_labels` ("RER A", "Bus 69", "M14").
- **Alarm earlier when traffic is disrupted**: `Alarm.traffic_advance` (0–60 min). `disruption_reason()` (current disruptions only, not upcoming works) → `alarm_view()` adds `adjusted` {time, ring, day, minute, reason} when the ring is within 12 h. Checked at night too (clock mode, only when such an alarm is due). Object: `AlarmCfg.adjDay/adjMin`, rings once at the earlier time, shows the reason.
- **Several alarms**: `Device.alarms` (max 4, unique ids, label); `alarm` kept as a mirror of the first one and migrated automatically (model_validator before). Object keeps up to 4 in flash (`a{i}_…` keys, old `al_…` keys migrated).
- **Screen by time of day**: `Device.screen_schedule` {enabled, start, end, days}; `effective_screen()`; manual change (app or button) wins until the next boundary (`screen_override_until`). Payload `next_switch` (epoch): the object syncs exactly then.
- **Vélib'**: GBFS open data (`VELIB_GBFS_BASE`, default smovengo.cloud URL, not verified from the dev environment), `GET /api/velib/nearby`, widget `velib` (mechanical / e-bikes / docks), demo fallback.
- **Message from the phone**: `message_text` / `message_minutes` / `message_sender` → `Device.message`; black pill on clocks, bottom banner on Transports (replaces the traffic banner while active).
- **Battery autonomy**: `Device.battery_log` (raw %, at most every 30 min, 400 points, hidden from the API) → `battery_estimate()` (linear regression on the current discharge, needs ≥ 6 h and ≥ 3 points; detects charging). Shown in the device card ("≈ 9 j d'autonomie").
- **Family sharing**: `Device.members`, `POST/DELETE /api/devices/{code}/members`; app Settings → invite (share sheet) / join with a code (switches the phone to that object).
- UI: transport list gets a "Modifier" mode (arrows, switches, delete only while editing), new cards `DashboardCards.tsx` (alarms, schedule, message).
- Tests: `test_transit_unit.py` (40), `test_iter8_widgets_alarms_family.py` (API), `esp32/host_tests/test_logic.cpp` (multi-alarm, earlier alarm).

## Iteration 9 (2026-11-02) — minimal redesign, two modes
- **Two modes only**: `Transport` and `Horloge`. Button short press toggles them (`next_screen()` / `nextScreen()`), long press in clock mode cycles the dial (`next_clock_style()` / `nextClockStyle()`: digital → analog → words → alarm).
- **Transport mode: 1, 2 or 3 transports** — `Profile.transport_count` (1–3; new devices default to 1, `None` = legacy per-stop visibility). The first N stops of `stop_order` are shown (`shown_count()`), each count with its own layout on the object (`drawTransitOne` hero minutes, `drawTransitTwo` two columns, 3 = rows) and in the app preview (`TransitBoard`). `Device.transport_dark` (white on black).
- **Clock mode customisation**: new `words` dial (French time in words rounded to 5 min, `frenchTime()` in `logic.h` and `EinkClock.tsx`); `Device.clock_options` {dark, show_date, show_weather, show_alarm, ticks all|hours|none, digits segments|thin}; payload `clock_options` + `dark` (per mode). Firmware draws with `INK`/`PAPER` colours swapped by `setColors()`.
- **Minimal screens**: battery icon only (text only when ≤ 20 %), no footer separator, discreet message line, larger type.
- **App**: dashboard rebuilt around a `ModeSwitch` (Transport / Horloge). Transport: "Que montrer à l'écran ?" tiles Un seul / Deux / Trois / **Sur mesure** (= widget editor, active when `profile.widgets` is set; picking 1–3 resets widgets after a confirming second tap), list "Sur l'écran / En réserve" (reorder to choose), fond noir, walking / next departures / footer toggles, link to the widget editor ("Composer avec des widgets", kept). Horloge: 4 dial thumbnails rendered live + options (`ModePanels.tsx`). `ScreenPicker.tsx` and `SCREENS` removed. Preview inverts colours via `EinkInvert` context.
- Tests: `test_transit_unit.py` (41), `test_iter9_modes.py` (API), `esp32/host_tests/test_logic.cpp` (two modes, French time).

## Iteration 10 (2026-11-03) — clocks and widgets redesign
- **6 dials**: new `grid` (word clock: 10×11 letter grid `GRID_ROWS`, lit words as black pills, `gridWords()` in `logic.h` and `EinkClock.tsx`) and `calendar` (big day of month, month, time). Cycle digital → analog → words → grid → calendar → alarm.
- **Clock options**: `numerals` none|quarters|all (analog), `leading_zero` (digital/alarm). Analog dial centred when no side info; info column vertically centred. Narrow « 1 » in seven-segment digits.
- **Layouts**: 8 ready templates in the app (`LAYOUTS` in `api.ts`): Grand + 2 infos, Grand + bandeau, Plein écran, Deux moitiés, Grand + 2 cases, Deux colonnes, Colonnes + bandeau, Quatre cases. `Widget.h` 1–4 for every type. Row heights: footer strip rows (0.25/0.3/0.3/0.15) only when row 3 holds 1-high strips, otherwise equal.
- **Adaptive widgets**: each widget draws one of 5 formats from its box size (`fmtOf()` firmware / `formatOf()` app): strip, small, wide, tall, large. Medium boxes group name + minutes and centre them; 10 px vertical air between stacked boxes.
- **Editor** (`screen-editor.tsx`, « Sur mesure »): template thumbnails, numbered slots on the live preview, one settings group per slot (« Case N · taille »), type sheet; drag editor removed. Changing template keeps slot contents in order.
- **Horloge page**: dial list with live preview, options shown only when relevant to the dial.
- Transit widget shows up to 3 entries (h ≥ 3), 2 (h = 2 or wide), else 1. New devices: `transport_count = 1`.
- Tests: `test_iter9_modes.py::test_new_clock_styles`, updated unit/grid/alarm tests, `test_logic.cpp` (grid words, no overlap).

## Iteration 11 (2026-11-03) — screen redesign after the owner's Figma mock-up
- **One grammar for the e-ink screen** (`widgets_minimal.h`): 40 px margins, left alignment, whitespace instead of frames, a single rule above the footer, 5 text styles (logisoso92/58/42, helvB24/18, helvR18/14, helvB14).
- **Transport mode**: 1 transport = the Figma card (badge + station, direction, minutes, « Prochain métro 6:12 » right, « Partir dans », « Puis 6:15 · 6:18 », rule, time left / weather right). 2 = two columns in the same order (`drawStopColumn`). 3 = rows (station + « Partir dans » left, minutes right). « Les deux directions » is no longer written.
- **Footer**: time (helvB24) left, weather right. Disruption = full-width black band replacing the rule; phone message = bold text centred on the rule. Battery: bars only, never a percentage.
- **Sur mesure tiles**: one anatomy (label, big value, detail) via `Tile`/`tileOf()`; format from grid position `fmtOf(gy, gw, gh, footer)` (strip only in the footer row). Tall boxes ≥ 300 px use the column layout; a 1-wide column shows at most 2 transports (server `cap`). Weather of home has no label (`here`), clock has no label, Vélib' shows « Vélib' » + « dont N électriques ». Empty footer (only « Info trafic » with no disruption) → no rule, content centred.
- **App preview = object**: new `EinkCanvas.tsx` draws the screen in 800 × 480 px with the same coordinates as the firmware, scaled in `EinkGrid`; `EinkWidget.tsx`, `formatOf`, `rowFractions` removed. Verified by rendering both (firmware harness and the TSX through react-dom) side by side.
- **Clocks**: Chevet = big time, date, rule, alarm left / weather right; Calendrier without rule or weather, time without leading zero; analog default ticks « hours »; word grid redrawn so HEURES is one word (`GRID_ROWS` rows 5–9).
- `next` widget data now carries `station`, `direction`, `state`; weather widget data `here`.
- Reviewed twice by an independent design-review agent; most of its points applied.

## Iteration 12 (2026-11-03) — owner feedback round
- **Rounded corners**: `Device.screen_corners` none|soft|round → payload `screen.corners` (0/24/44 px); firmware `drawCorners()` paints the four corners black in `render()`; app preview frame uses the same radius (`CORNER_PX`).
- **Refresh rate**: `Device.refresh_minutes` 1|2|5 → payload `screen.refresh`; `cycleSeconds()` uses it (low battery still forces ≥ 180 s).
- **Classic clock** (`classic`, 7th dial after digital): real digits, logisoso92 drawn ×2 with Scale2x smoothing through a `GFXcanvas1` (`drawText2x`); harness renders it via `drawUTF8x2` (`-DHOST_HARNESS`).
- **Rain alert**: `weather_view` adds `precip` (« Pluie vers 17h », `transit.precip_text`); weather widget sends it when `Profile.rain_alert`; footer strip shows it left of the temperature, tiles below min/max.
- **More lines**: `MAX_EXTRAS` 7 (8 lines), any mix of modes; Transport page « À proximité » (`NearbyLines.tsx`) lists nearby lines of all modes with a + and a direction sheet. Server caches nearby/directions 24 h (PRIM quota).
- **Presets back** (« Modèles », `SCREEN_PRESETS`): Minimal, Transport, Info trafic, Voyage, Week-end, Vélo — layout + content in one tap.
- **Widget picker**: `IconSheet` grid (icon + 1–2 words) instead of a list with descriptions; `WIDGET_META.tint`.
- **Faster start**: `primeFromCache()` seeds device + last dashboard from storage before first render and pings `/health`; `TransitLoader` (train on a line) replaces spinners; workflow `keepalive.yml` pings the server every 10 min 6 h–midnight.
- **Settings**: rewritten as grouped lists (Objet, Apparence, Domicile et travail, Trajets, Famille → `reglages/partage`); new page `reglages/ecran` (Affichage: corners, refresh, battery).

## Iteration 13 (2026-11-03) — agenda, birthdays, polish
- **Agenda** (`src/agenda.ts`, `app/reglages/agenda.tsx`): expo-calendar reads the phone's calendars (choice of calendars), list grouped by day, local reminders 0/1/2/3 h before (+ all-day at 8:00) via expo-notifications; titles and times of the next 36 h are sent to `Device.agenda` (max 40). Server: `agenda_view`, `agenda_next`, `day_band`, widget `agenda` (strip/tiles, firmware `drawAgendaW`), preset « Agenda ».
- **Birthdays** (`src/birthdays.ts`, `app/reglages/anniversaires.tsx`): `Device.birthdays` (max 300, Feb 29 → 28), add sheet (month chips + day grid + optional year), import from contacts (expo-contacts), morning notification at 9:00; on the object the day band shows « Anniversaire de Léa · 30 ans » for 1 h after the first alarm (`birthday_display` wake|day|never), birthday before agenda.
- **Day band**: payload `day_band` written on the footer rule (transport) or as the top pill (clocks) when there is no phone message.
- **Screen settings**: `auto_dark` (black from sunset to sunrise, NOAA sun times at home), `clean_minutes` 15/60/240 (full refresh against ghosting), clock options `show_sun` and `show_moon` (moon phase on the calendar dial).
- **Away mode**: `away_until` (month grid sheet in Veille) → « Bon voyage · De retour le … », screen off, alarms muted unless `away_alarms`, object syncs hourly.
- **Object**: minutes recomputed locally from `epochs` between syncs (works offline up to 20 min); buttons: double press Domicile⇄Travail, triple press QR code, 4 s reload; OTA via `HTTPUpdate` from `/api/esp32/firmware.bin` (built by `firmware.yml`, `FW_VERSION` = run number); deep-sleep persistence in LittleFS.
- **Pairing QR** (own QR V2-M encoder in `logic.h`, `QUAIDHEURE:<id>`): shown by the object (triple press or app), scanned with expo-camera in Famille or on the welcome screen.
- **Several objects** (« Mes écrans », list kept on the phone), **PIN** (4 digits, `X-Pin` header, sha256 with `PIN_SALT`, 10 failures → 10 min lock, unknown-code throttling), **walking time measured** with a stopwatch (`walk_adjust`).
- **Morning traffic notification** (expo-background-task, best effort ≥ 15 min, window = first alarm −1 h … +1 h 30), **Android home-screen widget** (react-native-android-widget, times not minutes so it stays right between updates; the APK workflow rebuilds without it if that library fails to compile).
- **Home**: new group Agenda (next event as subtitle) + Anniversaires (next one). Settings: Mise à jour/QR/bouton (red badge when an update exists), Mes écrans, Code PIN, Notifications, Mesurer mon temps de marche.
- **CI**: `tests.yml` (backend unit tests, API tests against a MongoDB service — informational, C++ logic tests, TypeScript — informational), `firmware.yml` (arduino-cli, Minimal SPIFFS partition, commits `esp32/build/firmware.bin` + `version.txt`).

## Iteration 14 (2026-11-04) — owner feedback round 2 (23 points)
- **Bugs**: « 1 vélo » singular; message pill centred (no longer clipped by very round corners); birthday day selection drawn as a circle (Android view flattening: `collapsable={false}` + `overflow: hidden`); agenda and contacts permissions (WRITE_CALENDAR / WRITE_CONTACTS were blocked although expo-calendar / expo-contacts request them; the agenda now counts as linked when the permission was granted from the phone's settings); « Partez maintenant » only at home.
- **Places** (`src/usePlace.ts`): home / work / away from the phone's position (450 m); « Partez » only at home with a « Me prévenir » reminder; « Rentrer » card with the return trip when at work. The work profile becomes « Depuis le travail »; each object says where it is (« Cet écran est : à la maison / au travail », = `active_profile`); objects are swiped like iOS pages on the home preview; the old automatic switch is hidden.
- **Appearance** (`app/reglages/apparence.tsx`): theme menu, app colour (9 + secret gold), app icon (4 transport designs × 4 colours, Android activity aliases via the local module `modules/app-icon` + config plugin `plugins/app-icons.js`, applied when the app goes to background; a coloured icon also colours the app), app font (Inter, Système, Manrope, DM Sans, Nunito, IBM Plex Sans). Opening animation ≈ 1 s on the icon colour (`src/components/Intro.tsx`). Easter eggs: 7 taps on the version → gold colour + gold ticket icon; dated lines under the opening animation (1 April, 14 July, New Year…); special days on the object's day band.
- **Screen**: 4 × 4 grid with sizes per case (migration of old 2-column layouts), text shrinking in narrow cases; screen fonts (5); transport styles Paris épuré / Tableau / Londres; clocks Palettes (flip) and Gare (station) → 9 dials, with a gallery in Horloge.
- **Battery** page (4 shapes + percent), **Sound** page (6 ringtones, 5 volume steps, test on the object, button click, hourly chime), **Messages** page rebuilt (duration, signature, recents, daily message, quote of the day); message case removed from the widget picker.
- **Settings**: every group named, multiple choices as iOS pop-up menus (`MenuRow`), main Settings regrouped (Objets, Appli, Trajets, À propos with the app version: 1.N where N is the APK build number, +0.1 per build).
- **Phone widgets**: Prochain départ (2 × 2), Ma journée (4 × 2), Info trafic (4 × 1) besides the original 4 × 2.
- **Fluidity**: `freezeOnBlur`, memoised e-ink preview, heavy previews mounted after the page transition.

## Iteration 14b (2026-11-04) — owner feedback
- **Agenda and contacts really fixed**: since Expo SDK 55 the root of `expo-calendar` / `expo-contacts` exposes the new class-based API and the old functions throw at runtime (caught → « accès refusé » / « impossible de lire »). Imports now come from `expo-calendar/legacy` and `expo-contacts/legacy`; errors and refusals are told apart.
- **One settings list**: no more gear + separate Réglages page. Home is the single list, like iOS Settings: Écran (Transport, Horloge, Selon l'heure, Affichage, Veille) · Au quotidien (Trajets, Agenda, Anniversaires, Messages) · Réveil et son · Objet (état, Batterie, Famille, Code PIN) · Appli (Apparence, Notifications) · À propos (Version). « Mes écrans » lives in the screen-name menu; `/settings` redirects home; new page `reglages/trajets`.
- **No duplicates**: Batterie has its own row and page only (removed from Affichage and Objet); the « Bande du jour » rows of Affichage are gone (set in Agenda, Anniversaires, Messages).

## Iteration 15 (2026-11-04) — calm home, widgets, photo & drawing
- **Home « calme »** (design A chosen by the owner): one moment card (away, new disruption, Partez + « Me prévenir », Rentrer, last metro, low battery), the preview, Transport / Horloge (iOS sliding segmented control), 4 round quick buttons (Message, Pause 1 h / Reprendre, Réveil on/off, Fond noir), « Aujourd'hui » (next event, next birthday, weather). All settings back behind the gear (`app/settings.tsx`), pages opened from home show « ‹ Accueil » (`?from=home`).
- **Screen widgets**: new `birthday` widget (server `next_birthdays`, firmware `drawBirthdayW`, preview `BirthdayW`), presets « Départs + agenda », « Départs + anniversaires », « Ma journée », Transport › « Sous les départs » quick choice; the day band skips what a case already shows.
- **Photo of the week / drawing**: `PUT/DELETE /devices/{id}/photo|drawing`, Pillow converts to 1-bit (Floyd–Steinberg) 800×480, `GET /esp32/picture/{id}/{kind}` (48 000 bytes), payload `picture` {kind, v, path}; firmware caches `/pic.bin` in LittleFS per version and draws it with `drawBitmap` instead of the usual screen (drawing > photo; photo night = quiet hours, weekend, always).
- **Battery curve**: `battery_history` (one point per hour, last two charges) drawn with react-native-svg.
- **Screen**: text size « Grande » (`screen_text`, firmware fonts one step up), optional light sensor on A2 (`light_sensor`, hysteresis) → dark background; no brightness (e-ink has no backlight).
- **About**: version + build date, changelog (`src/changelog.ts`), support (phone, e-mail with version and object code), reset (forgets everything on this phone).
- **Android**: Quick Settings tile « Pause de l'écran » (`PauseTileService` in the local module), 6 recentred icon designs × 8 colours, 4 public-domain classical ringtones, evening alert for tomorrow's strikes/works (`begins` on upcoming alerts), last-metro card and reminder (usual Paris times), 2 s opening, spring press animations, `ios_from_right` transitions.
- **Fix**: `/device/{id}/sync` lost the profile toggle and firmware version when the screen was also changed with the button.

## Iteration 16 (2026-11-04) — device vs app, widget redesign, accounts
- **Two places**: home = the device (Transport / Horloge tiles open their settings, « Tous les réglages de l'écran » → `app/mon-ecran.tsx`); the gear (spins) = the app only (`app/settings.tsx`: account, appearance, notifications, my screens, server status, about). Sub-pages say « ‹ Accueil » / « ‹ Écran » (`?from=`), large titles collapse into the nav bar on scroll.
- **Widget redesign** (firmware `cardHead` + `EinkCanvas.tsx` mirror): one anatomy for every case — 16 px pictogram + UPPERCASE name (+ detail right), 1 px rule in tall cases (h ≥ 150), then a value or a list (row step 30, 38 in « Grand »). Agenda = day-grouped list (server: 72 h, 8 events, `today`, « jeu. 6 »), birthdays = list (D-day big), weather = hero + min/max + hourly list (columns when wide), Vélib' = detail rows, clock = header + big time (+ « Mardi / 3 novembre » when wide, `date_long`). New presets: transit left 2×3 + agenda/birthdays right + clock/weather footer; « Météo ».
- **Fixes**: weather data always computed (the « Heure et météo en bas » toggle no longer blanks weather cases/clock); toggles never hide hand-placed cases.
- **Server status**: `GET /api/status[?check=true]` (key present, last PRIM call ok/refused/quota, usage, DB); app page « Horaires » with fix steps; demo stops (`mock:`) are upgraded to real PRIM stops automatically once a key exists (`upgrade_demo_stops`, at most every 30 min).
- **Accounts**: `/api/account/{signup,login,password,delete,devices}`, `GET/PUT /api/account`, scrypt passwords, HMAC token (secret generated in `db.settings`), `Device.account_ids` + `Device.shares` (e-mail sharing, PIN bypass for linked/invited accounts via the `CALLER` context var set by a middleware). App: `src/account.ts`, `app/reglages/compte.tsx`, sharing in Famille. No password-reset e-mail (no mail service).
- **App**: automatic reconnection (5 s retries, soft status card, no « Réessayer »), « Aujourd'hui » = today only + « À venir », icons on every settings row, changelog 1.8.

## Iteration 17 (2026-11-04) — music, cleaner alerts, more widgets, lighter app
- **Alerts**: `transit.clean_alert_text` (HTML entities, tags, PRIM codes), `short_alert` (≤ 110 chars, dates « du 3 au 7 nov. », sentence cut) and `tiny_alert` (≤ 72); every alert carries `short`/`tiny`. Firmware/preview never print « ... »: `line()` tries the next smaller font then cuts at a word boundary (`cutToWidth`, dangling « et/de » dropped); the alert band grows to 2 lines when there is no footer.
- **Music (« En écoute »)**: Android `MusicListenerService` (NotificationListenerService + MediaSessionManager) sends title/artist on track change to `PUT /api/devices/{id}/now_playing`; `Device.music_band`, `music_seconds` (30/60/120/240), payload `music` (Latin-1, ≤ 80 chars) shown on the rule / clock pill with a note glyph, then cleared. Page `app/reglages/musique.tsx` (toggle, duration, notification access, restricted-settings help, test).
- **Widgets**: `countdown` (title/date/yearly), `month` (grid, today inverted, marks for agenda + birthdays), `sky` (sunrise/sunset, day length and delta, moon phase). `Device.card_style` (`discret` | `noir` black header band → firmware `gCardsBlack`). Presets « Calendrier », « Douceur ».
- **Fonts**: screen +Journal (timR/timB), Dactylo (courR/courB), Élégante (lubR/lubB), Pixel (profont); app +Outfit, Plus Jakarta Sans, Space Grotesk, Fraunces — each loaded from the 4 needed weight files only (the barrel imports bundled every weight: ~5 MB).
- **Profile**: account avatar (server-resized JPEG 256 px), birthday (spread as an « acc-<id> » birthday on owned and shared screens), city, bio, colour.
- **App**: custom iOS dialog (`Dialog.tsx`, `iosAlert`) replaces every native Alert; `Wheel` picker (alarm time, birthday); photo resized on the phone before upload (`expo-image-manipulator`, 1200 px JPEG) and full-width frame; react-query `focusManager` wired to `AppState` (no polling in background); haptics on toggles and wheels; changelog 1.9.

## Iteration 18 (2026-11-07) — version 3.0, the big update (27 owner ideas)
- **Opening & onboarding**: Intro = accent-colour disc reveal + lift-off exit (≈1.2 s), native splash white/#111 (no forced black); `app/tutoriel.tsx` (5 slides, first launch + Settings › Revoir la présentation); `Tip` bubbles (stored per id, reset with the tutorial); Transport page « Mes lieux » (Domicile/Travail → setup flow) + big « Ajouter » button; dashboard tip explaining device vs app roles.
- **Screen**: Tableau 1-4 (1 = full screen with « Puis… », 2 = two big rows), Londres 1-4 + `london_light`, new `transport_style: "gare"` (`Device.gare`, `/api/gares`, `gare_rows`: SNCF API with `SNCF_API_KEY`, transport.opendata.ch for CH, demo otherwise) drawn by `drawGare`; `transport_count` up to 4 (epure rows tighten at 4); bus badge = rectangle, tram = code between two bars.
- **Networks**: `MODE_META.tram`, more bus/tram stops (5); `network_at(lat, lon)` → idf | nancy | nice | lausanne; Nancy/Nice via navitia.io (`NAVITIA_API_KEY`, ids `nav:<coverage>:…`), Lausanne/Switzerland via transport.opendata.ch (`ch:` ids); demo stops per city; address search adds Photon (OSM) outside France.
- **Widgets**: drag to move / handle to resize on the editor preview (`GridEdit`, `DragTile`); fewer templates shown (« Tous » for the rest); new list cards `quote`, `air` (Open-Meteo air quality + pollens), `holiday` (French public holidays + school holidays by zone from data.education.gouv.fr), `todo` (items in settings) — one firmware `drawListW` + canvas `ListW`.
- **App**: alert `level` 0-3 → pink/red/dark red/black card, tap opens the full text; agenda accounts hide/re-add (`agenda_hidden_accounts`), Google event colours (`eventColors` native query); alarms: custom sound (`PUT /devices/{id}/sound_file`, miniaudio/wav → 8 kHz 8-bit ≤ 12 s, firmware `/snd.bin` PWM playback, ringtone `fichier`), follow the phone's next alarm (`AlarmManager.getNextAlarmClock`) and create Clock alarms (`ACTION_SET_ALARM`); native « Compte à rebours » home-screen widget (Chronometer countdown, AlarmManager tick at each departure); i18n (`src/i18n.ts`, fr/en/it/de/zh, applied in shared components); 10th accent « Moka »; drawing full screen (rotated canvas) + text items (`DrawingIn.texts`); credits (Matthew, Raphaël, AI).
- **Account/server/site**: Resend e-mails (`RESEND_API_KEY`): 6-digit verify code, password reset by code, new-login alert; `/account/logout_others`; server self-ping every 10 min via `RENDER_EXTERNAL_URL` (`KEEP_AWAKE=0` to disable); web: landing page (`src/site/Landing.tsx`) + `/espace` (account login → next departures of each screen). GUIDE: keys table, speaker and Qi charger study.
- APK version: run n°10 → 3.0.

## Iteration 19 (2026-11-07) — version 3.5, owner feedback on 3.0
- **Data**: diagnostic workflow (`diagnostic.yml`, prints `/api/status?check=true`): PRIM fine (116/1000). `fetch_stop_departures` never falls back to demo when a key exists (retry once, then stale real cache); demo stops upgraded every 5 min; weather: stale cache + MET Norway fallback (`met_norway`), status reports `weather` and optional keys; app dashboard refetch 30 s (15 s near departure).
- **Screen**: one bottom slot (phone message > alert band > music/day band) in firmware and preview; full refresh when black/white background changes (`gDarkDrawn`); gare: wider time column, `· démo` tag; preview: clock mode no longer loses its 15 px padding (grid/pill were shifted).
- **App**: dashboard split « Sur votre écran » / « Sur votre téléphone » (phone-only cards: remind, alerts, widgets, alarms), « Gérer mes départs » → `app/departs.tsx`; swipe on preview = Transport ⇄ Horloge (screens via the title menu); « Fond noir » quick button reflects night auto-dark (asks to keep white at night). Transport page rebuilt: style thumbnails (épuré/tableau/Londres/gare/sur mesure) + per-style options (count segmented 1–4, beside agenda/birthdays kept as épuré, London white, gare picker, edit tiles). Editor: wobbling tiles, snap ghost, size badge, « − » remove, « + Ajouter » pill under the preview. Phone widgets: QuaiPartir, QuaiLignes, QuaiReveil + `app/widgets.tsx` with native `pinWidget` (requestPinAppWidget). Alarms: phone section first, « Aussi sur le téléphone » toggle, first-launch offer card. Language row in Settings; splash image blank (Intro shows the chosen icon on its colour). APK n°11 → 3.5.

## Backlog
- P1: Test the firmware on the real board (it was compiled and run on a PC against simulated libraries and real server payloads only)
- P2: Door-to-door trip and « leave now » notifications (declined for now); Transilien and tram; optional DS3231 clock module for an accurate alarm without any Wi-Fi for days
