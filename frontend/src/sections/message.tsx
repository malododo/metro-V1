// Accueil › Messages : un mot sur l'écran (pour un moment ou sans fin), un message qui revient chaque matin,
// les derniers envoyés, et une pensée du jour quand rien d'autre n'est écrit.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { DAY_LETTERS, DEFAULT_DAILY, DailyMessage } from "@/src/api";
import { countdown } from "@/src/components/EinkClock";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { EmptyScreen } from "@/src/components/LitPreview";
import { OptionSheet } from "@/src/components/OptionSheet";
import { Sheet } from "@/src/components/Sheet";
import { SwipeRow } from "@/src/components/SwipeRow";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { t } from "@/src/i18n";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { PrimaryButton } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const IDEAS = ["Bonne journée !", "Pense aux clés", "À ce soir", "Courage pour aujourd’hui", "Bon appétit", "Je t’aime", "Prends un parapluie", "Bisous"];
const untilMidnight = () => {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return Math.max(1, Math.round((d.getTime() - Date.now()) / 60000));
};

// V14 (point 7) : « Tout effacer » demande une confirmation, en bas de l'écran comme sur iPhone (maquette : le message,
// « Tout effacer » en rouge, puis « Annuler » à part)
function ClearSheet({ visible, count, onClose, onClear }: { visible: boolean; count: number; onClose: () => void; onClear: () => void }) {
  const { colors, scheme } = useTheme();
  const card = scheme === "dark" ? "rgba(44,44,46,0.98)" : "rgba(246,246,248,0.98)";
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.32)", justifyContent: "flex-end", padding: 10, paddingBottom: 34 }} onPress={onClose} testID="recent-clear-sheet">
        <View style={{ backgroundColor: card, borderRadius: radii.tile, overflow: "hidden" }}>
          <View style={{ paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: colors.muted, textAlign: "center" }}>
              {count > 1 ? t(`Effacer les ${count} messages récents ?`) : t("Effacer le message récent ?")}
              {"\n"}
              {t("Ils seront aussi oubliés par le serveur.")}
            </Text>
          </View>
          <Pressable onPress={onClear} style={{ height: 57, alignItems: "center", justifyContent: "center" }} testID="recent-clear-confirm">
            <Text style={{ fontFamily: fonts.regular, fontSize: fs.heading, color: ink.red }}>{t("Tout effacer")}</Text>
          </Pressable>
        </View>
        <Pressable onPress={onClose} style={{ marginTop: 8, height: 57, borderRadius: radii.tile, backgroundColor: scheme === "dark" ? ink.nightCard : ink.white, alignItems: "center", justifyContent: "center" }} testID="recent-clear-cancel">
          <Text style={{ fontFamily: fonts.semibold, fontSize: fs.heading, color: colors.brandPrimary }}>{t("Annuler")}</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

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
  // V14 (point 7, maquette gardée le 13/12) : un message glissé vers la gauche, ou « Tout effacer », disparaît tout de
  // suite de la liste et le serveur l'oublie aussi (il ne revient pas sur un autre téléphone)
  const [gone, setGone] = useState<string[]>([]);
  const [askClear, setAskClear] = useState(false);
  // V14 (vidéo du 23/12 : effacés, puis revenus en rouvrant la page) : la liste de l'écran, à jour dès qu'on efface, passe avant
  // celle de l'accueil, relue quelques secondes plus tard. « Tout effacer » compte et efface aussi ceux qui ne tiennent pas ici.
  const all = (d?.message_history ?? m.v?.message_history ?? []).filter((h) => h !== msg?.text && !gone.includes(h));
  const history = all.slice(0, 5);
  const forget = (h: string) => {
    setGone((g) => [...g, h]);
    m.patchDevice({ message_forget: [h] } as any, { message_history: (d?.message_history ?? []).filter((x) => x !== h) } as any);
  };
  const forgetAll = () => {
    setGone((g) => [...g, ...all]);
    m.patchDevice({ message_forget_all: true } as any, { message_history: [] } as any);
  };

  // 9/12 (maquette A choisie par Malo) : l'écran entier en petit, qui suit ce que l'on tape ; une seule carte pour écrire
  // (champ, idées, Durée et Signer en deux capsules, le bouton) ; les récents ; les messages automatiques en bas
  const typed = text.trim();
  const sig = sign && name ? ` — ${name}` : "";
  const view = m.v
    ? ({ ...m.v, message: typed ? { ...(m.v.message ?? {}), text: `${typed}${sig}`.slice(0, 80), minutes_left: 60 } : m.v.message } as typeof m.v)
    : null;
  const durLabel = DURATIONS.find((x) => x.value === dur)?.short ?? "3 h";
  const [durOpen, setDurOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [noName, setNoName] = useState(false);

  return (
    <SubPage title="Messages" testID="settings-message">
      {/* l'écran en petit : le mot que l'on tape y apparaît tout de suite, sur son trait */}
      <View style={{ marginTop: 16 }}>
        <WalnutFrame testID="message-preview">
          <AfterTransition height={0} placeholder={<EmptyScreen />}>
            <EinkPreview view={view as any} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
          </AfterTransition>
        </WalnutFrame>
      </View>
      {msg?.text && !typed ? (
        <View style={s.onScreen} testID="message-active">
          <View style={[s.dot, { backgroundColor: ink.green }]} />
          <Text style={s.onScreenText} numberOfLines={1}>
            {msg.daily
              ? t("Message de chaque jour")
              : msg.forever
                ? t("Sur l’écran jusqu’à ce que vous l’effaciez")
                : `${t("Sur l’écran encore")} ${countdown(msg.minutes_left ?? 0).replace("dans ", "")}${msg.sender ? ` · ${msg.sender}` : ""}`}
          </Text>
          {!msg.daily ? (
            <Pressable testID="message-clear" hitSlop={10} onPress={m.clearMessage}>
              <Text style={s.clear}>{t("Effacer")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null /* V14 (inventaire 2) : plus de phrase d'aide sous l'aperçu, il se comprend tout seul */}

      <View style={[s.card, { backgroundColor: g.card }]}>
        <TextInput
          testID="message-input"
          value={text}
          onChangeText={(v: string) => setText(v.slice(0, 80))}
          placeholder="Un mot pour la maison…"
          placeholderTextColor={colors.muted}
          style={[s.input, { backgroundColor: g.page }]}
          returnKeyType="send"
          onSubmitEditing={() => send()}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
          {IDEAS.map((idea) => (
            <Pressable key={idea} onPress={() => setText(idea)} style={[s.chip, { backgroundColor: g.page }]}>
              <Text style={s.chipText}>{t(idea)}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={s.opts}>
          <Pressable testID="message-duration" onPress={() => setDurOpen(true)} style={[s.opt, { backgroundColor: g.page }]} accessibilityRole="button" accessibilityLabel={`${t("Durée")} : ${t(durLabel)}`}>
            <Lucide name="timer" size={16} color={colors.onSurface} />
            <Text style={s.optText}>{t(durLabel)}</Text>
            <Lucide name="chevron-down" size={14} color={colors.muted} />
          </Pressable>
          <Pressable
            testID="message-sign"
            onPress={() => (name ? setSign(!sign) : setNoName((x) => !x))}
            style={[s.opt, { backgroundColor: sign && name ? "rgba(10,132,255,0.14)" : g.page }]}
            accessibilityRole="switch"
            accessibilityState={{ checked: sign && !!name }}
          >
            <Lucide name="pen-line" size={16} color={sign && name ? ink.blue : colors.onSurface} />
            <Text style={[s.optText, sign && name ? { color: ink.blue } : null]}>{sign && name ? `${t("Signé")} « ${name} »` : t("Signer")}</Text>
          </Pressable>
        </View>
        {noName && !name ? <Text style={s.noName}>{t("Votre prénom : Réglages › Famille")}</Text> : null}
        <PrimaryButton testID="message-send" label="Afficher sur l’écran" disabled={!typed} onPress={() => send()} />
      </View>

      {history.length ? (
        <Group title="Récents" action={{ label: "Tout effacer", onPress: () => setAskClear(true), testID: "recent-clear" }}>
          {history.map((h, i) => (
            <SwipeRow key={h} label="Supprimer" icon="trash-2" width={124} onRemove={() => forget(h)} testID={`recent-${i}`}>
              <Row label={h} clip onPress={() => send(h)} right={<Lucide name="arrow-up" size={18} color={ink.blue} />} />
            </SwipeRow>
          ))}
        </Group>
      ) : null}

      <Group title="Automatique">
        <Row icon="repeat" tint={TINT.teal} testID="daily-open" label="Message de chaque jour" value={daily.enabled ? `${daily.start} – ${daily.end}` : "Non"} onPress={() => setDailyOpen(true)} />
        <ToggleRow icon="quote" tint={TINT.indigo} label="Pensée du jour" value={!!d?.quote_of_day} onChange={(x) => m.patchDevice({ quote_of_day: x }, { quote_of_day: x })} testID="quote-toggle" />
      </Group>

      <ClearSheet
        visible={askClear}
        count={all.length}
        onClose={() => setAskClear(false)}
        onClear={() => {
          setAskClear(false);
          forgetAll();
        }}
      />

      <OptionSheet
        visible={durOpen}
        title={t("Durée")}
        value={dur}
        options={DURATIONS.map((x) => ({ value: x.value, label: t(x.label) }))}
        onClose={() => setDurOpen(false)}
        onSelect={(v) => (setDur(v), setDurOpen(false))}
        testID="message-duration-sheet"
      />

      <Sheet visible={dailyOpen} title={t("Message de chaque jour")} onClose={() => setDailyOpen(false)} grouped testID="daily-sheet">
        <Group footer="Le message revient tout seul sur cette plage, les jours choisis. Un message envoyé passe avant.">
          <ToggleRow icon="repeat" tint={TINT.teal} label="Message de chaque jour" value={daily.enabled} onChange={(x) => setDaily({ enabled: x })} testID="daily-toggle" />
          {daily.enabled ? (
            <>
              <View style={s.compose}>
                <TextInput
                  testID="daily-input"
                  value={dailyText}
                  onChangeText={(v: string) => setDailyText(v.slice(0, 80))}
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
      </Sheet>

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

const DURATIONS = [
  { value: "30", label: "30 minutes", short: "30 min" },
  { value: "60", label: "1 heure", short: "1 h" },
  { value: "180", label: "3 heures", short: "3 h" },
  { value: "480", label: "8 heures", short: "8 h" },
  { value: "night", label: "Jusqu’à ce soir", short: "Ce soir" },
  { value: "0", label: "Sans fin", short: "Sans fin" },
];

const useStyles = makeStyles((c) => ({
  onScreen: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginHorizontal: 6 },
  dot: { width: 8, height: 8, borderRadius: radii.round },
  onScreenText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  clear: { fontFamily: fonts.medium, fontSize: fs.text, color: c.error },
  card: { marginTop: 16, borderRadius: radii.card, padding: 14, gap: 12 },
  opts: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  opt: { height: 34, borderRadius: radii.round, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  optText: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  noName: { marginTop: -4, marginHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  compose: { padding: 12, gap: 10 },
  input: { minHeight: 44, borderRadius: radii.chip, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radii.round, justifyContent: "center" },
  chipText: { fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface },
  sendRow: { padding: 12 },
  days: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10 },
  day: { width: 36, height: 36, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
}));
