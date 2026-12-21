// Réglages › Horloge › Modifier (V13) : « Mes cadrans » rangés comme les listes « Modifier » d'iPhone — « − » rouge pour
// enlever, la poignée ≡ pour changer l'ordre (c'est l'ordre du carrousel et de l'appui long sur l'objet), « Ajouter un
// cadran » dessous. Il reste toujours au moins un cadran.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, View } from "react-native";

import { clockFace, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, mineOrDefault } from "@/src/api";
import { FaceThumb } from "@/src/components/ClockFaces";
import { DragList } from "@/src/components/DragList";
import { GlassButton } from "@/src/components/GlassButton";
import { Group, MenuRow, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { SET_TINT } from "@/src/clockSettings";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

export default function MyFaces() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const mine = mineOrDefault(o.mine, m.clockStyle);
  const save = (next: ClockStyle[]) => {
    const all = { ...o, mine: next };
    m.patchDevice({ clock_options: all }, { clock_options: all });
  };
  // V14 (maquette B9b, 20/12) : seulement « OK » en haut à droite : on ajoute un cadran depuis la carte « + » au bout du
  // carrousel de l'Horloge, une deuxième entrée ici était de trop
  const ok = <GlassButton testID="myfaces-ok" text={t("OK")} label={t("OK")} tint={colors.brandPrimary} onPress={() => (router.canGoBack() ? router.back() : router.replace("/reglages/horloge"))} />;
  const render = (st: ClockStyle, _i: number, handle: React.ReactNode, dragging: boolean) => {
    const f = clockFace(st);
    const last = mine.length <= 1;
    return (
      <View style={[s.row, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }]} testID={`myfaces-row-${st}`}>
        <Pressable
          hitSlop={8}
          disabled={last}
          onPress={() => (haptic("light"), save(mine.filter((x) => x !== st)))}
          style={[s.minus, { backgroundColor: last ? colors.border : TINT.red }]}
          testID={`myfaces-remove-${st}`}
          accessibilityLabel={`${t("Retirer")} ${t(f.label)}`}
        >
          <View style={s.minusBar} />
        </Pressable>
        <FaceThumb style={st} width={74} shadow={false} />
        <Text style={s.label} numberOfLines={1}>{t(f.label)}</Text>
        {handle}
      </View>
    );
  };
  return (
    <SubPage title="Mes cadrans" back="Horloge" fixedTitle right={ok} testID="settings-myfaces">
      <View style={[s.card, { backgroundColor: g.card, marginTop: 22 }]}>
        <DragList
          testID="myfaces-drag"
          items={mine}
          keyOf={(st) => st}
          onOrder={(keys) => save(keys as ClockStyle[])}
          render={render}
          separator={() => <View style={[s.sep, { backgroundColor: colors.divider }]} />}
        />
      </View>
      <Text style={s.foot}>{t("L’ordre ici est l’ordre du carrousel, et celui de l’appui long sur le bouton de l’objet. Il faut garder au moins un cadran.")}</Text>
      {/* V14 (maquette « Mes cadrans ») : l'horloge change de cadran toute seule, dans l'ordre de cette liste */}
      <View style={{ marginTop: 22 }}>
        <Group>
          <MenuRow
            icon="shuffle"
            tint={SET_TINT.auto}
            testID="myfaces-auto"
            label="Changer de cadran tout seul"
            value={o.auto_face ?? "off"}
            options={[
              { value: "off", label: "Jamais" },
              { value: "day", label: "Chaque jour" },
              { value: "hour", label: "Chaque heure" },
            ]}
            onChange={(v) => {
              const all = { ...o, auto_face: v };
              m.patchDevice({ clock_options: all }, { clock_options: all });
            }}
          />
        </Group>
      </View>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  ok: { fontFamily: fonts.semibold, fontSize: fs.body },
  card: { borderRadius: radii.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 6, paddingVertical: 10 },
  minus: { width: 22, height: 22, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  minusBar: { width: 10, height: 2.5, borderRadius: radii.round, backgroundColor: ink.white },
  label: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  sep: { height: 1, marginLeft: 136 },
  addRow: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  plus: { width: 22, height: 22, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  addText: { fontFamily: fonts.regular, fontSize: fs.body },
  foot: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
