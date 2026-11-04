// Accueil › Trajets : où est cet écran (maison ou bureau), le trajet depuis chaque lieu, le temps de marche,
// et « Selon où je suis » (Partez à la maison, Rentrer au travail).
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { ProfileKey, updateDevice } from "@/src/api";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { startDraft } from "@/src/draft";
import { useMetro } from "@/src/useMetro";
import { placeEnabled } from "@/src/usePlace";
import { storage } from "@/src/utils/storage";

export default function Journeys() {
  const router = useRouter();
  const m = useMetro();
  const device = m.device;
  const home = device?.profiles.home;
  const work = device?.profiles.work;
  const atWork = device?.active_profile === "work";
  const [placeAware, setPlaceAware] = useState(true);
  useEffect(() => {
    placeEnabled().then(setPlaceAware);
  }, []);
  const edit = (k: ProfileKey) => {
    startDraft(k, device?.profiles[k]);
    router.push(`/setup/address?profile=${k}`);
  };
  const p = atWork ? work : home;

  return (
    <SubPage title="Trajets" testID="settings-journeys">
      <Group
        title="Cet écran"
        footer={atWork ? "Au bureau, l’écran montre le trajet du retour." : "À la maison, l’écran montre le trajet depuis chez vous. Un écran posé au bureau montre le trajet du retour."}
      >
        <MenuRow
          testID="screen-place"
          icon="map-pinned"
          tint={TINT.indigo}
          label="Il est"
          value={device?.active_profile ?? "home"}
          options={[
            { value: "home", label: "À la maison", sub: "Trajet depuis chez vous" },
            { value: "work", label: "Au travail", sub: "Trajet du retour" },
          ]}
          onChange={(k) => {
            if (device?.auto_switch) updateDevice({ auto_switch: false }).catch(() => undefined);
            m.switchProfile(k);
          }}
        />
      </Group>

      <Group title="Trajets">
        <Row
          testID="edit-journey-home"
          icon="house"
          tint={TINT.green}
          label="Depuis la maison"
          sub={home?.station ? `${home.station.name}${home.address?.label ? ` · ${home.address.label}` : ""}` : "Non configuré"}
          onPress={() => edit("home")}
        />
        <Row
          testID="edit-journey-work"
          icon="briefcase"
          tint={TINT.orange}
          label="Depuis le travail"
          sub={work?.station ? `${work.station.name}${work.address?.label ? ` · ${work.address.label}` : ""}` : "Facultatif · pour rentrer"}
          onPress={() => edit("work")}
        />
        <Row
          testID="row-walk-measure"
          icon="footprints"
          tint={TINT.teal}
          label="Temps de marche"
          value={p?.station ? `${Math.max(1, p.walk_auto + p.walk_adjust)} min` : undefined}
          onPress={() => router.push("/reglages/marche")}
        />
      </Group>

      <Group
        title="Selon où je suis"
        footer="Avec la position du téléphone : « Partez maintenant » n’apparaît qu’à la maison, quand il est l’heure ; au travail, l’accueil propose « Rentrer » avec le trajet du retour. Coupé : « Partez » s’affiche le matin, où que vous soyez."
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
