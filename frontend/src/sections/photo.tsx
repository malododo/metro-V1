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

import { PhotoWhen, pictureSource, removePhoto, removeWeekPhotos, updateDevice, uploadPhoto, uploadWeekPhotos, useDevice, weekPhotoIndex } from "@/src/api";
import { useLabo } from "@/src/labo";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

// Le planning de la photo (le serveur décide à chaque réveil de l'objet : picture_now)
const WHEN: { value: Exclude<PhotoWhen, "off">; label: string; sub: string; icon: string }[] = [
  { value: "night", label: "Quand l’écran est éteint", sub: "Pendant les heures calmes, à la place de l’écran de veille", icon: "moon" },
  { value: "pause", label: "Pendant une pause", sub: "Double appui sur le bouton de l’objet, ou « Pause » dans l’appli", icon: "pause" },
  { value: "range", label: "À certaines heures", sub: "Chaque jour, de … à …", icon: "clock" },
  { value: "weekend", label: "Le week-end", sub: "Samedi et dimanche, toute la journée", icon: "calendar-heart" },
  { value: "always", label: "Toujours", sub: "L’objet devient un cadre photo", icon: "frame" },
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
    updateDevice(patch).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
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
        if (!p.granted) return setErr("Autorisez l’appareil photo pour Quai d’heure dans les réglages du téléphone.");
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
      <View style={[s.frame, { backgroundColor: g.card }]}>
        {busy ? (
          <View style={s.empty}>
            <ActivityIndicator color={colors.muted} />
            <Text style={s.emptyText}>Conversion à l’encre…</Text>
          </View>
        ) : has && src ? (
          <Image testID="photo-preview" source={src} style={s.image} contentFit="cover" />
        ) : (
          <View style={s.empty}>
            <Lucide name="image" size={34} color={colors.muted} />
            <Text style={s.emptyTitle}>{t("Une photo sur l’écran")}</Text>
            <Text style={s.emptyText}>Convertie en noir et blanc pointillé, comme une gravure : l’écran la garde sans consommer.</Text>
          </View>
        )}
      </View>

      {/* d'abord quand, puis la photo : on sait à quoi elle servira avant de la choisir */}
      <>
          <Text style={s.head}>{has ? t("Quand l’afficher") : `1. ${t("Quand l’afficher")}`}</Text>
          <View style={[s.plan, { backgroundColor: g.card }]} testID="photo-plan">
            {WHEN.map((w, i) => {
              const on = w.value === when;
              return (
                <View key={w.value}>
                  <Pressable testID={`photo-when-${w.value}`} onPress={() => setWhen({ photo_when: w.value })} style={({ pressed }: { pressed: boolean }) => [s.option, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                    <View style={[s.optIcon, { backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]}>
                      <Lucide name={w.icon as any} size={17} color={on ? colors.onBrandPrimary : colors.muted} />
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={[s.optLabel, on && { fontFamily: fonts.semibold }]}>{t(w.label)}</Text>
                      <Text style={s.optSub}>{w.value === "range" && on ? `Chaque jour, de ${device?.photo_start ?? "20:00"} à ${device?.photo_end ?? "23:00"}` : t(w.sub)}</Text>
                    </View>
                    {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
                  </Pressable>
                  {w.value === "range" && on ? (
                    <Pressable testID="photo-hours" onPress={() => setHours(true)} style={[s.hours, { backgroundColor: colors.brandHalo }]}>
                      <Text style={[s.hoursText, { color: colors.brandPrimary }]}>{`${device?.photo_start ?? "20:00"}  →  ${device?.photo_end ?? "23:00"}`}</Text>
                      <Text style={[s.hoursEdit, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
                    </Pressable>
                  ) : null}
                  {i < WHEN.length - 1 ? <View style={s.sep} /> : null}
                </View>
              );
            })}
          </View>
          <Text style={s.footer}>{t("Le dessin envoyé du téléphone passe avant la photo. En dehors de ces moments, l’écran montre vos départs ou l’horloge.")}</Text>
      </>

      {grain ? (
        <Group title="Photos de la semaine" footer="Labo · Une photo par semaine, à tour de rôle, avec du grain et l’heure dans un coin. Elles passent avant la photo ci-dessous.">
          <Row testID="photo-week" icon="images" tint={TINT.gray} label={weekN ? "Changer les photos" : "Choisir jusqu’à 8 photos"} value={weekN ? `${weekN}` : undefined} onPress={pickWeek} />
          {weekN ? <Row testID="photo-week-remove" label="Retirer les photos de la semaine" danger chevron={false} onPress={() => removeWeekPhotos().catch(() => undefined)} /> : null}
        </Group>
      ) : null}

      <Group title={device?.photo_version ? "Changer de photo" : `2. ${t("Choisir une photo")}`} footer={err ?? "Recadrée au format de l’écran. Les visages et les paysages contrastés rendent le mieux."}>
        <Row testID="photo-library" icon="images" tint={TINT.blue} label="Dans la galerie" onPress={() => pick(false)} />
        <Row testID="photo-camera" icon="camera" tint={TINT.gray} label="Prendre une photo" onPress={() => pick(true)} />
      </Group>
      {device?.photo_version ? (
        <Group>
          <Row testID="photo-remove" label="Retirer la photo" danger chevron={false} onPress={() => removePhoto().catch(() => undefined)} />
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
  frame: { marginTop: 20, width: "100%", borderRadius: 16, overflow: "hidden", aspectRatio: 5 / 3 },
  image: { width: "100%", height: "100%" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 28 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
  head: { marginTop: 24, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  plan: { borderRadius: 16, overflow: "hidden" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 60 },
  optIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  optLabel: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  optSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  hours: { marginLeft: 58, marginRight: 14, marginBottom: 12, borderRadius: 12, paddingHorizontal: 14, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hoursText: { fontFamily: fonts.bold, fontSize: 18, fontVariant: ["tabular-nums"] },
  hoursEdit: { fontFamily: fonts.semibold, fontSize: 14 },
  sep: { height: 0.5, marginLeft: 58, backgroundColor: c.border },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
