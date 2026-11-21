// Réglages du téléphone › Raccourcis (10.0, maquette de gauche du plan) : en haut, l'aperçu de la page Téléphone (le
// vrai composant, src/components/PhoneShortcuts.tsx) ; dessous, les raccourcis choisis, qu'on réordonne à la poignée
// et qu'on retire d'un « − » (six au plus) ; puis tous ceux qu'on peut ajouter (« + »). On y vient aussi d'un appui
// long sur un raccourci de l'accueil, ou de sa tuile « Ajouter ». Le choix est gardé sur ce téléphone.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React from "react";
import { Pressable, View } from "react-native";

import { DragList } from "@/src/components/DragList";
import { Group, Row, Separator, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PhoneShortcuts } from "@/src/components/PhoneShortcuts";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { useLabo } from "@/src/labo";
import { DEFAULT_SHORTCUTS, MAX_SHORTCUTS, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts } from "@/src/shortcuts";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function ShortcutSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const [all, save] = useShortcuts();
  const [labo] = useLabo();
  // un raccourci du Labo éteint reste gardé (il revient si on rallume sa fonction) mais ne se montre pas
  const keys = all.filter((k) => shortcutAvailable(k, labo));
  const setKeys = (list: ShortcutKey[]) => save([...list, ...all.filter((k) => !shortcutAvailable(k, labo))]);
  const full = keys.length >= MAX_SHORTCUTS;
  const rest = SHORTCUTS.filter((x) => !keys.includes(x.key) && shortcutAvailable(x.key, labo));
  const changed = all.join() !== DEFAULT_SHORTCUTS.join();
  const add = (k: ShortcutKey) => {
    if (full) return;
    Haptics.selectionAsync().catch(() => undefined);
    setKeys([...keys, k]);
  };
  const remove = (k: ShortcutKey) => {
    Haptics.selectionAsync().catch(() => undefined);
    setKeys(keys.filter((x) => x !== k));
  };

  return (
    <SubPage title="Raccourcis" testID="settings-shortcuts">
      <Text style={s.caption}>{t("Aperçu de la page Téléphone")}</Text>
      <PhoneShortcuts keys={keys} ctx={{ alerts: { count: (m.v?.alerts ?? []).length, onOpen: () => undefined } }} preview testID="shortcuts-preview" />

      <Group title="Sur la page Téléphone" footer="Glissez la poignée pour changer l’ordre. Six raccourcis au plus." testID="shortcuts-chosen">
        {keys.length ? (
          <DragList
            testID="shortcuts-order"
            items={keys}
            keyOf={(k) => k}
            onOrder={(order) => setKeys(order as ShortcutKey[])}
            separator={() => <Separator />}
            render={(k, _i, handle, dragging) => {
              const meta = shortcutMeta(k);
              return (
                <View style={{ backgroundColor: dragging ? colors.surfaceTertiary : g.card }}>
                  <Row
                    icon={meta.icon}
                    tint={meta.tint}
                    label={meta.label}
                    sub={meta.sub}
                    right={
                      <View style={s.rightPair}>
                        <Pressable testID={`shortcut-remove-${k}`} onPress={() => remove(k)} hitSlop={8} style={s.btn} accessibilityRole="button" accessibilityLabel={`${t("Retirer")} ${t(meta.label)}`}>
                          <Lucide name="circle-minus" size={22} color={colors.error} />
                        </Pressable>
                        {handle}
                      </View>
                    }
                  />
                </View>
              );
            }}
          />
        ) : (
          <Row label="Aucun raccourci" sub="La page Téléphone n’en montre pas. Ajoutez-en un ci-dessous." chevron={false} />
        )}
      </Group>

      {rest.length ? (
        <Group title="Ajouter" footer={full ? "Six raccourcis au plus : retirez-en un pour en ajouter un autre." : undefined} testID="shortcuts-add">
          {rest.map((x) => (
            <View key={x.key} style={full ? { opacity: 0.4 } : undefined}>
              <Row
                testID={`shortcut-add-${x.key}`}
                icon={x.icon}
                tint={x.tint}
                label={x.label}
                sub={x.sub}
                onPress={full ? undefined : () => add(x.key)}
                right={<Lucide name="plus" size={20} color={full ? colors.muted : colors.brandPrimary} />}
              />
            </View>
          ))}
        </Group>
      ) : null}

      {changed ? (
        <Group>
          <Row testID="shortcuts-reset" icon="rotate-ccw" tint={TINT.gray} label="Revenir aux raccourcis d’origine" onPress={() => save(DEFAULT_SHORTCUTS)} chevron={false} />
        </Group>
      ) : null}
      <View style={{ height: 40 }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  caption: { marginTop: 4, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  rightPair: { flexDirection: "row", alignItems: "center", gap: 2, marginRight: -6 },
  btn: { width: 34, height: 40, alignItems: "center", justifyContent: "center" },
}));
