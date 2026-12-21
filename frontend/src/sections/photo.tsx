// Réglages › Photo : une photo du téléphone, convertie en noir et blanc pointillé (comme une gravure), et son planning :
// quand l'écran est éteint (heures calmes), pendant une pause, de telle heure à telle heure, le week-end ou toujours.
// L'encre la garde sans consommer.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { PhotoWhen, pictureSource, removePhoto, removeWeekPhotos, queueDevice, uploadPhoto, uploadWeekPhotos, useDevice, weekPhotoIndex } from "@/src/api";
import { useLabo } from "@/src/labo";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

// Le planning de la photo (le serveur décide à chaque réveil de l'objet : picture_now)
const WHEN: { value: Exclude<PhotoWhen, "off">; label: string; short: string; sub: string; icon: string }[] = [
  { value: "night", label: "Quand l’écran est éteint", short: "Écran éteint", sub: "Pendant les heures calmes, à la place de l’écran de veille", icon: "moon" },
  { value: "pause", label: "Pendant une pause", short: "Pause", sub: "Double appui sur le bouton de l’objet, ou « Pause » dans l’appli", icon: "pause" },
  { value: "range", label: "À certaines heures", short: "Certaines heures", sub: "Chaque jour, de … à …", icon: "clock" },
  { value: "weekend", label: "Le week-end", short: "Week-end", sub: "Samedi et dimanche, toute la journée", icon: "calendar-heart" },
  { value: "always", label: "Toujours", short: "Toujours", sub: "L’objet devient un cadre photo", icon: "frame" },
];

async function shrink(uri: string): Promise<string> {
  const ctx = ImageManipulator.ImageManipulator.manipulate(uri);
  ctx.resize({ width: 1200 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error("photo");
  return out.base64;
}

export default function Photo() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [src, setSrc] = useState<{ uri: string; headers?: Record<string, string> } | null>(null);
  const [labo] = useLabo();
  const grain = !!labo.ink_grain && !!device?.labo_ink; // 10.0 (Labo) : les photos de la semaine
  const weekN = grain ? (device?.week_photos ?? 0) : 0;
  const has = !!device?.photo_version || weekN > 0;
  const when = device?.photo_when && device.photo_when !== "off" ? device.photo_when : "night";
  const [hours, setHours] = useState(false);
  const qc = useQueryClient();
  // le planning change tout de suite à l'écran, puis part au serveur
  const setWhen = (patch: { photo_when?: PhotoWhen; photo_start?: string; photo_end?: string }) => {
    if (device) qc.setQueryData(["device"], { ...device, ...patch });
    queueDevice(patch).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
  };

  useEffect(() => {
    // l'aperçu montre ce que l'objet montrera : la photo de cette semaine (Labo), sinon la photo
    if (weekN > 0) pictureSource(`week${weekPhotoIndex(weekN)}`, (device?.week_photos_v ?? 0) + weekPhotoIndex(weekN)).then(setSrc);
    else if (has) pictureSource("photo", device?.photo_version).then(setSrc);
    else setSrc(null);
  }, [has, weekN, device?.photo_version, device?.week_photos_v]);

  // 10.0 (Labo, « Le grain de l'encre ») : jusqu'à 8 photos d'un coup, une par semaine
  const pickWeek = async () => {
    setErr(null);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 8, quality: 0.7 });
      const assets = r.canceled ? [] : (r.assets ?? []).slice(0, 8);
      if (!assets.length) return;
      setBusy(true);
      const images: string[] = [];
      for (const a of assets) images.push(await shrink(a.uri));
      try {
        await uploadWeekPhotos(images, when);
      } catch {
        await uploadWeekPhotos(images, when); // un second essai (serveur endormi)
      }
    } catch {
      setErr("Les photos n’ont pas pu être envoyées. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (camera: boolean) => {
    setErr(null);
    try {
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [5, 3], quality: 0.7 };
      if (camera) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) return setErr("Autorisez l’appareil photo pour OptiGo dans les réglages du téléphone.");
      }
      const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = r.canceled ? null : r.assets?.[0];
      if (!asset?.uri) return;
      setBusy(true);
      // 1200 px de large suffisent (l'écran en fait 800) : un envoi léger, même en 4G et sur un serveur qui se réveille
      const b64 = await shrink(asset.uri);
      try {
        await uploadPhoto(b64, when);
      } catch {
        await uploadPhoto(b64, when); // un second essai (serveur endormi)
      }
    } catch {
      setErr("La photo n’a pas pu être envoyée. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SubPage title="Photo" back="Réglages" testID="settings-photo">
      {/* 9/12 (maquette A choisie par Malo, comme Message et Dessin) : la photo dans le cadre de l'écran ; sous lui, ce
          qui est sur l'écran ; une seule carte : choisir la photo, puis « Quand » en capsules (au lieu d'une longue liste) */}
      <View style={{ marginTop: 16 }}>
        <WalnutFrame testID="photo-frame">
          <View style={s.frame}>
            {busy ? (
              <View style={s.empty}>
                <ActivityIndicator color={ink.gray} />
                <Text style={s.emptyText}>{t("Conversion à l’encre…")}</Text>
              </View>
            ) : has && src ? (
              <Image testID="photo-preview" source={src} style={s.image} contentFit="cover" />
            ) : (
              <View style={s.empty}>
                <Lucide name="image" size={26} color={ink.gray} />
                <Text style={s.emptyTitle}>{t("Une photo sur l’écran")}</Text>
              </View>
            )}
          </View>
        </WalnutFrame>
      </View>
      {device?.photo_version ? (
        <View style={s.onScreen} testID="photo-active">
          <View style={[s.dot, { backgroundColor: ink.green }]} />
          <Text style={s.onScreenText} numberOfLines={1}>{`${t("Photo")} · ${t(WHEN.find((w) => w.value === when)?.label ?? "")}`}</Text>
          <Pressable testID="photo-remove" hitSlop={10} onPress={() => removePhoto().catch(() => undefined)}>
            <Text style={s.clear}>{t("Retirer")}</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={s.tip}>{t("Convertie en noir et blanc pointillé, comme une gravure : l’écran la garde sans consommer.")}</Text>
      )}

      <View style={[s.card, { backgroundColor: g.card }]}>
        <View style={s.pickRow}>
          <Pressable testID="photo-library" onPress={() => pick(false)} style={({ pressed }: { pressed: boolean }) => [s.pickBtn, { backgroundColor: g.page }, pressed && { opacity: 0.6 }]}>
            <Lucide name="images" size={18} color={colors.brandPrimary} />
            <Text style={[s.pickText, { color: colors.brandPrimary }]}>{t("Galerie")}</Text>
          </Pressable>
          <Pressable testID="photo-camera" onPress={() => pick(true)} style={({ pressed }: { pressed: boolean }) => [s.pickBtn, { backgroundColor: g.page }, pressed && { opacity: 0.6 }]}>
            <Lucide name="camera" size={18} color={colors.brandPrimary} />
            <Text style={[s.pickText, { color: colors.brandPrimary }]}>{t("Appareil photo")}</Text>
          </Pressable>
        </View>
        <Text style={s.cardHead}>{t("Quand l’afficher")}</Text>
        {/* 10/12 (Malo, solution 1) : les cinq choix passent à la ligne, tous visibles d'un coup, sans glisser */}
        <View style={s.whenWrap} testID="photo-plan">
          {WHEN.map((w) => {
            const on = w.value === when;
            return (
              <Pressable
                key={w.value}
                testID={`photo-when-${w.value}`}
                onPress={() => setWhen({ photo_when: w.value })}
                style={[s.opt, { backgroundColor: on ? "rgba(10,132,255,0.14)" : g.page }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Lucide name={w.icon as any} size={15} color={on ? colors.brandPrimary : colors.onSurface} />
                <Text style={[s.optText, on && { color: colors.brandPrimary }]}>{t(w.short)}</Text>
              </Pressable>
            );
          })}
        </View>
        {when === "range" ? (
          <Pressable testID="photo-hours" onPress={() => setHours(true)} style={[s.hours, { backgroundColor: colors.brandHalo }]}>
            <Text style={[s.hoursText, { color: colors.brandPrimary }]}>{`${device?.photo_start ?? "20:00"}  →  ${device?.photo_end ?? "23:00"}`}</Text>
            <Text style={[s.hoursEdit, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
          </Pressable>
        ) : (
          <Text style={s.whenSub}>{t(WHEN.find((w) => w.value === when)?.sub ?? "")}</Text>
        )}
      </View>
      <Text style={s.footer}>{err ? t(err) : t("Le dessin envoyé du téléphone passe avant la photo. En dehors de ces moments, l’écran montre vos départs ou l’horloge.")}</Text>

      {grain ? (
        <Group title="Photos de la semaine" footer="Labo · Une photo par semaine, à tour de rôle, avec du grain et l’heure dans un coin. Elles passent avant la photo ci-dessous.">
          <Row testID="photo-week" icon="images" tint={TINT.gray} label={weekN ? "Changer les photos" : "Choisir jusqu’à 8 photos"} value={weekN ? `${weekN}` : undefined} onPress={pickWeek} />
          {weekN ? <Row testID="photo-week-remove" label="Retirer les photos de la semaine" danger chevron={false} onPress={() => removeWeekPhotos().catch(() => undefined)} /> : null}
        </Group>
      ) : null}

      <QuietHoursSheet
        visible={hours}
        title={t("Heures de la photo")}
        description={t("La photo s’affiche chaque jour pendant cette plage, puis l’écran reprend.")}
        start={device?.photo_start ?? "20:00"}
        end={device?.photo_end ?? "23:00"}
        onClose={() => setHours(false)}
        onSave={(a, b) => {
          setHours(false);
          setWhen({ photo_when: "range", photo_start: a, photo_end: b });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  frame: { width: "100%", borderRadius: 8, overflow: "hidden", aspectRatio: 5 / 3, backgroundColor: "#F5F4EF" },
  onScreen: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginHorizontal: 6 },
  dot: { width: 8, height: 8, borderRadius: radii.round },
  onScreenText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  clear: { fontFamily: fonts.medium, fontSize: fs.text, color: c.error },
  tip: { marginTop: 8, marginHorizontal: 12, textAlign: "center", fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  card: { marginTop: 16, borderRadius: radii.card, padding: 14, gap: 12 },
  pickRow: { flexDirection: "row", gap: 8 },
  pickBtn: { flex: 1, height: 44, borderRadius: radii.round, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  pickText: { fontFamily: fonts.semibold, fontSize: fs.text },
  cardHead: { marginTop: 2, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  whenWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  opt: { height: 34, borderRadius: radii.round, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  optText: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  whenSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted, marginTop: -2 },
  image: { width: "100%", height: "100%" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 28 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.nightField },
  emptyText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted, textAlign: "center" },
  head: { marginTop: 24, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: fs.heading, color: c.onSurface, letterSpacing: -0.3 },
  plan: { borderRadius: radii.tile, overflow: "hidden" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 60 },
  optIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  optLabel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  optSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted },
  hours: { borderRadius: radii.chip, paddingHorizontal: 14, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hoursText: { fontFamily: fonts.bold, fontSize: fs.body, fontVariant: ["tabular-nums"] },
  hoursEdit: { fontFamily: fonts.semibold, fontSize: fs.text },
  sep: { height: 0.5, marginLeft: 58, backgroundColor: c.border },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
