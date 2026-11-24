// V10.5 · « Personnaliser cette page » (accueil, partie Téléphone), rien de plus : les blocs (les voir ou non, leur
// ordre), Mes lignes (les voir ou non, leur ordre, les minutes à droite ou rien) et les quatre raccourcis. La couleur
// du bandeau reste dans Réglages › Apparence et langue.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { Pressable, Switch, View } from "react-native";

import { Group, Row, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge } from "@/src/components/ui";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { useLabo } from "@/src/labo";
import { orderLines, PHONE_BLOCKS, PhoneBlock, usePhoneHome } from "@/src/phoneHome";
import { MAX_SHORTCUTS, SHORTCUTS, shortcutAvailable, useShortcuts } from "@/src/shortcuts";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type LineItem = { code: string; line: any; station: string };

export function PhoneHomeSheet({ visible, onClose, lines }: { visible: boolean; onClose: () => void; lines: LineItem[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [p, save] = usePhoneHome();
  const [keys, saveKeys] = useShortcuts();
  const [labo] = useLabo();

  const move = <T,>(list: T[], i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };
  const arrows = (testID: string, i: number, n: number, onMove: (d: -1 | 1) => void) => (
    <View style={s.arrows}>
      <Pressable testID={`${testID}-up`} disabled={i === 0} onPress={() => onMove(-1)} hitSlop={6} style={[s.arrow, i === 0 && { opacity: 0.3 }]}>
        <Lucide name="chevron-up" size={18} color={colors.brandPrimary} />
      </Pressable>
      <Pressable testID={`${testID}-down`} disabled={i === n - 1} onPress={() => onMove(1)} hitSlop={6} style={[s.arrow, i === n - 1 && { opacity: 0.3 }]}>
        <Lucide name="chevron-down" size={18} color={colors.brandPrimary} />
      </Pressable>
    </View>
  );
  const blocks = p.order.map((k) => PHONE_BLOCKS.find((b) => b.key === k)!);
  const toggleBlock = (k: PhoneBlock, on: boolean) => save({ ...p, hidden: on ? p.hidden.filter((x) => x !== k) : [...p.hidden, k] });
  const sortedLines = orderLines(lines, (l) => l.code, p);
  const lineCodes = sortedLines.map((l) => l.code);
  const toggleLine = (code: string, on: boolean) => save({ ...p, linesHidden: on ? p.linesHidden.filter((x) => x !== code) : [...p.linesHidden, code] });
  const avail = SHORTCUTS.filter((x) => shortcutAvailable(x.key, labo));
  const pick = (k: (typeof SHORTCUTS)[number]["key"]) => {
    if (keys.includes(k)) return saveKeys(keys.filter((x) => x !== k));
    if (keys.length >= MAX_SHORTCUTS) return;
    saveKeys([...keys, k]);
  };

  return (
    <Sheet visible={visible} title={t("Personnaliser cette page")} onClose={onClose} testID="phone-home-sheet">
      <Group title="Les blocs" footer="Les flèches rangent les blocs dans l’ordre de la page.">
        {blocks.map((b, i) => (
          <Row
            key={b.key}
            testID={`phone-block-${b.key}`}
            icon={b.icon}
            tint={b.tint}
            label={b.label}
            chevron={false}
            right={
              <View style={s.right}>
                {arrows(`phone-block-${b.key}`, i, blocks.length, (d) => save({ ...p, order: move(p.order, i, d) }))}
                <Switch value={!p.hidden.includes(b.key)} onValueChange={(on) => toggleBlock(b.key, on)} testID={`phone-block-${b.key}-on`} />
              </View>
            }
          />
        ))}
      </Group>

      <Group title="Mes lignes">
        {sortedLines.map((l, i) => (
          <View key={l.code} style={s.lineRow} testID={`phone-line-${l.code}`}>
            <LineBadge line={l.line} />
            <Text style={s.lineName} numberOfLines={1}>{l.station}</Text>
            {arrows(`phone-line-${l.code}`, i, sortedLines.length, (d) => save({ ...p, linesOrder: move(lineCodes, i, d) }))}
            <Switch value={!p.linesHidden.includes(l.code)} onValueChange={(on) => toggleLine(l.code, on)} testID={`phone-line-${l.code}-on`} />
          </View>
        ))}
        <ToggleRow testID="phone-lines-minutes" icon="timer" tint="#FF9500" label="Minutes à droite" value={p.minutes} onChange={(on) => save({ ...p, minutes: on })} />
        <Row testID="phone-lines-add" icon="plus" tint="#0A84FF" label="Ajouter une ligne" onPress={() => (onClose(), router.push("/departs"))} />
      </Group>

      <Group title="Raccourcis" footer="Choisissez-en quatre.">
        {avail.map((x) => {
          const on = keys.includes(x.key);
          return (
            <Row
              key={x.key}
              testID={`phone-shortcut-${x.key}`}
              icon={x.icon}
              tint={x.tint}
              label={x.label}
              chevron={false}
              onPress={() => pick(x.key)}
              right={<View style={{ width: 24, alignItems: "center" }}>{on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>}
            />
          );
        })}
      </Group>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  right: { flexDirection: "row", alignItems: "center", gap: 10 },
  arrows: { flexDirection: "row", gap: 2 },
  arrow: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 52 },
  lineName: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
}));
