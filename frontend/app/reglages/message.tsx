// Réglages › Message : un mot affiché sur l'objet pendant 1, 3 ou 8 heures.
import { MessageCard } from "@/src/components/DashboardCards";
import { Group, SubPage } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

export default function MessageSettings() {
  const m = useMetro();
  return (
    <SubPage title="Message" testID="settings-message">
      <Group footer="Le message s’affiche discrètement sur l’objet, puis disparaît tout seul.">
        <MessageCard message={m.v?.message ?? m.device?.message} onSend={m.sendMessage} onClear={m.clearMessage} />
      </Group>
    </SubPage>
  );
}
