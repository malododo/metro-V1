// Réglages de l'écran › Veille et nuit (10.0 : « Veille » et la nuit d'« Affichage » réunies en une page).
// En haut, la frise de la journée : les heures calmes, le fond noir du soir au matin, le jour, et l'heure qu'il est.
// Puis la nuit (heures calmes, horloge de nuit, fond noir, capteur de lumière), la veille (écran allumé, pause) et
// l'absence (voyage). L'ancien chemin /reglages/nuit mène ici.
import { useState } from "react";
import { View } from "react-native";

import { Group, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { SwitchRow } from "@/src/components/SettingsKit";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { ColorScheme, fonts, makeStyles, useTheme } from "@/src/theme";
import { tomorrow as nextDay } from "@/src/dates";
import { useMetro } from "@/src/useMetro";

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const longDate = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00`);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
const toMin = (hm: string | null | undefined) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hm ?? "");
  return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null;
};
// une plage « 23:00 → 6:00 » sur la frise de 0 h à 24 h : un ou deux morceaux (elle passe minuit)
const pct = (x: number) => `${Math.round(x * 1000) / 1000}%` as `${number}%`;
const pieces = (a: number | null, b: number | null): [number, number][] => (a == null || b == null || a === b ? [] : a < b ? [[a, b]] : [[a, 1440], [0, b]]);

// Les couleurs de la frise : elles informent (la nuit, le fond noir, le jour), en clair comme en sombre
const STRIP: Record<ColorScheme, { day: string; dark: string; quiet: string; now: string }> = {
  light: { day: "#FFF1CC", dark: "#DCD6FA", quiet: "#2B2D5C", now: "#111111" },
  dark: { day: "#4A3F22", dark: "#3D3566", quiet: "#8E8CF0", now: "#FFFFFF" },
};

function DayStrip({ quiet, dark, now, status }: { quiet: [number, number][]; dark: [number, number][]; now: number; status: string | null }) {
  const s = useStyles();
  const g = useGrouped();
  const { scheme } = useTheme();
  const c = STRIP[scheme];
  const bar = (r: [number, number], color: string, key: string) => <View key={key} style={[s.seg, { left: pct((r[0] / 1440) * 100), width: pct(((r[1] - r[0]) / 1440) * 100), backgroundColor: color }]} />;
  return (
    <View style={[s.stripCard, { backgroundColor: g.card }]} testID="sleep-day-strip">
      {status ? <Text style={s.stripStatus}>{status}</Text> : null}
      <View style={[s.strip, { backgroundColor: c.day }, status ? { opacity: 0.45 } : null]}>
        {dark.map((r, i) => bar(r, c.dark, `d${i}`))}
        {quiet.map((r, i) => bar(r, c.quiet, `q${i}`))}
        <View style={[s.now, { left: pct((now / 1440) * 100), backgroundColor: c.now }]} />
      </View>
      <View style={s.hours}>
        {["0 h", "6 h", "12 h", "18 h", "24 h"].map((h) => (
          <Text key={h} style={s.hour}>
            {h}
          </Text>
        ))}
      </View>
      <View style={s.legend}>
        {[
          [c.quiet, "Heures calmes"],
          ...(dark.length ? [[c.dark, "Fond noir"]] : []),
          [c.day, "Jour"],
        ].map(([color, label]) => (
          <View key={label} style={s.legendItem}>
            <View style={[s.legendDot, { backgroundColor: color }]} />
            <Text style={s.legendText}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function SleepSettings() {
  const s = useStyles();
  const m = useMetro();
  const [open, setOpen] = useState(false);
  const [trip, setTrip] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const p = m.profile;
  const d = m.device;
  const sun = m.v?.sun;
  const left = m.v?.pause_minutes_left ?? null;
  const awayUntil = d?.away_until ?? null;
  const away = !!awayUntil && new Date(`${awayUntil}T06:00:00`).getTime() > Date.now();
  const tomorrow = nextDay();
  const qs = p?.quiet_start ?? "00:00";
  const qe = p?.quiet_end ?? "06:00";
  const darkOn = d?.auto_dark === "sun";
  const nowD = new Date();
  const status = away ? t(`En voyage jusqu’au ${longDate(awayUntil!)}`) : left != null ? t(`En pause encore ${left} min`) : p?.toggles.screen === false ? t("Écran éteint") : null;

  return (
    <SubPage title="Veille et nuit" testID="settings-sleep" lead="Quand l’écran se repose, ce qu’il montre la nuit, et la pause pendant un voyage.">
      <DayStrip
        quiet={pieces(toMin(qs), toMin(qe))}
        dark={darkOn ? pieces(toMin(sun?.set) ?? 18 * 60, toMin(sun?.rise) ?? 7 * 60) : []}
        now={nowD.getHours() * 60 + nowD.getMinutes()}
        status={status}
      />

      <Group
        title="La nuit"
        footer={`${t("Pendant les heures calmes, l’écran se repose : il affiche « en veille », ou l’horloge de nuit si vous la gardez.")}${darkOn && sun ? ` ${t(`Ce soir : fond noir de ${sun.set} à ${sun.rise}, d’après le soleil chez vous.`)}` : ""}`}
      >
        <Row testID="quiet-hours-row" icon="moon" tint={TINT.indigo} label="Heures calmes" value={`${qs} – ${qe}`} onPress={() => setOpen(true)} />
        <SwitchRow
          icon="clock"
          tint={TINT.indigo}
          label="Horloge la nuit"
          sub="L’heure et la météo de demain pendant les heures calmes"
          value={p?.night_mode ?? true}
          onChange={(x) => m.patchProfile({ night_mode: x })}
          testID="toggle-night-mode"
        />
        <SwitchRow
          icon="sunset"
          tint={TINT.indigo}
          label="Fond noir la nuit"
          sub="Du coucher au lever du soleil"
          value={darkOn}
          onChange={(x) => m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" })}
          testID="auto-dark"
        />
        <SwitchRow
          icon="lightbulb"
          tint={TINT.yellow}
          label="Capteur de lumière"
          sub="Fond noir quand la pièce est sombre"
          value={!!d?.light_sensor}
          onChange={(x) => m.patchDevice({ light_sensor: x }, { light_sensor: x })}
          testID="light-sensor"
        />
      </Group>

      <Group title="Veille" footer="Une pause met l’écran en veille puis il reprend tout seul. Le réveil reste actif.">
        <SwitchRow icon="power" tint={TINT.green} label="Écran allumé" value={!!p?.toggles.screen} onChange={(x) => m.setToggle("screen", x)} testID="toggle-screen" />
        {left != null ? (
          <Row testID="pause-resume" icon="play" tint={TINT.orange} label="Reprendre maintenant" sub={`En pause encore ${left} min`} onPress={() => m.pause(0)} chevron={false} />
        ) : (
          <MenuRow
            testID="pause"
            icon="pause"
            tint={TINT.orange}
            label="Pause"
            value={0}
            valueLabel="Choisir"
            options={[
              { value: 30, label: "30 minutes" },
              { value: 60, label: "1 heure" },
              { value: 180, label: "3 heures" },
              { value: 480, label: "8 heures", sub: "Une nuit ou une journée" },
            ]}
            onChange={(min) => m.pause(min)}
          />
        )}
      </Group>

      <Group
        title="Absence"
        footer={away ? "L’écran affiche « Bon voyage » et la date du retour. Il se rallume tout seul ce matin-là." : "Pendant un voyage, l’écran s’éteint et affiche la date de votre retour. Il se rallume seul ce matin-là."}
      >
        {away ? (
          <>
            <Row testID="away-active" icon="plane" tint={TINT.teal} label="En voyage" sub={`De retour le ${longDate(awayUntil!)}`} onPress={() => { setBack(awayUntil); setTrip(true); }} />
            <Row icon="house" tint={TINT.green} testID="away-end" label="Je suis rentré" chevron={false} onPress={() => m.patchDevice({ away_until: null }, { away_until: "" })} />
          </>
        ) : (
          <Row testID="away-start" icon="plane" tint={TINT.teal} label="Je pars en voyage" onPress={() => { setBack(null); setTrip(true); }} />
        )}
        <SwitchRow icon="alarm-clock" tint={TINT.red} label="Garder les réveils" sub="Sinon, ils se taisent pendant l’absence" value={!!d?.away_alarms} onChange={(x) => m.patchDevice({ away_alarms: x }, { away_alarms: x })} testID="away-alarms" />
      </Group>

      <Text style={s.note}>{t("L’encre garde l’image sans courant : l’objet ne consomme presque rien la nuit. Capteur de lumière : une photorésistance sur la broche A2 de l’objet (voir le guide de montage).")}</Text>

      <Sheet visible={trip} title="Retour le…" onClose={() => setTrip(false)} testID="away-sheet">
        <View style={{ gap: 16 }}>
          <MonthGrid value={back} onChange={setBack} min={tomorrow} testID="away-date" />
          <PrimaryButton
            testID="away-save"
            label={back ? `Jusqu’au ${longDate(back)}` : "Choisissez le jour du retour"}
            disabled={!back}
            onPress={() => {
              if (!back) return;
              m.patchDevice({ away_until: back }, { away_until: back });
              setTrip(false);
            }}
          />
        </View>
      </Sheet>

      <QuietHoursSheet
        visible={open}
        start={qs}
        end={qe}
        onClose={() => setOpen(false)}
        onSave={(a, b) => {
          setOpen(false);
          m.patchProfile({ quiet_start: a, quiet_end: b });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  stripCard: { marginTop: 18, borderRadius: 22, padding: 16, gap: 8 },
  stripStatus: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  strip: { height: 34, borderRadius: 10, overflow: "hidden", position: "relative" },
  seg: { position: "absolute", top: 0, bottom: 0 },
  now: { position: "absolute", top: 0, bottom: 0, width: 2, marginLeft: -1 },
  hours: { flexDirection: "row", justifyContent: "space-between" },
  hour: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 3, borderWidth: 0.5, borderColor: c.border },
  legendText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  note: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
