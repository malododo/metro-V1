// Réglages › Réveils : l'Horloge du téléphone reliée comme l'agenda (l'objet suit chaque changement, même appli
// fermée), puis jusqu'à 4 réveils sur l'objet, chacun avec ses jours, sa répétition et son avance si le trafic est perturbé.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { Text } from "@/src/components/TText";

import { nextPhoneAlarm, openAutostart, phoneMaker } from "@/modules/app-icon";
import { DEFAULT_ALARM, newAlarm } from "@/src/api";
import { AlarmSheet } from "@/src/components/AlarmSheet";
import { AlarmsCard } from "@/src/components/DashboardCards";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { followAvailable, followingPhone, lastPhoneSync, setFollowingPhone, syncPhoneAlarm } from "@/src/phoneAlarm";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const pad = (n: number) => String(n).padStart(2, "0");

// « demain », « mercredi »… pour le prochain réveil du téléphone
function whenLabel(at: number) {
  const d = new Date(at);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86400000);
  return n <= 0 ? t("aujourd’hui") : n === 1 ? t("demain") : t(WEEKDAYS[d.getDay()]);
}
function agoLabel(ms: number | null) {
  if (!ms) return t("Pas encore synchronisé");
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t("Synchronisé à l’instant");
  if (m < 60) return `${t("Synchronisé il y a")} ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `${t("Synchronisé il y a")} ${h} h` : t("Synchronisé il y a plus d’un jour");
}

export default function AlarmSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [edit, setEdit] = useState<number | null>(null); // indice ouvert (= longueur : nouveau réveil)
  const list = m.alarms;
  const current = edit == null ? DEFAULT_ALARM : (list[edit] ?? newAlarm(list));
  const [follow, setFollow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phoneNext, setPhoneNext] = useState<number | null>(null);
  useEffect(() => {
    followingPhone().then(setFollow);
    setPhoneNext(nextPhoneAlarm());
    // 8.0 : en ouvrant la page, et en revenant de l'appli Horloge, l'objet est recalé tout de suite
    syncPhoneAlarm(m.device ?? null).catch(() => false);
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        setPhoneNext(nextPhoneAlarm());
        syncPhoneAlarm(m.device ?? null).catch(() => false);
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const maker = phoneMaker();
  const strict = /xiaomi|redmi|poco|oppo|realme|oneplus|vivo|huawei|honor/.test(maker);
  const linked = follow || !!m.device?.follow_phone_alarm;

  const link = async (on: boolean) => {
    setBusy(true);
    setFollow(on);
    const ok = await setFollowingPhone(on);
    setBusy(false);
    if (!ok) iosAlert(t("Pas de réponse du serveur"), t("Le lien sera fait dès que le serveur répond (il peut mettre une minute à se réveiller)."));
  };

  const phoneCard = !followAvailable() ? null : !linked ? (
    <View style={[s.hero, { backgroundColor: g.card }]} testID="alarm-phone-hero">
      <View style={s.heroIcon}>
        <Lucide name="alarm-clock" size={30} color="#FFFFFF" />
      </View>
      <Text style={s.heroTitle}>{t("Le réveil du téléphone, sur l’objet")}</Text>
      <Text style={s.heroText}>{t("Reliez l’appli Horloge de ce téléphone : l’objet sonne en même temps, et suit tout seul vos changements.")}</Text>
      <View style={s.features}>
        <Feature icon="refresh-cw" title={t("Toujours à jour")} text={t("Vous changez l’heure dans l’Horloge : l’objet suit, même appli fermée")} />
        <Feature icon="train-front" title={t("Avancé si le trafic est perturbé")} text={t("Seulement sur l’objet, si vous le voulez")} />
        <Feature icon="wifi-off" title={t("Sonne même sans Wi‑Fi")} text={t("Le réveil est gardé dans l’objet")} />
      </View>
      <PrimaryButton testID="alarm-link" label={t("Relier l’Horloge du téléphone")} loading={busy} onPress={() => link(true)} />
      <Text style={s.heroNote}>
        {phoneNext ? `${t("Prochain réveil du téléphone")} : ${whenLabel(phoneNext)} ${new Date(phoneNext).getHours()}:${pad(new Date(phoneNext).getMinutes())}` : t("Aucun réveil réglé sur le téléphone pour l’instant.")}
      </Text>
    </View>
  ) : (
    <>
      <View style={[s.linked, { backgroundColor: g.card }]} testID="alarm-phone-linked">
        <View style={[s.smallIcon, { backgroundColor: TINT.orange }]}>
          <Lucide name="alarm-clock" size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.linkedLabel}>{t("Horloge du téléphone")}</Text>
          {phoneNext ? (
            <Text style={s.linkedTime}>
              {new Date(phoneNext).getHours()}:{pad(new Date(phoneNext).getMinutes())}
              <Text style={s.linkedWhen}> · {whenLabel(phoneNext)}</Text>
            </Text>
          ) : (
            <Text style={s.linkedWhen}>{t("Aucun réveil réglé")}</Text>
          )}
          <View style={s.syncRow}>
            <Lucide name="circle-check" size={13} color={colors.success} />
            <Text style={s.syncText}>{agoLabel(lastPhoneSync(m.device))}</Text>
          </View>
        </View>
      </View>
      <Group footer={strict ? "Android ne partage que le prochain réveil de l’appli Horloge : l’objet garde un réveil « Téléphone » calé dessus. Ce téléphone bloque les applis fermées : autorisez le « Démarrage automatique » de Quai d’heure, sinon l’objet ne suit qu’à l’ouverture de l’appli." : "Android ne partage que le prochain réveil de l’appli Horloge : l’objet garde un réveil « Téléphone » calé dessus, même appli fermée."}>
        <Row
          testID="alarm-phone-sync"
          icon="refresh-cw"
          tint={TINT.blue}
          label="Synchroniser maintenant"
          chevron={false}
          onPress={async () => {
            setPhoneNext(nextPhoneAlarm());
            setBusy(true);
            const ok = await syncPhoneAlarm(m.device ?? null, true).catch(() => false);
            setBusy(false);
            if (!ok) iosAlert(t("Pas de réponse du serveur"), t("Le lien sera fait dès que le serveur répond (il peut mettre une minute à se réveiller)."));
          }}
          value={busy ? "…" : undefined}
        />
        {strict ? (
          <Row testID="alarm-autostart" icon="rocket" tint={TINT.orange} label="Démarrage automatique" sub="Pour suivre l’Horloge même appli fermée" onPress={() => openAutostart()} />
        ) : null}
        <Row
          testID="alarm-unlink"
          label="Ne plus suivre le téléphone"
          danger
          chevron={false}
          onPress={() =>
            iosAlert(t("Ne plus suivre le téléphone ?"), t("Le réveil « Téléphone » est retiré de l’objet. Vos autres réveils restent."), [
              { text: t("Annuler"), style: "cancel" },
              { text: t("Ne plus suivre"), style: "destructive", onPress: () => link(false) },
            ])
          }
        />
      </Group>
    </>
  );

  return (
    <SubPage title="Réveils" testID="settings-alarms">
      {phoneCard}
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
  heroIcon: { alignSelf: "center", width: 64, height: 64, borderRadius: 16, backgroundColor: TINT.orange, alignItems: "center", justifyContent: "center", marginTop: 4 },
  heroTitle: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.5, color: c.onSurface, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
  heroNote: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, color: c.muted, textAlign: "center" },
  features: { gap: 14, paddingVertical: 6 },
  feature: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  featureTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  featureText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 1 },
  linked: { marginTop: 20, borderRadius: 16, padding: 16, flexDirection: "row", gap: 14, alignItems: "center" },
  smallIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  linkedLabel: { fontFamily: fonts.medium, fontSize: 14, color: c.muted },
  linkedTime: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.5, color: c.onSurface, fontVariant: ["tabular-nums"] },
  linkedWhen: { fontFamily: fonts.regular, fontSize: 16, color: c.muted, letterSpacing: 0 },
  syncRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  syncText: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
}));
