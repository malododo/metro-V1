// V10.5 · « Personnaliser cette page » (accueil, partie Téléphone), rien de plus : les blocs (les voir ou non, leur
// ordre, au doigt par la poignée ≡) et Mes lignes (les voir ou non, leur ordre, les minutes à droite ou rien). Les raccourcis se changent
// seulement d'un appui long sur le raccourci (demandé par Malo). La couleur du bandeau reste dans Réglages › Apparence.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { DragList } from "@/src/components/DragList";
import { Group, Row, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge, Toggle } from "@/src/components/ui";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { orderLines, PHONE_BLOCKS, PhoneBlock, usePhoneHome } from "@/src/phoneHome";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type LineItem = { code: string; line: any; station: string };

// V11 (BUG 3) : la feuille défile de nouveau (src/components/Sheet.tsx) ; les lignes ont toutes la même hauteur et
// les interrupteurs sont ceux de l'appli (comme « Minutes à droite »)
export function PhoneHomeSheet({ visible, onClose, lines }: { visible: boolean; onClose: () => void; lines: LineItem[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [p, save] = usePhoneHome();

  const g = useGrouped();
  // V14 (point 2) : « Où allez-vous ? » reste toujours en haut : il n'est plus dans la liste à ranger
  const blocks = p.order.filter((k) => k !== "journey").map((k) => PHONE_BLOCKS.find((b) => b.key === k)!);
  const toggleBlock = (k: PhoneBlock, on: boolean) => save({ ...p, hidden: on ? p.hidden.filter((x) => x !== k) : [...p.hidden, k] });
  const sortedLines = orderLines(lines, (l) => l.code, p);
  const toggleLine = (code: string, on: boolean) => save({ ...p, linesHidden: on ? p.linesHidden.filter((x) => x !== code) : [...p.linesHidden, code] });
  // V10.5 : on range au doigt, par la poignée ≡, comme ses stations dans Mes lieux (DragList)
  const sep = () => <View style={[s.sep, { backgroundColor: colors.divider }]} />;

  return (
    // 12/12 (Malo, maquette A) : la feuille en gris de Réglages, chaque groupe dans sa carte blanche arrondie (avant :
    // tout blanc sur blanc, sans contour)
    <Sheet visible={visible} title={t("Personnaliser cette page")} onClose={onClose} testID="phone-home-sheet" grouped>
      <Group title="Les blocs" footer="Glissez par la poignée ≡ pour changer l’ordre.">
        <DragList
          testID="phone-blocks-drag"
          items={blocks}
          keyOf={(b) => b.key}
          onOrder={(keys) => save({ ...p, order: ["journey", ...(keys as PhoneBlock[])] })}
          separator={sep}
          render={(b, _i, handle, dragging) => (
            <View style={[s.dragRow, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }]} testID={`phone-block-${b.key}`}>
              <View style={[s.icon, { backgroundColor: b.tint }]}>
                <Lucide name={b.icon as any} size={17} color="#FFFFFF" />
              </View>
              <Text style={s.lineName} numberOfLines={1}>{t(b.label)}</Text>
              <Toggle value={!p.hidden.includes(b.key)} onChange={(on) => toggleBlock(b.key, on)} testID={`phone-block-${b.key}-on`} />
              {handle}
            </View>
          )}
        />
      </Group>

      <Group title="Mes lignes">
        {sortedLines.length ? (
          <DragList
            testID="phone-lines-drag"
            items={sortedLines}
            keyOf={(l) => l.code}
            onOrder={(keys) => save({ ...p, linesOrder: keys })}
            separator={sep}
            render={(l, _i, handle, dragging) => (
              <View style={[s.dragRow, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }]} testID={`phone-line-${l.code}`}>
                <LineBadge line={l.line} />
                <Text style={s.lineName} numberOfLines={1}>{l.station}</Text>
                <Toggle value={!p.linesHidden.includes(l.code)} onChange={(on) => toggleLine(l.code, on)} testID={`phone-line-${l.code}-on`} />
                {handle}
              </View>
            )}
          />
        ) : null}
        <ToggleRow testID="phone-lines-minutes" icon="timer" tint="#FF9500" label="Minutes à droite" value={p.minutes} onChange={(on) => save({ ...p, minutes: on })} />
        <Row testID="phone-lines-add" icon="plus" tint={colors.brandPrimary} label="Ajouter une ligne" onPress={() => (onClose(), router.push("/departs"))} />
      </Group>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  // V11 : toutes les lignes à la même hauteur ; 9/12 (Malo) : la poignée ≡ à droite, comme dans iOS
  dragRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 4, height: 52 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  sep: { height: 1, marginLeft: 55 },
  lineName: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
}));
