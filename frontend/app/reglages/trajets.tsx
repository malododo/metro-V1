// Marche et position : le temps de marche, et « Selon où je suis » (la carte « Partez » montre la ligne du lieu où
// vous êtes). Les lieux et les lignes se règlent dans « Mes départs » : un seul écran pour tous vos lieux.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";
import { placeEnabled } from "@/src/usePlace";
import { storage } from "@/src/utils/storage";

export default function Journeys() {
  const router = useRouter();
  const m = useMetro();
  const p = m.device?.profiles.home;
  const places = m.device?.places ?? [];
  const [placeAware, setPlaceAware] = useState(true);
  useEffect(() => {
    placeEnabled().then(setPlaceAware);
  }, []);

  return (
    <SubPage title="Marche et position" testID="settings-journeys" lead="Vos lieux, le temps à pied jusqu’au quai et la position du téléphone, pour savoir quand partir.">
      <Group footer="Domicile, Travail, Maison de vacances… : leurs lignes s’affichent toutes sur le même écran.">
        <Row
          testID="open-places"
          icon="map-pin"
          tint={TINT.teal}
          label="Mes lieux et mes lignes"
          sub={places.length ? places.map((x) => x.name).join(", ") : undefined}
          onPress={() => router.push("/departs")}
        />
        <Row
          testID="row-walk-measure"
          icon="footprints"
          tint={TINT.purple}
          label="Temps de marche"
          value={p?.station ? `${Math.max(1, p.walk_auto + p.walk_adjust)} min` : undefined}
          onPress={() => router.push("/reglages/marche")}
        />
      </Group>

      <Group
        title="Selon où je suis"
        footer="Avec la position du téléphone, la carte « Partez » de l’accueil montre la ligne du lieu où vous êtes (Domicile le matin, Travail le soir…). Coupé : elle s’affiche le matin, avec les lignes du premier lieu."
      >
        <ToggleRow
          icon="locate"
          tint={TINT.blue}
          label="Utiliser ma position"
          value={placeAware}
          onChange={(v) => {
            setPlaceAware(v);
            storage.setItem("place_aware", v);
          }}
          testID="place-aware-toggle"
        />
      </Group>
    </SubPage>
  );
}
