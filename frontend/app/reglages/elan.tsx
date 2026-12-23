// V13 (fluidité) : Réglages › Labo › Réglage de l'élan. La glisse de la carte quand on la lance du doigt : sa durée (plus
// longue = va plus loin et s'arrête plus doucement) et sa force (la vitesse du doigt reprise plus ou moins fort). Pris en
// compte tout de suite, sur la carte ouverte ; « Par défaut » remet les valeurs choisies pour tout le monde.
// V14 (lot 12, MAP-20, maquette validée le 23/12) : un second onglet, « Pincement », pour l'organisateur seul (et avec
// l'APK n° 40, qui porte ce nouvel élan). Les autres voient la page d'avant, sans onglets.
import * as Clipboard from "expo-clipboard";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { pinchAvailable } from "@/modules/app-icon";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { ParamSlider } from "@/src/components/ParamSlider";
import { Text } from "@/src/components/TText";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useInternal } from "@/src/internal";
import { GLIDE_DEFAULT, type Glide, getGlide, getPinch, loadGlide, loadPinch, type Pinch, PINCH_DEFAULT, PINCH_RANGE, type PinchKey, saveGlide, savePinch } from "@/src/map/glide";
import { fonts, useTheme, fs, radii } from "@/src/theme";

function Stepper({ value, onMinus, onPlus, testID }: { value: string; onMinus: () => void; onPlus: () => void; testID: string }) {
  const { colors } = useTheme();
  const b = { width: 40, height: 34, borderRadius: radii.chip, backgroundColor: colors.surfaceSecondary, alignItems: "center" as const, justifyContent: "center" as const };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Pressable testID={`${testID}-moins`} onPress={onMinus} style={b} hitSlop={6} accessibilityLabel={t("Moins")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: fs.heading, color: colors.onSurface }}>−</Text>
      </Pressable>
      <Text style={{ minWidth: 52, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.body, color: colors.onSurface, fontVariant: ["tabular-nums"] }}>{value}</Text>
      <Pressable testID={`${testID}-plus`} onPress={onPlus} style={b} hitSlop={6} accessibilityLabel={t("Plus")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: fs.heading, color: colors.onSurface }}>+</Text>
      </Pressable>
    </View>
  );
}

const round = (v: number) => Math.round(v * 100) / 100;

function UnDoigt() {
  const [g, setG] = useState<Glide>(getGlide());
  useEffect(() => {
    loadGlide().then(setG);
  }, []);
  const put = (n: Glide) => {
    const v: Glide = {
      ...n,
      tau: Math.min(1.4, Math.max(0.25, round(n.tau))),
      boost: Math.min(2, Math.max(0.7, round(n.boost))),
      friction: Math.min(0.03, Math.max(0.004, Math.round((n.friction ?? 0.015) * 10000) / 10000)),
    };
    setG(v);
    saveGlide(v);
  };
  return (
    <>
      <Group title={t("Style de glisse")} footer={t("Façon Apple : la carte ralentit régulièrement. Façon Google Maps : elle part plus vite puis freine en douceur.")}>
        <Row testID="elan-apple" icon="smartphone" tint={TINT.gray} label={t("Façon Apple (Plans)")} onPress={() => put({ ...g, mode: "apple", tau: 0.5, boost: 1 })} chevron={false}
          right={g.mode !== "android" ? <Text style={{ color: TINT.blue, fontFamily: fonts.semibold, fontSize: fs.body }}>✓</Text> : undefined} />
        <Row testID="elan-android" icon="navigation" tint={TINT.green} label={t("Façon Google Maps")} onPress={() => put({ ...g, mode: "android", friction: 0.015, boost: 1 })} chevron={false}
          right={g.mode === "android" ? <Text style={{ color: TINT.blue, fontFamily: fonts.semibold, fontSize: fs.body }}>✓</Text> : undefined} />
      </Group>
      <Group footer={t("Lancez la carte du doigt pour essayer : le réglage s’applique tout de suite.")}>
        {g.mode === "android" ? (
          <Row icon="move-right" tint={TINT.blue} label={t("Distance de glisse")} sub={t("Plus : va plus loin")} chevron={false}
            right={<Stepper testID="elan-duree" value={`${Math.round((0.015 / (g.friction ?? 0.015)) * 100)} %`} onMinus={() => put({ ...g, friction: (g.friction ?? 0.015) * 1.15 })} onPlus={() => put({ ...g, friction: (g.friction ?? 0.015) / 1.15 })} />} />
        ) : (
          <Row icon="move-right" tint={TINT.blue} label={t("Distance de glisse")} sub={t("Plus long : va plus loin, s’arrête plus doucement")} chevron={false}
            right={<Stepper testID="elan-duree" value={`${g.tau.toFixed(2).replace(".", ",")} s`} onMinus={() => put({ ...g, tau: g.tau - 0.05 })} onPlus={() => put({ ...g, tau: g.tau + 0.05 })} />} />
        )}
        <Row icon="zap" tint={TINT.orange} label={t("Force du lancé")} sub={t("La vitesse du doigt, reprise plus ou moins fort")} chevron={false}
          right={<Stepper testID="elan-force" value={`× ${g.boost.toFixed(2).replace(".", ",")}`} onMinus={() => put({ ...g, boost: g.boost - 0.05 })} onPlus={() => put({ ...g, boost: g.boost + 0.05 })} />} />
      </Group>
      <Group>
        <Row testID="elan-defaut" icon="rotate-ccw" tint={TINT.gray} label={t("Valeurs des systèmes")} onPress={() => put(GLIDE_DEFAULT)} chevron={false} />
      </Group>
    </>
  );
}

// ------------------------------------------------------------------ l'onglet « Pincement »
const dec = (v: number, n: number) => v.toFixed(n).replace(".", ",");
const short = (v: number) => dec(v, Number.isInteger(v) ? 0 : 1);
const PARAMS: { key: PinchKey; label: string; sub: string; text: (v: number) => string }[] = [
  { key: "boost", label: "Force", sub: "La réaction à tous tes pincements", text: (v) => `× ${dec(v, 2)}` },
  { key: "tau", label: "Durée du ralentissement", sub: "Arrêt sec, ou longue douceur", text: (v) => `${dec(v, 2)} s` },
  { key: "maxV", label: "Vitesse maximum", sub: "Jusqu’où va un pincement très vif", text: (v) => `${short(v)} niveaux/s` },
  { key: "minV", label: "Vitesse minimum", sub: "En dessous, pas d’élan", text: (v) => `${short(v)} ${v < 2 ? "niveau" : "niveaux"}/s` },
  { key: "regrab", label: "Doigt en retard", sub: "Glisse à faire pour reprendre la main", text: (v) => `${short(v)} points` },
];

function Pincement() {
  const [p, setP] = useState<Pinch>(getPinch());
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    loadPinch().then(setP);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const put = (n: Partial<Pinch>) => {
    const v = { ...getPinch(), ...n };
    setP(v);
    savePinch(v);
  };
  const copy = async () => {
    const text = [`Élan au pincement : ${p.on ? "allumé" : "éteint"}`, ...PARAMS.map((x) => `${x.label} : ${x.text(p[x.key])}`)].join("\n");
    const ok = await Clipboard.setStringAsync(text).catch(() => false);
    if (!ok) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  // les groupes un peu plus serrés que d'habitude (14 points au lieu de 30) : toute la page tient sur un écran
  const tight = { marginTop: -16 };
  return (
    <>
      <View style={tight}>
        <Group>
          <ToggleRow testID="pince-nouveau" icon="maximize-2" tint={TINT.indigo} label={t("Nouvel élan au pincement")} value={p.on} onChange={(on) => put({ on })} />
        </Group>
      </View>
      <View style={[tight, !p.on && { opacity: 0.4 }]} pointerEvents={p.on ? "auto" : "none"}>
        <Group testID="pince-curseurs">
          {PARAMS.map((x) => (
            <ParamSlider key={x.key} testID={`pince-${x.key}`} label={t(x.label)} sub={t(x.sub)} text={x.text(p[x.key])} value={p[x.key]} {...PINCH_RANGE[x.key]} base={PINCH_DEFAULT[x.key]} off={!p.on} onChange={(v) => put({ [x.key]: v })} />
          ))}
        </Group>
      </View>
      <View style={tight}>
        <Group>
          <Row testID="pince-depart" icon="rotate-ccw" tint={TINT.gray} label={t("Revenir aux valeurs de départ")} onPress={() => put(PINCH_DEFAULT)} chevron={false} />
          <Row testID="pince-copier" icon={copied ? "check" : "copy"} tint={copied ? TINT.green : TINT.blue} label={t(copied ? "Copié" : "Copier mes valeurs")} onPress={copy} chevron={false} />
        </Group>
      </View>
    </>
  );
}

let lastTab: "doigt" | "pince" = "doigt"; // on va et vient entre la carte et cette page : elle rouvre sur le même onglet

export default function ReglageElan() {
  const mine = useInternal();
  const [tab, setTab] = useState(lastTab);
  const tabs = mine && pinchAvailable();
  return (
    <SubPage title={t("Réglage de l’élan")} back={t("Labo")} testID="reglage-elan">
      {tabs ? (
        <View style={{ marginTop: 14 }}>
          <Segmented
            testID="elan-onglet"
            options={[{ value: "doigt", label: "Un doigt" }, { value: "pince", label: "Pincement" }]}
            value={tab}
            onChange={(v) => {
              lastTab = v;
              setTab(v);
            }}
          />
        </View>
      ) : null}
      {tabs && tab === "pince" ? <Pincement /> : <UnDoigt />}
    </SubPage>
  );
}
