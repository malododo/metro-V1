// V14 (PERF-01, STAB-01) : Réglages › Développeur › Mesures et erreurs. Lecture seule.
// - Vitesse (PERF-01) : les trois mesures de ce téléphone (médiane des 20 dernières), gardées dans le téléphone.
// - Erreurs de l'appli (STAB-01) : celles qu'on laisse passer exprès, comptées par endroit (src/quiet.ts).
// - Erreurs du serveur (STAB-01) : un compteur par fonction depuis sa dernière relance (/labo/serveur, « errors »).
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";

import { api } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { internalOnly } from "@/src/internal";
import { memLog, perfLog } from "@/src/perf";
import { median, memDrift, type PerfLog } from "@/src/perfLog";
import { onQuiet, quietEntries } from "@/src/quiet";
import type { QuietEntry } from "@/src/quietLog";

const secs = (ms: number | null) => (ms == null ? "—" : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);
const ago = (ts: number) => {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? "à l’instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
};

export default internalOnly(Mesures);

function Mesures() {
  const [perf, setPerf] = useState<PerfLog>({});
  const [quiet, setQuiet] = useState<QuietEntry[]>([]);
  const reload = useCallback(() => {
    perfLog().then(setPerf);
    quietEntries().then(setQuiet);
  }, []);
  useFocusEffect(reload);
  useEffect(() => onQuiet(reload), [reload]);
  const srv = useQuery({ queryKey: ["labo-serveur"], queryFn: () => api<{ errors?: { where: string; n: number }[]; uptime_h?: number }>("/labo/serveur", { timeout: 15000 }), refetchInterval: 30000 });
  const fps = median(perf.fps);
  const mem = memDrift(memLog());
  const n = (k: keyof PerfLog) => perf[k]?.length ?? 0;
  const sorted = [...quiet].sort((a, b) => b.n - a.n);
  return (
    <SubPage title="Mesures et erreurs" back="Développeur" testID="settings-mesures">
      <Group title="Vitesse sur ce téléphone" footer="Médiane des 20 dernières mesures. Gardées sur ce téléphone, rien n’est envoyé.">
        <Row testID="mesure-accueil" icon="house" tint={TINT.blue} label="Premier contenu de l’accueil" sub={`${n("home")} mesure${n("home") > 1 ? "s" : ""}, depuis l’ouverture de l’appli`} value={secs(median(perf.home))} chevron={false} />
        <Row testID="mesure-carte" icon="map" tint={TINT.green} label="Affichage de la carte" sub={`${n("map")} mesure${n("map") > 1 ? "s" : ""}`} value={secs(median(perf.map))} chevron={false} />
        <Row testID="mesure-fps" icon="gauge" tint={TINT.pink} label="Images par seconde en glissant" sub={`${n("fps")} glissement${n("fps") > 1 ? "s" : ""} de l’accueil`} value={fps == null ? "—" : `${Math.round(fps)}`} chevron={false} />
        {/* V14 (STAB-02) : laisser l'accueil ouvert 2 h, puis lire ici */}
        <Row testID="mesure-memoire" icon="memory-stick" tint={TINT.purple} label="Mémoire, accueil ouvert" sub={mem ? `${Math.round(mem.from)} Mo au début, il y a ${mem.min < 120 ? `${mem.min} min` : `${Math.floor(mem.min / 60)} h`}` : "Au bout de 30 min d’accueil ouvert"} value={mem ? `${Math.round(mem.to)} Mo` : "—"} chevron={false} />
      </Group>

      <Group title="Erreurs de l’appli" footer="Les erreurs sans effet visible (réseau coupé, réponse en retard…), comptées par endroit. Elles partent avec le journal des plantages.">
        {sorted.length ? (
          sorted.slice(0, 30).map((q) => <Row key={q.where} testID={`quiet-${q.where}`} icon="triangle-alert" tint={TINT.orange} label={q.where} sub={`${q.msg} · ${ago(q.at)}`} value={`${q.n}`} chevron={false} />)
        ) : (
          <Row testID="quiet-none" icon="circle-check" tint={TINT.green} label="Aucune" chevron={false} />
        )}
      </Group>

      <Group title="Erreurs du serveur" footer={srv.data?.uptime_h != null ? `Depuis sa dernière relance, il y a ${srv.data.uptime_h.toString().replace(".", ",")} h.` : undefined}>
        {srv.isError ? (
          <Row testID="srv-errors-off" icon="wifi-off" tint={TINT.gray} label="Serveur injoignable" chevron={false} />
        ) : srv.data?.errors?.length ? (
          srv.data.errors.map((e) => <Row key={e.where} testID={`srv-err-${e.where}`} icon="server" tint={TINT.red} label={e.where} value={`${e.n}`} chevron={false} />)
        ) : (
          <Row testID="srv-errors-none" icon="circle-check" tint={TINT.green} label={srv.isLoading ? "Lecture…" : "Aucune"} chevron={false} />
        )}
      </Group>
    </SubPage>
  );
}
