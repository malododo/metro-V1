// Réglages › Réveils : jusqu'à 4 réveils, chacun avec ses jours, sa répétition et son avance si le trafic est perturbé.
import { useEffect, useState } from "react";

import { nextPhoneAlarm } from "@/modules/app-icon";
import { DEFAULT_ALARM, newAlarm } from "@/src/api";
import { AlarmSheet } from "@/src/components/AlarmSheet";
import { AlarmsCard } from "@/src/components/DashboardCards";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { followAvailable, followingPhone, phoneAlarmFor, setFollowingPhone } from "@/src/phoneAlarm";
import { useMetro } from "@/src/useMetro";

export default function AlarmSettings() {
  const m = useMetro();
  const [edit, setEdit] = useState<number | null>(null); // indice ouvert (= longueur : nouveau réveil)
  const list = m.alarms;
  const current = edit == null ? DEFAULT_ALARM : (list[edit] ?? newAlarm(list));
  const [follow, setFollow] = useState(false);
  const [phoneNext, setPhoneNext] = useState<number | null>(null);
  useEffect(() => {
    followingPhone().then(setFollow);
    setPhoneNext(nextPhoneAlarm());
  }, []);
  const nextLabel = phoneNext
    ? new Date(phoneNext).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" })
    : "Aucun réveil réglé";
  const applyPhone = () => {
    const at = nextPhoneAlarm();
    setPhoneNext(at);
    const next = phoneAlarmFor(list, at);
    if (next) m.saveAlarms(next);
  };
  return (
    <SubPage title="Réveils" testID="settings-alarms">
      <Group title="Sur l’objet" footer="Le réveil est enregistré dans l’objet : il sonne même sans Wi‑Fi. Sur l’objet : appui court = répéter, appui long = arrêter.">
        <AlarmsCard
          alarms={list}
          live={m.v?.alarms}
          onToggle={(i, on) => m.saveAlarms(list.map((a, k) => (k === i ? { ...a, enabled: on } : a)))}
          onOpen={(i) => setEdit(i)}
          onAdd={() => setEdit(list.length)}
        />
      </Group>
      {followAvailable() ? (
        <Group
          title="Réveil du téléphone"
          footer="L’objet garde un réveil « Téléphone » à l’heure du prochain réveil de votre appli Horloge, remis à jour à chaque ouverture de l’appli. (Android ne laisse lire que le prochain réveil, pas toute la liste.) Dans l’autre sens : ouvrez un réveil ci-dessus, puis « Créer aussi sur le téléphone »."
        >
          <Row testID="alarm-phone-next" icon="smartphone" tint={TINT.gray} label="Prochain réveil du téléphone" value={nextLabel} chevron={false} />
          <ToggleRow
            testID="alarm-follow-phone"
            icon="link"
            tint={TINT.green}
            label="Suivre le réveil du téléphone"
            value={follow}
            onChange={(on) => {
              setFollow(on);
              setFollowingPhone(on);
              if (on) applyPhone();
            }}
          />
        </Group>
      ) : null}
      <AlarmSheet
        visible={edit != null}
        alarm={current}
        onClose={() => setEdit(null)}
        onSave={(a) => {
          const i = edit ?? 0;
          setEdit(null);
          const next = [...list];
          next[i] = a;
          m.saveAlarms(next);
        }}
        onDelete={edit != null && edit < list.length && list.length > 1 ? () => {
          const i = edit;
          setEdit(null);
          m.saveAlarms(list.filter((_, k) => k !== i));
        } : undefined}
      />
    </SubPage>
  );
}
