// Choisir la grande gare du style « Gare » (Réglages › Transport, et la page Style quand on le choisit sans gare).
// V11 suite, point 4 : toutes les gares de France (dès 2 lettres, jusqu'à 30), chacune avec ses trains sous son nom.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { api } from "@/src/api";
import { Group, Row, TINT } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export function GareSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const gares = useQuery({
    queryKey: ["gares", q.trim()],
    enabled: visible,
    queryFn: () => api<{ gares: { id: string; name: string; kinds?: string }[]; realtime: boolean }>(`/gares?q=${encodeURIComponent(q.trim())}`),
    staleTime: 3600000,
  });
  return (
    <Sheet visible={visible} title="Choisir une gare" onClose={onClose} testID="gare-sheet">
      <View style={{ gap: 12 }}>
        <TextInput testID="gare-search" value={q} onChangeText={setQ} placeholder="Paris, Lyon, Lausanne…" placeholderTextColor={colors.muted} style={s.search} />
        <Group>
          {(gares.data?.gares ?? []).map((gr) => (
            <Row
              key={gr.id}
              testID={`gare-${gr.id}`}
              icon={gr.id.startsWith("ch:") ? "mountain-snow" : "train-front"}
              tint={TINT.indigo}
              label={gr.name}
              sub={gr.kinds || undefined}
              chevron={false}
              right={m.device?.gare?.id === gr.id ? <Text style={{ color: colors.brandPrimary, fontFamily: fonts.semibold }}>✓</Text> : undefined}
              onPress={() => {
                const gare = { ...gr, board: m.device?.gare?.board ?? "departs", trains: m.device?.gare?.trains ?? "tous" }; // V11 : l’onglet choisi reste (V13 : et les trains)
                m.patchDevice({ gare, transport_style: "gare" }, { gare, transport_style: "gare" });
                if (m.custom) m.patchProfile({ ...(m.profile?.sur_mesure ? { my_widgets: m.profile.widgets } : null), widgets: null, sur_mesure: false });
                if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
                onClose();
              }}
            />
          ))}
        </Group>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  search: { height: 46, borderRadius: radii.chip, paddingHorizontal: 14, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
}));
