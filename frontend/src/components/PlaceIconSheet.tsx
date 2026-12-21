// V12.1 (point 13, maquette « Nom et icône » et « Plus d'idées ») : le nom du lieu et son icône. En haut l'aperçu (l'icône
// et le nom), puis les 16 icônes par familles (le quotidien, les proches, les sorties, les voyages) ; « Plus d'idées » :
// la couleur (dix), l'icône devinée d'après l'adresse, ou un emoji, ou l'initiale du lieu.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { PlaceIcon } from "@/src/components/PlaceIcon";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { guessFromAddress, guessPlaceIcon, PLACE_COLORS, PLACE_FAMILIES, placeColor, PLACE_TINT } from "@/src/places";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export type PlaceLook = { name: string; icon: string; color?: string | null };

export function PlaceIconSheet({ visible, value, address, onChange, onClose, onDelete, testID = "place-icon-sheet" }: {
  visible: boolean;
  value: PlaceLook;
  address?: string;
  onChange: (v: PlaceLook) => void;
  onClose: () => void;
  onDelete?: () => void;
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const [name, setName] = useState(value.name);
  const [emoji, setEmoji] = useState(value.icon.startsWith("emoji:") ? value.icon.slice(6) : "");
  useEffect(() => {
    if (!visible) return;
    setName(value.name);
    setEmoji(value.icon.startsWith("emoji:") ? value.icon.slice(6) : "");
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<PlaceLook>) => {
    haptic("select");
    onChange({ ...value, name: name.trim() || value.name, ...p });
  };
  const keepName = () => {
    const n = name.trim();
    if (n && n !== value.name) onChange({ ...value, name: n });
  };
  const guess = address ? guessFromAddress(address) : null;
  const byName = guessPlaceIcon(name);
  const cur = placeColor(value);
  return (
    <Sheet visible={visible} title={t("Nom et icône")} onClose={() => (keepName(), onClose())} testID={testID}>
      <View style={[s.preview, { backgroundColor: colors.surfaceTertiary }]}>
        <PlaceIcon place={{ ...value, name: name || value.name }} size={44} />
        <TextInput testID={`${testID}-name`} value={name} onChangeText={setName} onBlur={keepName} onSubmitEditing={keepName} maxLength={30} placeholder={t("Nom du lieu")} placeholderTextColor={colors.muted} style={s.name} />
      </View>

      {PLACE_FAMILIES.map((f) => (
        <View key={f.title} style={{ gap: 8 }}>
          <Text style={s.head}>{t(f.title)}</Text>
          <View style={s.grid}>
            {f.icons.map((x) => {
              const on = value.icon === x.icon;
              return (
                <Pressable key={x.icon} testID={`${testID}-${x.icon}`} onPress={() => set({ icon: x.icon })} style={[s.tile, { backgroundColor: colors.surfaceSecondary, borderColor: on ? colors.brandPrimary : "transparent" }]}>
                  <View style={[s.tileIcon, { backgroundColor: on ? cur : (PLACE_TINT[x.icon] ?? colors.brandPrimary) }]}>
                    <Lucide name={x.icon as any} size={19} color={ink.white} />
                  </View>
                  <Text style={s.tileText} numberOfLines={1}>{t(x.label)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}

      <Text style={s.head}>{t("La couleur")}</Text>
      <View style={[s.colors, { backgroundColor: colors.surfaceSecondary }]}>
        {PLACE_COLORS.map((c) => {
          const on = value.color ? value.color === c : cur === c;
          return (
            <Pressable key={c} testID={`${testID}-color-${c}`} onPress={() => set({ color: c })} hitSlop={4} style={[s.ring, { borderColor: on ? c : "transparent" }]}>
              <View style={[s.dot, { backgroundColor: c }]} />
            </Pressable>
          );
        })}
      </View>

      {guess || byName !== "map-pin" ? (
        <>
          <Text style={s.head}>{t("Deviné tout seul")}</Text>
          <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]}>
            {guess ? (
              <Pressable testID={`${testID}-guess-address`} onPress={() => set({ icon: guess.icon })} style={s.row}>
                <PlaceIcon place={{ icon: guess.icon, name, color: null }} size={28} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowText} numberOfLines={1}>{address}</Text>
                  <Text style={s.rowSub}>{t(guess.why)}</Text>
                </View>
              </Pressable>
            ) : null}
            {byName !== "map-pin" && byName !== guess?.icon ? (
              <Pressable testID={`${testID}-guess-name`} onPress={() => set({ icon: byName })} style={s.row}>
                <PlaceIcon place={{ icon: byName, name, color: null }} size={28} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowText} numberOfLines={1}>{name}</Text>
                  <Text style={s.rowSub}>{t("d’après le nom")}</Text>
                </View>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}

      <Text style={s.head}>{t("Ou à toi")}</Text>
      <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]}>
        <View style={s.row}>
          <View style={[s.emojiBox, { backgroundColor: "#FFF4D6" }]}>
            <TextInput
              testID={`${testID}-emoji`}
              value={emoji}
              onChangeText={(x: string) => {
                // un seul emoji : le dernier tapé (ce qui vient après l'ancien), sans lettres ni espaces
                const typed = emoji && x.startsWith(emoji) && x.length > emoji.length ? x.slice(emoji.length) : x;
                const e = Array.from(typed).filter((ch) => !/[\w\s]/.test(ch)).join("").slice(0, 16);
                setEmoji(e);
                if (e) set({ icon: `emoji:${e}` });
              }}
              placeholder="🙂"
              style={s.emojiInput}
            />
          </View>
          <Text style={[s.rowText, { flex: 1 }]}>{t("Un emoji")}</Text>
        </View>
        <Pressable testID={`${testID}-letter`} onPress={() => set({ icon: "letter" })} style={s.row}>
          <PlaceIcon place={{ icon: "letter", name: name || value.name, color: value.color }} size={28} />
          <Text style={[s.rowText, { flex: 1 }]}>{t("Une lettre (l’initiale)")}</Text>
          {value.icon === "letter" ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
        </Pressable>
      </View>
      <Text style={s.foot}>{t("L’icône se voit dans Mes lieux, sur l’accueil et dans la recherche.")}</Text>

      {onDelete ? (
        <Pressable testID={`${testID}-delete`} onPress={onDelete} style={[s.card, s.del, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[s.rowText, { color: colors.error }]}>{t("Supprimer ce lieu")}</Text>
        </Pressable>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.card, padding: 12 },
  name: { flex: 1, fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, paddingVertical: 4 },
  head: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  grid: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 10, borderRadius: radii.tile, borderWidth: 2 },
  tileIcon: { width: 36, height: 36, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  tileText: { fontFamily: fonts.regular, fontSize: fs.micro, color: c.onSurface, paddingHorizontal: 2 },
  colors: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, borderRadius: radii.tile, paddingHorizontal: 12, paddingVertical: 10 },
  ring: { width: 30, height: 30, borderRadius: radii.round, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  dot: { width: 21, height: 21, borderRadius: radii.round },
  card: { borderRadius: radii.tile, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 52, paddingVertical: 8 },
  rowText: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  emojiBox: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  emojiInput: { width: 28, height: 28, padding: 0, textAlign: "center", fontSize: fs.body },
  foot: { paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  del: { paddingHorizontal: 14, minHeight: 50, justifyContent: "center", marginBottom: 6 },
}));
