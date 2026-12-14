// /reglages/carte-station — V14 (point 6, maquette gardée le 13/12) : Réglages › Carte › Station touchée. Ce que propose
// « Prévenir » quand on touche une station (le réglage d'avant, inchangé, sur sa page à lui).
import React from "react";

import { Group, MenuRow, SubPage, TINT } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { MapWarn, useMapPrefs } from "@/src/map/mapPrefs";

export default function CarteStation() {
  const [prefs, setPrefs] = useMapPrefs();
  return (
    <SubPage title={t("Station touchée")} back={t("Carte")} testID="reglages-carte-station">
      <Group footer={t("Ce que propose « Prévenir » quand vous touchez une station.")}>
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
    </SubPage>
  );
}
