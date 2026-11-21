// Réglages de l'écran › Écran › Séparations (10.0) : comment les cases de l'objet sont séparées, avec l'aperçu en
// direct. Quatre styles du plan (filets fins, cases arrondies, espace seul, titres inversés), et les anciens dessous.
// Un choix pour l'écran Transport (card_style) et un pour l'écran Maison (home_cards) : c'est le seul endroit où on
// les règle (l'éditeur de l'écran Maison y renvoie). ?screen=home ouvre directement sur la Maison.
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";

import { api, CardStyle, DashboardView } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, SubPage } from "@/src/components/IosList";
import { SeparationPicker } from "@/src/components/SeparationPicker";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

export default function SeparationSettings() {
  const m = useMetro();
  const params = useLocalSearchParams<{ screen?: string }>();
  const [screen, setScreen] = useState<"transport" | "home">(params.screen === "home" ? "home" : "transport");
  const d = m.device;
  const home = useQuery({
    queryKey: ["dashboard", d?.device_id, m.profileKey, "home"],
    enabled: !!d && screen === "home",
    queryFn: () => api<DashboardView>(`/dashboard/${d!.device_id}?profile=${m.profileKey}&screen=home`),
  });
  const value: CardStyle = screen === "home" ? (d?.home_cards ?? "cadre") : (d?.card_style ?? "discret");
  const set = (v: CardStyle) => (screen === "home" ? m.patchDevice({ home_cards: v }, { home_cards: v }) : m.patchDevice({ card_style: v }, { card_style: v }));
  // l'aperçu suit le choix tout de suite (sans attendre le serveur)
  const base = screen === "home" ? home.data : m.v ? { ...m.v, display_mode: "transport" as const } : undefined;
  const view = base ? { ...base, cards: value } : undefined;
  return (
    <SubPage title="Séparations" back="Écran" testID="settings-separations" lead="Les traits qui séparent les cases de l’écran.">
      <View style={{ marginTop: 14, gap: 14 }}>
        <Segmented
          testID="separations-screen"
          value={screen}
          onChange={setScreen}
          options={[
            { value: "transport", label: t("Transport") },
            { value: "home", label: t("Maison") },
          ]}
        />
        <AfterTransition height={210}>
          <EinkPreview view={view} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>
      <Group
        title="Entre les cases"
        footer={screen === "home" ? "Pour l’écran Maison. L’écran Transport a le sien : touchez « Transport » en haut." : "Pour l’écran Transport et vos cases sur mesure. L’écran Maison a le sien : touchez « Maison » en haut."}
      >
        <SeparationPicker testID="separations" value={value} onChange={set} />
      </Group>
    </SubPage>
  );
}
