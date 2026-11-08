// Réglages › Tâches (6.0) : la case « À faire » reliée à Google Tasks. On relie comme l'agenda (une carte, un bouton),
// Google s'ouvre, on revient ici ; puis on choisit la liste à afficher. Ce qu'on coche dans Google Tasks quitte l'écran.
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { HOME_PRESETS, Widget } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { LinkHero, LinkSteps } from "@/src/components/LinkHero";
import { firstFree } from "@/src/gridLayout";
import { linkGoogle, unlinkGoogle, useGoogle, useGoogleRefresh, useGoogleTasks } from "@/src/googleTasks";
import { locale, t } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

export default function Taches() {
  const m = useMetro();
  const params = useLocalSearchParams<{ linked?: string }>();
  const g = useGoogle();
  const refresh = useGoogleRefresh();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (params.linked) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.linked]);

  // la case « À faire » reliée à Google sur l'écran Maison (la première)
  const base: Widget[] = m.profile?.home_widgets ?? HOME_PRESETS[0].widgets();
  const gcase = base.find((w) => w.type === "todo" && w.settings?.source === "google");
  const chosen: string | null = gcase?.settings?.list ?? null;
  const tasks = useGoogleTasks(chosen, !!g.data?.linked);
  const choose = (id: string, title: string) => {
    if (gcase) return m.patchProfile({ home_widgets: base.map((w) => (w.id === gcase.id ? { ...w, settings: { ...w.settings, source: "google", list: id, title: title.slice(0, 24) } } : w)) });
    for (const [w, h] of [[2, 2], [2, 1], [1, 2], [1, 1]] as const) {
      const at = firstFree(base, w, h);
      if (at) return m.patchProfile({ home_widgets: [...base, { id: `todo-${Date.now().toString(36)}`, type: "todo", x: at.x, y: at.y, w, h, settings: { source: "google", list: id, title: title.slice(0, 24) } }] });
    }
    iosAlert("Plus de place sur l’écran Maison", "Retirez ou réduisez une case, puis choisissez la liste.", [{ text: "OK" }]);
  };
  const link = async () => {
    if (g.data && !g.data.ready)
      return iosAlert(
        "Google Tasks à activer sur le serveur",
        "Le serveur a besoin de ses clés Google (GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Render). Une fois ajoutées, revenez ici.",
        [{ text: "OK" }],
      );
    setBusy(true);
    try {
      await linkGoogle();
    } catch {
      iosAlert("Pas relié", "Google n’a pas pu s’ouvrir. Réessayez dans un instant.", [{ text: "OK" }]);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  if (!g.data?.linked)
    return (
      <SubPage title="Tâches" testID="settings-tasks">
        <LinkHero
          icon="list-checks"
          tint={TINT.orange}
          title="Vos tâches, sur l’écran"
          text="Reliez Google Tasks : la liste de votre choix s’affiche sur l’objet, dans la case « À faire »."
          points={[
            { icon: "list", title: "La liste de votre choix", text: "Courses, maison, travail…" },
            { icon: "check-check", title: "Cochée là-bas, partie d’ici", text: "Une tâche faite dans Google quitte l’écran" },
            { icon: "lock", title: "Lecture seule", text: "Quai d’heure lit vos tâches, sans rien changer" },
          ]}
          cta="Relier Google Tasks"
          busy={busy || g.isLoading}
          onPress={link}
          foot="Avec votre compte Google, dans le navigateur du téléphone."
          testID="tasks-link"
        />
      </SubPage>
    );

  const lists = g.data.lists ?? [];
  return (
    <SubPage title="Tâches" testID="settings-tasks">
      <LinkSteps
        steps={[
          { label: "Google Tasks relié", sub: g.data.email || undefined, done: true },
          { label: "Une liste sur l’écran Maison", sub: gcase ? `${t("Case « À faire »")} · ${gcase.settings.title ?? ""}` : "Choisissez-la ci-dessous", done: !!gcase },
        ]}
      />
      <Group title="Liste affichée" footer={g.data.reachable === false ? "Google ne répond pas pour le moment : la dernière liste lue reste affichée." : "L’écran la relit toutes les cinq minutes."}>
        {lists.length ? (
          lists.map((l) => <Row key={l.id} testID={`tasks-list-${l.id}`} icon={chosen === l.id ? "circle-check" : "circle"} tint={chosen === l.id ? TINT.orange : TINT.gray} label={l.title || "Sans nom"} chevron={false} onPress={() => choose(l.id, l.title)} />)
        ) : (
          <Row icon="inbox" tint={TINT.gray} label="Aucune liste dans ce compte" chevron={false} />
        )}
      </Group>
      {chosen ? (
        <Group title={`${tasks.data?.tasks.length ?? 0} ${t((tasks.data?.tasks.length ?? 0) > 1 ? "tâches à faire" : "tâche à faire")}`}>
          {(tasks.data?.tasks ?? []).slice(0, 8).map((x, i) => (
            <Row key={`${i}-${x.title}`} icon="square" tint={TINT.gray} label={x.title} value={x.due ? new Date(x.due).toLocaleDateString(locale(), { day: "numeric", month: "short" }) : undefined} chevron={false} />
          ))}
          {!tasks.data?.tasks.length ? <Row icon="party-popper" tint={TINT.green} label="Tout est fait" chevron={false} /> : null}
        </Group>
      ) : null}
      <Group>
        <Row
          testID="tasks-unlink"
          label="Délier Google Tasks"
          danger
          chevron={false}
          onPress={() =>
            iosAlert("Délier Google Tasks ?", "La case « À faire » reprend votre liste de l’appli, et Google n’est plus lu.", [
              { text: "Annuler", style: "cancel" },
              {
                text: "Délier",
                style: "destructive",
                onPress: () => {
                  if (gcase) m.patchProfile({ home_widgets: base.map((w) => (w.id === gcase.id ? { ...w, settings: { ...w.settings, source: "app" } } : w)) });
                  unlinkGoogle().finally(refresh);
                },
              },
            ])
          }
        />
      </Group>
    </SubPage>
  );
}
