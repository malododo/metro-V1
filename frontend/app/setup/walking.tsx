import Lucide from "@react-native-vector-icons/lucide";
import { useQueryClient } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { GestureResponderEvent, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { haversine } from "@/src/geo";
import { PACE_LABEL, Pace, updateDevice, useDevice, walkMinutes } from "@/src/api";
import { PressableScale, PrimaryButton, Segmented, SetupScaffold } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export default function WalkingStep() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const [pace, setPace] = useState<Pace>(draft.pace);
  const [adjust, setAdjust] = useState(draft.walk_adjust);
  const [margin, setMargin] = useState(draft.margin);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trackW, setTrackW] = useState(0);
  // V14 (choix 1A) : à la toute première mise en route, un code PIN est proposé avant l'accueil
  const dev = useDevice().data;
  const [offerPin] = useState(() => draft.profileKey === "home" && !!dev && !dev.pin_set && !dev.profiles.home?.station);

  const station = draft.station;
  const addr = draft.address;
  if (!station || !addr || !draft.line) return <Redirect href="/" />;

  const distance = haversine(addr.lat, addr.lon, station.lat, station.lon);
  const auto = walkMinutes(distance, pace);
  const minutes = Math.max(1, auto + adjust);
  const work = draft.profileKey === "work";

  const setFromX = (e: GestureResponderEvent) => {
    if (!trackW) return;
    const x = Math.max(0, Math.min(trackW, e.nativeEvent.locationX));
    setMargin(Math.round((x / trackW) * 5));
  };

  const finish = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateDevice({
        profile_key: draft.profileKey,
        profile: {
          address: addr,
          station,
          line: draft.line,
          direction: draft.direction,
          both_directions: draft.both_directions,
          direction_group: draft.direction_group ?? [],
          place_id: draft.placeId ?? "home",
          walk_auto: auto,
          walk_adjust: minutes - auto,
          pace,
          margin,
        },
      });
      await updateDevice({ active_profile: draft.profileKey });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      if (offerPin) {
        router.replace("/setup/code" as any);
        return;
      }
      if (router.canDismiss()) router.dismissAll();
      router.replace("/dashboard");
    } catch {
      setError("Enregistrement impossible. Vérifiez votre connexion.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SetupScaffold
      testID="walking-screen"
      step={4}
      title="Temps de marche"
      description={`Un peu de temps pour rejoindre ${station.name}.`}
      footer={
        <View style={{ gap: 8 }}>
          {error ? (
            <Text style={s.error} testID="walking-error">
              {error}
            </Text>
          ) : null}
          <PrimaryButton testID="walking-finish-button" label="Terminer" loading={saving} onPress={finish} />
        </View>
      }
    >
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.duration}>
          <Text style={s.big} testID="walking-minutes">
            {minutes} min
          </Text>
          <Text style={s.status}>{adjust === 0 ? "Calculé automatiquement" : `Ajusté · calcul auto ${auto} min`}</Text>
          <View style={s.stepper}>
            <PressableScale
              testID="walking-minus-button"
              style={s.stepBtn}
              disabled={minutes <= 1}
              onPress={() => setAdjust(minutes - 1 - auto)}
            >
              <Lucide name="minus" size={22} color={colors.onSurface} />
            </PressableScale>
            <PressableScale testID="walking-plus-button" style={s.stepBtn} onPress={() => setAdjust(minutes + 1 - auto)}>
              <Lucide name="plus" size={22} color={colors.onSurface} />
            </PressableScale>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Text style={s.label}>Allure de marche</Text>
          <Segmented
            testID="walking-pace"
            value={pace}
            onChange={(p) => {
              setPace(p);
              setAdjust(0);
            }}
            options={(["relaxed", "normal", "fast"] as Pace[]).map((p) => ({ value: p, label: PACE_LABEL[p] }))}
          />
        </View>

        <View>
          <View style={s.marginRow}>
            <Text style={s.label}>Marge de sécurité</Text>
            <Text style={s.value} testID="walking-margin-value">
              {margin} min
            </Text>
          </View>
          <View
            testID="walking-margin-slider"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Marge de sécurité"
            accessibilityValue={{ min: 0, max: 5, now: margin, text: `${margin} min` }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={(e) =>
              setMargin((m) => Math.max(0, Math.min(5, m + (e.nativeEvent.actionName === "increment" ? 1 : -1))))
            }
            style={s.slider}
            onLayout={(e) => setTrackW(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={setFromX}
            onResponderMove={setFromX}
            onResponderTerminationRequest={() => false}
          >
            <View style={s.track} pointerEvents="none" />
            <View style={[s.fill, { width: (trackW * margin) / 5 }]} pointerEvents="none" />
            <View style={[s.knob, { left: Math.max(0, Math.min(trackW - 28, (trackW * margin) / 5 - 14)) }]} pointerEvents="none" />
          </View>
          <View style={s.marginRow}>
            <Text style={s.range}>0 min</Text>
            <Text style={s.range}>5 min</Text>
          </View>
        </View>

        <Text style={s.guidance} testID="walking-guidance">
          {work ? "Partez du travail " : "Partez de chez vous "}
          <Text style={{ fontFamily: fonts.semibold }}>{minutes + margin} min</Text> avant l’arrivée du métro.
        </Text>
      </ScrollView>
    </SetupScaffold>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 24 },
  duration: { alignItems: "center", gap: 8 },
  big: { fontFamily: fonts.semibold, fontSize: 80, lineHeight: 88, letterSpacing: -4, color: c.onSurface, textAlign: "center" },
  status: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  stepper: { flexDirection: "row", gap: 40, height: 56, alignItems: "center" },
  stepBtn: { width: 56, height: 48, borderRadius: radii.card, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  value: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  marginRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  slider: { height: 48, justifyContent: "center" },
  track: { position: "absolute", left: 0, right: 0, height: 4, borderRadius: radii.round, backgroundColor: c.border },
  fill: { position: "absolute", left: 0, height: 4, borderRadius: radii.round, backgroundColor: c.brandPrimary },
  knob: {
    position: "absolute",
    top: 10,
    width: 28,
    height: 28,
    borderRadius: radii.round,
    backgroundColor: c.sliderThumb,
    borderWidth: 2,
    borderColor: c.brandPrimary,
  },
  range: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  guidance: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 26, color: c.onSurface },
  error: { fontFamily: fonts.regular, fontSize: fs.text, color: c.error, textAlign: "center" },
}));
