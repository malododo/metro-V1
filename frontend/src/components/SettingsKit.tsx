// 10.0 — Briques communes aux deux endroits des réglages (Réglages de l'écran, Réglages du téléphone) :
//  - la recherche, qui trouve un réglage des DEUX côtés et dit sous chaque résultat où il est rangé ;
//  - ElsewhereRow, la ligne « Régler dans … » : quand une page a besoin d'un réglage rangé de l'autre côté, elle montre
//    ce lien, jamais une copie du réglage (le test scripts/check-settings.js les reconnaît à leur testID « elsewhere-… »).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Group, Row } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { searchSettings, Side, SIDE_LABEL, synonymsHit, whereOf } from "@/src/settingsIndex";
import { fonts, makeStyles, useTheme } from "@/src/theme";

/** « Régler dans Réglages du téléphone › Notifications », traduit morceau par morceau */
export function reglerDans(side: Side | null, place?: string) {
  const where = [side ? t(SIDE_LABEL[side]) : "", place ? t(place) : ""].filter(Boolean).join(" › ");
  return t(`Régler dans ${where}`);
}

/** Lien vers un réglage rangé ailleurs (l'autre côté, ou une autre page du même côté) */
export function ElsewhereRow({
  label,
  side,
  place,
  to,
  value,
  icon = "arrow-up-right",
  tint,
  testID,
}: {
  label: string;
  side: Side | null; // null : une autre page du même côté
  place?: string;
  to: string;
  value?: string;
  icon?: string;
  tint?: string;
  testID: string; // commence par « elsewhere- »
}) {
  const router = useRouter();
  return <Row testID={testID} icon={icon} tint={tint} label={label} sub={reglerDans(side, place)} value={value} onPress={() => router.push(to as any)} />;
}

/** La recherche : le champ, et ses résultats à la place de la page tant qu'on cherche. */
export function useSettingsSearch(testID = "settings-search") {
  const [q, setQ] = useState("");
  const field = <SearchField q={q} setQ={setQ} testID={testID} />;
  const results = q.trim() ? <SearchResults q={q} onGo={() => setQ("")} /> : null;
  return { q, field, results };
}

function SearchField({ q, setQ, testID }: { q: string; setQ: (v: string) => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.search, { backgroundColor: colors.surfaceTertiary }]}>
      <Lucide name="search" size={17} color={colors.muted} />
      <TextInput
        testID={testID}
        value={q}
        onChangeText={setQ}
        placeholder="Rechercher un réglage"
        placeholderTextColor={colors.muted}
        style={s.searchInput}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel={t("Rechercher un réglage")}
      />
      {q ? (
        <Pressable onPress={() => setQ("")} hitSlop={10} testID={`${testID}-clear`} accessibilityLabel={t("Effacer")}>
          <Lucide name="circle-x" size={17} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function SearchResults({ q, onGo }: { q: string; onGo: () => void }) {
  const s = useStyles();
  const router = useRouter();
  const found = searchSettings(q, t);
  const also = synonymsHit(q, found, t);
  return (
    <>
      <Group title={found.length ? undefined : "Aucun réglage"} footer={found.length ? undefined : "Essayez un autre mot : réveil, nuit, police, photo, WhatsApp…"} testID="settings-search-results">
        {found.map((e) => (
          <Row
            key={`${e.side}${e.label}`}
            testID={`found-${e.go}`}
            icon={e.icon}
            tint={e.tint}
            label={e.label}
            sub={whereOf(e)}
            onPress={() => {
              onGo();
              router.push(e.go as any);
            }}
          />
        ))}
      </Group>
      {also.length ? <Text style={s.also}>{`${t("Aussi trouvé avec :")} ${also.join(", ")}`}</Text> : null}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  search: { marginTop: 14, height: 44, borderRadius: 14, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface, paddingVertical: 0 },
  also: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
