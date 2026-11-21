// Réglages › Code PIN : un code à 4 chiffres pour que personne ne règle l'écran sans vous, même avec son code d'appairage.
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { ensureDeviceId, getPin, setPin, updateDevice, useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PinPad } from "@/src/components/PinPad";
import { Sheet } from "@/src/components/Sheet";
import { fonts, makeStyles, radii } from "@/src/theme";

type Step = null | { first?: string; remove?: boolean };

export default function PinSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { data: device, refetch } = useDevice();
  const on = !!device?.pin_set;
  const [step, setStep] = useState<Step>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const apply = async (code: string) => {
    const id = await ensureDeviceId();
    const before = await getPin(id);
    try {
      await updateDevice({ new_pin: code });
      await setPin(id, code);
      await refetch();
      setStep(null);
      setDone(code ? "Code activé" : "Code retiré");
      return true;
    } catch {
      await setPin(id, before);
      setErr("Enregistrement impossible");
      return false;
    }
  };

  const onCode = async (code: string) => {
    setErr(null);
    if (step?.remove) {
      if (code !== (await getPin(await ensureDeviceId()))) {
        setErr("Code incorrect");
        return false;
      }
      return apply("");
    }
    if (!step?.first) {
      setStep({ first: code });
      return true;
    }
    if (code !== step.first) {
      setStep({});
      setErr("Les deux codes sont différents");
      return false;
    }
    return apply(code);
  };

  return (
    <SubPage title="Code PIN" testID="settings-pin">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={s.icon}>
          <Lucide name={on ? "lock" : "lock-open"} size={26} color="#FFFFFF" />
        </View>
        <Text style={s.heroTitle}>{on ? "L’écran est protégé" : "Protégez votre écran"}</Text>
        <Text style={s.heroText}>
          {on
            ? "Un téléphone qui rejoint l’objet doit saisir le code une fois. Ceux déjà reliés le gardent en mémoire."
            : "Sans le code, personne ne peut voir ni régler l’écran, même en connaissant son code d’appairage."}
        </Text>
      </View>

      <Group footer={done ?? "Après 10 codes faux, l’objet refuse tout essai pendant 10 minutes."}>
        {on ? (
          <>
            <Row testID="pin-change" icon="key-round" tint={TINT.blue} label="Changer le code" onPress={() => { setErr(null); setStep({}); }} />
            <Row testID="pin-remove" label="Retirer le code" danger chevron={false} onPress={() => { setErr(null); setStep({ remove: true }); }} />
          </>
        ) : (
          <Row testID="pin-enable" icon="lock" tint={TINT.gray} label="Choisir un code" onPress={() => { setErr(null); setStep({}); }} />
        )}
      </Group>

      <Sheet visible={!!step} title="" onClose={() => setStep(null)} testID="pin-sheet">
        <View style={{ paddingBottom: 12 }}>
          {step ? (
            <PinPad
              key={step.first ? "confirm" : step.remove ? "remove" : "first"}
              title={step.remove ? "Confirmez le retrait" : step.first ? "Confirmez le code" : "Nouveau code"}
              sub={step.remove ? "Saisissez le code actuel." : "4 chiffres, faciles à retenir pour la famille."}
              error={err}
              onDone={onCode}
            />
          ) : null}
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: radii.card, padding: 20, alignItems: "center", gap: 10 },
  icon: { width: 56, height: 56, borderRadius: 15, backgroundColor: TINT.green, alignItems: "center", justifyContent: "center" },
  heroTitle: { fontFamily: fonts.bold, fontSize: 21, letterSpacing: -0.4, color: c.onSurface, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.muted, textAlign: "center" },
}));
