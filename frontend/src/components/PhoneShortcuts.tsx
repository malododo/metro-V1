// Les raccourcis de la page Téléphone (V10, point 15) : quatre tuiles, juste une icône et le nom (src/shortcuts.ts).
// Un appui long soulève la tuile, le reste de la page s'efface, et un menu propose Changer (un autre raccourci à sa
// place), Déplacer (puis toucher la place voulue) ou Retirer (la place devient « Ajouter »). Le choix est gardé sur ce
// téléphone ; il n'y a plus de page Raccourcis dans les réglages.
// Ce que fait chaque tuile vient de l'appli ; « Me prévenir » et « Trafic » dépendent de l'accueil, qui les passe dans
// `ctx`. Une tuile « allumée » (rappel prévu, message sur l'objet, mode nuit…) prend sa couleur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, LayoutAnimation, Modal, PanResponder, Pressable, StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from "react-native";

import { Alert, homeAddress, TransitEntry, weatherIcon } from "@/src/api";
import { hm } from "@/src/agenda";
import { MiniMap } from "@/src/components/MiniMap";
import type { Measurable } from "@/src/components/HomeTour";
import { Group, Row, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useAccount } from "@/src/account";
import { useLabo } from "@/src/labo";
import { GRAND_KEY, MAX_SHORTCUTS, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts, useStoredList, WIDE_KEY } from "@/src/shortcuts";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic, reduceMotionNow } from "@/src/a11y";

// V11 suite, point 8 : une perturbation en deux mots, dans un raccourci « Trafic » agrandi
const ALERT_SHORT = ["info", "perturbée", "très perturbée", "interrompue"];

export type ShortcutCtx = {
  leave?: { sub: string; on: boolean; onPress: () => void };
  alerts?: { count: number; onOpen: () => void; list?: Alert[] };
  lastMetro?: { at: string; on: boolean; onPress: () => void }; // V11 suite, point 6 : « Dernier métro »
  offline?: boolean; // V11 (D22) : sans réseau, ce qui ne marche pas (Trafic) est grisé
};
type Tile = { title: string; sub?: string; icon?: string; on?: boolean; onPress: () => void };


/** V11 suite, point 7 : une tuile qui grandit, rétrécit, bouge ou s'en va — toutes les tuiles se replacent ensemble,
 * d'un seul ressort (rien, si « Réduire les animations » est allumé). */
export function springLayout() {
  if (reduceMotionNow()) return;
  LayoutAnimation.configureNext({
    duration: 380,
    create: { type: "easeInEaseOut", property: "opacity", duration: 220 },
    update: { type: "spring", springDamping: 0.82 },
    delete: { type: "easeInEaseOut", property: "scaleXY", duration: 200 },
  });
}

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
  const [wideRaw, saveWide] = useStoredList(WIDE_KEY.phone, []);
  const wide = wideRaw as ShortcutKey[];
  const keys = all.filter((k) => shortcutAvailable(k, labo)).slice(0, MAX_SHORTCUTS); // un raccourci du Labo éteint disparaît
  const setKeys = (list: ShortcutKey[]) => {
    springLayout(); // V11 suite, point 7 : les autres se replacent en douceur
    save([...list, ...all.filter((k) => !shortcutAvailable(k, labo))]);
  };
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
      case "weather": {
        const wx = v?.weather;
        return { title: t(meta.short), icon: wx ? weatherIcon(wx.weather_code) : undefined, onPress: () => setWeather(true) };
      }
      case "lastmetro":
        return { title: t(meta.short), on: !!ctx.lastMetro?.on, onPress: tap(() => ctx.lastMetro?.onPress()) };
      case "velib":
        return { title: t(meta.short), onPress: () => go("/carte?want=lines&layer=velib") };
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

  // V11 (D18) : Mes transports — des carrés de couleur, le nom dessous ; un raccourci agrandi prend deux places et porte
  // son nom dedans. Appui long : le menu (Changer, Déplacer, Retirer) et le coin à tirer. Quatre places au plus.
  // V11 suite, points 7 et 8 : trois tailles — normal (une place), large (deux places, la réponse tout de suite) et grand
  // (deux places, deux fois plus haut : un petit tableau). Quatre places au plus ; agrandir pousse le voisin.
  const [grandRaw, saveGrand] = useStoredList(GRAND_KEY, []);
  const grand = grandRaw as ShortcutKey[];
  const sizeOf = (k: ShortcutKey): 0 | 1 | 2 => (grand.includes(k) ? 2 : wide.includes(k) ? 1 : 0);
  const units = (k: ShortcutKey) => (sizeOf(k) ? 2 : 1);
  const used = keys.reduce((n, k) => n + units(k), 0);
  const setSize = (k: ShortcutKey, size: 0 | 1 | 2) => {
    springLayout();
    const nextWide = size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k);
    const nextGrand = size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k);
    if (size) {
      // plus assez de place : le voisin dans lequel il s'agrandit laisse la sienne (il n'est pas supprimé, seulement retiré)
      let list = [...keys];
      const cost = (l: ShortcutKey[]) => l.reduce((n, x) => n + (nextWide.includes(x) || nextGrand.includes(x) ? 2 : 1), 0);
      while (cost(list) > MAX_SHORTCUTS && list.length > 1) {
        const at = list.indexOf(k);
        const drop = list[at + 1] ?? list[at - 1];
        if (!drop) break;
        list = list.filter((x) => x !== drop);
      }
      if (list.length !== keys.length) setKeys(list);
    }
    saveWide(nextWide);
    saveGrand(nextGrand);
  };
  // ce qu'un raccourci agrandi dit tout de suite (maquette « Un raccourci agrandi montre plus », validée)
  const first = (v?.transit ?? []).find((e) => e.visible !== false && e.state === "ok" && e.minutes != null);
  const lines = (v?.transit ?? []).filter((e) => e.visible !== false).slice(0, 3);
  const alertList = ctx.alerts?.list ?? [];
  const rich = (k: ShortcutKey): { head: string; sub: string } => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "leave": {
        if (!first || first.leave == null) return { head: t(meta.short), sub: ctx.leave?.sub ?? t(meta.sub) };
        const at = hm(Date.now() + Math.max(0, first.leave) * 60000);
        return { head: first.leave <= 0 ? t("Partez maintenant") : `${t("Dans")} ${first.leave} min`, sub: ctx.leave?.on ? ctx.leave.sub : `${t("Partez à")} ${at}` };
      }
      case "alerts": {
        const n = ctx.alerts?.count ?? 0;
        if (!n) return { head: t("Trafic normal"), sub: t("Sur vos lignes") };
        const a = alertList[0];
        const codes = a?.line_codes?.length ? a.line_codes.join(", ") : "";
        return { head: n > 1 ? `${n} ${t("perturbations")}` : codes ? `${codes} ${t(ALERT_SHORT[a?.level ?? 1])}` : t("Perturbation"), sub: a?.title ?? "" };
      }
      case "timetables":
        return first ? { head: `${first.line.code} · ${first.time ?? `${first.minutes} min`}`, sub: first.following?.length ? `${t("puis")} ${first.following.slice(0, 2).join(" · ")}` : first.station } : { head: t(meta.short), sub: t(meta.sub) };
      case "map":
        return { head: t(meta.short), sub: first?.station ?? t("Autour de vous") };
      case "weather": {
        const wx = v?.weather;
        return wx ? { head: `${Math.round(wx.temperature)}°`, sub: t(wx.precip ?? "Pas de pluie dans les 12 heures") } : { head: t(meta.short), sub: t(meta.sub) };
      }
      case "lastmetro":
        return { head: ctx.lastMetro ? `${t("Vers")} ${ctx.lastMetro.at}` : t(meta.short), sub: ctx.lastMetro?.on ? t("Rappel 30 min avant ✓") : t("Toucher : rappel 30 min avant") };
      case "walk": {
        const p = m.profile;
        const w = p?.station ? Math.max(1, p.walk_auto + p.walk_adjust) : null;
        return { head: w != null ? `${w} min` : t(meta.short), sub: t("Temps de marche") };
      }
      case "home": {
        const place = m.device?.places?.find((x) => x.icon === "house") ?? m.device?.places?.[0];
        return { head: t(meta.short), sub: place?.name ?? t("L’itinéraire depuis là où vous êtes") };
      }
      default:
        return { head: t(meta.short), sub: t(meta.sub) };
    }
  };
  // en grand : un petit tableau (maquette « Grand (4 places) » : l'icône et le nom en haut, la réponse au milieu,
  // le détail en bas ; la carte remplit toute la tuile)
  const dot = (e: TransitEntry, d = 16, ring = false) => (
    <View key={e.id} style={[{ width: d, height: d, borderRadius: d / 2, backgroundColor: e.line.color ?? "#1C1C1E", alignItems: "center", justifyContent: "center" }, ring && { borderWidth: 2, borderColor: "#FFFFFF", width: d + 4, height: d + 4, borderRadius: d / 2 + 2 }]}>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: d * 0.56, lineHeight: d * 0.7, color: e.line.text_color ?? "#FFFFFF" }}>{e.line.code}</Text>
    </View>
  );
  const grandBody = (k: ShortcutKey) => {
    if (k === "leave" && first && first.leave != null) {
      const at = hm(Date.now() + Math.max(0, first.leave) * 60000);
      return (
        <>
          {first.leave <= 0 ? (
            <Text style={s.grandHead} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t("Partez")}</Text>
          ) : (
            <Text style={s.grandBig} numberOfLines={1}>
              {String(first.leave)}
              <Text style={s.grandBigUnit}> min</Text>
            </Text>
          )}
          <Text style={s.grandFoot} numberOfLines={1}>{`${t("Partez à")} ${at} · ${first.line.code} ${first.station}`}</Text>
        </>
      );
    }
    if (k === "alerts" && lines.length) {
      const bad = lines.filter((e) => alertList.some((a) => a.line_codes?.includes(e.line.code)));
      const ok = lines.filter((e) => !bad.includes(e));
      const and = (xs: TransitEntry[]) => xs.map((e) => e.line.code).join(xs.length === 2 ? ` ${t("et")} ` : ", ");
      const level = alertList.find((a) => a.line_codes?.includes(bad[0]?.line.code ?? ""))?.level ?? 1;
      return (
        <>
          <View style={{ flexDirection: "row", gap: 4 }}>{lines.map((e) => dot(e, 16, true))}</View>
          <Text style={s.grandLines} numberOfLines={2}>
            {bad.length ? `${and(bad)} : ${t(ALERT_SHORT[level])}` : t("Trafic normal")}
            {bad.length && ok.length ? <Text style={{ opacity: 0.85, fontFamily: fonts.medium }}>{`\n${and(ok)} : ${t("normal")}`}</Text> : null}
          </Text>
        </>
      );
    }
    if (k === "timetables" && lines.length) {
      const two = lines.slice(0, 2);
      return (
        <>
          <View style={{ gap: 3 }}>
            {two.map((e) => (
              <View key={e.id} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                {dot(e, 14)}
                <Text style={s.grandLines} numberOfLines={1}>{[e.time, ...(e.following ?? []).slice(0, 1)].filter(Boolean).join(" · ")}</Text>
              </View>
            ))}
          </View>
          <Text style={[s.grandFoot, { opacity: 0.85 }]} numberOfLines={1}>{[...new Set(two.map((e) => e.station))].join(" · ")}</Text>
        </>
      );
    }
    const r = rich(k);
    return (
      <>
        <Text style={s.grandHead} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{r.head}</Text>
        <Text style={s.grandFoot} numberOfLines={1}>{r.sub}</Text>
      </>
    );
  };
  const solidTile = (k: ShortcutKey, still = false) => {
    const meta = shortcutMeta(k);
    const x = tile(k);
    const size = sizeOf(k);
    const ring = x.on && !still ? { borderWidth: 3, borderColor: colors.onSurface } : null;
    if (size === 2) {
      if (k === "map") {
        const place = m.device?.places?.[0]?.address ?? homeAddress(m.device);
        return (
          <View style={[s.solidTile, s.solidGrand, { backgroundColor: "#E9F0E6", padding: 0, overflow: "hidden" }, ring]}>
            {place ? (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <MiniMap at={{ lat: place.lat, lon: place.lon }} zoom={15} height={122} radius={0} labels={false} halo={false} />
              </View>
            ) : null}
            <View style={s.grandChip}>
              <Text style={s.grandChipText} numberOfLines={1}>{first?.station ?? t(x.title)}</Text>
            </View>
          </View>
        );
      }
      return (
        <View style={[s.solidTile, s.solidGrand, { backgroundColor: meta.tint }, ring]}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Lucide name={(x.icon ?? meta.icon) as any} size={20} color="#FFFFFF" />
            <Text style={s.grandTitle} numberOfLines={1}>{x.title}</Text>
          </View>
          {grandBody(k)}
        </View>
      );
    }
    if (size === 1) {
      const r = rich(k);
      return (
        <View style={[s.solidTile, s.solidWide, { backgroundColor: meta.tint }, ring]}>
          <Lucide name={(x.icon ?? meta.icon) as any} size={22} color="#FFFFFF" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.solidWideText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{r.head}</Text>
            <Text style={s.solidWideSub} numberOfLines={1}>{r.sub}</Text>
          </View>
        </View>
      );
    }
    return (
      <View style={[s.solidTile, { backgroundColor: meta.tint }, ring]}>
        <Lucide name={(x.icon ?? meta.icon) as any} size={24} color="#FFFFFF" />
      </View>
    );
  };
  if (solid)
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
        <View style={s.solidRow} testID={testID}>
          {keys.map((k) => {
            const x = tile(k);
            const big = sizeOf(k) > 0;
            return (
              <PressableScale
                key={k}
                testID={`phone-${k}`}
                disabled={!!ctx.offline && k === "alerts" && !moving}
                onPress={moving ? () => moveTo(k) : x.onPress}
                onLongPress={() => lift(k)}
                scaleTo={0.94}
                style={[s.solidCell, { flex: big ? 2 : 1 }]}
              >
                <View ref={(r: any) => { refs.current[k] = r; }} collapsable={false} style={[{ width: big ? "100%" : undefined }, moving === k && { opacity: 0.55 }, ctx.offline && k === "alerts" && { opacity: 0.35 }]}>
                  {solidTile(k)}
                </View>
                {big ? null : <Text style={[s.solidLabel, ctx.offline && k === "alerts" && { opacity: 0.4 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{x.title}</Text>}
              </PressableScale>
            );
          })}
          {used < MAX_SHORTCUTS ? (
            <PressableScale testID={`${testID}-add`} onPress={() => (setMoving(null), setPicker({}))} scaleTo={0.94} style={[s.solidCell, { flex: MAX_SHORTCUTS - used }]}>
              <View style={[s.solidTile, s.solidAdd, { borderColor: colors.border }]}>
                <Lucide name="plus" size={22} color={colors.muted} />
              </View>
              <Text style={[s.solidLabel, { color: colors.muted }]} numberOfLines={1}>{t("Ajouter")}</Text>
            </PressableScale>
          ) : null}
        </View>
        <LiftMenu
          anchor={menu}
          radius={15}
          tile={menu ? <View style={{ flex: 1 }}>{solidTile(menu.k, true)}</View> : null}
          canRemove={keys.length > 1}
          resize={menu ? { size: sizeOf(menu.k), max: 2, onChange: (n) => (setMenu(null), setSize(menu.k, n)) } : undefined}
          onClose={() => setMenu(null)}
          onSelect={(what) => {
            const k = menu!.k;
            setMenu(null);
            if (what === "change") setPicker({ replace: k });
            else if (what === "move") setMoving(k);
            else if (keys.length > 1) {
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
// V11 (D18, maquettes « sc3-* ») : sur le raccourci soulevé, un petit coin en bas à droite ; on le tire vers la droite
// pour l'agrandir (deux places), vers la gauche pour le réduire (un toucher fait l'un ou l'autre). Pas d'icônes qui
// tremblent, pas de badges. « Retirer » est grisé s'il ne reste qu'un raccourci.
export function LiftMenu({ anchor, tile, onSelect, onClose, resize, canRemove = true, radius }: { anchor: { x: number; y: number; w: number; h: number } | null; tile: React.ReactNode; onSelect: (what: "change" | "move" | "remove") => void; onClose: () => void; resize?: { size: number; max: number; onChange: (size: 0 | 1 | 2) => void }; canRemove?: boolean; radius?: number }) {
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
  const live = useRef(resize);
  live.current = resize;
  // V11 suite, point 7 : la tuile soulevée s'étire sous le doigt quand on tire son coin, puis tout se pose d'un ressort
  const stretch = useRef(new Animated.Value(0)).current;
  const anchorW = useRef(0);
  anchorW.current = anchor?.w ?? 0;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          const w = anchorW.current;
          stretch.setValue(Math.max(-w * 0.4, Math.min(g.dx + Math.max(0, g.dy) * 0.6, w * 1.1)));
        },
        onPanResponderRelease: (_e, g) => {
          const r = live.current;
          Animated.spring(stretch, { toValue: 0, useNativeDriver: false, speed: 18, bounciness: 6 }).start();
          if (!r) return;
          haptic("medium");
          const up = Math.max(0, g.dy) > 40 && r.size >= 1; // vers le bas : la tuile large devient grande
          let next = r.size;
          if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) next = r.size >= r.max ? 0 : r.size + 1; // un toucher : la taille d'après
          else if (g.dx > 20 || up) next = Math.min(r.max, r.size + 1);
          else if (g.dx < -20) next = Math.max(0, r.size - 1);
          if (next !== r.size) r.onChange(next as 0 | 1 | 2);
        },
      }),
    [stretch],
  );
  if (!anchor) return null;
  const W = Math.max(Math.min(anchor.w, 260) + 40, 232);
  const H = 3 * 52;
  const left = Math.max(12, Math.min(anchor.x, win.width - W - 12));
  const below = anchor.y + anchor.h + 12 + H + 24 < win.height;
  const top = below ? anchor.y + anchor.h + 12 : Math.max(24, anchor.y - 12 - H);
  const items: { key: "change" | "move" | "remove"; label: string; icon: string; danger?: boolean }[] = [
    { key: "change", label: "Changer", icon: "arrow-up-down" },
    { key: "move", label: "Déplacer", icon: "move" },
    { key: "remove", label: "Retirer", icon: "trash-2", danger: true },
  ];
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} testID="shortcut-menu-backdrop">
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: g.page, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0, 0.86] }) }]} />
        <Animated.View
          pointerEvents="none"
          style={[s.lifted, radius != null && { borderRadius: radius }, { left: anchor.x, top: anchor.y, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }] }]}
        >
          <Animated.View style={{ width: Animated.add(anchor.w, stretch), height: anchor.h }}>{tile}</Animated.View>
        </Animated.View>
        {resize ? (
          <Animated.View
            {...pan.panHandlers}
            testID="shortcut-resize"
            accessibilityRole="button"
            accessibilityLabel={t(resize.size >= resize.max ? "Réduire" : "Agrandir")}
            style={[s.corner, { left: anchor.x + anchor.w - 18, top: anchor.y + anchor.h - 18, backgroundColor: scheme === "dark" ? "#3A3A3C" : "#FFFFFF", transform: [{ translateX: stretch }] }]}
          >
            <View style={[s.cornerMark, { borderColor: colors.brandPrimary }]} />
          </Animated.View>
        ) : null}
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
              onPress={() => (o.key === "remove" && !canRemove ? undefined : onSelect(o.key))}
              style={({ pressed }: { pressed: boolean }) => [s.menuItem, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }, pressed && { backgroundColor: colors.surfaceTertiary }, o.key === "remove" && !canRemove && { opacity: 0.35 }]}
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
export function WeatherSheet({ visible, onClose, cardBg }: { visible: boolean; onClose: () => void; cardBg: string }) {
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
  solidRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  solidCell: { flex: 1, alignItems: "center", gap: 8 },
  solidTile: { width: 50, height: 50, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  solidAdd: { borderWidth: 1.5, borderStyle: "dashed" },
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
  corner: { position: "absolute", width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 6 },
  cornerMark: { width: 10, height: 10, borderRightWidth: 2.5, borderBottomWidth: 2.5, borderBottomRightRadius: 3, marginLeft: -2, marginTop: -2 },
  solidWide: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, width: "100%" },
  solidWideText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFFFFF" },
  solidWideSub: { fontFamily: fonts.regular, fontSize: 12, color: "rgba(255,255,255,0.9)" },
  solidGrand: { width: "100%", height: 122, alignItems: "stretch", justifyContent: "space-between", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16 },
  grandTitle: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 12, color: "#FFFFFF" },
  grandHead: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 34, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandBig: { fontFamily: fonts.bold, fontSize: 38, lineHeight: 40, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandBigUnit: { fontFamily: fonts.bold, fontSize: 14, color: "#FFFFFF" },
  grandFoot: { fontFamily: fonts.semibold, fontSize: 12, color: "#FFFFFF" },
  grandLines: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandChip: { position: "absolute", left: 8, bottom: 8, maxWidth: "85%", backgroundColor: "#FFFFFF", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  grandChipText: { fontFamily: fonts.semibold, fontSize: 12, color: "#000000" },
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
