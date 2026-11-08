// Réglages › Agenda : relier l'agenda du téléphone, voir ce qui arrive, choisir les rappels (1, 2 ou 3 h avant)
// et ce que l'objet en affiche. Seuls le titre et l'heure quittent le téléphone.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { openAddAccount } from "@/modules/app-icon";
import { hm, linkAgenda, PhoneEvent, setChosenCalendars, setHiddenAccounts, unlinkAgenda } from "@/src/agenda";
import { iosAlert } from "@/src/components/Dialog";
import { Sheet } from "@/src/components/Sheet";
import { SCREEN_PRESETS } from "@/src/api";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { askNotifications, notificationsAllowed } from "@/src/notify";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda, useNotifPrefs } from "@/src/usePhone";

const LEADS = [
  { v: 0 as const, label: "Aucun rappel" },
  { v: 60 as const, label: "1 heure avant" },
  { v: 120 as const, label: "2 heures avant" },
  { v: 180 as const, label: "3 heures avant" },
];
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function dayTitle(t: number) {
  const d = new Date(t);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86400000);
  const date = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return n <= 0 ? `Aujourd’hui · ${date}` : n === 1 ? `Demain · ${date}` : date;
}
function inLabel(e: PhoneEvent) {
  const m = Math.round((e.start - Date.now()) / 60000);
  if (e.allDay || m > 12 * 60) return undefined;
  if (m <= 0) return e.end > Date.now() ? "En cours" : undefined;
  if (m < 60) return `Dans ${m} min`;
  return `Dans ${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;
}

export default function AgendaSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const { data, isLoading, resync } = useAgenda();
  const { prefs, set } = useNotifPrefs();
  const [denied, setDenied] = useState<"denied" | "error" | null>(null);
  const [addSheet, setAddSheet] = useState(false);
  const [notifOk, setNotifOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [applied, setApplied] = useState(false);
  const linked = !!data?.linked;

  useEffect(() => {
    if (linked) resync(false);
    notificationsAllowed().then(setNotifOk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  const link = async () => {
    setBusy(true);
    const r = await linkAgenda();
    setDenied(r === "ok" ? null : r);
    if (r === "ok") {
      if ((prefs?.agenda_lead ?? 60) > 0) setNotifOk(await askNotifications());
      await resync();
    }
    setBusy(false);
  };
  const setLead = async (v: 0 | 60 | 120 | 180) => {
    await set({ agenda_lead: v });
    if (v) setNotifOk(await askNotifications());
    resync();
  };
  const toggleCalendar = async (id: string) => {
    const all = data?.calendars.map((c) => c.id) ?? [];
    const cur = data?.chosen ?? all;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    await setChosenCalendars(next.length === all.length ? null : next);
    resync();
  };
  const applyAgendaPreset = () => {
    const p = SCREEN_PRESETS.find((x) => x.id === "agenda");
    if (!p) return;
    m.patchProfile({ widgets: p.widgets() });
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
    setApplied(true);
  };

  if (!linked) {
    return (
      <SubPage title="Agenda" testID="settings-agenda">
        <View style={[s.hero, { backgroundColor: g.card }]}>
          <View style={s.heroIcon}>
            <Lucide name="calendar-days" size={32} color="#FFFFFF" />
          </View>
          <Text style={s.heroTitle}>Votre agenda, sur l’écran</Text>
          <Text style={s.heroText}>Reliez l’agenda de ce téléphone : vos rendez-vous s’affichent sur l’objet, et l’appli vous prévient avant de partir.</Text>
          <View style={s.features}>
            <Feature icon="bell" title="Un rappel 1, 2 ou 3 h avant" text="Le temps de vous préparer et d’y aller" />
            <Feature icon="monitor" title="Sur l’objet, en petit" text="Le prochain rendez-vous du jour, sur le trait" />
            <Feature icon="lock" title="Privé" text="Seuls le titre et l’heure quittent ce téléphone" />
          </View>
          <PrimaryButton testID="agenda-link" label={isLoading ? "…" : "Relier mon agenda"} loading={busy} onPress={link} />
          <Text style={s.heroNote}>Google Agenda, Samsung Calendar, Outlook… tout agenda synchronisé sur ce téléphone.</Text>
        </View>
        {denied === "denied" ? (
          <Group footer="Le téléphone a refusé l’accès à l’agenda. Autorisez « Agenda » pour Quai d’heure dans les réglages du téléphone.">
            <Row testID="agenda-open-settings" icon="settings" tint={TINT.gray} label="Ouvrir les réglages" onPress={() => Linking.openSettings()} />
          </Group>
        ) : denied === "error" ? (
          <Group footer="Le téléphone n’a pas pu ouvrir l’agenda. Réessayez dans un instant.">
            <Row testID="agenda-retry" icon="rotate-cw" tint={TINT.gray} label="Réessayer" chevron={false} onPress={link} />
          </Group>
        ) : null}
      </SubPage>
    );
  }

  // Rendez-vous groupés par jour
  const events = (data?.events ?? []).slice(0, more ? 40 : 8);
  const days: { title: string; items: PhoneEvent[] }[] = [];
  for (const e of events) {
    const t = dayTitle(e.start);
    const last = days[days.length - 1];
    if (last?.title === t) last.items.push(e);
    else days.push({ title: t, items: [e] });
  }
  const firstTimed = (data?.events ?? []).find((e) => !e.allDay && e.end > Date.now()); // « Dans 2 h 20 » : seulement le prochain
  const accounts = Array.from(new Set((data?.calendars ?? []).map((c) => c.source)));
  const colorOf = (id: string) => data?.calendars.find((c) => c.id === id)?.color ?? colors.muted;
  const chosen = data?.chosen;
  const lead = prefs?.agenda_lead ?? 60;

  return (
    <SubPage title="Agenda" testID="settings-agenda">
      {days.length ? (
        days.map((d, i) => (
          <Group key={d.title} title={d.title} testID={`agenda-day-${i}`}>
            {d.items.map((e) => (
              <View key={`${e.id}${e.start}`} style={s.event}>
                <View style={[s.bar, { backgroundColor: e.color || colorOf(e.calendarId) }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.eventTitle} numberOfLines={1}>
                    {e.title}
                  </Text>
                  <Text style={s.eventSub} numberOfLines={1}>
                    {e.allDay ? "Toute la journée" : `${hm(e.start)} – ${hm(e.end)}`}
                    {e.location ? ` · ${e.location}` : ""}
                  </Text>
                </View>
                {e === firstTimed && inLabel(e) ? (
                  <Text style={s.eventIn} numberOfLines={1}>
                    {inLabel(e)}
                  </Text>
                ) : null}
              </View>
            ))}
          </Group>
        ))
      ) : (
        <View style={[s.empty, { backgroundColor: g.card }]}>
          <Lucide name="calendar-check" size={28} color={colors.muted} />
          <Text style={s.emptyText}>Rien de prévu cette semaine</Text>
        </View>
      )}
      {(data?.events.length ?? 0) > 8 ? (
        <Pressable testID="agenda-more" onPress={() => setMore(!more)} style={s.moreBtn}>
          <Text style={s.moreText}>{more ? "Moins" : `Toute la semaine (${data!.events.length})`}</Text>
        </Pressable>
      ) : null}

      <Group
        title="Rappels sur ce téléphone"
        footer={!notifOk && lead ? "Les notifications sont coupées pour Quai d’heure : autorisez-les dans les réglages du téléphone." : "Une notification avant chaque rendez-vous, avec l’heure et le lieu."}
      >
        <MenuRow
          testID="agenda-lead"
          icon="bell"
          tint={TINT.red}
          label="Rappel"
          value={lead}
          valueLabel={lead ? LEADS.find((l) => l.v === lead)?.label : "Aucun"}
          options={LEADS.map((l) => ({ value: l.v, label: l.label }))}
          onChange={(v) => setLead(v as 0 | 60 | 120 | 180)}
        />
        <ToggleRow icon="sun-medium" tint={TINT.orange} label="Journées entières" sub="Un rappel à 8 h le jour même" value={prefs?.agenda_all_day ?? true} onChange={async (x) => { await set({ agenda_all_day: x }); resync(); }} testID="agenda-all-day" />
        {!notifOk && lead ? <Row icon="bell" tint={TINT.red} testID="agenda-notif-settings" label="Autoriser les notifications" onPress={() => Linking.openSettings()} /> : null}
      </Group>

      <Group title="Sur l’objet" footer="Le jour même, « 14:30 Dentiste » s’écrit en petit sur le trait de l’écran. Un anniversaire passe avant.">
        <ToggleRow
          icon="monitor"
          tint={TINT.blue}
          label="Prochain rendez-vous"
          value={m.device?.agenda_on_screen ?? true}
          onChange={(x) => m.patchDevice({ agenda_on_screen: x }, { agenda_on_screen: x })}
          testID="agenda-on-screen"
        />
        <Row testID="agenda-preset" icon="layout-grid" tint={TINT.pink} label="Écran « Agenda »" sub="Départs, rendez-vous, heure et météo" value={applied ? "Appliqué" : undefined} onPress={applyAgendaPreset} chevron={!applied} />
      </Group>

      <Group title="Comptes" footer="Retirez un compte pour ne plus voir ses agendas, ni dans l’appli ni sur l’écran. « Ajouter un compte » le remet.">
        {accounts.map((a) => (
          <Row
            key={a}
            testID={`agenda-account-${a}`}
            icon={/gmail|google/i.test(a) ? "mail" : "user-round"}
            tint={TINT.blue}
            label={a || "Ce téléphone"}
            sub={`${data!.calendars.filter((c) => c.source === a).length} agenda(s)`}
            chevron={false}
            right={
              <Pressable
                testID={`agenda-account-remove-${a}`}
                hitSlop={10}
                onPress={() =>
                  iosAlert(`Retirer ${a || "ce compte"} ?`, "Ses agendas ne s’afficheront plus. Vous pourrez le remettre avec « Ajouter un compte ».", [
                    { text: "Annuler", style: "cancel" },
                    { text: "Retirer", style: "destructive", onPress: () => setHiddenAccounts([...(data?.hidden ?? []), a]).then(() => resync()) },
                  ])
                }
              >
                <Lucide name="circle-minus" size={22} color={colors.error} />
              </Pressable>
            }
          />
        ))}
        <Row testID="agenda-add-account" icon="plus" tint={TINT.green} label="Ajouter un compte" onPress={() => setAddSheet(true)} />
      </Group>

      <Sheet visible={addSheet} title="Ajouter un compte" onClose={() => setAddSheet(false)} testID="agenda-add-sheet">
        <Group footer="Un nouveau compte Google s’ajoute dans les réglages du téléphone ; revenez ensuite ici.">
          {(data?.hidden ?? []).map((a) => (
            <Row
              key={a}
              testID={`agenda-readd-${a}`}
              icon="rotate-ccw"
              tint={TINT.blue}
              label={a || "Ce téléphone"}
              sub="Remettre ce compte"
              chevron={false}
              onPress={() => setHiddenAccounts((data?.hidden ?? []).filter((x) => x !== a)).then(() => (setAddSheet(false), resync()))}
            />
          ))}
          <Row
            testID="agenda-new-account"
            icon="user-plus"
            tint={TINT.green}
            label="Nouveau compte Google"
            sub="Gmail, Google Agenda…"
            onPress={() => (setAddSheet(false), openAddAccount() || Linking.openSettings())}
          />
        </Group>
      </Sheet>

      {data?.calendars.length ? (
        <Group title="Agendas affichés" footer="Seuls le titre et l’heure des 36 prochaines heures sont envoyés à l’objet. Ni lieu, ni notes, ni invités.">
          {data.calendars.map((c) => {
            const on = !chosen || chosen.includes(c.id);
            return (
              <Row
                key={c.id}
                testID={`agenda-cal-${c.id}`}
                icon="calendar"
                tint={c.color}
                label={c.title}
                sub={c.source || undefined}
                onPress={() => toggleCalendar(c.id)}
                right={<View style={{ width: 22, alignItems: "center" }}>{on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>}
              />
            );
          })}
        </Group>
      ) : null}

      <Group>
        <Row testID="agenda-unlink" label="Délier l’agenda" danger chevron={false} onPress={async () => { await unlinkAgenda(); resync(); }} />
      </Group>
    </SubPage>
  );
}

function Feature({ icon, title, text }: { icon: string; title: string; text: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.feature}>
      <Lucide name={icon as any} size={22} color={colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={s.featureTitle}>{title}</Text>
        <Text style={s.featureText}>{text}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: 16, padding: 20, gap: 14, alignItems: "stretch" },
  heroIcon: { alignSelf: "center", width: 64, height: 64, borderRadius: 16, backgroundColor: TINT.pink, alignItems: "center", justifyContent: "center", marginTop: 4 },
  heroTitle: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.5, color: c.onSurface, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
  heroNote: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, color: c.muted, textAlign: "center" },
  features: { gap: 14, paddingVertical: 6 },
  feature: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  featureTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  featureText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 1 },
  event: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  eventTitle: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  eventSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  eventIn: { fontFamily: fonts.medium, fontSize: 13, color: c.brandPrimary, flexShrink: 0 },
  empty: { marginTop: 20, borderRadius: 12, paddingVertical: 28, alignItems: "center", gap: 10 },
  emptyText: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  moreBtn: { alignSelf: "center", paddingVertical: 10, paddingHorizontal: 16 },
  moreText: { fontFamily: fonts.regular, fontSize: 15, color: c.brandPrimary },
}));
