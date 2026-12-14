// Réglages › Horloge › « Ajouter un cadran » (V14, point 4, maquette validée le 12/12) : une vraie page, dans le même
// style : la recherche, « Nouveau », la liste des familles (5 cadrans chacune). Une famille s'ouvre dans une feuille,
// comme avant (les 5 cadrans qu'on fait glisser et « Ajouter à Mes cadrans ») ; ajouter ramène sur la page Horloge.
// Dans la recherche, « + » ajoute directement (✓ s'il est déjà là).
import { useRouter } from "expo-router";
import React, { useState } from "react";

import { CLOCK_FAMILIES, ClockFamily, ClockStyle } from "@/src/api";
import { FamilyList, FamilyPager } from "@/src/components/ClockFaces";
import { SubPage } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { useMine } from "@/src/useMine";

export default function AddFace() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [family, setFamily] = useState<ClockFamily | null>(null);
  const [open, setOpen] = useState(false);
  const { mine, add } = useMine();
  const addAndBack = (st: ClockStyle) => {
    if (mine.includes(st)) return;
    add(st);
    setOpen(false);
    // retour à la page Horloge, le nouveau cadran au centre
    setTimeout(() => router.dismissTo("/reglages/horloge" as any), 250);
  };
  const label = family ? CLOCK_FAMILIES.find((f) => f.key === family)!.label : "";
  return (
    <SubPage title="Ajouter un cadran" back="Horloge" testID="settings-addface">
      <FamilyList
        q={q}
        setQ={setQ}
        mine={mine}
        onFamily={(f) => {
          setFamily(f);
          setOpen(true);
        }}
        onAdd={add}
      />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} grouped testID="addface-family-sheet">
        {family ? <FamilyPager family={family} mine={mine} onAdd={addAndBack} /> : null}
      </Sheet>
    </SubPage>
  );
}
