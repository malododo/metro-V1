// Réglages › Temps de marche : on le mesure pour de vrai. « Je pars » à la porte, « Je suis sur le quai » en arrivant.
// Le chrono continue même si l'appli est fermée en route (l'heure de départ est gardée sur le téléphone).
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const KEY = "walk_measure_start";

export default function WalkMeasure() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const p = m.profile;
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<number | null>(null); // secondes
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    storage.getItem(KEY, 0).then((v) => Number(v) > 0 && setStart(Number(v)));
  }, []);
  useEffect(() => {
    if (!start) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [start]);

  const estimated = p ? Math.max(1, p.walk_auto + p.walk_adjust) : 0;
  const go = async () => {
    const t = Date.now();
    await storage.setItem(KEY, t);
    setResult(null);
    setSaved(false);
    setNow(t);
    setStart(t);
  };
  const arrive = async () => {
    if (!start) return;
    setResult(Math.round((Date.now() - start) / 1000));
    setStart(null);
    await storage.removeItem(KEY);
  };
  const cancel = async () => {
    setStart(null);
    await storage.removeItem(KEY);
  };
  const minutes = result != null ? Math.max(1, Math.ceil(result / 60)) : 0;
  const save = () => {
    if (!p) return;
    m.patchProfile({ walk_adjust: minutes - p.walk_auto });
    setSaved(true);
  };

  const elapsed = start ? Math.max(0, Math.floor((now - start) / 1000)) : result ?? 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <SubPage title="Temps de marche" back="Trajets" testID="settings-walk">
      <View style={[s.card, { backgroundColor: g.card }]}>
        <Text style={s.station} numberOfLines={1}>
          {p?.line ? `${p.line.code} · ` : ""}
          {p?.station?.name ?? "Votre station"}
        </Text>
        <Text style={[s.clock, !start && result == null && { color: colors.border }]} testID="walk-clock">
          {clock}
        </Text>
        <Text style={s.hint}>
          {start
            ? "Marchez comme d’habitude. Touchez le bouton une fois sur le quai."
            : result != null
              ? `${minutes} min jusqu’au quai${minutes !== estimated ? ` (estimé : ${estimated} min)` : ", comme estimé"}`
              : "Touchez « Je pars » en fermant la porte de chez vous."}
        </Text>
        {start ? (
          <>
            <PrimaryButton testID="walk-arrive" label="Je suis sur le quai" onPress={arrive} />
            <Text style={s.cancel} onPress={cancel} testID="walk-cancel">
              Annuler
            </Text>
          </>
        ) : result != null ? (
          saved ? (
            <View style={s.done}>
              <Lucide name="circle-check" size={20} color={TINT.green} />
              <Text style={s.doneText}>Enregistré : l’écran compte {minutes} min de marche</Text>
            </View>
          ) : (
            <>
              <PrimaryButton testID="walk-save" label={`Utiliser ${minutes} min`} onPress={save} />
              <Text style={s.cancel} onPress={go}>
                Recommencer
              </Text>
            </>
          )
        ) : (
          <PrimaryButton testID="walk-go" label="Je pars" onPress={go} />
        )}
      </View>

      <Group title="Pour « Partir dans »" footer="Votre marge s’ajoute à ce temps pour calculer « Partir dans … ». Elle se règle dans Trajet.">
        <Row icon="footprints" tint={TINT.teal} label="Temps utilisé" value={`${estimated} min`} />
        {p && p.walk_adjust !== 0 ? <Row icon="rotate-ccw" tint={TINT.blue} testID="walk-reset" label="Revenir à l’estimation" value={`${Math.max(1, p.walk_auto)} min`} chevron={false} onPress={() => m.patchProfile({ walk_adjust: 0 })} /> : null}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginTop: 20, borderRadius: 16, padding: 20, gap: 12, alignItems: "stretch" },
  station: { fontFamily: fonts.medium, fontSize: 15, color: c.muted, textAlign: "center" },
  clock: { fontFamily: fonts.bold, fontSize: 72, letterSpacing: -2, color: c.onSurface, textAlign: "center", fontVariant: ["tabular-nums"] },
  hint: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center", marginBottom: 6 },
  cancel: { fontFamily: fonts.regular, fontSize: 16, color: c.brandPrimary, textAlign: "center", paddingVertical: 6 },
  done: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 8 },
  doneText: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
}));
