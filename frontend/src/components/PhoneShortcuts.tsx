// Les raccourcis de la page Téléphone (10.0) : les tuiles choisies (src/shortcuts.ts), dans l'ordre voulu, et une tuile
// « Ajouter » en pointillés tant qu'il en reste moins de six. Un appui long sur une tuile ouvre « Modifier les
// raccourcis ». La page Raccourcis montre le même composant en aperçu (rien ne s'ouvre au toucher).
// Ce que chaque tuile affiche vient de l'appli (le prochain réveil, la pluie, le message sur l'objet…) ; « Me prévenir »
// et « Trafic » dépendent de l'accueil, qui les passe dans `ctx`.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";

import { homeAddress, weatherIcon } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { useAccount } from "@/src/account";
import { useLabo } from "@/src/labo";
import { MAX_SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta } from "@/src/shortcuts";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export type ShortcutCtx = {
  leave?: { sub: string; on: boolean; onPress: () => void };
  alerts?: { count: number; onOpen: () => void };
};
type Tile = { title: string; sub: string; icon?: string; on?: boolean; onPress: () => void };

// « Pluie vers 17h » → « pluie vers 17h » sous le titre (l'allemand garde ses majuscules)
const lowerFirst = (x: string) => (getLang() === "de" ? x : x.charAt(0).toLowerCase() + x.slice(1));
const short = (hm: string) => hm.replace(/^0(\d)/, "$1"); // « 07:00 » → « 7:00 »
/** Les minutes d'ici la prochaine fois qu'il sera `hm` (« 07:00 »), au moins une. */
export function minutesUntil(hm: string, now = new Date()) {
  const [h, m] = hm.split(":").map(Number);
  const at = new Date(now);
  at.setHours(h || 0, m || 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return Math.max(1, Math.round((at.getTime() - now.getTime()) / 60000));
}
/** « aujourd'hui », « demain » ou le jour, pour un réveil qui sonne dans `min` minutes. */
export function whenWord(min: number, now = new Date()) {
  const at = new Date(now.getTime() + min * 60000);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? "aujourd’hui" : days === 1 ? "demain" : ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][at.getDay()];
}

export function PhoneShortcuts({ keys: chosen, ctx = {}, preview, onEdit, testID = "phone-shortcuts" }: { keys: ShortcutKey[]; ctx?: ShortcutCtx; preview?: boolean; onEdit?: () => void; testID?: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const [weather, setWeather] = useState(false);
  const [labo] = useLabo();
  const trip = useActiveTrip();
  const account = useAccount();
  const keys = chosen.filter((k) => shortcutAvailable(k, labo)); // un raccourci du Labo éteint disparaît
  const v = m.v;
  const go = (to: string) => router.push(to as any);
  const tap = (f: () => void) => () => {
    Haptics.selectionAsync().catch(() => undefined);
    f();
  };

  const tile = (k: ShortcutKey): Tile => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "timetables":
        return { title: t(meta.short), sub: t("toutes les lignes"), onPress: () => go("/horaires?from=home") };
      case "home": {
        const place = m.device?.places?.find((p) => p.icon === "house") ?? m.device?.places?.[0];
        const a = place?.address ?? homeAddress(m.device);
        return {
          title: t(meta.short),
          sub: t("itinéraire vers la maison"),
          onPress: () =>
            a
              ? router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${a.lon.toFixed(5)};${a.lat.toFixed(5)}`, name: place?.name ?? t("Domicile"), icon: "house", sub: a.label }) } } as any)
              : go("/itineraire?here=1&pick=to"),
        };
      }
      case "alerts": {
        const n = ctx.alerts?.count ?? 0;
        return { title: t(meta.short), sub: n ? `${n} ${t("en cours")}` : t("matin et veille"), onPress: () => (n && ctx.alerts ? ctx.alerts.onOpen() : go("/reglages/notifications?from=home")) };
      }
      case "leave":
        return { title: t(meta.short), sub: ctx.leave?.sub ?? t("quand partir"), on: ctx.leave?.on, onPress: () => (ctx.leave ? ctx.leave.onPress() : go("/reglages/notifications?from=home")) };
      case "map":
        return { title: t(meta.short), sub: t("les stations autour"), onPress: () => go("/carte?want=lines") };
      case "share":
        return {
          title: t(meta.short),
          sub: trip ? t(`jusqu’à ${trip.arr}`) : t("aucun trajet en cours"),
          on: !!trip,
          onPress: () => (trip ? shareActiveTrip(account.data?.name ?? "").catch(() => undefined) : go("/itineraire?here=1")),
        };
      case "message": {
        const text = m.device?.message?.text;
        return { title: t(meta.short), sub: text ? `« ${text} »` : t("un mot à la maison"), on: !!text, onPress: () => go("/reglages/message?from=home") };
      }
      case "night": {
        const left = v?.pause_minutes_left ?? null;
        const end = m.profile?.quiet_end || "07:00";
        return {
          title: t(meta.short),
          sub: left != null ? t("touchez pour rallumer") : t(`jusqu’à ${short(end)}`),
          on: left != null,
          onPress: tap(() => m.pause(left != null ? 0 : minutesUntil(end))),
        };
      }
      case "alarm": {
        const next = (v?.alarms ?? []).filter((a) => a.enabled && a.next_in_minutes != null).sort((a, b) => (a.next_in_minutes ?? 0) - (b.next_in_minutes ?? 0))[0];
        return {
          title: t(meta.short),
          sub: next ? `${t(whenWord(next.next_in_minutes ?? 0))} ${short(next.time)}` : t("aucun réveil"),
          onPress: () => go(next?.id ? `/reglages/reveils?from=home&edit=${encodeURIComponent(next.id)}` : "/reglages/reveils?from=home"),
        };
      }
      case "weather": {
        const wx = v?.weather;
        return {
          title: t(meta.short),
          icon: wx ? weatherIcon(wx.weather_code) : undefined,
          sub: wx?.precip ? lowerFirst(t(wx.precip)) : wx ? t(`${Math.round(wx.temperature)}° maintenant`) : t("heure par heure"),
          onPress: () => setWeather(true),
        };
      }
      case "velib":
        return { title: t(meta.short), sub: t("vélos et places"), onPress: () => go("/carte?want=lines&layer=velib") };
      case "board":
        return { title: t(meta.short), sub: t("le téléphone en grand"), onPress: () => go("/reglages/tableau?from=home") };
      case "walk":
        return { title: t(meta.short), sub: t("mesuré pour de vrai"), onPress: () => go("/reglages/marche?from=home") };
      case "widgets":
        return { title: t(meta.short), sub: t("sur l’accueil"), onPress: () => go("/widgets?from=home") };
    }
  };

  const edit = onEdit
    ? () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        onEdit();
      }
    : undefined;
  return (
    <>
      <View style={s.grid} testID={testID}>
        {keys.map((k) => {
          const meta = shortcutMeta(k);
          const x = tile(k);
          return (
            <PhoneCard
              key={k}
              testID={`phone-${k}`}
              icon={x.icon ?? meta.icon}
              tint={meta.tint}
              title={x.title}
              sub={x.sub}
              on={x.on}
              onPress={preview ? undefined : x.onPress}
              onLongPress={preview ? undefined : edit}
            />
          );
        })}
        {keys.length < MAX_SHORTCUTS ? (
          <PressableScale testID={`${testID}-add`} onPress={edit} disabled={!edit} scaleTo={0.96} style={[s.card, s.add, { borderColor: colors.muted }]}>
            <View style={s.icon}>
              <Lucide name="plus" size={20} color={colors.muted} />
            </View>
            <Text style={[s.title, { color: colors.muted }]} numberOfLines={1}>
              {t("Ajouter")}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {t("un raccourci")}
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {keys.includes("weather") && !preview ? <WeatherSheet visible={weather} onClose={() => setWeather(false)} cardBg={g.card} /> : null}
    </>
  );
}

export function PhoneCard({ icon, tint, title, sub, on, onPress, onLongPress, testID }: { icon: string; tint: string; title: string; sub: string; on?: boolean; onPress?: () => void; onLongPress?: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale testID={testID} onPress={onPress} onLongPress={onLongPress} scaleTo={0.96} style={[s.card, { backgroundColor: on ? tint : g.card }]}>
      <View style={[s.icon, { backgroundColor: on ? "rgba(255,255,255,0.25)" : tint }]}>
        <Lucide name={icon as any} size={17} color="#FFFFFF" />
      </View>
      <Text style={[s.title, on && { color: "#FFFFFF" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {title}
      </Text>
      <Text style={[s.sub, on && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={1}>
        {sub}
      </Text>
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
  card: { flexBasis: "45%", flexGrow: 1, minWidth: 0, borderRadius: radii.tile, paddingVertical: 14, paddingHorizontal: 12, gap: 4 },
  add: { borderWidth: 1.5, borderStyle: "dashed", backgroundColor: "transparent" },
  icon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  wxNow: { flexDirection: "row", alignItems: "center", gap: 12 },
  wxTemp: { fontFamily: fonts.semibold, fontSize: 40, color: c.onSurface, fontVariant: ["tabular-nums"] },
  wxDay: { marginLeft: "auto", fontFamily: fonts.regular, fontSize: 16, color: c.muted, fontVariant: ["tabular-nums"] },
  wxRain: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  wxHours: { flexDirection: "row", borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6 },
  wxHour: { flex: 1, alignItems: "center", gap: 6 },
  wxLabel: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  wxHourTemp: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
