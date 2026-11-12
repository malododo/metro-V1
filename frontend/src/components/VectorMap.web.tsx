// La carte vectorielle (9.0) dans l'appli web : la même page MapLibre, dans une iframe, avec le même pont.
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";

import { mapHtml } from "@/src/map/mapHtml";
import { useMapBridge, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";

export type { VectorMapHandle, VectorMapProps, VectorStop } from "@/src/map/bridge";

export const VectorMap = forwardRef<VectorMapHandle, VectorMapProps>(function VectorMap(props, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const html = useMemo(
    () => mapHtml({ lat: props.initial.lat, lon: props.initial.lon, zoom: props.initialZoom, dark: props.dark, lang: props.lang, web: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.dark],
  );
  const b = useMapBridge(props, (json) => frame.current?.contentWindow?.postMessage({ __qhIn: json }, "*"));
  useImperativeHandle(ref, () => b.handle, [b.handle]);
  useEffect(() => {
    const receive = b.receive;
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data as { __qh?: string };
      if (d && typeof d.__qh === "string") receive(d.__qh);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [b.receive]);
  return (
    <View style={{ flex: 1, backgroundColor: props.bg }} testID={props.testID}>
      {React.createElement("iframe", {
        key: props.dark ? "dark" : "light",
        ref: frame,
        srcDoc: html,
        title: "carte",
        style: { border: 0, width: "100%", height: "100%", opacity: b.ready ? 1 : 0, transition: "opacity .25s" },
      })}
    </View>
  );
});
