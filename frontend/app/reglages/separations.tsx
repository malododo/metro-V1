// Réglages de l'écran › Transport › Séparation (V11, D13, maquette « separation-v11 ») : les mêmes choix qu'avant,
// dans leur sous-page ; la page Transport n'en garde qu'une ligne « Séparation · Filets fins ». Le choix se lit tout de
// suite sur cette ligne et sur l'aperçu. (?screen=home : la séparation de Maison reste sous son aperçu.)
import { Redirect, useLocalSearchParams } from "expo-router";

import { cardStyleLabel, ResolvedWidget } from "@/src/api";
import { Text } from "@/src/components/TText";
import { fonts, makeStyles, fs } from "@/src/theme";
import { SubPage } from "@/src/components/IosList";
import { LitPreview, useLit } from "@/src/components/LitPreview";
import { t } from "@/src/i18n";
import { SeparationPicker } from "@/src/components/SeparationPicker";
import { useMetro } from "@/src/useMetro";

// la case principale en deux (deux moitiés côte à côte), le bandeau du bas gardé
const strip = (w: ResolvedWidget) => w.y === 3 && w.h === 1;
function twoCases(v: any) {
  const ws: ResolvedWidget[] = v?.widgets ?? [];
  const main = ws.filter((w) => !strip(w));
  if (main.length !== 1 || main[0].w < 4) return v;
  const a = main[0];
  return { ...v, widgets: [{ ...a, id: `${a.id}-a`, w: 2 }, { ...a, id: `${a.id}-b`, x: a.x + 2, w: 2 }, ...ws.filter(strip)] };
}

export default function SeparationPage() {
  const { screen } = useLocalSearchParams<{ screen?: string }>();
  const m = useMetro();
  const { lit, light } = useLit();
  const st = useStyles();
  const single = ((m.v?.widgets ?? []) as ResolvedWidget[]).filter((w) => !strip(w)).length === 1;
  if (screen === "home") return <Redirect href={"/screen-editor?screen=home" as any} />;
  return (
    <SubPage title="Séparation" back="Transport" testID="settings-separation">
      {/* V12.1 (point 5) : l'aperçu en haut ; le choix s'y voit tout de suite. V13 (idée A) : avec une seule case, la
          séparation ne se voyait pas (« certaines ne marchent pas ») : l'aperçu montre alors un exemple à deux cases */}
      <LitPreview lit={lit} transport caption={false} mapView={twoCases} />
      {single ? <Text style={st.note}>{t("Exemple avec deux cases : votre écran n’en a qu’une, la séparation se verra dès qu’il en aura deux.")}</Text> : null}
      <SeparationPicker
        testID="separations"
        value={m.device?.card_style ?? "discret"}
        onChange={(v) => {
          m.patchDevice({ card_style: v }, { card_style: v });
          light(`${t("Entre les cases")} : ${t(cardStyleLabel(v))}`, 0.5);
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  note: { marginTop: 10, paddingHorizontal: 20, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
