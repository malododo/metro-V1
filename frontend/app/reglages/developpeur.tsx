// V13 : Réglages › Développeur — réservé aux testeurs de la bêta (le Labo, lui, est pour tout le monde). On y trouve la
// bêta (programme, testeurs pour l'organisateur), l'état du serveur, et les outils de la carte : banc d'essai de la
// fluidité, réglage de l'élan, et les essais du moteur de carte (moteur OpenGL, fond OptiGo, carte allégée…).
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Platform } from "react-native";

import { setMapBackend } from "@/modules/app-icon";
import { fetchBeta } from "@/src/beta";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { t } from "@/src/i18n";
import { internalOnly } from "@/src/internal";
import { LABO_FEATURES, type LaboId, useLabo } from "@/src/labo";

export default internalOnly(Developpeur);

function Developpeur() {
  const beta = useQuery({ queryKey: ["beta-state", "dev"], queryFn: fetchBeta, staleTime: 60_000, retry: false });
  const [flags, setLabo] = useLabo();
  const native = Platform.OS !== "web";
  const toggle = (id: LaboId, v: boolean) => {
    setLabo(id, v);
    if (id === "map_opengl") {
      setMapBackend(v ? "opengl" : "vulkan");
      iosAlert(t("Moteur de la carte"), t("Fermez complètement l’appli puis rouvrez-la : la carte sera dessinée par le nouveau moteur."));
    }
  };
  const admin = !!beta.data?.admin;
  return (
    <SubPage title="Développeur" testID="settings-developpeur">
      <Group title="Bêta">
        <Row testID="dev-beta" icon="flask-conical" tint={TINT.purple} label="Programme bêta" onPress={() => router.push("/reglages/beta" as any)} />
        {admin || beta.data?.claimable ? (
          <Row testID="dev-testeurs" icon="users" tint={TINT.indigo} label="Mes testeurs" value={admin ? `${beta.data?.testers?.length ?? 0}` : undefined} onPress={() => router.push("/reglages/beta-testeurs" as any)} />
        ) : null}
      </Group>

      <Group title="Serveur">
        <Row testID="dev-serveur" icon="server" tint={TINT.gray} label="État du serveur" onPress={() => router.push("/reglages/labo-serveur" as any)} />
        <Row testID="dev-mesures" icon="activity" tint={TINT.orange} label="Mesures et erreurs" onPress={() => router.push("/reglages/mesures" as any)} />
      </Group>

      {native ? (
        <Group title="Carte">
          <Row testID="dev-banc-carte" icon="gauge" tint={TINT.pink} label="Mesurer la fluidité de la carte" onPress={() => router.push("/reglages/banc-carte" as any)} />
          <Row testID="dev-elan" icon="move-right" tint={TINT.blue} label="Réglage de l’élan" onPress={() => router.push("/reglages/elan" as any)} />
        </Group>
      ) : null}

      <Group title="Essais de la carte" footer="Ces réglages restent sur ce téléphone. Le moteur OpenGL prend effet au prochain lancement de l’appli.">
        {LABO_FEATURES.filter((f) => f.dev).map((f) => (
          <SwitchRow key={f.id} testID={`dev-${f.id}`} icon={f.icon} tint={f.tint} label={f.title} sub={f.text} value={flags[f.id] === true} onChange={(v) => toggle(f.id, v)} />
        ))}
      </Group>
    </SubPage>
  );
}
