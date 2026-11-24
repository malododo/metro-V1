// Réglages de l'écran › Agenda › Agendas et comptes (V10.5) : relier l'agenda du téléphone, les comptes, les agendas
// montrés. Ce qui arrive (le prochain rendez-vous) et ce que l'objet affiche sont sur la page Agenda elle-même.
// 10.0 : les rappels (1, 2 ou 3 h avant) se règlent dans Réglages du téléphone › Notifications (un lien ici).
// Seuls le titre et l'heure des rendez-vous quittent le téléphone.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { openAddAccount } from "@/modules/app-icon";
import { linkAgenda, setChosenCalendars, setHiddenAccounts, unlinkAgenda } from "@/src/agenda";
import { iosAlert } from "@/src/components/Dialog";
import { Sheet } from "@/src/components/Sheet";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ElsewhereRow } from "@/src/components/SettingsKit";
import { PrimaryButton } from "@/src/components/ui";
import { askNotifications, notificationsAllowed } from "@/src/notify";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useAgenda, useNotifPrefs } from "@/src/usePhone";

const LEADS = [
  { v: 0 as const, label: "Aucun rappel" },
  { v: 60 as const, label: "1 heure avant" },
  { v: 120 as const, label: "2 heures avant" },
  { v: 180 as const, label: "3 heures avant" },
];
export default function AgendaSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data, isLoading, resync } = useAgenda();
  const { prefs } = useNotifPrefs();
  const [denied, setDenied] = useState<"denied" | "error" | null>(null);
  const [addSheet, setAddSheet] = useState(false);
  const [notifOk, setNotifOk] = useState(true);
  const [busy, setBusy] = useState(false);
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
  const toggleCalendar = async (id: string) => {
    const all = data?.calendars.map((c) => c.id) ?? [];
    const cur = data?.chosen ?? all;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    await setChosenCalendars(next.length === all.length ? null : next);
    resync();
  };
  if (!linked) {
    return (
      <SubPage title="Agendas et comptes" testID="settings-agenda">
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
          <Group footer="Le téléphone a refusé l’accès à l’agenda. Autorisez « Agenda » pour OptiGo dans les réglages du téléphone.">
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

  const accounts = Array.from(new Set((data?.calendars ?? []).map((c) => c.source)));
  const chosen = data?.chosen;
  const lead = prefs?.agenda_lead ?? 60;

  return (
    <SubPage title="Agendas et comptes" testID="settings-agenda">
      {/* 10.0 : les rappels sont des notifications du téléphone : ils se règlent dans Réglages du téléphone › Notifications */}
      <Group
        title="Rappels sur ce téléphone"
        footer={!notifOk && lead ? "Les notifications sont coupées pour OptiGo : autorisez-les dans les réglages du téléphone." : undefined}
      >
        <ElsewhereRow
          testID="elsewhere-agenda-reminders"
          icon="bell"
          tint={TINT.red}
          label="Rappels"
          value={lead ? LEADS.find((l) => l.v === lead)?.label : "Aucun"}
          side="telephone"
          place="Notifications"
          to="/reglages/notifications"
        />
        {!notifOk && lead ? <Row icon="bell-off" tint={TINT.red} testID="agenda-notif-settings" label="Autoriser les notifications" onPress={() => Linking.openSettings()} /> : null}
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
  hero: { marginTop: 20, borderRadius: radii.card, padding: 20, gap: 14, alignItems: "stretch" },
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
