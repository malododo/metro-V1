// 10.0 · Douze textes de l'appli qui n'avaient encore aucune traduction (trouvés en relisant l'appli en polonais et en grec).
// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe, néerlandais, turc, japonais, coréen]
import type { Row10 } from "@/src/i18n10/types";

export const D: Record<string, Row10> = {
  "Aucun rappel avant vos rendez-vous.": ["No reminders before your events.", "Nessun promemoria prima dei tuoi appuntamenti.", "Keine Erinnerung vor deinen Terminen.", "日程开始前不提醒。", "Ningún recordatorio antes de tus citas.", "Nenhum lembrete antes dos seus compromissos.", "आपके अपॉइंटमेंट से पहले कोई रिमाइंडर नहीं।", "Без напоминаний перед встречами.", "Geen herinnering vóór je afspraken.", "Etkinliklerinizden önce hatırlatma yok.", "予定の前のリマインダーはありません。", "일정 전 알림 없음."],
  "Autres styles": ["Other styles", "Altri stili", "Andere Stile", "其他样式", "Otros estilos", "Outros estilos", "अन्य शैलियाँ", "Другие стили", "Andere stijlen", "Diğer stiller", "その他のスタイル", "다른 스타일"],
  "Direct": ["Direct", "Diretto", "Direkt", "直达", "Directo", "Direto", "सीधा", "Без пересадок", "Direct", "Aktarmasız", "直通", "직행"],
  "Porte de Versailles": ["Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles", "Porte de Versailles"],
  "Réveils, veille et nuit, son, photo, batterie…": ["Alarms, sleep and night, sound, photo, battery…", "Sveglie, riposo e notte, suono, foto, batteria…", "Wecker, Ruhe und Nacht, Ton, Foto, Akku…", "闹钟、待机与夜间、声音、照片、电池…", "Alarmas, reposo y noche, sonido, foto, batería…", "Alarmes, repouso e noite, som, foto, bateria…", "अलार्म, स्लीप और रात, ध्वनि, फ़ोटो, बैटरी…", "Будильники, сон и ночь, звук, фото, батарея…", "Wekkers, rust en nacht, geluid, foto, batterij…", "Alarmlar, uyku ve gece, ses, fotoğraf, pil…", "アラーム、スリープと夜間、サウンド、写真、バッテリー…", "알람, 대기와 밤, 소리, 사진, 배터리…"],
  "cases": ["tiles", "riquadri", "Felder", "个格子", "casillas", "blocos", "टाइल", "плиток", "vakken", "kutu", "マス", "칸"],
  "le": ["on", "il", "am", "", "el", "em", "", "", "op", "", "", ""],
  "lieux": ["places", "luoghi", "Orte", "个地点", "lugares", "lugares", "स्थान", "мест", "plekken", "yer", "か所", "곳"],
  "maint.": ["now", "ora", "jetzt", "现在", "ahora", "agora", "अभी", "сейчас", "nu", "şimdi", "今", "지금"],
  "mais": ["but", "ma", "aber", "但", "pero", "mas", "लेकिन", "но", "maar", "ama", "ただし", "하지만"],
  "plages": ["time slots", "fasce", "Zeitfenster", "个时段", "franjas", "faixas", "समय-खंड", "интервалов", "tijdvakken", "zaman aralığı", "枠", "시간대"],
  "À ajouter à votre écran. ": ["To add to your display. ", "Da aggiungere al tuo schermo. ", "Zum Hinzufügen zu deinem Bildschirm. ", "可添加到你的屏幕。", "Para añadir a tu pantalla. ", "Para adicionar à sua tela. ", "अपनी स्क्रीन में जोड़ने के लिए। ", "Можно добавить на экран. ", "Toe te voegen aan je scherm. ", "Ekranınıza eklemek için. ", "画面に追加できます。", "화면에 추가할 수 있어요. "],
};

// Gabarits avec valeurs : aucun ici (index.ts attend D et P dans chaque fichier ; sans P, la vérification des types échouait)
export const P: Record<string, Row10> = {};
