// Les raccourcis de la page Téléphone (V10, point 15) : quatre tuiles, juste une icône et le nom (src/shortcuts.ts).
// Un appui long soulève la tuile, le reste de la page s'efface, et un menu propose Changer (un autre raccourci à sa
// place), Déplacer (puis toucher la place voulue) ou Retirer (la place devient « Ajouter »). Le choix est gardé sur ce
// téléphone ; il n'y a plus de page Raccourcis dans les réglages.
// Ce que fait chaque tuile vient de l'appli ; « Me prévenir » et « Trafic » dépendent de l'accueil, qui les passe dans
// `ctx`. Une tuile « allumée » (rappel prévu, message sur l'objet, mode nuit…) prend sa couleur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from "react-native";

import { homeAddress, weatherIcon } from "@/src/api";
import type { Measurable } from "@/src/components/HomeTour";
import { Group, Row, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useAccount } from "@/src/account";
import { useLabo } from "@/src/labo";
import { MAX_SHORTCUTS, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts } from "@/src/shortcuts";
import { objectConfirm } from "@/src/phoneAlarm";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic, reduceMotionNow } from "@/src/a11y";

export type ShortcutCtx = {
  leave?: { sub: string; on: boolean; onPress: () => void };
  alerts?: { count: number; onOpen: () => void };
};
type Tile = { title: string; sub?: string; icon?: string; on?: boolean; onPress: () => void };


/** Les minutes d'ici la prochaine fois qu'il sera `hm` (« 07:00 »), au moins une. */
export function minutesUntil(hm: string, now = new Date()) {
  const [h, m] = hm.split(":").map(Number);
  const at = new Date(now);
  at.setHours(h || 0, m || 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return Math.max(1, Math.round((at.getTime() - now.getTime()) / 60000));
}

// V10.5 (accueil version C) : `solid` = quatre carrés pleins de couleur, le nom dessous ; on les choisit dans
// un appui long sur le raccourci, et seulement là (demandé par Malo)
export function PhoneShortcuts({ ctx = {}, testID = "phone-shortcuts", solid = false }: { ctx?: ShortcutCtx; testID?: string; solid?: boolean }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const [weather, setWeather] = useState(false);
  const [labo] = useLabo();
  const trip = useActiveTrip();
  const account = useAccount();
  const [all, save] = useShortcuts();
  const keys = all.filter((k) => shortcutAvailable(k, labo)).slice(0, MAX_SHORTCUTS); // un raccourci du Labo éteint disparaît
  const setKeys = (list: ShortcutKey[]) => save([...list, ...all.filter((k) => !shortcutAvailable(k, labo))]);
  const v = m.v;
  const go = (to: string) => router.push(to as any);
  const tap = (f: () => void) => () => {
    haptic("select");
    f();
  };
  // appui long : la tuile soulevée et son menu ; puis la liste pour en changer (ou en ajouter un) ; puis « Déplacer »
  const refs = useRef<Record<string, Measurable | null>>({});
  const [menu, setMenu] = useState<{ k: ShortcutKey; x: number; y: number; w: number; h: number } | null>(null);
  const [picker, setPicker] = useState<{ replace?: ShortcutKey } | null>(null);
  const [moving, setMoving] = useState<ShortcutKey | null>(null);
  const lift = (k: ShortcutKey) => {
    haptic("medium");
    setMoving(null);
    const r = refs.current[k];
    if (r) r.measureInWindow((x, y, w, h) => setMenu({ k, x, y, w, h }));
  };
  const rest = SHORTCUTS.filter((x) => !keys.includes(x.key) && shortcutAvailable(x.key, labo));
  const choose = (k: ShortcutKey) => {
    haptic("select");
    const was = picker?.replace;
    setPicker(null);
    setKeys(was ? keys.map((x) => (x === was ? k : x)) : [...keys, k]);
  };
  const moveTo = (k: ShortcutKey) => {
    haptic("select");
    if (moving && k !== moving) {
      const a = keys.indexOf(moving);
      const b = keys.indexOf(k);
      const next = [...keys];
      next[a] = k;
      next[b] = moving;
      setKeys(next);
    }
    setMoving(null);
  };

  const tile = (k: ShortcutKey): Tile => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "timetables":
        return { title: t(meta.short), onPress: () => go("/horaires?from=home") };
      case "home": {
        const place = m.device?.places?.find((p) => p.icon === "house") ?? m.device?.places?.[0];
        const a = place?.address ?? homeAddress(m.device);
        return {
          title: t(meta.short),
          onPress: () =>
            a
              ? router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${a.lon.toFixed(5)};${a.lat.toFixed(5)}`, name: place?.name ?? t("Domicile"), icon: "house", sub: a.label }) } } as any)
              : go("/itineraire?here=1&pick=to"),
        };
      }
      case "alerts": {
        const n = ctx.alerts?.count ?? 0;
        return { title: t(meta.short), onPress: () => (n && ctx.alerts ? ctx.alerts.onOpen() : go("/reglages/notifications?from=home")) };
      }
      case "leave":
        return { title: t(meta.short), on: ctx.leave?.on, onPress: () => (ctx.leave ? ctx.leave.onPress() : go("/reglages/notifications?from=home")) };
      case "map":
        return { title: t(meta.short), onPress: () => go("/carte?want=lines") };
      case "share":
        return { title: t(meta.short), on: !!trip, onPress: () => (trip ? shareActiveTrip(account.data?.name ?? "").catch(() => undefined) : go("/itineraire?here=1")) };
      case "message":
        return { title: t(meta.short), on: !!m.device?.message?.text, onPress: () => go("/reglages/message?from=home") };
      case "night": {
        const left = v?.pause_minutes_left ?? null;
        const end = m.profile?.quiet_end || "07:00";
        return { title: t(meta.short), on: left != null, onPress: tap(() => m.pause(left != null ? 0 : minutesUntil(end))) };
      }
      case "alarm": {
        const next = (v?.alarms ?? []).filter((a) => a.enabled && a.next_in_minutes != null).sort((a, b) => (a.next_in_minutes ?? 0) - (b.next_in_minutes ?? 0))[0];
        // V11 (D28) : la tuile lit la même confirmation que la page Réveils (l'objet a-t-il reçu la liste ?)
        const c = next ? objectConfirm(m.device) : null;
        const sub = next ? `${next.time.replace(/^0(\d)/, "$1")}${c ? (c.ok ? " · sur l’objet ✓" : " · envoi…") : ""}` : undefined;
        return { title: t(meta.short), sub, onPress: () => go(next?.id ? `/reglages/reveils?from=home&edit=${encodeURIComponent(next.id)}` : "/reglages/reveils?from=home") };
      }
      case "weather": {
        const wx = v?.weather;
        return { title: t(meta.short), icon: wx ? weatherIcon(wx.weather_code) : undefined, onPress: () => setWeather(true) };
      }
      case "velib":
        return { title: t(meta.short), onPress: () => go("/carte?want=lines&layer=velib") };
      case "board":
        return { title: t(meta.short), onPress: () => go("/reglages/tableau?from=home") };
      case "walk":
        return { title: t(meta.short), onPress: () => go("/reglages/marche?from=home") };
      case "widgets":
        return { title: t(meta.short), onPress: () => go("/widgets?from=home") };
    }
  };
  const card = (k: ShortcutKey, extra?: { ring?: string; style?: StyleProp<ViewStyle>; still?: boolean }) => {
    const meta = shortcutMeta(k);
    const x = tile(k);
    return (
      <PhoneCard
        testID={extra?.still ? `phone-${k}-lifted` : `phone-${k}`}
        icon={x.icon ?? meta.icon}
        tint={meta.tint}
        title={x.title}
        sub={x.sub}
        on={x.on}
        ring={extra?.ring}
        style={extra?.style}
        onPress={extra?.still ? undefined : moving ? () => moveTo(k) : x.onPress}
        onLongPress={extra?.still ? undefined : () => lift(k)}
      />
    );
  };

  if (solid)
    return (
      <>
        <View style={s.solidRow} testID={testID}>
          {keys.map((k) => {
            const meta = shortcutMeta(k);
            const x = tile(k);
            return (
              // V10.5 : un appui long ouvre la liste pour changer ce raccourci (le seul moyen de les changer)
              <PressableScale key={k} testID={`phone-${k}`} onPress={x.onPress} onLongPress={() => (haptic("medium"), setPicker({ replace: k }))} scaleTo={0.94} style={s.solidCell}>
                <View style={[s.solidTile, { backgroundColor: meta.tint }, x.on && { borderWidth: 3, borderColor: colors.onSurface }]}>
                  <Lucide name={(x.icon ?? meta.icon) as any} size={24} color="#FFFFFF" />
                </View>
                <Text style={s.solidLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{x.title}</Text>
              </PressableScale>
            );
          })}
        </View>
      <Sheet visible={!!picker} title={t(picker?.replace ? "Changer de raccourci" : "Ajouter un raccourci")} onClose={() => setPicker(null)} testID="shortcut-picker">
        {rest.length ? (
          <Group>
            {rest.map((x) => (
              <Row key={x.key} testID={`shortcut-pick-${x.key}`} icon={x.icon} tint={x.tint} label={x.label} sub={x.sub} chevron={false} onPress={() => choose(x.key)} />
            ))}
          </Group>
        ) : null}
      </Sheet>
        {keys.includes("weather") ? <WeatherSheet visible={weather} onClose={() => setWeather(false)} cardBg={g.card} /> : null}
      </>
    );
  return (
    <>
      {moving ? (
        <View style={s.moveHint} testID={`${testID}-moving`}>
          <Lucide name="move" size={15} color={colors.muted} />
          <Text style={s.moveText} numberOfLines={1}>{t("Touchez la place où le mettre")}</Text>
          <Pressable onPress={() => setMoving(null)} hitSlop={8} testID={`${testID}-moving-cancel`}>
            <Text style={[s.moveCancel, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={s.grid} testID={testID}>
        {keys.map((k) => (
          <View key={k} ref={(r: any) => { refs.current[k] = r; }} collapsable={false} style={s.cell}>
            {card(k, { ring: moving === k ? colors.brandPrimary : undefined })}
          </View>
        ))}
        {keys.length < MAX_SHORTCUTS ? (
          <View style={s.cell}>
            <PressableScale testID={`${testID}-add`} onPress={() => (setMoving(null), setPicker({}))} scaleTo={0.96} style={[s.card, s.add, { borderColor: colors.muted }]}>
              <View style={s.icon}>
                <Lucide name="plus" size={20} color={colors.muted} />
              </View>
              <Text style={[s.title, { color: colors.muted }]} numberOfLines={1}>
                {t("Ajouter")}
              </Text>
            </PressableScale>
          </View>
        ) : null}
      </View>
      <LiftMenu
        anchor={menu}
        tile={menu ? card(menu.k, { still: true, style: { flex: 1 } }) : null}
        onClose={() => setMenu(null)}
        onSelect={(what) => {
          const k = menu!.k;
          setMenu(null);
          if (what === "change") setPicker({ replace: k });
          else if (what === "move") setMoving(k);
          else {
            haptic("select");
            setKeys(keys.filter((x) => x !== k));
          }
        }}
      />
      <Sheet visible={!!picker} title={t(picker?.replace ? "Changer de raccourci" : "Ajouter un raccourci")} onClose={() => setPicker(null)} testID="shortcut-picker">
        {rest.length ? (
          <Group>
            {rest.map((x) => (
              <Row key={x.key} testID={`shortcut-pick-${x.key}`} icon={x.icon} tint={x.tint} label={x.label} sub={x.sub} chevron={false} onPress={() => choose(x.key)} />
            ))}
          </Group>
        ) : null}
      </Sheet>
      {keys.includes("weather") ? <WeatherSheet visible={weather} onClose={() => setWeather(false)} cardBg={g.card} /> : null}
    </>
  );
}

// L'appui long : la page s'efface, la tuile reste à sa place un peu soulevée, le menu juste dessous (ou dessus s'il
// n'y a pas la place)
function LiftMenu({ anchor, tile, onSelect, onClose }: { anchor: { x: number; y: number; w: number; h: number } | null; tile: React.ReactNode; onSelect: (what: "change" | "move" | "remove") => void; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const win = useWindowDimensions();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!anchor) return;
    a.setValue(reduceMotionNow() ? 1 : 0);
    Animated.timing(a, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [anchor, a]);
  if (!anchor) return null;
  const W = Math.max(anchor.w + 40, 232);
  const H = 3 * 52;
  const left = Math.max(12, Math.min(anchor.x, win.width - W - 12));
  const below = anchor.y + anchor.h + 12 + H + 24 < win.height;
  const top = below ? anchor.y + anchor.h + 12 : Math.max(24, anchor.y - 12 - H);
  const items: { key: "change" | "move" | "remove"; label: string; icon: string; danger?: boolean }[] = [
    { key: "change", label: "Changer", icon: "replace" },
    { key: "move", label: "Déplacer", icon: "move" },
    { key: "remove", label: "Retirer", icon: "trash-2", danger: true },
  ];
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} testID="shortcut-menu-backdrop">
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: g.page, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0, 0.86] }) }]} />
        <Animated.View
          pointerEvents="none"
          style={[s.lifted, { left: anchor.x, top: anchor.y, width: anchor.w, height: anchor.h, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }] }]}
        >
          {tile}
        </Animated.View>
        <Animated.View
          testID="shortcut-menu"
          style={[
            s.menu,
            { left, top, width: W, backgroundColor: scheme === "dark" ? "#2C2C2E" : "#FFFFFF" },
            { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [below ? -8 : 8, 0] }) }, { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] },
          ]}
        >
          {items.map((o, i) => (
            <Pressable
              key={o.key}
              testID={`shortcut-menu-${o.key}`}
              onPress={() => onSelect(o.key)}
              style={({ pressed }: { pressed: boolean }) => [s.menuItem, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }, pressed && { backgroundColor: colors.surfaceTertiary }]}
            >
              <Text style={[s.menuLabel, o.danger && { color: "#FF3B30" }]} numberOfLines={1}>
                {t(o.label)}
              </Text>
              <Lucide name={o.icon as any} size={19} color={o.danger ? "#FF3B30" : colors.onSurface} />
            </Pressable>
          ))}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

export function PhoneCard({ icon, tint, title, sub, on, ring, onPress, onLongPress, testID, style }: { icon: string; tint: string; title: string; sub?: string; on?: boolean; ring?: string; onPress?: () => void; onLongPress?: () => void; testID: string; style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale testID={testID} onPress={onPress} onLongPress={onLongPress} disabled={!onPress && !onLongPress} scaleTo={0.96} style={[s.card, { backgroundColor: on ? tint : g.card }, ring ? { borderColor: ring } : null, style]}>
      <View style={[s.icon, { backgroundColor: on ? "rgba(255,255,255,0.25)" : tint }]}>
        <Lucide name={icon as any} size={18} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.title, on && { color: "#FFFFFF" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {title}
        </Text>
        {sub ? (
          <Text style={[s.sub, on && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

// « Météo de l'heure » : maintenant, la pluie à venir, puis les huit prochaines heures
function WeatherSheet({ visible, onClose, cardBg }: { visible: boolean; onClose: () => void; cardBg: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const m = useMetro();
  const wx = m.v?.weather;
  return (
    <Sheet visible={visible} title={t("Météo de l’heure")} onClose={onClose} testID="weather-sheet">
      {wx ? (
        <View style={{ gap: 14, paddingBottom: 6 }}>
          <View style={s.wxNow}>
            <Lucide name={weatherIcon(wx.weather_code)} size={40} color={colors.onSurface} />
            <Text style={s.wxTemp}>{`${Math.round(wx.temperature)}°`}</Text>
            {wx.day ? <Text style={s.wxDay}>{`${wx.day.min}° / ${wx.day.max}°`}</Text> : null}
          </View>
          <Text style={s.wxRain}>{t(wx.precip ?? "Pas de pluie dans les 12 heures")}</Text>
          {wx.hourly?.length ? (
            <View style={[s.wxHours, { backgroundColor: cardBg }]} testID="weather-hours">
              {wx.hourly.slice(0, 8).map((h, i) => (
                <View key={i} style={s.wxHour}>
                  <Text style={s.wxLabel}>{h.label ?? ""}</Text>
                  <Lucide name={weatherIcon(h.weather_code)} size={20} color={colors.onSurface} />
                  <Text style={s.wxHourTemp}>{`${Math.round(h.temperature)}°`}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={s.wxRain}>{t("La météo arrive dès que l’objet a une adresse.")}</Text>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  solidRow: { flexDirection: "row", gap: 10 },
  solidCell: { flex: 1, alignItems: "center", gap: 8 },
  solidTile: { width: 50, height: 50, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  solidLabel: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface, opacity: 0.82, textAlign: "center" },
  cell: { flexBasis: "45%", flexGrow: 1, minWidth: 0 },
  card: { flexGrow: 1, minHeight: 62, borderRadius: radii.tile, borderWidth: 1.5, borderColor: "transparent", paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  add: { borderStyle: "dashed", backgroundColor: "transparent" },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  moveHint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, marginBottom: -2 },
  moveText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  moveCancel: { fontFamily: fonts.semibold, fontSize: 14.5, paddingVertical: 4, paddingLeft: 8 },
  lifted: { position: "absolute", borderRadius: radii.tile, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  menu: { position: "absolute", borderRadius: 14, overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  menuItem: { height: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  menuLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  wxNow: { flexDirection: "row", alignItems: "center", gap: 12 },
  wxTemp: { fontFamily: fonts.semibold, fontSize: 40, color: c.onSurface, fontVariant: ["tabular-nums"] },
  wxDay: { marginLeft: "auto", fontFamily: fonts.regular, fontSize: 16, color: c.muted, fontVariant: ["tabular-nums"] },
  wxRain: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  wxHours: { flexDirection: "row", borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6 },
  wxHour: { flex: 1, alignItems: "center", gap: 6 },
  wxLabel: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  wxHourTemp: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
