// Réglages › Compte : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone et les partager.
// Sans compte, tout marche aussi : les réglages restent sur le serveur, liés au code de chaque écran.
// 10.0 : un bandeau clair tant que l'adresse n'est pas confirmée (et l'heure du dernier mail), l'état de chaque écran
// (à jour, hors ligne depuis…), et la sauvegarde : automatique, exportée dans un fichier, restaurée après vérification.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { switchDevice, useDevice, useScreenStates } from "@/src/api";
import { Account, applyRestore, changePassword, deleteAccount, exportBackup, listBackups, logout, logoutOthers, previewRestore, relinkThisPhone, renameAccount, resendVerify, RestorePreview, RestoreSource, ServerBackup, setAutoBackup, unlinkDevice, updateProfile, useAccount, verifyEmail } from "@/src/account";
import { AccountForm, errText, Field } from "@/src/components/AccountForm";
import { Avatar } from "@/src/components/Avatar";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { locale, t } from "@/src/i18n";
import { Sheet } from "@/src/components/Sheet";
import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const YEARS = [0, ...Array.from({ length: 100 }, (_, i) => new Date().getFullYear() - i)];
const AVATAR_COLORS = ["#0A84FF", "#FF2D55", "#FF9500", "#34C759", "#AF52DE", "#30B0C7", "#5856D6", "#1C1C1E"];

export default function AccountPage() {
  const { data: acc, isLoading } = useAccount();
  return (
    <SubPage title="Compte" testID="settings-account">
      {isLoading ? null : acc ? <Profile /> : <AccountForm />}
    </SubPage>
  );
}

// Confirmer l'e-mail (10.0) : un bandeau clair en tête — quand le dernier mail est parti, ou pourquoi il n'est pas parti —,
// le code à 6 chiffres reçu, et « Renvoyer » (au plus un envoi par minute : le bouton dit combien de temps attendre).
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
    setMsg(null);
    resendVerify()
      .then((r) => {
        if (r.verified) return setMsg(t("Votre adresse est déjà confirmée."));
        if (r.retry_after) return setWait(r.retry_after);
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

// « 3 lieux », « 1 réveil » : le nombre et le mot, traduits ensemble (gabarits de src/i18n10/compte.ts)
export const cnt = (k: number, one: string, many: string) => t(`${k} ${k > 1 ? many : one}`);

// « à jour », « hors ligne depuis 2 j », « jamais connecté » : l'état d'un écran, sans jargon
function stateLabel(st?: { status: string; online?: boolean | null; minutes_ago?: number | null; paired?: boolean }) {
  if (!st || st.status === "unknown") return null;
  if (st.status === "locked") return t("protégé par un code");
  if (st.paired === false || st.minutes_ago == null) return t("jamais connecté");
  if (st.online) return t("à jour");
  const m = st.minutes_ago;
  return t(m < 60 ? `hors ligne depuis ${m} min` : m < 1440 ? `hors ligne depuis ${Math.round(m / 60)} h` : `hors ligne depuis ${Math.round(m / 1440)} j`);
}

// Sauvegarde (10.0) : automatique chaque nuit sur le serveur, ou dans un fichier ; la restauration montre d'abord ce
// qu'elle va remettre (lieux, lignes, cases, réveils) et ne s'applique qu'après confirmation.
function BackupGroup({ acc, id, name }: { acc: Account; id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const when = acc.backup_at ? new Date(acc.backup_at).toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <>
      <Group title="Sauvegarde" footer={err ?? "Lieux, lignes, cases de l’écran, réveils et anniversaires. Les mots de passe ne sont jamais sauvegardés."}>
        <ToggleRow
          testID="account-auto-backup"
          icon="cloud-upload"
          tint={TINT.blue}
          label="Sauvegarde automatique"
          sub={acc.auto_backup !== false ? (when ? `Dernière : ${when}` : "Chaque nuit, sur le serveur") : "Désactivée"}
          value={acc.auto_backup !== false}
          onChange={(v) => setAutoBackup(v).catch(() => setErr(t("Pas de connexion au serveur.")))}
        />
        <Row testID="account-export" icon="download" tint={TINT.green} label="Exporter dans un fichier" chevron={false} onPress={() => (setErr(null), exportBackup(id, name).catch(() => setErr(t("Export impossible pour le moment."))))} />
        <Row testID="account-restore" icon="history" tint={TINT.purple} label="Restaurer…" onPress={() => (setErr(null), setOpen(true))} />
      </Group>
      <RestoreSheet visible={open} id={id} name={name} onClose={() => setOpen(false)} />
    </>
  );
}

function RestoreSheet({ visible, id, name, onClose }: { visible: boolean; id: string; name: string; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [list, setList] = useState<ServerBackup[] | null>(null);
  const [src, setSrc] = useState<RestoreSource | null>(null);
  const [prev, setPrev] = useState<RestorePreview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setSrc(null);
    setPrev(null);
    setMsg(null);
    setDone(false);
    listBackups(id).then(setList).catch(() => setList([]));
  }, [visible, id]);
  const check = async (x: RestoreSource) => {
    setBusy(true);
    setMsg(null);
    try {
      setPrev(await previewRestore(id, x));
      setSrc(x);
    } catch (e) {
      setMsg(t((e as { status?: number })?.status === 400 ? "Ce fichier n’est pas une sauvegarde de Quai d’heure." : "Pas de connexion au serveur."));
    } finally {
      setBusy(false);
    }
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "*/*"], copyToCacheDirectory: true, multiple: false }).catch(() => null);
    const uri = r && !r.canceled ? r.assets?.[0]?.uri : null;
    if (!uri) return;
    try {
      const text = await (await fetch(uri)).text();
      await check({ file: text });
    } catch {
      setMsg(t("Fichier illisible."));
    }
  };
  const apply = async () => {
    if (!src) return;
    setBusy(true);
    try {
      await applyRestore(id, src, name);
      setDone(true);
    } catch {
      setMsg(t("La restauration n’a pas abouti. Rien n’a changé."));
    } finally {
      setBusy(false);
    }
  };
  const sum = (x: { places: number; lines: number; widgets: number; alarms: number; birthdays: number }) =>
    [cnt(x.places, "lieu", "lieux"), cnt(x.lines, "ligne", "lignes"), cnt(x.widgets, "case", "cases"), cnt(x.alarms, "réveil", "réveils")].join(" · ");
  const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(locale(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");
  return (
    <Sheet visible={visible} title="Restaurer" onClose={onClose} testID="account-restore-sheet">
      {done ? (
        <View style={{ alignItems: "center", gap: 10, paddingVertical: 10 }}>
          <Lucide name="circle-check" size={44} color={TINT.green} />
          <Text style={s.heroTitle}>{t("C’est restauré")}</Text>
          <Text style={s.heroText}>{t("L’écran affiche ses réglages restaurés à sa prochaine connexion. L’état d’avant est gardé dans les sauvegardes.")}</Text>
          <PrimaryButton testID="restore-close" label="OK" onPress={onClose} />
        </View>
      ) : prev ? (
        <View style={{ gap: 12 }}>
          <View style={[s.sheetCard, { backgroundColor: g.page, padding: 14, gap: 6 }]}>
            <Text style={s.bannerTitle}>{prev.exported_at ? t(`Sauvegarde du ${day(prev.exported_at)}`) : t("Sauvegarde")}</Text>
            <Text style={s.bannerText}>{t(`Elle remet : ${sum(prev.summary)}`)}</Text>
            <Text style={s.bannerText}>{t(`Aujourd’hui : ${sum(prev.current)}`)}</Text>
          </View>
          <Text style={s.heroText}>{t("Les réglages actuels de l’écran seront remplacés. Ils sont d’abord sauvegardés, pour pouvoir revenir en arrière.")}</Text>
          <PrimaryButton testID="restore-apply" label="Restaurer ces réglages" loading={busy} onPress={apply} />
          <Text testID="restore-back" style={[s.link, { color: colors.brandPrimary, textAlign: "center" }]} onPress={() => (setPrev(null), setSrc(null))}>
            {t("Choisir une autre sauvegarde")}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Row testID="restore-file" icon="file-up" tint={TINT.green} label="Depuis un fichier" sub="Une sauvegarde exportée (.json)" onPress={pickFile} />
          <Text style={[s.note, { paddingTop: 4 }]}>{t("Sauvegardes du serveur")}</Text>
          {list == null ? (
            <Text style={s.heroText}>{t("Chargement…")}</Text>
          ) : list.length ? (
            list.map((b) => (
              <Row
                key={b.id}
                testID={`restore-${b.id}`}
                icon={b.kind === "auto" ? "cloud" : "rotate-ccw"}
                tint={b.kind === "auto" ? TINT.blue : TINT.gray}
                label={day(b.at)}
                sub={`${b.kind === "auto" ? "Automatique" : "Avant une restauration"} · ${sum(b.summary)}`}
                onPress={() => check({ backup_id: b.id })}
              />
            ))
          ) : (
            <Text style={s.heroText}>{t("Aucune sauvegarde sur le serveur pour l’instant.")}</Text>
          )}
          {busy ? <Text style={s.heroText}>{t("Vérification…")}</Text> : null}
          {msg ? <Text style={[s.heroText, { color: colors.error }]}>{msg}</Text> : null}
        </View>
      )}
    </Sheet>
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
  const { data: states = {} } = useScreenStates();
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

      {!acc.email_verified ? <VerifyCard acc={acc} /> : null}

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
            sub={stateLabel(states[d.id]) ?? undefined}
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

      {device?.device_id ? <BackupGroup acc={acc} id={device.device_id} name={acc.devices.find((d) => d.id === device.device_id)?.name ?? device.device_id} /> : null}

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
  banner: { marginTop: 18, borderRadius: 16, padding: 14, flexDirection: "row", gap: 12, alignItems: "flex-start" },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  bannerText: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19, color: c.muted, marginTop: 2 },
}));
