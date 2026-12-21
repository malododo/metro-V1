// V10.5 · « Personnaliser cette page » (accueil, partie Téléphone), rien de plus : les blocs (les voir ou non, leur
// ordre) et Mes lignes (les voir ou non, leur ordre, les minutes à droite ou rien). Les raccourcis se changent
// seulement d'un appui long sur le raccourci (demandé par Malo). La couleur du bandeau reste dans Réglages › Apparence.
//
// V14 (UX-20, maquette F2b choisie par Malo le 20/12) : la même chose, dans le style de l'accueil :
//  - en-tête des feuilles : titre court au centre, « OK » en verre à droite ;
//  - les blocs en trois tuiles, dans l'ordre de l'accueil : toucher montre ou cache, appui long puis glisser range ;
//  - Mes lignes : une rangée par ligne, numérotée, poignée ≡ pour ranger ; toucher la cache ;
//  - les lignes cachées en pastilles grises dessous (toucher la remet, à la fin), à côté de « Ajouter » ;
//  - « À droite des lignes » : Les minutes | Rien.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useContext, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { haptic, reduceMotionNow } from "@/src/a11y";
import { DragList } from "@/src/components/DragList";
import { GlassButton } from "@/src/components/GlassButton";
import { ScrollLock } from "@/src/components/ScrollLock";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { LineBadge, Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { SPRING } from "@/src/motion";
import { orderLines, PHONE_BLOCKS, PhoneBlock, PhoneHome, usePhoneHome } from "@/src/phoneHome";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

type LineItem = { code: string; line: any; station: string };

const GAP = 10;
const TILE_H = 96;

export function PhoneHomeSheet({ visible, onClose, lines }: { visible: boolean; onClose: () => void; lines: LineItem[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [p, save] = usePhoneHome();

  // « Où allez-vous ? » reste toujours en haut : il n'est pas dans les tuiles à ranger (V14, point 2)
  const blocks = p.order.filter((k) => k !== "journey").map((k) => PHONE_BLOCKS.find((b) => b.key === k)!);
  const toggleBlock = (k: PhoneBlock) => {
    const on = p.hidden.includes(k);
    save({ ...p, hidden: on ? p.hidden.filter((x) => x !== k) : [...p.hidden, k] });
  };
  const sorted = orderLines(lines, (l) => l.code, p);
  const shown = sorted.filter((l) => !p.linesHidden.includes(l.code));
  const hiddenLines = sorted.filter((l) => p.linesHidden.includes(l.code));
  const hideLine = (code: string) => (haptic("light"), save({ ...p, linesHidden: [...p.linesHidden, code] }));
  // une ligne remise revient à la fin des lignes montrées
  const showLine = (code: string) => {
    haptic("light");
    const order = [...shown.map((l) => l.code), code, ...hiddenLines.map((l) => l.code).filter((c) => c !== code)];
    save({ ...p, linesHidden: p.linesHidden.filter((x) => x !== code), linesOrder: order });
  };
  const orderShown = (keys: string[]) => save({ ...p, linesOrder: [...keys, ...hiddenLines.map((l) => l.code)] });

  const header = (
    <View style={s.head}>
      <View style={s.headSide} />
      <Text style={s.title} numberOfLines={1}>
        {t("Personnaliser")}
      </Text>
      <View style={[s.headSide, { alignItems: "flex-end" }]}>
        <GlassButton testID="phone-home-ok" text={t("OK")} label={t("OK")} tint={colors.brandPrimary} onPress={onClose} />
      </View>
    </View>
  );

  return (
    <Sheet visible={visible} title={t("Personnaliser cette page")} header={header} onClose={onClose} testID="phone-home-sheet" grouped>
      <Text style={s.section}>{t("Sur l’accueil, dans cet ordre")}</Text>
      <BlockTiles p={p} blocks={blocks} onToggle={toggleBlock} onOrder={(keys) => save({ ...p, order: ["journey", ...keys] })} />

      {sorted.length ? (
        <>
          <Text style={[s.section, { marginTop: 26 }]}>{t("Mes lignes, dans cet ordre")}</Text>
          {shown.length ? (
            <DragList
              testID="phone-lines-drag"
              items={shown}
              keyOf={(l) => l.code}
              onOrder={orderShown}
              separator={() => <View style={{ height: 8 }} />}
              render={(l, i, handle, dragging) => (
                <Pressable
                  testID={`phone-line-${l.code}`}
                  accessibilityRole="button"
                  accessibilityHint={t("Cacher")}
                  onPress={() => hideLine(l.code)}
                  style={({ pressed }) => [s.lineRow, { backgroundColor: dragging || pressed ? colors.surfaceTertiary : colors.surface }]}
                >
                  <View style={[s.num, { backgroundColor: colors.brandPrimary + "1F" }]}>
                    <Text style={[s.numText, { color: colors.brandPrimary }]}>{i + 1}</Text>
                  </View>
                  <View style={s.badgeCol}>
                    <LineBadge line={l.line} />
                  </View>
                  <Text style={s.lineName} numberOfLines={1}>
                    {l.station}
                  </Text>
                  {handle}
                </Pressable>
              )}
            />
          ) : (
            <Text style={s.hint}>{t("Aucune ligne sur l’accueil.")}</Text>
          )}
        </>
      ) : null}

      <View style={{ marginTop: sorted.length ? 18 : 26 }}>
        {hiddenLines.length ? <Text style={s.small}>{t("Cachées")}</Text> : null}
        <View style={s.chips}>
          {hiddenLines.map((l) => (
            <Pressable
              key={l.code}
              testID={`phone-line-${l.code}-show`}
              accessibilityRole="button"
              accessibilityLabel={`${l.station}, ${t("Montrer")}`}
              onPress={() => showLine(l.code)}
              style={({ pressed }) => [s.chip, { borderColor: colors.border }, pressed && { backgroundColor: colors.surfaceTertiary }]}
            >
              <View style={{ opacity: 0.45 }}>
                <LineBadge line={l.line} />
              </View>
              <Text style={[s.chipText, { color: colors.muted }]} numberOfLines={1}>
                {l.station}
              </Text>
            </Pressable>
          ))}
          <Pressable
            testID="phone-lines-add"
            accessibilityRole="button"
            accessibilityLabel={t("Ajouter une ligne")}
            onPress={() => (onClose(), router.push("/departs"))}
            style={({ pressed }) => [s.chip, s.addChip, { backgroundColor: colors.brandPrimary + (pressed ? "33" : "1F") }]}
          >
            <Lucide name="plus" size={18} color={colors.brandPrimary} />
            <Text style={[s.chipText, { color: colors.brandPrimary, fontFamily: fonts.semibold }]}>{t("Ajouter")}</Text>
          </Pressable>
        </View>
      </View>

      <Text style={[s.section, { marginTop: 26 }]}>{t("À droite des lignes")}</Text>
      <Segmented
        testID="phone-lines-minutes"
        value={p.minutes ? "min" : "none"}
        options={[
          { value: "min", label: t("Les minutes") },
          { value: "none", label: t("Rien") },
        ]}
        onChange={(v) => save({ ...p, minutes: v === "min" })}
      />
    </Sheet>
  );
}

/** Les trois blocs en tuiles, dans l'ordre de l'accueil. Toucher : montrer ou cacher. Appui long puis glisser : ranger. */
function BlockTiles({ p, blocks, onToggle, onOrder }: { p: PhoneHome; blocks: typeof PHONE_BLOCKS; onToggle: (k: PhoneBlock) => void; onOrder: (keys: PhoneBlock[]) => void }) {
  const [w, setW] = useState(0);
  const [held, setHeld] = useState<{ k: PhoneBlock; to: number } | null>(null);
  const lock = useContext(ScrollLock);
  const tileW = w ? (w - GAP * (blocks.length - 1)) / blocks.length : 0;
  const keys = blocks.map((b) => b.key);
  // pendant le geste : où irait la tuile tenue, et la place des autres
  const slotOf = (k: PhoneBlock) => {
    if (!held) return keys.indexOf(k);
    const rest = keys.filter((x) => x !== held.k);
    if (k === held.k) return held.to;
    const i = rest.indexOf(k);
    return i >= held.to ? i + 1 : i;
  };
  return (
    <View style={{ height: TILE_H }} onLayout={(e) => setW(e.nativeEvent.layout.width)} testID="phone-blocks">
      {w
        ? blocks.map((b, i) => (
            <BlockTile
              key={b.key}
              b={b}
              on={!p.hidden.includes(b.key)}
              x={slotOf(b.key) * (tileW + GAP)}
              home={i * (tileW + GAP)}
              w={tileW}
              step={tileW + GAP}
              count={blocks.length}
              index={i}
              onToggle={() => onToggle(b.key)}
              onLift={() => {
                lock(true);
                haptic("select");
                setHeld({ k: b.key, to: i });
              }}
              onMove={(to) => setHeld((h) => (h && h.to !== to ? (haptic("select"), { ...h, to }) : h))}
              onDrop={(to) => {
                lock(false);
                setHeld(null);
                if (to !== i) {
                  const next = keys.filter((x) => x !== b.key);
                  next.splice(to, 0, b.key);
                  onOrder(next);
                }
              }}
            />
          ))
        : null}
    </View>
  );
}

function BlockTile(props: {
  b: (typeof PHONE_BLOCKS)[number];
  on: boolean;
  x: number;
  home: number;
  w: number;
  step: number;
  count: number;
  index: number;
  onToggle: () => void;
  onLift: () => void;
  onMove: (to: number) => void;
  onDrop: (to: number) => void;
}) {
  const { b, on, w } = props;
  const s = useStyles();
  const { colors } = useTheme();
  const x = useSharedValue(props.x);
  const dx = useSharedValue(0);
  const lifted = useSharedValue(0);
  useEffect(() => {
    x.value = reduceMotionNow() ? props.x : withSpring(props.x, SPRING);
  }, [props.x, x]);
  const P = useRef(props);
  P.current = props;
  const target = (d: number) => Math.max(0, Math.min(P.current.count - 1, Math.round((P.current.home + d) / P.current.step)));
  const move = (d: number) => P.current.onMove(target(d));
  const drop = (d: number) => P.current.onDrop(target(d));
  const pan = usePanGesture({
    activateAfterLongPress: 350,
    onActivate: () => {
      "worklet";
      lifted.value = 1;
      dx.value = 0;
      runOnJS(P.current.onLift)();
    },
    onUpdate: (e) => {
      "worklet";
      dx.value = e.translationX;
      runOnJS(move)(e.translationX);
    },
    onDeactivate: (e) => {
      "worklet";
      lifted.value = 0;
      runOnJS(drop)(e.translationX);
      dx.value = 0;
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: () => (haptic("light"), P.current.onToggle()) });
  // le glissement (après l'appui long) d'abord ; un toucher bref, lui, montre ou cache
  const gesture = useExclusiveGestures(pan, tap);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: lifted.value ? P.current.home + dx.value : x.value }, { scale: lifted.value ? 1.05 : 1 }],
    zIndex: lifted.value ? 10 : 1,
  }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={`phone-block-${b.key}`}
        accessible
        accessibilityRole="switch"
        accessibilityLabel={t(b.label)}
        accessibilityState={{ checked: on }}
        style={[s.tile, { width: w, backgroundColor: on ? colors.surface : colors.surfaceTertiary }, on && s.tileOn, style]}
      >
        <View style={[s.icon, { backgroundColor: b.tint, opacity: on ? 1 : 0.4 }]}>
          <Lucide name={b.icon as any} size={17} color={ink.white} />
        </View>
        <View style={[s.check, on ? { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary } : { borderColor: colors.border }]}>
          {on ? <Lucide name="check" size={13} color={ink.white} /> : null}
        </View>
        <Text style={[s.tileLabel, { color: on ? colors.onSurface : colors.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {t(b.label)}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  headSide: { width: 72 },
  title: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  section: { paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  small: { paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.semibold, fontSize: fs.small, color: c.onSurface, opacity: 0.8 },
  hint: { paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  tile: { position: "absolute", left: 0, top: 0, height: TILE_H, borderRadius: radii.card, padding: 12, justifyContent: "space-between" },
  tileOn: { shadowColor: ink.black, shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  check: { position: "absolute", top: 12, right: 12, width: 20, height: 20, borderRadius: radii.round, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  tileLabel: { fontFamily: fonts.semibold, fontSize: fs.text },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 10, height: 48, borderRadius: radii.round, paddingLeft: 10, paddingRight: 4 },
  num: { width: 22, height: 22, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  numText: { fontFamily: fonts.bold, fontSize: fs.small },
  badgeCol: { width: 52, alignItems: "flex-start", overflow: "hidden" },
  lineName: { flex: 1, fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, height: 38, borderRadius: radii.round, borderWidth: 1.5, paddingHorizontal: 12, maxWidth: "100%" },
  addChip: { borderWidth: 0, paddingHorizontal: 14 },
  chipText: { fontFamily: fonts.medium, fontSize: fs.text, flexShrink: 1 },
}));
