// /reglages/carte — V14 (point 6, maquette gardée le 13/12 ; point 6 bis, maquette gardée le 14/12) : comment la carte se
// comporte, réglé une fois. En haut, l'aperçu de la vraie carte (MapPreview) ; Ouvrir sur, Mode sombre ; Noms des rues et
// Bâtiments en 3D ; puis 3 pages : Bouger la carte, Station touchée, Hors ligne. Développeur (le banc d'essai) seulement
// sur le compte de l'organisateur. Ce qu'on regarde maintenant (le fond, tes lignes, Afficher, les rames, le détail) se
// règle sur la carte, dans « Sur la carte » : chaque réglage à un seul endroit. Satellite est retiré.
import { isWeb } from "@/src/web";
import { router } from "expo-router";
import React from "react";
import { View } from "react-native";

import { useShowAdmin } from "@/src/adminView";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { MapPreview } from "@/src/components/MapPreview";
import { t } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { MapDark, MapOpen, useMapPrefs } from "@/src/map/mapPrefs";

export default function ReglagesCarte() {
  const [prefs, setPrefs] = useMapPrefs();
  const [look, setLook] = useMapLook();
  const showAdmin = useShowAdmin();
  return (
    <SubPage title={t("Carte")} back={t("Réglages")} testID="reglages-carte">
      <View style={{ marginTop: 14 }}>
        <MapPreview />
      </View>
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
      </Group>
      <Group title={t("Sur la carte")}>
        <ToggleRow icon="type" tint={TINT.orange} label={t("Noms des rues")} value={look.streets !== false} onChange={(v) => setLook({ ...look, streets: v })} testID="carte-streets" />
        <ToggleRow icon="box" tint={TINT.purple} label={t("Bâtiments en 3D")} value={look.b3d !== false} onChange={(v) => setLook({ ...look, b3d: v })} testID="carte-3d" />
      </Group>
      <Group>
        <Row icon="hand" tint={TINT.pink} label={t("Bouger la carte")} onPress={() => router.push("/reglages/carte-bouger" as any)} testID="carte-bouger" />
        <Row icon="bell" tint={TINT.orange} label={t("Station touchée")} onPress={() => router.push("/reglages/carte-station" as any)} testID="carte-station" />
        {isWeb ? null : <Row icon="wifi-off" tint={TINT.gray} label={t("Hors ligne")} onPress={() => router.push("/reglages/hors-ligne" as any)} testID="carte-offline" />}
      </Group>
      {showAdmin ? (
        <Group title={t("Développeur")}>
          <Row icon="chart-line" tint={TINT.gray} label={t("Banc d’essai de la carte")} onPress={() => router.push("/reglages/banc-carte" as any)} testID="carte-banc" />
        </Group>
      ) : null}
    </SubPage>
  );
}
