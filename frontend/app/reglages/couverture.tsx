// Réglages › À propos › Couverture (10.0) : toute la France. Pour chaque région, la part des habitants dont la commune a
// un arrêt à moins de 2,5 km (horaires), puis un arrêt d'un réseau aux minutes en direct. Les chiffres viennent du calcul
// de la semaine sur le serveur (GET /coverage/france ← backend/tools/build_france.py, d'après transport.data.gouv.fr et
// l'INSEE) : rien n'est écrit à la main. Toucher une région : ses réseaux et les communes de plus de 2 000 habitants
// encore sans arrêt.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { COVER_KEY, type CoverRegion, fetchCover } from "@/src/coverage";
import { PrimaryButton } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, fs } from "@/src/theme";

const pct = (n: number) => `${n} %`;

export default function Couverture() {
  const s = useStyles();
  const q = useQuery({ queryKey: COVER_KEY, queryFn: fetchCover, staleTime: 60 * 60_000 });
  const [open, setOpen] = useState<CoverRegion | null>(null);
  const d = q.data;
  const built = d?.built ? new Date(d.built).toLocaleDateString(locale(), { day: "numeric", month: "long" }) : "";
  return (
    <SubPage title="Couverture" back="À propos" testID="coverage-france">
      <Text style={s.head}>{t("Toute la France")}</Text>
      <Text style={s.lead}>{t("Horaires de tous les réseaux publics : bus, cars régionaux, TER, métro, tram. Les minutes en direct partout où le réseau les publie.")}</Text>
      {q.isLoading ? <ActivityIndicator style={{ marginTop: 30 }} /> : null}
      {q.isError ? (
        <View style={{ gap: 14, marginTop: 18 }}>
          <Text style={s.lead}>{t("La couverture n’est pas encore calculée sur le serveur. Elle l’est chaque lundi.")}</Text>
          <PrimaryButton testID="coverage-retry" label={t("Réessayer")} onPress={() => q.refetch()} />
        </View>
      ) : null}
      {d ? (
        <>
          <Group title="Par région" footer={t(`Horaires · minutes en direct : part des habitants dont la commune a un arrêt à moins de ${String(d.near_km).replace(".", ",")} km. Calculé le ${built}.`)}>
            {d.regions.map((r) => (
              <Row
                key={r.code}
                testID={`coverage-${r.code}`}
                icon="map"
                tint={r.live > 0 ? TINT.green : TINT.gray}
                label={r.name}
                value={`${pct(r.schedules)} · ${pct(r.live)}`}
                onPress={() => setOpen(r)}
              />
            ))}
          </Group>
          <Group title="France entière" footer="Sources : transport.data.gouv.fr (horaires et temps réel), INSEE (communes et habitants).">
            <Row testID="coverage-total" icon="map-pinned" tint={TINT.blue} label="Habitants desservis" value={`${pct(d.france.schedules)} · ${pct(d.france.live)}`} chevron={false} />
            <Row testID="coverage-communes" icon="house" tint={TINT.teal} label="Communes avec un arrêt" value={`${d.france.served.toLocaleString(locale())} / ${d.france.communes.toLocaleString(locale())}`} chevron={false} />
            <Row testID="coverage-networks" icon="bus" tint={TINT.orange} label="Réseaux lus" value={`${d.networks_loaded ?? d.france.networks}`} chevron={false} />
          </Group>
        </>
      ) : null}
      <Sheet visible={!!open} title={open?.name ?? ""} onClose={() => setOpen(null)} testID="coverage-region-sheet">
        {open ? (
          <View style={{ gap: 10, paddingBottom: 8 }}>
            <Text style={s.big}>{`${pct(open.schedules)} · ${pct(open.live)}`}</Text>
            <Text style={s.lead}>{t(`${open.networks} réseaux, dont ${open.live_networks} avec les minutes en direct. ${open.served} communes sur ${open.communes} ont un arrêt.`)}</Text>
            {open.missing.length ? (
              <>
                <Text style={s.cap}>{t("Encore sans arrêt (plus de 2 000 habitants)")}</Text>
                <Text style={s.lead}>{open.missing.map((m) => m.name).join(", ")}</Text>
              </>
            ) : (
              <Text style={s.lead}>{t("Toutes les communes de plus de 2 000 habitants ont un arrêt.")}</Text>
            )}
          </View>
        ) : null}
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.5, color: c.onSurface, marginTop: 6 },
  lead: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, marginTop: 4 },
  big: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.5, color: c.onSurface, fontVariant: ["tabular-nums"] },
  cap: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, marginTop: 8 },
}));
