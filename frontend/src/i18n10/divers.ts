// Traductions 10.0 du chantier « divers » (même format que src/i18n.dict.ts) :
// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe, néerlandais, turc, japonais, coréen]
import type { Row10 } from "@/src/i18n10/types";

export const D: Record<string, Row10> = {
  // V10 (point 4) : l’écran de plantage et Réglages › Confidentialité
  "Un souci est survenu": ["Something went wrong", "Si è verificato un problema", "Ein Problem ist aufgetreten", "出了点问题", "Se ha producido un problema", "Ocorreu um problema", "कोई समस्या आ गई", "Произошла ошибка", "Er ging iets mis", "Bir sorun oluştu", "問題が発生しました", "문제가 발생했어요"],
  "Rapports de plantage": ["Crash reports", "Segnalazioni di arresto anomalo", "Absturzberichte", "崩溃报告", "Informes de fallos", "Relatórios de falhas", "क्रैश रिपोर्ट", "Отчёты о сбоях", "Crashrapporten", "Çökme raporları", "クラッシュレポート", "충돌 보고서"],
  "Le message d’erreur et la page, sans rien de personnel ; 30 jours": ["The error message and the page, nothing personal; 30 days", "Il messaggio di errore e la pagina, nulla di personale; 30 giorni", "Die Fehlermeldung und die Seite, nichts Persönliches; 30 Tage", "错误信息和所在页面，不含任何个人信息；保留 30 天", "El mensaje de error y la página, nada personal; 30 días", "A mensagem de erro e a página, nada pessoal; 30 dias", "त्रुटि संदेश और पेज, कुछ भी निजी नहीं; 30 दिन", "Текст ошибки и страница, ничего личного; 30 дней", "De foutmelding en de pagina, niets persoonlijks; 30 dagen", "Hata mesajı ve sayfa, kişisel hiçbir şey yok; 30 gün", "エラーメッセージとページのみ、個人情報は含みません。30日間", "오류 메시지와 화면만, 개인 정보는 없어요. 30일"],
  // V10 (relecture) : notifications de la veille au soir
  "Ce week-end": ["This weekend", "Questo fine settimana", "Dieses Wochenende", "本周末", "Este fin de semana", "Neste fim de semana", "इस सप्ताहांत", "В эти выходные", "Dit weekend", "Bu hafta sonu", "今週末", "이번 주말"],
  "Perturbation prévue": ["Planned disruption", "Perturbazione prevista", "Geplante Störung", "计划内运营调整", "Incidencia prevista", "Perturbação prevista", "नियोजित बाधा", "Плановые изменения", "Geplande verstoring", "Planlı aksaklık", "予定されている運行の乱れ", "예정된 운행 차질"],
};

// Gabarits avec valeurs : « Dans {0} min » (voir PATTERNS dans src/i18n.dict.ts)
export const P: Record<string, Row10> = {
};
