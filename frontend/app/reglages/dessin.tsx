// Réglages › Dessin : un mot doux, un petit dessin fait du bout du doigt, envoyé sur l'écran pour un moment.
// Le serveur le trace en noir sur blanc (800 × 480) ; l'objet l'affiche à la place de l'écran habituel.
import Lucide from "@react-native-vector-icons/lucide";
import { useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { removeDrawing, sendDrawing, Stroke, useDevice } from "@/src/api";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const W = 1000; // coordonnées envoyées : 0–1000 en largeur, 0–600 en hauteur (format de l'écran)
const H = 600;
const PX: Record<number, number> = { 1: 4, 2: 8, 3: 14, 4: 22 }; // épaisseur en points de l'écran (800 de large)
const DURATIONS: MenuOption<number>[] = [
  { value: 30, label: "30 minutes" },
  { value: 60, label: "1 heure" },
  { value: 120, label: "2 heures" },
  { value: 240, label: "4 heures" },
  { value: 1440, label: "Jusqu’à demain" },
];

const pathOf = (pts: number[], k: number) => {
  if (pts.length < 2) return "";
  let d = `M${pts[0] * k} ${pts[1] * k}`;
  if (pts.length === 2) d += ` L${pts[0] * k + 0.1} ${pts[1] * k}`;
  for (let i = 2; i < pts.length; i += 2) d += ` L${pts[i] * k} ${pts[i + 1] * k}`;
  return d;
};
const hm = (iso: string) => {
  const d = new Date(iso);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function Drawing() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [current, setCurrent] = useState<number[] | null>(null);
  const [width, setWidth] = useState<1 | 2 | 3 | 4>(2);
  const [minutes, setMinutes] = useState(120);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [box, setBox] = useState(0); // largeur du cadre à l'écran
  const cur = useRef<number[]>([]);
  const origin = useRef({ x: 0, y: 0 });
  const k = box / W;
  const active = device?.drawing_until && new Date(device.drawing_until).getTime() > Date.now() ? device.drawing_until : null;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (e) => {
          const { locationX, locationY, pageX, pageY } = e.nativeEvent;
          origin.current = { x: pageX - locationX, y: pageY - locationY }; // coin du cadre (les positions suivantes en dépendent)
          cur.current = [Math.round(locationX / k), Math.round(locationY / k)];
          setCurrent([...cur.current]);
        },
        onPanResponderMove: (e) => {
          const x = Math.max(0, Math.min(W, Math.round((e.nativeEvent.pageX - origin.current.x) / k)));
          const y = Math.max(0, Math.min(H, Math.round((e.nativeEvent.pageY - origin.current.y) / k)));
          const n = cur.current.length;
          if (n >= 2 && Math.abs(cur.current[n - 2] - x) + Math.abs(cur.current[n - 1] - y) < 5) return; // points trop proches
          if (n >= 3998) return;
          cur.current.push(x, y);
          setCurrent([...cur.current]);
        },
        onPanResponderRelease: () => {
          const pts = cur.current;
          if (pts.length >= 2) setStrokes((list) => [...list, { points: pts, width }].slice(-300));
          cur.current = [];
          setCurrent(null);
          setSent(null);
        },
      }),
    [k, width],
  );

  const send = async () => {
    if (!strokes.length) return;
    setBusy(true);
    try {
      const d = await sendDrawing(strokes, minutes);
      setSent(d.drawing_until ? `Sur l’écran jusqu’à ${hm(d.drawing_until)}` : "Envoyé");
    } catch {
      setSent("Envoi impossible : réessayez");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SubPage title="Dessin" back="Réglages" testID="settings-drawing">
      <View
        style={[s.canvas, { backgroundColor: "#F5F4EF", borderColor: colors.border }]}
        onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setBox(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
        testID="drawing-canvas"
      >
        {box > 0 ? (
          <Svg width={box} height={box * 0.6}>
            {strokes.map((st, i) => (
              <Path key={i} d={pathOf(st.points, k)} stroke="#111111" strokeWidth={PX[st.width] * (box / 800)} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ))}
            {current ? <Path d={pathOf(current, k)} stroke="#111111" strokeWidth={PX[width] * (box / 800)} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
          </Svg>
        ) : null}
        {!strokes.length && !current ? (
          <View style={s.hint} pointerEvents="none">
            <Lucide name="pencil" size={22} color="#8E8E93" />
            <Text style={s.hintText}>Dessinez du bout du doigt</Text>
          </View>
        ) : null}
      </View>

      <View style={s.tools}>
        <View style={s.widths}>
          {([1, 2, 3, 4] as const).map((wv) => (
            <PressableScale key={wv} testID={`drawing-width-${wv}`} onPress={() => setWidth(wv)} style={[s.tool, { backgroundColor: width === wv ? colors.brandPrimary : g.card }]} scaleTo={0.9}>
              <View style={{ width: 4 + wv * 4, height: 4 + wv * 4, borderRadius: 20, backgroundColor: width === wv ? colors.onBrandPrimary : colors.onSurface }} />
            </PressableScale>
          ))}
        </View>
        <View style={s.widths}>
          <PressableScale testID="drawing-undo" onPress={() => setStrokes((l) => l.slice(0, -1))} style={[s.tool, { backgroundColor: g.card }]} scaleTo={0.9} disabled={!strokes.length}>
            <Lucide name="undo-2" size={20} color={strokes.length ? colors.onSurface : colors.border} />
          </PressableScale>
          <PressableScale testID="drawing-clear" onPress={() => setStrokes([])} style={[s.tool, { backgroundColor: g.card }]} scaleTo={0.9} disabled={!strokes.length}>
            <Lucide name="trash-2" size={20} color={strokes.length ? colors.error : colors.border} />
          </PressableScale>
        </View>
      </View>

      <Group footer="Le dessin remplace l’écran habituel pendant ce temps, puis tout revient. Un appui sur le bouton de l’objet ne l’efface pas : retirez-le d’ici.">
        <MenuRow testID="drawing-duration" icon="timer" tint={TINT.orange} label="Afficher" value={minutes} options={DURATIONS} onChange={setMinutes} />
      </Group>

      <View style={{ marginTop: 18 }}>
        <PrimaryButton testID="drawing-send" label={sent ?? "Envoyer sur l’écran"} loading={busy} disabled={!strokes.length} onPress={send} />
      </View>

      {active ? (
        <Group title="Sur l’écran">
          <Row testID="drawing-active" icon="image" tint={TINT.yellow} label="Un dessin est affiché" value={`jusqu’à ${hm(active)}`} chevron={false} />
          <Row testID="drawing-remove" label="Retirer le dessin" danger chevron={false} onPress={() => removeDrawing().then(() => setSent(null)).catch(() => undefined)} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  canvas: { marginTop: 20, width: "100%", aspectRatio: 5 / 3, borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  hint: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 6 },
  hintText: { fontFamily: fonts.regular, fontSize: 15, color: "#8E8E93" },
  tools: { marginTop: 14, flexDirection: "row", justifyContent: "space-between" },
  widths: { flexDirection: "row", gap: 8 },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
}));
