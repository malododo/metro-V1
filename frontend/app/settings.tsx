// Réglages : l'objet, l'appli, la bascule Domicile / Travail, les trajets et le partage. Tout en listes, façon iPhone.
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";

import { BACKEND, ProfileKey, updateDevice, useDevice, useMyDevices } from "@/src/api";
import { CheckRow, Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { startDraft } from "@/src/draft";
import { setThemePreference, ThemePreference, useThemePreference } from "@/src/theme";

const THEMES: { v: ThemePreference; label: string }[] = [
  { v: "auto", label: "Automatique" },
  { v: "light", label: "Clair" },
  { v: "dark", label: "Sombre" },
];

export default function Settings() {
  const router = useRouter();
  const { data: device } = useDevice();
  const pref = useThemePreference();
  const [copied, setCopied] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const code = device?.device_id ?? "——————";
  const members = device?.members ?? [];
  const { data: screens = [] } = useMyDevices();
  const newer = device?.firmware_latest != null && (device.firmware_version == null || device.firmware_version < device.firmware_latest);

  const copy = async () => {
    await Clipboard.setStringAsync(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const edit = (k: ProfileKey) => {
    startDraft(k, device?.profiles[k]);
    router.push(`/setup/address?profile=${k}`);
  };

  return (
    <SubPage title="Réglages" testID="settings-screen">
      <Group title="Objet" footer="Au premier démarrage, rejoignez le Wi‑Fi « Quai-dheure » avec votre téléphone pour connecter l’écran.">
        <Row testID="copy-pairing-code-button" icon="key-round" tint={TINT.blue} label="Code d’appairage" value={copied ? "Copié" : code} onPress={copy} chevron={false} />
        <Row
          testID="download-esp32-sketch-button"
          icon="cpu"
          tint={TINT.gray}
          label="Programme de l’objet"
          sub="Prêt à téléverser, code et adresse déjà remplis"
          onPress={() => WebBrowser.openBrowserAsync(`${BACKEND}/api/esp32/sketch/${code}`)}
        />
        <Row
          testID="row-device"
          icon="monitor-cog"
          tint={newer ? TINT.red : TINT.gray}
          label="Mise à jour, QR code, bouton"
          badge={newer ? 1 : undefined}
          onPress={() => router.push("/reglages/objet")}
        />
      </Group>

      <Group>
        <Row testID="row-screens" icon="monitor-smartphone" tint={TINT.blue} label="Mes écrans" value={screens.length > 1 ? `${screens.length}` : undefined} onPress={() => router.push("/reglages/objets")} />
        <Row testID="row-pin" icon="lock" tint={TINT.green} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => router.push("/reglages/code")} />
        <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" onPress={() => router.push("/reglages/notifications")} />
      </Group>

      <Group title="Apparence de l’appli">
        {THEMES.map((t) => (
          <CheckRow key={t.v} testID={`theme-${t.v}`} label={t.label} selected={pref === t.v} onPress={() => setThemePreference(t.v)} />
        ))}
      </Group>

      <Group title="Domicile et travail" footer="En semaine (hors jours fériés), l’écran montre le trajet Travail sur cette plage.">
        <ToggleRow
          icon="arrow-left-right"
          tint={TINT.teal}
          label="Bascule automatique"
          value={!!device?.auto_switch}
          onChange={(v) => updateDevice({ auto_switch: v }).catch(() => undefined)}
          testID="auto-switch-toggle"
        />
        <Row testID="auto-switch-hours-row" label="Horaires Travail" value={`${device?.work_start ?? "17:00"} – ${device?.work_end ?? "20:00"}`} onPress={() => setSwitchOpen(true)} />
      </Group>

      <Group title="Trajets">
        {(["home", "work"] as ProfileKey[]).map((k) => {
          const p = device?.profiles[k];
          return (
            <Row
              key={k}
              testID={`edit-journey-${k}`}
              icon={k === "home" ? "house" : "briefcase"}
              tint={k === "home" ? TINT.green : TINT.orange}
              label={k === "home" ? "Domicile" : "Travail"}
              sub={p?.station ? `${p.station.name} · ${p.address?.label ?? ""}` : "Non configuré"}
              onPress={() => edit(k)}
            />
          );
        })}
        <Row testID="row-walk-measure" icon="footprints" tint={TINT.teal} label="Mesurer mon temps de marche" onPress={() => router.push("/reglages/marche")} />
      </Group>

      <Group>
        <Row
          testID="row-family"
          icon="users"
          tint={TINT.purple}
          label="Partager avec la famille"
          value={members.length ? `${members.length}` : undefined}
          onPress={() => router.push("/reglages/partage")}
        />
      </Group>

      <QuietHoursSheet
        visible={switchOpen}
        title="Horaires Travail"
        description="Les jours de semaine (hors jours fériés), l’écran montre le trajet Travail sur cette plage, puis revient à Domicile."
        start={device?.work_start ?? "17:00"}
        end={device?.work_end ?? "20:00"}
        onClose={() => setSwitchOpen(false)}
        onSave={(a, b) => {
          setSwitchOpen(false);
          updateDevice({ work_start: a, work_end: b }).catch(() => undefined);
        }}
      />
    </SubPage>
  );
}
