// V14 (ARCH-02) : les cartes de Trajet : la prochaine sortie, les trajets proposés, la vignette du plan, les lieux.
import Lucide from "@react-native-vector-icons/lucide";
import { Image as ExpoImage } from "expo-image";
import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { GestureDetector } from "react-native-gesture-handler";
import { ActivityIndicator, Pressable, View, StyleSheet } from "react-native";
import { LegChainSmall, SafeBadge } from "@/src/components/JourneyParts";
import { VectorMap, VectorMapHandle } from "@/src/components/VectorMap";
import { getLang } from "@/src/i18n";
import { Journey } from "@/src/api";
import { TINT, useGrouped } from "@/src/components/IosList";
import { measureRect, Rect } from "@/src/components/ZoomPage";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { Verdict10, verdictText } from "@/src/calm";
import { tomorrow } from "@/src/dates";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { fonts, useTheme, fs, ink } from "@/src/theme";
import { ridesOf } from "@/src/trip";
import { Crowd } from "@/src/crowding";
import { haptic } from "@/src/a11y";
import { fold, frameOf, hhmm, lineFeatures, metersApart, sameDay, type End, walkOf } from "@/src/journey/common";
import { RouteSketch } from "@/src/journey/sketch";
import { useStyles } from "@/src/journey/styles";

/** le nom, avec ce qu'on a tapé en gras */
function bolden(name: string, q: string, bold: any): React.ReactNode {
  const i = fold(name).indexOf(fold(q));
  if (!q || i < 0) return name;
  return (
    <>
      {name.slice(0, i)}
      <Text style={bold}>{name.slice(i, i + q.length)}</Text>
      {name.slice(i + q.length)}
    </>
  );
}
// V14 (Malo, 13/12 : « Maison de vacances » rapetissait pour tenir, et l'adresse coupée ne se lisait pas) : le nom seul,
// à la même taille pour tous, sur deux lignes si besoin ; la durée (quand on la connaît) en pastille à côté de l'icône
export function PlaceTile({ icon, tint, name, mins, busy, onPress, testID }: { icon: string; tint: string; name: string; mins?: number; busy?: boolean; onPress: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale onPress={onPress} scaleTo={0.96} style={[s.tTile, { backgroundColor: g.card }]} testID={testID} accessibilityLabel={mins ? `${name}, ${mins} min` : name}>
      <View style={s.tTileTop}>
        <View style={[s.tTileIcon, { backgroundColor: tint }]}>
          <Lucide name={icon as any} size={19} color={ink.white} />
        </View>
        {mins ? (
          <View style={[s.tTileChip, { backgroundColor: tint + "24" }]}>
            <Text style={[s.tTileChipText, { color: tint }]} numberOfLines={1}>{`${mins} min`}</Text>
          </View>
        ) : busy ? (
          <ActivityIndicator size="small" color={tint} />
        ) : null}
      </View>
      <Text style={s.tTileName} numberOfLines={2}>{name}</Text>
    </PressableScale>
  );
}
export function TripLine({ first, icon, a, b, mins, onPress }: { first: boolean; icon: string; a: End; b: End; mins?: number; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.qRow, !first && [s.tRowSep, { borderTopColor: colors.divider }], pressed && { backgroundColor: colors.surfaceTertiary }]} testID={`journey-trip-${b.id}`}>
      <View style={[s.tRound, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={17} color={icon === "star" ? ink.orange : colors.muted} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.tRowTitle} numberOfLines={1}>{t(b.name)}</Text>
        <Text style={s.tRowSub} numberOfLines={1}>{`${t("Depuis")} ${a.icon === "locate" ? t("ma position") : t(a.name)}`}</Text>
      </View>
      {mins ? <Text style={[s.tRowRight, { color: colors.onSurface, fontFamily: fonts.semibold }]}>{`${mins} min`}</Text> : null}
    </Pressable>
  );
}
export function HeroCard({ j, deadline, arriveAt, from, to, onPress, thumb }: { j: Journey; deadline: number | null; arriveAt: Date | null; from: string; to: string; onPress: () => void; thumb: React.ReactNode }) {
  const s = useStyles();
  const { colors } = useTheme();
  // V14 (Malo, 13/12 : « Le détail » ne faisait que répéter la ligne du dessus) : plus de détail déplié ici ; toucher la
  // réponse (ou sa carte) ouvre ce trajet sur la carte, avec son déroulé dans la feuille
  const n = ridesOf(j).length;
  const mins = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  const arrTs = (j as any).arr_ts ?? j.dep_ts + j.minutes * 60;
  const dayWord = (d: Date) => (sameDay(d, new Date()) ? "" : sameDay(d, tomorrow()) ? ` ${t("demain")}` : ` ${d.toLocaleDateString(locale(), { weekday: "long" })}`);
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} style={[s.hero, { backgroundColor: colors.surface }]} testID="journey-answer">
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <SafeBadge j={j} testID="journey-answer-badge" />
            <Text style={s.heroTag}>{t("Conseillé")}</Text>
          </View>
          {arriveAt ? (
            <>
              <Text style={s.heroPre}>{`${t(`Pour arriver à ${hhmm(arriveAt)}`)}${dayWord(arriveAt)}`}</Text>
              <Text style={s.heroBig2} numberOfLines={1} adjustsFontSizeToFit>{t(`Partez à ${j.dep}`)}</Text>
            </>
          ) : mins <= 0 ? (
            <Text style={[s.heroBig2, { marginTop: 8 }]}>{t("Partez maintenant")}</Text>
          ) : mins >= 60 ? (
            <>
              <Text style={s.heroPre}>{t("Partez à")}</Text>
              <Text style={s.heroBig}>{j.dep}</Text>
            </>
          ) : (
            <>
              <Text style={s.heroPre}>{t("Partez dans")}</Text>
              <Text style={s.heroBig}>{`${mins} min`}</Text>
            </>
          )}
        </View>
        {!arriveAt ? (
          <View style={{ alignItems: "flex-end", paddingTop: 2 }}>
            <Text style={s.heroSmall}>{t("Arrivée")}</Text>
            <Text style={s.heroArr}>{j.arr}</Text>
            <Text style={s.heroSmall}>{`${j.minutes} min · ${n <= 1 ? t("direct") : `${n - 1} ${t(n > 2 ? "changements" : "changement")}`}`}</Text>
          </View>
        ) : null}
      </View>
      <View style={s.heroChain}>
        <LegChainSmall j={j} />
        <Text style={s.heroChainText} numberOfLines={1}>
          {arriveAt && deadline ? `· ${t("arrivée")} ${j.arr} · ${Math.max(0, Math.round((deadline - arrTs) / 60))} ${t("min de marge")}` : `· ${t("départ")} ${j.dep}`}
        </Text>
      </View>
      {thumb ? <View style={{ marginTop: 12 }}>{thumb}</View> : null}
    </PressableScale>
  );
}
/** Me prévenir · Sur l'objet · La maison · Partager : des ronds, le nom dessous */
export function RoundActs({ acts }: { acts: { icon: string; label: string; onPress: () => void; on?: boolean; testID: string }[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.rActs}>
      {acts.map((a) => (
        <Pressable key={a.testID} testID={a.testID} onPress={() => (haptic("select"), a.onPress())} style={s.rAct} accessibilityRole="button" accessibilityLabel={t(a.label)}>
          <View style={[s.rActCircle, { backgroundColor: a.on ? colors.brandHalo : colors.surface }]}>
            <Lucide name={a.icon as any} size={20} color={colors.brandPrimary} />
          </View>
          <Text style={[s.rActText, { color: colors.onSurface }]} numberOfLines={1}>{t(a.label)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// V14 : sur la carte agrandie, la liste de la feuille tire aussi la feuille ; sur la page, rien ne change
export function ListDrag({ on, pan, list, children }: { on: boolean; pan: any; list: any; children: React.ReactElement }) {
  if (!on) return children;
  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1 }} collapsable={false}>
        <GestureDetector gesture={list}>{children}</GestureDetector>
      </View>
    </GestureDetector>
  );
}

// V13 (idée B) : la carte du trajet en vignette, au-dessus de la réponse ; on la touche pour l'agrandir.
// V14 (MAP-08, vidéo du 20/12 à 11 h 54 : la vignette disparaît environ 30 ms à chaque toucher d'une action sous
// « Partir ») : un toucher redessinait la vignette avec de nouvelles sources d'image ; elle ne se redessine plus que si
// ce qu'elle montre change (le trajet, les deux bouts, le mode sombre, la taille), et ses photos gardent leur source.
export const RouteThumb = memo(RouteThumbIn, (p, q) =>
  p.shape === q.shape && p.dark === q.dark && Math.round(p.width) === Math.round(q.width) && p.height === q.height &&
  JSON.stringify([p.a, p.b, p.look]) === JSON.stringify([q.a, q.b, q.look]),
);
const THUMB_PHOTOS = new Map<string, string>(); // V14 (MAP-08) : clé du trajet → photo, le temps de la session

function RouteThumbIn({ shape, a, b, look, dark, width, height = 176, onPress }: { shape: object | null; a: { lat: number; lon: number } | null; b: { lat: number; lon: number } | null; look: any; dark: boolean; width: number; height?: number; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ref = useRef<VectorMapHandle>(null);
  const H = height;
  // V14 (Malo, 13/12 : « la photo de l'itinéraire conseillé grésille et bug quelquefois ») : chaque petit changement
  // refaisait la photo — la position du téléphone qui bouge de quelques mètres, ou le trajet recalculé chaque minute
  // (mêmes lignes, tracé à peine différent) : la vraie carte remontait par-dessus le temps d'une nouvelle photo, d'où le
  // grésillement. Maintenant la photo n'est refaite que si le trajet change vraiment (d'autres lignes, une autre arrivée)
  // ou si l'on s'est déplacé de plus de 120 m ; et l'ancienne photo reste dessous pendant que la nouvelle s'affiche.
  const aRef = useRef(a);
  if (!a) aRef.current = null;
  else if (!aRef.current || metersApart(a, aRef.current) > 120) aRef.current = a;
  const sa = aRef.current;
  const sig = shape
    ? lineFeatures(shape)
        .map((f: any) => {
          const c = f.geometry.coordinates;
          const e = c[c.length - 1];
          return `${f.properties.walk ? "w" : f.properties.color}:${e[0].toFixed(3)},${e[1].toFixed(3)}`;
        })
        .join("|")
    : "";
  const key = sa || b || sig ? [sa ? `${sa.lat.toFixed(4)},${sa.lon.toFixed(4)}` : "", b ? `${b.lat.toFixed(4)},${b.lon.toFixed(4)}` : "", sig, dark ? 1 : 0, Math.round(width), H].join(";") : "";
  const v = useMemo(() => {
    const pts: [number, number][] = [];
    if (shape) for (const f of lineFeatures(shape)) pts.push(...f.geometry.coordinates);
    if (sa) pts.push([sa.lon, sa.lat]);
    if (b) pts.push([b.lon, b.lat]);
    return pts.length ? frameOf(pts, width, H, 22, 22) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // V14 (Malo, 13/12, vidéo : la vignette se dédouble et saute quand on fait défiler la page) : la vraie carte dessine
  // sur sa propre surface, qui ne suit pas le défilement d'une page (même souci que le raccourci Carte en V13). Comme le
  // raccourci : la carte est montée le temps de se dessiner, au bon cadrage, puis on en prend une photo, et c'est la
  // photo qu'on voit (et qui défile avec la page). Un autre trajet : une nouvelle carte, une nouvelle photo.
  // V14 (MAP-08, vidéo du 21/12 à 10 h 28 en 120 i/s : à l'ouverture de Trajet, la vignette passe par une carte vide,
  // puis le tracé seul, puis les rues qui arrivent par morceaux, avant la photo) : la carte se dessine maintenant sous un
  // cache uni, et l'on ne voit que la photo finie, d'un coup. Les photos déjà faites sont gardées le temps de la session :
  // rouvrir le même trajet la montre tout de suite.
  const [photo, setPhoto] = useState<{ key: string; uri: string } | null>(() => (THUMB_PHOTOS.has(key) ? { key, uri: THUMB_PHOTOS.get(key)! } : null));
  const [prev, setPrev] = useState<string | null>(null); // la photo d'avant, gardée dessous pendant que la nouvelle s'affiche
  const [readyKey, setReadyKey] = useState("");
  const fullKey = useRef("");
  const fullAt = useRef(0);
  const live = !!v && photo?.key !== key;
  const photoSrc = useMemo(() => (photo ? { uri: photo.uri } : null), [photo?.uri]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevSrc = useMemo(() => (prev ? { uri: prev } : null), [prev]);
  const press = useRef(onPress);
  press.current = onPress;
  useEffect(() => {
    // une photo déjà faite pour ce trajet (dans cette session) : tout de suite, sans redessiner la carte
    if (photo?.key !== key && THUMB_PHOTOS.has(key)) (setPrev(photo?.uri ?? null), setPhoto({ key, uri: THUMB_PHOTOS.get(key)! }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!v || readyKey !== key || photo?.key === key) return;
    let tries = 0;
    let id: any;
    const t0 = Date.now();
    const take = async () => {
      // V14 (22/12, photo de l'émulateur sur un réseau lent : le tracé sans les rues, gardé pour toute la session) : la photo
      // attend que toute la vue soit dessinée, 7 s au plus
      // V14 (23/12) : prise dès que la carte dit avoir tout dessiné après son ouverture (avant : 0,7 s d'attente fixe, puis par pas
      // de 0,3 s) ; dite plus tôt, elle ne compte qu'au bout de 0,7 s, comme avant
      const age = Date.now() - t0;
      const done = fullKey.current === key && (fullAt.current > t0 + 60 || age >= 700);
      if (!done && age < 7000) return void (id = setTimeout(take, 60));
      const raw = await Promise.resolve(ref.current?.snap?.()).catch(() => null);
      if (raw) {
        const uri = /^(file|data|https?):/.test(raw) ? raw : `file://${raw}`;
        THUMB_PHOTOS.set(key, uri);
        if (THUMB_PHOTOS.size > 12) THUMB_PHOTOS.delete(THUMB_PHOTOS.keys().next().value as string);
        setPrev(photo?.uri ?? null);
        setPhoto({ key, uri });
      }
      else if (tries++ < 2) id = setTimeout(take, 1500);
    };
    id = setTimeout(take, 120);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, readyKey]);
  if (!v) return null;
  return (
    <Pressable onPress={() => press.current()} style={[s.thumb, { height: H, marginBottom: H < 176 ? 0 : 10 }]} testID="journey-thumb" accessibilityRole="button" accessibilityLabel={t("Agrandir la carte")}>
      {live ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <VectorMap key={key} ref={ref} initial={v.center} initialZoom={v.zoom} dark={dark} lang={getLang()} look={look} stops={[]} selected={null} me={sa} pin={b} shape={shape} onReady={() => setReadyKey(key)} onFull={() => ((fullKey.current = key), (fullAt.current = Date.now()))} testID="journey-thumb-map" />
        </View>
      ) : null}
      {/* V14 (MAP-08 bis, vidéo du 22/12) : le cache reste sous la photo qui arrive en fondu ; retiré d'un coup, il laissait
          un éclair blanc */}
      {!prevSrc ? (
        // le cache uni, au-dessus de la carte qui se dessine (une vue posée dessus la cache, même sur sa propre surface)
        <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? ink.night : "#EFEDE8" }]} pointerEvents="none" testID="journey-thumb-wait">
          <RouteSketch shape={shape} a={sa} b={b} center={v.center} zoom={v.zoom} width={width} height={H} accent={colors.brandPrimary} />
        </View>
      ) : null}
      {prevSrc ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <ExpoImage source={prevSrc} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} recyclingKey={prevSrc.uri} />
        </View>
      ) : null}
      {photoSrc ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <ExpoImage source={photoSrc} style={StyleSheet.absoluteFill} contentFit="cover" transition={prevSrc ? 0 : 180} recyclingKey={photoSrc.uri} testID="journey-thumb-photo" />
        </View>
      ) : null}
      <View style={s.thumbChip} pointerEvents="none">
        <Lucide name="maximize-2" size={13} color={ink.blue} />
        <Text style={s.thumbChipText}>{t("Agrandir")}</Text>
      </View>
    </Pressable>
  );
}

// Une ligne de la carte Départ / Arrivée : le rond bleu du départ, le carré rouge de l'arrivée, le nom, l'adresse
function EndRow({ kind, end, onPress, testID }: { kind: "from" | "to"; end: End | null; onPress: () => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const tint = end?.icon ? PLACE_TINT[end.icon] : undefined;
  return (
    <Pressable testID={testID} onPress={onPress} style={s.endRow} accessibilityLabel={`${t(kind === "from" ? "Départ" : "Arrivée")} : ${end?.name ?? t("Choisir…")}`}>
      <View style={[kind === "from" ? s.endDot : s.endSquare, { backgroundColor: kind === "from" ? colors.brandPrimary : colors.error }]} />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {end?.icon ? <Lucide name={lucideOf(end.icon) as any} size={14} color={tint ?? colors.muted} /> : null}
          <Text style={[s.endName, !end && { color: colors.muted, fontFamily: fonts.regular }]} numberOfLines={1}>{end?.name ?? t(kind === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}</Text>
        </View>
        {end?.sub && end.sub !== end.name ? <Text style={s.endSub} numberOfLines={1}>{end.sub}</Text> : null}
      </View>
    </Pressable>
  );
}

function TripRow({ a, b, icon, onPress }: { a: End; b: End; icon: string; onPress: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={[s.recent, { backgroundColor: g.card }]} testID={`journey-${icon === "star" ? "fav" : "recent"}-${a.id}-${b.id}`}>
      <Lucide name={icon as any} size={16} color={icon === "star" ? colors.brandPrimary : colors.muted} />
      <Text style={s.recentText} numberOfLines={1}>{a.name} → {b.name}</Text>
      <Lucide name="chevron-right" size={16} color={colors.chevron} />
    </PressableScale>
  );
}

// Les lignes d'un trajet, reliées par de fines flèches, puis la marche (« 12 › 6 › 🚶 7 min »)
function LegChain({ j }: { j: Journey }) {
  const s = useStyles();
  const { colors } = useTheme();
  const rides = ridesOf(j);
  const w = walkOf(j);
  return (
    <View style={s.chain}>
      {rides.map((l, k) => (
        <React.Fragment key={k}>
          {k ? <Lucide name="chevron-right" size={12} color={colors.muted} /> : null}
          <View>
            <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
            {l.disruption ? <View style={[s.warnDot, { backgroundColor: colors.warning, borderColor: colors.surface }]} /> : null}
          </View>
        </React.Fragment>
      ))}
      {w ? (
        <>
          {rides.length ? <Lucide name="chevron-right" size={12} color={colors.muted} /> : null}
          <View style={s.walk} accessibilityLabel={t(`${w} min à pied`)}>
            <Lucide name="footprints" size={13} color={colors.muted} />
            <Text style={s.walkText}>{`${w} min`}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

function VerdictLine({ v, big }: { v: Verdict10 | null; big?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  if (!v || !v.parts.length) return null;
  return (
    <View style={s.verdict} testID="journey-verdict">
      <Lucide name="sparkle" size={13} color={v.warn ? colors.warning : colors.muted} />
      <Text style={[s.verdictText, big && { fontSize: fs.body }, { color: v.warn ? colors.warning : colors.onSurface }]} numberOfLines={2}>{verdictText(v)}</Text>
    </View>
  );
}

// Un trajet en trois lignes : « 8:42 → 9:08 · 26 min », les lignes, le verdict. Le trajet choisi a sa bordure bleue.
// V11 (D04 · P05 · P01, maquette « itin-v11 ») : avec « Arriver avant », l'avance à la porte (marche comprise) ; les
// autres départs du même parcours en une ligne « Même trajet à 8:17 · 8:22 ».
function JourneyCard({ j, v, on, onPress, testID, deadline, place, same = [], onSame }: { j: Journey; v: Verdict10; on: boolean; onPress: (from: Rect | null) => void; testID: string; deadline?: Date | null; place?: string | null; same?: { dep: string; k: number }[]; onSame?: (k: number) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const leave = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  return (
    <View ref={ref} collapsable={false}>
    <PressableScale onPress={() => measureRect(ref, onPress)} scaleTo={0.98} style={[s.jcard, { backgroundColor: g.card, borderColor: on ? colors.brandPrimary : "transparent" }]} testID={testID}>
      <View style={s.jtop}>
        <Text style={s.jdep}>{j.dep}</Text>
        <Text style={s.jarr} numberOfLines={1}>{`→ ${j.arr} · ${j.minutes} min`}</Text>
        <View style={{ flex: 1 }} />
        {leave < 60 ? <Text style={[s.jleave, leave <= 2 && { color: colors.error }]}>{leave <= 0 ? t("Maintenant") : t(`Dans ${leave} min`)}</Text> : null}
      </View>
      <LegChain j={j} />
      {deadline && j.arr_ts ? (
        (() => {
          const adv = Math.round((deadline.getTime() / 1000 - j.arr_ts) / 60);
          const late = adv < 0;
          return (
            <Text style={[s.jadv, { color: late ? colors.warning : colors.success }]} numberOfLines={2} testID={`${testID}-advance`}>
              {late
                ? t(`Arrivée à ${j.arr} : ${-adv} min trop tard`)
                : `${place ? t(`Arrivée à ${place} à ${j.arr}`) : t(`Arrivée à ${j.arr}`)} · ${t(`${adv} min d’avance`)}`}
            </Text>
          );
        })()
      ) : (
        <VerdictLine v={v} />
      )}
      {same.length ? (
        <View style={[s.jsame, { borderTopColor: colors.divider }]}>
          <Text style={s.jsameText}>{t("Même trajet à")} </Text>
          {same.slice(0, 3).map((x, n) => (
            <Pressable key={x.k} onPress={() => onSame?.(x.k)} hitSlop={6} testID={`${testID}-same-${n}`}>
              <Text style={[s.jsameText, { fontFamily: fonts.semibold, color: colors.onSurface }]}>{`${n ? " · " : ""}${x.dep}`}</Text>
            </Pressable>
          ))}
          <Lucide name="chevron-right" size={15} color={colors.brandPrimary} />
        </View>
      ) : null}
    </PressableScale>
    </View>
  );
}

// Le détail d'un trajet, en feuille qui glisse du bas : la frise verticale aux couleurs des lignes, les heures, la voiture
// où monter, les arrêts repliés, puis « Partir ». Partager en haut, le réveil pour ce trajet en lien discret.
// 10.0 (Labo, « Affluence estimée ») : l'affluence attendue dans cette ligne, et les voitures les plus calmes
export function CrowdChip({ c, testID }: { c: Crowd; testID: string }) {
  const s = useStyles();
  const tint = [TINT.green, TINT.gray, TINT.orange, TINT.red][c.level];
  return (
    <View testID={testID} style={{ gap: 2 }}>
      <View style={s.crowd}>
        <Lucide name="users" size={14} color={tint} />
        <Text style={[s.crowdText, { color: tint }]}>{`${t(c.label)} · ${t("estimé")}`}</Text>
      </View>
      {c.cars ? <Text style={s.tSub}>{t(c.cars)}</Text> : null}
    </View>
  );
}
