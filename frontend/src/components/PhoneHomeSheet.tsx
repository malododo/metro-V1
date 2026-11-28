// V10.5 · « Personnaliser cette page » (accueil, partie Téléphone), rien de plus : les blocs (les voir ou non, leur
// ordre, au doigt par la poignée ≡) et Mes lignes (les voir ou non, leur ordre, les minutes à droite ou rien). Les raccourcis se changent
// seulement d'un appui long sur le raccourci (demandé par Malo). La couleur du bandeau reste dans Réglages › Apparence.
import Lucide from "@react-native-vector-icons/lucide";
import { Switch, View } from "react-native";

import { DragList } from "@/src/components/DragList";
import { Group, Row, ToggleRow, useGrouped } from "@/src/components/IosList";
import { LineBadge } from "@/src/components/ui";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { orderLines, PHONE_BLOCKS, PhoneBlock, usePhoneHome } from "@/src/phoneHome";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type LineItem = { code: string; line: any; station: string };

// V11 (BUG 3, maquette « perso-v11 ») : plus une feuille du bas (hauteur fixe, geste vertical disputé entre la feuille,
// la liste et les poignées : on ne pouvait plus descendre) mais le contenu d'une vraie page qui défile,
// app/personnaliser.tsx (« Retour · Personnaliser · OK ») ; seule la poignée ≡ déplace une ligne.
export function PhoneHomeEditor({ lines, onAddLine }: { lines: LineItem[]; onAddLine: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [p, save] = usePhoneHome();

  const g = useGrouped();
  const blocks = p.order.map((k) => PHONE_BLOCKS.find((b) => b.key === k)!);
  const toggleBlock = (k: PhoneBlock, on: boolean) => save({ ...p, hidden: on ? p.hidden.filter((x) => x !== k) : [...p.hidden, k] });
  const sortedLines = orderLines(lines, (l) => l.code, p);
  const toggleLine = (code: string, on: boolean) => save({ ...p, linesHidden: on ? p.linesHidden.filter((x) => x !== code) : [...p.linesHidden, code] });
  // V10.5 : on range au doigt, par la poignée ≡, comme ses stations dans Mes lieux (DragList)
  const sep = () => <View style={[s.sep, { backgroundColor: colors.divider }]} />;

  return (
    <View testID="phone-home-sheet">
      <Group title="Les blocs" footer="Glissez par la poignée ≡ pour changer l’ordre.">
        <DragList
          testID="phone-blocks-drag"
          items={blocks}
          keyOf={(b) => b.key}
          onOrder={(keys) => save({ ...p, order: keys as PhoneBlock[] })}
          separator={sep}
          render={(b, _i, handle, dragging) => (
            <View style={[s.dragRow, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }]} testID={`phone-block-${b.key}`}>
              {handle}
              <View style={[s.icon, { backgroundColor: b.tint }]}>
                <Lucide name={b.icon as any} size={17} color="#FFFFFF" />
              </View>
              <Text style={s.lineName} numberOfLines={1}>{t(b.label)}</Text>
              <Switch value={!p.hidden.includes(b.key)} onValueChange={(on) => toggleBlock(b.key, on)} testID={`phone-block-${b.key}-on`} />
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
                {handle}
                <LineBadge line={l.line} />
                <Text style={s.lineName} numberOfLines={1}>{l.station}</Text>
                <Switch value={!p.linesHidden.includes(l.code)} onValueChange={(on) => toggleLine(l.code, on)} testID={`phone-line-${l.code}-on`} />
              </View>
            )}
          />
        ) : null}
        <ToggleRow testID="phone-lines-minutes" icon="timer" tint="#FF9500" label="Minutes à droite" value={p.minutes} onChange={(on) => save({ ...p, minutes: on })} />
        <Row testID="phone-lines-add" icon="plus" tint="#0A84FF" label="Ajouter une ligne" onPress={onAddLine} />
      </Group>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  dragRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 4, paddingRight: 16, height: 52 }, // V11 : toutes les lignes à la même hauteur
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  sep: { height: 1, marginLeft: 54 },
  lineName: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
}));
