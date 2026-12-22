// 10.0 — Briques communes aux deux endroits des réglages (Réglages de l'écran, Réglages du téléphone) :
//  - la recherche, qui trouve un réglage des DEUX côtés et dit sous chaque résultat où il est rangé ;
//  - ElsewhereRow, la ligne « Régler dans … » : quand une page a besoin d'un réglage rangé de l'autre côté, elle montre
//    ce lien, jamais une copie du réglage (le test scripts/check-settings.js les reconnaît à leur testID « elsewhere-… ») ;
//  - Soon, la pastille « bientôt » d'un interrupteur gardé que l'appli n'utilise pas encore (Accessibilité, Labo) ;
//  - SwitchRow, une ligne à interrupteur dont le nom et la phrase s'affichent en entier (la pastille « bientôt »
//    se place après le nom, jamais à la place du texte).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Group, Row } from "@/src/components/IosList";
import { Toggle } from "@/src/components/ui";
import { Text, TextInput } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { searchSettings, Side, SIDE_LABEL, synonymsHit, whereOf } from "@/src/settingsIndex";
import { isWeb } from "@/src/web";
import { fonts, getAccentIcons, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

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

/** « bientôt » : l'interrupteur est gardé, mais l'appli ne s'en sert pas encore */
export function Soon() {
  const s = useStyles();
  return (
    <View style={s.soon}>
      <Text style={s.soonText}>{t("bientôt")}</Text>
    </View>
  );
}

/** Une ligne à interrupteur : pastille d'icône, nom (et « bientôt »), phrase en entier, interrupteur */
export function SwitchRow({ icon, tint, label, sub, soon, value, onChange, testID }: {
  icon: string;
  tint: string;
  label: string;
  sub?: string;
  soon?: boolean;
  value: boolean;
  onChange: (v: boolean) => void;
  testID: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const mono = getAccentIcons() && tint !== ink.red; // comme les pastilles des listes (Apparence › « Icônes à ma couleur »)
  return (
    <View style={s.switchRow} testID={`${testID}-row`}>
      <View style={[s.switchIcon, { backgroundColor: mono ? colors.brandPrimary : tint }]}>
        <Lucide name={icon as any} size={17} color={mono ? colors.onBrandPrimary : ink.white} />
      </View>
      <View style={s.switchBody}>
        <View style={s.switchHead}>
          <Text style={s.switchLabel}>{t(label)}</Text>
          {soon ? <Soon /> : null}
        </View>
        {sub ? <Text style={s.switchSub}>{t(sub)}</Text> : null}
      </View>
      <Toggle label={label} testID={testID} value={value} onChange={onChange} />
    </View>
  );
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

// ce qu'un navigateur n'a pas : jamais proposé dans la recherche des réglages
const WEB_OFF = ["/widgets", "/reglages/reveil-telephone", "/reglages/icone", "/reglages/hors-ligne", "/reglages/mise-a-jour"];

function SearchResults({ q, onGo }: { q: string; onGo: () => void }) {
  const s = useStyles();
  const router = useRouter();
  const found = searchSettings(q, t).filter((e) => !(isWeb && WEB_OFF.some((x) => e.go.startsWith(x)))); // V14 (SITE-04)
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
  search: { marginTop: 14, height: 44, borderRadius: radii.tile, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 0 },
  // V12.0.3 : la même hauteur que les autres rangées (48) — l'interrupteur fait 48 de haut à lui seul ; avec 10 de marge
  // dessus et dessous, ces rangées faisaient 68 (Accessibilité, Notifications…). La marge va au texte (s'il a 2 lignes)
  switchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  switchIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  switchBody: { flex: 1, gap: 2, paddingVertical: 10 },
  switchHead: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 8, rowGap: 4 },
  switchLabel: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  switchSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  soon: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: c.surfaceTertiary },
  soonText: { fontFamily: fonts.medium, fontSize: fs.small, color: c.muted },
  also: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
