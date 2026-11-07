// Réglages › Photo de la semaine : une photo du téléphone, convertie en noir et blanc pointillé (comme une gravure),
// affichée par l'objet la nuit, le week-end ou tout le temps. L'encre la garde sans consommer.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { PhotoWhen, pictureSource, removePhoto, updateDevice, uploadPhoto, useDevice } from "@/src/api";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const WHEN: MenuOption<Exclude<PhotoWhen, "off">>[] = [
  { value: "night", label: "La nuit", sub: "Pendant les heures calmes" },
  { value: "weekend", label: "Le week-end", sub: "Samedi et dimanche" },
  { value: "always", label: "Toujours", sub: "Un cadre photo" },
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
  const has = !!device?.photo_version;
  const when = device?.photo_when && device.photo_when !== "off" ? device.photo_when : "night";

  useEffect(() => {
    if (has) pictureSource("photo", device?.photo_version).then(setSrc);
    else setSrc(null);
  }, [has, device?.photo_version]);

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
            <Text style={s.emptyTitle}>Une photo de la semaine</Text>
            <Text style={s.emptyText}>Convertie en noir et blanc pointillé, comme une gravure : l’écran la garde sans consommer.</Text>
          </View>
        )}
      </View>

      <Group title={has ? "Changer de photo" : "Choisir une photo"} footer={err ?? "Recadrée au format de l’écran. Les visages et les paysages contrastés rendent le mieux."}>
        <Row testID="photo-library" icon="images" tint={TINT.blue} label="Dans la galerie" onPress={() => pick(false)} />
        <Row testID="photo-camera" icon="camera" tint={TINT.gray} label="Prendre une photo" onPress={() => pick(true)} />
      </Group>

      {has ? (
        <>
          <Group title="Sur l’écran" footer="La nuit : à la place de « en veille », pendant les heures calmes (Veille). Le dessin envoyé du téléphone passe avant.">
            <MenuRow testID="photo-when" icon="clock" tint={TINT.indigo} label="Quand" value={when} options={WHEN} onChange={(v) => updateDevice({ photo_when: v }).catch(() => undefined)} />
          </Group>
          <Group>
            <Row testID="photo-remove" label="Retirer la photo" danger chevron={false} onPress={() => removePhoto().catch(() => undefined)} />
          </Group>
        </>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  frame: { marginTop: 20, width: "100%", borderRadius: 16, overflow: "hidden", aspectRatio: 5 / 3 },
  image: { width: "100%", height: "100%" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 28 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
}));
