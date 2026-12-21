// 9/12 (maquette validée par Malo) : L'objet › « Installer le programme », pas à pas. Deux chemins : depuis le navigateur
// (le plus simple : la page /api/installer écrit le programme déjà compilé par le câble, avec Chrome ou Edge) ou avec
// Arduino IDE (les bibliothèques à copier, la partition marquée « Important », le fichier avec le code déjà dedans).
// En haut, l'état de l'objet : la page passe au vert toute seule quand il se connecte.
import Lucide from "@react-native-vector-icons/lucide";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Share, View } from "react-native";

import { haptic } from "@/src/a11y";
import { BACKEND } from "@/src/api";
import { Group, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PrimaryButton, Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

type Way = "web" | "arduino";
const LIBS = ["GxEPD2", "U8g2_for_Adafruit_GFX", "ArduinoJson", "WiFiManager"];

/** Un petit bouton en capsule (Envoyer, Copier, Voir où) */
function Pill({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const s = useStyles();
  return (
    <Pressable testID={testID} onPress={() => (haptic("select"), onPress())} style={({ pressed }) => [s.pill, pressed && { opacity: 0.6 }]}>
      <Text style={s.pillText}>{t(label)}</Text>
    </Pressable>
  );
}

/** « Copier » qui devient « Copié » un instant */
function CopyPill({ text, label = "Copier", testID }: { text: string; label?: string; testID?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(id);
  }, [done]);
  return <Pill testID={testID} label={done ? "Copié" : label} onPress={() => Clipboard.setStringAsync(text).then(() => setDone(true))} />;
}

function Step({ n, title, sub, done, children, important }: { n: number; title: string; sub?: string; done?: boolean; children?: React.ReactNode; important?: boolean }) {
  const s = useStyles();
  return (
    <View style={s.step} testID={`install-step-${n}`}>
      <View style={[s.num, { backgroundColor: done ? ink.green : ink.blue }]}>
        {done ? <Lucide name="check" size={15} color={ink.white} /> : <Text style={s.numText}>{n}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <Text style={s.stepTitle}>{t(title)}</Text>
          {important ? (
            <View style={s.warn}>
              <Text style={s.warnText}>{t("Important")}</Text>
            </View>
          ) : null}
        </View>
        {sub ? <Text style={s.stepSub}>{t(sub)}</Text> : null}
        {children ? <View style={s.actions}>{children}</View> : null}
      </View>
    </View>
  );
}

/** « Il te faut » : une ligne de Réglages, avec son icône (ou l'objet dans son petit cadre en noyer) */
function Need({ icon, tint, title, sub, right }: { icon?: string; tint?: string; title: string; sub: string; right?: React.ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.need}>
      {icon ? (
        <View style={[s.icon, { backgroundColor: tint }]}>
          <Lucide name={icon as any} size={17} color={ink.white} />
        </View>
      ) : (
        <View style={s.walnut}>
          <View style={s.walnutScreen}>
            <Text style={s.walnutText}>19:29</Text>
          </View>
        </View>
      )}
      <View style={{ flex: 1, paddingVertical: 10 }}>
        <Text style={s.needTitle}>{t(title)}</Text>
        <Text style={s.needSub}>{t(sub)}</Text>
      </View>
      {right}
    </View>
  );
}

/** « Voir où » : le menu Outils d'Arduino, la bonne partition en vert */
function PartitionSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const s = useStyles();
  const line = (txt: string, on = false, dim = false) => (
    <Text style={[s.menuLine, on && s.menuOn, dim && { color: "#9AA0A6" }]} key={txt}>
      {txt}
    </Text>
  );
  return (
    <Sheet visible={visible} title={t("Choisir la partition")} onClose={onClose} grouped testID="install-partition">
      <View style={s.menu}>
        <View style={{ flexDirection: "row", gap: 14, marginBottom: 8 }}>
          {["Fichier", "Édition", "Croquis"].map((m) => (
            <Text key={m} style={s.menuHead}>{m}</Text>
          ))}
          <Text style={[s.menuHead, s.menuHeadOn]}>Outils</Text>
        </View>
        <View style={s.menuBox}>
          {line("Carte : « ESP32 Dev Module »")}
          {line("Port : « /dev/cu.usbserial »")}
          <Text style={[s.menuLine, { backgroundColor: ink.blue, color: ink.white }]}>Partition Scheme ›</Text>
        </View>
        <View style={[s.menuBox, { marginLeft: 56, marginTop: 6 }]}>
          {line("Default 4MB with spiffs", false, true)}
          {line("✓ Minimal SPIFFS (1.9MB APP with OTA)", true)}
          {line("Huge APP (3MB No OTA)", false, true)}
        </View>
      </View>
      <Text style={s.sheetText}>
        {t("Une fois pour toutes : c’est ce qui laisse la place aux mises à jour par le Wi‑Fi. Si le nom diffère un peu, prends celui qui contient « with OTA ».")}
      </Text>
      <View style={{ marginTop: 16 }}>
        <PrimaryButton testID="install-partition-done" label={t("C’est fait")} onPress={onClose} />
      </View>
    </Sheet>
  );
}

export default function InstallerPage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const [way, setWay] = useState<Way>("web");
  const [where, setWhere] = useState(false);
  const code = m.device?.device_id ?? "";
  const vd = m.v?.device;
  const linked = !!vd?.paired && vd.online !== false;
  const page = `${BACKEND}/api/installer${code ? `?code=${code}` : ""}`;
  const sketch = `${BACKEND}/api/esp32/sketch/${code}`;

  // tant que l'objet n'est pas relié, on regarde toutes les 5 s s'il vient de se connecter
  useEffect(() => {
    if (linked) return;
    const id = setInterval(() => m.refresh?.(), 5000);
    return () => clearInterval(id);
  }, [linked]);

  const share = (url: string) => Share.share({ message: url, url }).catch(() => undefined);

  return (
    <SubPage title="Installer le programme" testID="settings-installer">
      {/* l'état de l'objet : la page passe au vert toute seule */}
      <View style={[s.status, { backgroundColor: g.card }]} testID="install-status">
        {linked ? (
          <>
            <View style={s.statusTop}>
              <View style={[s.okBadge]}>
                <Lucide name="check" size={16} color={ink.white} />
              </View>
              <Text style={s.statusTitle}>{t("L’objet est relié")}</Text>
            </View>
            <Text style={s.statusSub}>{m.device?.firmware_version ? `${t("Version")} ${m.device.firmware_version}` : t("Il se connecte au serveur.")}</Text>
            <PrimaryButton testID="install-next" label={t("Choisir ce qu’il affiche")} onPress={() => router.push("/dashboard" as any)} />
          </>
        ) : (
          <>
            <View style={s.statusTop}>
              <ActivityIndicator size="small" color={colors.muted} />
              <Text style={s.statusTitle}>{t("En attente de l’objet…")}</Text>
            </View>
            <Text style={s.statusSub}>{t("Suis les étapes : cette page passe au vert dès que l’objet se connecte.")}</Text>
          </>
        )}
      </View>

      <View style={{ marginTop: 22 }}>
        <Segmented<Way>
          testID="install-way"
          value={way}
          onChange={setWay}
          options={[
            { value: "web", label: t("Depuis le navigateur") },
            { value: "arduino", label: t("Avec Arduino") },
          ]}
        />
        {/* V14 (inventaire 3) : plus de phrase sous le choix, les étapes en dessous disent déjà tout */}
      </View>

      {way === "web" ? (
        <>
          <Group title="Il te faut">
            <Need icon="laptop" tint={TINT.gray} title="Un ordinateur" sub="Avec Chrome ou Edge" />
            <Need icon="usb" tint={TINT.orange} title="Le câble USB‑C" sub="Branché directement, sans hub" />
            <Need
              title="L’objet"
              sub={linked ? "Relié" : "Pas encore relié"}
              right={<View style={[s.dot, { backgroundColor: linked ? ink.green : ink.orange }]} />}
            />
          </Group>
          <Group title="Étapes">
            <Step n={1} title="Sur l’ordinateur, ouvre la page d’installation" sub="Safari et Firefox ne savent pas parler à l’objet.">
              <Pill testID="install-send-link" label="M’envoyer le lien" onPress={() => share(page)} />
              <CopyPill testID="install-copy-link" text={page} />
            </Step>
            <Step n={2} title="Branche l’objet à l’ordinateur" />
            <Step n={3} title="Clique « Installer », choisis le port" sub="Une minute environ." />
            <Step n={4} title="Rejoins le Wi‑Fi « OptiGo » avec ce téléphone" sub={code ? `${t("Choisis ton Wi‑Fi et tape ton code :")} ${code}` : "Choisis ton Wi‑Fi et tape ton code."} done={linked}>
              {code ? <CopyPill testID="install-copy-code" text={code} label="Copier le code" /> : null}
            </Step>
          </Group>
        </>
      ) : (
        <>
          <Group title="Étapes">
            <Step n={1} title="Installe Arduino IDE" sub="Gratuit, sur arduino.cc." />
            <Step n={2} title="Ajoute la carte « esp32 »" sub="Outils › Carte › Gestionnaire de cartes › esp32 (Espressif)." />
            <Step n={3} title="Ajoute les 4 bibliothèques" sub="Outils › Gérer les bibliothèques, puis cherche :">
              {LIBS.map((l) => (
                <View key={l} style={s.lib}>
                  <Text style={s.libName}>{l}</Text>
                  <CopyPill text={l} />
                </View>
              ))}
            </Step>
            <Step n={4} important title="Choisis la partition" sub="Outils › Partition Scheme › « Minimal SPIFFS ». Sans ça, pas de mises à jour par le Wi‑Fi.">
              <Pill testID="install-where" label="Voir où" onPress={() => setWhere(true)} />
            </Step>
            <Step n={5} title="Télécharge le programme" sub="Il contient déjà ton code d’appairage.">
              <Pill testID="install-send-file" label="M’envoyer le fichier" onPress={() => share(sketch)} />
              <CopyPill text={sketch} label="Copier le lien" />
            </Step>
            <Step n={6} title="Branche l’objet, clique sur ➜ (Téléverser)" />
            <Step n={7} title="Rejoins le Wi‑Fi « OptiGo » avec ce téléphone" sub="Choisis ton Wi‑Fi : c’est fini." done={linked} />
          </Group>
        </>
      )}
      <PartitionSheet visible={where} onClose={() => setWhere(false)} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  status: { marginTop: 16, borderRadius: radii.card, padding: 16, gap: 12 },
  statusTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  okBadge: { width: 26, height: 26, borderRadius: radii.round, backgroundColor: ink.green, alignItems: "center", justifyContent: "center" },
  statusTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  statusSub: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted },
  step: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  num: { width: 26, height: 26, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginTop: 1 },
  numText: { fontFamily: fonts.bold, fontSize: fs.text, color: ink.white },
  stepTitle: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: fs.body, lineHeight: 21, color: c.onSurface },
  stepSub: { marginTop: 2, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  pill: { height: 32, paddingHorizontal: 14, borderRadius: radii.round, backgroundColor: "rgba(10,132,255,0.14)", alignItems: "center", justifyContent: "center" },
  pillText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.blue },
  warn: { borderRadius: radii.round, paddingHorizontal: 9, paddingVertical: 2, backgroundColor: "rgba(255,149,0,0.16)" },
  warnText: { fontFamily: fonts.bold, fontSize: fs.small, color: ink.orangeText },
  lib: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.round, backgroundColor: c.surfaceTertiary, paddingLeft: 12, paddingRight: 3, height: 38 },
  libName: { fontFamily: "monospace", fontSize: fs.small, color: c.onSurface },
  need: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 56 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  walnut: { width: 44, height: 30, borderRadius: 7, backgroundColor: "#5A3E2B", padding: 3 },
  walnutScreen: { flex: 1, borderRadius: 4, backgroundColor: ink.white, alignItems: "center", justifyContent: "center" },
  walnutText: { fontFamily: fonts.bold, fontSize: fs.micro, color: ink.black },
  needTitle: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  needSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  dot: { width: 9, height: 9, borderRadius: radii.round },
  menu: { backgroundColor: "#2B2D31", borderRadius: radii.tile, padding: 12 },
  menuHead: { fontFamily: fonts.regular, fontSize: fs.small, color: "#9AA0A6" },
  menuHeadOn: { color: ink.white, backgroundColor: ink.blue, borderRadius: 5, paddingHorizontal: 6, overflow: "hidden" },
  menuBox: { backgroundColor: "#3A3C41", borderRadius: 8, paddingVertical: 4, overflow: "hidden" },
  menuLine: { fontFamily: fonts.regular, fontSize: fs.small, color: "#E6E6E6", paddingHorizontal: 12, paddingVertical: 5 },
  menuOn: { backgroundColor: ink.green, color: ink.white, fontFamily: fonts.bold },
  sheetText: { marginTop: 14, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.onSurface },
}));
