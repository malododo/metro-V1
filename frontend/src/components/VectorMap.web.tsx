// La carte vectorielle (9.0) dans l'appli web : la même page MapLibre, dans une iframe, avec le même pont. 10.0 : la
// page est écrite une seule fois (le thème et les calques passent par messages).
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";

import { firstMapHtml, useMapBridge, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";
import { mapBg } from "@/src/map/style";

export type { MapLook, MovingTrain, TappedStop, VectorMapHandle, VectorMapProps, VectorStop } from "@/src/map/bridge";

export const VectorMap = forwardRef<VectorMapHandle, VectorMapProps>(function VectorMap(props, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => firstMapHtml(props, true), []);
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
    <View style={{ flex: 1, backgroundColor: mapBg(props.look.type, props.dark) }} testID={props.testID}>
      {React.createElement("iframe", {
        ref: frame,
        srcDoc: html,
        title: "carte",
        style: { border: 0, width: "100%", height: "100%", opacity: b.ready ? 1 : 0, transition: "opacity .25s" },
      })}
    </View>
  );
});
