// Dessins des styles de l'écran Transport (7.0) : des pictogrammes, dans la langue de l'appli — un écran blanc arrondi
// sur un fond gris, des formes simples, une seule couleur d'accent. Chaque style garde sa signature, réduite à
// l'essentiel : Paris épuré, un grand chiffre et beaucoup de blanc ; Tableau, des palettes ; Londres, une matrice de
// points sur fond noir ; Gare, la grande horloge et ses quais ; Sur mesure, des cases qu'on arrange.
// 160 × 100, vectoriel, clair et sombre.
import React from "react";
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";

type Art = "epure" | "tableau" | "londres" | "gare" | "quai" | "magazine" | "minimal" | "gros" | "custom";

const ACCENT = "#0A84FF";

export function StyleArt({ k, width, dark }: { k: Art; width: number; dark?: boolean }) {
  const h = Math.round((width * 100) / 160);
  const c = dark
    ? { bg: "#2C2C2E", screen: "#1C1C1E", edge: "#3A3A3C", ink: "#F2F2F7", soft: "#636366", faint: "#3A3A3C" }
    : { bg: "#ECECF1", screen: "#FFFFFF", edge: "#DCDCE2", ink: "#1C1C1E", soft: "#AEAEB2", faint: "#E5E5EA" };
  return (
    <Svg width={width} height={h} viewBox="0 0 160 100">
      <Rect x="0" y="0" width="160" height="100" fill={c.bg} />
      {/* l'écran au mur : 800 × 480, coins arrondis, un trait de cadre */}
      <Rect x="22" y="15" width="116" height="70" rx="9" fill={k === "londres" ? "#111113" : c.screen} stroke={c.edge} strokeWidth="1" />
      {k === "epure" ? <Epure c={c} /> : k === "tableau" ? <Tableau c={c} /> : k === "londres" ? <Londres /> : k === "gare" ? <Gare c={c} />
        : k === "quai" ? <Quai c={c} /> : k === "magazine" ? <Magazine c={c} /> : k === "minimal" ? <Minimal c={c} /> : k === "gros" ? <Gros c={c} /> : <Custom c={c} />}
    </Svg>
  );
}

type C = { ink: string; soft: string; faint: string; screen: string };

// Paris épuré : la pastille de la ligne, un grand « 4 », une ligne fine pour la suite
function Epure({ c }: { c: C }) {
  return (
    <G>
      <Circle cx="38" cy="31" r="6.5" fill={ACCENT} />
      <Rect x="49" y="28" width="34" height="3.5" rx="1.75" fill={c.ink} />
      <Rect x="49" y="34" width="22" height="2.5" rx="1.25" fill={c.soft} />
      {/* le grand « 4 », en traits épais et arrondis, puis « min » */}
      <Path d="M39 47 L37 62 L57 62 M51 47 L51 74" fill="none" stroke={c.ink} strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="63" y="68" width="14" height="4" rx="2" fill={c.soft} />
      <Line x1="96" y1="50" x2="124" y2="50" stroke={c.faint} strokeWidth="2" strokeLinecap="round" />
      <Line x1="96" y1="60" x2="118" y2="60" stroke={c.faint} strokeWidth="2" strokeLinecap="round" />
      <Line x1="96" y1="70" x2="122" y2="70" stroke={c.faint} strokeWidth="2" strokeLinecap="round" />
    </G>
  );
}

// Tableau : trois rangées de palettes, la première en encre, une fente au milieu de chaque palette
function Tableau({ c }: { c: C }) {
  const rows = [25, 43, 61];
  return (
    <G>
      {rows.map((y, r) => (
        <G key={y}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Rect key={i} x={32 + i * 11} y={y} width="9" height="13" rx="1.6" fill={r === 0 ? c.ink : c.faint} />
          ))}
          <Line x1="32" y1={y + 6.5} x2="98" y2={y + 6.5} stroke={c.screen} strokeWidth="0.9" />
          <Rect x="106" y={y} width="9" height="13" rx="1.6" fill={r === 0 ? ACCENT : c.faint} />
          <Rect x="117" y={y} width="9" height="13" rx="1.6" fill={r === 0 ? ACCENT : c.faint} />
          <Line x1="106" y1={y + 6.5} x2="126" y2={y + 6.5} stroke={c.screen} strokeWidth="0.9" />
        </G>
      ))}
    </G>
  );
}

// Londres : sur fond noir, des rangées de points ambrés, la première allumée, les autres en veille
function Londres() {
  const dots: React.ReactNode[] = [];
  const rows = [30, 46, 62];
  rows.forEach((y, r) => {
    for (let i = 0; i < 22; i++) {
      const x = 33 + i * 4.4;
      const lit = r === 0 ? i < 13 || i > 18 : r === 1 ? i < 9 || (i > 19 && i < 22) : i < 11;
      dots.push(<Circle key={`${r}-${i}`} cx={x} cy={y} r="1.35" fill={lit ? "#FF9F0A" : "#2A2420"} />);
    }
  });
  return <G>{dots}</G>;
}

// Gare : la grande horloge à gauche, les quais (lignes et voie) à droite
function Gare({ c }: { c: C }) {
  return (
    <G>
      <Circle cx="50" cy="50" r="19" fill="none" stroke={c.ink} strokeWidth="2.4" />
      {[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2;
        return <Line key={i} x1={50 + Math.sin(a) * 15} y1={50 - Math.cos(a) * 15} x2={50 + Math.sin(a) * 17.5} y2={50 - Math.cos(a) * 17.5} stroke={c.ink} strokeWidth="1.6" strokeLinecap="round" />;
      })}
      <Line x1="50" y1="50" x2="50" y2="38" stroke={c.ink} strokeWidth="2.2" strokeLinecap="round" />
      <Line x1="50" y1="50" x2="59" y2="54" stroke={c.ink} strokeWidth="2.2" strokeLinecap="round" />
      <Circle cx="50" cy="50" r="2" fill={ACCENT} />
      {[30, 44, 58].map((y, i) => (
        <G key={y}>
          <Rect x="80" y={y} width={i === 0 ? 30 : 24} height="3.5" rx="1.75" fill={i === 0 ? c.ink : c.soft} />
          <Rect x="80" y={y + 6} width="18" height="2.5" rx="1.25" fill={c.faint} />
          <Rect x="118" y={y - 1} width="10" height="9" rx="2.5" fill={i === 0 ? ACCENT : c.faint} />
        </G>
      ))}
    </G>
  );
}

// 10.0 · Quai : le bandeau noir en haut, puis des rangées soulignées d'un trait épais, la minute à droite
function Quai({ c }: { c: C }) {
  return (
    <G>
      <Path d="M22 24 V24 A9 9 0 0 1 31 15 H129 A9 9 0 0 1 138 24 V31 H22 Z" fill={c.ink} />
      <Rect x="29" y="20" width="22" height="6" rx="1.5" fill={c.screen} />
      <Rect x="108" y="21" width="22" height="4" rx="1.5" fill={c.screen} />
      {[40, 56, 72].map((y, i) => (
        <G key={y}>
          <Circle cx="33" cy={y - 3} r="3.6" fill={i === 0 ? ACCENT : c.ink} />
          <Rect x="40" y={y - 5} width={i === 1 ? 34 : 44} height="4" rx="1" fill={c.ink} />
          <Rect x="112" y={y - 7} width="7" height="8" rx="1.5" fill={c.ink} />
          <Rect x="122" y={y - 5} width="7" height="4" rx="1" fill={c.soft} />
          <Rect x="29" y={y + 3} width="102" height="1.6" fill={c.ink} />
        </G>
      ))}
    </G>
  );
}
// Magazine : un filet, un grand titre en serif (« 8 h 42 »), des lignes de texte, un mot en gras
function Magazine({ c }: { c: C }) {
  return (
    <G>
      <Rect x="30" y="22" width="30" height="2.5" rx="1" fill={c.soft} />
      <Rect x="114" y="22" width="16" height="2.5" rx="1" fill={c.soft} />
      <Line x1="30" y1="27.5" x2="130" y2="27.5" stroke={c.ink} strokeWidth="0.8" />
      <SvgText x="30" y="46" fontFamily="serif" fontWeight="700" fontSize="15" fill={c.ink}>8 h 42</SvgText>
      {[55, 62, 69, 76].map((y, i) => (
        <G key={y}>
          <Rect x="30" y={y} width={i === 3 ? 40 : 96} height="2.6" rx="1" fill={c.faint} />
          {i === 0 || i === 2 ? <Rect x={i === 0 ? 86 : 60} y={y - 0.4} width="18" height="3.4" rx="1" fill={c.ink} /> : null}
        </G>
      ))}
    </G>
  );
}
// Minimal : l'heure en traits fins, une ligne d'info, beaucoup de blanc
function Minimal({ c }: { c: C }) {
  const seg = (x: number) => <Path key={x} d={`M${x} 30 H${x + 11} V43 H${x} Z M${x} 43 V56 H${x + 11} V43`} fill="none" stroke={c.ink} strokeWidth="1.2" />;
  return (
    <G>
      {seg(34)}
      <Circle cx="52.5" cy="38" r="0.9" fill={c.ink} />
      <Circle cx="52.5" cy="48" r="0.9" fill={c.ink} />
      {seg(58)}
      {seg(74)}
      <Rect x="34" y="66" width="8" height="3" rx="1" fill={c.soft} />
      <Rect x="45" y="65.5" width="12" height="4" rx="1" fill={ACCENT} />
      <Rect x="64" y="66" width="8" height="3" rx="1" fill={c.soft} />
      <Rect x="75" y="65.5" width="12" height="4" rx="1" fill={c.ink} />
    </G>
  );
}
// Gros texte : deux infos, énormes
function Gros({ c }: { c: C }) {
  return (
    <G>
      <Rect x="30" y="22" width="15" height="22" rx="2" fill={c.ink} />
      <Circle cx="50" cy="28" r="1.8" fill={c.ink} />
      <Circle cx="50" cy="38" r="1.8" fill={c.ink} />
      <Rect x="55" y="22" width="15" height="22" rx="2" fill={c.ink} />
      <Rect x="73" y="22" width="15" height="22" rx="2" fill={c.ink} />
      <Circle cx="38" cy="63" r="8.5" fill={ACCENT} />
      <Rect x="52" y="53" width="15" height="21" rx="2" fill={c.ink} />
      <Rect x="70" y="63" width="20" height="11" rx="2" fill={c.ink} />
    </G>
  );
}

// Sur mesure : quatre cases de tailles différentes, l'une tenue (accent), et la place libre en pointillés
function Custom({ c }: { c: C }) {
  return (
    <G>
      <Rect x="30" y="23" width="48" height="26" rx="5" fill={c.faint} />
      <Rect x="30" y="53" width="22" height="24" rx="5" fill={c.faint} />
      <Rect x="56" y="53" width="22" height="24" rx="5" fill={ACCENT} />
      <Rect x="82" y="23" width="48" height="54" rx="5" fill="none" stroke={c.soft} strokeWidth="1.4" strokeDasharray="3 3" />
      <Line x1="106" y1="44" x2="106" y2="56" stroke={c.soft} strokeWidth="2" strokeLinecap="round" />
      <Line x1="100" y1="50" x2="112" y2="50" stroke={c.soft} strokeWidth="2" strokeLinecap="round" />
    </G>
  );
}
