// Réglages de l'écran (depuis l'accueil) : tout ce que fait l'objet — ce qu'il affiche, la journée, réveils et son,
// et l'objet lui-même (connexion, batterie, famille, code). Les réglages de l'appli sont derrière la roue crantée.
import { useRouter } from "expo-router";
import { Text } from "react-native";

import { CLOCK_STYLES } from "@/src/api";
import { daysUntil, sortByNext, whenLabel } from "@/src/birthdays";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const FONT_LABEL: Record<string, string> = {
  helvetica: "Helvetica", moderne: "Moderne", classique: "Classique", machine: "Tableau", lucida: "Lucida",
  journal: "Journal", elegante: "Élégante", dactylo: "Machine à écrire", pixel: "Pixel",
};
const RING: Record<string, string> = {
  bips: "Bips", carillon: "Carillon", oiseaux: "Oiseaux", montee: "Montée", quai: "Quai", pulsation: "Pulsation",
  elise: "Lettre à Élise", joie: "Ode à la joie", aube: "Au matin", valse: "Gran Vals",
};
const PHOTO_WHEN: Record<string, string> = { night: "La nuit", weekend: "Le week-end", always: "Toujours", off: "Non" };

function ago(iso: string | null | undefined) {
  if (!iso) return "jamais connecté";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "à l’instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
}

export default function ScreenSettings() {
  const s = useStyles();
  const router = useRouter();
  const m = useMetro();
  const { device, profile, v } = m;
  const d = v?.device;
  const go = (path: string) => router.push(`${path}?from=ecran` as any);

  const transportValue = m.custom ? "Sur mesure" : `${m.count} transport${m.count > 1 ? "s" : ""}`;
  const clockValue = CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? "";
  const scheduleValue = m.schedule.enabled ? `${m.schedule.start}–${m.schedule.end}` : "Non";
  const on = m.alarms.filter((a) => a.enabled);
  const alarmValue = on.length === 0 ? "Aucun" : on.length === 1 ? on[0].time : `${on.length} actifs`;
  const pausedLeft = v?.pause_minutes_left ?? null;
  const sleepValue = v?.away ? "En voyage" : pausedLeft != null ? `Pause ${pausedLeft} min` : profile?.toggles.screen === false ? "Écran éteint" : "Non";
  const nextBday = sortByNext(device?.birthdays ?? [])[0];
  const msg = v?.message ?? device?.message;
  const newer = device?.firmware_latest != null && (device.firmware_version ?? 0) < device.firmware_latest && !device.firmware_update;
  const level = d?.paired ? d.battery_level : null;

  return (
    <SubPage title="Écran" back="Accueil" testID="screen-settings">
      <Text style={s.lead}>Tout ce que fait l’objet : ce qu’il affiche, votre journée, ses réveils et lui-même.</Text>
      <Group title="Ce qu’il affiche">
        <Row testID="row-transport" icon="train-front" tint={TINT.blue} label="Transport" value={transportValue} onPress={() => go("/reglages/transport")} />
        <Row testID="row-clock" icon="clock" tint={TINT.orange} label="Horloge" value={clockValue} onPress={() => go("/reglages/horloge")} />
        <Row testID="row-schedule" icon="calendar-clock" tint={TINT.purple} label="Selon l’heure" value={scheduleValue} onPress={() => go("/reglages/planning")} />
        <Row testID="row-screen-look" icon="rectangle-horizontal" tint={TINT.gray} label="Affichage" value={FONT_LABEL[device?.screen_font ?? "helvetica"]} onPress={() => go("/reglages/ecran")} />
        <Row testID="row-photo" icon="image" tint={TINT.teal} label="Photo de la semaine" value={device?.photo_version ? PHOTO_WHEN[device.photo_when ?? "off"] : "Choisir"} onPress={() => go("/reglages/photo")} />
        <Row testID="row-sleep" icon="moon" tint={TINT.indigo} label="Veille" value={sleepValue} onPress={() => go("/reglages/veille")} />
      </Group>

      <Group title="Au quotidien">
        <Row testID="journey-settings-row" icon="map-pin" tint={TINT.teal} label="Trajets" value={profile?.station?.name ?? "À choisir"} onPress={() => go("/reglages/trajets")} />
        <Row testID="row-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" onPress={() => go("/reglages/agenda")} />
        <Row testID="row-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={nextBday ? `${nextBday.name} · ${whenLabel(daysUntil(nextBday)).toLowerCase()}` : "Ajouter"} onPress={() => go("/reglages/anniversaires")} />
        <Row testID="row-message" icon="message-square" tint={TINT.green} label="Messages" value={msg?.text ? msg.text : "Aucun"} onPress={() => go("/reglages/message")} />
        <Row testID="row-drawing" icon="pencil" tint={TINT.yellow} label="Dessin" value="Envoyer" onPress={() => go("/reglages/dessin")} />
        <Row testID="row-music" icon="music" tint={TINT.pink} label="Musique" value={device?.music_band ? "Oui" : "Non"} onPress={() => go("/reglages/musique")} />
      </Group>

      <Group title="Réveil et son">
        <Row testID="row-alarms" icon="alarm-clock" tint={TINT.red} label="Réveils" value={alarmValue} onPress={() => go("/reglages/reveils")} />
        <Row testID="row-sound" icon="volume-2" tint={TINT.orange} label="Son" value={RING[device?.sound?.ringtone ?? "bips"]} onPress={() => go("/reglages/son")} />
      </Group>

      <Group title="L’objet">
        <Row
          testID="device-status-card"
          icon={!d?.paired ? "monitor" : d?.wifi_ok === false || d?.online === false ? "wifi-off" : "monitor-check"}
          tint={d?.paired && d?.online !== false ? TINT.green : TINT.gray}
          label={!d?.paired ? "Pas encore relié" : d?.online === false ? "Hors ligne" : d?.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté"}
          sub={!d?.paired ? `Code ${device?.device_id ?? "—"} · programme, QR code` : `Mis à jour ${ago(d?.last_seen)} · code, mise à jour, bouton`}
          badge={newer ? 1 : undefined}
          onPress={() => go("/reglages/objet")}
        />
        <Row testID="row-battery" icon={level != null && level < 20 ? "battery-low" : "battery-medium"} tint={level != null && level < 20 ? TINT.red : TINT.green} label="Batterie" value={level != null ? `${level} %` : undefined} onPress={() => go("/reglages/batterie")} />
        <Row testID="row-family" icon="users" tint={TINT.purple} label="Famille et partage" value={device?.members?.length || device?.shares?.length ? `${(device?.members?.length ?? 0) + (device?.shares?.length ?? 0)}` : "Partager"} onPress={() => go("/reglages/partage")} />
        <Row testID="row-pin" icon="lock" tint={TINT.gray} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => go("/reglages/code")} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted },
}));
