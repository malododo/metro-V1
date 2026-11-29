// /reglages/tableau : V11 (D01) — le mode tableau disparaît des menus ; un ancien lien ouvre Mes transports.
import { Redirect } from "expo-router";

import { storage } from "@/src/utils/storage";

export default function Go() {
  storage.setItem("home_page", "1").catch(() => undefined);
  return <Redirect href={"/dashboard" as any} />;
}
