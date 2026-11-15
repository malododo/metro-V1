// Traductions 10.0 du chantier « carte » (même format que src/i18n.dict.ts) :
// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe, néerlandais, turc, japonais, coréen]
// La feuille Calques de la carte (src/map/LayersSheet.tsx) et le bouton qui l'ouvre (app/carte.tsx). Déjà traduits
// ailleurs et repris tels quels : Transports, Sombre, Normal, Tout, Métro, Tram, Bus, Vélib’, Afficher, Ma position.
import type { Row10 } from "@/src/i18n10/types";

export const D: Record<string, Row10> = {
  "Calques": ["Layers", "Livelli", "Ebenen", "图层", "Capas", "Camadas", "लेयर", "Слои", "Lagen", "Katmanlar", "レイヤー", "레이어"],
  // le type de carte « Plans » (le plan de base) ; jamais le même mot que « Normal » (détail), dans la même feuille
  "Plans": ["Standard", "Standard", "Standard", "标准", "Estándar", "Padrão", "मानचित्र", "Схема", "Standaard", "Standart", "マップ", "기본"],
  "Satellite": ["Satellite", "Satellite", "Satellit", "卫星", "Satélite", "Satélite", "सैटेलाइट", "Спутник", "Satelliet", "Uydu", "航空写真", "위성"],
  "RER": ["RER", "RER", "RER", "RER", "RER", "RER", "RER", "RER", "RER", "RER", "RER", "RER"],
  "Détail": ["Detail", "Dettaglio", "Details", "详细程度", "Detalle", "Detalhe", "विवरण", "Детали", "Detail", "Ayrıntı", "詳細度", "세부 정보"],
  "Simple": ["Simple", "Essenziale", "Einfach", "简洁", "Simple", "Simples", "सरल", "Простой", "Eenvoudig", "Sade", "シンプル", "간단히"],
  "Satellite : en France seulement.": ["Satellite: in France only.", "Satellite: solo in Francia.", "Satellit: nur in Frankreich.", "卫星图：仅限法国。", "Satélite: solo en Francia.", "Satélite: só na França.", "सैटेलाइट: केवल फ़्रांस में।", "Спутник: только во Франции.", "Satelliet: alleen in Frankrijk.", "Uydu: yalnızca Fransa’da.", "航空写真：フランス国内のみ。", "위성: 프랑스에서만."],
  "Les lignes et les grandes stations, sans le reste.": ["Lines and major stations, nothing else.", "Le linee e le stazioni principali, nient’altro.", "Linien und große Stationen, sonst nichts.", "只显示线路和主要车站。", "Las líneas y las grandes estaciones, nada más.", "As linhas e as grandes estações, nada mais.", "केवल लाइनें और बड़े स्टेशन।", "Только линии и крупные станции.", "Alleen de lijnen en de grote stations.", "Yalnızca hatlar ve büyük istasyonlar.", "路線と主な駅だけ。", "노선과 주요 역만 표시합니다."],
  "Les rues, les lieux connus et toutes les stations.": ["Streets, well-known places and all stations.", "Le strade, i luoghi noti e tutte le stazioni.", "Straßen, bekannte Orte und alle Stationen.", "街道、知名地点和所有车站。", "Las calles, los lugares conocidos y todas las estaciones.", "As ruas, os lugares conhecidos e todas as estações.", "सड़कें, जानी-मानी जगहें और सभी स्टेशन।", "Улицы, известные места и все станции.", "Straten, bekende plekken en alle stations.", "Sokaklar, bilinen yerler ve tüm istasyonlar.", "通り、有名な場所、すべての駅。", "거리, 유명한 장소, 모든 역."],
  "Tout : les lieux, les numéros des rues et les lignes de bus.": ["All: places, street numbers and bus lines.", "Tutto: i luoghi, i numeri civici e le linee dei bus.", "Alles: Orte, Hausnummern und Buslinien.", "全部：地点、门牌号和公交线路。", "Todo: los lugares, los números de las calles y las líneas de autobús.", "Tudo: os lugares, os números das ruas e as linhas de ônibus.", "सभी: जगहें, मकान नंबर और बस लाइनें।", "Всё: места, номера домов и автобусные линии.", "Alles: plekken, huisnummers en buslijnen.", "Tümü: yerler, kapı numaraları ve otobüs hatları.", "すべて：場所、番地、バス路線。", "전체: 장소, 번지, 버스 노선."],
};

// Gabarits avec valeurs : « Dans {0} min » (voir PATTERNS dans src/i18n.dict.ts)
export const P: Record<string, Row10> = {
};
