// Le site : le navigateur change de page sans glissement, donc sans ombre (voir PageShade.tsx).
import React from "react";

export function PageShade({ children }: { children: React.ReactNode; navigation?: any; route?: any }) {
  return <>{children}</>;
}
