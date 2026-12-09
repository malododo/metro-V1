// Réglages › Envoyer à l'écran (V10) : un message, un dessin ou une photo, au choix en haut. Autrefois trois pages
// (Message, Dessin, Photo) ; /reglages/message, /dessin et /photo mènent ici sur le bon onglet.
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import RA, { FadeIn } from "react-native-reanimated";

import { reduceMotionNow } from "@/src/a11y";
import { AlreadyArrived, Section, SubPage } from "@/src/components/IosList";
import { DUR } from "@/src/motion";
import { Segmented } from "@/src/components/ui";
import DrawingPart from "@/src/sections/dessin";
import MessagePart from "@/src/sections/message";
import PhotoPart from "@/src/sections/photo";

type Tab = "message" | "dessin" | "photo";
const TABS: { value: Tab; label: string }[] = [
  { value: "message", label: "Message" },
  { value: "dessin", label: "Dessin" },
  { value: "photo", label: "Photo" },
];

export default function Send() {
  const p = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(p.tab === "dessin" || p.tab === "photo" ? p.tab : "message");
  const [switched, setSwitched] = useState(false);
  const still = reduceMotionNow() || !!(globalThis as any).__STATIC;
  // 9/12 (Malo : « la transition entre chacune des pages bugue ») : un onglet qui change arrive en fondu, d'un bloc, et
  // son aperçu se dessine tout de suite (avant : rien pendant 0,45 s, puis l'aperçu surgissait et la page sautait)
  return (
    <SubPage title="Envoyer à l’écran" testID="settings-send">
      <View style={{ marginTop: 16 }}>
        <Segmented
          testID="send-tab"
          options={TABS}
          value={tab}
          onChange={(v: Tab) => {
            setSwitched(true);
            setTab(v);
          }}
        />
      </View>
      <AlreadyArrived.Provider value={switched}>
        <RA.View key={tab} entering={switched && !still ? FadeIn.duration(DUR.small) : undefined}>
          <Section title="">{tab === "message" ? <MessagePart /> : tab === "dessin" ? <DrawingPart /> : <PhotoPart />}</Section>
        </RA.View>
      </AlreadyArrived.Provider>
    </SubPage>
  );
}
