// La carte vectorielle sur Android et iPhone : la carte native (MapLibre Native, src/map/NativeMap.tsx).
// V11 suite : la carte web (la page MapLibre dans une WebView) est retirée de l'appli, à la demande de Malo : seule la
// carte native reste. Un téléphone dont l'APK n'a pas le moteur natif prend la carte en images (TileMap, dans
// app/carte.tsx, par onFail). Le navigateur (captures, site) garde sa version à lui : VectorMap.web.tsx.
import React, { forwardRef, useEffect } from "react";
import { View } from "react-native";

import type { VectorMapHandle, VectorMapProps } from "@/src/map/bridge";
import { NativeMap, nativeMapAvailable } from "@/src/map/NativeMap";
import { mapBg } from "@/src/map/style";

export type { MapLook, MovingTrain, TappedStop, VectorMapHandle, VectorMapProps, VectorStop } from "@/src/map/bridge";

export const VectorMap = forwardRef<VectorMapHandle, VectorMapProps>(function VectorMap(props, ref) {
  useEffect(() => {
    if (!nativeMapAvailable) props.onFail?.("native");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (nativeMapAvailable) return <NativeMap ref={ref} {...props} />;
  return <View style={{ flex: 1, backgroundColor: mapBg(props.look.type, props.dark) }} testID={props.testID} />;
});
