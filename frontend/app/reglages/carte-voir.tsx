// /reglages/carte-voir — V14 (point 6, maquette gardée le 13/12) : Réglages › Carte › Ce qu'on voit. Les lignes, les
// rames en direct, le détail, les rues et la 3D, avec la carte au-dessus qui change en direct (MapPreview).
import React from "react";
import { View } from "react-native";

import { Group, MenuRow, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { MapPreview } from "@/src/components/MapPreview";
import { t } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import type { Detail, Show } from "@/src/map/style";

export default function CarteVoir() {
  const [look, setLook] = useMapLook();
  const show = (k: keyof Show, v: boolean) => {
    const next = { ...look.show, [k]: v };
    if (k !== "velib" && !next.metro && !next.rer && !next.tram && !next.bus) return; // au moins un mode reste
    setLook({ ...look, show: next });
  };
  const ramesOn = look.rames == null || look.rames.length > 0;
  return (
    <SubPage title={t("Ce qu’on voit")} back={t("Carte")} testID="reglages-carte-voir">
      <View style={{ marginTop: 14 }}>
        <MapPreview />
      </View>
      <Group title={t("Lignes")}>
        <ToggleRow icon="train-front" tint={TINT.blue} label={t("Métro")} value={look.show.metro} onChange={(v) => show("metro", v)} testID="carte-metro" />
        <ToggleRow icon="train-track" tint={TINT.purple} label={t("RER et trains")} value={look.show.rer} onChange={(v) => show("rer", v)} testID="carte-rer" />
        <ToggleRow icon="tram-front" tint={TINT.green} label={t("Tram")} value={look.show.tram} onChange={(v) => show("tram", v)} testID="carte-tram" />
        <ToggleRow icon="bus" tint={TINT.orange} label={t("Bus")} value={look.show.bus} onChange={(v) => show("bus", v)} testID="carte-bus" />
        <ToggleRow icon="bike" tint={TINT.teal} label={t("Vélib’")} value={look.show.velib} onChange={(v) => show("velib", v)} testID="carte-velib" />
        <ToggleRow icon="radio" tint={TINT.pink} label={t("Rames en direct")} value={ramesOn} onChange={(v) => setLook({ ...look, rames: v ? null : [] })} testID="carte-rames" />
      </Group>
      <Group title={t("Sur la carte")}>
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
        <ToggleRow icon="type" tint={TINT.orange} label={t("Noms des rues")} value={look.streets !== false} onChange={(v) => setLook({ ...look, streets: v })} testID="carte-streets" />
        <ToggleRow icon="box" tint={TINT.purple} label={t("Bâtiments en 3D")} value={look.b3d !== false} onChange={(v) => setLook({ ...look, b3d: v })} testID="carte-3d" />
      </Group>
    </SubPage>
  );
}
