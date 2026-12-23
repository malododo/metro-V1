// Réglages › Compte : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone et les partager.
// Sans compte, tout marche aussi : les réglages restent sur le serveur, liés au code de chaque écran.
// 10.0 : un bandeau clair tant que l'adresse n'est pas confirmée (et l'heure du dernier mail), l'état de chaque écran
// (à jour, hors ligne depuis…), et la sauvegarde : automatique, exportée dans un fichier, restaurée après vérification.
import Lucide from "@react-native-vector-icons/lucide";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { ApiError, PinError, ScreenState, switchDevice, useDevice, usePendingWrites, useScreenStates } from "@/src/api";
import { Account, applyRestore, BackupSummary, changePassword, countLabel, deleteAccount, exportBackup, initials, listBackups, askLogout, logoutOthers, mailCode, previewRestore, relinkThisPhone, renameAccount, resendVerify, RestorePreview, RestoreSource, ServerBackup, setAutoBackup, unlinkDevice, updateProfile, useAccount, verifyEmail } from "@/src/account";
import { ACCOUNT_OVERLAP, AccountForm, errText, Field } from "@/src/components/AccountForm";
import { Avatar } from "@/src/components/Avatar";
import { BandPage } from "@/src/components/BandPage";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { locale, t } from "@/src/i18n";
import { useAdminView, useIsOrganizer } from "@/src/adminView";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { quiet } from "@/src/quiet";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const YEARS = [0, ...Array.from({ length: 100 }, (_, i) => new Date().getFullYear() - i)];

// V12.1 (point 6, maquette « Le compte, plus simple ») : la page Compte ne garde que l'essentiel ; trois sous-pages,
// dans le même fichier : ?vue=sauvegarde (exporter ou restaurer), ?vue=securite (mot de passe et appareils),
// ?vue=partages (les écrans partagés avec moi)
// V13 (10/12, Malo) : l'organisateur de la bêta, et lui seul, choisit de voir les outils d'admin (Horaires, Développeur)
// ou l'appli exactement comme tout le monde ; l'interrupteur reste ici dans les deux cas
function OrganizerGroup() {
  const org = useIsOrganizer();
  const [on, setOn] = useAdminView();
  if (!org) return null;
  return (
    <Group title="Organisateur · toi seul" footer="Horaires et Développeur dans les Réglages.">
      <ToggleRow testID="account-admin-view" icon="shield" tint={ink.night} label="Vue admin" value={on} onChange={setOn} />
    </Group>
  );
}

export default function AccountPage() {
  const { data: acc, isLoading, isError, refetch, isFetching } = useAccount();
  const { vue, mode } = useLocalSearchParams<{ vue?: string; mode?: string }>();
  const router = useRouter();
  // V14 (AUTH-03, maquettes A et B du 19/12) : jamais de page blanche. Pendant la lecture du compte : un indicateur ;
  // serveur injoignable : « Compte injoignable » et Réessayer (le jeton est gardé, ce n'est pas une déconnexion) ;
  // une sous-page sans compte renvoie à Compte (le formulaire).
  const state = isLoading ? <AccountWait /> : isError && !acc ? <AccountDown busy={isFetching} retry={() => refetch()} /> : null;
  const sub = (title: string, testID: string, page: (a: Account) => ReactNode) => (
    state ? <SubPage title={title} back="Compte" testID={testID}>{state}</SubPage>
      : acc ? <SubPage title={title} back="Compte" testID={testID}>{page(acc)}</SubPage>
        : <Redirect href="/reglages/compte" />
  );
  if (vue === "sauvegarde") return sub("Sauvegarde", "settings-account-backup", (a) => <BackupPage acc={a} />);
  if (vue === "securite") return sub("Mot de passe et appareils", "settings-account-security", () => <SecurityPage />);
  if (vue === "partages") return sub("Partagés avec moi", "settings-account-shared", (a) => <SharedPage acc={a} />);
  // V12 (point 32, idée B) : « Moi » (photo, nom, anniversaire, ville, pas, couleur du rond) et l'adresse e-mail
  if (vue === "moi") return sub("Moi", "settings-account-me", () => <MePage />);
  if (vue === "email") return sub("Adresse e-mail", "settings-account-email", (a) => <EmailPage acc={a} />);
  // V14 (AUTH-02) : « J'ai déjà un compte » sur Bienvenue : la connexion d'abord, puis l'accueil du dernier écran
  const fromWelcome = mode === "connexion";
  if (state) return <SubPage title="Compte" back={fromWelcome ? "Retour" : undefined} testID="settings-account">{state}</SubPage>;
  // V14 (COMPTE-01, maquette B) : le bandeau bleu ; le formulaire à cheval dessus, ou la photo et le nom une fois connecté
  if (acc) return <Profile />;
  return (
    <BandPage title="Compte" lead="Vos écrans et vos réglages vous suivent." overlap={ACCOUNT_OVERLAP} testID="settings-account">
      <AccountForm onDone={fromWelcome ? () => router.replace("/") : undefined} />
    </BandPage>
  );
}

function AccountWait() {
  const { colors } = useTheme();
  return (
    <View style={{ paddingTop: 280, alignItems: "center" }} testID="account-loading">
      <ActivityIndicator color={colors.muted} />
    </View>
  );
}

function AccountDown({ retry }: { retry: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingTop: 230 }} testID="account-down">
      <Text style={{ fontFamily: fonts.bold, fontSize: fs.title, color: colors.onSurface, textAlign: "center" }}>Compte injoignable</Text>
      <Text style={{ fontFamily: fonts.regular, fontSize: fs.body, color: colors.muted, textAlign: "center", marginTop: 8, marginBottom: 28 }}>Pas de réseau pour l’instant.</Text>
      <Group>
        <Row testID="account-retry" label="Réessayer" accent center chevron={false} onPress={retry} />
      </Group>
    </View>
  );
}

// Confirmer l'e-mail (10.0) : un bandeau clair en tête — quand le dernier mail est parti, ou pourquoi il n'est pas parti —,
// le code à 6 chiffres reçu, et « Renvoyer » (au plus un envoi par minute : le bouton dit combien de temps attendre).
// « 14 mars 1990 », « 14 March 1990 », « 1990年3月14日 » : la date dans la langue de l'appli
const birthdayLabel = (b: { day: number; month: number; year?: number | null }) =>
  new Date(b.year || 2000, b.month - 1, b.day).toLocaleDateString(locale(), b.year ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "long" });
const hhmm = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "");
function VerifyCard({ acc }: { acc: Account }) {
  const s = useStyles();
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(acc.verify_wait ?? 0);
  useEffect(() => setWait(acc.verify_wait ?? 0), [acc.verify_wait]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const last = acc.verify_mail;
  const status = !acc.mail_ready
    ? t("L’envoi d’e-mails n’est pas encore activé sur le serveur.")
    : last && !last.ok
      ? t("Le dernier mail n’a pas pu partir. Touchez « Renvoyer ».")
      : last
        ? t(`Le mail est parti à ${hhmm(last.at)}. Pensez à regarder dans les indésirables.`)
        : t("Un code à 6 chiffres vous a été envoyé.");
  const resend = () => {
    // V14 (BUG-21) : l'ancien message reste jusqu'à la réponse (effacé puis réécrit, il faisait sauter la page)
    resendVerify()
      .then((r) => {
        if (r.verified) return setMsg(t("Votre adresse est déjà confirmée."));
        if (r.retry_after) return setMsg(null), setWait(r.retry_after);
        setMsg(r.sent ? t(`Nouveau code envoyé à ${hhmm(r.sent_at ?? new Date().toISOString())}.`) : t("Envoi impossible pour le moment."));
        setWait(60);
      })
      .catch(() => setMsg(t("Pas de connexion au serveur.")));
  };
  return (
    <>
      <View testID="account-verify-banner" style={[s.banner, { backgroundColor: TINT.orange + "1F" }]}>
        <Lucide name="mail-warning" size={20} color={TINT.orange} />
        <View style={{ flex: 1 }}>
          <Text style={s.bannerTitle}>{t("Adresse à confirmer")}</Text>
          <Text style={s.bannerText}>{msg ?? status}</Text>
        </View>
      </View>
      <Group footer="Le code sert aussi à récupérer votre compte si vous oubliez le mot de passe.">
        <Field icon="hash" value={code} onChange={(x) => setCode(x.replace(/\D/g, "").slice(0, 6))} placeholder="Code reçu" keyboard="number-pad" auto="one-time-code" testID="account-verify-code" />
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
              .catch((e) => setMsg(t(e?.status === 400 ? "Code incorrect ou expiré." : "Pas de connexion au serveur.")))
              .finally(() => setBusy(false));
          }}
        />
        <Row
          testID="account-verify-resend"
          icon="mail"
          tint={wait > 0 ? TINT.gray : TINT.orange}
          label={wait > 0 ? `Renvoyer dans ${wait} s` : "Renvoyer le code"}
          chevron={false}
          onPress={wait > 0 ? undefined : resend}
        />
      </Group>
    </>
  );
}

// « à jour », « hors ligne depuis 2 j », « jamais connecté » : l'état d'un écran, sans jargon
function stateLabel(st?: ScreenState) {
  if (!st || st.status === "unknown" || st.status === "deleted") return null;
  if (st.status === "locked") return t("protégé par un code");
  if (st.paired === false || st.minutes_ago == null) return t("jamais connecté");
  if (st.online) return t("à jour");
  const m = st.minutes_ago;
  return t(m < 60 ? `hors ligne depuis ${m} min` : m < 1440 ? `hors ligne depuis ${Math.round(m / 60)} h` : `hors ligne depuis ${Math.round(m / 1440)} j`);
}

// Sauvegarde (10.0) : automatique chaque nuit sur le serveur, ou dans un fichier ; la restauration montre d'abord ce
// qu'elle va remettre (lieux, lignes, cases, réveils) et ne s'applique qu'après confirmation.
// V12.1 : la page Sauvegarde (Compte › Exporter ou restaurer) : exporter dans un fichier, ou restaurer
function BackupPage({ acc }: { acc: Account }) {
  const { data: device } = useDevice();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = device?.device_id;
  if (!id) return null;
  const name = acc.devices.find((d) => d.id === id)?.name ?? id;
  const onExport = () => {
    setErr(null);
    exportBackup(id, name).catch((e) => setErr(e instanceof PinError ? t("Cet écran est protégé par un code à 4 chiffres.") : t("Export impossible pour le moment.")));
  };
  const when = backupWhen(acc);
  const auto = acc.auto_backup !== false;
  return (
    <>
      <Group>
        <ToggleRow
          testID="account-auto-backup"
          label="Sauvegarde automatique"
          sub={auto ? (when ? `Dernière : ${when}` : "Chaque nuit, sur le serveur") : "Désactivée"}
          value={auto}
          onChange={(v) => (setErr(null), setAutoBackup(v).catch(() => setErr(t("Pas de connexion au serveur."))))}
        />
      </Group>
      <Group footer="Lieux, lignes, cases de l’écran, réveils et anniversaires. Les mots de passe ne sont jamais sauvegardés.">
        <Row testID="account-export" label="Exporter dans un fichier" chevron={false} onPress={onExport} />
        <Row testID="account-restore" label="Restaurer…" onPress={() => (setErr(null), setOpen(true))} />
      </Group>
      {err ? <ErrorNote testID="account-backup-error" text={err} /> : null}
      <RestoreSheet visible={open} id={id} name={name} onClose={() => setOpen(false)} />
    </>
  );
}

// « Dernière : mardi 03:00 » ; plus d'une semaine : « Dernière : 2 novembre 03:00 »
function backupWhen(acc: Account) {
  const at = acc.backup_at ? new Date(acc.backup_at) : null;
  const old = at ? Date.now() - at.getTime() > 6 * 86400000 : false;
  return at ? at.toLocaleString(locale(), old ? { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" } : { weekday: "long", hour: "2-digit", minute: "2-digit" }) : null;
}

// V12.1 : Compte › Mot de passe et appareils : changer le mot de passe, où l'on est connecté, déconnecter le reste
function SecurityPage() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: acc } = useAccount();
  const [pwSheet, setPwSheet] = useState(false);
  const [old, setOld] = useState("");
  const [nw, setNw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [synced, setSynced] = useState(false);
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
  return (
    <>
      <Group>
        <Row testID="account-email" label="Adresse e-mail" value={acc?.email} onPress={() => router.push("/reglages/compte?vue=email" as any)} />
        <Row testID="account-password" label="Changer le mot de passe" onPress={() => (setMsg(null), setOld(""), setNw(""), setPwSheet(true))} />
      </Group>
      <Group title="Connecté sur" footer="Les écrans de ce téléphone sont reliés au compte tout seuls ; « Relier » les rattache s’il en manque.">
        <Row testID="account-this-phone" label="Ce téléphone" value={t("maintenant")} chevron={false} />
        <Row testID="account-relink" label="Relier les écrans de ce téléphone" value={synced ? "Fait" : undefined} chevron={false} onPress={() => relinkThisPhone().then(() => setSynced(true)).catch(quiet("compte:259"))} />
      </Group>
      <Group>
        <Row
          testID="account-logout-others"
          label="Déconnecter les autres appareils"
          danger
          chevron={false}
          onPress={() =>
            iosAlert("Déconnecter les autres appareils ?", "Les autres téléphones et le site devront se reconnecter. Celui-ci reste connecté.", [
              { text: "Annuler", style: "cancel" },
              { text: "Déconnecter", style: "destructive", onPress: () => logoutOthers().then(() => iosAlert("C’est fait", "Seul ce téléphone reste connecté.")).catch(quiet("compte:270")) },
            ])
          }
        />
      </Group>
      <Sheet visible={pwSheet} title="Nouveau mot de passe" onClose={() => setPwSheet(false)} testID="account-password-sheet">
        <View style={s.sheetCard}>
          <Field icon="lock" value={old} onChange={setOld} placeholder="Mot de passe actuel" secure testID="pw-old" />
          <Field icon="key-round" value={nw} onChange={setNw} placeholder="Nouveau (8 caractères minimum)" secure testID="pw-new" />
        </View>
        {msg ? <Text style={[s.note, { color: colors.error }]}>{msg}</Text> : null}
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="pw-save" label="Enregistrer" disabled={!old || nw.length < 8} loading={busy} onPress={savePw} />
        </View>
        <Text style={s.note}>Les autres téléphones connectés devront se reconnecter.</Text>
      </Sheet>
    </>
  );
}

// V12.1 : Compte › Partagés avec moi : les écrans que des proches m'ont partagés (toucher : l'afficher)
function SharedPage({ acc }: { acc: Account }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: states = {} } = useScreenStates();
  if (!acc.shared.length) return <Text style={s.note}>{t("Personne ne vous a encore partagé d’écran.")}</Text>;
  return (
    <Group footer="Touchez un écran pour l’afficher.">
      {acc.shared.map((d) => (
        <Row
          key={d.id}
          testID={`account-shared-${d.id}`}
          icon="users"
          tint={TINT.green}
          label={d.name}
          sub={[d.by ? `Partagé par ${d.by}` : null, stateLabel(states[d.id])].filter(Boolean).join(" · ") || undefined}
          onPress={() => switchDevice(d.id).then(() => router.replace("/dashboard"))}
          right={
            <Text
              testID={`account-shared-remove-${d.id}`}
              style={[s.action, { color: colors.error }]}
              onPress={() =>
                iosAlert("Ne plus suivre cet écran ?", "Il disparaît de votre compte. La personne qui l’a partagé pourra vous le repartager.", [
                  { text: "Annuler", style: "cancel" },
                  { text: "Ne plus suivre", style: "destructive", onPress: () => unlinkDevice(d.id).catch(quiet("compte:315")) },
                ])
              }
            >
              Retirer
            </Text>
          }
        />
      ))}
    </Group>
  );
}

// Une erreur sous un groupe, en rouge (le pied du groupe garde son explication)
function ErrorNote({ text, testID }: { text: string; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Text testID={testID} style={[s.note, { color: colors.error, paddingTop: 0, marginTop: -6 }]}>
      {text}
    </Text>
  );
}

// Ce qui a empêché de lire ou d'appliquer une sauvegarde, en clair (422 : le serveur n'y reconnaît pas une sauvegarde)
function restoreError(e: unknown, file: boolean) {
  if (e instanceof PinError) return t("Cet écran est protégé par un code à 4 chiffres.");
  const st = e instanceof ApiError ? e.status : 0;
  if (!st) return t("Pas de connexion au serveur.");
  if (file && (st === 400 || st === 422)) return t("Ce fichier n’est pas une sauvegarde de OptiGo.");
  return t("La restauration n’a pas abouti. Rien n’a changé.");
}

// La feuille « Restaurer » : la liste des sauvegardes (ou un fichier), puis ce qu'elle remet, puis la confirmation
function RestoreSheet({ visible, id, name, onClose }: { visible: boolean; id: string; name: string; onClose: () => void }) {
  const [list, setList] = useState<ServerBackup[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [src, setSrc] = useState<RestoreSource | null>(null);
  const [prev, setPrev] = useState<RestorePreview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setList(null);
    setLoadErr(null);
    setSrc(null);
    setPrev(null);
    setMsg(null);
    setDone(false);
    listBackups(id)
      .then(setList)
      .catch((e) => (setList([]), setLoadErr(e instanceof PinError ? t("Cet écran est protégé par un code à 4 chiffres.") : t("Pas de connexion au serveur."))));
  }, [visible, id]);
  const check = async (x: RestoreSource) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      setPrev(await previewRestore(id, x));
      setSrc(x);
    } catch (e) {
      setMsg(restoreError(e, "file" in x));
    } finally {
      setBusy(false);
    }
  };
  const pickFile = async () => {
    setMsg(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "*/*"], copyToCacheDirectory: true, multiple: false }).catch(() => null);
    const uri = r && !r.canceled ? r.assets?.[0]?.uri : null;
    if (!uri) return;
    let text: string;
    try {
      text = await (await fetch(uri)).text();
    } catch {
      return setMsg(t("Fichier illisible."));
    }
    await check({ file: text });
  };
  const apply = async () => {
    if (!src || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await applyRestore(id, src, name);
      setDone(true);
    } catch (e) {
      setMsg(e instanceof PinError ? restoreError(e, false) : t("La restauration n’a pas abouti. Rien n’a changé."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <RestoreSheetView
      visible={visible}
      list={list}
      loadErr={loadErr}
      prev={prev}
      msg={msg}
      busy={busy}
      done={done}
      onClose={onClose}
      onFile={pickFile}
      onPick={(b) => check({ backup_id: b.id })}
      onApply={apply}
      onBack={() => (setPrev(null), setSrc(null), setMsg(null))}
    />
  );
}

// « 3 lieux · 4 lignes · 8 cases · 2 réveils » (et les anniversaires s'il y en a)
const summaryText = (x: BackupSummary) =>
  [countLabel(x.places, "lieu", "lieux"), countLabel(x.lines, "ligne", "lignes"), countLabel(x.widgets, "case", "cases"), countLabel(x.alarms, "réveil", "réveils"), x.birthdays ? countLabel(x.birthdays, "anniversaire", "anniversaires") : null]
    .filter(Boolean)
    .join(" · ");
const dayTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(locale(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");

// La feuille elle-même, sans réseau (le banc de rendu l'affiche avec un état choisi)
export function RestoreSheetView(p: {
  visible: boolean;
  list: ServerBackup[] | null;
  loadErr: string | null;
  prev: RestorePreview | null;
  msg: string | null;
  busy: boolean;
  done: boolean;
  onClose: () => void;
  onFile: () => void;
  onPick: (b: ServerBackup) => void;
  onApply: () => void;
  onBack: () => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { list, prev, msg, busy } = p;
  return (
    <Sheet visible={p.visible} title={p.done ? "" : "Restaurer"} onClose={p.onClose} testID="account-restore-sheet">
      {p.done ? (
        <View style={{ alignItems: "center", gap: 10, paddingBottom: 4 }}>
          <Lucide name="circle-check" size={48} color={TINT.green} />
          <Text style={s.heroTitle}>{t("C’est restauré")}</Text>
          <Text style={[s.heroText, { marginBottom: 8 }]}>{t("L’écran affiche ses réglages restaurés à sa prochaine connexion. L’état d’avant est gardé dans les sauvegardes.")}</Text>
          <View style={{ alignSelf: "stretch" }}>
            <PrimaryButton testID="restore-close" label="OK" onPress={p.onClose} />
          </View>
        </View>
      ) : prev ? (
        <View style={{ gap: 14 }}>
          <View style={[s.sheetCard, { padding: 16, gap: 4 }]}>
            <Text style={s.bannerTitle}>{prev.exported_at ? t(`Sauvegarde du ${dayTime(prev.exported_at)}`) : t("Sauvegarde")}</Text>
            <Text style={s.bannerText}>{t(`Elle remet : ${summaryText(prev.summary)}`)}</Text>
            <Text style={s.bannerText}>{t(`Aujourd’hui : ${summaryText(prev.current)}`)}</Text>
          </View>
          <Text style={s.sheetText}>{t("Les réglages actuels de l’écran seront remplacés. Ils sont d’abord sauvegardés, pour pouvoir revenir en arrière.")}</Text>
          {msg ? <Text style={[s.sheetText, { color: colors.error }]}>{msg}</Text> : null}
          <PrimaryButton testID="restore-apply" label="Restaurer ces réglages" loading={busy} onPress={p.onApply} />
          <Text testID="restore-back" style={[s.link, { color: colors.brandPrimary, textAlign: "center", paddingVertical: 6 }]} onPress={p.onBack}>
            {t("Choisir une autre sauvegarde")}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          <View style={[s.sheetCard, { overflow: "hidden" }]}>
            <Row testID="restore-file" icon="file-up" tint={TINT.green} label="Depuis un fichier" sub="Une sauvegarde exportée (.json)" onPress={busy ? undefined : p.onFile} />
          </View>
          <Text style={s.sheetHead}>{t("Sauvegardes du serveur")}</Text>
          {list == null ? (
            <Text style={s.sheetText}>{t("Chargement…")}</Text>
          ) : p.loadErr ? (
            <Text style={[s.sheetText, { color: colors.error }]}>{p.loadErr}</Text>
          ) : list.length ? (
            <View style={[s.sheetCard, { overflow: "hidden" }]}>
              {list.map((b) => (
                <Row
                  key={b.id}
                  testID={`restore-${b.id}`}
                  icon={b.kind === "auto" ? "cloud" : "rotate-ccw"}
                  tint={b.kind === "auto" ? TINT.blue : TINT.gray}
                  label={dayTime(b.at)}
                  sub={`${b.kind === "auto" ? "Automatique" : "Avant une restauration"} · ${summaryText(b.summary)}`}
                  onPress={busy ? undefined : () => p.onPick(b)}
                />
              ))}
            </View>
          ) : (
            <Text style={s.sheetText}>{t("Aucune sauvegarde sur le serveur pour l’instant.")}</Text>
          )}
          {busy ? <Text style={s.sheetText}>{t("Vérification…")}</Text> : null}
          {msg ? <Text style={[s.sheetText, { color: colors.error }]}>{msg}</Text> : null}
        </View>
      )}
    </Sheet>
  );
}

// V12 (point 32, idée B « comme l'iPhone ») : en haut, une ligne avec mon rond, qui ouvre la page « Moi » ; Mes écrans
// et Partagés avec moi ; Adresse e-mail, Mot de passe et appareils, Sauvegarde (chacun avec son icône), l'adresse
// dessous ; « Se déconnecter » dans sa carte, puis « Supprimer le compte », petit, en bas.
function Profile() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: acc } = useAccount();
  const waiting = usePendingWrites();
  const [delSheet, setDelSheet] = useState(false);
  const [old, setOld] = useState("");
  const [code, setCode] = useState<string | null>(null); // V14 (point 11) : null = pas de code demandé
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!acc) return null;

  const askCode = () => {
    setMsg(null);
    mailCode(acc.email)
      .then(() => setCode(""))
      .catch((e) => setMsg(errText(e)));
  };
  const del = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await deleteAccount(acc.email, code ? "" : old, code ?? "");
      setDelSheet(false);
      router.replace("/");
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <BandPage
      title={acc.name || "Compte"}
      overlap={62}
      testID="settings-account"
      head={
        <PressableScale testID="account-me" onPress={() => router.push("/reglages/compte?vue=moi" as any)} scaleTo={0.98} style={s.meRow} accessibilityLabel={`${acc.name || acc.email}, ${t("Moi")}`}>
          {acc.avatar ? (
            <Avatar acc={acc} size={64} />
          ) : (
            <View style={s.meRound}>
              <Text style={[s.meLetter, { color: acc.color || colors.brandPrimary }]}>{initials(acc.name, acc.email)}</Text>
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.meName} numberOfLines={1}>{acc.name || t("Moi")}</Text>
            <Text style={s.meSub} numberOfLines={1}>{acc.email}</Text>
          </View>
          <Lucide name="chevron-right" size={20} color={ink.white} />
        </PressableScale>
      }
    >
      <Group>
        <Row testID="account-screens" icon="monitor" tint={TINT.blue} label="Mes écrans" value={String(acc.devices.length)} onPress={() => router.push("/reglages/objets")} />
        <Row testID="account-sync" icon="cloud" tint={TINT.teal} label="Réglages" value={waiting ? t(`${waiting} en attente`) : t("à jour")} onPress={() => router.push("/reglages/hors-ligne" as any)} />
        <Row testID="account-shared" icon="users" tint={TINT.green} label="Partagés avec moi" value={String(acc.shared.length)} onPress={() => router.push("/reglages/compte?vue=partages" as any)} />
      </Group>

      {!acc.email_verified ? <VerifyCard acc={acc} /> : null}

      <View style={s.tight}>
        <Group>
          <Row testID="account-security" icon="key-round" tint={TINT.gray} label="Mot de passe et appareils" onPress={() => router.push("/reglages/compte?vue=securite" as any)} />
          <Row testID="account-backup" icon="cloud-upload" tint={TINT.blue} label="Sauvegarde" onPress={() => router.push("/reglages/compte?vue=sauvegarde" as any)} />
        </Group>
      </View>

      <OrganizerGroup />

      <View style={s.tight}>
        <Group>
          <Row testID="account-logout" label="Se déconnecter" danger center chevron={false} onPress={() => askLogout(() => router.replace("/"))} />
        </Group>
      </View>
      <Text testID="account-delete" accessibilityRole="button" style={s.deleteLink} onPress={() => (setMsg(null), setOld(""), setCode(null), setDelSheet(true))}>{t("Supprimer le compte")}</Text>

      <Sheet visible={delSheet} title="Supprimer le compte" onClose={() => setDelSheet(false)} testID="account-delete-sheet">
        <Text style={s.note}>
          {code == null
            ? "Confirmez avec votre mot de passe. C’est définitif. Les écrans gardent leurs réglages et restent accessibles avec leur code."
            : `Saisissez le code envoyé à ${acc.email}. C’est définitif. Les écrans gardent leurs réglages et restent accessibles avec leur code.`}
        </Text>
        <View style={s.sheetCard}>
          {code == null ? (
            <Field icon="lock" value={old} onChange={setOld} placeholder="Mot de passe" secure testID="del-password" />
          ) : (
            <Field icon="mail" value={code} onChange={setCode} placeholder="Code reçu par e-mail" testID="del-code" />
          )}
        </View>
        {code == null ? (
          <Text testID="del-ask-code" style={[s.link, { color: colors.brandPrimary, textAlign: "center", paddingTop: 10 }]} onPress={askCode}>
            {t("Pas de mot de passe ? Recevoir un code")}
          </Text>
        ) : null}
        {msg ? <Text style={[s.note, { color: colors.error }]}>{msg}</Text> : null}
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="del-confirm" label="Supprimer définitivement" disabled={code == null ? !old : code.trim().length < 4} loading={busy} onPress={del} />
        </View>
      </Sheet>
    </BandPage>
  );
}

// V12 (point 32) : la page « Moi » — la photo (« Changer la photo »), puis Nom, Anniversaire, Ville et Mon pas, chacun
// avec son icône ; dessous, la couleur de mon rond (quand il n'y a pas de photo)
const AVATAR_COLORS = [ink.blue, ink.pink, ink.orange, ink.green, ink.purple, ink.teal, ink.indigo, ink.night];
function MePage() {
  const s = useStyles();
  const m = useMetro();
  const { colors, scheme } = useTheme();
  const { data: acc } = useAccount();
  const [bdSheet, setBdSheet] = useState(false);
  const [bd, setBd] = useState({ day: 1, month: 1, year: 0 });
  const [photoBusy, setPhotoBusy] = useState(false);
  const [edit, setEdit] = useState<null | "name" | "city">(null);
  const [text, setText] = useState("");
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
    await updateProfile({ birthday: { day: bd.day, month: bd.month, year: bd.year || null } }).catch(quiet("compte:642"));
  };
  const saveText = () => {
    const v = text.trim();
    if (edit === "name" && v && v !== acc.name) renameAccount(v).catch(quiet("compte:646"));
    if (edit === "city" && v !== (acc.city ?? "")) updateProfile({ city: v }).catch(quiet("compte:647"));
    setEdit(null);
  };
  const cur = acc.color ?? AVATAR_COLORS[0];
  const pace = m.profile?.pace ?? "normal";

  return (
    <>
      <View style={s.hero}>
        <PressableScale testID="account-photo" onPress={pickPhoto} scaleTo={0.94} style={{ marginBottom: 6 }}>
          <Avatar acc={acc} size={84} />
          <View style={[s.camera, { backgroundColor: colors.brandPrimary, borderColor: colors.surfaceSecondary }]}>
            <Lucide name={photoBusy ? "loader" : "camera"} size={14} color={ink.white} />
          </View>
        </PressableScale>
        <Text testID="account-photo-change" style={[s.link, { color: colors.brandPrimary }]} onPress={pickPhoto}>
          {t("Changer la photo")}
        </Text>
        {acc.avatar ? (
          <Text testID="account-photo-remove" style={[s.link, { color: colors.error }]} onPress={() => updateProfile({ avatar: "" }).catch(quiet("compte:666"))}>
            {t("Retirer la photo")}
          </Text>
        ) : null}
      </View>

      <Group footer="Votre anniversaire s’ajoute à vos écrans et à ceux qu’on vous partage.">
        <Row testID="account-rename" icon="user" tint={TINT.gray} label="Nom" value={acc.name || ""} onPress={() => (setText(acc.name ?? ""), setEdit("name"))} />
        <Row
          testID="account-birthday"
          icon="cake"
          tint={TINT.purple}
          label="Anniversaire"
          value={acc.birthday ? birthdayLabel(acc.birthday) : "Ajouter"}
          onPress={() => (setBd(acc.birthday ? { day: acc.birthday.day, month: acc.birthday.month, year: acc.birthday.year ?? 0 } : { day: 1, month: 1, year: 0 }), setBdSheet(true))}
        />
        <Row testID="account-city" icon="globe" tint={TINT.teal} label="Ville" value={acc.city || "Ajouter"} onPress={() => (setText(acc.city ?? ""), setEdit("city"))} />
        <MenuRow
          testID="account-pace"
          icon="footprints"
          tint={TINT.purple}
          label="Mon pas"
          value={pace}
          options={[
            { value: "relaxed", label: "Tranquille", detail: "3,5 km/h" },
            { value: "normal", label: "Normal", detail: "4,8 km/h" },
            { value: "fast", label: "Pressé", detail: "6 km/h" },
          ]}
          onChange={(v: "relaxed" | "normal" | "fast") => m.patchProfile({ pace: v })}
        />
      </Group>

      {!acc.avatar ? (
        <Group title="Couleur de mon rond" footer="La couleur de votre rond quand vous n’avez pas de photo.">
          <View style={s.colors}>
            {AVATAR_COLORS.map((c) => {
              const dark = c === ink.night && scheme === "dark";
              return (
                <PressableScale key={c} testID={`account-color-${c}`} onPress={() => updateProfile({ color: c }).catch(quiet("compte:704"))} scaleTo={0.85} style={[s.dotRing, cur === c && { borderColor: dark ? colors.muted : c }]}>
                  <View style={[s.dot, { backgroundColor: c }, dark && { borderWidth: 1, borderColor: colors.muted }]} />
                </PressableScale>
              );
            })}
          </View>
        </Group>
      ) : null}

      <Sheet visible={edit != null} title={edit === "city" ? "Ville" : "Nom"} onClose={() => setEdit(null)} testID="account-text-sheet">
        <View style={s.sheetCard}>
          <Field icon={edit === "city" ? "globe" : "user"} value={text} onChange={(x) => setText(x.slice(0, 40))} placeholder={edit === "city" ? "Ville (météo, réseau)" : "Prénom"} testID="account-text" auto={edit === "name" ? "name" : undefined} />
        </View>
        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="account-text-save" label="Enregistrer" disabled={edit === "name" && !text.trim()} onPress={saveText} />
        </View>
      </Sheet>
      <Sheet
        visible={bdSheet}
        title="Votre anniversaire"
        onClose={() => setBdSheet(false)}
        testID="account-birthday-sheet"
        right={
          acc.birthday ? (
            <Text testID="bd-clear" style={[s.link, { color: colors.error }]} onPress={() => (setBdSheet(false), updateProfile({ clear_birthday: true }).catch(quiet("compte:728")))}>
              Retirer
            </Text>
          ) : undefined
        }
      >
        <View style={[s.sheetCard, { paddingVertical: 6 }]}>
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
    </>
  );
}

// V12 (point 32) : l'adresse e-mail du compte ; tant qu'elle n'est pas confirmée, le code reçu et « Renvoyer »
function EmailPage({ acc }: { acc: Account }) {
  return (
    <>
      <Group>
        <Row testID="account-email-address" label={acc.email} value={acc.email_verified ? "Confirmée" : "À confirmer"} chevron={false} />
      </Group>
      {!acc.email_verified ? <VerifyCard acc={acc} /> : null}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 10, paddingVertical: 8, paddingHorizontal: 22, alignItems: "center", gap: 4 },
  meRow: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 22, paddingVertical: 12, paddingLeft: 13, paddingRight: 14, borderRadius: radii.card, borderWidth: 1, borderColor: "rgba(255,255,255,0.45)", backgroundColor: ink.bandCard },
  meRound: { width: 64, height: 64, borderRadius: radii.round, backgroundColor: ink.white, alignItems: "center", justifyContent: "center" },
  meLetter: { fontFamily: fonts.bold, fontSize: fs.large },
  meName: { fontFamily: fonts.bold, fontSize: fs.large, color: ink.white },
  meSub: { fontFamily: fonts.regular, fontSize: fs.body, color: ink.white, opacity: 0.92, marginTop: 1 },
  tight: { marginTop: -14 }, // les cartes à 16 points l'une de l'autre
  deleteLink: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, textAlign: "center", paddingVertical: 14, marginTop: 6 },
  heroTitle: { fontFamily: fonts.semibold, fontSize: fs.heading, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted, textAlign: "center" },
  avatar: { width: 76, height: 76, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  avatarText: { fontFamily: fonts.semibold, fontSize: fs.large, color: c.onBrandPrimary },
  field: { minHeight: 50, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 10 },
  note: { paddingHorizontal: 16, paddingTop: 12, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  action: { fontFamily: fonts.regular, fontSize: fs.body },
  tileIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  camera: { position: "absolute", right: -2, bottom: -2, width: 28, height: 28, borderRadius: radii.round, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  link: { fontFamily: fonts.medium, fontSize: fs.text, paddingTop: 4 },
  colors: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  dotRing: { width: 36, height: 36, borderRadius: radii.round, borderWidth: 2.5, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  dot: { width: 26, height: 26, borderRadius: radii.round },
  sheetCard: { borderRadius: radii.card, marginTop: 6, backgroundColor: c.surfaceSecondary },
  sheetHead: { paddingHorizontal: 4, paddingTop: 14, paddingBottom: 2, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  sheetText: { paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted },
  banner: { marginTop: 18, borderRadius: radii.card, padding: 14, flexDirection: "row", gap: 12, alignItems: "flex-start" },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  bannerText: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 19, color: c.muted, marginTop: 2 },
}));
