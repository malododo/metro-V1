// Réglages › Compte : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone et les partager.
// Sans compte, tout marche aussi : les réglages restent sur le serveur, liés au code de chaque écran.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";

import { switchDevice, useDevice } from "@/src/api";
import { changePassword, deleteAccount, initials, login, logout, relinkThisPhone, renameAccount, signup, unlinkDevice, useAccount } from "@/src/account";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { PrimaryButton, Segmented } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const errText = (e: any) =>
  e?.status === 401 ? "E-mail ou mot de passe incorrect" : e?.status ? String(e.message) : "Pas de connexion au serveur : réessayez dans un instant.";

export default function AccountPage() {
  const { data: acc, isLoading } = useAccount();
  return (
    <SubPage title="Compte" testID="settings-account">
      {isLoading ? null : acc ? <Profile /> : <SignIn />}
    </SubPage>
  );
}

function Field({ icon, value, onChange, placeholder, secure, testID, keyboard }: { icon: string; value: string; onChange: (t: string) => void; placeholder: string; secure?: boolean; testID: string; keyboard?: "email-address" }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.field}>
      <Lucide name={icon as any} size={18} color={colors.muted} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        secureTextEntry={secure}
        autoCapitalize={keyboard || secure ? "none" : "words"}
        autoCorrect={false}
        keyboardType={keyboard ?? "default"}
        style={s.input}
      />
    </View>
  );
}

function SignIn() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = /\S+@\S+\.\S+/.test(email) && pw.length >= (mode === "signup" ? 8 : 1) && (mode === "login" || name.trim().length > 0);
  const go = async () => {
    setErr(null);
    setBusy(true);
    try {
      if (mode === "signup") await signup(email.trim(), pw, name.trim());
      else await login(email.trim(), pw);
      router.back();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.heroIcon, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="user-round" size={30} color={colors.onBrandPrimary} />
        </View>
        <Text style={s.heroTitle}>Votre compte Quai d’heure</Text>
        <Text style={s.heroText}>Vos écrans vous suivent sur un nouveau téléphone, et vous pouvez les partager avec vos proches par e-mail.</Text>
      </View>
      <View style={{ marginTop: 18 }}>
        <Segmented
          testID="account-mode"
          value={mode}
          onChange={(m) => (setMode(m), setErr(null))}
          options={[
            { value: "signup", label: "Créer un compte" },
            { value: "login", label: "Se connecter" },
          ]}
        />
      </View>
      <Group footer={err ?? (mode === "signup" ? "8 caractères minimum. Votre e-mail sert à vous connecter et à recevoir des partages." : undefined)}>
        {mode === "signup" ? <Field icon="user" value={name} onChange={(t) => setName(t.slice(0, 40))} placeholder="Prénom" testID="account-name" /> : null}
        <Field icon="mail" value={email} onChange={setEmail} placeholder="E-mail" keyboard="email-address" testID="account-email" />
        <Field icon="lock" value={pw} onChange={setPw} placeholder="Mot de passe" secure testID="account-password" />
      </Group>
      <View style={{ marginTop: 16 }}>
        <PrimaryButton testID="account-go" label={mode === "signup" ? "Créer mon compte" : "Me connecter"} disabled={!ok} loading={busy} onPress={go} />
      </View>
      <Text style={s.note}>Mot de passe oublié ? Écrivez-nous depuis Réglages › À propos. Vos écrans restent accessibles avec leur code.</Text>
    </>
  );
}

function Profile() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: acc } = useAccount();
  const { data: device } = useDevice();
  const [name, setName] = useState(acc?.name ?? "");
  const [pwSheet, setPwSheet] = useState(false);
  const [delSheet, setDelSheet] = useState(false);
  const [old, setOld] = useState("");
  const [nw, setNw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [synced, setSynced] = useState(false);
  if (!acc) return null;

  const savePw = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await changePassword(old, nw);
      setPwSheet(false);
      setOld("");
      setNw("");
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await deleteAccount(acc.email, old);
      setDelSheet(false);
      router.back();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.avatar, { backgroundColor: colors.brandPrimary }]}>
          <Text style={s.avatarText}>{initials(acc.name, acc.email)}</Text>
        </View>
        <Text style={s.heroTitle}>{acc.name || acc.email}</Text>
        <Text style={s.heroText}>{acc.email}</Text>
      </View>

      <Group title="Profil">
        <View style={s.field}>
          <View style={[s.tileIcon, { backgroundColor: TINT.orange }]}>
            <Lucide name="user" size={17} color="#FFFFFF" />
          </View>
          <TextInput
            testID="account-rename"
            value={name}
            onChangeText={(t: string) => setName(t.slice(0, 40))}
            onEndEditing={() => name.trim() && name.trim() !== acc.name && renameAccount(name.trim()).catch(() => undefined)}
            placeholder="Prénom"
            placeholderTextColor={colors.muted}
            style={s.input}
          />
        </View>
        <Row icon="mail" tint={TINT.blue} label="E-mail" value={acc.email} chevron={false} />
      </Group>

      <Group title="Mes écrans" footer="Touchez un écran pour l’afficher. Ceux de ce téléphone sont reliés au compte tout seuls.">
        {acc.devices.map((d) => (
          <Row
            key={d.id}
            testID={`account-device-${d.id}`}
            icon="monitor"
            tint={TINT.blue}
            label={d.name}
            value={d.id === device?.device_id ? "Affiché" : d.id}
            onPress={() => switchDevice(d.id).then(() => router.replace("/dashboard"))}
          />
        ))}
        <Row testID="account-relink" icon="refresh-cw" tint={TINT.gray} label="Relier les écrans de ce téléphone" value={synced ? "Fait" : undefined} chevron={false} onPress={() => relinkThisPhone().then(() => setSynced(true)).catch(() => undefined)} />
      </Group>

      {acc.shared.length ? (
        <Group title="Partagés avec moi">
          {acc.shared.map((d) => (
            <Row
              key={d.id}
              testID={`account-shared-${d.id}`}
              icon="users"
              tint={TINT.purple}
              label={d.name}
              sub={d.by ? `Partagé par ${d.by}` : undefined}
              onPress={() => switchDevice(d.id).then(() => router.replace("/dashboard"))}
              right={
                <Text
                  style={[s.action, { color: colors.error }]}
                  onPress={() =>
                    Alert.alert("Ne plus suivre cet écran ?", "Il disparaît de votre compte. La personne qui l’a partagé pourra vous le repartager.", [
                      { text: "Annuler", style: "cancel" },
                      { text: "Ne plus suivre", style: "destructive", onPress: () => unlinkDevice(d.id).catch(() => undefined) },
                    ])
                  }
                >
                  Retirer
                </Text>
              }
            />
          ))}
        </Group>
      ) : null}

      <Group>
        <Row testID="account-password" icon="key-round" tint={TINT.gray} label="Changer le mot de passe" onPress={() => (setMsg(null), setOld(""), setNw(""), setPwSheet(true))} />
        <Row testID="account-logout" icon="log-out" tint={TINT.gray} label="Se déconnecter" chevron={false} onPress={() => logout().then(() => router.back())} />
      </Group>
      <Group footer="Supprime le compte et ses liens. Les écrans gardent leurs réglages et restent accessibles avec leur code.">
        <Row testID="account-delete" label="Supprimer le compte" danger chevron={false} onPress={() => (setMsg(null), setOld(""), setDelSheet(true))} />
      </Group>

      <Sheet visible={pwSheet} title="Nouveau mot de passe" onClose={() => setPwSheet(false)} testID="account-password-sheet">
        <View style={[s.sheetCard, { backgroundColor: g.page }]}>
          <Field icon="lock" value={old} onChange={setOld} placeholder="Mot de passe actuel" secure testID="pw-old" />
          <Field icon="key-round" value={nw} onChange={setNw} placeholder="Nouveau (8 caractères minimum)" secure testID="pw-new" />
        </View>
        {msg ? <Text style={[s.note, { color: colors.error }]}>{msg}</Text> : null}
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="pw-save" label="Enregistrer" disabled={!old || nw.length < 8} loading={busy} onPress={savePw} />
        </View>
        <Text style={s.note}>Les autres téléphones connectés devront se reconnecter.</Text>
      </Sheet>
      <Sheet visible={delSheet} title="Supprimer le compte" onClose={() => setDelSheet(false)} testID="account-delete-sheet">
        <Text style={s.note}>Confirmez avec votre mot de passe. C’est définitif.</Text>
        <View style={[s.sheetCard, { backgroundColor: g.page }]}>
          <Field icon="lock" value={old} onChange={setOld} placeholder="Mot de passe" secure testID="del-password" />
        </View>
        {msg ? <Text style={[s.note, { color: colors.error }]}>{msg}</Text> : null}
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="del-confirm" label="Supprimer définitivement" disabled={!old} loading={busy} onPress={del} />
        </View>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: 18, paddingVertical: 22, paddingHorizontal: 22, alignItems: "center", gap: 6 },
  heroIcon: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  heroTitle: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
  avatar: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  avatarText: { fontFamily: fonts.semibold, fontSize: 28, color: c.onBrandPrimary },
  field: { minHeight: 50, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface, paddingVertical: 10 },
  note: { paddingHorizontal: 16, paddingTop: 12, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  action: { fontFamily: fonts.regular, fontSize: 17 },
  tileIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  sheetCard: { borderRadius: 12, marginTop: 6 },
}));
