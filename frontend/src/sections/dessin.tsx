// Réglages › Dessin : un mot doux, un petit dessin fait du bout du doigt, envoyé sur l'écran pour un moment.
// Le serveur le trace en noir sur blanc (800 × 480) ; l'objet l'affiche à la place de l'écran habituel.
import Lucide from "@react-native-vector-icons/lucide";
import { useMemo, useRef, useState } from "react";
import { Dimensions, Modal, PanResponder, Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { removeDrawing, sendDrawing, Stroke, useDevice } from "@/src/api";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { t } from "@/src/i18n";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const W = 1000; // coordonnées envoyées : 0–1000 en largeur, 0–600 en hauteur (format de l'écran)
const H = 600;
const PX: Record<number, number> = { 1: 4, 2: 8, 3: 14, 4: 22 }; // épaisseur en points de l'écran (800 de large)
const DURATIONS: { value: number; label: string; short: string }[] = [
  { value: 30, label: "30 minutes", short: "30 min" },
  { value: 60, label: "1 heure", short: "1 h" },
  { value: 120, label: "2 heures", short: "2 h" },
  { value: 240, label: "4 heures", short: "4 h" },
  { value: 1440, label: "Jusqu’à demain", short: "Jusqu’à demain" },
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

// Texte posé sur le dessin : coordonnées 0–1000 × 0–600 (coin haut gauche), taille 1 à 4
export type DrawText = { t: string; x: number; y: number; size: 1 | 2 | 3 | 4 };
const TPX: Record<number, number> = { 1: 40, 2: 64, 3: 96, 4: 140 }; // hauteur du texte en coordonnées 0–1000
const textBox = (it: DrawText) => ({ w: Math.max(40, it.t.length * TPX[it.size] * 0.56), h: TPX[it.size] * 1.2 });

// Le cadre de dessin : dans la page, ou tourné d'un quart de tour en plein écran (tout le téléphone, en paysage)
function Canvas({ box, rotated, strokes, current, texts, width, onStroke, onTextMove, testID }: {
  box: number;
  rotated: boolean;
  strokes: Stroke[];
  current: { pts: number[] | null; set: (p: number[] | null) => void };
  texts: DrawText[];
  width: 1 | 2 | 3 | 4;
  onStroke: (s: Stroke) => void;
  onTextMove: (i: number, x: number, y: number) => void;
  testID: string;
}) {
  const k = box / W;
  const cur = useRef<number[]>([]);
  const origin = useRef({ x: 0, y: 0 });
  const drag = useRef<{ i: number; dx: number; dy: number } | null>(null);
  const live = useRef({ texts, width, onStroke, onTextMove, k, rotated });
  live.current = { texts, width, onStroke, onTextMove, k, rotated };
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
          const L = live.current;
          // repère du cadre : dans la page, l'origine se déduit du premier contact ; en plein écran (tourné), de la page
          let lx = locationX, ly = locationY;
          if (L.rotated) {
            const { width: sw, height: sh } = Dimensions.get("window");
            origin.current = { x: sw / 2 + (box * 0.6) / 2, y: sh / 2 - box / 2 };
            lx = pageY - origin.current.y;
            ly = origin.current.x - pageX;
          } else origin.current = { x: pageX - locationX, y: pageY - locationY };
          const x = lx / L.k, y = ly / L.k;
          const hit = L.texts.findIndex((it) => x >= it.x - 10 && x <= it.x + textBox(it).w && y >= it.y - 10 && y <= it.y + textBox(it).h);
          if (hit >= 0) {
            drag.current = { i: hit, dx: x - L.texts[hit].x, dy: y - L.texts[hit].y };
            return;
          }
          drag.current = null;
          cur.current = [Math.round(x), Math.round(y)];
          current.set([...cur.current]);
        },
        onPanResponderMove: (e) => {
          const L = live.current;
          const { pageX, pageY } = e.nativeEvent;
          const lx = L.rotated ? pageY - origin.current.y : pageX - origin.current.x;
          const ly = L.rotated ? origin.current.x - pageX : pageY - origin.current.y;
          const x = Math.max(0, Math.min(W, Math.round(lx / L.k)));
          const y = Math.max(0, Math.min(H, Math.round(ly / L.k)));
          if (drag.current) {
            L.onTextMove(drag.current.i, Math.max(0, x - drag.current.dx), Math.max(0, y - drag.current.dy));
            return;
          }
          const n = cur.current.length;
          if (n >= 2 && Math.abs(cur.current[n - 2] - x) + Math.abs(cur.current[n - 1] - y) < 5) return; // points trop proches
          if (n >= 3998) return;
          cur.current.push(x, y);
          current.set([...cur.current]);
        },
        onPanResponderRelease: () => {
          if (drag.current) {
            drag.current = null;
            return;
          }
          const pts = cur.current;
          if (pts.length >= 2) live.current.onStroke({ points: pts, width: live.current.width });
          cur.current = [];
          current.set(null);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [box],
  );
  return (
    <View
      {...pan.panHandlers}
      testID={testID}
      style={[
        { width: box, height: box * 0.6, backgroundColor: "#F5F4EF", borderRadius: rotated ? 16 : 8, overflow: "hidden" },
        rotated ? { transform: [{ rotate: "90deg" }] } : null,
      ]}
    >
      <Svg width={box} height={box * 0.6}>
        {strokes.map((st, i) => (
          <Path key={i} d={pathOf(st.points, k)} stroke="#111111" strokeWidth={PX[st.width] * (box / 800)} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
        {current.pts ? <Path d={pathOf(current.pts, k)} stroke="#111111" strokeWidth={PX[width] * (box / 800)} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
      </Svg>
      {texts.map((it, i) => (
        <Text
          key={i}
          pointerEvents="none"
          style={{ position: "absolute", left: it.x * k, top: it.y * k, fontFamily: fonts.bold, fontSize: TPX[it.size] * k, lineHeight: TPX[it.size] * k * 1.2, color: "#111111" }}
        >
          {it.t}
        </Text>
      ))}
      {!strokes.length && !current.pts && !texts.length ? (
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 8 }} pointerEvents="none">
          <Lucide name="pencil" size={22} color="#8E8E93" />
          <Text style={{ fontFamily: fonts.regular, fontSize: 15, color: "#8E8E93" }}>Dessinez du bout du doigt</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function Drawing() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { data: device } = useDevice();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [texts, setTexts] = useState<DrawText[]>([]);
  const [history, setHistory] = useState<("s" | "t")[]>([]); // pour « Annuler » : trait ou texte
  const [pts, setPts] = useState<number[] | null>(null);
  const [width, setWidth] = useState<1 | 2 | 3 | 4>(2);
  const [minutes, setMinutes] = useState(120);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [box, setBox] = useState(0); // largeur du cadre à l'écran
  const [full, setFull] = useState(false);
  const [textSheet, setTextSheet] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftSize, setDraftSize] = useState<1 | 2 | 3 | 4>(2);
  const [durOpen, setDurOpen] = useState(false);
  const active = device?.drawing_until && new Date(device.drawing_until).getTime() > Date.now() ? device.drawing_until : null;
  const empty = !strokes.length && !texts.length;
  const win = Dimensions.get("window");
  const fullBox = Math.min(win.height - insets.top - insets.bottom - 120, (win.width - 40) / 0.6);

  const addStroke = (st: Stroke) => {
    setStrokes((list) => [...list, st].slice(-300));
    setHistory((h) => [...h, "s"]);
    setSent(null);
  };
  const moveText = (i: number, x: number, y: number) => setTexts((l) => l.map((it, k) => (k === i ? { ...it, x, y } : it)));
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (last === "s") setStrokes((l) => l.slice(0, -1));
    else setTexts((l) => l.slice(0, -1));
  };
  const placeText = () => {
    const t = draftText.trim().slice(0, 40);
    setTextSheet(false);
    if (!t) return;
    const it: DrawText = { t, x: 60, y: 220, size: draftSize };
    it.x = Math.max(0, Math.round((W - textBox(it).w) / 2));
    setTexts((l) => [...l, it].slice(-12));
    setHistory((h) => [...h, "t"]);
    setDraftText("");
    setSent(null);
  };

  const send = async () => {
    if (empty) return;
    setBusy(true);
    try {
      const d = await sendDrawing(strokes, minutes, texts);
      setSent(d.drawing_until ? `Sur l’écran jusqu’à ${hm(d.drawing_until)}` : "Envoyé");
    } catch {
      setSent("Envoi impossible : réessayez");
    } finally {
      setBusy(false);
    }
  };

  // 9/12 (maquette A, et capture de Malo : la rangée débordait, la poubelle coupée) : les quatre épaisseurs dans une
  // capsule, puis T, Annuler et Effacer en ronds ; tout se partage la largeur et ne déborde plus
  const tools = (
    <View style={s.tools}>
      <View style={[s.widths, { backgroundColor: g.page }]}>
        {([1, 2, 3, 4] as const).map((wv) => (
          <PressableScale key={wv} testID={`drawing-width-${wv}`} onPress={() => setWidth(wv)} style={[s.wbtn, width === wv && { backgroundColor: colors.brandPrimary }]} scaleTo={0.9} accessibilityLabel={`${t("Épaisseur")} ${wv}`}>
            <View style={{ width: 3 + wv * 3.5, height: 3 + wv * 3.5, borderRadius: 20, backgroundColor: width === wv ? colors.onBrandPrimary : colors.onSurface }} />
          </PressableScale>
        ))}
      </View>
      <PressableScale testID="drawing-text" onPress={() => setTextSheet(true)} style={[s.tool, { backgroundColor: g.page }]} scaleTo={0.9}>
        <Lucide name="type" size={19} color={colors.onSurface} />
      </PressableScale>
      <PressableScale testID="drawing-undo" onPress={undo} style={[s.tool, { backgroundColor: g.page }]} scaleTo={0.9} disabled={!history.length}>
        <Lucide name="undo-2" size={19} color={history.length ? colors.onSurface : colors.border} />
      </PressableScale>
      <PressableScale testID="drawing-clear" onPress={() => (setStrokes([]), setTexts([]), setHistory([]))} style={[s.tool, { backgroundColor: g.page }]} scaleTo={0.9} disabled={empty}>
        <Lucide name="trash-2" size={19} color={!empty ? colors.error : colors.border} />
      </PressableScale>
    </View>
  );
  const canvasProps = { strokes, texts, width, onStroke: addStroke, onTextMove: moveText, current: { pts, set: setPts } };

  return (
    <SubPage title="Dessin" back="Réglages" testID="settings-drawing">
      {/* 9/12 (maquette A choisie par Malo, Dessin et Photo suivent Message) : le cadre de l'écran, où l'on dessine ; sous
          lui, ce qui est sur l'écran ; une seule carte (outils, durée en capsule, le bouton) */}
      <View style={{ marginTop: 16 }}>
        <WalnutFrame testID="drawing-frame">
          <View style={s.canvasWrap} onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setBox(e.nativeEvent.layout.width)}>
            {box > 0 && !full ? <Canvas box={box} rotated={false} testID="drawing-canvas" {...canvasProps} /> : null}
            <Pressable testID="drawing-fullscreen" onPress={() => setFull(true)} style={s.expand} hitSlop={8}>
              <Lucide name="maximize-2" size={16} color="#3A3A3C" />
            </Pressable>
          </View>
        </WalnutFrame>
      </View>
      {active ? (
        <View style={s.onScreen} testID="drawing-active">
          <View style={[s.dot, { backgroundColor: "#34C759" }]} />
          <Text style={s.onScreenText} numberOfLines={1}>{`${t("Un dessin est affiché jusqu’à")} ${hm(active)}`}</Text>
          <Pressable testID="drawing-remove" hitSlop={10} onPress={() => removeDrawing().then(() => setSent(null)).catch(() => undefined)}>
            <Text style={s.clear}>{t("Retirer")}</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={s.tipText}>{t("Touchez « T » pour écrire un mot, puis faites-le glisser.")}</Text>
      )}

      <View style={[s.card, { backgroundColor: g.card }]}>
        {tools}
        <View style={s.opts}>
          <Pressable testID="drawing-duration" onPress={() => setDurOpen(true)} style={[s.opt, { backgroundColor: g.page }]} accessibilityRole="button">
            <Lucide name="timer" size={16} color={colors.onSurface} />
            <Text style={s.optText}>{t(DURATIONS.find((x) => x.value === minutes)?.short ?? "2 h")}</Text>
            <Lucide name="chevron-down" size={14} color={colors.muted} />
          </Pressable>
        </View>
        <PrimaryButton testID="drawing-send" label={sent ?? "Afficher sur l’écran"} loading={busy} disabled={empty} onPress={send} />
      </View>
      <Text style={s.foot}>{t("Le dessin remplace l’écran habituel pendant ce temps, puis tout revient. Un appui sur le bouton de l’objet ne l’efface pas : retirez-le d’ici.")}</Text>

      <OptionSheet
        visible={durOpen}
        title={t("Afficher")}
        value={String(minutes)}
        options={DURATIONS.map((x) => ({ value: String(x.value), label: t(x.label) }))}
        onClose={() => setDurOpen(false)}
        onSelect={(v) => (setMinutes(Number(v)), setDurOpen(false))}
        testID="drawing-duration-sheet"
      />

      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)} statusBarTranslucent>
        <View style={[s.fullRoot, { backgroundColor: colors.surface, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={s.fullCanvas}>{full ? <Canvas box={fullBox} rotated testID="drawing-canvas-full" {...canvasProps} /> : null}</View>
          <View style={s.fullBar}>
            <PressableScale testID="drawing-full-text" onPress={() => setTextSheet(true)} style={[s.tool, { backgroundColor: g.card }]} scaleTo={0.9}>
              <Lucide name="type" size={20} color={colors.onSurface} />
            </PressableScale>
            <PressableScale testID="drawing-full-undo" onPress={undo} style={[s.tool, { backgroundColor: g.card }]} scaleTo={0.9}>
              <Lucide name="undo-2" size={20} color={colors.onSurface} />
            </PressableScale>
            {([1, 2, 3, 4] as const).map((wv) => (
              <PressableScale key={wv} onPress={() => setWidth(wv)} style={[s.tool, { backgroundColor: width === wv ? colors.brandPrimary : g.card }]} scaleTo={0.9}>
                <View style={{ width: 4 + wv * 4, height: 4 + wv * 4, borderRadius: 20, backgroundColor: width === wv ? colors.onBrandPrimary : colors.onSurface }} />
              </PressableScale>
            ))}
            <PressableScale testID="drawing-full-close" onPress={() => setFull(false)} style={[s.tool, { backgroundColor: colors.brandPrimary }]} scaleTo={0.9}>
              <Lucide name="check" size={22} color={colors.onBrandPrimary} />
            </PressableScale>
          </View>
        </View>
        <Sheet visible={textSheet} title="Écrire sur le dessin" onClose={() => setTextSheet(false)} testID="drawing-text-sheet-full">
          {textForm()}
        </Sheet>
      </Modal>

      <Sheet visible={textSheet && !full} title="Écrire sur le dessin" onClose={() => setTextSheet(false)} testID="drawing-text-sheet">
        {textForm()}
      </Sheet>
    </SubPage>
  );

  function textForm() {
    return (
      <View style={{ gap: 14 }}>
        <TextInput
          testID="drawing-text-input"
          value={draftText}
          onChangeText={(v: string) => setDraftText(v.slice(0, 40))}
          placeholder="Bonne journée !"
          placeholderTextColor={colors.muted}
          style={s.textInput}
          autoFocus
        />
        <View style={s.sizes}>
          {([1, 2, 3, 4] as const).map((z) => (
            <Pressable key={z} onPress={() => setDraftSize(z)} style={[s.sizeBtn, { backgroundColor: draftSize === z ? colors.brandPrimary : g.card }]} testID={`drawing-text-size-${z}`}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 12 + z * 4, color: draftSize === z ? colors.onBrandPrimary : colors.onSurface }}>A</Text>
            </Pressable>
          ))}
        </View>
        <PrimaryButton testID="drawing-text-place" label="Placer le texte" disabled={!draftText.trim()} onPress={placeText} />
      </View>
    );
  }
}

const useStyles = makeStyles((c) => ({
  canvasWrap: { width: "100%", aspectRatio: 5 / 3 },
  expand: { position: "absolute", right: 8, top: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.85)", alignItems: "center", justifyContent: "center" },
  tipText: { marginTop: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textAlign: "center" },
  onScreen: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginHorizontal: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  onScreenText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  clear: { fontFamily: fonts.medium, fontSize: 14, color: c.error },
  card: { marginTop: 16, borderRadius: 22, padding: 14, gap: 12 },
  opts: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  opt: { height: 34, borderRadius: 100, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  optText: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  foot: { marginTop: 8, marginHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  wbtn: { flex: 1, height: 36, borderRadius: 100, alignItems: "center", justifyContent: "center" },
  fullRoot: { flex: 1 },
  fullCanvas: { flex: 1, alignItems: "center", justifyContent: "center" },
  fullBar: { flexDirection: "row", justifyContent: "center", gap: 10, paddingVertical: 12 },
  textInput: { height: 50, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  sizes: { flexDirection: "row", gap: 10, justifyContent: "center" },
  sizeBtn: { width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  canvas: { marginTop: 20, width: "100%", aspectRatio: 5 / 3, borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  hint: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 6 },
  hintText: { fontFamily: fonts.regular, fontSize: 15, color: "#8E8E93" },
  tools: { flexDirection: "row", alignItems: "center", gap: 8 },
  widths: { flex: 1, flexDirection: "row", borderRadius: 100, padding: 3, minWidth: 0 },
  tool: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
}));
