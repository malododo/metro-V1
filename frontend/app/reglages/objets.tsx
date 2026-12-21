// Réglages › Mes écrans : plusieurs objets (entrée, chambre, bureau…) réglés depuis le même téléphone.
// 10.0 : « Supprimer définitivement » efface l'écran pour de bon (serveur, compte, ce téléphone) ; la feuille dit avant
// exactement ce qui va disparaître, et l'objet revient à l'écran d'association à sa prochaine connexion.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { countLabel, useAccount } from "@/src/account";
import { ApiError, deleteScreen, DeviceTraces, fetchTraces, forgetMyDevice, MyDevice, newDevice, PinError, renameMyDevice, switchDevice, useDevice, useMyDevices, useScreenStates } from "@/src/api";
import { GlassButton } from "@/src/components/GlassButton";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, radii, fs, ink } from "@/src/theme";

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
  const g = useGrouped();
  const { data: states } = useScreenStates();
  const onlineOf = (id: string): boolean | null => {
    const st = states?.[id];
    return st && st.online != null ? !!st.online : null;
  };
  const saveName = () => {
    if (info && name.trim() && name.trim() !== info.name) renameMyDevice(info.id, name.trim()).then(() => refetch()).catch(() => undefined);
  };

  const go = async (id: string) => {
    if (id === cur) return;
    await switchDevice(id);
    router.replace("/");
  };

  return (
    <SubPage
      title="Mes écrans"
      back="Accueil"
      testID="settings-screens"
      lead="Tous vos OptiGo : ceux de ce téléphone, et ceux de vos proches."
      // V14 (maquette B6) : « Ajouter un écran » devient le « + » en haut à droite
      right={<GlassButton testID="screen-add" icon="plus" size={24} tint={colors.brandPrimary} label={t("Ajouter un écran")} onPress={() => setAdding(true)} />}
    >
      <Group title="Sur ce téléphone" footer="Chaque écran garde son trajet, ses réveils et son affichage. Touchez-en un pour le régler ; ⓘ pour son nom et son code.">
        {list.map((d) => (
          <Pressable key={d.id} testID={`screen-${d.id}`} onPress={() => go(d.id)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <View style={[s.icon, { backgroundColor: d.id === cur ? TINT.blue : TINT.gray }]}>
              <Lucide name="monitor" size={19} color={ink.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{d.name}</Text>
              {/* V13 (10/12, maquette v13-reglages-5) : le point vert « Connecté » (ou gris « En veille »), puis l'écran réglé */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                {onlineOf(d.id) != null ? <View style={{ width: 7, height: 7, borderRadius: radii.round, backgroundColor: onlineOf(d.id) ? ink.green : ink.gray }} /> : null}
                {/* V14 (QA-04) : sur deux lignes au besoin (en 360 points, « réglé en ce … » était coupé) */}
                <Text style={[s.sub, { flexShrink: 1 }]} numberOfLines={2}>
                  {[onlineOf(d.id) == null ? null : t(onlineOf(d.id) ? "Connecté" : "En veille"), d.id === cur ? t("réglé en ce moment") : `${t("code")} ${d.id}`].filter(Boolean).join(" · ")}
                </Text>
              </View>
            </View>
            {d.id === cur ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            <Pressable testID={`screen-info-${d.id}`} hitSlop={10} onPress={() => setInfo(d)}>
              <Lucide name="info" size={22} color={colors.brandPrimary} />
            </Pressable>
          </Pressable>
        ))}
      </Group>

      <Group title="Chez un proche">
        <Row testID="screen-join-row" icon="qr-code" tint={TINT.purple} label="Rejoindre l’écran d’un proche" sub="Avec son code ou son QR code" onPress={() => router.push("/reglages/partage-rejoindre" as any)} />
      </Group>

      {/* V13 (10/12, maquette v13-reglages-5) : son nom (gardé dès qu'on le change), son code ; Régler cet écran,
          Partager avec un proche ; Retirer cet écran (la feuille dit d'abord ce qui part avec lui) */}
      <Sheet visible={!!info} title={info?.name ?? t("Écran")} onClose={() => (saveName(), setInfo(null))} grouped testID="screen-info-sheet">
        <View style={{ gap: 8, paddingHorizontal: 16 }}>
          <TextInput
            testID="screen-name"
            value={name}
            onChangeText={(x: string) => setName(x.slice(0, 30))}
            onBlur={saveName}
            onSubmitEditing={saveName}
            returnKeyType="done"
            placeholder={t("Nom (Entrée, Chambre…)")}
            placeholderTextColor={colors.muted}
            style={[s.input, { backgroundColor: g.card }]}
          />
          <Text style={s.code}>{`${t("Code d’appairage")} : ${info?.id ?? ""}`}</Text>
        </View>
        <Group>
          <Row testID="screen-open" icon="settings" tint={TINT.blue} label="Régler cet écran" onPress={() => info && (saveName(), setInfo(null), info.id === cur ? router.push("/mon-ecran") : go(info.id))} />
          <Row testID="screen-share" icon="users" tint={TINT.purple} label="Partager avec un proche" onPress={() => info && (saveName(), setInfo(null), info.id === cur ? router.push("/reglages/partage" as any) : switchDevice(info.id).then(() => router.push("/reglages/partage" as any)))} />
        </Group>
        <Group>
          <Row testID="screen-delete" label="Retirer cet écran" danger chevron={false} onPress={() => info && (setDoomed(info), setInfo(null))} />
        </Group>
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
        <Text style={{ fontFamily: fonts.semibold, fontSize: fs.body, color: colors.brandPrimary }}>{t("Annuler")}</Text>
      </Pressable>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  bin: { width: 64, height: 64, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  delTitle: { fontFamily: fonts.semibold, fontSize: fs.title, color: c.onSurface, textAlign: "center", letterSpacing: -0.3 },
  delLine: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  delText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.onSurface },
  redBtn: { marginTop: 18, height: 52, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  redBtnText: { fontFamily: fonts.semibold, fontSize: fs.body, color: ink.white },
  row: { minHeight: 66, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 34, height: 34, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  input: { minHeight: 48, borderRadius: radii.chip, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  code: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, paddingHorizontal: 4 },
  card: { borderRadius: radii.card, padding: 16, gap: 10, backgroundColor: c.surfaceSecondary },
  cardTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  cardText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted },
}));
