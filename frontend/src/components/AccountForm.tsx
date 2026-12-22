// Créer un compte ou s'y connecter (8.0) : avec un mot de passe, ou sans (un code par e-mail), et « mot de passe oublié ».
// Le même formulaire dans l'appli (Réglages › Compte) et sur le site (Mon espace).
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { View } from "react-native";

import { useServerStatus } from "@/src/api";
import { login, mailCode, mailCodeConfirm, resetConfirm, resetRequest, signup } from "@/src/account";
import { joinBeta, useBetaToken } from "@/src/beta";
import { isIosWeb } from "@/src/ios";
import { isWeb } from "@/src/web";
import { Group, useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { PrimaryButton, Segmented } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export const errText = (e: any) =>
  e instanceof Error && e.message === "Ce code ne marche pas." ? "Ce code d’invitation ne marche pas." : e?.status === 401 ? "E-mail ou mot de passe incorrect" : e?.status ? String(e.message) : "Pas de connexion au serveur : réessayez dans un instant (il se réveille parfois en 30 secondes).";

export function Field({ icon, value, onChange, placeholder, secure, testID, keyboard, auto }: { icon: string; value: string; onChange: (t: string) => void; placeholder: string; secure?: boolean; testID: string; keyboard?: "email-address" | "number-pad"; auto?: "email" | "password" | "new-password" | "name" | "one-time-code" }) {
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

export function AccountForm({ site = false, start = "signup", onDone }: { site?: boolean; start?: "login" | "signup"; onDone?: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const status = useServerStatus();
  const mailOn = !!(status.data as any)?.keys?.mail;
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "code">(isWeb ? "login" : start);
  const [code, setCode] = useState("");
  // V14 (SITE-02, 22/12, Malo) : dans un navigateur on se connecte seulement ; sur iPhone (pas d'appli à installer), on peut
  // créer son compte avec le code donné par Malo. Le serveur le vérifie aussi.
  const canCreate = !isWeb || isIosWeb();
  const invited = useBetaToken();
  const needInvite = isWeb && !invited;
  const [invite, setInvite] = useState("");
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
        : mailOk && pw.length >= (mode === "signup" ? 8 : 1) && (mode === "login" || (name.trim().length > 0 && (!needInvite || invite.trim().length >= 4)));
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
      else if (mode === "signup") {
        if (needInvite) await joinBeta(invite, name);
        await signup(email.trim(), pw, name.trim());
      } else await login(email.trim(), pw);
      onDone?.(); // V14 (AUTH-02) : depuis Bienvenue, on repart sur l'accueil du dernier écran du compte
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const switchTo = (m: typeof mode) => (setMode(m), setErr(null), setSent(false), setCode(""));
  return (
    <>
      {site ? null : <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.heroIcon, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="user-round" size={30} color={colors.onBrandPrimary} />
        </View>
        <Text style={s.heroTitle}>Votre compte OptiGo</Text>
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
      </View>}
      {canCreate && mode !== "code" && mode !== "reset" ? (
        <View style={{ marginTop: 18 }}>
          <Segmented
            testID="account-mode"
            value={mode}
            onChange={(m) => switchTo(m)}
            options={
              isWeb
                ? [{ value: "login", label: "Se connecter" }, { value: "signup", label: "Créer un compte" }]
                : [{ value: "signup", label: "Créer un compte" }, { value: "login", label: "Se connecter" }]
            }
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
          footer={err ?? (sent ? "Entrez le code à 6 chiffres reçu. Il vaut 30 minutes." : isWeb ? "Pas de mot de passe à retenir : un code arrive par e-mail à chaque connexion." : "Pas de mot de passe à retenir : un code arrive par e-mail à chaque connexion. Le compte est créé s’il n’existe pas.")}
        >
          {!sent && !isWeb ? <Field icon="user" value={name} onChange={(t) => setName(t.slice(0, 40))} placeholder="Prénom (si nouveau compte)" auto="name" testID="account-name" /> : null}
          <Field icon="mail" value={email} onChange={(t) => (setEmail(t), setSent(false))} placeholder="E-mail" keyboard="email-address" auto="email" testID="account-email" />
          {sent ? <Field icon="hash" value={code} onChange={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-code" /> : null}
        </Group>
      ) : (
        <Group footer={err ?? (mode === "signup" ? (mailOn ? "8 caractères minimum. Un code de confirmation arrive par e-mail." : "8 caractères minimum.") : undefined)}>
          {mode === "signup" && needInvite ? <Field icon="ticket" value={invite} onChange={(t) => setInvite(t.toUpperCase().slice(0, 20))} placeholder="Code d’invitation" testID="account-invite" /> : null}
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

const useStyles = makeStyles((c) => ({
  perks: { alignSelf: "stretch", gap: 10, marginTop: 6 },
  perk: { flexDirection: "row", alignItems: "center", gap: 10 },
  perkText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.onSurface },
  hero: { marginTop: 18, borderRadius: radii.card, paddingVertical: 22, paddingHorizontal: 22, alignItems: "center", gap: 6 },
  heroIcon: { width: 60, height: 60, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  heroTitle: { fontFamily: fonts.semibold, fontSize: fs.heading, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted, textAlign: "center" },
  field: { minHeight: 50, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 10 },
  note: { paddingHorizontal: 16, paddingTop: 12, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
