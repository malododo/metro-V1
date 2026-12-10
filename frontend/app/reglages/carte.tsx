// /reglages/carte — V13 (refonte de la carte, écrans 9 et 10) : Réglages › Carte. Où la carte s'ouvre, son fond, son
// mode sombre, le détail ; les lignes montrées et les rames en direct ; l'élan quand on la lance ; ce que fait « Prévenir »
// d'une station touchée ; la carte hors ligne et le banc d'essai. Tout s'applique tout de suite à la carte ouverte.
// (Avant la V13, ce chemin menait à Réglages › Hors ligne : la carte hors ligne y reste, une ligne plus bas.)
import { router } from "expo-router";
import React, { useEffect, useState } from "react";

import { Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { getGlide, loadGlide } from "@/src/map/glide";
import { useMapLook } from "@/src/map/LayersSheet";
import { MapDark, MapOpen, MapWarn, useMapPrefs } from "@/src/map/mapPrefs";
import type { Detail, MapType, Show } from "@/src/map/style";

export default function ReglagesCarte() {
  const [look, setLook] = useMapLook();
  const [prefs, setPrefs] = useMapPrefs();
  const [glide, setGlide] = useState(getGlide());
  useEffect(() => {
    loadGlide().then(setGlide);
  }, []);
  const show = (k: keyof Show, v: boolean) => {
    const next = { ...look.show, [k]: v };
    if (k !== "velib" && !next.metro && !next.rer && !next.tram && !next.bus) return; // au moins un mode reste
    setLook({ ...look, show: next });
  };
  const ramesOn = look.rames == null || look.rames.length > 0;
  return (
    <SubPage title={t("Carte")} back={t("Réglages")} testID="reglages-carte">
      <Group>
        <MenuRow<MapOpen>
          icon="navigation"
          tint={TINT.blue}
          label={t("Ouvrir sur")}
          value={prefs.open}
          options={[
            { value: "me", label: t("Ma position") },
            { value: "last", label: t("Là où je l’ai laissée") },
            { value: "home", label: t("Ma maison") },
          ]}
          onChange={(v) => setPrefs({ ...prefs, open: v })}
          testID="carte-open"
        />
        <MenuRow<MapType>
          icon="map"
          tint={TINT.green}
          label={t("Fond de carte")}
          value={look.type}
          options={[
            { value: "plans", label: t("Plans") },
            { value: "transport", label: t("Transports") },
            { value: "dark", label: t("Sombre") },
            { value: "satellite", label: t("Satellite") },
          ]}
          onChange={(v) => setLook({ ...look, type: v })}
          testID="carte-type"
        />
        <MenuRow<MapDark>
          icon="moon"
          tint={TINT.indigo}
          label={t("Mode sombre")}
          value={prefs.dark}
          options={[
            { value: "auto", label: t("Comme le téléphone") },
            { value: "on", label: t("Toujours") },
            { value: "off", label: t("Jamais") },
          ]}
          onChange={(v) => setPrefs({ ...prefs, dark: v })}
          testID="carte-dark"
        />
        <MenuRow<Detail>
          icon="text"
          tint={TINT.gray}
          label={t("Détail")}
          value={look.detail}
          options={[
            { value: "simple", label: t("Simple") },
            { value: "normal", label: t("Normal") },
            { value: "all", label: t("Tout") },
          ]}
          onChange={(v) => setLook({ ...look, detail: v })}
          testID="carte-detail"
        />
      </Group>

      <Group title={t("Lignes sur la carte")}>
        <ToggleRow icon="train-front" tint={TINT.blue} label={t("Métro")} value={look.show.metro} onChange={(v) => show("metro", v)} testID="carte-metro" />
        <ToggleRow icon="train-track" tint={TINT.purple} label={t("RER et trains")} value={look.show.rer} onChange={(v) => show("rer", v)} testID="carte-rer" />
        <ToggleRow icon="tram-front" tint={TINT.green} label={t("Tram")} value={look.show.tram} onChange={(v) => show("tram", v)} testID="carte-tram" />
        <ToggleRow icon="bus" tint={TINT.orange} label={t("Bus")} value={look.show.bus} onChange={(v) => show("bus", v)} testID="carte-bus" />
        <ToggleRow icon="bike" tint={TINT.teal} label={t("Vélib’")} value={look.show.velib} onChange={(v) => show("velib", v)} testID="carte-velib" />
        <ToggleRow icon="radio" tint={TINT.pink} label={t("Rames en direct")} sub={t("Les métros bougent sur la carte")} value={ramesOn} onChange={(v) => setLook({ ...look, rames: v ? null : [] })} testID="carte-rames" />
      </Group>

      <Group title={t("Sur la carte")}>
        <ToggleRow icon="type" tint={TINT.orange} label={t("Noms des rues")} value={look.streets !== false} onChange={(v) => setLook({ ...look, streets: v })} testID="carte-streets" />
        <ToggleRow icon="box" tint={TINT.purple} label={t("Bâtiments en 3D")} sub={t("De très près")} value={look.b3d !== false} onChange={(v) => setLook({ ...look, b3d: v })} testID="carte-3d" />
      </Group>

      <Group title={t("Bouger la carte")}>
        <ToggleRow icon="rotate-cw" tint={TINT.gray} label={t("Tourner avec deux doigts")} value={prefs.rotate} onChange={(v) => setPrefs({ ...prefs, rotate: v })} testID="carte-rotate" />
        <Row icon="hand" tint={TINT.pink} label={t("Élan quand on lance la carte")} value={t(glide.mode === "android" ? "Façon Google" : "Façon Apple")} onPress={() => router.push("/reglages/elan" as any)} testID="carte-elan" />
      </Group>

      <Group title={t("Station touchée")} footer={t("Ce que propose « Prévenir » quand vous touchez une station.")}>
        <MenuRow<MapWarn>
          icon="bell"
          tint={TINT.orange}
          label={t("Prévenir")}
          value={prefs.warn}
          options={[
            { value: "leave", label: t("Quand partir") },
            { value: "five", label: t("5 min avant") },
            { value: "pass", label: t("Au passage") },
          ]}
          onChange={(v) => setPrefs({ ...prefs, warn: v })}
          testID="carte-warn"
        />
      </Group>

      <Group title={t("Hors ligne")}>
        <Row icon="download" tint={TINT.blue} label={t("Garder la carte")} onPress={() => router.push("/reglages/hors-ligne" as any)} testID="carte-offline" />
      </Group>

      <Group title={t("Développeur")}>
        <Row icon="chart-line" tint={TINT.gray} label={t("Banc d’essai de la carte")} onPress={() => router.push("/reglages/banc-carte" as any)} testID="carte-banc" />
      </Group>
    </SubPage>
  );
}
