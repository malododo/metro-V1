// Données qui vivent sur le téléphone (agenda, réglages des notifications), partagées entre les pages via react-query.
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { agendaLinked, chosenCalendars, phoneCalendars, syncAgenda, upcomingEvents } from "@/src/agenda";
import { loadNotifPrefs, NotifPrefs, saveNotifPrefs } from "@/src/notify";

export function useAgenda() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["agenda"],
    staleTime: 60000,
    queryFn: async () => {
      const linked = await agendaLinked();
      if (!linked) return { linked, events: [], calendars: [], chosen: null as string[] | null };
      const [events, calendars, chosen] = await Promise.all([upcomingEvents(7), phoneCalendars(), chosenCalendars()]);
      return { linked, events, calendars, chosen };
    },
  });
  // après un changement : on relit l'agenda, on reprogramme les rappels et on prévient l'objet
  const resync = async (force = true) => {
    await syncAgenda(force).catch(() => undefined);
    await qc.invalidateQueries({ queryKey: ["agenda"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  return { ...q, data: q.data, resync };
}

export function useNotifPrefs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifPrefs"], queryFn: loadNotifPrefs, staleTime: Infinity });
  const set = async (patch: Partial<NotifPrefs>) => {
    const next = { ...(q.data ?? (await loadNotifPrefs())), ...patch };
    qc.setQueryData(["notifPrefs"], next);
    await saveNotifPrefs(next);
    return next;
  };
  return { prefs: q.data, set };
}
