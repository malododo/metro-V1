// Bulle d'aide : s'affiche la première fois qu'on ouvre une page importante, puis plus jamais une fois fermée.
// Les bulles se réactivent depuis Réglages › Revoir la présentation.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { noteQuiet } from "@/src/quiet";

export async function resetTips() {
  await storage.setItem("tips_seen", "[]");
}

export function Tip({ id, icon = "lightbulb", text, testID }: { id: string; icon?: string; text: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [show, setShow] = useState(false);
  useEffect(() => {
    storage.getItem("tips_seen", "[]").then((raw) => {
      try {
        setShow(!JSON.parse(String(raw || "[]")).includes(id));
      } catch {
        setShow(true);
      }
    });
  }, [id]);
  if (!show) return null;
  const close = async () => {
    setShow(false);
    try {
      const seen: string[] = JSON.parse(String((await storage.getItem("tips_seen", "[]")) || "[]"));
      await storage.setItem("tips_seen", JSON.stringify([...seen, id].slice(-60)));
    } catch (err) { noteQuiet("Tip:close", err); }
  };
  return (
    <View style={[s.tip, { backgroundColor: colors.brandHalo }]} testID={testID ?? `tip-${id}`}>
      <Lucide name={icon as any} size={18} color={colors.brandPrimary} />
      <Text style={s.text}>{t(text)}</Text>
      <Pressable onPress={close} hitSlop={10} testID={`tip-${id}-close`}>
        <Lucide name="x" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  tip: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radii.tile, paddingHorizontal: 14, paddingVertical: 11, marginTop: 12 },
  text: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.onSurface },
}));
