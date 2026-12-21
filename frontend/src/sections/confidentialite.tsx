// Aide et infos › Confidentialité : ce qui quitte le téléphone, pourquoi, combien de temps — et où le couper.
import { useRouter } from "expo-router";

import { useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";

export default function Privacy() {
  const router = useRouter();
  const { data: device } = useDevice();
  return (
    <SubPage title="Confidentialité" back="Aide et infos" testID="privacy">
      {/* V11 (maquettes des réglages) : une valeur courte à droite au lieu des explications ; le Code PIN et la Famille
          sont dans L'objet et dans Famille et partage (plus de doublon) */}
      <Group title="Envoyé à l’écran">
        <Row icon="calendar-days" tint={TINT.pink} label="Agenda" value={device?.agenda_on_screen ? "Oui" : "Non"} onPress={() => router.push("/reglages/agenda")} />
        <Row icon="mail" tint={TINT.blue} label="Mails" value={device?.mail_on ? "Oui" : "Non"} onPress={() => router.push("/reglages/notifs")} />
        <Row icon="music" tint={TINT.pink} label="Musique" value={device?.music_band ? "Oui" : "Non"} onPress={() => router.push("/reglages/notifs")} />
        <Row icon="image" tint={TINT.teal} label="Photo et dessin" onPress={() => router.push("/reglages/envoyer?tab=photo")} />
      </Group>
      <Group title="Utilisé pour calculer">
        <Row icon="map-pin" tint={TINT.red} label="Vos lieux" value="Marche, météo" chevron={false} />
        <Row icon="locate" tint={TINT.blue} label="Votre position" value="Sur demande" chevron={false} />
        <Row icon="bug" tint={TINT.gray} label="Rapports de plantage" value="30 jours" chevron={false} />
      </Group>
    </SubPage>
  );
}
