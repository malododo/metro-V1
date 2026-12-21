// Réglages de l'écran › Agenda (V10.5, version B) : l'anniversaire au premier plan (le prochain, puis les trois
// suivants), le prochain rendez-vous et les tâches dans deux petites cartes, ce que l'écran montre, et une ligne
// « Agendas et comptes ». L'agenda du téléphone est déjà synchronisé : la liste de la semaine n'est plus recopiée ici.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { HOME_PRESETS, useDevice, Widget } from "@/src/api";
import { ageAt, daysUntil, MONTHS_SHORT, nextOccurrence, sortByNext } from "@/src/birthdays";
import { Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { useGoogle, useGoogleTasks } from "@/src/googleTasks";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda } from "@/src/usePhone";

const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
const inDays = (n: number) => (n === 0 ? t("Aujourd’hui") : n === 1 ? t("Demain") : t(`Dans ${n} jours`));

export default function Agenda() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const { data: device } = useDevice();
  const { data: agenda } = useAgenda();
  const gl = useGoogle();

  // l'anniversaire d'abord : le prochain, et les trois suivants
  const list = sortByNext(device?.birthdays ?? []);
  const next = list[0];
  const after = list.slice(1, 4);
  const n = next ? daysUntil(next) : 0;
  const when = next ? nextOccurrence(next) : null;
  const age = next && when ? ageAt(next, when) : null;
  const dateText = when ? when.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }) : "";

  // le prochain rendez-vous (pas encore fini)
  const ev = agenda?.linked ? (agenda.events ?? []).find((e) => e.end > Date.now()) : undefined;
  const evDay = ev ? daysUntilDate(ev.start) : 0;

  // la liste de tâches de l'écran Maison (Google Tasks)
  const base: Widget[] = m.profile?.home_widgets ?? HOME_PRESETS[0].widgets();
  const gcase = base.find((w) => w.type === "todo" && w.settings?.source === "google");
  const tasks = useGoogleTasks(gcase?.settings?.list ?? null, !!gl.data?.linked);
  const nTasks = tasks.data?.tasks.length ?? 0;
  const birthdaysOn = (device?.birthday_display ?? "wake") !== "never";

  return (
    <SubPage title="Agenda" testID="settings-agenda-page">
      {/* l'anniversaire, en grand */}
      <View style={[s.bday, { backgroundColor: "#C94FB8" }]} testID="agenda-birthday">
        <View style={[s.bdayGlow, { backgroundColor: "#FF6FA3" }]} />
        {next ? (
          <>
            <Text style={s.bdayWhen}>{t(n === 0 ? "Aujourd’hui" : n === 1 ? "Demain" : `Dans ${n} jours`).toUpperCase()}</Text>
            <Text style={s.bdayName} numberOfLines={1}>{age ? t(`${next.name} a ${age} ans`) : next.name}</Text>
            <Text style={s.bdayDate}>{dateText}</Text>
            {after.length ? (
              <View style={s.after}>
                {after.map((b) => (
                  <View key={b.id} style={s.afterCell}>
                    <Text style={s.afterName} numberOfLines={1}>{b.name}</Text>
                    <Text style={s.afterDate}>{`${b.day} ${t(MONTHS_SHORT[b.month - 1])}`}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <>
            <Lucide name="cake" size={30} color={ink.white} />
            <Text style={[s.bdayName, { fontSize: fs.title, marginTop: 8 }]}>{t("Les anniversaires")}</Text>
            <Text style={s.bdayDate}>{t("Le jour venu, l’écran le souhaite pour vous.")}</Text>
          </>
        )}
        <View style={s.bdayBtns}>
          <PressableScale testID="agenda-birthdays" scaleTo={0.96} onPress={() => router.push("/reglages/anniversaires")} style={[s.bdayBtn, { flex: 2 }]}>
            <Text style={s.bdayBtnText}>{t(list.length ? "Tous les anniversaires" : "Ajouter un anniversaire")}</Text>
          </PressableScale>
          {list.length ? (
            <PressableScale testID="agenda-birthday-add" scaleTo={0.96} onPress={() => router.push("/reglages/anniversaires?add=1" as any)} style={s.bdayBtn}>
              <Lucide name="plus" size={18} color={ink.white} />
            </PressableScale>
          ) : null}
        </View>
      </View>

      {/* le prochain rendez-vous et les tâches */}
      <View style={s.minis}>
        <Pressable testID="agenda-next-event" onPress={() => router.push("/reglages/agendas" as any)} style={[s.mini, { backgroundColor: g.card }]}>
          <Lucide name="calendar-days" size={18} color={TINT.pink} />
          <Text style={s.miniTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{ev ? ev.title : t(agenda?.linked ? "Rien de prévu" : "Relier l’agenda")}</Text>
          <Text style={s.miniSub} numberOfLines={1}>{ev ? (ev.allDay ? `${inDays(evDay)} · ${t("Toute la journée")}` : `${inDays(evDay)} · ${hm(ev.start)}`) : t(agenda?.linked ? "Cette semaine" : "Vos rendez-vous")}</Text>
        </Pressable>
        <Pressable testID="agenda-tasks" onPress={() => router.push("/reglages/taches" as any)} style={[s.mini, { backgroundColor: g.card }]}>
          <Lucide name="list-checks" size={18} color={TINT.orange} />
          <Text style={s.miniTitle} numberOfLines={1}>{gl.data?.linked && gcase ? t(nTasks > 1 ? `${nTasks} tâches` : nTasks === 1 ? "1 tâche" : "Tout est fait") : t("Tâches")}</Text>
          <Text style={s.miniSub} numberOfLines={1}>{gl.data?.linked && gcase ? gcase.settings?.title ?? "" : t("Google Tasks")}</Text>
        </Pressable>
      </View>

      <Group title="Sur l’écran">
        <ToggleRow testID="agenda-birthdays-on" icon="cake" tint={TINT.purple} label="Anniversaires" value={birthdaysOn} onChange={(x) => m.patchDevice({ birthday_display: x ? "wake" : "never" }, { birthday_display: x ? "wake" : "never" })} />
        <ToggleRow testID="agenda-on-screen" icon="calendar-days" tint={TINT.pink} label="Prochain rendez-vous" value={m.device?.agenda_on_screen ?? true} onChange={(x) => m.patchDevice({ agenda_on_screen: x }, { agenda_on_screen: x })} />
        <Row testID="agenda-tasks-row" icon="list-checks" tint={TINT.orange} label="Liste de tâches" value={gcase?.settings?.title || undefined} onPress={() => router.push("/reglages/taches" as any)} />
      </Group>

      <Group>
        <Row
          testID="agenda-accounts"
          icon="users"
          tint={TINT.gray}
          label="Agendas et comptes"
          value={agenda?.linked ? (agenda.chosen ? `${agenda.chosen.length}/${agenda.calendars.length}` : `${agenda.calendars.length}`) : t("Relier")}
          onPress={() => router.push("/reglages/agendas" as any)}
        />
      </Group>
    </SubPage>
  );
}

function daysUntilDate(ms: number) {
  const a = new Date();
  a.setHours(0, 0, 0, 0);
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - a.getTime()) / 86400000);
}

const useStyles = makeStyles((c) => ({
  // la carte d'anniversaire : un peu moins haute que sur la maquette (demandé par Malo)
  bday: { marginTop: 16, borderRadius: radii.card, padding: 18, overflow: "hidden" },
  bdayGlow: { position: "absolute", top: -60, left: -40, width: 220, height: 220, borderRadius: radii.round, opacity: 0.55 },
  bdayWhen: { fontFamily: fonts.semibold, fontSize: fs.small, letterSpacing: 0.4, color: "rgba(255,255,255,0.9)" },
  bdayName: { marginTop: 4, fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.4, color: ink.white },
  bdayDate: { marginTop: 2, fontFamily: fonts.regular, fontSize: fs.text, color: "rgba(255,255,255,0.88)" },
  after: { flexDirection: "row", gap: 8, marginTop: 12 },
  afterCell: { flex: 1, borderRadius: radii.tile, paddingVertical: 7, paddingHorizontal: 6, alignItems: "center", backgroundColor: "rgba(255,255,255,0.2)" },
  afterName: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white },
  afterDate: { fontFamily: fonts.regular, fontSize: fs.small, color: "rgba(255,255,255,0.88)" },
  bdayBtns: { flexDirection: "row", gap: 8, marginTop: 12 },
  bdayBtn: { flex: 1, height: 38, borderRadius: radii.round, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.25)" },
  bdayBtnText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white },
  minis: { flexDirection: "row", gap: 10, marginTop: 12 },
  mini: { flex: 1, borderRadius: radii.card, padding: 14, gap: 4 },
  miniTitle: { marginTop: 4, fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  miniSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
}));
