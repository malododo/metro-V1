// Réglages › Écran selon l'heure : Transport pendant une plage horaire, Horloge le reste du temps.
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { CLOCK_STYLES, DAY_LETTERS } from "@/src/api";
import { Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function PlanningSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const sc = m.schedule;
  const clock = CLOCK_STYLES.find((x) => x.style === m.clockStyle)?.label.toLowerCase() ?? "horloge";
  const next = sc.next_switch ? new Date(sc.next_switch) : null;
  const toggleDay = (d: number) => m.setSchedule({ ...sc, days: sc.days.includes(d) ? sc.days.filter((x) => x !== d) : [...sc.days, d].sort() });
  const footer = !sc.enabled
    ? "L’objet passe tout seul de Transport à Horloge, sans toucher au bouton."
    : sc.override
      ? "Vous avez changé d’écran à la main : le planning reprend au prochain changement."
      : next
        ? `Transport de ${sc.start} à ${sc.end}, horloge ${clock} le reste du temps. Prochain changement à ${next.getHours()}:${String(next.getMinutes()).padStart(2, "0")}.`
        : undefined;

  return (
    <SubPage title="Écran selon l’heure" testID="settings-planning">
      <Group title="Planning" footer={footer}>
        <ToggleRow icon="calendar-clock" tint={TINT.teal} label="Changer d’écran tout seul" value={sc.enabled} onChange={(v) => m.setSchedule({ ...sc, enabled: v })} testID="schedule-toggle" />
        {sc.enabled ? <Row testID="schedule-hours-row" icon="train-front" tint={TINT.blue} label="Transport de" value={`${sc.start} – ${sc.end}`} onPress={() => setOpen(true)} /> : null}
        {sc.enabled ? (
          <View style={s.days}>
            {DAY_LETTERS.map((l, d) => {
              const on = sc.days.includes(d);
              return (
                <Pressable key={d} testID={`schedule-day-${d}`} onPress={() => toggleDay(d)} style={[s.day, { backgroundColor: on ? colors.brandPrimary : g.page }]}>
                  <Text style={[s.dayText, on && { color: colors.onBrand }]}>{l}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Group>
      <QuietHoursSheet
        visible={open}
        title="Plage Transport"
        description="Pendant cette plage, l’objet affiche les transports. Le reste du temps, il affiche votre horloge."
        start={sc.start}
        end={sc.end}
        onClose={() => setOpen(false)}
        onSave={(a, b) => {
          setOpen(false);
          m.setSchedule({ ...sc, start: a, end: b });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  days: { flexDirection: "row", gap: 6, padding: 12 },
  day: { flex: 1, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
}));
