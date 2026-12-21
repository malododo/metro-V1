// V14 (ARCH-02) : la page Mes transports de l'accueil : une alerte, Autour de moi, mes lignes.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, LayoutAnimation, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/src/components/TText";
import { Rolling } from "@/src/components/Rolling";
import { orderLines, PhoneHome } from "@/src/phoneHome";
import { useLabo } from "@/src/labo";
import { hm } from "@/src/agenda";
import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { ALERT_COLORS, alertLabels, ALERT_LEVEL_LABEL, delayText, fetchAround } from "@/src/api";
import { TINT, useGrouped } from "@/src/components/IosList";
import { C as TC } from "@/src/components/ShortcutTiles";
import { t } from "@/src/i18n";
import { PressableScale } from "@/src/components/ui";
import { LineBadge } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, useTheme, ink } from "@/src/theme";
import { departureSentence, haptic, reduceMotionNow, useA11y } from "@/src/a11y";
import { DUR } from "@/src/motion";
import { quiet } from "@/src/quiet";
import { useStyles } from "@/src/home/styles";
import { Appear, clockIn, firstOfDay } from "@/src/home/parts";

// Entrée douce : chaque bloc arrive en fondu, légèrement de bas en haut, l'un après l'autre
// « État de vos lignes » (page Téléphone) : chaque ligne suivie, son état en direct (normal, perturbée, travaux à venir) —
// le détail complet que l'écran au mur, faute de place, ne peut pas donner.
// L'alerte trafic côté téléphone : rien à voir avec le bandeau noir de l'écran. Une carte « en direct » : la couleur de
// la gravité sur le côté, les vraies pastilles des lignes touchées, le message, et de quoi agir (un autre trajet, le
// détail, l'écarter).
export function PhoneAlert({ a, more, v, onOpen, onDismiss, onRoute }: { a: any; more: number; v: any; onOpen: () => void; onDismiss: () => void; onRoute: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const level = a.level ?? (a.kind === "travaux" ? 0 : 1);
  const tint = ALERT_COLORS[level];
  const lines = ((a.line_codes ?? []) as string[])
    .map((code) => ((v?.transit ?? []) as any[]).find((e) => e.line?.code === code)?.line ?? { id: code, code, color: tint, text_color: ink.white, mode: "metro" })
    .slice(0, 4);
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (a.upcoming || reduceMotionNow()) return; // « Réduire les animations » : le point ne pulse pas
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [a.upcoming, pulse]);
  const label = level >= 3 ? "Interrompu" : a.kind === "travaux" ? (a.upcoming ? "Travaux à venir" : "Travaux") : "Perturbation";
  return (
    <Pressable onPress={onOpen} style={({ pressed }: { pressed: boolean }) => [s.alert, { backgroundColor: g.card, opacity: pressed ? 0.9 : 1 }]} testID="moment-alert">
      <View style={[s.alertSide, { backgroundColor: tint }]} />
      <View style={{ flex: 1, gap: 8 }}>
        <View style={s.alertTop}>
          <View style={s.alertLive}>
            {!a.upcoming ? (
              <Animated.View style={[s.alertPulse, { backgroundColor: tint, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }]} />
            ) : null}
            <View style={[s.alertDot, { backgroundColor: tint }]} />
          </View>
          <Text style={[s.alertKind, { color: tint }]}>{t(label)}</Text>
          {lines.map((l: any) => (
            <LineBadge key={l.code} line={l} />
          ))}
          <View style={{ flex: 1 }} />
          {more > 0 ? <Text style={s.alertMore}>{`+${more}`}</Text> : null}
          <Pressable testID="dismiss-traffic-alert-button" onPress={onDismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("Masquer l’alerte")}>
            <Lucide name="x" size={18} color={colors.muted} />
          </Pressable>
        </View>
        <Text style={s.alertText} numberOfLines={3}>{a.short || a.text}</Text>
        <View style={s.alertActions}>
          <PressableScale testID="alert-route" onPress={onRoute} scaleTo={0.95} style={[s.alertBtn, { backgroundColor: tint }]}>
            <Lucide name="route" size={14} color={ink.white} />
            <Text style={[s.alertBtnText, { color: ink.white }]}>{t("Autre trajet")}</Text>
          </PressableScale>
          <PressableScale testID="alert-details" onPress={onOpen} scaleTo={0.95} style={[s.alertBtn, { backgroundColor: colors.surfaceTertiary }]}>
            <Text style={[s.alertBtnText, { color: colors.onSurface }]}>{t("Détails")}</Text>
          </PressableScale>
        </View>
      </View>
    </Pressable>
  );
}

// Autour de moi (7.0) : là où est le téléphone, les arrêts les plus proches et leurs prochains passages — sans rien
// régler, comme en arrivant dans un quartier qu'on ne connaît pas. La position n'est demandée qu'au premier toucher.
export function Around({ embedded = false }: { embedded?: boolean }) {
  const [a11y] = useA11y();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [perm, setPerm] = useState<"unknown" | "granted" | "denied">((globalThis as any).__STATIC ? "granted" : "unknown");
  // V11 (D03) : un seul toucher suffit. « Recherche de votre position… » s'affiche aussitôt ; un 2ᵉ toucher pendant la
  // recherche ne relance rien ; au bout de 10 s : « Réessayer » (avant : rien ne bougeait, on touchait 3 ou 4 fois).
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const busyRef = useRef(false);
  const locate = useCallback(async (ask: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSlow(false);
    if (ask) setBusy(true);
    try {
      const p = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
      if (!p.granted) {
        if (ask && p.canAskAgain === false) Linking.openSettings().catch(quiet("dashboard:1432")); // refusée pour de bon : la page du téléphone
        return setPerm(ask || p.status === "denied" ? "denied" : "unknown");
      }
      setPerm("granted");
      setBusy(true);
      const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 }).catch(() => null);
      if (last) setPos({ lat: last.coords.latitude, lon: last.coords.longitude }); // tout de suite, puis la position précise
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((ok) => setTimeout(() => ok(null), 10000)),
      ]);
      if (fresh) setPos({ lat: fresh.coords.latitude, lon: fresh.coords.longitude });
      else if (!last) setSlow(true);
    } catch {
      setSlow(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    locate(false);
  }, [locate]);
  const q = useQuery({
    queryKey: ["around", pos ? Math.round(pos.lat * 1000) : 0, pos ? Math.round(pos.lon * 1000) : 0],
    enabled: !!pos,
    queryFn: () => fetchAround(pos!.lat, pos!.lon),
    refetchInterval: 60000,
    staleTime: 30000,
  });
  const sts = q.data?.stations ?? [];
  // 8.0 : replié par défaut, en une ligne (la station la plus proche, ses lignes, le prochain passage) ; on le déplie
  // d'un toucher. Il prenait toute la page alors qu'on n'en a pas besoin à chaque fois.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    storage.getItem("around_open", "").then((v) => setOpen(String(v) === "1")).catch(quiet("dashboard:1467"));
  }, []);
  const toggle = () => {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(LayoutAnimation.create(DUR.small, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    haptic("select");
    setOpen((o) => {
      storage.setItem("around_open", o ? "0" : "1").catch(quiet("dashboard:1473"));
      return !o;
    });
  };
  const first = sts[0];
  const soon = first ? Math.min(...first.lines.flatMap((l) => l.directions.flatMap((d) => d.minutes.slice(0, 1))), 999) : 999;
  const badges = first ? first.lines.map((l) => l.line).filter((l, i, all) => all.findIndex((x) => x.id === l.id) === i).slice(0, 4) : [];
  return (
    <Appear delay={30}>
      <View style={[s.lines, { backgroundColor: embedded ? "transparent" : g.card }]} testID="phone-around">
        <Pressable onPress={busy ? undefined : slow ? () => locate(true) : perm === "granted" ? toggle : () => locate(true)} style={[s.aroundBar, embedded && s.aroundBarC]} testID="around-toggle">
          {embedded ? (
            <View style={s.aroundIconC}><Lucide name="navigation" size={19} color={colors.brandPrimary} /></View>
          ) : (
            <View style={[s.aroundIcon, { backgroundColor: colors.brandHalo }]}>
              <Lucide name="navigation" size={15} color={colors.brandPrimary} />
            </View>
          )}
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[s.aroundTitle, embedded && s.lineNameC]} numberOfLines={1}>{t("Autour de moi")}</Text>
            {busy && !pos ? (
              <Text style={[s.lineState, { color: colors.brandPrimary }]} numberOfLines={1}>{t("Recherche de votre position…")}</Text>
            ) : slow && !pos ? (
              <Text style={s.lineState} numberOfLines={1}>{t("Position introuvable pour l’instant")}</Text>
            ) : perm === "denied" ? (
              <Text style={s.lineState} numberOfLines={1}>{t("La position est coupée pour OptiGo")}</Text>
            ) : perm !== "granted" ? (
              <Text style={s.lineState} numberOfLines={1}>{t("Les arrêts les plus proches, où que vous soyez")}</Text>
            ) : first ? (
              // V11 suite n°2, bug 8 : toujours « Rome · 2 min à pied » sous le titre ; un « 2 » seul ressemblait à un nombre
             
              <Text style={s.lineState} numberOfLines={1}>{`${first.name} · ${first.walk_minutes} min ${t("à pied")}`}</Text>
            ) : (
              <Text style={s.lineState} numberOfLines={1}>{q.isSuccess ? t("Aucun arrêt à distance de marche.") : t("Recherche…")}</Text>
            )}
          </View>
          {busy && !pos ? (
            <ActivityIndicator size="small" color={colors.brandPrimary} />
          ) : slow && !pos ? (
            <Text style={[s.aroundBtn, { color: colors.brandPrimary }]}>{t("Réessayer")}</Text>
          ) : perm !== "granted" ? (
            <Text style={[s.aroundBtn, { color: colors.brandPrimary }]}>{t(perm === "denied" ? "Autoriser" : "Activer")}</Text>
          ) : (
            <>
              {!open && badges.length ? <View style={embedded ? s.aroundBadgesC : s.aroundBadges}>{badges.slice(0, embedded ? 3 : 4).map((l) => <View key={l.id} style={embedded ? s.badgeC : undefined}><LineBadge line={l} /></View>)}</View> : null}
              {!open && soon < 999 && !embedded ? <Text style={s.aroundSoon}>{soon <= 0 ? t("à quai") : soon >= 60 ? clockIn(soon) : `${soon}′`}</Text> : null}
              {q.isFetching && open ? <ActivityIndicator size="small" color={colors.muted} /> : null}
              <Lucide name={open ? "chevron-up" : "chevron-down"} size={embedded ? 17 : 18} color={embedded ? ink.lineGray : colors.muted} />
            </>
          )}
        </Pressable>
        {open
          ? sts.map((st) => (
              <View key={st.id} style={s.aroundStation}>
                <View style={s.aroundHead}>
                  <Text style={s.lineName} numberOfLines={1}>{st.name}</Text>
                  <Lucide name="footprints" size={12} color={colors.muted} />
                  <Text style={s.lineState}>{t(`${st.walk_minutes} min`)}</Text>
                </View>
                {/* V11 suite, point 10 : les départs du plus proche au plus lointain */}
                {st.lines
                  .flatMap((l) => (l.directions.length ? l.directions : [{ destination: "", minutes: [] as number[] }]).map((d, k) => ({ l, d, k })))
                  .sort((a, b) => (a.d.minutes[0] ?? 1e9) - (b.d.minutes[0] ?? 1e9))
                  .map(({ l, d, k }) => (
                    <View key={`${l.line.id}-${k}`} style={s.aroundRow}>
                      <LineBadge line={l.line} />
                      <Text style={s.aroundDest} numberOfLines={1}>{d.destination ? `→ ${d.destination}` : t("Pas de passage annoncé")}</Text>
                      {d.minutes.length && d.minutes[0] >= 60 ? (
                        // V11 suite, point 10 : au-delà d'une heure, l'heure du départ (5:39), et « premier » la nuit
                        <View style={s.aroundMinRow} testID="around-at">
                          {firstOfDay(d.minutes[0]) ? <Text style={s.aroundMinSoft}>{`${t("premier")} `}</Text> : null}
                          <Text style={s.aroundMin}>{clockIn(d.minutes[0])}</Text>
                        </View>
                      ) : d.minutes.length ? (
                        // 10.0 : les minutes défilent quand elles changent (Rolling) ; lues en une phrase au lecteur d'écran
                        <View style={s.aroundMinRow} accessible={a11y.speak} accessibilityLabel={a11y.speak ? departureSentence(l.line.code, st.name, d.minutes[0], d.destination) : undefined}>
                          <Rolling value={d.minutes[0] <= 0 ? t("à quai") : d.minutes[0]} style={s.aroundMin} />
                          {d.minutes[0] > 0 ? <Text style={s.aroundMinSoft}> min</Text> : null}
                          {/* V11 suite n°2, bug 5 : un 2e départ très loin du 1er est dit « puis à 16:20 », pas « · 16:20 » */}
                          {d.minutes[1] != null ? <Text style={s.aroundMinSoft}>{d.minutes[1] >= 60 ? `  ·  ${t("puis")} ${clockIn(d.minutes[1])}` : `  ·  ${d.minutes[1]}`}</Text> : null}
                        </View>
                      ) : null}
                    </View>
                  ))}
              </View>
            ))
          : null}
        {open ? <View style={{ height: 6 }} /> : null}
      </View>
    </Appear>
  );
}

// Les lignes suivies, une fois chacune, dans l'ordre et sans celles masquées (« Personnaliser cette page »)
export function phoneLineRows(v: any, prefs: PhoneHome): any[] {
  const seen = new Set<string>();
  const uniq = ((v?.transit ?? []) as any[]).filter((e) => e.line && !seen.has(e.line.code) && !!seen.add(e.line.code));
  return orderLines(uniq, (e: any) => e.line.code, prefs).filter((e) => !prefs.linesHidden.includes(e.line.code)).slice(0, 6);
}

// V10.5 (maquette C3) : une carte blanche à cheval sur le bandeau ; pour chaque ligne « station → direction », le trafic
// en couleur dessous, les minutes en grand à droite ; « Autour de moi » peut s'y ajouter en dernière ligne.
// V11 (D22, maquette « horsligne-v11 ») : sans réseau, un bandeau dit l'heure des données gardées, chaque ligne dit
// « Horaire prévu » et montre l'heure du prochain passage (plus des minutes qui ne se recomptent pas en direct).
export function PhoneLines({ v, onOpen, prefs, overlap, header, footer, offlineAt, cardRef }: { v: any; onOpen: () => void; prefs: PhoneHome; overlap?: number; header?: React.ReactNode; footer?: React.ReactNode; offlineAt?: number | null; cardRef?: (r: any) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [labo] = useLabo();
  const rows = phoneLineRows(v, prefs).map((e) => {
    const al = ((v?.alerts ?? []) as any[]).filter((a) => a.line_codes?.includes(e.line.code)).sort((a, b) => (b.level ?? 1) - (a.level ?? 1));
    const now = al.find((a) => !a.upcoming);
    const soon = al.find((a) => a.upcoming);
    const level = now ? (now.level ?? (now.kind === "travaux" ? 0 : 1)) : -1;
    return {
      e,
      // V14 (point 2, maquette « Un souci ») : la même couleur que la tuile Trafic — orange, rouge si la ligne est coupée
      color: now ? (level >= 3 ? TC.cut : TC.orange) : soon ? TINT.orange : TINT.green,
      warn: !!now,
      // 10.0 (Labo) : sans perturbation, le retard habituel de ce créneau quand il y en a un
      state: now ? `${t(now.kind === "travaux" ? "Travaux" : "Perturbée")} · ${now.short || now.text}` : soon ? `${t("Travaux à venir")} · ${soon.short || soon.text}` : (labo.delay_forecast && delayText(e)) || t("Trafic normal"),
    };
  });
  if (!rows.length) return null;
  return (
    <Appear delay={40}>
      <View ref={cardRef} collapsable={false} style={[s.lines, s.linesC, { backgroundColor: g.card }, overlap ? [s.overlap, { marginTop: -overlap }] : null]} testID="phone-lines">
        {offlineAt != null ? (
          <View style={[s.offlineHead, { backgroundColor: colors.surfaceSecondary }]} testID="offline-head">
            <Lucide name="wifi-off" size={18} color={colors.muted} />
            <Text style={s.offlineText}>
              <Text style={{ fontFamily: fonts.semibold, color: colors.onSurface }}>{t("Hors ligne")}</Text>
              {offlineAt ? ` · ${t("horaires prévus enregistrés à")} ${hm(offlineAt)}` : ""}
            </Text>
          </View>
        ) : null}
        {header ? <View style={[s.aroundInTop, { borderBottomColor: colors.divider }]}>{header}</View> : null}
        {rows.map((r, i) => (
          <Pressable key={r.e.line.code} onPress={onOpen} style={({ pressed }: { pressed: boolean }) => [s.lineRowC, { opacity: pressed ? 0.6 : 1 }]} testID={`phone-line-${r.e.line.code}`}>
            <View style={s.badgeC}><LineBadge line={r.e.line} /></View>
            <View style={[s.lineBodyC, (i > 0) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={s.lineNameC} numberOfLines={1}>{r.e.station}{r.e.direction ? ` → ${r.e.direction}` : ""}</Text>
                {offlineAt != null ? (
                  <View style={s.lineStateRow}>
                    <View style={[s.stateDotC, { backgroundColor: colors.muted }]} />
                    <Text style={[s.lineStateC, { color: colors.muted }]} numberOfLines={1}>{t("Horaire prévu")}</Text>
                  </View>
                ) : (
                <View style={s.lineStateRow}>
                  <View style={[s.stateDotC, { backgroundColor: r.color === TINT.green ? ink.greenText : r.color }]} />
                  <Text style={[s.lineStateC, { color: r.color === TINT.green ? ink.greenText : r.color }]} numberOfLines={1}>{r.state}</Text>
                </View>
                )}
              </View>
              {offlineAt != null && r.e.time ? (
                <Text style={s.lineMinC}>{r.e.time}</Text>
              ) : prefs.minutes && r.e.state === "ok" && r.e.minutes != null ? (
                <Text style={[s.lineMinC, r.warn && { color: r.color }]}>{r.e.far ? r.e.time : r.e.minutes}{r.e.far ? null : <Text style={[s.lineMinUnitC, r.warn && { color: r.color }]}> min</Text>}</Text>
              ) : null}
            </View>
          </Pressable>
        ))}
        {footer ? <View style={[s.linesFoot, { borderTopColor: colors.divider }]}>{footer}</View> : null}
      </View>
    </Appear>
  );
}

// V10, point 9 : la perturbation affichée sur l'objet, en petit sous le titre (comme une notification d'iPhone) :
// pastille, lignes touchées et gravité, une phrase ; un toucher ouvre Info trafic, × la cache 8 heures.
export function AlertBanner({ a, onOpen, onClose }: { a: any; onOpen: () => void; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const level = a.level ?? (a.kind === "travaux" ? 0 : 1);
  const tint = level >= 3 ? "#FF383C" : "#FF8D28";
  // les mêmes mots qu'Info trafic (Trafic perturbé, très perturbé, interrompu)
  const what = a.kind === "travaux" ? "Travaux" : ALERT_LEVEL_LABEL[Math.max(1, Math.min(3, level))];
  const lines = alertLabels(a);
  return (
    <Pressable onPress={onOpen} style={({ pressed }: { pressed: boolean }) => [s.banner, { backgroundColor: g.card, opacity: pressed ? 0.9 : 1 }]} testID="screen-alert">
      <View style={[s.bannerIcon, { backgroundColor: tint }]}>
        <Lucide name={(level >= 3 ? "octagon-x" : a.kind === "travaux" ? "construction" : "triangle-alert") as any} size={16} color={ink.white} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.bannerTitle} numberOfLines={1}>{lines ? `${lines} · ${t(what)}` : t(what)}</Text>
        <Text style={s.bannerSub} numberOfLines={1}>{a.tiny || a.short || a.text}</Text>
      </View>
      <Pressable testID="screen-alert-close" onPress={onClose} hitSlop={10} style={[s.bannerClose, { backgroundColor: colors.surfaceTertiary }]} accessibilityLabel={t("Fermer")}>
        <Lucide name="x" size={14} color={colors.muted} />
      </Pressable>
    </Pressable>
  );
}
