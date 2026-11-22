// Traductions 10.0 du chantier « easter eggs » (même format que src/i18n.dict.ts) :
// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe, néerlandais, turc, japonais, coréen]
import type { Row10 } from "@/src/i18n10/types";

export const D: Record<string, Row10> = {
  "Regardez l’objet": ["Look at the display", "Guarda l’oggetto", "Schauen Sie auf das Objekt", "看看墨水屏", "Mira el objeto", "Olhe para o objeto", "डिस्प्ले को देखें", "Посмотрите на экран", "Kijk naar het object", "Ekrana bakın", "本体を見てください", "기기를 보세요"],
  "Façon entrées de métro d’époque": ["Like the old metro entrances", "Come i vecchi ingressi del metrò", "Wie die alten Metro-Eingänge", "老式地铁入口风格", "Como las antiguas bocas de metro", "Como as antigas entradas do metrô", "पुराने मेट्रो प्रवेश द्वारों जैसा", "Как старые входы в метро", "Zoals de oude metro-ingangen", "Eski metro girişleri gibi", "昔の地下鉄入口のように", "옛 지하철 입구처럼"],
  "Paris, 1900": ["Paris, 1900", "Parigi, 1900", "Paris, 1900", "巴黎，1900", "París, 1900", "Paris, 1900", "पेरिस, 1900", "Париж, 1900", "Parijs, 1900", "Paris, 1900", "パリ、1900年", "파리, 1900"],
  "L’objet prend l’heure des premières entrées du métro. Le cadran reste dans Horloge, à la fin de la liste.": [
    "The display now tells the time like the first metro entrances. The face stays in Clock, at the end of the list.",
    "L’oggetto prende l’ora dei primi ingressi del metrò. Il quadrante resta in Orologio, in fondo all’elenco.",
    "Das Objekt zeigt die Uhrzeit wie die ersten Metro-Eingänge. Das Zifferblatt bleibt unter „Uhr“, am Ende der Liste.",
    "墨水屏换上了最早地铁入口的样子。这个表盘会留在“时钟”列表的最后。",
    "El objeto toma la hora de las primeras bocas de metro. La esfera se queda en Reloj, al final de la lista.",
    "O objeto mostra a hora como as primeiras entradas do metrô. O mostrador fica em Relógio, no fim da lista.",
    "डिस्प्ले अब पहले मेट्रो प्रवेश द्वारों की तरह समय दिखाता है। यह डायल घड़ी में, सूची के अंत में रहेगा।",
    "Экран показывает время в духе первых входов в метро. Циферблат останется в разделе «Часы», в конце списка.",
    "Het object toont de tijd zoals de eerste metro-ingangen. De wijzerplaat blijft in Klok, onderaan de lijst.",
    "Ekran saati ilk metro girişleri gibi gösteriyor. Kadran, Saat bölümünde listenin sonunda kalır.",
    "本体が最初の地下鉄入口の姿で時刻を表示します。この文字盤は「時計」のリストの最後に残ります。",
    "기기가 초창기 지하철 입구 모습으로 시간을 보여 줍니다. 이 시계 화면은 시계 목록 맨 끝에 남아 있어요.",
  ],
};

// Gabarits avec valeurs (voir PATTERNS dans src/i18n.dict.ts)
export const P: Record<string, Row10> = {
  "Encore {0} touchers…": ["{0} more taps…", "Ancora {0} tocchi…", "Noch {0}-mal tippen…", "再点 {0} 下…", "{0} toques más…", "Mais {0} toques…", "{0} बार और टैप करें…", "Ещё {0} касания…", "Nog {0} keer tikken…", "{0} dokunuş daha…", "あと {0} 回…", "{0}번 더…"],
};
