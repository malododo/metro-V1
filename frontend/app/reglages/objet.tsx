// Accueil › Objet : l'état de l'écran (connexion, batterie), son code, son programme et ses mises à jour par le Wi‑Fi,
// le QR code d'appairage et ce que fait son bouton.
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Text, View } from "react-native";

import { BACKEND } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const BUTTON = [
  { gesture: "Un appui", what: "Transport ⇄ Horloge" },
  { gesture: "Appui long", what: "Cadran suivant" },
  { gesture: "Deux appuis", what: "Changer de trajet" },
  { gesture: "Trois appuis", what: "QR code d’appairage" },
  { gesture: "Appui de 4 s", what: "Tout recharger" },
  { gesture: "Réveil : un appui", what: "Répéter" },
  { gesture: "Réveil : appui long", what: "Arrêter" },
];

function ago(iso: string | null | undefined) {
  if (!iso) return "Jamais connecté";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "À l’instant";
  if (m < 60) return `Il y a ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `Il y a ${h} h` : `Il y a ${Math.floor(h / 24)} j`;
}

export default function DeviceSettings() {
  const s = useStyles();
  const router = useRouter();
  const m = useMetro();
  const d = m.device;
  const vd = m.v?.device;
  const [qrSent, setQrSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const code = d?.device_id ?? "——————";
  const cur = d?.firmware_version ?? null;
  const latest = d?.firmware_latest ?? null;
  const newer = latest != null && (cur == null || cur < latest);
  const pending = !!d?.firmware_update && newer;
  const status = !vd?.paired ? "Pas encore relié" : vd.online === false ? "Hors ligne" : vd.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté";

  return (
    <SubPage title="Objet" testID="settings-device">
      <Group title="État" footer={!vd?.paired ? "Téléversez le programme dans l’objet, puis rejoignez le Wi‑Fi « Quai-dheure » avec votre téléphone pour le connecter." : undefined}>
        <Row icon={vd?.paired && vd.online !== false ? "wifi" : "wifi-off"} tint={vd?.paired && vd.online !== false ? TINT.green : TINT.gray} label={status} value={ago(vd?.last_seen ?? d?.last_seen)} />
        <Row testID="row-battery" icon="battery-medium" tint={TINT.green} label="Batterie" value={d?.battery_level != null ? `${d.battery_level} %` : undefined} onPress={() => router.push("/reglages/batterie")} />
      </Group>

      <Group title="Appairage" footer="Le QR code reste 3 minutes sur l’écran. Un proche le scanne dans l’appli pour régler l’objet avec vous.">
        <Row
          testID="copy-pairing-code-button"
          icon="key-round"
          tint={TINT.blue}
          label="Code d’appairage"
          value={copied ? "Copié" : code}
          chevron={false}
          onPress={async () => {
            await Clipboard.setStringAsync(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        />
        <Row
          testID="show-qr"
          icon="qr-code"
          tint={TINT.purple}
          label="Afficher le QR code sur l’objet"
          value={qrSent ? "Envoyé" : undefined}
          chevron={false}
          onPress={() => {
            m.patchDevice({}, { show_qr: true });
            setQrSent(true);
            setTimeout(() => setQrSent(false), 180000);
          }}
        />
      </Group>

      <Group
        title="Programme"
        footer={
          latest == null
            ? "Le premier téléversement se fait par câble (Partition Scheme : « Minimal SPIFFS »). Les suivants arrivent par le Wi‑Fi."
            : pending
              ? "L’objet se met à jour à sa prochaine connexion, puis redémarre tout seul."
              : newer
                ? `Votre objet a la version ${cur ?? "d’origine"}. La mise à jour passe par le Wi‑Fi : rien à brancher.`
                : `Version ${cur}. À jour.`
        }
      >
        <Row
          testID="firmware-update"
          icon="download"
          tint={newer ? TINT.red : TINT.gray}
          label={newer && !pending ? "Mettre à jour l’objet" : "Mise à jour"}
          badge={newer && !pending ? 1 : undefined}
          value={latest == null ? "—" : pending ? "Demandée" : newer ? `Version ${latest}` : "À jour"}
          chevron={false}
          onPress={newer && !pending ? () => m.patchDevice({ firmware_update: true }, { firmware_update: true }) : undefined}
        />
        {pending ? <Row testID="firmware-cancel" label="Annuler la mise à jour" chevron={false} onPress={() => m.patchDevice({ firmware_update: false }, { firmware_update: false })} /> : null}
        <Row
          testID="download-esp32-sketch-button"
          icon="cpu"
          tint={TINT.gray}
          label="Programme à téléverser"
          sub="Code et adresse déjà remplis"
          onPress={() => WebBrowser.openBrowserAsync(`${BACKEND}/api/esp32/sketch/${code}`)}
        />
      </Group>

      <Group title="Le bouton de l’objet">
        {BUTTON.map((b) => (
          <View key={b.gesture} style={s.row}>
            <Text style={s.gesture}>{b.gesture}</Text>
            <Text style={s.what}>{b.what}</Text>
          </View>
        ))}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 46, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  gesture: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  what: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, flexShrink: 1, textAlign: "right" },
}));
