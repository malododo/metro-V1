// Traductions 10.0 du chantier « animations et accessibilité » (même format que src/i18n.dict.ts) :
// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe, néerlandais, turc, japonais, coréen]
import type { Row10 } from "@/src/i18n10/types";

export const D: Record<string, Row10> = {
  "Fermer": ["Close", "Chiudi", "Schließen", "关闭", "Cerrar", "Fechar", "बंद करें", "Закрыть", "Sluiten", "Kapat", "閉じる", "닫기"],
  "Aperçu de l’écran": ["Screen preview", "Anteprima dello schermo", "Bildschirmvorschau", "屏幕预览", "Vista previa de la pantalla", "Prévia da tela", "स्क्रीन का पूर्वावलोकन", "Предпросмотр экрана", "Schermvoorbeeld", "Ekran önizlemesi", "画面のプレビュー", "화면 미리보기"],
};

// Gabarits avec valeurs (voir PATTERNS dans src/i18n.dict.ts)
export const P: Record<string, Row10> = {
  "vers {0}": ["towards {0}", "verso {0}", "Richtung {0}", "开往 {0}", "hacia {0}", "sentido {0}", "{0} की ओर", "в сторону {0}", "richting {0}", "{0} yönünde", "{0}方面", "{0} 방면"],
};
