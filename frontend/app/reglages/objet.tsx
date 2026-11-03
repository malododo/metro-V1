// Réglages › Objet : la mise à jour du programme par le Wi-Fi, le QR code d'appairage et ce que fait le bouton.
import { useState } from "react";
import { Text, View } from "react-native";

import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const BUTTON = [
  { gesture: "Un appui", what: "Transport ⇄ Horloge" },
  { gesture: "Appui long", what: "Cadran suivant" },
  { gesture: "Deux appuis", what: "Domicile ⇄ Travail" },
  { gesture: "Trois appuis", what: "QR code d’appairage" },
  { gesture: "Appui de 4 s", what: "Tout recharger" },
  { gesture: "Réveil qui sonne : un appui", what: "Répéter" },
  { gesture: "Réveil qui sonne : appui long", what: "Arrêter" },
];

export default function DeviceSettings() {
  const s = useStyles();
  const m = useMetro();
  const d = m.device;
  const [qrSent, setQrSent] = useState(false);
  const cur = d?.firmware_version ?? null;
  const latest = d?.firmware_latest ?? null;
  const newer = latest != null && (cur == null || cur < latest);
  const pending = !!d?.firmware_update && newer;

  const updateValue = latest == null ? "Indisponible" : pending ? "Demandée" : newer ? `Version ${latest}` : "À jour";
  const updateFooter =
    latest == null
      ? "GitHub n’a pas encore compilé de programme pour la mise à jour par le Wi‑Fi."
      : pending
        ? "L’objet se met à jour à sa prochaine connexion (moins d’une minute en mode Transport), puis redémarre tout seul."
        : newer
          ? `Votre objet a la version ${cur ?? "d’origine"}. La mise à jour passe par le Wi‑Fi : rien à brancher.`
          : `Version ${cur}. Le programme se met à jour par le Wi‑Fi, sans câble.`;

  return (
    <SubPage title="Objet" back="Réglages" testID="settings-device">
      <Group title="Programme" footer={updateFooter}>
        <Row
          testID="firmware-update"
          icon="download"
          tint={newer ? TINT.blue : TINT.gray}
          label={newer && !pending ? "Mettre à jour l’objet" : "Mise à jour"}
          value={updateValue}
          chevron={false}
          onPress={newer && !pending ? () => m.patchDevice({ firmware_update: true }, { firmware_update: true }) : undefined}
        />
        {pending ? <Row testID="firmware-cancel" label="Annuler" chevron={false} onPress={() => m.patchDevice({ firmware_update: false }, { firmware_update: false })} /> : null}
      </Group>

      <Group title="Appairage" footer="Le QR code reste 3 minutes sur l’écran. Un proche le scanne dans Réglages › Famille pour régler l’objet avec vous.">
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
