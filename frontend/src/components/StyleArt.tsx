// Dessins des styles de l'écran Transport (6.0) : plutôt qu'une capture, une petite scène qui donne l'esprit du style.
// Paris épuré : les toits de zinc et l'objet au mur ; Tableau : les palettes qui tournent ; Londres : la matrice
// lumineuse orange ; Gare : la grande horloge sous la verrière ; Sur mesure : des cases de couleur qu'on arrange.
// Toutes en 160 × 100, dessinées en vectoriel (nettes à toutes les tailles).
import React from "react";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

type Art = "epure" | "tableau" | "londres" | "gare" | "custom";

export function StyleArt({ k, width, dark }: { k: Art; width: number; dark?: boolean }) {
  const h = Math.round((width * 100) / 160);
  return (
    <Svg width={width} height={h} viewBox="0 0 160 100">
      {k === "epure" ? <Epure /> : k === "tableau" ? <Tableau /> : k === "londres" ? <Londres /> : k === "gare" ? <Gare dark={dark} /> : <Custom />}
    </Svg>
  );
}

// Paris épuré : ciel du matin, toits de zinc, et l'écran au mur qui dit « 4 min »
function Epure() {
  return (
    <G>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#CFE3FF" />
          <Stop offset="1" stopColor="#F4F8FF" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="160" height="100" fill="url(#sky)" />
      <Circle cx="128" cy="22" r="9" fill="#FFE29A" />
      {/* la tour, au loin */}
      <Path d="M118 78 L124 40 L126 40 L132 78 Z" fill="#A9B8CF" />
      <Path d="M121 62 L129 62" stroke="#F4F8FF" strokeWidth="1.5" />
      <Path d="M124 40 L125 30 L126 40" fill="#A9B8CF" />
      {/* les toits de zinc */}
      <Path d="M0 74 L10 66 L26 66 L34 74 L34 70 L40 70 L40 74 L52 74 L60 64 L80 64 L88 74 L100 74 L106 68 L118 68 L124 74 L140 74 L146 66 L160 66 L160 100 L0 100 Z" fill="#8A9BB5" />
      <Path d="M0 82 L160 82 L160 100 L0 100 Z" fill="#6F819D" />
      {[14, 22, 66, 74, 150].map((x) => (
        <Rect key={x} x={x} y="70" width="3" height="5" fill="#5F7090" />
      ))}
      {/* l'objet : papier blanc, grand chiffre */}
      <Rect x="20" y="20" width="68" height="44" rx="5" fill="#2B2B2E" />
      <Rect x="23" y="23" width="62" height="38" rx="2.5" fill="#F7F6F2" />
      <Circle cx="31" cy="31" r="4.5" fill="#00814F" />
      <SvgText x="31" y="33.2" fontSize="5.5" fontWeight="bold" fill="#FFFFFF" textAnchor="middle">12</SvgText>
      <Rect x="38" y="29" width="30" height="2.4" rx="1.2" fill="#2B2B2E" />
      <SvgText x="28" y="55" fontSize="20" fontWeight="bold" fill="#111111">4</SvgText>
      <SvgText x="41" y="55" fontSize="8" fontWeight="bold" fill="#111111">min</SvgText>
      <Rect x="62" y="48" width="18" height="2" rx="1" fill="#9A9A9F" />
      <Rect x="62" y="53" width="13" height="2" rx="1" fill="#9A9A9F" />
    </G>
  );
}

// Tableau : les palettes noires, les lettres jaunes, une qui tourne
function Tableau() {
  const rows = [
    { line: "12", dest: "MAIRIE D'ISSY", min: "3" },
    { line: "12", dest: "FRONT POPULAIRE", min: "7" },
    { line: "2", dest: "NATION", min: "11" },
  ];
  return (
    <G>
      <Rect x="0" y="0" width="160" height="100" fill="#20242E" />
      <Rect x="8" y="10" width="144" height="80" rx="6" fill="#14171E" />
      {rows.map((r, i) => {
        const y = 18 + i * 24;
        return (
          <G key={i}>
            <Rect x="14" y={y} width="16" height="18" rx="2" fill="#2C313C" />
            <SvgText x="22" y={y + 13} fontSize="10" fontWeight="bold" fill="#FFD23F" textAnchor="middle">{r.line}</SvgText>
            <Rect x="34" y={y} width="92" height="18" rx="2" fill="#2C313C" />
            <SvgText x="38" y={y + 12.5} fontSize="7.6" fontWeight="bold" fill="#F2F2F2" letterSpacing="0.6">{r.dest}</SvgText>
            <Rect x="130" y={y} width="16" height="18" rx="2" fill="#2C313C" />
            <SvgText x="138" y={y + 13} fontSize="10" fontWeight="bold" fill="#FFD23F" textAnchor="middle">{r.min}</SvgText>
            {/* la fente de chaque palette */}
            <Line x1="14" y1={y + 9} x2="146" y2={y + 9} stroke="#14171E" strokeWidth="0.9" />
          </G>
        );
      })}
      {/* une palette en train de tomber */}
      <Path d="M130 18 L146 18 L144 24 L132 24 Z" fill="#3B414E" />
    </G>
  );
}

// Londres : la matrice orange, point par point
function Londres() {
  const dots: React.ReactNode[] = [];
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 34; x++) {
      const on = (x * 7 + y * 13) % 5 !== 0;
      dots.push(<Circle key={`${x}-${y}`} cx={14 + x * 3.9} cy={78 + y * 4} r="1.1" fill={on ? "#FFA51F" : "#3A2A12"} />);
    }
  return (
    <G>
      <Rect x="0" y="0" width="160" height="100" fill="#0D0D0F" />
      <Rect x="8" y="10" width="144" height="80" rx="6" fill="#050506" stroke="#26262A" strokeWidth="1" />
      <SvgText x="16" y="30" fontSize="11" fontWeight="bold" fill="#FFA51F" letterSpacing="0.8">1 Bank</SvgText>
      <SvgText x="144" y="30" fontSize="11" fontWeight="bold" fill="#FFA51F" textAnchor="end">2 min</SvgText>
      <SvgText x="16" y="48" fontSize="11" fontWeight="bold" fill="#FFA51F" letterSpacing="0.8">2 Morden</SvgText>
      <SvgText x="144" y="48" fontSize="11" fontWeight="bold" fill="#FFA51F" textAnchor="end">6 min</SvgText>
      <SvgText x="80" y="66" fontSize="9" fontWeight="bold" fill="#FFA51F" textAnchor="middle" opacity="0.85">08:42:15</SvgText>
      {dots}
      {/* la trame des diodes par-dessus les lettres */}
      {Array.from({ length: 36 }, (_, i) => (
        <Line key={`v${i}`} x1={14 + i * 3.9 + 1.95} y1="18" x2={14 + i * 3.9 + 1.95} y2="70" stroke="#050506" strokeWidth="1.1" />
      ))}
      {Array.from({ length: 14 }, (_, i) => (
        <Line key={`h${i}`} x1="12" y1={19 + i * 3.9} x2="148" y2={19 + i * 3.9} stroke="#050506" strokeWidth="1.1" />
      ))}
    </G>
  );
}

// Gare : la verrière, la grande horloge, le quai
function Gare({ dark }: { dark?: boolean }) {
  const glass = dark ? "#2A2F45" : "#E7ECF7";
  return (
    <G>
      <Rect x="0" y="0" width="160" height="100" fill={dark ? "#1B1E2C" : "#F3F5FB"} />
      {/* la verrière */}
      <Path d="M0 60 Q80 -10 160 60 L160 100 L0 100 Z" fill={glass} />
      {[20, 40, 60, 80, 100, 120, 140].map((x) => (
        <Line key={x} x1={x} y1={x < 80 ? 60 - (x / 80) * 46 + 2 : 60 - ((160 - x) / 80) * 46 + 2} x2={x} y2="100" stroke={dark ? "#3A4060" : "#C9D2E8"} strokeWidth="1" />
      ))}
      <Path d="M0 60 Q80 -10 160 60" fill="none" stroke="#5E5CE6" strokeWidth="2" />
      {/* l'horloge */}
      <Line x1="80" y1="22" x2="80" y2="30" stroke="#5E5CE6" strokeWidth="1.6" />
      <Circle cx="80" cy="44" r="15" fill="#FFFFFF" stroke="#5E5CE6" strokeWidth="2.4" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * 2 * Math.PI;
        return <Line key={i} x1={80 + Math.sin(a) * 11.5} y1={44 - Math.cos(a) * 11.5} x2={80 + Math.sin(a) * 13.5} y2={44 - Math.cos(a) * 13.5} stroke="#222" strokeWidth={i % 3 ? 0.8 : 1.6} />;
      })}
      <Line x1="80" y1="44" x2="80" y2="35" stroke="#222" strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="80" y1="44" x2="87" y2="47" stroke="#222" strokeWidth="1.4" strokeLinecap="round" />
      <Circle cx="80" cy="44" r="1.4" fill="#FF3B30" />
      {/* le quai, le train qui attend */}
      <Rect x="0" y="80" width="160" height="20" fill={dark ? "#121420" : "#D9DEEA"} />
      <Path d="M100 64 L150 64 Q158 64 158 72 L158 82 L100 82 Z" fill="#5E5CE6" />
      <Rect x="106" y="68" width="10" height="6" rx="1" fill="#FFFFFF" opacity="0.9" />
      <Rect x="120" y="68" width="10" height="6" rx="1" fill="#FFFFFF" opacity="0.9" />
      <Rect x="134" y="68" width="10" height="6" rx="1" fill="#FFFFFF" opacity="0.9" />
      {/* le panneau des départs */}
      <Rect x="14" y="62" width="44" height="16" rx="2" fill="#1C1C22" />
      <Rect x="18" y="66" width="20" height="2.2" rx="1" fill="#FFD23F" />
      <Rect x="42" y="66" width="12" height="2.2" rx="1" fill="#FFFFFF" />
      <Rect x="18" y="71.5" width="24" height="2.2" rx="1" fill="#FFD23F" />
      <Rect x="46" y="71.5" width="8" height="2.2" rx="1" fill="#FFFFFF" />
    </G>
  );
}

// Sur mesure : des cases de couleur qu'on arrange, l'une en train de glisser
function Custom() {
  const tiles = [
    { x: 14, y: 14, w: 62, h: 44, c: "#0A84FF", icon: "bus" },
    { x: 82, y: 14, w: 30, h: 20, c: "#FF9F0A", icon: "sun" },
    { x: 118, y: 14, w: 30, h: 20, c: "#FF375F", icon: "cake" },
    { x: 82, y: 40, w: 66, h: 18, c: "#30D158", icon: "list" },
    { x: 14, y: 64, w: 30, h: 22, c: "#BF5AF2", icon: "cal" },
    { x: 50, y: 64, w: 62, h: 22, c: "#64D2FF", icon: "clock" },
  ];
  return (
    <G>
      <Rect x="0" y="0" width="160" height="100" fill="#F2EEFA" />
      {tiles.map((t, i) => (
        <G key={i}>
          <Rect x={t.x} y={t.y} width={t.w} height={t.h} rx="5" fill={t.c} opacity="0.92" />
          <Rect x={t.x + 5} y={t.y + 5} width={Math.min(18, t.w - 10)} height="3" rx="1.5" fill="#FFFFFF" opacity="0.9" />
          <Rect x={t.x + 5} y={t.y + 11} width={Math.min(10, t.w - 10)} height="3" rx="1.5" fill="#FFFFFF" opacity="0.6" />
        </G>
      ))}
      {/* la case qu'on déplace : en l'air, avec son ombre et sa place en pointillés */}
      <Rect x="118" y="64" width="30" height="22" rx="5" fill="none" stroke="#8E7CC3" strokeWidth="1.2" strokeDasharray="3 2" />
      <Rect x="124" y="58" width="30" height="22" rx="5" fill="#000000" opacity="0.12" />
      <Rect x="121" y="55" width="30" height="22" rx="5" fill="#5E5CE6" />
      <Rect x="126" y="60" width="16" height="3" rx="1.5" fill="#FFFFFF" />
      {/* le doigt */}
      <Circle cx="146" cy="76" r="7" fill="#FFFFFF" stroke="#C8BFE4" strokeWidth="1" opacity="0.95" />
    </G>
  );
}
