// La carte vectorielle (9.0) sur Android et iPhone : la page MapLibre (src/map/mapHtml.ts) dans une WebView. Le pont
// (messages dans les deux sens) est dans useMapBridge ; la version web (VectorMap.web.tsx) met la même page dans une
// iframe.
import React, { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";
import { WebView as RNWebView } from "react-native-webview";

// les types de react-native-webview 14 ne suivent pas encore ceux de React 19 : le composant est le même
const WebView = RNWebView as unknown as React.ComponentType<any>;

import { mapHtml } from "@/src/map/mapHtml";
import { useMapBridge, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";

export type { VectorMapHandle, VectorMapProps, VectorStop } from "@/src/map/bridge";

export const VectorMap = forwardRef<VectorMapHandle, VectorMapProps>(function VectorMap(props, ref) {
  const web = useRef<any>(null);
  // la page est écrite une fois (changer de thème la recharge)
  const html = useMemo(
    () => mapHtml({ lat: props.initial.lat, lon: props.initial.lon, zoom: props.initialZoom, dark: props.dark, lang: props.lang }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.dark],
  );
  const b = useMapBridge(props, (json) => web.current?.injectJavaScript(`window.qh(${json});true;`));
  useImperativeHandle(ref, () => b.handle, [b.handle]);
  return (
    <View style={{ flex: 1, backgroundColor: props.bg }} testID={props.testID}>
      <WebView
        key={props.dark ? "dark" : "light"}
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
