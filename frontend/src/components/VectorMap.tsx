// La carte vectorielle (9.0) sur Android et iPhone : la page MapLibre (src/map/mapHtml.ts) dans une WebView. Le pont
// (messages dans les deux sens) est dans useMapBridge ; la version web (VectorMap.web.tsx) met la même page dans une
// iframe. 10.0 : la page est écrite une seule fois (le thème et les calques passent par messages, sans recharger).
import React, { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";
import { WebView as RNWebView } from "react-native-webview";

// les types de react-native-webview 14 ne suivent pas encore ceux de React 19 : le composant est le même
const WebView = RNWebView as unknown as React.ComponentType<any>;

import { firstMapHtml, useMapBridge, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";
import { NativeMap, nativeMapAvailable } from "@/src/map/NativeMap";
import { useLabo } from "@/src/labo";
import { mapBg } from "@/src/map/style";

export type { MapLook, MovingTrain, TappedStop, VectorMapHandle, VectorMapProps, VectorStop } from "@/src/map/bridge";

// V11 (Q06) : la carte native quand l'APK la contient (sauf si le Labo demande l'ancienne) ; sinon la page MapLibre
export const VectorMap = forwardRef<VectorMapHandle, VectorMapProps>(function VectorMap(props, ref) {
  const [labo] = useLabo();
  if (nativeMapAvailable && !labo.web_map) return <NativeMap ref={ref} {...props} />;
  return <WebMap ref={ref} {...props} />;
});

const WebMap = forwardRef<VectorMapHandle, VectorMapProps>(function WebMap(props, ref) {
  const web = useRef<any>(null);
  // la page est écrite une fois : le thème et les calques changent ensuite par messages (pas de rechargement)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => firstMapHtml(props, false), []);
  const b = useMapBridge(props, (json) => web.current?.injectJavaScript(`window.qh(${json});true;`));
  useImperativeHandle(ref, () => b.handle, [b.handle]);
  return (
    <View style={{ flex: 1, backgroundColor: mapBg(props.look.type, props.dark) }} testID={props.testID}>
      <WebView
        ref={web}
        source={{ html, baseUrl: "https://quaidheure.local/" }}
        originWhitelist={["*"]}
        onMessage={(e: { nativeEvent: { data: string } }) => b.receive(e.nativeEvent.data)}
        onError={() => props.onFail?.("webview")}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        setBuiltInZoomControls={false}
        setDisplayZoomControls={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        androidLayerType="hardware"
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: "transparent", opacity: b.ready ? 1 : 0 }}
      />
    </View>
  );
});
