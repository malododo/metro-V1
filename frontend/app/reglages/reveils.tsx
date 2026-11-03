// Réglages › Réveils : jusqu'à 4 réveils, chacun avec ses jours, sa répétition et son avance si le trafic est perturbé.
import { useState } from "react";

import { DEFAULT_ALARM, newAlarm } from "@/src/api";
import { AlarmSheet } from "@/src/components/AlarmSheet";
import { AlarmsCard } from "@/src/components/DashboardCards";
import { Group, SubPage } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

export default function AlarmSettings() {
  const m = useMetro();
  const [edit, setEdit] = useState<number | null>(null); // indice ouvert (= longueur : nouveau réveil)
  const list = m.alarms;
  const current = edit == null ? DEFAULT_ALARM : (list[edit] ?? newAlarm(list));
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
