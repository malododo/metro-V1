// Roue de sélection à la manière d'iPhone : on fait défiler, la valeur se cale au centre (heures, jours, mois, années)
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fonts, makeStyles } from "@/src/theme";

export const WHEEL_ITEM = 40;

export function Wheel({ labels, value, onChange, testID, width = 84 }: { labels: string[]; value: number; onChange: (i: number) => void; testID: string; width?: number }) {
  const s = useStyles();
  const ref = useRef<any>(null);
  const [live, setLive] = useState(value);
  const last = useRef(value);
  const count = labels.length;
  useEffect(() => {
    const t = setTimeout(() => ref.current?.scrollTo({ y: value * WHEEL_ITEM, animated: false }), 30);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const at = (y: number) => Math.max(0, Math.min(count - 1, Math.round(y / WHEEL_ITEM)));
  const settle = (y: number) => {
    const i = at(y);
    setLive(i);
    if (i !== value) onChange(i);
  };
  return (
    <View style={[s.wheel, { width }]} testID={testID}>
      <ScrollView
        ref={ref}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ITEM}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: WHEEL_ITEM * 2 }}
        onScroll={(e: any) => {
          const i = at(e.nativeEvent.contentOffset.y);
          if (i !== last.current) {
            last.current = i;
            Haptics.selectionAsync().catch(() => undefined); // un petit « clic » à chaque cran, comme sur iPhone
          }
          setLive(i);
        }}
        onMomentumScrollEnd={(e: any) => settle(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e: any) => settle(e.nativeEvent.contentOffset.y)}
      >
        {labels.map((l, i) => {
          const d = Math.abs(i - live);
          return (
            <Pressable key={i} onPress={() => (ref.current?.scrollTo({ y: i * WHEEL_ITEM, animated: true }), setLive(i), onChange(i))} style={s.item}>
              <Text style={[s.text, { opacity: d === 0 ? 1 : d === 1 ? 0.45 : 0.2, transform: [{ scale: d === 0 ? 1 : 0.86 }] }]} numberOfLines={1}>
                {l}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// Le bandeau clair derrière la ligne choisie, et les roues côte à côte
export function WheelGroup({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.group}>
      <View style={s.band} pointerEvents="none" />
      {children}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  group: { height: WHEEL_ITEM * 5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  band: { position: "absolute", left: 16, right: 16, top: WHEEL_ITEM * 2, height: WHEEL_ITEM, borderRadius: 10, backgroundColor: c.surface },
  wheel: { height: WHEEL_ITEM * 5 },
  item: { height: WHEEL_ITEM, alignItems: "center", justifyContent: "center" },
  text: { fontFamily: fonts.semibold, fontSize: 24, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
