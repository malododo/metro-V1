// Réglages › Compte : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone et les partager.
// Sans compte, tout marche aussi : les réglages restent sur le serveur, liés au code de chaque écran.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { switchDevice, useDevice, useServerStatus } from "@/src/api";
import { changePassword, deleteAccount, login, logout, mailCode, mailCodeConfirm, logoutOthers, relinkThisPhone, renameAccount, resendVerify, resetConfirm, resetRequest, signup, unlinkDevice, updateProfile, useAccount, verifyEmail } from "@/src/account";
import { Avatar } from "@/src/components/Avatar";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton, Segmented } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const YEARS = [0, ...Array.from({ length: 100 }, (_, i) => new Date().getFullYear() - i)];
const AVATAR_COLORS = ["#0A84FF", "#FF2D55", "#FF9500", "#34C759", "#AF52DE", "#30B0C7", "#5856D6", "#1C1C1E"];

const errText = (e: any) =>
  e?.status === 401 ? "E-mail ou mot de passe incorrect" : e?.status ? String(e.message) : "Pas de connexion au serveur : réessayez dans un instant (il se réveille parfois en 30 secondes).";

export default function AccountPage() {
  const { data: acc, isLoading } = useAccount();
  return (
    <SubPage title="Compte" testID="settings-account">
      {isLoading ? null : acc ? <Profile /> : <SignIn />}
    </SubPage>
  );
}

function Field({ icon, value, onChange, placeholder, secure, testID, keyboard, auto }: { icon: string; value: string; onChange: (t: string) => void; placeholder: string; secure?: boolean; testID: string; keyboard?: "email-address" | "number-pad"; auto?: "email" | "password" | "new-password" | "name" | "one-time-code" }) {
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
        // 8.0 : le téléphone reconnaît l'e-mail et le mot de passe (il propose de l'enregistrer, puis de le remplir)
        autoComplete={auto as any}
        textContentType={auto === "email" ? "emailAddress" : auto === "new-password" ? "newPassword" : auto === "password" ? "password" : auto === "name" ? "givenName" : auto === "one-time-code" ? "oneTimeCode" : undefined}
        importantForAutofill={auto ? "yes" : "auto"}
        style={s.input}
      />
    </View>
  );
}

function SignIn() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const status = useServerStatus();
  const mailOn = !!(status.data as any)?.keys?.mail;
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "code">("signup");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mailOk = /\S+@\S+\.\S+/.test(email);
  const ok =
    mode === "reset"
      ? mailOk && (!sent || (code.trim().length >= 6 && pw.length >= 8))
      : mode === "code"
        ? mailOk && (!sent || code.trim().length >= 6)
        : mailOk && pw.length >= (mode === "signup" ? 8 : 1) && (mode === "login" || name.trim().length > 0);
  const go = async () => {
    setErr(null);
    setBusy(true);
    try {
      if (mode === "reset" && !sent) {
        const r = await resetRequest(email);
        setSent(true);
        setErr(r.mail_ready ? "Si un compte existe avec cette adresse, un code vient d’y être envoyé." : "L’envoi d’e-mails n’est pas encore activé sur le serveur.");
        return;
      }
      if (mode === "code" && !sent) {
        await mailCode(email);
        setSent(true);
        setErr(`Code envoyé à ${email.trim()}. Pensez aux courriers indésirables.`);
        return;
      }
      // 8.0 : connecté, la page montre le compte (et la confirmation de l'e-mail) au lieu de se fermer
      if (mode === "reset") await resetConfirm(email, code, pw);
      else if (mode === "code") await mailCodeConfirm(email, code, name);
      else if (mode === "signup") await signup(email.trim(), pw, name.trim());
      else await login(email.trim(), pw);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const switchTo = (m: typeof mode) => (setMode(m), setErr(null), setSent(false), setCode(""));
  return (
    <>
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.heroIcon, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="user-round" size={30} color={colors.onBrandPrimary} />
        </View>
        <Text style={s.heroTitle}>Votre compte Quai d’heure</Text>
        <Text style={s.heroText}>Facultatif, mais bien pratique :</Text>
        <View style={s.perks}>
          {[
            ["smartphone", "Vos écrans et réglages vous suivent sur un nouveau téléphone"],
            ["users", "Partagez un écran avec vos proches, par e-mail"],
            ["globe", "Vos écrans sur le site, depuis un ordinateur ou un iPhone"],
            ["cake", "Votre anniversaire et votre profil sur vos écrans"],
          ].map(([icon, label]) => (
            <View key={icon} style={s.perk}>
              <Lucide name={icon as any} size={18} color={colors.brandPrimary} />
              <Text style={s.perkText}>{label}</Text>
            </View>
          ))}
        </View>
      </View>
      {mode !== "code" && mode !== "reset" ? (
        <View style={{ marginTop: 18 }}>
          <Segmented
            testID="account-mode"
            value={mode}
            onChange={(m) => switchTo(m)}
            options={[
              { value: "signup", label: "Créer un compte" },
              { value: "login", label: "Se connecter" },
            ]}
          />
        </View>
      ) : null}
      {mode === "reset" ? (
        <Group
          title="Mot de passe oublié"
          footer={err ?? (sent ? "Entrez le code reçu par e-mail et votre nouveau mot de passe (8 caractères minimum)." : "Un code à 6 chiffres vous sera envoyé par e-mail.")}
        >
          <Field icon="mail" value={email} onChange={setEmail} placeholder="E-mail" keyboard="email-address" auto="email" testID="account-email" />
          {sent ? <Field icon="hash" value={code} onChange={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-code" /> : null}
          {sent ? <Field icon="lock" value={pw} onChange={setPw} placeholder="Nouveau mot de passe" secure auto="new-password" testID="account-password" /> : null}
        </Group>
      ) : mode === "code" ? (
        <Group
          title="Avec un code par e-mail"
          footer={err ?? (sent ? "Entrez le code à 6 chiffres reçu. Il vaut 30 minutes." : "Pas de mot de passe à retenir : un code arrive par e-mail à chaque connexion. Le compte est créé s’il n’existe pas.")}
        >
          {!sent ? <Field icon="user" value={name} onChange={(t) => setName(t.slice(0, 40))} placeholder="Prénom (si nouveau compte)" auto="name" testID="account-name" /> : null}
          <Field icon="mail" value={email} onChange={(t) => (setEmail(t), setSent(false))} placeholder="E-mail" keyboard="email-address" auto="email" testID="account-email" />
          {sent ? <Field icon="hash" value={code} onChange={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-code" /> : null}
        </Group>
      ) : (
        <Group footer={err ?? (mode === "signup" ? (mailOn ? "8 caractères minimum. Un code de confirmation arrive par e-mail." : "8 caractères minimum.") : undefined)}>
          {mode === "signup" ? <Field icon="user" value={name} onChange={(t) => setName(t.slice(0, 40))} placeholder="Prénom" auto="name" testID="account-name" /> : null}
          <Field icon="mail" value={email} onChange={setEmail} placeholder="E-mail" keyboard="email-address" auto="email" testID="account-email" />
          <Field icon="lock" value={pw} onChange={setPw} placeholder="Mot de passe" secure auto={mode === "signup" ? "new-password" : "password"} testID="account-password" />
        </Group>
      )}
      <View style={{ marginTop: 16 }}>
        <PrimaryButton
          testID="account-go"
          label={
            mode === "signup" ? "Créer mon compte" : mode === "login" ? "Me connecter" : mode === "code" ? (sent ? "Valider le code" : "Recevoir un code") : sent ? "Changer le mot de passe" : "Recevoir un code"
          }
          disabled={!ok}
          loading={busy}
          onPress={go}
        />
      </View>
      {mode === "login" || mode === "signup" ? (
        <View style={{ gap: 2 }}>
          {mailOn ? (
            <Text style={[s.note, { color: colors.brandPrimary }]} onPress={() => switchTo("code")} testID="account-code-mode">
              Sans mot de passe : recevoir un code par e-mail
            </Text>
          ) : null}
          {mode === "login" ? (
            <Text style={[s.note, { color: colors.brandPrimary }]} onPress={() => (switchTo("reset"), setPw(""))} testID="account-forgot">
              Mot de passe oublié ?
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[s.note, { color: colors.brandPrimary }]} onPress={() => switchTo("login")}>
          Avec un mot de passe
        </Text>
      )}
    </>
  );
}

// Confirmer l'e-mail : le code à 6 chiffres reçu à l'inscription (ou renvoyé)
function VerifyCard({ mailReady }: { mailReady: boolean }) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Group
      title="Confirmez votre e-mail"
      footer={msg ?? (mailReady ? "Un code à 6 chiffres vous a été envoyé. Il sert aussi à récupérer votre compte si vous oubliez le mot de passe." : "L’envoi d’e-mails n’est pas encore activé sur le serveur (une adresse Gmail à relier dans Render : SMTP_USER et SMTP_PASS).")}
    >
      <Field icon="hash" value={code} onChange={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-verify-code" />
      <Row
        testID="account-verify-go"
        icon="badge-check"
        tint={TINT.blue}
        label={busy ? "Vérification…" : "Confirmer"}
        chevron={false}
        onPress={() => {
          if (code.length < 6) return;
          setBusy(true);
          verifyEmail(code)
            .then(() => setMsg(null))
            .catch((e) => setMsg(e?.status === 400 ? "Code incorrect ou expiré." : "Pas de connexion au serveur."))
            .finally(() => setBusy(false));
        }}
      />
      <Row
        testID="account-verify-resend"
        icon="mail"
        tint={TINT.gray}
        label="Renvoyer un code"
        chevron={false}
        onPress={() => resendVerify().then((r) => setMsg(r.sent ? "Nouveau code envoyé." : "Envoi impossible pour le moment.")).catch(() => setMsg("Pas de connexion au serveur."))}
      />
    </Group>
  );
}

function Profile() {
  const s = useStyles();
  const g = useGrouped();
  const m = useMetro();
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
  const [city, setCity] = useState(acc?.city ?? "");
  const [bdSheet, setBdSheet] = useState(false);
  const [bd, setBd] = useState({ day: 1, month: 1, year: 0 });
  const [photoBusy, setPhotoBusy] = useState(false);
  if (!acc) return null;

  const pickPhoto = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      const uri = r.canceled ? null : r.assets?.[0]?.uri;
      if (!uri) return;
      setPhotoBusy(true);
      const ctx = ImageManipulator.ImageManipulator.manipulate(uri);
      ctx.resize({ width: 512 });
      const img = await (await ctx.renderAsync()).saveAsync({ compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (img.base64) await updateProfile({ avatar: img.base64 });
    } catch {
      // annulé ou image illisible : rien ne change
    } finally {
      setPhotoBusy(false);
    }
  };
  const saveBirthday = async () => {
    setBdSheet(false);
    await updateProfile({ birthday: { day: bd.day, month: bd.month, year: bd.year || null } }).catch(() => undefined);
  };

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
        <PressableScale testID="account-photo" onPress={pickPhoto} scaleTo={0.94} style={{ marginBottom: 6 }}>
          <Avatar acc={acc} size={84} />
          <View style={[s.camera, { backgroundColor: colors.brandPrimary, borderColor: g.card }]}>
            <Lucide name={photoBusy ? "loader" : "camera"} size={14} color="#FFFFFF" />
          </View>
        </PressableScale>
        <Text style={s.heroTitle}>{acc.name || acc.email}</Text>
        <Text style={s.heroText}>{acc.email}</Text>
        {acc.avatar ? (
          <Text style={[s.link, { color: colors.error }]} onPress={() => updateProfile({ avatar: "" }).catch(() => undefined)}>
            Retirer la photo
          </Text>
        ) : null}
      </View>

      {!acc.email_verified ? <VerifyCard mailReady={!!acc.mail_ready} /> : null}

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
        <Row
          testID="account-birthday"
          icon="cake"
          tint={TINT.purple}
          label="Anniversaire"
          value={acc.birthday ? `${acc.birthday.day} ${MONTHS[acc.birthday.month - 1]}${acc.birthday.year ? ` ${acc.birthday.year}` : ""}` : "Ajouter"}
          onPress={() => (setBd(acc.birthday ? { day: acc.birthday.day, month: acc.birthday.month, year: acc.birthday.year ?? 0 } : { day: 1, month: 1, year: 0 }), setBdSheet(true))}
        />
        <View style={s.field}>
          <View style={[s.tileIcon, { backgroundColor: TINT.teal }]}>
            <Lucide name="map-pin" size={17} color="#FFFFFF" />
          </View>
          <TextInput
            testID="account-city"
            value={city}
            onChangeText={(t: string) => setCity(t.slice(0, 40))}
            onEndEditing={() => city.trim() !== (acc.city ?? "") && updateProfile({ city: city.trim() }).catch(() => undefined)}
            placeholder="Ville (météo, réseau)"
            placeholderTextColor={colors.muted}
            style={s.input}
          />
        </View>
        <MenuRow
          testID="account-pace"
          icon="footprints"
          tint={TINT.green}
          label="Votre pas"
          value={m.profile?.pace ?? "normal"}
          options={[
            { value: "relaxed", label: "Tranquille", sub: "3,5 km/h : on prend son temps" },
            { value: "normal", label: "Normal", sub: "4,8 km/h" },
            { value: "fast", label: "Pressé", sub: "6 km/h : toujours en avance" },
          ]}
          onChange={(v: "relaxed" | "normal" | "fast") => m.patchProfile({ pace: v })}
        />
      </Group>
      <Text style={s.note}>Votre anniversaire s’ajoute aux écrans de votre compte et à ceux qu’on vous partage : vos proches le verront le jour venu. Votre ville règle la météo et le réseau proposés ; votre pas, les temps de marche.</Text>

      {!acc.avatar ? (
        <Group title="Couleur">
          <View style={s.colors}>
            {AVATAR_COLORS.map((c) => (
              <PressableScale key={c} testID={`account-color-${c}`} onPress={() => updateProfile({ color: c }).catch(() => undefined)} scaleTo={0.85} style={[s.dotRing, (acc.color ?? AVATAR_COLORS[0]) === c && { borderColor: c }]}>
                <View style={[s.dot, { backgroundColor: c }]} />
              </PressableScale>
            ))}
          </View>
        </Group>
      ) : null}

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
                    iosAlert("Ne plus suivre cet écran ?", "Il disparaît de votre compte. La personne qui l’a partagé pourra vous le repartager.", [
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
        <Row
          testID="account-logout-others"
          icon="shield-check"
          tint={TINT.green}
          label="Déconnecter les autres appareils"
          chevron={false}
          onPress={() =>
            iosAlert("Déconnecter les autres appareils ?", "Les autres téléphones et le site devront se reconnecter. Celui-ci reste connecté.", [
              { text: "Annuler", style: "cancel" },
              { text: "Déconnecter", style: "destructive", onPress: () => logoutOthers().then(() => iosAlert("C’est fait", "Seul ce téléphone reste connecté.")).catch(() => undefined) },
            ])
          }
        />
        <Row testID="account-logout" icon="log-out" tint={TINT.gray} label="Se déconnecter" chevron={false} onPress={() => logout().then(() => router.back())} />
      </Group>
      <Group footer="Supprime le compte et ses liens. Les écrans gardent leurs réglages et restent accessibles avec leur code.">
        <Row testID="account-delete" label="Supprimer le compte" danger chevron={false} onPress={() => (setMsg(null), setOld(""), setDelSheet(true))} />
      </Group>

      <Sheet
        visible={bdSheet}
        title="Votre anniversaire"
        onClose={() => setBdSheet(false)}
        testID="account-birthday-sheet"
        right={
          acc.birthday ? (
            <Text style={[s.link, { color: colors.error }]} onPress={() => (setBdSheet(false), updateProfile({ clear_birthday: true }).catch(() => undefined))}>
              Retirer
            </Text>
          ) : undefined
        }
      >
        <View style={[s.sheetCard, { backgroundColor: g.page, paddingVertical: 6 }]}>
          <WheelGroup>
            <Wheel testID="bd-day" width={60} labels={DAYS} value={bd.day - 1} onChange={(i) => setBd({ ...bd, day: i + 1 })} />
            <Wheel testID="bd-month" width={140} labels={MONTHS} value={bd.month - 1} onChange={(i) => setBd({ ...bd, month: i + 1 })} />
            <Wheel testID="bd-year" width={84} labels={YEARS.map((y) => (y ? String(y) : "—"))} value={Math.max(0, YEARS.indexOf(bd.year))} onChange={(i) => setBd({ ...bd, year: YEARS[i] })} />
          </WheelGroup>
        </View>
        <Text style={s.note}>L’année est facultative (« — ») : elle sert à afficher l’âge.</Text>
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="bd-save" label="Enregistrer" onPress={saveBirthday} />
        </View>
      </Sheet>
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
  perks: { alignSelf: "stretch", gap: 10, marginTop: 6 },
  perk: { flexDirection: "row", alignItems: "center", gap: 10 },
  perkText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.onSurface },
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
  camera: { position: "absolute", right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  link: { fontFamily: fonts.medium, fontSize: 14, paddingTop: 4 },
  colors: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  dotRing: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  dot: { width: 26, height: 26, borderRadius: 13 },
  sheetCard: { borderRadius: 12, marginTop: 6 },
}));
