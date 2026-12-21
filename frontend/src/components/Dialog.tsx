// Boîte de dialogue à la manière d'iPhone (au lieu de l'alerte Android) : carte translucide au centre, titre, texte,
// boutons séparés par des filets fins ; « Annuler » en gras, l'action destructive en rouge. Elle apparaît en douceur.
import { DUR, EASE } from "@/src/motion";
import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { Animated, Easing, Modal, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { reduceMotionNow } from "@/src/a11y";

export type DialogButton = { text: string; style?: "default" | "cancel" | "destructive"; onPress?: () => void };
type Dialog = { title: string; message?: string; buttons: DialogButton[] };

let current: Dialog | null = null;
const subs = new Set<() => void>();
const set = (d: Dialog | null) => {
  current = d;
  subs.forEach((f) => f());
};
// Même forme qu'Alert.alert : iosAlert(titre, message, boutons)
export function iosAlert(title: string, message?: string, buttons?: DialogButton[]) {
  set({ title, message, buttons: buttons?.length ? buttons : [{ text: "OK" }] });
}

export function DialogHost() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const d = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => current,
    () => current,
  );
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (d) {
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start();
    }
  }, [d, a]);
  if (!d) return null;
  const close = (b?: DialogButton) => {
    Animated.timing(a, { toValue: 0, duration: DUR.small, easing: EASE.in, useNativeDriver: true }).start(() => {
      set(null);
      b?.onPress?.();
    });
  };
  const row = d.buttons.length === 2;
  const btns = row ? [...d.buttons].sort((x, y) => (x.style === "cancel" ? -1 : y.style === "cancel" ? 1 : 0)) : d.buttons;
  const card = scheme === "dark" ? "rgba(44,44,46,0.98)" : "rgba(246,246,248,0.98)";
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => close(d.buttons.find((b) => b.style === "cancel"))} statusBarTranslucent>
      <Animated.View style={[s.backdrop, { opacity: a }]}>
        <Animated.View
          testID="ios-dialog"
          style={[s.card, { backgroundColor: card, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [reduceMotionNow() ? 1 : 1.12, 1] }) }] }]}
        >
          <View style={s.body}>
            <Text style={s.title}>{t(d.title)}</Text>
            {d.message ? <Text style={s.message}>{t(d.message)}</Text> : null}
          </View>
          <View style={[s.buttons, row && { flexDirection: "row" }]}>
            {btns.map((b, i) => (
              <Pressable
                key={`${b.text}-${i}`}
                testID={`dialog-${b.style ?? "default"}`}
                onPress={() => close(b)}
                style={({ pressed }: { pressed: boolean }) => [
                  s.btn,
                  row ? { flex: 1 } : null,
                  row && i > 0 ? { borderLeftWidth: 1, borderLeftColor: colors.divider } : null,
                  pressed && { backgroundColor: colors.surfaceTertiary },
                ]}
              >
                <Text style={[s.btnText, { color: b.style === "destructive" ? ink.red : colors.brandPrimary }, b.style === "cancel" && { fontFamily: fonts.semibold }]}>
                  {t(b.text)}
                </Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.32)", alignItems: "center", justifyContent: "center" },
  card: { width: 290, borderRadius: radii.tile, overflow: "hidden" },
  body: { paddingHorizontal: 18, paddingTop: 20, paddingBottom: 18, gap: 4 },
  title: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, textAlign: "center" },
  message: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.onSurface, textAlign: "center" },
  buttons: { borderTopWidth: 1, borderTopColor: c.divider },
  btn: { minHeight: 46, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  btnText: { fontFamily: fonts.regular, fontSize: fs.body },
}));
