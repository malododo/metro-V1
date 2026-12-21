// Site › Mon espace (8.0) : créer son compte ici aussi (mot de passe, ou un simple code par e-mail), s'y connecter, puis
// voir les prochains passages de ses écrans — ceux du compte et ceux qu'on vous partage — remis à jour chaque minute.
// Chaque écran s'ouvre aussi en « mode tableau » : une tablette, un ordinateur, devient un OptiGo. Et sur iPhone,
// l'appli web s'installe sur l'écran d'accueil.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { askLogout, useAccount } from "@/src/account";
import { api, DashboardView, switchDevice } from "@/src/api";
import { AccountForm } from "@/src/components/AccountForm";
import { isIosWeb } from "@/src/components/InstallHint";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

function DeviceCard({ id, name, by }: { id: string; name: string; by?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["web-dash", id],
    queryFn: () => api<DashboardView>(`/dashboard/${id}`),
    refetchInterval: 60000,
  });
  const entries = (data?.transit ?? []).filter((e: any) => e.visible !== false).slice(0, 4);
  return (
    <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]} testID={`space-device-${id}`}>
      <View style={s.cardHead}>
        <View style={[s.cardIcon, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="monitor" size={16} color={ink.white} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle} numberOfLines={1}>{name}</Text>
          {by ? <Text style={s.muted} numberOfLines={1}>Partagé par {by}</Text> : null}
        </View>
        {data?.time ? <Text style={s.time}>{data.time}</Text> : null}
      </View>
      {isLoading ? <Text style={s.muted}>Chargement…</Text> : isError ? <Text style={s.muted}>Écran injoignable pour le moment.</Text> : null}
      {entries.map((e: any) => (
        <View key={e.id} style={s.row}>
          {e.line ? <LineBadge line={e.line} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={s.station} numberOfLines={1}>{e.station}</Text>
            <Text style={s.muted} numberOfLines={1}>{e.direction ? `→ ${e.direction}` : "Les deux directions"}</Text>
          </View>
          <Text style={s.minutes}>{e.minutes != null ? `${e.minutes} min` : "—"}</Text>
        </View>
      ))}
      {data && !entries.length && !isLoading ? <Text style={s.muted}>Aucun transport choisi sur cet écran.</Text> : null}
      <View style={s.cardActions}>
        <Pressable testID={`space-board-${id}`} onPress={() => router.push(`/tableau?d=${id}` as any)} style={[s.pill, { backgroundColor: colors.onSurface }]}>
          <Lucide name="maximize" size={15} color={colors.surface} />
          <Text style={[s.pillText, { color: colors.surface }]}>Mode tableau</Text>
        </Pressable>
        <Pressable
          testID={`space-open-${id}`}
          onPress={async () => {
            await switchDevice(id).catch(() => undefined);
            router.push("/dashboard");
          }}
          style={[s.pill, { backgroundColor: colors.surface }]}
        >
          <Lucide name="sliders-horizontal" size={15} color={colors.onSurface} />
          <Text style={[s.pillText, { color: colors.onSurface }]}>Régler</Text>
        </Pressable>
      </View>
    </View>
  );
}

const PERKS: [string, string, string][] = [
  ["radio", "Vos passages, en direct", "Les départs de vos écrans, ici, depuis n’importe quel ordinateur."],
  ["tablet", "Le mode tableau", "Une tablette ou un vieil ordinateur devient un OptiGo, en grand, qui reste allumé."],
  ["users", "À plusieurs", "Partagez un écran avec vos proches : chacun le règle de son côté."],
  ["smartphone", "Sur iPhone aussi", "L’appli web s’installe sur l’écran d’accueil, depuis Safari."],
];

export default function Space() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 860;
  const half = (Math.min(width, 980) - 40 - 14) / 2;
  const { data: acc, isLoading } = useAccount();
  const ios = isIosWeb();
  return (
    <ScrollView style={s.page} contentContainerStyle={s.content} testID="site-space">
      <View style={s.nav}>
        <Pressable onPress={() => router.replace("/")} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Lucide name="chevron-left" size={20} color={colors.onSurface} />
          <Text style={s.brand}>OptiGo</Text>
        </Pressable>
        {acc ? (
          <Pressable onPress={() => askLogout(() => router.replace("/"))} hitSlop={8} testID="space-logout">
            <Text style={[s.link, { color: colors.brandPrimary }]}>Se déconnecter</Text>
          </Pressable>
        ) : null}
      </View>
      {isLoading ? null : acc ? (
        <View style={{ gap: 16 }}>
          <Text style={s.h1}>Bonjour{acc.name ? ` ${acc.name}` : ""}</Text>
          <Text style={s.lead}>Les prochains passages de vos écrans, mis à jour chaque minute.</Text>
          <View style={[{ gap: 14 }, wide && { flexDirection: "row", flexWrap: "wrap" }]}>
            {[...acc.devices.map((d) => ({ ...d, by: "" })), ...acc.shared].map((d) => (
              <View key={d.id} style={wide ? { width: half } : null}>
                <DeviceCard id={d.id} name={d.name} by={d.by} />
              </View>
            ))}
          </View>
          {!acc.devices.length && !acc.shared.length ? (
            <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]}>
              <Text style={s.cardTitle}>Aucun écran relié pour l’instant</Text>
              <Text style={s.muted}>Connectez-vous avec ce compte dans l’appli : vos écrans s’y ajoutent tout seuls. Ou réglez-en un ici, dans l’appli web.</Text>
              <Pressable onPress={() => router.push("/demarrer" as any)} style={[s.pill, { backgroundColor: colors.brandPrimary, alignSelf: "flex-start", marginTop: 6 }]}>
                <Text style={[s.pillText, { color: ink.white }]}>Ouvrir l’appli web</Text>
              </Pressable>
            </View>
          ) : null}
          {ios ? <IphoneCard /> : null}
        </View>
      ) : (
        <View style={[{ gap: 30 }, wide && { flexDirection: "row", alignItems: "flex-start" }]}>
          <View style={[{ gap: 12 }, wide && { flex: 1, paddingTop: 10 }]}>
            <Text style={s.h1}>Mon espace</Text>
            <Text style={s.lead}>Créez votre compte en un instant, ou connectez-vous avec celui de l’appli.</Text>
            <View style={{ gap: 16, marginTop: 14 }}>
              {PERKS.map(([icon, title, text]) => (
                <View key={icon} style={s.perk}>
                  <View style={[s.perkIcon, { backgroundColor: colors.surfaceSecondary }]}>
                    <Lucide name={icon as any} size={19} color={colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.perkTitle}>{title}</Text>
                    <Text style={s.muted}>{text}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
          <View style={[s.formBox, wide ? { width: 420 } : null]} testID="space-form">
            <AccountForm site start="signup" />
          </View>
        </View>
      )}
    </ScrollView>
  );
}

// Sur iPhone : poser l'appli web sur l'écran d'accueil
function IphoneCard() {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]} testID="space-iphone">
      <Text style={s.cardTitle}>Sur votre iPhone</Text>
      {[
        ["share", "Touchez Partager, en bas de Safari"],
        ["square-plus", "Choisissez « Sur l’écran d’accueil »"],
        ["sparkles", "OptiGo s’ouvre en plein écran, comme une appli"],
      ].map(([icon, text], i) => (
        <View key={icon} style={s.row}>
          <View style={[s.stepNum, { borderColor: colors.brandPrimary }]}>
            <Text style={[s.stepNumText, { color: colors.brandPrimary }]}>{i + 1}</Text>
          </View>
          <Lucide name={icon as any} size={18} color={colors.brandPrimary} />
          <Text style={[s.muted, { flex: 1, fontSize: fs.text, color: colors.onSurface }]}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.surface },
  content: { width: "100%", maxWidth: 980, alignSelf: "center", paddingHorizontal: 20, paddingBottom: 60 },
  nav: { height: 72, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { fontFamily: fonts.bold, fontSize: fs.heading, color: c.onSurface },
  link: { fontFamily: fonts.semibold, fontSize: fs.text },
  h1: { fontFamily: fonts.bold, fontSize: 40, letterSpacing: -1.3, color: c.onSurface },
  lead: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 26, color: c.muted, maxWidth: 560 },
  perk: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  perkIcon: { width: 40, height: 40, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  perkTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  formBox: { borderRadius: radii.card, borderWidth: 1, borderColor: c.border, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 22 },
  card: { borderRadius: radii.card, padding: 18, gap: 10 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  cardActions: { flexDirection: "row", gap: 8, marginTop: 4 },
  pill: { flexDirection: "row", alignItems: "center", gap: 7, height: 38, paddingHorizontal: 15, borderRadius: radii.round },
  pillText: { fontFamily: fonts.semibold, fontSize: fs.text },
  time: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 5 },
  station: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  minutes: { fontFamily: fonts.bold, fontSize: fs.title, color: c.onSurface },
  muted: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted },
  stepNum: { width: 26, height: 26, borderRadius: radii.round, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  stepNumText: { fontFamily: fonts.bold, fontSize: fs.small },
}));
