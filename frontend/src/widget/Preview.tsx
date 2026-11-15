// 10.0 : l'aperçu d'un widget du téléphone dans l'appli (Téléphone › Widgets, Créer un widget). C'est le même dessin
// que celui donné à Android (FlexWidget, TextWidget, SvgWidget de src/widget/QuaiWidget.tsx), traduit en vues
// React Native à la taille du widget : un seul dessin à tenir, et l'aperçu ressemble vraiment à l'écran d'accueil.
// Les règles d'Android (LinearLayout) sont reprises : enfants en haut à gauche par défaut, poids (« flex ») ajouté à la
// taille du contenu, « space-between » fait d'espaces (vides compris, comme la bibliothèque), séparateurs (flexGap),
// textes d'une même rangée alignés sur leur ligne de base, coins arrondis qui rognent. Police : celle du téléphone.
import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

type Node = any;
const SEP = "__sep";

// un composant à nous (Root, Badge…) se déroule jusqu'à un élément de la bibliothèque (qui porte __name__)
function expand(el: Node): Node {
  let e = el;
  for (let i = 0; i < 60 && e && typeof e === "object" && typeof e.type === "function" && !e.type.__name__; i++) e = e.type(e.props);
  return e;
}
const kind = (e: Node): string => (e && typeof e === "object" && e.type ? (e.type.__name__ ?? "") : e?.[SEP] != null ? SEP : "");

function children(props: any): Node[] {
  const raw: Node[] = props.children == null ? [] : Array.isArray(props.children) ? props.children : [props.children];
  const jc = props.style?.justifyContent;
  let list = raw;
  if (jc === "space-between" || jc === "space-around" || jc === "space-evenly") {
    const between = jc === "space-around" ? 2 : 1;
    list = raw.flatMap((x, i) => (i > 0 ? [{ [SEP]: between }, x] : [x]));
    if (jc !== "space-between") list = [{ [SEP]: 1 }, ...list, { [SEP]: 1 }];
  }
  return list
    .filter(Boolean)
    .flat(1)
    .filter(Boolean)
    .map(expand);
}

function boxStyle(s: any, parentRow: boolean) {
  const o: any = {};
  for (const k of ["margin", "marginHorizontal", "marginVertical", "marginTop", "marginBottom", "marginLeft", "marginRight", "padding", "paddingHorizontal", "paddingVertical", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "borderWidth", "borderTopWidth", "borderBottomWidth", "borderLeftWidth", "borderRightWidth", "borderColor", "borderTopColor", "borderBottomColor", "borderRadius", "backgroundColor"])
    if (s[k] != null) o[k] = s[k];
  if (typeof s.width === "number") o.width = s.width;
  else if (s.width === "match_parent") Object.assign(o, parentRow ? { flexGrow: 1, flexBasis: 0, minWidth: 0 } : { alignSelf: "stretch" });
  if (typeof s.height === "number") o.height = s.height;
  else if (s.height === "match_parent") Object.assign(o, parentRow ? { alignSelf: "stretch" } : { flexGrow: 1, flexBasis: 0 });
  // un poids peut aussi rétrécir (comme Android quand la place manque) : jamais plus large que son parent
  if (s.flex) Object.assign(o, { flexGrow: s.flex, flexShrink: s.flex, flexBasis: "auto", minWidth: 0 });
  if (s.borderRadius) o.overflow = "hidden";
  return o;
}

// le SVG de nos pictogrammes (src/widget/icons.ts) : couleur, chemins, cercles, rectangles
function SvgNode({ svg, size }: { svg: string; size: number }) {
  const stroke = /stroke="([^"]+)"/.exec(svg)?.[1] ?? "#000000";
  const paths = [...svg.matchAll(/<path d="([^"]+)"\/>/g)].map((m) => m[1]);
  const circles = [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"\/>/g)].map((m) => m.slice(1, 4).map(Number));
  const rects = [...svg.matchAll(/<rect width="([\d.]+)" height="([\d.]+)" x="([\d.]+)" y="([\d.]+)" rx="([\d.]+)"\/>/g)].map((m) => m.slice(1, 6).map(Number));
  const common = { stroke, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {rects.map(([w, h, x, y, rx], i) => (
        <Rect key={`r${i}`} width={w} height={h} x={x} y={y} rx={rx} {...common} />
      ))}
      {paths.map((d, i) => (
        <Path key={`p${i}`} d={d} {...common} />
      ))}
      {circles.map(([cx, cy, r], i) => (
        <Circle key={`c${i}`} cx={cx} cy={cy} r={r} {...common} />
      ))}
    </Svg>
  );
}

// `weighted` : un voisin a un poids ; comme Android, les autres gardent leur taille et lui prend le reste
function render(e: Node, parentRow: boolean, key: string | number, weighted = false): React.ReactNode {
  const k = kind(e);
  if (k === SEP) return <View key={key} style={{ flexGrow: e[SEP], flexShrink: 1, flexBasis: 0 }} />;
  if (k === "TextWidget") {
    const p = e.props;
    const s = p.style ?? {};
    const { color, fontSize = 12, fontWeight, letterSpacing, textAlign, lineHeight, ...rest } = s;
    return (
      <Text
        key={key}
        numberOfLines={p.maxLines}
        ellipsizeMode="tail"
        allowFontScaling={false}
        style={[
          boxStyle(rest, parentRow),
          // un texte ne dépasse jamais de son parent (Android le coupe avec « … »)
          { color: color ?? "#000000", fontSize, fontWeight, letterSpacing, textAlign, lineHeight, flexShrink: parentRow && !weighted ? 1 : 0, maxWidth: "100%" },
        ]}
      >
        {p.text}
      </Text>
    );
  }
  if (k === "SvgWidget") {
    const s = e.props.style ?? {};
    return (
      <View key={key} style={boxStyle(s, parentRow)}>
        <SvgNode svg={String(e.props.svg ?? "")} size={typeof s.width === "number" ? s.width : 16} />
      </View>
    );
  }
  if (k !== "LinearLayoutWidget" && k !== "FlexWidget") return null;
  const s = e.props.style ?? {};
  const row = s.flexDirection === "row";
  const kids = children(e.props);
  const jc = ["center", "flex-end"].includes(s.justifyContent) ? s.justifyContent : "flex-start";
  let ai = ["center", "flex-end"].includes(s.alignItems) ? s.alignItems : "flex-start";
  // Android aligne les textes d'une rangée sur leur ligne de base (en haut ou en bas, pas au centre)
  if (row && ai !== "center" && kids.length > 1 && kids.every((x) => kind(x) === "TextWidget")) ai = "baseline";
  const out: React.ReactNode[] = [];
  const weightedKids = row && kids.some((x) => !!x?.props?.style?.flex);
  kids.forEach((x, i) => {
    if (i && s.flexGap) out.push(<View key={`g${i}`} style={row ? { width: s.flexGap, alignSelf: "stretch", backgroundColor: s.flexGapColor ?? "transparent" } : { height: s.flexGap, alignSelf: "stretch", backgroundColor: s.flexGapColor ?? "transparent" }} />);
    out.push(render(x, row, i, weightedKids));
  });
  return (
    <View key={key} style={[{ flexDirection: row ? "row" : "column", justifyContent: jc, alignItems: ai }, boxStyle(s, parentRow)]}>
      {out}
    </View>
  );
}

/** Le widget `el` (un élément de src/widget/QuaiWidget.tsx), dessiné à `w` × `h` points. */
export function WidgetPreview({ el, w, h, testID }: { el: React.ReactElement | null; w: number; h: number; testID?: string }) {
  return (
    <View testID={testID} style={{ width: w, height: h }}>
      {el ? render(expand(el), false, "root") : null}
    </View>
  );
}
