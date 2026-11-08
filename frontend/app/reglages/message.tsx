// Accueil › Messages : un mot sur l'écran (pour un moment ou sans fin), un message qui revient chaque matin,
// les derniers envoyés, et une pensée du jour quand rien d'autre n'est écrit.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { DAY_LETTERS, DEFAULT_DAILY, DailyMessage } from "@/src/api";
import { countdown } from "@/src/components/EinkClock";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { PrimaryButton } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const IDEAS = ["Bonne journée !", "Pense aux clés", "À ce soir", "Courage pour aujourd’hui", "Bon appétit", "Je t’aime", "Prends un parapluie", "Bisous"];
const untilMidnight = () => {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return Math.max(1, Math.round((d.getTime() - Date.now()) / 60000));
};

export default function MessageSettings() {
  const router = useRouter();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const d = m.device;
  const msg = m.v?.message ?? d?.message ?? null;
  const [text, setText] = useState("");
  const [dur, setDur] = useState<string>("180");
  const [sign, setSign] = useState(false);
  const [name, setName] = useState("");
  const [hours, setHours] = useState(false);
  const daily: DailyMessage = { ...DEFAULT_DAILY, ...(d?.message_daily ?? {}) };
  const [dailyText, setDailyText] = useState(daily.text);
  useEffect(() => {
    storage.getItem("member_name", "").then((v: unknown) => typeof v === "string" && setName(v));
  }, []);
  useEffect(() => setDailyText(daily.text), [daily.text]);

  const minutesOf = (v: string) => (v === "night" ? untilMidnight() : Number(v));
  const send = (t = text) => {
    const body = t.trim();
    if (!body) return;
    const full = sign && name ? `${body} — ${name}`.slice(0, 80) : body;
    m.sendMessage(full, minutesOf(dur), sign ? name : "");
    setText("");
  };
  const setDaily = (p: Partial<DailyMessage>) => {
    const next = { ...daily, ...p };
    m.patchDevice({ message_daily: next }, { message_daily: next });
  };
  const history = (m.v?.message_history ?? d?.message_history ?? []).filter((h) => h !== msg?.text).slice(0, 5);

  return (
    <SubPage title="Messages" testID="settings-message">
      {/* aperçu : le mot posé sur le trait, comme sur l'écran */}
      <View style={[s.preview, { backgroundColor: g.card }]}>
        <View style={s.rule} />
        <Text style={[s.previewText, { backgroundColor: g.card }]} numberOfLines={1}>
          {text.trim() || msg?.text || "Votre message, ici"}
        </Text>
      </View>

      {msg?.text ? (
        <Group title="Sur l’écran">
          <Row
            testID="message-active"
            icon="message-square"
            tint={TINT.green}
            label={msg.text}
            sub={msg.daily ? "Message de chaque jour" : msg.forever ? "Jusqu’à ce que vous l’effaciez" : `Encore ${countdown(msg.minutes_left ?? 0).replace("dans ", "")}${msg.sender ? ` · de ${msg.sender}` : ""}`}
          />
          {!msg.daily ? <Row testID="message-clear" label="Effacer de l’écran" danger chevron={false} onPress={m.clearMessage} /> : null}
        </Group>
      ) : null}

      <Group title="Nouveau message">
        <View style={s.compose}>
          <TextInput
            testID="message-input"
            value={text}
            onChangeText={(t: string) => setText(t.slice(0, 80))}
            placeholder="Un mot pour la maison…"
            placeholderTextColor={colors.muted}
            style={[s.input, { backgroundColor: g.page }]}
            returnKeyType="send"
            onSubmitEditing={() => send()}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            {IDEAS.map((idea) => (
              <Pressable key={idea} onPress={() => setText(idea)} style={[s.chip, { backgroundColor: g.page }]}>
                <Text style={s.chipText}>{idea}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        <MenuRow
          testID="message-duration"
          icon="timer"
          tint={TINT.orange}
          label="Durée"
          value={dur}
          options={[
            { value: "30", label: "30 minutes" },
            { value: "60", label: "1 heure" },
            { value: "180", label: "3 heures" },
            { value: "480", label: "8 heures" },
            { value: "night", label: "Jusqu’à ce soir", sub: "Effacé à minuit" },
            { value: "0", label: "Sans fin", sub: "Jusqu’à ce que vous l’effaciez" },
          ]}
          onChange={setDur}
        />
        <ToggleRow icon="pen-line" tint={TINT.purple} label="Signer" sub={name ? `« — ${name} » à la fin` : "Votre prénom : Réglages › Famille"} value={sign && !!name} onChange={setSign} testID="message-sign" />
        <View style={s.sendRow}>
          <PrimaryButton testID="message-send" label="Afficher sur l’écran" disabled={!text.trim()} onPress={() => send()} />
        </View>
      </Group>

      <Group title="Dessin" footer="Un petit dessin du bout du doigt, affiché sur l’écran pour un moment.">
        <Row testID="message-drawing" icon="pencil" tint={TINT.yellow} label="Envoyer un dessin" onPress={() => router.push("/reglages/dessin")} />
      </Group>

      {history.length ? (
        <Group title="Récents" footer="Touchez un message pour le renvoyer.">
          {history.map((h) => (
            <Row key={h} label={h} onPress={() => send(h)} right={<Lucide name="send" size={17} color={colors.brandPrimary} />} />
          ))}
        </Group>
      ) : null}

      <Group title="Chaque jour" footer="Le message revient tout seul sur cette plage, les jours choisis. Un message envoyé passe avant.">
        <ToggleRow icon="repeat" tint={TINT.teal} label="Message de chaque jour" value={daily.enabled} onChange={(x) => setDaily({ enabled: x })} testID="daily-toggle" />
        {daily.enabled ? (
          <>
            <View style={s.compose}>
              <TextInput
                testID="daily-input"
                value={dailyText}
                onChangeText={(t: string) => setDailyText(t.slice(0, 80))}
                onEndEditing={() => setDaily({ text: dailyText.trim() })}
                placeholder="Bonne journée !"
                placeholderTextColor={colors.muted}
                style={[s.input, { backgroundColor: g.page }]}
              />
            </View>
            <Row icon="clock" tint={TINT.orange} testID="daily-hours" label="Horaires" value={`${daily.start} – ${daily.end}`} onPress={() => setHours(true)} />
            <View style={s.days}>
              {DAY_LETTERS.map((l, i) => {
                const on = daily.days.includes(i);
                return (
                  <Pressable
                    key={i}
                    testID={`daily-day-${i}`}
                    onPress={() => setDaily({ days: on ? daily.days.filter((x) => x !== i) : [...daily.days, i].sort() })}
                    style={[s.day, { backgroundColor: on ? colors.brandPrimary : g.page }]}
                  >
                    <Text style={[s.dayText, on && { color: colors.onBrandPrimary }]}>{l}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}
      </Group>

      <Group title="Pensée du jour" footer="Une courte phrase, différente chaque jour, quand rien d’autre n’est écrit sur le trait.">
        <ToggleRow icon="quote" tint={TINT.indigo} label="Pensée du jour" value={!!d?.quote_of_day} onChange={(x) => m.patchDevice({ quote_of_day: x }, { quote_of_day: x })} testID="quote-toggle" />
      </Group>

      <QuietHoursSheet
        visible={hours}
        title="Message de chaque jour"
        description="Le message s’affiche sur cette plage, puis disparaît."
        start={daily.start}
        end={daily.end}
        onClose={() => setHours(false)}
        onSave={(a, b) => {
          setHours(false);
          setDaily({ start: a, end: b });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { marginTop: 18, borderRadius: 16, height: 74, justifyContent: "center", alignItems: "center", paddingHorizontal: 18 },
  rule: { position: "absolute", left: 18, right: 18, height: 2, backgroundColor: c.onSurface },
  previewText: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface, paddingHorizontal: 12, maxWidth: "80%" },
  compose: { padding: 12, gap: 10 },
  input: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: "center" },
  chipText: { fontFamily: fonts.regular, fontSize: 14, color: c.onSurface },
  sendRow: { padding: 12 },
  days: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10 },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
}));
