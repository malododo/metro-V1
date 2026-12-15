// V13 (point 32, maquette C3 « Réglages › La maison ») : l'objet est dans l'entrée, pour toute la maison. Chacun garde
// son téléphone et ses trajets ; on choisit ce que l'objet montre : les départs du matin de chacun (ses réveils de
// trajet), qui rentre (« Prévenir la maison » sur un trajet vers Maison), et un petit bip au départ.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { addMember, DEFAULT_HOUSE, HouseSettings, removeMember } from "@/src/api";
import { useAccount } from "@/src/account";
import { haptic } from "@/src/a11y";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const TINTS = ["#AF52DE", "#FF9500", "#34C759", "#0A84FF", "#FF2D55", "#30B0C7"];

export default function HousePage() {
  const m = useMetro();
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const account = useAccount();
  const me = (account.data?.name ?? "").trim();
  const house: HouseSettings = { ...DEFAULT_HOUSE, ...(m.device?.house ?? {}) };
  const members = (m.device?.members ?? []).map((x) => x.name).filter((n) => n !== me);
  const people = [...(me ? [me] : []), ...members];
  const live = m.v?.alarms ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const set = (patch: Partial<HouseSettings>) => m.patchDevice({ house: { ...house, ...patch } } as any, { house: { ...house, ...patch } } as any);
  // le départ de chacun : son réveil de trajet (le plan du jour s'il y en a un, sinon l'heure d'un jour normal)
  const depOf = (who: string) => {
    const a = m.alarms.find((x) => x.trip && (x.trip.who ?? "") === who && x.enabled);
    if (!a) return null;
    const v = live.find((x) => x.id === a.id);
    return { dep: v?.plan?.dep ?? null, to: a.trip!.to_name, id: a.id };
  };
  const subOf = (who: string, isMe: boolean) => {
    const d = depOf(who);
    const mine = isMe ? t("Toi") : members.includes(who) ? t("son téléphone") : t("ajouté à la main");
    return d ? `${mine} · ${d.to}` : `${mine} · ${t("pas de trajet du matin")}`;
  };
  const open = (who: string) => {
    const d = depOf(who);
    if (d?.id) router.push(`/reglages/reveil-trajet?id=${encodeURIComponent(d.id)}`);
    else router.push(`/itineraire?pick=to&who=${encodeURIComponent(who)}` as any);
  };
  const add = async () => {
    const n = name.trim().slice(0, 30);
    if (!n) return;
    haptic("success");
    await addMember(n).catch(() => undefined);
    setName("");
    setAdding(false);
  };

  return (
    <SubPage title="La maison" testID="house">
      {/* V14 (inventaire 6) : plus de phrase sous le bloc */}
      <Group>
        {people.map((who, i) => {
          const d = depOf(who);
          return (
            <Pressable key={who} onPress={() => open(who)} style={s.person} testID={`house-person-${i}`}>
              <View style={[s.avatar, { backgroundColor: TINTS[i % TINTS.length] }]}>
                <Text style={s.avatarText}>{who.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{who}</Text>
                <Text style={s.sub} numberOfLines={1}>{subOf(who, who === me)}</Text>
              </View>
              {d?.dep ? <Text style={s.dep}>{d.dep}</Text> : null}
              {!members.includes(who) && who !== me ? null : null}
            </Pressable>
          );
        })}
        {/* V14 (inventaire 6) : comme les autres « Ajouter » de l'appli — un rond bleu avec +, le texte en bleu, aligné
            sur les avatars */}
        <Pressable onPress={() => setAdding(true)} style={({ pressed }) => [s.person, pressed && { backgroundColor: colors.surfaceTertiary }]} testID="house-add">
          <View style={[s.avatar, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
          </View>
          <Text style={[s.name, { color: colors.brandPrimary }]}>{t("Ajouter quelqu’un")}</Text>
        </Pressable>
      </Group>

      <Group title="Sur l’objet">
        <ToggleRow icon="monitor" tint={TINT.blue} label="Les départs du matin" sub={t(`De ${house.start.replace(/^0/, "").replace(":00", " h")} à ${house.end.replace(/^0/, "").replace(":00", " h")}, en semaine`)} value={house.morning} onChange={(v) => set({ morning: v })} testID="house-morning" />
        <ToggleRow icon="house" tint={TINT.orange} label="Qui rentre" sub="Quand quelqu’un partage son trajet vers Maison" value={house.incoming} onChange={(v) => set({ incoming: v })} testID="house-incoming" />
        <ToggleRow icon="bell" tint={TINT.red} label="Un petit bip au départ" sub="L’objet sonne 1 fois : « c’est l’heure »" value={house.beep} onChange={(v) => set({ beep: v })} testID="house-beep" />
      </Group>

      {members.length ? (
        <Group title="Retirer">
          {members.map((n) => (
            <Row key={n} label={n} danger chevron={false} value={t("Retirer")} onPress={() => removeMember(n).catch(() => undefined)} testID={`house-remove-${n}`} />
          ))}
        </Group>
      ) : null}

      <Sheet visible={adding} title={t("Ajouter quelqu’un")} onClose={() => setAdding(false)} testID="house-add-sheet">
        <TextInput value={name} onChangeText={setName} placeholder={t("Prénom")} placeholderTextColor={colors.muted} style={[s.input, { color: colors.onSurface, backgroundColor: colors.surfaceTertiary }]} autoFocus maxLength={30} testID="house-add-name" onSubmitEditing={add} />
        <Text style={s.note}>{t("Pour quelqu’un sans téléphone (un enfant, par exemple) : tu régleras son trajet du matin toi-même.")}</Text>
        <PressableScale onPress={add} scaleTo={0.97} style={[s.ok, { backgroundColor: colors.brandPrimary }]} testID="house-add-ok">
          <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("Ajouter")}</Text>
        </PressableScale>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 6 },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.bold, fontSize: 15, color: "#FFFFFF" },
  name: { fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  dep: { fontFamily: fonts.regular, fontSize: 16.5, color: c.muted },
  input: { height: 46, borderRadius: 12, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 17 },
  note: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted, marginTop: 10, lineHeight: 18 },
  ok: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 14 },
  okText: { fontFamily: fonts.semibold, fontSize: 17 },
}));
