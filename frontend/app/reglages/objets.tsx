// Réglages › Mes écrans : plusieurs objets (entrée, chambre, bureau…) réglés depuis le même téléphone.
// 10.0 : « Supprimer définitivement » efface l'écran pour de bon (serveur, compte, ce téléphone) ; la feuille dit avant
// exactement ce qui va disparaître, et l'objet revient à l'écran d'association à sa prochaine connexion.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { countLabel, useAccount } from "@/src/account";
import { ApiError, deleteScreen, DeviceTraces, fetchTraces, forgetMyDevice, MyDevice, newDevice, PinError, renameMyDevice, switchDevice, useDevice, useMyDevices } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

export default function MyScreens() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const { data: list = [], refetch } = useMyDevices();
  const [info, setInfo] = useState<MyDevice | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  // V11 (D21) : « Relier mon écran » à la fin de la présentation ouvre directement l'ajout
  const { add: addParam } = useLocalSearchParams<{ add?: string }>();
  useEffect(() => {
    if (addParam) setAdding(true);
  }, [addParam]);
  const [newName, setNewName] = useState("");
  const [doomed, setDoomed] = useState<MyDevice | null>(null);
  useEffect(() => setName(info?.name ?? ""), [info]);
  const cur = device?.device_id;

  const go = async (id: string) => {
    if (id === cur) return;
    await switchDevice(id);
    router.replace("/");
  };

  return (
    <SubPage title="Mes écrans" back="Accueil" testID="settings-screens" lead="Tous vos OptiGo : ceux de ce téléphone, et ceux de vos proches.">
      <Group title="Sur ce téléphone" footer="Chaque écran garde son trajet, ses réveils et son affichage. Touchez-en un pour le régler.">
        {list.map((d) => (
          <Pressable key={d.id} testID={`screen-${d.id}`} onPress={() => go(d.id)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <View style={[s.icon, { backgroundColor: d.id === cur ? TINT.blue : TINT.gray }]}>
              <Lucide name="monitor" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{d.name}</Text>
              <Text style={s.sub}>{d.id === cur ? `Réglé en ce moment · ${d.id}` : `Code ${d.id}`}</Text>
            </View>
            {d.id === cur ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            <Pressable testID={`screen-info-${d.id}`} hitSlop={10} onPress={() => setInfo(d)}>
              <Lucide name="info" size={22} color={colors.brandPrimary} />
            </Pressable>
          </Pressable>
        ))}
        <Row testID="screen-add" icon="plus" tint={TINT.blue} label="Ajouter un écran" chevron={false} onPress={() => setAdding(true)} />
      </Group>

      <Sheet visible={!!info} title="Écran" onClose={() => setInfo(null)} testID="screen-info-sheet">
        <View style={{ gap: 14 }}>
          <TextInput testID="screen-name" value={name} onChangeText={(t: string) => setName(t.slice(0, 30))} placeholder="Nom (Entrée, Chambre…)" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: colors.surfaceSecondary }]} />
          <Text style={s.code}>Code d’appairage : {info?.id}</Text>
          <PrimaryButton
            testID="screen-rename"
            label="Enregistrer"
            disabled={!name.trim()}
            onPress={async () => {
              if (info) await renameMyDevice(info.id, name);
              await refetch();
              setInfo(null);
            }}
          />
          {info && info.id !== cur ? (
            <Pressable
              testID="screen-forget"
              style={{ alignSelf: "center", padding: 8 }}
              onPress={async () => {
                await forgetMyDevice(info.id);
                await refetch();
                setInfo(null);
              }}
            >
              <Text style={{ fontFamily: fonts.regular, fontSize: 16, color: colors.error }}>Oublier sur ce téléphone</Text>
            </Pressable>
          ) : null}
          {info ? (
            <Pressable testID="screen-delete" style={{ alignSelf: "center", padding: 8 }} onPress={() => (setDoomed(info), setInfo(null))}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.error }}>{t("Supprimer définitivement…")}</Text>
            </Pressable>
          ) : null}
        </View>
      </Sheet>

      <DeleteSheet
        screen={doomed}
        onClose={() => setDoomed(null)}
        onDone={async (next) => {
          setDoomed(null);
          await refetch();
          if (next) router.replace("/");
        }}
      />

      <Sheet visible={adding} title="Ajouter un écran" onClose={() => setAdding(false)} testID="screen-add-sheet">
        <View style={{ gap: 14 }}>
          <View style={s.card}>
            <Text style={s.cardTitle}>Un nouvel objet</Text>
            <Text style={s.cardText}>Un nouveau code d’appairage, puis le choix du trajet. Téléversez ensuite son programme (Réglages › Programme de l’objet).</Text>
            <TextInput testID="screen-new-name" value={newName} onChangeText={(t: string) => setNewName(t.slice(0, 30))} placeholder="Nom (Chambre, Bureau…)" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: colors.surface }]} />
            <PrimaryButton
              testID="screen-new"
              label="Créer"
              disabled={!newName.trim()}
              onPress={async () => {
                await newDevice(newName.trim());
                setAdding(false);
                router.replace("/");
              }}
            />
          </View>
          <Row testID="screen-join" icon="qr-code" tint={TINT.purple} label="Rejoindre l’écran d’un proche" sub="Avec son code ou son QR code" onPress={() => { setAdding(false); router.push("/reglages/partage-rejoindre" as any); }} />
        </View>
      </Sheet>
    </SubPage>
  );
}

// Ce que la feuille sait de l'écran : ce que le serveur a compté, ou rien (« local ») s'il ne l'a jamais connu (404) ou
// l'a déjà effacé (410) — il ne reste alors qu'à l'oublier sur ce téléphone.
export type Traces = DeviceTraces & { local?: boolean };
const LOCAL_ONLY: Traces = { places: 0, lines: 0, widgets: 0, alarms: 0, birthdays: 0, photo: false, drawing: false, sound: false, members: 0, shares: 0, accounts: 0, google: false, paired: false, online: null, minutes_ago: null, can_delete: true, local: true };

// « Supprimer « Cuisine » ? » : ce qui part avec l'écran, compté par le serveur, puis un seul bouton rouge
function DeleteSheet({ screen, onClose, onDone }: { screen: MyDevice | null; onClose: () => void; onDone: (next: string | null) => void }) {
  const { data: acc } = useAccount();
  const [tr, setTr] = useState<Traces | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setTr(null);
    setErr(null);
    setBusy(false);
    if (!screen) return;
    let live = true;
    fetchTraces(screen.id)
      .then((x) => live && setTr(x))
      .catch((e) => {
        if (!live) return;
        const st = e instanceof ApiError ? e.status : 0;
        if (st === 404 || st === 410) setTr(LOCAL_ONLY);
        else setErr(t(e instanceof PinError ? "Cet écran est protégé par un code à 4 chiffres." : "Impossible de joindre le serveur. Réessayez dans un instant."));
      });
    return () => {
      live = false;
    };
  }, [screen]);
  const go = async () => {
    if (!screen) return;
    setBusy(true);
    setErr(null);
    try {
      onDone(await deleteScreen(screen.id));
    } catch {
      setErr(t("La suppression n’a pas abouti. Rien n’a été effacé ; réessayez."));
    } finally {
      setBusy(false);
    }
  };
  return <DeleteSheetView name={screen ? screen.name.trim() || screen.id : ""} visible={!!screen} signedIn={!!acc} tr={tr} err={err} busy={busy} onGo={go} onClose={onClose} />;
}

// La feuille elle-même (sans réseau) : ce qui va disparaître, l'avertissement, le bouton rouge
export function DeleteSheetView({ name, visible, signedIn = true, tr, err, busy, onGo, onClose }: { name: string; visible: boolean; signedIn?: boolean; tr: Traces | null; err: string | null; busy: boolean; onGo: () => void; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const n = (k: number, one: string, many: string) => (k ? countLabel(k, one, many) : null);
  const content = tr
    ? [n(tr.places, "lieu", "lieux"), n(tr.lines, "ligne", "lignes"), n(tr.widgets, "case", "cases"), n(tr.alarms, "réveil", "réveils"), n(tr.birthdays, "anniversaire", "anniversaires"), tr.photo ? t("la photo") : null, tr.drawing ? t("le dessin") : null, tr.sound ? t("le son du réveil") : null].filter(Boolean).join(["zh", "ja"].includes(getLang()) ? "、" : ", ")
    : "";
  // Rien sur le serveur (« local ») : seulement oublié ici. L'objet ne revient à l'écran d'association que s'il s'est déjà connecté.
  const lines = tr
    ? ([
        t(signedIn ? "Retiré de votre compte et de ce téléphone" : "Retiré de ce téléphone"),
        tr.local ? null : content ? t(`Effacé du serveur : ${content}`) : t("Effacé du serveur, avec tous ses réglages"),
        tr.members + tr.shares > 0 ? t("Les personnes qui le suivent ne le verront plus") : null,
        tr.google ? t("Le lien avec Google est coupé") : null,
        tr.paired ? t("L’objet revient à l’écran d’association") : null,
      ].filter(Boolean) as string[])
    : [];
  return (
    <Sheet visible={visible} title="" onClose={onClose} testID="screen-delete-sheet">
      <View style={{ alignItems: "center", gap: 10 }}>
        <View style={[s.bin, { backgroundColor: colors.error + "1F" }]}>
          <Lucide name="trash-2" size={28} color={colors.error} />
        </View>
        <Text style={s.delTitle}>{t(`Supprimer « ${name} » ?`)}</Text>
      </View>
      <View style={[s.card, { marginTop: 16 }]}>
        {tr ? (
          lines.map((l) => (
            <View key={l} style={s.delLine}>
              <Lucide name="check" size={17} color={colors.onSurface} />
              <Text style={s.delText}>{l}</Text>
            </View>
          ))
        ) : (
          <Text style={s.cardText}>{err ?? t("Calcul de ce qui sera effacé…")}</Text>
        )}
        <Text style={[s.cardText, { marginTop: 2 }]}>{t("On ne peut pas l’annuler.")}</Text>
      </View>
      {tr && !tr.can_delete ? <Text style={[s.code, { color: colors.error, marginTop: 10 }]}>{t("Connectez-vous au compte qui a relié cet écran pour le supprimer.")}</Text> : null}
      {err && tr ? <Text style={[s.code, { color: colors.error, marginTop: 10 }]}>{err}</Text> : null}
      <PressableScale
        testID="screen-delete-confirm"
        disabled={!tr || !tr.can_delete || busy}
        onPress={onGo}
        scaleTo={0.97}
        style={[s.redBtn, { backgroundColor: colors.error, opacity: !tr || !tr.can_delete ? 0.4 : 1 }]}
      >
        <Text style={s.redBtnText}>{busy ? t("Suppression…") : t("Supprimer définitivement")}</Text>
      </PressableScale>
      <Pressable testID="screen-delete-cancel" onPress={onClose} style={{ alignSelf: "center", padding: 12 }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.brandPrimary }}>{t("Annuler")}</Text>
      </Pressable>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  bin: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  delTitle: { fontFamily: fonts.semibold, fontSize: 22, color: c.onSurface, textAlign: "center", letterSpacing: -0.3 },
  delLine: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  delText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface },
  redBtn: { marginTop: 18, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  redBtnText: { fontFamily: fonts.semibold, fontSize: 17, color: "#FFFFFF" },
  row: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  input: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  code: { fontFamily: fonts.regular, fontSize: 14, color: c.muted, paddingHorizontal: 4 },
  card: { borderRadius: radii.card, padding: 16, gap: 10, backgroundColor: c.surfaceSecondary },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  cardText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.muted },
}));
