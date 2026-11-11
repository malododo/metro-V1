// Roue de sélection à la manière d'iPhone : on fait défiler, la valeur se cale au centre (heures, jours, mois, années).
// 8.0 : `cyclic` (heures, minutes) : la roue tourne sans fin, 59 au-dessus de 00 comme sur un iPhone. Les valeurs sont
// répétées plusieurs fois ; quand on s'arrête loin du milieu, la roue revient sans bouger au même chiffre du tour central.
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fonts, makeStyles } from "@/src/theme";

export const WHEEL_ITEM = 40;
const LAPS = 7; // tours de valeurs pour une roue sans fin (le 4e est celui du milieu)

export function Wheel({ labels, value, onChange, testID, width = 84, cyclic = false }: { labels: string[]; value: number; onChange: (i: number) => void; testID: string; width?: number; cyclic?: boolean }) {
  const s = useStyles();
  const ref = useRef<any>(null);
  const count = labels.length;
  const laps = cyclic ? LAPS : 1;
  const mid = cyclic ? Math.floor(LAPS / 2) * count : 0; // début du tour central
  const [live, setLive] = useState(mid + value); // position dans la liste (tours compris)
  const last = useRef(mid + value);
  const items = useMemo(() => Array.from({ length: count * laps }, (_, i) => labels[i % count]), [labels, count, laps]);
  // se placer sur la valeur : dès la mise en page, et encore un peu plus tard (une fenêtre qui monte peut ignorer le
  // premier essai sur Android) — jamais après que le doigt a touché la roue
  const touched = useRef(false);
  const place = () => {
    if (!touched.current) ref.current?.scrollTo({ y: (mid + value) * WHEEL_ITEM, animated: false });
  };
  useEffect(() => {
    const a = setTimeout(place, 30);
    const b = setTimeout(place, 320);
    return () => (clearTimeout(a), clearTimeout(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const at = (y: number) => Math.max(0, Math.min(count * laps - 1, Math.round(y / WHEEL_ITEM)));
  const settle = (y: number) => {
    let i = at(y);
    const v = i % count;
    if (cyclic && (i < mid || i >= mid + count)) {
      // retour discret au tour central : le même chiffre, au même endroit à l'écran
      i = mid + v;
      ref.current?.scrollTo({ y: i * WHEEL_ITEM, animated: false });
      last.current = i;
    }
    setLive(i);
    if (v !== value) onChange(v);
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
        contentOffset={{ x: 0, y: (mid + value) * WHEEL_ITEM }}
        onLayout={place}
        onContentSizeChange={place}
        onScrollBeginDrag={() => (touched.current = true)}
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
        {items.map((l, i) => {
          const d = Math.abs(i - live);
          // seules les valeurs proches sont vraiment dessinées (une roue sans fin a plusieurs centaines de lignes)
          if (d > 6) return <View key={i} style={s.item} />;
          return (
            <Pressable key={i} onPress={() => ((touched.current = true), ref.current?.scrollTo({ y: i * WHEEL_ITEM, animated: true }), setLive(i), onChange(i % count))} style={s.item}>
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
