// V13 · Horloge « Mes cadrans » : les morceaux partagés par la page Horloge et la page « Modifier ».
//   - FaceThumb : l'aperçu d'un cadran dans le cadre en noyer (comme au mur) ;
//   - FamilyIcon : la petite icône d'une famille (« 12 » Chiffres, horloge Aiguilles, « Aa » Mots, soleil Journée, « M » 1900) ;
//   - AddFaceSheet : « Ajouter un cadran », comme la galerie de widgets de l'iPhone — on cherche, ou l'on choisit une
//     famille ; dans la famille, on fait glisser ses cadrans et l'on touche « Ajouter à Mes cadrans ».
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, useWindowDimensions, View } from "react-native";

import { CLOCK_FAMILIES, CLOCK_STYLES, ClockFamily, ClockStyle, CORNER_PX, DEFAULT_CLOCK_OPTIONS, faceOptions, ScreenCorners } from "@/src/api";
import { WALNUT } from "@/src/components/WalnutFrame";
import { EinkClockScaled } from "@/src/components/EinkClockCanvas";
import { useGrouped } from "@/src/components/IosList";
import { MiniCanvas } from "@/src/components/ModePanels";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

/** L'aperçu d'un cadran dans le cadre en noyer.
 * V13 (09/12, Malo : « les cadres ne sont pas égaux entre eux, reprendre les mêmes cadres ») : c'est le vrai cadre
 * de l'accueil (WALNUT : bois de 8, coins de 16 ; l'écran aux coins réglés dans Réglages › Écran), dessiné à sa
 * taille réelle (361 de large) puis réduit d'un bloc. Toutes les vignettes sont donc la même image à une autre
 * échelle : mêmes proportions du bois, mêmes coins, et le cadran posé exactement comme au mur. */
const FRAME_W = 361; // le grand aperçu de l'accueil, cadre compris
const SCREEN_W = FRAME_W - 2 * 8;
const SCREEN_H = (SCREEN_W * 480) / 800;
export function FaceThumb({ style, width, shadow = true, message, testID }: { style: ClockStyle; width: number; shadow?: boolean; message?: string | null; testID?: string }) {
  const m = useMetro();
  const o = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const k = width / FRAME_W;
  const fullH = SCREEN_H + 16;
  const corner = Math.max(6, (CORNER_PX[(m.device?.screen_corners ?? "soft") as ScreenCorners] * SCREEN_W) / 800);
  return (
    <View testID={testID} style={{ width, height: fullH * k }}>
      <View
        pointerEvents="none"
        style={[
          WALNUT,
          { position: "absolute", width: FRAME_W, left: (width - FRAME_W) / 2, top: (fullH * k - fullH) / 2, transform: [{ scale: k }] },
          shadow ? null : { shadowOpacity: 0, elevation: 0 },
        ]}
      >
        <MiniCanvas dark={faceOptions(o, style).dark} bare width={SCREEN_W} radius={corner}>
          <EinkClockScaled width={345} height={207} style={style} data={m.clockInfo} options={o} message={message ?? null} />
        </MiniCanvas>
      </View>
    </View>
  );
}

export function FamilyIcon({ family, size = 36 }: { family: ClockFamily; size?: number }) {
  const f = CLOCK_FAMILIES.find((x) => x.key === family) ?? CLOCK_FAMILIES[0];
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.24), backgroundColor: f.tint, alignItems: "center", justifyContent: "center" }}>
      {f.glyph ? (
        <Text style={[{ color: "#FFFFFF", fontSize: Math.round(size * 0.42), fontFamily: fonts.bold }, family === "1900" ? { fontFamily: "serif", fontWeight: "800" } : null]}>
          {f.glyph}
        </Text>
      ) : (
        <Lucide name={f.icon as any} size={Math.round(size * 0.55)} color="#FFFFFF" />
      )}
    </View>
  );
}

const facesOf = (k: ClockFamily) => CLOCK_STYLES.filter((c) => c.family === k);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** « Ajouter un cadran » (idée A) : la liste des familles, puis la page d'une famille */
export function AddFaceSheet({ visible, onClose, mine, onAdd, startFamily }: { visible: boolean; onClose: () => void; mine: ClockStyle[]; onAdd: (st: ClockStyle) => void; startFamily?: ClockFamily | null }) {
  const [family, setFamily] = useState<ClockFamily | null>(startFamily ?? null);
  const [q, setQ] = useState("");
  const close = () => {
    onClose();
    setTimeout(() => (setFamily(null), setQ("")), 300);
  };
  const s = useStyles();
  const { colors } = useTheme();
  const head = (
    <View style={s.nav}>
      <Pressable hitSlop={10} onPress={() => (family ? setFamily(null) : close())} testID={family ? "addface-back" : "addface-cancel"} style={s.navSide}>
        {family ? <Lucide name="chevron-left" size={22} color={colors.brandPrimary} /> : null}
        <Text style={[s.navLink, { color: colors.brandPrimary }]}>{t(family ? "Retour" : "Annuler")}</Text>
      </Pressable>
      <Text style={s.navTitle} numberOfLines={1}>
        {t(family ? CLOCK_FAMILIES.find((f) => f.key === family)!.label : "Ajouter un cadran")}
      </Text>
      <View style={s.navSide} />
    </View>
  );
  return (
    <Sheet visible={visible} title="Ajouter un cadran" onClose={close} header={head} grouped testID="addface-sheet">
      {family ? (
        <FamilyPager family={family} mine={mine} onAdd={(st) => (onAdd(st), close())} />
      ) : (
        <FamilyList q={q} setQ={setQ} mine={mine} onFamily={setFamily} onAdd={(st) => (onAdd(st), close())} />
      )}
    </Sheet>
  );
}

export function FamilyList({ q, setQ, mine, onFamily, onAdd }: { q: string; setQ: (s: string) => void; mine: ClockStyle[]; onFamily: (f: ClockFamily) => void; onAdd: (st: ClockStyle) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const found = q.trim() ? CLOCK_STYLES.filter((c) => norm(`${t(c.label)} ${t(c.desc)} ${t(CLOCK_FAMILIES.find((f) => f.key === c.family)!.label)}`).includes(norm(q.trim()))) : null;
  return (
    <View>
      <View style={[s.search, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name="search" size={17} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={t("Rechercher un cadran")} placeholderTextColor={colors.muted} style={[s.searchInput, { color: colors.onSurface }]} testID="addface-search" returnKeyType="search" />
        {q ? (
          <Pressable hitSlop={8} onPress={() => setQ("")}>
            <Lucide name="circle-x" size={17} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {found ? (
        <View style={[s.card, { backgroundColor: g.card, marginTop: 18 }]}>
          {found.length ? (
            found.map((c, i) => {
              const have = mine.includes(c.style);
              return (
                <Pressable key={c.style} testID={`addface-found-${c.style}`} disabled={have} onPress={() => (haptic("success"), onAdd(c.style))} style={[s.foundRow, i ? { borderTopWidth: 1, borderTopColor: colors.divider } : null]}>
                  <FaceThumb style={c.style} width={74} shadow={false} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowLabel}>{t(c.label)}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{t(c.desc)}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: have ? colors.brandPrimary : colors.brandHalo }]}>
                    <Lucide name={have ? "check" : "plus"} size={15} color={have ? colors.onBrandPrimary : colors.brandPrimary} />
                  </View>
                </Pressable>
              );
            })
          ) : (
            <Text style={[s.rowSub, { padding: 16 }]}>{t("Aucun cadran ne porte ce nom.")}</Text>
          )}
        </View>
      ) : (
        <>
          <Text style={s.section}>{t("Nouveau")}</Text>
          {/* V14 : les 6 nouveaux cadrans (Aiguilles, Mots, Journée) — chaque famille en a maintenant 5 */}
          <Pressable testID="addface-featured" onPress={() => (haptic("select"), onFamily("words"))} style={[s.card, s.featured, { backgroundColor: g.card }]}>
            <FaceThumb style="croises" width={130} shadow={false} />
            <View style={{ flex: 1 }}>
              <Text style={s.featTitle}>{t("6 nouveaux cadrans")}</Text>
              <Text style={s.featSub}>{t("Mots croisés, Le ticket, La ligne, Le temps qui passe, La frise et La journée en %.")}</Text>
            </View>
          </Pressable>
          <View style={[s.card, { backgroundColor: g.card, marginTop: 22 }]}>
            {CLOCK_FAMILIES.map((f, i) => {
              const n = facesOf(f.key).length;
              return (
                <Pressable
                  key={f.key}
                  testID={`addface-family-${f.key}`}
                  onPress={() => (haptic("select"), onFamily(f.key))}
                  style={({ pressed }) => [s.famRow, i ? { borderTopWidth: 1, borderTopColor: colors.divider } : null, pressed ? { backgroundColor: colors.surfaceTertiary } : null]}
                >
                  <FamilyIcon family={f.key} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowLabel}>{t(f.label)}</Text>
                    <Text style={s.rowSub}>{`${n} ${t(n > 1 ? "cadrans" : "cadran")}`}</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.border} />
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

// V12.5.5 (photo de Malo) : la feuille a ses marges (20 points) ; le défilé en sort pour aller d'un bord à l'autre
// et se centre sur SA largeur mesurée (avant : celle de l'écran, la carte était décalée et coupée à droite).
// Placé une seule fois sur le premier cadran : avant, chaque nouvelle mise en page le ramenait au premier.
const SHEET_PAD = 20;
// V14 (point 4) : aussi en page (« Ajouter un cadran » n'est plus une feuille) : la bande sort de la marge de la page
// (16 au lieu des 20 de la feuille), et le bouton du bas est posé par la page (onFace dit quel cadran est au milieu)
export function FamilyPager({ family, mine, onAdd, pad = SHEET_PAD, onFace, noButton }: { family: ClockFamily; mine: ClockStyle[]; onAdd: (st: ClockStyle) => void; pad?: number; onFace?: (st: ClockStyle, pick: () => ClockStyle) => void; noButton?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const faces = useMemo(() => facesOf(family), [family]);
  // on ouvre sur le premier cadran qui n'est pas encore dans Mes cadrans
  const [first] = useState(() => Math.max(0, faces.findIndex((c) => !mine.includes(c.style))));
  const [i, setI] = useState(first);
  const iRef = useRef(first);
  const [boxW, setBoxW] = useState(0);
  const w = boxW || screenW;
  const cardW = Math.round(Math.min(w - 72, 360));
  const GAP = 10;
  const step = cardW + GAP;
  const side = (w - cardW) / 2;
  const scroller = useRef<any>(null);
  const placed = useRef(false);
  // V13 (09/12, capture de Malo : « Ajouter » sous un cadran déjà ajouté) : sur Android, « contentOffset » ne fait rien
  // et le premier scrollTo partait parfois avant que les cadrans soient posés : la bande restait sur un autre cadran
  // (Empilé, déjà ajouté) pendant que le nom et le bouton parlaient de celui d'après (Points). La bande est replacée
  // jusqu'à ce qu'elle y soit, et le cadran choisi suit toujours la place réelle de la bande.
  const offset = useRef<number | null>(null); // la place réelle de la bande (null : pas encore connue)
  const moved = useRef(false); // le doigt a pris la bande : on ne la replace plus
  const place = () => {
    if (!moved.current) scroller.current?.scrollTo({ x: first * step, animated: false });
  };
  useEffect(() => {
    if (!boxW) return;
    const ids = [30, 120, 300].map((ms) => setTimeout(place, ms));
    const check = setTimeout(() => {
      if (moved.current || offset.current == null) return;
      sync(offset.current, false);
    }, 450);
    return () => (ids.forEach(clearTimeout), clearTimeout(check));
  }, [boxW]); // eslint-disable-line react-hooks/exhaustive-deps
  const face = faces[i] ?? faces[0];
  const have = mine.includes(face.style);
  const famLabel = t(CLOCK_FAMILIES.find((f) => f.key === family)!.label);
  const go = (k: number) => {
    scroller.current?.scrollTo({ x: k * step, animated: true });
    if (k !== iRef.current) haptic("select");
    iRef.current = k;
    setI(k);
  };
  // V13 (10/12, capture de Malo : « 3 sur 5 · À aiguilles » sous La plaque, et le mauvais cadran ajouté) : sur Android
  // le dernier évènement de défilement (limité à un toutes les 32 ms) se perd parfois quand la bande s'aimante.
  // Le cadran choisi est donc recalculé à chaque arrêt (fin du doigt, fin de l'élan) et au moment d'appuyer sur Ajouter.
  const sync = (x: number, buzz = true) => {
    offset.current = x;
    const k = Math.max(0, Math.min(faces.length - 1, Math.round(x / step)));
    if (k !== iRef.current) {
      if (buzz) haptic("select");
      iRef.current = k;
      setI(k);
    }
    return k;
  };
  const current = () => (offset.current == null ? iRef.current : Math.max(0, Math.min(faces.length - 1, Math.round(offset.current / step))));
  // la page sait quel cadran est au milieu, et peut redemander la place réelle de la bande au moment d'ajouter
  useEffect(() => {
    onFace?.(face.style, () => {
      const k = current();
      if (k !== iRef.current) sync(k * step, false);
      return (faces[k] ?? face).style;
    });
  }, [face.style, step]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View>
      <Text style={s.kicker} testID="addface-count">{`${famLabel} · ${i + 1} ${t("sur")} ${faces.length}`}</Text>
      <View style={{ marginHorizontal: -pad, height: cardW * 0.6 + 40 }} onLayout={(e) => setBoxW(Math.round(e.nativeEvent.layout.width))}>
        {boxW ? (
          <ScrollView
            ref={scroller}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={step}
            decelerationRate="fast"
            disableIntervalMomentum
            contentOffset={{ x: first * step, y: 0 }}
            onLayout={() => {
              if (placed.current) return;
              placed.current = true;
              place();
            }}
            onContentSizeChange={place}
            onScrollBeginDrag={() => {
              moved.current = true;
            }}
            contentContainerStyle={{ paddingHorizontal: side, gap: GAP, paddingVertical: 14 }}
            // le nom et les points suivent le doigt (pas seulement à l'arrêt)
            scrollEventThrottle={32}
            onScroll={(e: any) => sync(e.nativeEvent.contentOffset.x)}
            onScrollEndDrag={(e: any) => sync(e.nativeEvent.contentOffset.x)}
            onMomentumScrollEnd={(e: any) => sync(e.nativeEvent.contentOffset.x)}
            testID="addface-pager"
          >
            {faces.map((c, k) => (
              <Pressable key={c.style} onPress={() => go(k)} style={{ opacity: k === i ? 1 : 0.5 }} testID={`addface-face-${c.style}`}>
                <FaceThumb style={c.style} width={cardW} shadow={k === i} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
      <Text style={s.faceName}>{t(face.label)}</Text>
      <Text style={s.faceDesc} numberOfLines={2}>{t(face.desc)}</Text>
      <View style={s.dots}>
        {faces.map((c, k) => (
          <View key={c.style} style={[s.dot, { backgroundColor: k === i ? colors.onSurface : colors.muted, opacity: k === i ? 1 : 0.35 }]} />
        ))}
      </View>
      {noButton ? null : <View style={{ marginTop: 32 }}>
        {have ? (
          <View style={[s.primary, { backgroundColor: colors.surfaceTertiary }]} testID="addface-have">
            <Lucide name="check" size={18} color={colors.success} />
            <Text style={[s.primaryText, { color: colors.success }]}>{t("Déjà dans Mes cadrans")}</Text>
          </View>
        ) : (
          <PressableScale testID="addface-add" onPress={() => {
              // le cadran réellement au milieu de la bande, pas un état en retard
              const k = current();
              if (k !== iRef.current) sync(k * step, false);
              const f = faces[k] ?? face;
              if (mine.includes(f.style)) return;
              haptic("success");
              onAdd(f.style);
            }} scaleTo={0.97} style={[s.primary, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
            <Text style={[s.primaryText, { color: colors.onBrandPrimary }]}>{t("Ajouter à Mes cadrans")}</Text>
          </PressableScale>
        )}
      </View>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  nav: { flexDirection: "row", alignItems: "center", height: 44 },
  navSide: { width: 90, flexDirection: "row", alignItems: "center" },
  navLink: { fontFamily: fonts.regular, fontSize: 17 },
  navTitle: { flex: 1, textAlign: "center", fontFamily: fonts.bold, fontSize: 17, color: c.onSurface },
  search: { height: 38, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 10 },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 17, paddingVertical: 0 },
  section: { marginTop: 18, paddingHorizontal: 4, paddingBottom: 8, fontFamily: fonts.medium, fontSize: 13.5, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  card: { borderRadius: 22, overflow: "hidden" },
  featured: { padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  featTitle: { fontFamily: fonts.bold, fontSize: 17, color: c.onSurface },
  featSub: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, marginTop: 2 },
  famRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 11 },
  foundRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  kicker: { textAlign: "center", marginTop: 18, fontFamily: fonts.medium, fontSize: 13, letterSpacing: 1.2, textTransform: "uppercase", color: c.muted },
  faceName: { textAlign: "center", fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, marginTop: 4 },
  faceDesc: { textAlign: "center", fontFamily: fonts.regular, fontSize: 16, lineHeight: 21, minHeight: 42, color: c.muted, marginTop: 4, paddingHorizontal: 8 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 7, marginTop: 18 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  primary: { height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  primaryText: { fontFamily: fonts.semibold, fontSize: 17 },
}));
