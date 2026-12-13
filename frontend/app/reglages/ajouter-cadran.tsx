// Réglages › Horloge › « Ajouter un cadran » (V14, point 4, maquette validée le 12/12) : la feuille d'avant devient une
// vraie page, dans le même style : la recherche, « Nouveau », la liste des familles (5 cadrans chacune). Une famille
// s'ouvre dans sa page (ajouter-famille) ; dans la recherche, « + » ajoute directement (✓ s'il est déjà là).
import { useRouter } from "expo-router";
import React, { useState } from "react";

import { FamilyList } from "@/src/components/ClockFaces";
import { SubPage } from "@/src/components/IosList";
import { useMine } from "@/src/useMine";

export default function AddFace() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const { mine, add } = useMine();
  return (
    <SubPage title="Ajouter un cadran" back="Horloge" testID="settings-addface">
      <FamilyList q={q} setQ={setQ} mine={mine} onFamily={(f) => router.push({ pathname: "/reglages/ajouter-famille", params: { family: f } } as any)} onAdd={add} />
    </SubPage>
  );
}
