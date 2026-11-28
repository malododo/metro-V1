// Réglages de l'écran › Réveils (10.0, maquette QH10-07). OptiGo est la source des réveils : on les crée ici
// (« + » en haut), le serveur les garde, l'objet les reçoit et sonne même sans Wi-Fi, et chacun peut être posé aussi
// dans l'Horloge du téléphone. La liste : l'heure en grands chiffres, un interrupteur, et une ligne « Lun → Ven ·
// Départs sur l'objet ». « Suivre le réveil du téléphone » est rangé dans Réglages du téléphone : ici, seulement un
// lien (un réglage, un seul endroit). En bas, le Diagnostic du réveil et son état (« Tout va bien »).
// Enregistrer passe par saveAlarmList (src/phoneAlarm.ts) : serveur, Horloge du téléphone et journal du réveil.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text as RawText, View } from "react-native";

import { MAX_ALARMS, newAlarm } from "@/src/api";
import { whyText } from "@/src/alarmHealth";
import { AlarmSheet, daysText, SCREEN_NAME } from "@/src/components/AlarmSheet";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { LearnMore } from "@/src/components/LearnMore";
import { ElsewhereRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { PressableScale, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { Alarm10, followAvailable, objectConfirm, ownAlarms, saveAlarmList } from "@/src/phoneAlarm";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useAlarmHealth } from "@/src/useAlarmHealth";
import { useMetro } from "@/src/useMetro";

const short = (hm: string) => hm.replace(/^0(\d)/, "$1"); // « 07:00 » → « 7:00 »

export default function AlarmSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { health, input } = useAlarmHealth();
  const [edit, setEdit] = useState<string | null>(null); // id du réveil ouvert, « new » : nouveau réveil
  const [draft, setDraft] = useState<Alarm10 | null>(null);
  const list = m.alarms as Alarm10[];
  const mine = ownAlarms(list);
  const live = (m.v?.alarms ?? []) as Alarm10[];
  const full = list.length >= MAX_ALARMS;
  const linked = input.following;

  const save = async (next: Alarm10[]) => {
    const r = await saveAlarmList(next, list);
    if (!r.saved) iosAlert(t("Réveil non enregistré"), `${t(whyText(r.why))}. ${t("Réessayez dans un instant : le serveur peut mettre une minute à se réveiller.")}`);
    else if (r.clock.some((x) => x !== "ok" && x !== "unavailable"))
      iosAlert(t("Pas posé dans l’Horloge"), `${t(whyText(r.clock.find((x) => x !== "ok")))}. ${t("Le réveil est bien sur l’objet.")}`);
  };
  const open = (id: string) => {
    setDraft(id === "new" ? (newAlarm(list) as Alarm10) : (list.find((a) => a.id === id) ?? null));
    setEdit(id);
  };
  // ouvert depuis le raccourci « Réveil de demain » de l'accueil : le prochain réveil, prêt à changer d'heure
  const { edit: editParam } = useLocalSearchParams<{ edit?: string }>();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !editParam || !list.some((a) => a.id === editParam)) return;
    opened.current = true;
    open(editParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editParam, list.length]);
  const add = () => {
    if (full) iosAlert(t("Quatre réveils au plus"), t("L’objet garde quatre réveils. Supprimez-en un pour en ajouter un autre."));
    else open("new");
  };

  // la ligne sous l'heure : jours et écran montré au réveil (ou l'avance du jour si la ligne est perturbée)
  const subOf = (a: Alarm10) => {
    const v = live.find((x) => x.id === a.id);
    if (a.held) return t("En attente · l’objet suit le téléphone");
    if (a.enabled && v?.adjusted) return t(`Avancé de ${a.traffic_advance} min · ${v.adjusted.reason}`);
    const parts = [daysText(a)];
    if (a.screen) parts.push(t(`${SCREEN_NAME[a.screen]} sur l’objet`));
    return parts.join(" · ");
  };

  const okTone = scheme === "dark" ? "#30D158" : colors.success;
  const diag = health.level === "ok" ? { text: "Tout va bien", tone: scheme === "dark" ? "#30D158" : colors.success, icon: "check", tint: TINT.green } : health.level === "wait" ? { text: "En route vers l’objet", tone: colors.muted, icon: "clock", tint: TINT.blue } : { text: health.problems.length === 1 ? "Un point à vérifier" : `${health.problems.length} points à vérifier`, tone: TINT.orange, icon: "triangle-alert", tint: TINT.orange };

  return (
    <SubPage
      title="Réveils"
      testID="settings-alarms"
      right={
        <PressableScale testID="alarm-add" onPress={add} hitSlop={10} style={[s.plus, full && { opacity: 0.35 }]}>
          <Lucide name="plus" size={24} color={colors.brandPrimary} />
        </PressableScale>
      }
    >
      <View style={[s.card, { backgroundColor: g.card }]} testID="alarms-list">
        {mine.length ? (
          mine.map((a, i) => {
            const v = live.find((x) => x.id === a.id);
            const early = a.enabled ? v?.adjusted : null;
            return (
              <View key={a.id ?? i} style={[s.row, i > 0 && s.sep]} testID={`alarm-row-${i}`}>
                <PressableScale testID={`alarm-open-${i}`} style={{ flex: 1 }} onPress={() => open(a.id ?? "")} scaleTo={0.98}>
                  <Text style={[s.time, !a.enabled && { color: colors.muted }, early ? { color: colors.warning } : null]}>{short(early ? early.time : a.time)}</Text>
                  <Text style={[s.sub, early ? { color: colors.warning } : null]} numberOfLines={2}>
                    {a.label ? <RawText>{a.label} · </RawText> : null}
                    {subOf(a)}
                  </Text>
                  {(() => {
                    // V11 (D28) : ce que l'objet a vraiment reçu, pas ce que l'appli a demandé
                    const c = objectConfirm(m.device, a.enabled);
                    if (!c) return null;
                    return (
                      <View style={s.confirm} testID={`alarm-confirm-${i}`}>
                        <Lucide name={c.ok ? "check" : "loader"} size={13} color={c.ok ? okTone : colors.muted} />
                        <Text style={[s.confirmText, c.ok && { color: okTone }]} numberOfLines={1}>
                          {t(c.text)}
                        </Text>
                      </View>
                    );
                  })()}
                </PressableScale>
                <Toggle testID={`alarm-toggle-${i}`} value={a.enabled} onChange={(on) => save(list.map((x) => (x.id === a.id ? { ...x, enabled: on } : x)))} />
              </View>
            );
          })
        ) : (
          <PressableScale testID="alarm-empty" onPress={add} style={s.empty}>
            <Lucide name="alarm-clock" size={28} color={colors.muted} />
            <Text style={s.emptyTitle}>Aucun réveil</Text>
            <Text style={s.sub}>Touchez « + » pour en créer un.</Text>
          </PressableScale>
        )}
      </View>
      <LearnMore
        title="Les réveils"
        testID="alarms-learn"
        items={[
          { title: "Même sans Wi‑Fi", text: "Le réveil est enregistré dans l’objet : il sonne même si la box est coupée." },
          { title: "Confirmé par l’objet", text: "Sous chaque réveil, la coche verte dit que l’objet a bien reçu la dernière version, et à quelle heure. « Envoi à l’objet… » : il la recevra à sa prochaine connexion (moins d’une minute d’habitude)." },
          { title: "Sur l’objet", text: "Appui court : répéter dans quelques minutes. Appui long : arrêter." },
          { title: "Dans l’Horloge du téléphone", text: "Chaque réveil peut aussi être posé dans l’Horloge du téléphone, pour sonner aux deux endroits." },
        ]}
      />

      {followAvailable() ? (
        <Group title="Depuis le téléphone">
          <ElsewhereRow
            testID="elsewhere-phone-alarm"
            icon="alarm-clock"
            tint={TINT.orange}
            label="Réveil du téléphone"
            side="telephone"
            to="/reglages/reveil-telephone"
            value={linked ? "Suivi" : "Non suivi"}
          />
        </Group>
      ) : null}

      <Group>
        <Row
          testID="alarm-diagnostic"
          icon={diag.icon}
          tint={diag.tint}
          label="Diagnostic"
          onPress={() => router.push("/reglages/reveil-diagnostic")}
          right={
            <View style={s.state}>
              <Text style={[s.stateText, { color: diag.tone }]} numberOfLines={1}>
                {t(diag.text)}
              </Text>
              <Lucide name="chevron-right" size={18} color={colors.border} />
            </View>
          }
        />
      </Group>

      <AlarmSheet
        visible={edit != null && draft != null}
        alarm={draft ?? (newAlarm(list) as Alarm10)}
        isNew={edit === "new"}
        home={!!m.device?.home_enabled}
        onClose={() => setEdit(null)}
        onSave={(a) => {
          const isNew = edit === "new";
          setEdit(null);
          save(isNew ? [...list, a] : list.map((x) => (x.id === a.id ? a : x)));
        }}
        onDelete={
          edit && edit !== "new"
            ? () =>
                iosAlert(t("Supprimer ce réveil ?"), t("Il est retiré de l’objet. S’il est aussi dans l’Horloge du téléphone, retirez-le là-bas."), [
                  { text: t("Annuler"), style: "cancel" },
                  {
                    text: t("Supprimer"),
                    style: "destructive",
                    onPress: () => {
                      const id = edit;
                      setEdit(null);
                      save(list.filter((x) => x.id !== id));
                    },
                  },
                ])
            : undefined
        }
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  plus: { width: 36, height: 36, alignItems: "flex-end", justifyContent: "center" },
  card: { marginTop: 20, borderRadius: 22, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12 },
  sep: { borderTopWidth: 1, borderTopColor: c.divider },
  time: { fontFamily: fonts.regular, fontSize: 48, lineHeight: 56, letterSpacing: -1.5, color: c.onSurface, fontVariant: ["tabular-nums"] },
  sub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  empty: { alignItems: "center", gap: 6, paddingVertical: 28, paddingHorizontal: 24 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  confirm: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  confirmText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted, flexShrink: 1 },
  foot: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  state: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "62%" },
  stateText: { fontFamily: fonts.regular, fontSize: 16 },
}));
