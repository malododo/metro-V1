// Réglages › Agenda (V10) : une seule page pour ce qui se passe dans la journée — l'agenda du téléphone, les
// anniversaires (la liste a sa page) et la liste Google Tasks. Autrefois trois pages : Agenda, Anniversaires, Tâches.
import { useRouter } from "expo-router";

import { daysUntil, sortByNext, whenLabel } from "@/src/birthdays";
import { useDevice } from "@/src/api";
import { Group, Row, Section, SubPage, TINT } from "@/src/components/IosList";
import AgendaPart from "@/src/sections/agenda";
import TasksPart from "@/src/sections/taches";

export default function Agenda() {
  const router = useRouter();
  const { data: device } = useDevice();
  const list = device?.birthdays ?? [];
  const next = sortByNext(list)[0];
  return (
    <SubPage title="Agenda" testID="settings-agenda-page" lead="Vos rendez-vous, les anniversaires et votre liste de tâches.">
      <Section title="">
        <AgendaPart />
      </Section>
      <Group title="Anniversaires" footer="Le jour venu, l’écran le souhaite pour vous.">
        <Row
          testID="agenda-birthdays"
          icon="cake"
          tint={TINT.purple}
          label="Anniversaires"
          value={next ? `${next.name} · ${whenLabel(daysUntil(next)).toLowerCase()}` : "Ajouter"}
          onPress={() => router.push("/reglages/anniversaires")}
        />
      </Group>
      <Section title="Tâches">
        <TasksPart />
      </Section>
    </SubPage>
  );
}
