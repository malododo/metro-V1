// Réglages › Envoyer à l'écran (V10) : un message, un dessin ou une photo, au choix en haut. Autrefois trois pages
// (Message, Dessin, Photo) ; /reglages/message, /dessin et /photo mènent ici sur le bon onglet.
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Section, SubPage } from "@/src/components/IosList";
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
  return (
    <SubPage title="Envoyer à l’écran" testID="settings-send">
      <View style={{ marginTop: 16 }}>
        <Segmented testID="send-tab" options={TABS} value={tab} onChange={setTab} />
      </View>
      <Section title="">{tab === "message" ? <MessagePart /> : tab === "dessin" ? <DrawingPart /> : <PhotoPart />}</Section>
    </SubPage>
  );
}
