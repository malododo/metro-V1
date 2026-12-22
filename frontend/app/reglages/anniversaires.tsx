// Réglages › Anniversaires : la liste triée par date à venir, l'ajout en deux gestes (ou depuis les contacts),
// et comment l'objet l'affiche le jour venu (au réveil, toute la journée, ou jamais).
// 10.0 : le rappel du matin sur le téléphone se règle dans Réglages du téléphone › Notifications (un lien ici).
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { Birthday, BirthdayDisplay } from "@/src/api";
import {
  ageAt,
  ContactBirthday,
  contactBirthdays,
  dateLabel,
  DAYS_IN_MONTH,
  daysUntil,
  MONTHS,
  newBirthdayId,
  nextOccurrence,
  scheduleBirthdays,
  sortByNext,
  whenLabel,
} from "@/src/birthdays";
import { GlassButton } from "@/src/components/GlassButton";
import { Group, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Initials, Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, radii, fs, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const DISPLAY: { v: BirthdayDisplay; label: string; sub: string }[] = [
  { v: "wake", label: "Au réveil", sub: "Pendant une heure après votre réveil" },
  { v: "day", label: "Toute la journée", sub: "Sur le trait, jusqu’à minuit" },
  { v: "never", label: "Jamais", sub: "Seulement dans l’appli" },
];
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export default function BirthdaysSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const green = scheme === "dark" ? ink.greenNight : ink.greenText;
  const m = useMetro();
  const list = useMemo(() => sortByNext(m.device?.birthdays ?? []), [m.device?.birthdays]);
  const [edit, setEdit] = useState<Birthday | null>(null);
  // V10.5 : « + » de la carte d'anniversaire (page Agenda) : on arrive directement sur « Ajouter »
  const params = useLocalSearchParams<{ add?: string }>();
  useEffect(() => {
    if (params.add) setEdit({ id: newBirthdayId(), name: "", day: new Date().getDate(), month: new Date().getMonth() + 1, year: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.add]);
  const [importing, setImporting] = useState<ContactBirthday[] | null>(null);
  // V14 (BUG-21, maquette A) : la réponse s'écrit dans la ligne, à la même place : la page ne change jamais de hauteur
  const [importMsg, setImportMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const reading = useRef(false);

  const save = (next: Birthday[]) => {
    m.patchDevice({ birthdays: next }, { birthdays: next });
    scheduleBirthdays(next).catch(() => undefined);
  };
  const upsert = (b: Birthday) => {
    const all = m.device?.birthdays ?? [];
    save(all.some((x) => x.id === b.id) ? all.map((x) => (x.id === b.id ? b : x)) : [...all, b]);
    setEdit(null);
  };
  const remove = (id: string) => {
    save((m.device?.birthdays ?? []).filter((x) => x.id !== id));
    setEdit(null);
  };
  const openImport = async () => {
    if (reading.current) return; // un appui à la fois
    reading.current = true;
    const found = await contactBirthdays().finally(() => (reading.current = false));
    if (found === "denied") {
      setImportMsg({ text: "Accès refusé" });
      return Linking.openSettings().catch(() => undefined);
    }
    if (found === "error") return setImportMsg({ text: "Réessayez" });
    const have = new Set((m.device?.birthdays ?? []).map((b) => `${b.name.toLowerCase()}|${b.day}|${b.month}`));
    const fresh = found.filter((c) => !have.has(`${c.name.toLowerCase()}|${c.day}|${c.month}`));
    if (!fresh.length) return setImportMsg(found.length ? { text: "À jour", ok: true } : { text: "Aucune date" });
    setImportMsg(null);
    setImporting(fresh);
  };

  // l'accueil de la page : les 5 prochains (ou tous ceux du mois qui vient s'il y en a plus), le reste dans « Tous »
  const soon = useMemo(() => {
    const month = list.filter((b) => daysUntil(b) <= 31);
    return list.slice(0, Math.max(5, Math.min(month.length, 8)));
  }, [list]);
  const [all, setAll] = useState(false);
  // la liste complète, par mois à venir (« Novembre », « Décembre »…)
  const byMonth = useMemo(() => {
    const out: [string, Birthday[]][] = [];
    for (const b of list) {
      const d = nextOccurrence(b);
      const label = `${MONTHS[d.getMonth()][0].toUpperCase()}${MONTHS[d.getMonth()].slice(1)}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ""}`;
      const last = out[out.length - 1];
      if (last && last[0] === label) last[1].push(b);
      else out.push([label, [b]]);
    }
    return out;
  }, [list]);
  const next = list[0];
  const nextIn = next ? daysUntil(next) : 0;
  const nextDate = next ? nextOccurrence(next) : null;
  const nextAge = next && nextDate ? ageAt(next, nextDate) : null;

  return (
    <SubPage
      title="Anniversaires"
      testID="settings-birthdays"
      // V14 (maquette B5) : « Ajouter un anniversaire » devient le « + » en haut à droite
      right={<GlassButton testID="birthday-add" icon="plus" size={24} tint={colors.brandPrimary} label={t("Ajouter un anniversaire")} onPress={() => setEdit({ id: newBirthdayId(), name: "", day: new Date().getDate(), month: new Date().getMonth() + 1, year: null })} />}
    >
      {next && nextDate ? (
        <View style={[s.hero, { backgroundColor: g.card }]} testID="birthday-next">
          <View style={s.heroIcon}>
            <Lucide name="cake" size={26} color={ink.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.heroOver}>{nextIn === 0 ? "Aujourd’hui" : "Prochain anniversaire"}</Text>
            <Text style={s.heroName} numberOfLines={1}>
              {next.name}
            </Text>
            <Text style={s.heroSub}>
              {WEEKDAYS[nextDate.getDay()][0].toUpperCase() + WEEKDAYS[nextDate.getDay()].slice(1)} {dateLabel(next)}
              {nextAge ? ` · ${nextAge} ans` : ""}
            </Text>
          </View>
          <View style={s.countdown}>
            {nextIn === 0 ? <Lucide name="party-popper" size={28} color={TINT.pink} /> : <Text style={s.countNum}>{nextIn}</Text>}
            {nextIn ? <Text style={s.countUnit}>{nextIn > 1 ? "jours" : "jour"}</Text> : null}
          </View>
        </View>
      ) : (
        <View style={[s.hero, s.heroEmpty, { backgroundColor: g.card }]}>
          <View style={s.heroIcon}>
            <Lucide name="cake" size={26} color={ink.white} />
          </View>
          <Text style={s.emptyTitle}>N’oubliez plus un anniversaire</Text>
          <Text style={s.emptyText}>Le jour venu, « Anniversaire de Léa · 30 ans » s’écrit en petit sur l’écran, et votre téléphone vous le rappelle le matin.</Text>
        </View>
      )}

      <Group title={soon.length ? "Bientôt" : undefined}>
        {soon.map((b) => (
          <BirthdayRow key={b.id} b={b} onPress={() => setEdit(b)} />
        ))}
        {list.length > soon.length ? (
          <Row testID="birthday-all" icon="list" tint={TINT.pink} label="Tous les anniversaires" value={`${list.length}`} onPress={() => setAll(true)} />
        ) : null}
        <Row testID="birthday-import" icon="contact" tint={TINT.gray} label="Importer mes contacts" oneLine chevron={false} onPress={openImport} right={
          importMsg ? (
            <View style={s.answer} testID="birthday-import-answer">
              {importMsg.ok ? <Lucide name="check" size={17} color={green} /> : null}
              <Text style={[s.answerText, { color: importMsg.ok ? green : colors.muted }]} numberOfLines={1}>{t(importMsg.text)}</Text>
            </View>
          ) : undefined
        } />
      </Group>

      <Group title="Le jour venu" footer="Sur l’écran, l’anniversaire passe avant un rendez-vous de l’agenda. Les rappels sont programmés sur ce téléphone : chaque personne qui partage l’objet choisit les siens.">
        <MenuRow
          testID="birthday-display"
          icon="monitor"
          tint={TINT.blue}
          label="Sur l’écran"
          value={m.device?.birthday_display ?? "wake"}
          options={DISPLAY.map((d) => ({ value: d.v, label: d.label, sub: d.sub }))}
          onChange={(v) => m.patchDevice({ birthday_display: v }, { birthday_display: v })}
        />
        {/* V14 (point 9) : plus de notification le matin (le téléphone et Google Agenda le font déjà) : les anniversaires restent sur l'écran */}
      </Group>

      <Sheet visible={all} title={`Anniversaires · ${list.length}`} onClose={() => setAll(false)} testID="birthday-all-sheet">
        {byMonth.map(([label, items]) => (
          <View key={label} style={{ marginBottom: 6 }}>
            <Text style={s.monthSection}>{label}</Text>
            <View style={[s.monthCard, { backgroundColor: g.page }]}>
              {items.map((b) => (
                <BirthdayRow key={b.id} b={b} onPress={() => (setAll(false), setTimeout(() => setEdit(b), 350))} />
              ))}
            </View>
          </View>
        ))}
      </Sheet>
      <BirthdaySheet value={edit} existing={!!edit && (m.device?.birthdays ?? []).some((b) => b.id === edit.id)} onClose={() => setEdit(null)} onSave={upsert} onDelete={remove} />
      <ImportSheet
        list={importing}
        onClose={() => setImporting(null)}
        onAdd={(picked) => {
          save([...(m.device?.birthdays ?? []), ...picked.map(({ contactId: _c, ...b }) => b)].slice(0, 300));
          setImporting(null);
        }}
      />
    </SubPage>
  );
}

// Une personne : initiales, prénom, date (et l'âge qu'elle aura), dans combien de jours
function BirthdayRow({ b, onPress }: { b: Birthday; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const n = daysUntil(b);
  const age = ageAt(b, nextOccurrence(b));
  return (
    <Pressable testID={`birthday-${b.id}`} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <Initials name={b.name} tint={n === 0 ? TINT.pink : undefined} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.name} numberOfLines={1}>
          {b.name}
        </Text>
        <Text style={s.sub}>
          {dateLabel(b)}
          {age ? ` · ${age} ans` : ""}
        </Text>
      </View>
      <Text style={[s.when, n === 0 && { color: TINT.pink, fontFamily: fonts.semibold }]}>{whenLabel(n)}</Text>
    </Pressable>
  );
}

// Ajouter ou modifier : prénom, mois, jour, année facultative (pour l'âge)
function BirthdaySheet({ value, existing, onClose, onSave, onDelete }: { value: Birthday | null; existing: boolean; onClose: () => void; onSave: (b: Birthday) => void; onDelete: (id: string) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [b, setB] = useState<Birthday | null>(value);
  useEffect(() => setB(value), [value]);
  if (!b) return null;
  const maxDay = DAYS_IN_MONTH[b.month - 1];
  const setMonth = (mo: number) => setB({ ...b, month: mo, day: Math.min(b.day, DAYS_IN_MONTH[mo - 1]) });
  const day = Math.min(b.day, maxDay);
  const yearOk = !b.year || (b.year >= 1900 && b.year <= new Date().getFullYear());
  const ok = b.name.trim().length > 0 && yearOk;
  return (
    <Sheet visible={!!value} title={existing ? "Anniversaire" : "Nouvel anniversaire"} onClose={onClose} testID="birthday-sheet">
      <View style={{ gap: 16 }}>
        <TextInput
          testID="birthday-name"
          value={b.name}
          onChangeText={(t: string) => setB({ ...b, name: t.slice(0, 40) })}
          placeholder="Prénom"
          placeholderTextColor={colors.muted}
          autoFocus={!existing}
          style={[s.input, { backgroundColor: g.page }]}
        />
        <View style={s.monthHead}>
          <Text style={s.monthTitle} testID="birthday-month">
            {MONTHS[b.month - 1]}
          </Text>
          <View style={{ flexDirection: "row", gap: 18 }}>
            <Pressable testID="birthday-month-prev" hitSlop={10} onPress={() => setMonth(b.month === 1 ? 12 : b.month - 1)}>
              <Lucide name="chevron-left" size={22} color={colors.brandPrimary} />
            </Pressable>
            <Pressable testID="birthday-month-next" hitSlop={10} onPress={() => setMonth(b.month === 12 ? 1 : b.month + 1)}>
              <Lucide name="chevron-right" size={22} color={colors.brandPrimary} />
            </Pressable>
          </View>
        </View>
        <View style={s.days}>
          {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
            <Pressable key={d} testID={`birthday-day-${d}`} onPress={() => setB({ ...b, day: d })} style={s.dayCell}>
              <View collapsable={false} style={[s.dayDot, { backgroundColor: day === d ? colors.brandPrimary : "transparent" }]}>
                <Text style={[s.dayText, day === d && { color: colors.onBrandPrimary, fontFamily: fonts.semibold }]}>{d}</Text>
              </View>
            </Pressable>
          ))}
        </View>
        <TextInput
          testID="birthday-year"
          value={b.year ? String(b.year) : ""}
          onChangeText={(t: string) => {
            const y = parseInt(t.replace(/\D/g, "").slice(0, 4), 10);
            setB({ ...b, year: Number.isFinite(y) ? y : null });
          }}
          placeholder="Année de naissance (facultatif, pour l’âge)"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          style={[s.input, { backgroundColor: g.page }, !yearOk && { color: colors.error }]}
        />
        <PrimaryButton testID="birthday-save" label="Enregistrer" disabled={!ok} onPress={() => onSave({ ...b, name: b.name.trim(), day })} />
        {existing ? (
          <Pressable testID="birthday-delete" onPress={() => onDelete(b.id)} style={{ alignSelf: "center", padding: 8 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: fs.body, color: colors.error }}>Supprimer</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

// Import depuis les contacts : tout est coché, on décoche ce qu'on ne veut pas
function ImportSheet({ list, onClose, onAdd }: { list: ContactBirthday[] | null; onClose: () => void; onAdd: (b: ContactBirthday[]) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [off, setOff] = useState<string[]>([]);
  useEffect(() => setOff([]), [list]);
  if (!list) return null;
  const picked = list.filter((c) => !off.includes(c.id));
  return (
    <Sheet visible={!!list} title="Vos contacts" onClose={onClose} testID="birthday-import-sheet">
      <View style={{ gap: 14 }}>
        <View style={[s.importCard, { backgroundColor: g.page }]}>
          {list.map((c, i) => {
            const on = !off.includes(c.id);
            return (
              <Pressable key={c.id} onPress={() => setOff(on ? [...off, c.id] : off.filter((x) => x !== c.id))} style={[s.row, i < list.length - 1 && s.divider]}>
                <Initials name={c.name} />
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{c.name}</Text>
                  <Text style={s.sub}>{dateLabel(c)}</Text>
                </View>
                <Lucide name={on ? "circle-check" : "circle"} size={22} color={on ? colors.brandPrimary : colors.border} />
              </Pressable>
            );
          })}
        </View>
        <PrimaryButton testID="birthday-import-add" label={picked.length ? `Ajouter ${picked.length} anniversaire${picked.length > 1 ? "s" : ""}` : "Rien à ajouter"} disabled={!picked.length} onPress={() => onAdd(picked)} />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  answer: { flexDirection: "row", alignItems: "center", gap: 5 },
  answerText: { fontFamily: fonts.semibold, fontSize: fs.text },
  monthSection: { paddingHorizontal: 4, paddingTop: 10, paddingBottom: 6, fontFamily: fonts.semibold, fontSize: fs.text, color: c.muted },
  monthCard: { borderRadius: radii.card, overflow: "hidden" },
  hero: { marginTop: 20, borderRadius: radii.card, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 },
  heroEmpty: { flexDirection: "column", alignItems: "center", paddingVertical: 24, gap: 10 },
  heroIcon: { width: 52, height: 52, borderRadius: radii.tile, backgroundColor: TINT.pink, alignItems: "center", justifyContent: "center" },
  heroOver: { fontFamily: fonts.semibold, fontSize: fs.small, color: TINT.pink, textTransform: "uppercase", letterSpacing: 0.4 },
  heroName: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.4, color: c.onSurface, marginTop: 1 },
  heroSub: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: 1 },
  countdown: { alignItems: "center", minWidth: 52 },
  countNum: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -1, color: c.onSurface },
  countUnit: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: -2 },
  emptyTitle: { fontFamily: fonts.bold, fontSize: fs.heading, letterSpacing: -0.4, color: c.onSurface, textAlign: "center" },
  emptyText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted, textAlign: "center" },
  row: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  name: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  when: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  input: { minHeight: 48, borderRadius: radii.chip, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  monthTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, textTransform: "capitalize" },
  days: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: `${100 / 7}%`, height: 44, alignItems: "center", justifyContent: "center" },
  dayDot: { width: 38, height: 38, borderRadius: radii.round, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  importCard: { borderRadius: radii.card, overflow: "hidden" },
}));
