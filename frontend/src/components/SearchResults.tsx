// V14, point 1 : la liste de recherche, la même partout (Où allez-vous ?, Trajet) : une seule carte blanche, une ligne
// par résultat — son icône, son nom (la partie tapée en gras), sa ville et sa distance. Le classement est dans
// src/placeSearch.ts. Et la fiche d'un lieu : la vraie carte de l'appli (même fond, mêmes lignes que la grande carte),
// le point qu'on peut déplacer, puis « Y aller ».
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { placeIcon, TransitMode } from "@/src/api";
import { VectorMap } from "@/src/components/VectorMap";
import { SHEET_APRON, SheetBody, SheetDim, SheetModal, useSheetDrag } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { fold, Hit } from "@/src/placeSearch";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { haptic } from "@/src/a11y";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

const MODE_ICON: Record<TransitMode, string> = { metro: "train-front-tunnel", rer: "train-front", train: "train-track", tram: "tram-front", bus: "bus" };
const PLACE_RED = ink.red;

export const distText = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(".", ",")} km`);

function Bold({ name, q, style, bold }: { name: string; q: string; style: any; bold: any }) {
  // la partie tapée en gras, accents et majuscules confondus (« sacre » met en gras « Sacré »)
  const f = fold(name);
  const w = fold(q);
  let i = w ? f.indexOf(w) : -1;
  // fold() peut changer la longueur (œ → oe) : on ne met en gras que si les longueurs collent
  if (f.length !== name.length) i = -1;
  return (
    <Text style={style} numberOfLines={1}>
      {i < 0 ? name : (
        <>
          {name.slice(0, i)}
          <Text style={bold}>{name.slice(i, i + w.length)}</Text>
          {name.slice(i + w.length)}
        </>
      )}
    </Text>
  );
}

export function SearchResults({ hits, q, loading, nothing, card, onPick, testID = "search" }: {
  hits: Hit[]; q: string; loading: boolean; nothing: boolean; card: string; onPick: (h: Hit) => void; testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <>
      {hits.length ? (
        <View style={[s.list, { backgroundColor: card }]} testID={`${testID}-list`}>
          {hits.map((h, i) => {
            let icon: React.ReactNode, title: string, sub: string, tint: string;
            if (h.type === "mine") {
              tint = h.mine.recent ? colors.muted : PLACE_TINT[h.mine.icon ?? ""] ?? colors.brandPrimary;
              icon = <Lucide name={(h.mine.recent ? "history" : lucideOf(h.mine.icon)) as any} size={17} color={tint} />;
              title = h.mine.name;
              sub = h.mine.sub ?? "";
            } else if (h.type === "station") {
              tint = colors.brandPrimary;
              icon = h.st.lines?.[0] ? <LineBadge line={h.st.lines[0]} /> : <Lucide name={(MODE_ICON[h.st.modes?.[0] ?? "metro"] ?? "map-pin") as any} size={17} color={tint} />;
              title = h.st.name;
              sub = [t("Station"), h.st.lines?.length ? h.st.lines.slice(0, 3).map((l) => l.code).join(", ") : null, h.st.city].filter(Boolean).join(" · ");
            } else {
              tint = PLACE_RED;
              icon = <Lucide name={placeIcon(h.p) as any} size={17} color={tint} />;
              title = h.p.street || h.p.label;
              sub = h.p.city ?? "";
            }
            const bg = h.type === "station" ? colors.brandHalo : tint + "1A";
            return (
              <Pressable
                key={h.key}
                testID={`${testID}-${h.type}-${i}`}
                onPress={() => onPick(h)}
                style={({ pressed }) => [s.row, i > 0 && [s.sep, { borderTopColor: colors.divider }], pressed && { backgroundColor: colors.surfaceTertiary }]}
                accessibilityRole="button"
              >
                <View style={[s.round, { backgroundColor: bg }]}>{icon}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Bold name={title} q={q} style={s.title} bold={s.bold} />
                  {sub ? <Text style={s.sub} numberOfLines={1}>{sub}</Text> : null}
                </View>
                {h.dist != null ? <Text style={s.dist}>{distText(h.dist)}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {loading && !hits.length ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 18 }} /> : null}
      {nothing ? <Text style={s.lead}>{t("Rien trouvé. Essayez le nom de la station ou de la rue, puis la ville.")}</Text> : null}
    </>
  );
}

/** La fiche d'un lieu avant de le choisir : la petite carte, et « Déplacer le point » si l'épingle n'est pas au bon endroit. */
export function PlaceCard({ place, action, onClose, onConfirm }: {
  place: { name: string; sub?: string; lat: number; lon: number; dist?: number | null } | null;
  action: string;
  onClose: () => void;
  onConfirm: (p: { lat: number; lon: number; moved: boolean }) => void;
}) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const [look] = useMapLook();
  const insets = useSafeAreaInsets();
  const visible = !!place;
  const drag = useSheetDrag(onClose, visible);
  const [at, setAt] = useState<{ lat: number; lon: number } | null>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (place) {
      setAt({ lat: place.lat, lon: place.lon });
      setMoving(false);
    }
  }, [place]);
  if (!place || !at) return null;
  const moved = Math.abs(at.lat - place.lat) > 1e-6 || Math.abs(at.lon - place.lon) > 1e-6;
  return (
    <SheetModal drag={drag} onRequestClose={onClose}>
      <SheetDim fade={drag.fade} />
      {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
          comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="place-card-backdrop" />
      <View style={s.backdrop} pointerEvents="box-none">
        <SheetBody drag={drag}>
          <View style={[s.sheet, { backgroundColor: colors.surface, marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 20 }]} testID="place-card">
            <View style={[s.grabber, { backgroundColor: colors.border }]} />
            <Text style={s.name} numberOfLines={2}>{place.name}</Text>
            {place.sub || place.dist != null ? (
              <Text style={s.where} numberOfLines={1}>{[place.sub, place.dist != null ? distText(place.dist) : null].filter(Boolean).join(" · ")}</Text>
            ) : null}
            {/* la vraie carte (comme la vignette du trajet) ; « Déplacer le point » : un toucher pose l'épingle */}
            <View style={s.map} pointerEvents={moving ? "auto" : "none"}>
              <VectorMap
                initial={{ lat: place.lat, lon: place.lon }}
                initialZoom={16}
                dark={scheme === "dark"}
                lang={getLang()}
                look={look}
                stops={[]}
                selected={null}
                me={null}
                pin={at}
                onPress={moving ? (p) => (haptic("select"), setAt(p)) : undefined}
                testID="place-card-map"
              />
              {moving ? (
                <View pointerEvents="none" style={[s.hint, { backgroundColor: scheme === "dark" ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.94)" }]}>
                  <Text style={s.hintText}>{t("Touchez l’endroit exact")}</Text>
                </View>
              ) : null}
            </View>
            <Pressable onPress={() => (haptic("select"), setMoving((m) => !m))} style={s.move} testID="place-card-move" accessibilityRole="button">
              <Lucide name={moving ? "check" : "move"} size={17} color={colors.brandPrimary} />
              <Text style={[s.moveText, { color: colors.brandPrimary }]}>{t(moving ? "C’est le bon endroit" : "Déplacer le point")}</Text>
            </Pressable>
            <PressableScale testID="place-card-go" onPress={() => (haptic("select"), onConfirm({ ...at, moved }))} scaleTo={0.97} style={[s.go, { backgroundColor: colors.brandPrimary }]}>
              <Text style={[s.goText, { color: colors.onBrandPrimary }]}>{action}</Text>
            </PressableScale>
          </View>
        </SheetBody>
      </View>
    </SheetModal>
  );
}

const useStyles = makeStyles((c) => ({
  list: { borderRadius: radii.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth },
  round: { width: 34, height: 34, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  bold: { fontFamily: fonts.bold },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  dist: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  lead: { marginTop: 18, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 20, paddingTop: 10, gap: 12 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round },
  name: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.5, color: c.onSurface, marginTop: 4 },
  where: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: -6 },
  map: { height: 210, borderRadius: radii.card, overflow: "hidden" },
  hint: { position: "absolute", top: 10, alignSelf: "center", borderRadius: radii.round, paddingHorizontal: 12, paddingVertical: 6 },
  hintText: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  move: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "center", paddingVertical: 6, paddingHorizontal: 12 },
  moveText: { fontFamily: fonts.medium, fontSize: fs.body },
  go: { height: 52, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
