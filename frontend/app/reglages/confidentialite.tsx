// Réglages › Confidentialité : ce qui quitte le téléphone, pourquoi, combien de temps — et où le couper.
import { useRouter } from "expo-router";

import { useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";

export default function Privacy() {
  const s = useStyles();
  const router = useRouter();
  const { data: device } = useDevice();
  return (
    <SubPage title="Confidentialité" testID="privacy" lead="L’objet affiche ce que vous lui envoyez, rien de plus. Voici ce qui passe par le serveur de Quai d’heure, et où le couper.">
      <Group title="Envoyé à l’écran" footer="Chaque ligne s’arrête d’un toucher ; ce qui a été envoyé disparaît alors du serveur.">
        <Row icon="calendar-days" tint={TINT.pink} label="Agenda" sub="Titre et heure des rendez-vous à venir" value={device?.agenda_on_screen ? "Oui" : "Non"} onPress={() => router.push("/reglages/agenda")} />
        <Row icon="message-circle" tint={TINT.green} label="Messages" sub="Qui écrit et le dernier message (si vous le voulez) ; deux jours au plus" value={device?.messages_on ? "Oui" : "Non"} onPress={() => router.push("/reglages/messages")} />
        <Row icon="mail" tint={TINT.blue} label="Mails" sub="Expéditeur et objet des non lus, jamais le texte ; trois jours au plus" value={device?.mail_on ? "Oui" : "Non"} onPress={() => router.push("/reglages/mails")} />
        <Row icon="music" tint={TINT.pink} label="Musique" sub="Titre et artiste du morceau en cours" value={device?.music_band ? "Oui" : "Non"} onPress={() => router.push("/reglages/musique")} />
        <Row icon="image" tint={TINT.teal} label="Photo et dessin" sub="L’image envoyée, en noir et blanc, jusqu’à ce que vous la retiriez" onPress={() => router.push("/reglages/photo")} />
      </Group>
      <Group title="Pour calculer" footer="Les horaires viennent d’Île-de-France Mobilités et des réseaux en données ouvertes ; la météo d’Open-Meteo. Ils ne reçoivent que des stations et des positions de lieux, jamais votre identité.">
        <Row icon="map-pin" tint={TINT.red} label="Vos lieux" sub="Leur position, pour la marche et la météo" chevron={false} />
        <Row icon="locate" tint={TINT.blue} label="Votre position" sub="Seulement quand vous touchez « Ma position » ou « Près de moi »" chevron={false} />
      </Group>
      {/* V10 : envoyés au lancement suivant pour corriger les bugs (src/crash.ts) */}
      <Group>
        <Row icon="bug" tint={TINT.gray} label="Rapports de plantage" sub="Le message d’erreur et la page, sans rien de personnel ; 30 jours" chevron={false} />
      </Group>
      <Group title="Protéger l’objet">
        <Row icon="lock" tint={TINT.gray} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => router.push("/reglages/code")} />
        <Row icon="users" tint={TINT.purple} label="Famille et partage" onPress={() => router.push("/reglages/partage")} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
}));
