// Réglages › Hors ligne (V13, point 7) : toute l'appli sans réseau. La carte gardée sur le téléphone (zone, Wi-Fi
// seulement, place prise, supprimer), puis le reste de l'appli : ce qui est gardé (accueil, Mon écran, horaires prévus,
// stations, itinéraires déjà cherchés) et les réglages qui attendent le retour du réseau pour partir vers l'objet.
import React, { useEffect, useState } from "react";

import { flushWrites, probeNet, usePendingWrites } from "@/src/api";
import { Group, Row, Section, SubPage, TINT } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { useNetDown } from "@/src/netState";
import { clearOfflineCache, offlineCacheBytes } from "@/src/offlineCache";
import MapPart from "@/src/sections/carte";

const size = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1).replace(".", ",")} Mo`);

export default function HorsLigne() {
  const down = useNetDown();
  const pending = usePendingWrites();
  const [bytes, setBytes] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    offlineCacheBytes().then(setBytes);
    probeNet();
    const id = setInterval(probeNet, 20000); // la page reste juste si le réseau part (ou revient) pendant qu'elle est ouverte
    return () => clearInterval(id);
  }, []);
  return (
    <SubPage title="Hors ligne" testID="settings-offline">
      <Section title="">
        <MapPart />
      </Section>
      <Group title="Toute l’appli" footer="L’accueil, Mon écran, les horaires prévus et les itinéraires déjà cherchés s’ouvrent sans réseau. Ce qui doit partir vers l’écran attend le retour du réseau.">
        <Row testID="offline-state" icon={down ? "wifi-off" : "wifi"} tint={down ? TINT.orange : TINT.green} label="Réseau" value={t(down ? "Hors ligne" : "Connecté")} chevron={false} />
        <Row
          testID="offline-pending"
          icon="send"
          tint={TINT.blue}
          label="En attente d’envoi"
          value={sending ? t("Envoi…") : pending ? `${pending}` : t("Rien")}
          chevron={false}
          onPress={
            pending && !sending
              ? () => {
                  setSending(true);
                  flushWrites()
                    .catch(() => false)
                    .finally(() => setSending(false));
                }
              : undefined
          }
        />
        <Row testID="offline-app-size" icon="hard-drive" tint={TINT.gray} label="Données gardées" value={bytes == null ? "…" : size(bytes)} chevron={false} />
      </Group>
      <Group>
        <Row
          testID="offline-app-clear"
          label="Supprimer les données gardées"
          danger
          chevron={false}
          onPress={() => clearOfflineCache().then(() => setBytes(0))}
        />
      </Group>
    </SubPage>
  );
}
