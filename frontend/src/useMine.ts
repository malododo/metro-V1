// V14 (point 4) : Mes cadrans, et ajouter un cadran (pages « Ajouter un cadran » et sa famille)
import { ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, mineOrDefault, MINE_MAX } from "@/src/api";
import { focusNext } from "@/src/clockSettings";
import { useMetro } from "@/src/useMetro";

export function useMine() {
  const m = useMetro();
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const mine = mineOrDefault(o.mine, m.clockStyle);
  const add = (st: ClockStyle) => {
    if (mine.includes(st) || mine.length >= MINE_MAX) return;
    const next = { ...o, mine: [...mine, st] };
    m.patchDevice({ clock_options: next }, { clock_options: next });
    focusNext.style = st;
  };
  return { mine, add };
}

