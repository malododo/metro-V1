// Réglages : l'objet, l'apparence de l'appli, les trajets, la famille et « À propos ». Tout en listes, façon iPhone.
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";

import { ProfileKey, updateDevice, useMyDevices } from "@/src/api";
import { APP_FONTS } from "@/src/appFonts";
import { getIcon, iconImage, subscribeIcon } from "@/src/appIcons";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { startDraft } from "@/src/draft";
import { unlockGold, useGold } from "@/src/secrets";
import { ACCENTS, fonts, makeStyles, useAppearance, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { placeEnabled } from "@/src/usePlace";
import { storage } from "@/src/utils/storage";

export default function Settings() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const m = useMetro();
  const device = m.device;
  const { data: screens = [] } = useMyDevices();
  const { accent, appFont } = useAppearance();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const gold = useGold();
  const [placeAware, setPlaceAware] = useState(true);
  const [taps, setTaps] = useState(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    placeEnabled().then(setPlaceAware);
  }, []);

  const members = device?.members ?? [];
  const name = screens.find((x) => x.id === device?.device_id)?.name ?? "Mon écran";
  const newer = device?.firmware_latest != null && (device.firmware_version == null || device.firmware_version < device.firmware_latest);
  const paired = device?.last_seen != null;
  const version = Constants.expoConfig?.version ?? "1.0";
  const fontLabel = APP_FONTS.find((f) => f.key === appFont)?.label ?? "Inter";
  const edit = (k: ProfileKey) => {
    startDraft(k, device?.profiles[k]);
    router.push(`/setup/address?profile=${k}`);
  };
  const home = device?.profiles.home;
  const work = device?.profiles.work;
  const atWork = device?.active_profile === "work";

  // 7 touchers sur la version : la ligne d'or (couleur et icône dorées)
  const tapVersion = () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setTaps(0), 1500);
    const n = taps + 1;
    setTaps(n);
    if (n >= 7 && !gold) {
      unlockGold();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } else if (n >= 3 && !gold) Haptics.selectionAsync().catch(() => undefined);
  };
  const versionValue = !gold && taps >= 3 && taps < 7 ? `Encore ${7 - taps}…` : gold && taps >= 7 ? "Ligne d’or débloquée" : version;

  return (
    <SubPage title="Réglages" testID="settings-screen">
      <Pressable testID="row-device-card" onPress={() => router.push("/reglages/objet")} style={({ pressed }: { pressed: boolean }) => [s.card, { backgroundColor: pressed ? colors.surfaceTertiary : g.card }]}>
        <View style={[s.cardIcon, { backgroundColor: colors.onSurface }]}>
          <Lucide name="tablet" size={26} color={g.card} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.cardName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={s.cardSub} numberOfLines={1}>
            {paired ? `Code ${device?.device_id ?? ""}` : "Pas encore relié"}
          </Text>
        </View>
        {newer ? (
          <View style={s.badge}>
            <Text style={s.badgeText}>1</Text>
          </View>
        ) : null}
        <Lucide name="chevron-right" size={18} color={colors.border} />
      </Pressable>

      <Group title="Objets">
        <Row testID="row-screens" icon="monitor-smartphone" tint={TINT.blue} label="Mes écrans" value={screens.length > 1 ? `${screens.length}` : undefined} onPress={() => router.push("/reglages/objets")} />
        <Row
          testID="row-family"
          icon="users"
          tint={TINT.purple}
          label="Partager avec la famille"
          value={members.length ? `${members.length}` : undefined}
          onPress={() => router.push("/reglages/partage")}
        />
      </Group>

      <Group title="Appli">
        <Pressable testID="row-appearance" onPress={() => router.push("/reglages/apparence")} style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
          <Image source={iconImage(icon)} style={s.rowIcon} contentFit="contain" />
          <Text style={s.rowLabel}>Apparence</Text>
          <Text style={s.rowValue} numberOfLines={1}>
            {ACCENTS[accent].label} · {fontLabel}
          </Text>
          <Lucide name="chevron-right" size={18} color={colors.border} />
        </Pressable>
        <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" onPress={() => router.push("/reglages/notifications")} />
        <Row testID="row-pin" icon="lock" tint={TINT.green} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => router.push("/reglages/code")} />
      </Group>

      <Group
        title="Trajets"
        footer={
          atWork
            ? "Cet écran est au bureau : il montre le trajet du retour. « Partez » apparaît quand vous êtes près de lui."
            : "« Partez » n’apparaît qu’à la maison, quand il est l’heure. Au travail, l’accueil propose « Rentrer » avec le trajet du retour."
        }
      >
        <MenuRow
          testID="screen-place"
          icon="map-pinned"
          tint={TINT.indigo}
          label="Cet écran est"
          value={device?.active_profile ?? "home"}
          options={[
            { value: "home", label: "À la maison", sub: "Il montre le trajet depuis chez vous" },
            { value: "work", label: "Au travail", sub: "Il montre le trajet du retour" },
          ]}
          onChange={(k) => {
            if (device?.auto_switch) updateDevice({ auto_switch: false }).catch(() => undefined);
            m.switchProfile(k);
          }}
        />
        <Row
          testID="edit-journey-home"
          icon="house"
          tint={TINT.green}
          label="Depuis la maison"
          sub={home?.station ? `${home.station.name}${home.address?.label ? ` · ${home.address.label}` : ""}` : "Non configuré"}
          onPress={() => edit("home")}
        />
        <Row
          testID="edit-journey-work"
          icon="briefcase"
          tint={TINT.orange}
          label="Depuis le travail"
          sub={work?.station ? `${work.station.name}${work.address?.label ? ` · ${work.address.label}` : ""}` : "Facultatif · ajouter le trajet retour"}
          onPress={() => edit("work")}
        />
        <Row testID="row-walk-measure" icon="footprints" tint={TINT.teal} label="Temps de marche" value={home?.station ? `${Math.max(1, home.walk_auto + home.walk_adjust)} min` : undefined} onPress={() => router.push("/reglages/marche")} />
        <ToggleRow
          icon="locate"
          tint={TINT.blue}
          label="Selon où je suis"
          sub="Utilise la position du téléphone"
          value={placeAware}
          onChange={(v) => {
            setPlaceAware(v);
            storage.setItem("place_aware", v);
          }}
          testID="place-aware-toggle"
        />
      </Group>

      <Group title="À propos" footer={gold ? "Fait avec soin, d’un quai à l’autre. ✦" : "Fait avec soin, d’un quai à l’autre."}>
        <Pressable testID="row-version" onPress={tapVersion} style={s.row}>
          <View style={[s.tile, { backgroundColor: gold ? "#B8860B" : TINT.gray }]}>
            <Lucide name={gold ? "sparkles" : "info"} size={17} color="#FFFFFF" />
          </View>
          <Text style={s.rowLabel}>Version de l’appli</Text>
          <Text style={s.rowValue}>{versionValue}</Text>
        </Pressable>
        <Row icon="cpu" tint={TINT.gray} label="Programme de l’objet" value={device?.firmware_version != null ? `n° ${device.firmware_version}` : "—"} onPress={() => router.push("/reglages/objet")} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginTop: 20, borderRadius: 14, minHeight: 74, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  cardIcon: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  cardName: { fontFamily: fonts.semibold, fontSize: 19, color: c.onSurface, letterSpacing: -0.3 },
  cardSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: "#FF3B30", alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFFFFF" },
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  rowIcon: { width: 29, height: 29 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  rowValue: { flex: 1, textAlign: "right", fontFamily: fonts.regular, fontSize: 17, color: c.muted },
}));
