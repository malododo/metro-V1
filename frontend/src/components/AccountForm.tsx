// Créer un compte ou s'y connecter (8.0) : avec un mot de passe, ou sans (un code par e-mail), et « mot de passe oublié ».
// Le même formulaire dans l'appli (Réglages › Compte) et sur le site (Mon espace, connexion).
// V14 (COMPTE-01, maquette B) : la pilule « Se connecter · Créer un compte », la carte des champs, un bouton, et rien d'autre ;
// tout tient sur un écran.
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useServerStatus } from "@/src/api";
import { login, mailCode, mailCodeConfirm, resetConfirm, resetRequest, signup } from "@/src/account";
import { joinBeta, useBetaToken } from "@/src/beta";
import { isIosWeb } from "@/src/ios";
import { isWeb } from "@/src/web";
import { haptic } from "@/src/a11y";
import { useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export const errText = (e: any) =>
  e instanceof Error && e.message === "Ce code ne marche pas." ? "Ce code d’invitation ne marche pas." : e?.status === 401 ? "E-mail ou mot de passe incorrect" : e?.status ? String(e.message) : "Pas de connexion au serveur : réessayez dans un instant (il se réveille parfois en 30 secondes).";

export function Field({ icon, value, onChange, placeholder, secure, testID, keyboard, auto }: { icon: string; value: string; onChange: (t: string) => void; placeholder: string; secure?: boolean; testID: string; keyboard?: "email-address" | "number-pad"; auto?: "email" | "password" | "new-password" | "name" | "one-time-code" }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.field}>
      <Lucide name={icon as any} size={20} color={colors.muted} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={t(placeholder)}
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

// V14 (SITE-02, 22/12, Malo) : dans un navigateur on se connecte seulement ; sur iPhone (pas d'appli à installer), on peut
// créer son compte avec le code donné par Malo. Le serveur le vérifie aussi.
export const canCreateAccount = () => !isWeb || isIosWeb();
/** De combien le formulaire monte sur le bandeau bleu : la pilule à cheval, ou la carte seule. */
export const ACCOUNT_OVERLAP = 26;

export function AccountForm({ start = "login", onDone }: { start?: "login" | "signup"; onDone?: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const status = useServerStatus();
  const mailOn = !!(status.data as any)?.keys?.mail;
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "code">(isWeb ? "login" : start);
  const [code, setCode] = useState("");
  const canCreate = canCreateAccount();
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
  const digits = (x: string) => setCode(x.replace(/\D/g, "").slice(0, 6));
  const fName = <Field icon="user-round" value={name} onChange={(x) => setName(x.slice(0, 40))} placeholder={mode === "code" ? "Prénom (si nouveau compte)" : "Prénom"} auto="name" testID="account-name" />;
  const fMail = <Field icon="mail" value={email} onChange={(x) => (setEmail(x), mode === "code" ? setSent(false) : undefined)} placeholder="E-mail" keyboard="email-address" auto="email" testID="account-email" />;
  const fCode = <Field icon="hash" value={code} onChange={digits} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-code" />;
  const fPw = <Field icon="lock" value={pw} onChange={setPw} placeholder={mode === "login" ? "Mot de passe" : mode === "signup" ? "Mot de passe (8 caractères)" : "Nouveau (8 caractères minimum)"} secure auto={mode === "login" ? "password" : "new-password"} testID="account-password" />;
  const fields =
    mode === "login"
      ? [fMail, fPw]
      : mode === "signup"
        ? [fName, fMail, fPw, ...(needInvite ? [<Field key="i" icon="ticket" value={invite} onChange={(x) => setInvite(x.toUpperCase().slice(0, 20))} placeholder="Code d’invitation" testID="account-invite" />] : [])]
        : mode === "reset"
          ? [fMail, ...(sent ? [fCode, fPw] : [])]
          : [...(!sent && !isWeb ? [fName] : []), fMail, ...(sent ? [fCode] : [])];
  const hint = mode === "reset" && !sent ? "Un code à 6 chiffres vous sera envoyé par e-mail." : mode === "code" && !sent ? "Pas de mot de passe à retenir : un code arrive par e-mail à chaque connexion." : null;
  return (
    <>
      {canCreate ? (
        <View style={[s.pill, { backgroundColor: g.card }]} testID="account-mode" accessibilityRole="tablist">
          {(["login", "signup"] as const).map((m) => {
            const on = m === "signup" ? mode === "signup" : mode !== "signup";
            return (
              <Pressable key={m} testID={`account-mode-${m}`} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => (haptic("select"), switchTo(m))} style={[s.tab, on && { backgroundColor: colors.brandPrimary }]}>
                <Text style={[s.tabText, on ? { color: colors.onBrandPrimary, fontFamily: fonts.semibold } : { color: colors.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {t(m === "login" ? "Se connecter" : "Créer un compte")}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={[s.card, { backgroundColor: g.card }, canCreate && { marginTop: 18 }]}>
        {fields.map((f, i) => (
          <View key={i}>
            {i ? <View style={[s.sep, { backgroundColor: colors.divider }]} /> : null}
            {f}
          </View>
        ))}
      </View>
      {err || hint ? <Text style={[s.note, err && !sent ? { color: colors.error } : null]} testID="account-note">{t(err ?? hint ?? "")}</Text> : null}
      <View style={{ marginTop: 14 }}>
        <PrimaryButton
          testID="account-go"
          label={mode === "signup" ? "Créer mon compte" : mode === "login" ? "Me connecter" : mode === "code" ? (sent ? "Valider le code" : "Recevoir un code") : sent ? "Changer le mot de passe" : "Recevoir un code"}
          disabled={!ok}
          loading={busy}
          onPress={go}
        />
      </View>
      {mode === "login" ? (
        <>
          {mailOn ? (
            <PressableScale testID="account-code-mode" scaleTo={0.97} onPress={() => switchTo("code")} style={[s.second, { backgroundColor: g.card }]}>
              <Text style={[s.secondText, { color: colors.brandPrimary }]}>{t("Recevoir un code")}</Text>
            </PressableScale>
          ) : null}
          <Text style={[s.link, { color: colors.brandPrimary }]} onPress={() => (switchTo("reset"), setPw(""))} testID="account-forgot">{t("Mot de passe oublié")}</Text>
        </>
      ) : mode === "signup" ? null : (
        <Text style={[s.link, { color: colors.brandPrimary }]} onPress={() => switchTo("login")} testID="account-with-password">{t("Avec un mot de passe")}</Text>
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  pill: { height: 52, borderRadius: radii.round, padding: 4, flexDirection: "row", shadowColor: ink.black, shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  tab: { flex: 1, borderRadius: radii.round, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  tabText: { fontFamily: fonts.regular, fontSize: fs.body },
  card: { borderRadius: radii.card, overflow: "hidden" },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  field: { minHeight: 58, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 13 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 10 },
  note: { paddingHorizontal: 16, paddingTop: 10, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  second: { height: 56, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginTop: 12 },
  secondText: { fontFamily: fonts.semibold, fontSize: fs.body },
  link: { fontFamily: fonts.regular, fontSize: fs.body, textAlign: "center", paddingVertical: 10, marginTop: 10 },
}));
