import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import { Image } from "expo-image";

import { BACKEND, BoardStyle, batteryShown, faceOptions, CORNER_PX, DashboardView, getPin, Line, ScreenCorners, useDevice, weatherIcon, SCREEN_FONTS } from "@/src/api";
import { setInkBattery, setInkBoldDigits, setInkCards, setInkLive, setInkTextSize } from "@/src/components/EinkCanvas";
import { clockData, EinkBattery } from "@/src/components/EinkClock";
import { EinkClockScaled } from "@/src/components/EinkClockCanvas";
import { bandText, EinkGrid } from "@/src/components/EinkGrid";
import { Box } from "@/src/gridLayout";
import { LineBadge } from "@/src/components/ui";
import { EinkInvert, inkFonts, makeStyles, setInkFont, useTheme } from "@/src/theme";
import { loadAppFont } from "@/src/appFonts";
import { departureSentence, useA11y } from "@/src/a11y";
import { t as tr } from "@/src/i18n";

type Props = {
  view?: DashboardView;
  fallback: { station?: string; line?: Line | null; direction?: string | null };
  unavailableStatus?: string; // when set, renders the "— min" unavailable layout
  editor?: { selected?: string | null; onSelect?: (id: string) => void; onCommit?: (boxes: Box[]) => void; onMessage?: (m: string) => void; onTap?: (id: string) => void; onAdd?: (x: number, y: number) => void }; // page « Sur mesure » : cases à faire glisser
  frameRef?: React.Ref<any>;
  showPicture?: boolean; // accueil : la photo ou le dessin affiché par l'objet
  width?: number; // largeur connue d'avance (mode tableau) : juste dès la première image
  board?: BoardStyle; // V10, point 12 : un autre style Transport que celui de l'objet (la page Style)
};

// Mémorisé : l'aperçu (lourd) ne se redessine que si ses données changent, pas à chaque rendu de la page
export const EinkPreview = React.memo(
  EinkPreviewInner,
  (a, b) =>
    a.view === b.view &&
    a.unavailableStatus === b.unavailableStatus &&
    !!a.editor === !!b.editor &&
    a.editor?.selected === b.editor?.selected &&
    a.frameRef === b.frameRef &&
    a.showPicture === b.showPicture &&
    a.width === b.width &&
    a.board === b.board &&
    a.fallback.station === b.fallback.station &&
    a.fallback.line === b.fallback.line &&
    a.fallback.direction === b.fallback.direction,
);

function localTime(): string {
  try {
    return new Date().toLocaleTimeString("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Paris" });
  } catch {
    const d = new Date();
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}

function EinkPreviewInner({ view, fallback, unavailableStatus, editor, frameRef, showPicture, width, board: boardOverride }: Props) {
  const s = useStyles();
  const { colors } = useTheme();
  const station = view?.station ?? fallback.station ?? "—";
  const line = view?.line ?? fallback.line;
  const direction = view ? view.direction : fallback.direction;
  const t = view?.toggles;
  // V13 (point 12) : la nuit, l'objet garde l'horloge, mais l'aperçu montre l'écran tel qu'il sera au matin : on peut
  // tout voir et tout régler (le bandeau de l'accueil le dit). Seuls l'écran coupé et la pause restent « éteints ».
  const nightOnly = !!view?.quiet_now && view.toggles?.screen !== false && view.pause_minutes_left == null;
  const off = view && !unavailableStatus && !view.screen_on && !nightOnly && !editor;
  const [w, setW] = React.useState(width ?? DESIGN_W);
  React.useEffect(() => {
    if (width) setW(width);
  }, [width]);
  const { data: device } = useDevice();
  // coins arrondis : même rayon que sur l'objet (800 px de large), à l'échelle de l'aperçu
  const radius = Math.max(6, (CORNER_PX[(device?.screen_corners ?? "soft") as ScreenCorners] * w) / 800);
  const k = w / DESIGN_W;
  const hourlyMax = view && view.city !== "Paris" ? 3 : 4;
  // (le mode Horloge a ses propres marges, comme sur l'objet : pas de grille, sinon tout remonte de 15 px)
  const gridMode = !!editor || (!!view?.widgets && !off && !unavailableStatus && view.display_mode !== "clock");
  // Mode Horloge : l'heure, la date, et le réveil s'il est actif — rien d'autre
  const clockMode = !!view && view.display_mode === "clock" && !editor && !unavailableStatus;
  // « Fond noir » : réglage propre à chaque mode
  const night = !!view?.sun?.night && device?.auto_dark === "sun"; // fond noir du coucher au lever du soleil
  // style de l'écran Transport (tableau, matrice londonienne) : seulement pour l'écran par défaut
  const board = boardOverride ?? (!editor && !view?.widgets_custom ? (device?.transport_style ?? "epure") : "epure");
  // 13.0.1 : une police retirée de l'objet est montrée en Helvetica, comme l'objet la dessine
  setInkFont(SCREEN_FONTS.some((x) => x.value === device?.screen_font) ? device!.screen_font! : "helvetica");
  // 10.0 : « Moderne » s'approche par Manrope, chargée à la demande : l'aperçu se redessine une fois qu'elle est là
  const [, setFontReady] = React.useState(0);
  const needManrope = device?.screen_font === "moderne";
  React.useEffect(() => {
    if (needManrope) loadAppFont("manrope").then(() => setFontReady(1)).catch(() => undefined);
  }, [needManrope]);
  setInkTextSize(device?.screen_text, device?.text_step);
  setInkLive(view?.toggles?.live); // 10.0 : « Direct ou prévu »
  setInkBoldDigits(device?.bold_digits);
  setInkCards(device?.card_style);
  setInkBattery(!!view && !editor && !unavailableStatus && batteryShown(view.battery_display, view.battery?.level), device?.battery_percent, device?.battery_style);
  // photo de la semaine ou dessin du téléphone : l'image 1 bit telle que l'objet l'affiche
  // (seulement sur l'accueil : dans les réglages, on voit la disposition que l'on règle)
  const picture = showPicture && !editor && !unavailableStatus ? view?.picture : null;
  const [pin, setPinState] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (device?.device_id) getPin(device.device_id).then(setPinState);
  }, [device?.device_id]);
  const dark = !!view && !editor && ((clockMode ? faceOptions(view.clock_options, view.clock_style ?? "digital").dark : !!view.transport_dark) || night) && board !== "londres";
  const away = !!view?.away && !editor && !unavailableStatus;
  // en bas des horloges : le message du téléphone, sinon la musique, sinon la bande du jour
  const pill = bandText(view);
  // 10.0 : le lecteur d'écran lit l'aperçu en une phrase : les départs affichés (« Ligne 12, vers Mairie d'Issy,
  // Abbesses, dans 4 minutes ; … »), ou l'horloge (Réglages › Accessibilité › « Lire les départs en phrases »)
  const [a11y] = useA11y();
  const spoken = React.useMemo(() => {
    const head = tr("Aperçu de l’écran");
    if (!view || !a11y.speak || editor) return head;
    if (clockMode) return `${head} : ${tr("Horloge")}`;
    const deps = ((view.transit ?? []) as any[])
      .filter((e) => e.visible !== false && e.state === "ok")
      .slice(0, 4)
      .map((e) => departureSentence(e.line?.code, e.station, e.minutes, e.destination || e.direction));
    return deps.length ? `${head} : ${deps.join(" ; ")}` : head;
  }, [view, a11y.speak, editor, clockMode]);

  return (
    <View
      ref={frameRef}
      collapsable={false}
      style={[s.frame, { borderRadius: radius }, dark && { backgroundColor: colors.einkInk }]}
      testID="eink-preview"
      accessible={!editor}
      accessibilityRole={editor ? undefined : "image"}
      accessibilityLabel={editor ? undefined : spoken}
      onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)}
    >
      <EinkInvert value={dark}>
      <View
        style={[
          s.canvas,
          (gridMode || clockMode) && { padding: 0 },
          // V13 (09/12, Malo : « des bords blancs bizarres sur les côtés ») : l'écran déborde d'un point tout autour du
          // cadre arrondi — le bord du dessin n'est jamais en retrait d'une fraction de point, d'où venait le liseré
          { left: (w - DESIGN_W) / 2, top: (w / (800 / 480) - DESIGN_H) / 2, transform: [{ scale: (w + 2) / DESIGN_W }] },
        ]}
      >
      {picture && device && pin != null ? (
        <Image
          testID="eink-picture"
          source={{ uri: `${BACKEND}/api/devices/${device.device_id}/picture/${picture.kind}.png?v=${picture.v}`, headers: pin ? { "X-Pin": pin } : undefined }}
          style={s.picture}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : away && view?.away ? (
        <View style={s.night} testID="eink-away">
          <Text style={s.awayTitle}>Bon voyage</Text>
          <Text style={s.nightDate}>{view.away.text}</Text>
        </View>
      ) : clockMode && view ? (
        <View style={{ flex: 1 }} testID="eink-clock-mode">
          {view.toggles.screen && view.pause_minutes_left == null ? (
            // dessinée dans l'espace de l'écran (800 × 480), comme sur l'objet : le message en bas, sur un trait
            <EinkClockScaled
              width={DESIGN_W}
              height={DESIGN_H}
              style={view.clock_style ?? "digital"}
              options={view.clock_options}
              message={pill}
              data={{
                ...clockData(view.clock?.epoch, view.clock?.utc_offset, view.alarm, view.weather?.day ? {
                  min: view.weather.day.min, max: view.weather.day.max, now: view.weather.temperature, icon: view.weather.day.icon,
                } : null),
                sun: view.sun ?? null,
                moon: view.moon ?? null,
              }}
            />
          ) : (
            <Text style={[s.nightWake, { left: 15, bottom: 12 }]}>{view.pause_minutes_left != null ? `OptiGo · en pause encore ${view.pause_minutes_left} min` : "OptiGo · en veille"}</Text>
          )}
        </View>
      ) : off && view?.pause_minutes_left != null ? (
        <View style={s.night} testID="eink-paused">
          <Text style={s.nightWake}>OptiGo · en pause encore {view.pause_minutes_left} min</Text>
        </View>
      ) : off && view?.night ? (
        <View style={s.night} testID="eink-night">
          <Text style={s.nightTime}>{view.night.time}</Text>
          <Text style={s.nightDate}>{view.night.date}</Text>
          {view.night.tomorrow ? (
            <View style={s.weather}>
              <Text style={s.nightDate}>{view.night.label ?? "Demain"}</Text>
              <Lucide name={(NIGHT_ICON[view.night.tomorrow.icon] ?? "sun") as any} size={14} color={colors.einkInk} />
              <Text style={s.nightDate}>
                {view.night.tomorrow.min}° / {view.night.tomorrow.max}°
              </Text>
            </View>
          ) : null}
          <Text style={s.nightWake}>Reprise à {view.night.wake}</Text>
        </View>
      ) : gridMode ? (
        <EinkGrid
          view={view}
          numbered={!!editor}
          selected={editor?.selected}
          width={DESIGN_W}
          height={DESIGN_H}
          board={board}
          edit={editor?.onCommit && editor.onSelect ? { onSelect: editor.onSelect, onCommit: editor.onCommit, onMessage: editor.onMessage, onTap: editor.onTap, onAdd: editor.onAdd, scale: k } : undefined}
        />
      ) : (
      <>
      <View style={s.route}>
        {line ? <LineBadge line={line} mono /> : null}
        <Text style={s.station} numberOfLines={1} testID="eink-station">
          {station}
        </Text>
      </View>
      <Text style={s.direction} numberOfLines={1} testID="eink-direction">
        {direction ? `→ ${direction}` : "↔ Les deux directions"}
      </Text>

      {off ? (
        <View style={s.center} testID="eink-screen-off">
          <Text style={s.offTitle}>{view.quiet_now ? "Heures calmes" : "Écran éteint"}</Text>
          <Text style={s.offSub}>
            {view.quiet_now ? `Reprise à ${view.quiet_end}` : "Activez l'écran pour afficher les départs"}
          </Text>
        </View>
      ) : unavailableStatus || !view || view.next_minutes == null ? (
        <View style={s.unavailable}>
          {/* V11 (C04) : une seule phrase claire, plus de « — min » ni de « Partir dans — » */}
          <Text style={s.status} testID="eink-status">
            {unavailableStatus ?? "Pas de départ pour l’instant"}
          </Text>
        </View>
      ) : (
        <View style={s.guidance}>
          <View style={s.recommended}>
            <Text style={s.big} testID="eink-next-minutes">
              {view.next_minutes} min
            </Text>
            <View style={{ gap: 3 }}>
              <Text style={s.label}>Prochain {line?.mode === "rer" ? "RER" : line?.mode === "train" ? "train" : line?.mode === "bus" ? "bus" : line?.mode === "tram" ? "tram" : "métro"}</Text>
              <Text style={s.depTime} testID="eink-next-time">
                {view.next_time}
              </Text>
            </View>
          </View>
          {t?.walking && view.leave_in_minutes != null ? (
            <Text style={s.leave} testID="eink-leave-in">
              {view.leave_in_minutes === 0 ? "Partez maintenant" : `Partir dans ${view.leave_in_minutes} min`}
            </Text>
          ) : null}
          {t?.departures && view.following && view.following.length ? (
            <Text style={s.then} testID="eink-following">
              Puis {view.following.join("   ·   ")}
            </Text>
          ) : null}
        </View>
      )}

      <View style={s.separator} />
      <View style={s.footer}>
        {unavailableStatus ? (
          // V11 (C04) : l'heure ne dépend pas des transports : elle reste affichée (heure du téléphone, à Paris)
          <Text style={s.clock} testID="eink-clock">{view?.time ?? localTime()}</Text>
        ) : (
          <Text style={s.clock} testID="eink-clock" numberOfLines={1}>
            {t?.time && !off ? view?.time : ""}
            {t?.time && !off && view && view.city !== "Paris" ? <Text style={s.city}> {view.city}</Text> : null}
          </Text>
        )}
        {!unavailableStatus && !off && t?.weather && view?.weather ? <WeatherFooter view={view} hourlyMax={hourlyMax} /> : null}
      </View>
      </>
      )}
      {view && !editor && !unavailableStatus && batteryShown(view.battery_display, view.battery?.level) ? (
        <EinkBattery level={view.battery!.level!} shape={device?.battery_style} percent={device?.battery_percent} />
      ) : null}
      </View>
      </EinkInvert>
      {/* V13 (09/12) : plus de trait noir autour de l'écran — au mur, le bois touche directement l'écran ; ce trait
          (d'abord dans le cadre, puis par-dessus) laissait des bords blancs ou noirs irréguliers sur les côtés */}
    </View>
  );
}

const DESIGN_W = 345;
const NIGHT_ICON: Record<string, string> = {
  sun: "sun",
  "cloud-sun": "cloud-sun",
  cloud: "cloud",
  fog: "cloud-fog",
  rain: "cloud-rain",
  snow: "cloud-snow",
  storm: "cloud-lightning",
};
const DESIGN_H = 207;

const ICON: Record<string, any> = {
  sun: "sun",
  "cloud-sun": "cloud-sun",
  cloud: "cloud",
  fog: "cloud-fog",
  rain: "cloud-rain",
  snow: "cloud-snow",
  storm: "cloud-lightning",
};

function Chunk({ label, icon, temp }: { label?: string; icon?: string; temp: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.weather}>
      {label ? <Text style={s.wxLabel}>{label}</Text> : null}
      <Lucide name={ICON[icon ?? "sun"] ?? "sun"} size={14} color={colors.einkInk} />
      <Text style={s.temp}>{temp}</Text>
    </View>
  );
}

function WeatherFooter({ view, hourlyMax }: { view: DashboardView; hourlyMax: number }) {
  const s = useStyles();
  const w = view.weather!;
  const mode = view.weather_mode;
  let body: React.ReactNode;
  if (mode === "day" && w.day) body = <Chunk label="Auj." icon={w.day.icon} temp={`${w.day.min}° / ${w.day.max}°`} />;
  else if (mode === "halves" && w.halves?.length)
    body = w.halves.map((h, i) => <Chunk key={i} label={i === 0 ? "Matin" : "Ap.-midi"} icon={h.icon} temp={`${h.temperature}°`} />);
  else if (mode === "hourly" && w.hourly?.length)
    body = w.hourly.slice(0, hourlyMax).map((h, i) => <Chunk key={i} label={h.label} icon={h.icon} temp={`${h.temperature}°`} />);
  else body = <Chunk icon={w.icon ?? weatherIcon(w.weather_code)} temp={`${w.temperature}°`} />;
  return (
    <View style={s.weatherRow} testID="eink-weather">
      {body}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  weatherRow: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  wxLabel: { fontFamily: inkFonts.regular, fontSize: 11, color: c.einkInk },
  city: { fontFamily: inkFonts.regular, fontSize: 11, color: c.einkInk },
  frame: {
    width: "100%",
    aspectRatio: 800 / 480,
    backgroundColor: c.einkBg,
    borderRadius: 20,
    overflow: "hidden",
  },
  canvas: { position: "absolute", width: DESIGN_W, height: DESIGN_H, padding: 15 },
  picture: { position: "absolute", left: 0, top: 0, width: DESIGN_W, height: DESIGN_H },
  night: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  pill: { position: "absolute", top: -11, alignSelf: "center", height: 13, borderRadius: 6.5, paddingHorizontal: 6, justifyContent: "center", maxWidth: 230 },
  pillText: { fontFamily: inkFonts.semibold, fontSize: 6.5 },
  awayTitle: { fontFamily: inkFonts.bold, fontSize: 22, color: c.einkInk },
  nightTime: { fontFamily: inkFonts.bold, fontSize: 64, lineHeight: 70, letterSpacing: -3, color: c.einkInk },
  nightDate: { fontFamily: inkFonts.regular, fontSize: 14, color: c.einkInk },
  nightWake: { position: "absolute", bottom: 0, fontFamily: inkFonts.regular, fontSize: 11, color: c.einkInk },
  route: { flexDirection: "row", alignItems: "center", gap: 8, height: 24 },
  station: { flex: 1, fontFamily: inkFonts.semibold, fontSize: 16, color: c.einkInk },
  direction: { fontFamily: inkFonts.regular, fontSize: 13, lineHeight: 19, color: c.einkInk },
  guidance: { flex: 1, justifyContent: "flex-start", overflow: "hidden" },
  recommended: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", height: 56 },
  big: { fontFamily: inkFonts.bold, fontSize: 48, lineHeight: 56, letterSpacing: -2, color: c.einkInk },
  label: { fontFamily: inkFonts.regular, fontSize: 12, color: c.einkInk },
  depTime: { fontFamily: inkFonts.semibold, fontSize: 20, color: c.einkInk },
  leave: { fontFamily: inkFonts.semibold, fontSize: 20, lineHeight: 25, color: c.einkInk },
  then: { fontFamily: inkFonts.regular, fontSize: 13, lineHeight: 22, color: c.einkInk },
  unavailable: { flex: 1, justifyContent: "center", gap: 6 },
  dash: { fontFamily: inkFonts.semibold, fontSize: 32, color: c.einkInk },
  status: { fontFamily: inkFonts.semibold, fontSize: 20, lineHeight: 26, color: c.einkInk },
  small: { fontFamily: inkFonts.regular, fontSize: 13, color: c.einkInk },
  center: { flex: 1, justifyContent: "center", gap: 6 },
  offTitle: { fontFamily: inkFonts.semibold, fontSize: 28, color: c.einkInk },
  offSub: { fontFamily: inkFonts.regular, fontSize: 13, color: c.einkInk },
  separator: { height: 1, backgroundColor: c.einkInk },
  footer: { height: 24, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  clock: { fontFamily: inkFonts.semibold, fontSize: 14, color: c.einkInk, flexShrink: 1, marginRight: 8 },
  weather: { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 },
  temp: { fontFamily: inkFonts.regular, fontSize: 13, color: c.einkInk },
}));
