// Réglages de l'écran › Réveils › Diagnostic du réveil (10.0) : tout ce qui se passe avec le réveil, pour comprendre
// un réveil raté sans deviner. En haut : « Tout est synchronisé » (et quand l'objet sonnera), ou chaque point à
// vérifier avec son bouton. Puis « Ce qui s'est passé » : chaque étape avec son heure (réveil du téléphone lu et par
// quelle appli, réveil écarté et pourquoi, envoyé au serveur ou échec et sa raison, posé dans l'Horloge, reçu par
// l'objet). Puis « Ce qui peut bloquer » (démarrage automatique Xiaomi, batterie sans restriction, vérification de
// fond) avec le bon réglage d'Android à un toucher, et « Copier le journal » (texte simple, sans mot de passe ni code).
// Logique : src/alarmHealth.ts (pure) et src/useAlarmHealth.ts ; journal : src/alarmLog.ts.
import Lucide from "@react-native-vector-icons/lucide";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Platform, Text as RawText, View } from "react-native";

import { askBatteryUnrestricted, openAutostart, phoneMaker } from "@/modules/app-icon";
import { alarmLogText } from "@/src/alarmLog";
import { ago, Fix, hm, Problem, Step, timeline } from "@/src/alarmHealth";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { isPhoneAlarm, nextRingOf, saveAlarmList, syncPhoneAlarm, Alarm10 } from "@/src/phoneAlarm";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useAlarmHealth } from "@/src/useAlarmHealth";
import { useMetro } from "@/src/useMetro";
import { VERSION } from "@/src/version";

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
// « aujourd’hui », « demain », « mercredi »
function dayWord(at: number, now = Date.now()) {
  const a = new Date(at);
  const b = new Date(now);
  const n = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime() - new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()) / 86400000);
  return n <= 0 ? "aujourd’hui" : n === 1 ? "demain" : WEEKDAYS[a.getDay()];
}

export default function AlarmDiagnostic() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const good = goodColor(scheme, colors.success);
  const { health, input, reload } = useAlarmHealth();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const steps = timeline(input.events, input.sync);
  // la prochaine sonnerie (l'heure avancée par le serveur si la ligne est perturbée)
  const live = (m.v?.alarms ?? []) as Alarm10[];
  const next = m.alarms
    .map((a) => {
      const at = nextRingOf(a);
      const adj = live.find((x) => x.id === a.id)?.adjusted;
      return at && adj ? { at, time: adj.time } : at ? { at, time: hm(at) } : null;
    })
    .filter((x): x is { at: number; time: string } => !!x)
    .sort((a, b) => a.at - b.at)[0];

  const fix = async (f?: Fix) => {
    if (f === "autostart") openAutostart();
    else if (f === "battery") askBatteryUnrestricted();
    else if (f === "retry") {
      setBusy(true);
      const last = input.events.find((e) => e.k === "send" || e.k === "save");
      // les réveils de l'appli : la même liste, renvoyée (rien n'est reposé dans l'Horloge) ; sinon le téléphone
      if (last?.k === "save") await saveAlarmList(m.alarms as Alarm10[], m.alarms as Alarm10[]).catch(() => undefined);
      else await syncPhoneAlarm(m.device ?? null, true).catch(() => false);
      await reload();
      setBusy(false);
    }
  };

  const copy = async () => {
    const yes = (b: boolean) => (b ? "oui" : "non");
    const head = [
      `Appli ${VERSION} · ${Platform.OS}${phoneMaker() ? ` · ${phoneMaker()}` : ""}`,
      `État : ${health.level === "ok" ? "tout est synchronisé" : health.level === "wait" ? "en attente de l’objet" : health.problems.map((p) => p.id).join(", ")}`,
      `Réveils : ${m.alarms.map((a) => `${a.time}${isPhoneAlarm(a) ? " (téléphone)" : ""} ${a.enabled ? "allumé" : "éteint"}`).join(" ; ") || "aucun"}`,
      `Suivre le réveil du téléphone : ${yes(input.following)}`,
      `Démarrage automatique : ${input.autostart} · batterie sans restriction : ${yes(input.battery)}`,
      `Vérification de fond : ${input.status.bgAt ? new Date(input.status.bgAt).toISOString() : "jamais"}`,
      `Objet : liste reçue ${yes(!!input.sync?.received)} · dernière connexion ${input.sync?.last_seen ?? "?"} · firmware ${input.sync?.firmware ?? "?"}`,
    ];
    await Clipboard.setStringAsync(alarmLogText(input.events, head)).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const okTone = { ok: good, wait: colors.brandPrimary, problem: TINT.orange }[health.level];
  return (
    <SubPage title="Diagnostic" back="Réveils" testID="alarm-diagnostic">
      <View style={[s.hero, { backgroundColor: g.card }]} testID={`alarm-diag-${health.level}`}>
        <View style={[s.heroIcon, { backgroundColor: okTone + "22" }]}>
          <Lucide name={health.level === "ok" ? "check" : health.level === "wait" ? "clock" : "triangle-alert"} size={30} color={okTone} />
        </View>
        <Text style={s.heroTitle}>
          {health.level === "ok" ? t("Tout est synchronisé") : health.level === "wait" ? t("Presque prêt") : health.problems.length === 1 ? t("Un point à vérifier") : t(`${health.problems.length} points à vérifier`)}
        </Text>
        <Text style={s.heroSub}>
          {health.level === "wait"
            ? t("L’objet recevra vos réveils à sa prochaine connexion, au plus tard dans 15 min.")
            : next
              ? t(`L’objet sonnera ${dayWord(next.at)} à ${next.time}`)
              : t("Aucun réveil allumé")}
        </Text>
      </View>

      {health.problems.length ? (
        <Group title="À vérifier">
          {health.problems.map((p) => (
            <ProblemRow key={p.id} p={p} busy={busy && p.fix === "retry"} onFix={() => fix(p.fix)} />
          ))}
        </Group>
      ) : null}

      <Group title="Ce qui s’est passé" footer={steps.length ? undefined : "Le journal se remplit dès qu’un réveil est enregistré, lu ou envoyé."}>
        {steps.length ? (
          steps.map((st, i) => <StepRow key={`${st.t}-${i}`} st={st} testID={`alarm-step-${i}`} />)
        ) : (
          <Row testID="alarm-steps-empty" label="Rien pour l’instant" />
        )}
      </Group>

      {input.android ? (
        <Group title="Ce qui peut bloquer" footer={input.following ? undefined : "Ces réglages comptent surtout pour suivre le réveil du téléphone, appli fermée."}>
          {input.strict ? (
            <Row
              testID="alarm-diag-autostart"
              label="Démarrage automatique"
              onPress={() => openAutostart()}
              right={<State text={input.autostart === "on" ? "Autorisé" : input.autostart === "off" ? "À autoriser" : "À vérifier"} tone={input.autostart === "on" ? good : input.autostart === "off" ? TINT.orange : colors.muted} />}
            />
          ) : null}
          <Row
            testID="alarm-diag-battery"
            label="Batterie"
            onPress={() => askBatteryUnrestricted()}
            right={<State text={input.battery ? "Sans restriction" : "À autoriser"} tone={input.battery ? good : TINT.orange} />}
          />
          {input.following ? (
            <Row
              testID="alarm-diag-background"
              label="Vérification de fond"
              sub="Toutes les 15 min, appli fermée"
              right={<State chevron={false} text={input.status.bgAt ? ago(input.status.bgAt, input.now) : "Pas encore"} tone={colors.muted} />}
            />
          ) : null}
        </Group>
      ) : (
        <Text style={[s.note, { textAlign: "left", marginTop: 22 }]}>{t("Sur iPhone, les réveils de l’Horloge ne peuvent pas être lus : seuls les réveils créés dans OptiGo vont sur l’objet.")}</Text>
      )}

      <PressableScale testID="alarm-copy-log" onPress={copy} style={[s.copy, { backgroundColor: colors.brandHalo }]}>
        <Lucide name={copied ? "check" : "copy"} size={18} color={colors.brandPrimary} />
        <Text style={s.copyText}>{copied ? t("Journal copié") : t("Copier le journal")}</Text>
      </PressableScale>
      <Text style={s.note}>{t("Le journal reste dans ce téléphone. Il ne contient ni mot de passe ni code.")}</Text>
    </SubPage>
  );
}

// le vert « tout va bien » : celui du thème est trop sombre sur fond noir
const goodColor = (scheme: string, success: string) => (scheme === "dark" ? ink.greenNight : success);
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

function State({ text, tone, chevron = true }: { text: string; tone: string; chevron?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.state}>
      <Text style={[s.stateText, { color: tone }]} numberOfLines={1}>
        {t(text)}
      </Text>
      {chevron ? <Lucide name="chevron-right" size={18} color={colors.chevron} /> : null}
    </View>
  );
}

function StepRow({ st, testID }: { st: Step; testID: string }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const dot = st.tone === "ok" ? goodColor(scheme, colors.success) : st.tone === "bad" ? colors.error : colors.muted;
  return (
    <View style={s.step} testID={testID}>
      <View style={[s.dot, { backgroundColor: dot }]} />
      <View style={{ flex: 1 }}>
        <Text style={s.stepTitle}>
          <Text style={s.stepTime}>{hm(st.t)} </Text>
          {t(st.title)}
        </Text>
        {st.sub?.length || st.data ? (
          // chaque morceau traduit à part ; « data » (heures, nom du réveil) reste tel quel
          <Text style={s.stepSub}>
            {[...(st.sub ?? []).flatMap((x, i) => (i ? [" · ", x] : [x])), ...(st.data ? [st.sub?.length ? " · " : "", <RawText key="d">{st.data}</RawText>] : [])]}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ProblemRow({ p, busy, onFix }: { p: Problem; busy: boolean; onFix: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const label = p.fix === "autostart" ? "Autoriser" : p.fix === "battery" ? "Autoriser" : p.fix === "retry" ? (busy ? "…" : "Réessayer") : null;
  return (
    <View style={s.problem} testID={`alarm-problem-${p.id}`}>
      <Lucide name="circle-alert" size={20} color={TINT.orange} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.problemTitle}>{t(p.title)}</Text>
        {p.why ? <Text style={[s.stepSub, { color: colors.onSurface }]}>{cap(t(p.why))}</Text> : null}
        <Text style={s.stepSub}>{t(p.text)}</Text>
        {label ? (
          <PressableScale testID={`alarm-fix-${p.id}`} onPress={onFix} disabled={busy} style={[s.fix, { backgroundColor: colors.brandHalo }]}>
            <Text style={s.fixText}>{t(label)}</Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: radii.card, paddingVertical: 24, paddingHorizontal: 20, alignItems: "center", gap: 8 },
  heroIcon: { width: 64, height: 64, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  heroTitle: { fontFamily: fonts.semibold, fontSize: fs.heading, letterSpacing: -0.3, color: c.onSurface, textAlign: "center" },
  heroSub: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted, textAlign: "center" },
  step: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 11, alignItems: "flex-start" },
  dot: { width: 9, height: 9, borderRadius: radii.round, marginTop: 7 },
  stepTime: { fontFamily: fonts.semibold, color: c.onSurface, fontVariant: ["tabular-nums"] },
  stepTitle: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.onSurface },
  stepSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  state: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "60%" },
  stateText: { fontFamily: fonts.regular, fontSize: fs.body },
  problem: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12, alignItems: "flex-start" },
  problemTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  fix: { marginTop: 8, height: 34, paddingHorizontal: 16, borderRadius: radii.tile, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  fixText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.brandPrimary },
  copy: { marginTop: 28, height: 50, borderRadius: radii.round, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  copyText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.brandPrimary },
  note: { marginTop: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted, textAlign: "center" },
}));
