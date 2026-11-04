// Réglages › Notifications : trafic du matin, rappels de l'agenda, anniversaires. Tout est calculé sur ce téléphone.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking } from "react-native";

import { morningWindow } from "@/src/background";
import { scheduleBirthdays } from "@/src/birthdays";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { askNotifications, notificationsAllowed, notifyNow } from "@/src/notify";
import { useMetro } from "@/src/useMetro";
import { useAgenda, useNotifPrefs } from "@/src/usePhone";

const hhmm = (m: number) => `${Math.floor(((m % 1440) + 1440) % 1440 / 60)}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;

export default function NotificationSettings() {
  const router = useRouter();
  const m = useMetro();
  const { prefs, set } = useNotifPrefs();
  const agenda = useAgenda();
  const [allowed, setAllowed] = useState(true);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    notificationsAllowed().then(setAllowed);
  }, []);
  const turnOn = async () => setAllowed(await askNotifications());

  const [a, b] = morningWindow(m.device ?? null);
  const lead = prefs?.agenda_lead ?? 60;

  return (
    <SubPage title="Notifications" testID="settings-notifications">
      {!allowed ? (
        <Group footer="Les notifications de Quai d’heure sont coupées sur ce téléphone.">
          <Row testID="notif-allow" icon="bell-off" tint={TINT.red} label="Autoriser les notifications" onPress={async () => { await turnOn(); if (!(await notificationsAllowed())) Linking.openSettings(); }} />
        </Group>
      ) : null}

      <Group
        title="Trafic du matin"
        footer={`Si une de vos lignes est perturbée entre ${hhmm(a)} et ${hhmm(b)} (une heure avant votre premier réveil, jusqu’à 1 h 30 après). Android choisit le moment exact : au mieux toutes les 15 minutes.`}
      >
        <ToggleRow icon="triangle-alert" tint={TINT.orange} label="Alerte trafic" value={!!prefs?.traffic} onChange={async (x) => { await set({ traffic: x }); if (x) turnOn(); }} testID="notif-traffic" />
        {prefs?.traffic ? <ToggleRow icon="calendar-range" tint={TINT.purple} label="Aussi le week-end" value={!!prefs?.traffic_weekend} onChange={(x) => set({ traffic_weekend: x })} testID="notif-traffic-weekend" /> : null}
      </Group>

      <Group title="La veille et le soir" footer="La veille vers 19 h : les grèves et travaux prévus demain sur vos lignes (le vendredi : tout le week-end). Dernier métro : quand l’appli voit, le soir, que vous n’êtes pas chez vous (horaires habituels, à quelques minutes près).">
        <ToggleRow icon="calendar-x" tint={TINT.orange} label="Grèves et travaux" sub="Ceux de demain, la veille vers 19 h" value={prefs?.traffic_eve ?? true} onChange={async (x) => { await set({ traffic_eve: x }); if (x) turnOn(); }} testID="notif-traffic-eve" />
        <ToggleRow icon="moon-star" tint={TINT.indigo} label="Dernier métro" sub="30 min avant, si vous êtes sorti" value={!!prefs?.last_metro} onChange={async (x) => { await set({ last_metro: x }); if (x) turnOn(); }} testID="notif-last-metro" />
      </Group>

      <Group title="Agenda et anniversaires">
        <Row
          testID="notif-agenda"
          icon="calendar-days"
          tint={TINT.pink}
          label="Rappels de l’agenda"
          value={!agenda.data?.linked ? "Non relié" : lead ? `${lead / 60} h avant` : "Aucun"}
          onPress={() => router.push("/reglages/agenda")}
        />
        <ToggleRow
          icon="cake"
          tint={TINT.purple}
          label="Anniversaires"
          sub="Le matin à 9 h"
          value={prefs?.birthdays ?? true}
          onChange={async (x) => {
            await set({ birthdays: x });
            if (x) turnOn();
            scheduleBirthdays(m.device?.birthdays ?? []).catch(() => undefined);
          }}
          testID="notif-birthdays"
        />
      </Group>

      <Group title="Essai">
        <Row icon="send" tint={TINT.blue}
          testID="notif-test"
          label={sent ? "Envoyée" : "Envoyer une notification d’essai"}
          chevron={false}
          onPress={async () => {
            await turnOn();
            await notifyNow("Quai d’heure", "Les notifications fonctionnent sur ce téléphone.", "traffic");
            setSent(true);
          }}
        />
      </Group>
    </SubPage>
  );
}
