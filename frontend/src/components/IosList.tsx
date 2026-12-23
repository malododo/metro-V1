// Briques « à la Réglages d'iPhone » : listes groupées, lignes avec pastille d'icône, coches, interrupteurs, sous-pages.
import Lucide from "@react-native-vector-icons/lucide";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import RA, { FadeIn, FadeOutLeft, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";
import { haptic, reduceMotionNow } from "@/src/a11y";
import { DUR, EASE } from "@/src/motion";
import { stillFrame } from "@/src/motion";
import { GlassButton } from "@/src/components/GlassButton";
import { OfflineStrip } from "@/src/components/OfflineStrip";
import { ScrollLock } from "@/src/components/ScrollLock";
import { useKeyboardLift } from "@/src/components/Sheet";
import { PressableScale, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, getAccentIcons, makeStyles, useTheme, radii, fs, ink } from "@/src/theme";

// Fond de page gris et cartes blanches (inversé en sombre), comme Réglages
export function useGrouped() {
  const { scheme, colors } = useTheme();
  return scheme === "dark"
    ? { page: colors.surface, card: colors.surfaceSecondary }
    : { page: colors.surfaceSecondary, card: colors.surface };
}

// Couleurs des pastilles d'icône (une teinte par famille de réglages)
export const TINT = {
  blue: ink.blue,
  orange: ink.orange,
  purple: ink.purple,
  red: ink.red,
  green: ink.green,
  indigo: ink.indigo,
  gray: ink.gray,
  teal: ink.teal,
  pink: ink.pink,
  yellow: ink.yellow,
};

// 10.0 (animations, planche 14 « Les listes en cascade ») : à l'ouverture d'une page, ses lignes arrivent l'une après
// l'autre, 30 ms d'écart, en montant de quelques points. Le compteur appartient à la page (SubPage) : les lignes de
// tous ses groupes se suivent. Une ligne qui apparaît plus tard (après 600 ms) arrive sans effet ; « Réduire les
// animations » : tout est là d'emblée.
const Cascade = React.createContext<{ born: number; next: () => number } | null>(null);
const CASCADE_MS = 30;
function CascadeItem({ children }: { children: React.ReactNode }) {
  // V13 (point 20, épuré) : plus de cascade ligne par ligne. La page arrive d'un seul mouvement (celui de la page
  // elle-même) ; trois animations l'une sur l'autre (la page, son contenu, chaque ligne) faisaient brouillon.
  return <View>{children}</View>;
}

// V14 (point 7) : `action` — un lien bleu à droite du titre du groupe (« Tout effacer » des Récents)
export function Group({ title, footer, children, testID, action }: { title?: string; footer?: string; children: React.ReactNode; testID?: string; action?: { label: string; onPress: () => void; testID?: string } }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  const still = !!(globalThis as any).__STATIC || reduceMotionNow();
  return (
    <View style={s.group} testID={testID}>
      {title && action ? (
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
          <Text style={s.groupTitle}>{t(title)}</Text>
          <Pressable onPress={action.onPress} hitSlop={10} testID={action.testID} style={{ paddingHorizontal: 16, paddingBottom: 7 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: fs.text, color: colors.brandPrimary }}>{t(action.label)}</Text>
          </Pressable>
        </View>
      ) : title ? (
        <Text style={s.groupTitle}>{t(title)}</Text>
      ) : null}
      <View style={[s.card, { backgroundColor: g.card }]}>
        {/* V12 (point 18) : la clé de chaque ligne la suit (une ligne retirée se referme, les autres glissent à leur place) */}
        <LayoutAnimationConfig skipEntering>
          {items.map((child, i) => (
            <RA.View
              key={(child as any)?.key ?? i}
              layout={still ? undefined : LinearTransition.duration(DUR.close)}
              entering={still ? undefined : FadeIn.duration(DUR.open)}
              exiting={still ? undefined : FadeOutLeft.duration(DUR.close)}
            >
              <CascadeItem>
                {child}
                {i < items.length - 1 ? <View style={s.sep} /> : null}
              </CascadeItem>
            </RA.View>
          ))}
        </LayoutAnimationConfig>
      </View>
      {footer ? <Text style={s.footer}>{t(footer)}</Text> : null}
    </View>
  );
}

// Le trait entre deux lignes d'une carte (pour les listes faites à part, comme une liste qu'on réordonne)
export function Separator() {
  const s = useStyles();
  return <View style={s.sep} />;
}

// Pastille d'icône : sa couleur de famille, ou la couleur de l'appli (Apparence › « Icônes à ma couleur »)
function Icon({ name, tint }: { name: string; tint: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const mono = getAccentIcons() && tint !== TINT.red;
  return (
    <View style={[s.icon, { backgroundColor: mono ? colors.brandPrimary : tint }]}>
      <Lucide name={name as any} size={17} color={mono ? colors.onBrandPrimary : ink.white} />
    </View>
  );
}

export function Row({
  icon,
  tint = TINT.gray,
  label,
  sub,
  value,
  onPress,
  right,
  chevron = true,
  danger,
  accent,
  center,
  badge,
  oneLine,
  clip,
  testID,
}: {
  icon?: string;
  tint?: string;
  label: string;
  oneLine?: boolean; // V14 (BUG-21) : le libellé reste sur une ligne, quoi qu'il arrive à droite (la page ne bouge pas)
  clip?: boolean; // V14 (23/12) : un texte écrit par quelqu'un, sur une ligne : « … » au bout s'il est trop long
  sub?: string;
  value?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  chevron?: boolean;
  danger?: boolean;
  accent?: boolean; // V14 (5 suite) : libellé bleu de l'appli, comme « Se déconnecter »
  center?: boolean; // V14 (5 suite) : libellé centré, pour une action seule (« Se déconnecter », « Supprimer le compte »)
  badge?: number; // pastille rouge, comme une mise à jour dans Réglages d'iPhone
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    // V12 (point 18) : chaque appui répond — la ligne s'assombrit et la vibration courte
    <Pressable testID={testID} onPress={onPress ? () => (haptic("select"), onPress()) : undefined} disabled={!onPress} style={({ pressed }) => [s.row, pressed && onPress ? { backgroundColor: colors.surfaceTertiary } : null]}>
      {icon ? <Icon name={icon} tint={tint} /> : null}
      {/* 10.0 : rien n'est coupé — le libellé passe à la ligne, et la valeur se met dessous quand les deux ne
          tiennent pas côte à côte */}
      <View style={{ flex: 1, gap: 2, paddingVertical: sub ? 10 : 8 }}>
        <View style={[s.labelLine, center && { justifyContent: "center" }]}>
          <Text {...(clip ? { numberOfLines: 1 } : oneLine ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 } : null)} style={[s.label, clip && { flex: 1 }, center && { flexGrow: 0, flexShrink: 1, flexBasis: "auto", textAlign: "center" }, accent && { color: colors.brandPrimary }, danger && { color: colors.error }]}>{t(label)}</Text>
          {value ? <Text style={s.value}>{t(value)}</Text> : null}
        </View>
        {sub ? <Text style={s.sub}>{t(sub)}</Text> : null}
      </View>
      {badge ? (
        <View style={s.badge}>
          <Text style={s.badgeText}>{badge}</Text>
        </View>
      ) : null}
      {right}
      {onPress && chevron && !right ? <Lucide name="chevron-right" size={18} color={colors.chevron} /> : null}
    </Pressable>
  );
}

export function ToggleRow({ icon, tint, label, sub, value, onChange, testID }: {
  icon?: string;
  tint?: string;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID: string;
}) {
  return <Row icon={icon} tint={tint} label={label} sub={sub} right={<Toggle label={label} testID={testID} value={value} onChange={onChange} />} />;
}

export function CheckRow({ label, sub, selected, onPress, testID }: { label: string; sub?: string; selected: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Row
      testID={testID}
      label={label}
      sub={sub}
      onPress={onPress}
      right={<View style={{ width: 22, alignItems: "center" }}>{selected ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>}
    />
  );
}

// V14 (UI-04) : une règle pour tous les menus : un mot par choix. Une précision seulement si elle sert, courte, à droite
// (`detail`). Jamais de phrase dessous.
// Menu déroulant façon iOS : la valeur à droite avec ⌃⌄ ; un toucher ouvre une petite carte juste sous la ligne.
export type MenuOption<T> = { value: T; label: string; icon?: string; /** en bleu : une action, pas un choix (« Plus tard… ») */ accent?: boolean; /** à droite, en gris (« 9:00 – 18:00 ») */ detail?: string };
export function MenuRow<T extends string | number>({
  icon,
  tint,
  label,
  sub,
  value,
  valueLabel,
  options,
  onChange,
  testID,
}: {
  icon?: string;
  tint?: string;
  label: string;
  sub?: string;
  value: T;
  valueLabel?: string;
  options: MenuOption<T>[];
  onChange: (v: T) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  const ref = useRef<any>(null); // vue native (measureInWindow)
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const cur = options.find((o) => o.value === value);
  const open = () => ref.current?.measureInWindow((x: number, y: number, w: number, h: number) => setAnchor({ x, y, w, h }));
  return (
    <View ref={ref} collapsable={false}>
      <Row
        testID={testID}
        icon={icon}
        tint={tint}
        label={label}
        sub={sub}
        value={valueLabel ?? cur?.label ?? ""}
        onPress={open}
        right={<Lucide name="chevrons-up-down" size={15} color={colors.muted} />}
      />
      <PopMenu
        anchor={anchor}
        options={options}
        value={value}
        testID={testID}
        onClose={() => setAnchor(null)}
        onSelect={(v) => {
          setAnchor(null);
          if (v !== value) onChange(v);
        }}
      />
    </View>
  );
}

export function PopMenu<T extends string | number>({
  anchor,
  options,
  value,
  onSelect,
  onClose,
  testID,
  over,
}: {
  anchor: { x: number; y: number; w: number; h: number } | null;
  /** V14 (ALERTE-01) : ce que le menu ne doit pas recouvrir (le haut du bouton, en dessous) : il remonte s'il le faut */
  over?: number | null;
  options: MenuOption<T>[];
  value?: T;
  onSelect: (v: T) => void;
  onClose: () => void;
  testID?: string;
}) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const win = useWindowDimensions();
  const a = useRef(new Animated.Value(0)).current;
  // V14 (BUG-20A, vidéo de Malo du 20/12) : la vraie hauteur du contenu, mesurée. Avant, elle était estimée (58 points
  // par ligne) : un sous-titre sur deux lignes la dépassait, le menu coupait sa dernière ligne et bougeait sous le doigt.
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (anchor) {
      a.setValue(0);
      setMeasured(null);
      Animated.timing(a, { toValue: 1, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start();
    }
  }, [anchor, a]);
  if (!anchor) return null;
  const W = Math.min(win.width - 24, options.some((o) => o.detail) ? 268 : 232);
  const itemH = 50;
  const want = measured ?? options.length * itemH + 12;
  const roomBelow = win.height - (anchor.y + anchor.h) - 24;
  const roomAbove = anchor.y - 30;
  const below = want <= roomBelow || roomBelow >= roomAbove;
  const H = Math.min(want, below ? roomBelow : roomAbove);
  // il ne défile que si tout ne tient vraiment pas
  const scrolls = measured !== null && measured > H + 1;
  const left = Math.max(12, Math.min(anchor.x + anchor.w - W - 12, win.width - W - 12));
  const top = over != null ? Math.max(24, Math.min(anchor.y + anchor.h - 6, over - H - 10)) : below ? anchor.y + anchor.h - 6 : Math.max(24, anchor.y - H + 6);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} testID={testID ? `${testID}-backdrop` : undefined}>
        <Animated.View
          style={[
            s.menu,
            { left, top, width: W, maxHeight: H, backgroundColor: scheme === "dark" ? ink.nightCard : ink.white },
            {
              opacity: a,
              transform: [
                { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [below ? -10 : 10, 0] }) },
                { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
              ],
            },
          ]}
        >
          <ScrollView
            bounces={false}
            overScrollMode="never"
            scrollEnabled={scrolls}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingVertical: 6 }}
            onContentSizeChange={(_w, h) => setMeasured((m) => (m !== null && Math.abs(m - h) < 0.5 ? m : h))}
          >
            {options.map((o) => {
              const on = o.value === value;
              return (
                <Pressable
                  key={String(o.value)}
                  testID={testID ? `${testID}-${o.value}` : undefined}
                  onPress={() => onSelect(o.value)}
                  accessibilityState={{ selected: on }}
                  style={({ pressed }: { pressed: boolean }) => [s.menuItem, { minHeight: itemH }, pressed && { backgroundColor: colors.surfaceTertiary }]}
                >
                  <View style={{ width: 20 }}>{on ? <Lucide name="check" size={19} color={colors.brandPrimary} /> : null}</View>
                  <Text style={[s.menuLabel, on && { fontFamily: fonts.semibold }, o.accent && { color: colors.brandPrimary }]} numberOfLines={2}>
                    {t(o.label)}
                  </Text>
                  {o.detail ? <Text style={s.menuDetail} numberOfLines={1}>{t(o.detail)}</Text> : null}
                  {o.icon ? <Lucide name={o.icon as any} size={18} color={o.accent ? colors.brandPrimary : colors.onSurface} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

// Section qui ne se monte qu'après l'animation d'ouverture de la page (aperçus lourds : la page glisse sans à-coups)
/** 9/12 : à l'intérieur d'une page déjà arrivée (changement d'onglet d'Envoyer à l'écran), l'aperçu se dessine tout de
 * suite, sans attendre une fin de transition qui ne viendra pas */
export const AlreadyArrived = React.createContext(false);
export function AfterTransition({ children, height, placeholder }: { children: React.ReactNode; height: number; placeholder?: React.ReactNode }) {
  // V13 (09/12, Malo : « l'entrée dans Affichage est bizarre, un peu buguée ») : l'aperçu naissait d'un coup au milieu
  // du glissement, dans une place vide d'une autre hauteur (le contenu sautait de quelques points). Maintenant : la
  // place a déjà la forme de l'aperçu (`placeholder`, le cadre vide), et l'aperçu y apparaît en fondu une fois la page
  // arrivée (fin de la transition, ou 450 ms au plus tard).
  const nav = useNavigation();
  const arrived = React.useContext(AlreadyArrived);
  const [ready, setReady] = useState(arrived || !!(globalThis as any).__QUAI_RENDER_ALL); // aperçus figés (captures du banc d'essai)
  useEffect(() => {
    if (ready) return;
    let done = false;
    const go = () => {
      if (!done) (done = true), setReady(true);
    };
    const off = (nav as any)?.addListener?.("transitionEnd", (e: any) => (e?.data?.closing ? undefined : go()));
    const timer = setTimeout(go, 450);
    return () => {
      clearTimeout(timer);
      off?.();
    };
  }, []);
  if (!ready) return <>{placeholder ?? <View style={{ height }} />}</>;
  const still = !!(globalThis as any).__STATIC || !!(globalThis as any).__QUAI_RENDER_ALL || reduceMotionNow();
  if (still) return <>{children}</>;
  // V14 (vidéo du 23/12) : la place vide reste dessous pendant le fondu ; sans elle, on voyait un instant le bois du cadre
  return (
    <View>
      {placeholder ? <View style={{ position: "absolute", left: 0, right: 0, top: 0 }}>{placeholder}</View> : null}
      <RA.View entering={FadeIn.duration(DUR.small)}>{children}</RA.View>
    </View>
  );
}

// Sous-page : bouton retour, grand titre, contenu défilant sur fond groupé
// Sous-page à la manière d'iPhone : grand titre qui, en défilant, se range au centre de la barre (avec un trait fin) ;
// tiré vers le bas, il grossit un peu. Le bouton retour nomme la page d'où l'on vient.
// bleed : le contenu va d'un bord à l'autre (carrousels) ; chaque section remet elle-même ses marges
// Une page qui défile peut se figer le temps d'un geste (déplacer une case de l'éditeur, tourner un cadran…)
export { ScrollLock };

// V10 : une page de réglages posée dans une autre (pages réunies : « Agenda », « Réveils et son », « L'objet »…).
// Sa SubPage ne dessine alors ni barre, ni grand titre : seulement un titre de partie, puis son contenu.
export const Embedded = React.createContext(false);
export function Section({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <Embedded.Provider value={true}>
      <EmbeddedPart title={title}>{children}</EmbeddedPart>
    </Embedded.Provider>
  );
}
const PartTitle = React.createContext<string | undefined>(undefined);
function EmbeddedPart({ children, title }: { children: React.ReactNode; title?: string }) {
  return <PartTitle.Provider value={title}>{children}</PartTitle.Provider>;
}
function EmbeddedPage({ title, children, testID, right }: { title: string; children: React.ReactNode; testID?: string; right?: React.ReactNode }) {
  const s = useStyles();
  const part = React.useContext(PartTitle);
  const head = part === undefined ? title : part;
  return (
    <View testID={testID}>
      {head ? (
        <View style={s.partHead}>
          <Text style={s.partTitle}>{t(head)}</Text>
          {right ?? null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

// 10.0 (harmonisation) : un en-tête commun — le grand titre, `lead` (une phrase : à quoi sert la page) et `action`
// (l'action principale de la page, en gros bouton sous la phrase)
export type PageAction = { label: string; icon?: string; onPress: () => void; testID?: string };
export function SubPage(props: { title: string; back?: string; children: React.ReactNode; testID?: string; right?: React.ReactNode; bleed?: boolean; lead?: string; action?: PageAction; noTitle?: boolean; fixedTitle?: boolean; footer?: React.ReactNode }) {
  const embedded = React.useContext(Embedded);
  if (embedded) return <EmbeddedPage title={props.title} testID={props.testID} right={props.right}>{props.children}</EmbeddedPage>;
  return <FullPage {...props} />;
}
// V13 : fixedTitle — le titre seulement dans la barre, toujours visible (les pages « Modifier » d'iPhone) ;
// footer — posé en bas de l'écran, au-dessus de la page qui défile (le bouton « Mettre sur l'écran » de l'Horloge)
function FullPage({ title, back = "Réglages", children, testID, right, bleed, lead, action, noTitle, fixedTitle, footer }: { title: string; back?: string; children: React.ReactNode; testID?: string; right?: React.ReactNode; bleed?: boolean; lead?: string; action?: PageAction; noTitle?: boolean; fixedTitle?: boolean; footer?: React.ReactNode }) {
  const params = useLocalSearchParams<{ from?: string }>();
  if (params?.from === "home") back = "Accueil"; // page ouverte depuis l'accueil (tuile, bouton rond, « Aujourd'hui »…)
  else if (params?.from === "ecran") back = "Écran"; // depuis « Réglages de l'écran »
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(0)).current;
  // V14 (20/12, photo de Malo : grand titre à moitié effacé ET petit titre en même temps) : le grand titre s'efface
  // d'abord, le petit n'arrive qu'ensuite ; et la page ne s'arrête jamais entre les deux (elle se pose en haut, ou une
  // fois le grand titre passé — même une page courte)
  const small = y.interpolate({ inputRange: [SNAP - 14, SNAP], outputRange: [0, 1], extrapolate: "clamp" });
  const grow = y.interpolate({ inputRange: [-120, 0], outputRange: [1.1, 1], extrapolate: "clamp" });
  const fade = y.interpolate({ inputRange: [0, SNAP - 16], outputRange: [1, 0], extrapolate: "clamp" });
  const scrollRef = useRef<any>(null);
  const box = useRef({ view: 0, content: 0 });
  // V14 (20/12, photo de Malo : Réglages de l'écran, à peine plus longue que l'écran, revenait toujours en haut et le
  // bas restait caché sous la barre) : une page qui dépasse un peu de l'écran peut toujours descendre au moins jusqu'au
  // titre replié ; elle se pose alors là, et son bas garde sa marge au-dessus de la barre du téléphone
  const [viewH, setViewH] = useState(0);
  const [inner, setInner] = useState(0);

  const snap = (at: number) => {
    if (noTitle || fixedTitle || at <= 1 || at >= SNAP) return;
    const room = box.current.content - box.current.view; // jusqu'où la page peut descendre
    const to = at < SNAP / 2 || room < SNAP - 1 ? 0 : SNAP;
    scrollRef.current?.scrollTo?.({ y: to, animated: true });
  };
  const [locked, setLocked] = React.useState(false);
  // un champ en bas de page reste atteignable au-dessus du clavier
  // V12 (point 23) : la place du clavier n'existe que pendant qu'il est ouvert, sur la page où il est ouvert ; elle est
  // toujours rendue quand on quitte la page (avant, revenir d'une autre page la laissait : on descendait trop bas)
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    React.useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const lift = useKeyboardLift(focused);
  // 6.0 : le contenu s'installe en douceur à l'ouverture (léger fondu, il monte de quelques points), après le titre
  // 10.0 : les lignes des groupes arrivent en cascade (CascadeItem) ; « Réduire les animations » : rien ne bouge
  // V13 (point 20, épuré) : le contenu ne fond plus et ne monte plus après coup : il arrive avec la page qui glisse
  const enter = useRef(new Animated.Value(1)).current;
  const [cascade] = useState(() => {
    let n = 0;
    return { born: Date.now(), next: () => n++ };
  });
  // V14 (NAV-03, maquettes 14 à 16) : l'en-tête d'iOS 26 et 27. En haut de page : une bulle ronde (le chevron seul) et le
  // grand titre dans la page. En descendant, le grand titre passe sous le haut de l'écran et revient en petit, centré ;
  // ce qui passe sous le haut s'efface en dégradé jusqu'au fond de la page (un fondu, pas de trait). La page défile
  // donc SOUS l'en-tête (posé par-dessus), et commence juste en dessous.
  const navTop = insets.top;
  const pads = navTop + NAV_H + insets.bottom + 24 + lift.kb;
  const over = inner + pads - viewH; // de combien la page dépasse de l'écran
  const tall = viewH && inner && !noTitle && !fixedTitle && over > 1 && over < SNAP ? viewH + SNAP : undefined;
  const bandH = navTop + NAV_H + 26;
  return (
    <ScrollLock.Provider value={setLocked}>
    <Cascade.Provider value={cascade}>
    <View style={{ flex: 1, backgroundColor: g.page }} testID={testID} onLayout={lift.onLayout}>
      <Animated.ScrollView
        ref={scrollRef}
        scrollEnabled={!locked}
        keyboardShouldPersistTaps="handled"
        onLayout={(e: any) => {
          box.current.view = e.nativeEvent.layout.height;
          setViewH(e.nativeEvent.layout.height);
        }}
        onContentSizeChange={(_w: number, h: number) => (box.current.content = h)}
        onScrollEndDrag={(e: any) => {
          const v = e.nativeEvent.velocity?.y ?? 0;
          if (Math.abs(v) < 0.3) snap(e.nativeEvent.contentOffset.y);
        }}
        onMomentumScrollEnd={(e: any) => snap(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={{ paddingTop: navTop + NAV_H, paddingHorizontal: bleed ? 0 : 16, paddingBottom: insets.bottom + 24 + lift.kb, minHeight: tall }}
        scrollIndicatorInsets={{ top: NAV_H }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true })}
      >
        <View onLayout={(e) => setInner(e.nativeEvent.layout.height)}>
        {/* V12 (point 22) : une page qui commence par son propre haut (Mise à jour : OptiGo Quai sur les lignes) n'a pas de grand titre */}
        {noTitle || fixedTitle ? null : <Animated.Text style={[s.title, bleed && { marginHorizontal: 16 }, { opacity: fade, transform: [{ scale: grow }], transformOrigin: "left center" } as any]}>{t(title)}</Animated.Text>}
        {lead ? <Text style={[s.lead, bleed && { marginHorizontal: 16 }]} testID="subpage-lead">{t(lead)}</Text> : null}
        <OfflineStrip inset={bleed ? 16 : 0} />
        {action ? (
          <PressableScale testID={action.testID ?? "subpage-action"} onPress={action.onPress} scaleTo={0.97} style={[s.action, bleed && { marginHorizontal: 16 }, { backgroundColor: colors.brandPrimary }]}>
            {action.icon ? <Lucide name={action.icon as any} size={18} color={colors.onBrandPrimary} /> : null}
            <Text style={[s.actionText, { color: colors.onBrandPrimary }]} numberOfLines={1}>
              {t(action.label)}
            </Text>
          </PressableScale>
        ) : null}
        <Animated.View style={{ opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.001, 1] }), transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
          {children}
        </Animated.View>
        </View>
      </Animated.ScrollView>
      {footer ?? null}
      {/* le haut, par-dessus la page : le fondu (seulement une fois qu'on descend, ou toujours si le titre est fixe), puis la barre */}
      <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: bandH }}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fixedTitle ? 1 : small }]}>
          <LinearGradient colors={[g.page, g.page, fadeTo(g.page)]} locations={[0, (navTop + NAV_H - 6) / bandH, 1]} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={[s.nav, { marginTop: navTop }]} pointerEvents="box-none">
          <GlassButton
            testID="subpage-back"
            icon="chevron-left"
            size={24}
            label={`${t("Retour")} · ${t(back)}`}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/dashboard"))}
          />
          <Animated.Text style={[s.navTitle, { opacity: fixedTitle ? 1 : small }]} numberOfLines={1} pointerEvents="none">
            {t(title)}
          </Animated.Text>
          {right ? <View style={s.navRight}>{right}</View> : null}
        </View>
      </View>
    </View>
    </Cascade.Provider>
    </ScrollLock.Provider>
  );
}

const NAV_H = 56;
/** où le grand titre est passé sous la bande du haut : la page se pose en haut, ou là */
const SNAP = 46;
/** La couleur de la page, transparente (le bas du fondu) ; une couleur qui n'est pas en #RRGGBB : transparent. */
function fadeTo(c: string) {
  return /^#[0-9a-f]{6}$/i.test(c) ? `${c}00` : "rgba(0,0,0,0)";
}

const useStyles = makeStyles((c) => ({
  // 10.0 (harmonisation) : cartes arrondies à 22, plus d'air entre les groupes, titres de groupe plus lisibles
  group: { marginTop: 30 },
  // V14 (DS-06, maquette 13, validée le 21/12) : les titres de groupe comme sur iOS 27, en minuscules, gras et plus foncés
  groupTitle: { paddingHorizontal: 16, paddingBottom: 7, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.card, overflow: "hidden" },
  sep: { height: 1, backgroundColor: c.divider, marginLeft: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 7, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  labelLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 10, rowGap: 2 },
  label: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  value: { flexShrink: 1, marginLeft: "auto", fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, textAlign: "right" },
  badge: { minWidth: 22, height: 22, borderRadius: radii.round, paddingHorizontal: 6, backgroundColor: ink.red, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.white },
  menu: { position: "absolute", borderRadius: radii.card, overflow: "hidden", shadowColor: ink.black, shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  menuItem: { paddingLeft: 15, paddingRight: 20, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 11 },
  menuLabel: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  menuDetail: { flexShrink: 0, fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  // V14 (NAV-03) : la bulle à 16 points du bord ; le petit titre centré entre les bulles
  nav: { height: NAV_H, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" },
  navTitle: { position: "absolute", left: 72, right: 72, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  navRight: { position: "absolute", right: 16, top: 0, bottom: 0, justifyContent: "center" },
  // V14 (inventaire 5) : le titre d'une partie (« Réveils ») est un petit titre gris comme celui d'un groupe (« Son »),
  // son action à droite sur la même ligne ; la partie colle à son titre comme les lignes d'un groupe
  partHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 30, marginBottom: -16 },
  partTitle: { paddingHorizontal: 16, paddingBottom: 7, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  title: { fontFamily: fonts.bold, fontSize: fs.hero, letterSpacing: -0.8, color: c.onSurface, paddingHorizontal: 4, marginTop: 4 },
  lead: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21.5, color: c.muted },
  action: { marginTop: 16, height: 50, borderRadius: radii.round, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 20 },
  actionText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
