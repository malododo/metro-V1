// V11 (Q06) : sur le web, pas de moteur natif : la carte reste la page MapLibre (VectorMap.web.tsx).
import React from "react";

import type { VectorMapHandle, VectorMapProps } from "@/src/map/bridge";

export const nativeMapAvailable = false;
export const NativeMap = React.forwardRef<VectorMapHandle, VectorMapProps>(function NativeMap() {
  return null;
});
