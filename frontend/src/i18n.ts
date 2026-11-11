// Langues de l'appli : français (d'origine), anglais, italien, allemand, chinois, espagnol, portugais (Brésil), hindi, russe.
// Le texte français sert de clé : t("Réglages") → « Settings ». Une phrase sans traduction reste en français.
// Les composants communs (listes, boutons, fenêtres, bulles d'aide) traduisent leurs textes tout seuls.
// L'écran de l'objet reste en français (ses polices n'ont que l'alphabet latin : pas de devanagari, de cyrillique ni de chinois).
import { useSyncExternalStore } from "react";

import { EXTRA, PATTERNS } from "@/src/i18n.dict";
import { storage } from "@/src/utils/storage";

export type Lang = "fr" | "en" | "it" | "de" | "zh" | "es" | "pt" | "hi" | "ru";
export type LangPref = "auto" | Lang;
export const LANG_LABEL: Record<LangPref, string> = {
  auto: "Automatique",
  fr: "Français",
  en: "English",
  es: "Español",
  pt: "Português",
  it: "Italiano",
  de: "Deutsch",
  ru: "Русский",
  hi: "हिन्दी",
  zh: "中文",
};

// [anglais, italien, allemand, chinois, espagnol, portugais, hindi, russe]
const D: Record<string, [string, string, string, string, string, string, string, string]> = {
  "Réglages": ["Settings", "Impostazioni", "Einstellungen", "设置", "Ajustes", "Configurações", "सेटिंग्स", "Настройки"],
  "Accueil": ["Home", "Home", "Start", "首页", "Inicio", "Início", "होम", "Главная"],
  "Écran": ["Screen", "Schermo", "Bildschirm", "屏幕", "Pantalla", "Tela", "डिस्प्ले", "Экран"],
  "Appli": ["App", "App", "App", "应用", "App", "App", "ऐप", "Приложение"],
  "Transport": ["Transit", "Trasporti", "Verkehr", "交通", "Transporte", "Transporte", "ट्रांज़िट", "Транспорт"],
  "Horloge": ["Clock", "Orologio", "Uhr", "时钟", "Reloj", "Relógio", "घड़ी", "Часы"],
  "Aujourd’hui": ["Today", "Oggi", "Heute", "今天", "Hoy", "Hoje", "आज", "Сегодня"],
  "À venir": ["Coming up", "In arrivo", "Demnächst", "即将到来", "Próximamente", "Próximos", "आने वाले", "Скоро"],
  "À l’écran": ["On screen", "Sullo schermo", "Angezeigt", "显示中", "En pantalla", "Na tela", "डिस्प्ले पर", "На экране"],
  "Tous les réglages de l’écran": ["All screen settings", "Tutte le impostazioni dello schermo", "Alle Bildschirmeinstellungen", "所有屏幕设置", "Todos los ajustes de la pantalla", "Todas as configurações da tela", "डिस्प्ले की सभी सेटिंग्स", "Все настройки экрана"],
  "Affichage, réveils, son, photo, batterie…": ["Display, alarms, sound, photo, battery…", "Display, sveglie, suono, foto, batteria…", "Anzeige, Wecker, Ton, Foto, Akku…", "显示、闹钟、声音、照片、电池…", "Visualización, alarmas, sonido, foto, batería…", "Exibição, alarmes, som, foto, bateria…", "डिस्प्ले, अलार्म, साउंड, फ़ोटो, बैटरी…", "Отображение, будильники, звук, фото, батарея…"],
  "Rien de prévu aujourd’hui": ["Nothing planned today", "Niente in programma oggi", "Heute nichts geplant", "今天没有安排", "Nada previsto hoy", "Nada planejado para hoje", "आज कुछ प्लान नहीं है", "На сегодня ничего не запланировано"],
  "Relier mon agenda": ["Connect my calendar", "Collega il mio calendario", "Meinen Kalender verbinden", "连接我的日历", "Conectar mi calendario", "Conectar minha agenda", "मेरा कैलेंडर कनेक्ट करें", "Подключить мой календарь"],
  "Compte": ["Account", "Account", "Konto", "账户", "Cuenta", "Conta", "खाता", "Аккаунт"],
  "Apparence": ["Appearance", "Aspetto", "Darstellung", "外观", "Apariencia", "Aparência", "रंग-रूप", "Оформление"],
  "Notifications": ["Notifications", "Notifiche", "Mitteilungen", "通知", "Notificaciones", "Notificações", "सूचनाएं", "Уведомления"],
  "Mes écrans": ["My screens", "I miei schermi", "Meine Bildschirme", "我的屏幕", "Mis pantallas", "Minhas telas", "मेरे डिस्प्ले", "Мои экраны"],
  "Horaires": ["Timetables", "Orari", "Fahrpläne", "时刻表", "Horarios", "Horários", "समय-सारणी", "Расписания"],
  "Réglages de l’écran": ["Screen settings", "Impostazioni schermo", "Bildschirmeinstellungen", "屏幕设置", "Ajustes de la pantalla", "Configurações da tela", "डिस्प्ले की सेटिंग्स", "Настройки экрана"],
  "À propos": ["About", "Informazioni", "Über", "关于", "Acerca de", "Sobre", "इसके बारे में", "О приложении"],
  "Langue": ["Language", "Lingua", "Sprache", "语言", "Idioma", "Idioma", "भाषा", "Язык"],
  "Automatique": ["Automatic", "Automatica", "Automatisch", "自动", "Automático", "Automático", "अपने-आप", "Автоматически"],
  "Thème": ["Theme", "Tema", "Design", "主题", "Tema", "Tema", "थीम", "Тема"],
  "Couleur de l’appli": ["App color", "Colore dell’app", "App-Farbe", "应用颜色", "Color de la app", "Cor do app", "ऐप का रंग", "Цвет приложения"],
  "Police de l’appli": ["App font", "Carattere dell’app", "App-Schrift", "应用字体", "Fuente de la app", "Fonte do app", "ऐप का फ़ॉन्ट", "Шрифт приложения"],
  "Icône de l’appli": ["App icon", "Icona dell’app", "App-Symbol", "应用图标", "Icono de la app", "Ícone do app", "ऐप का आइकॉन", "Значок приложения"],
  "Selon l’heure": ["By time of day", "In base all’ora", "Nach Uhrzeit", "按时间", "Según la hora", "Conforme o horário", "समय के हिसाब से", "По времени суток"],
  "Affichage": ["Display", "Visualizzazione", "Anzeige", "显示", "Visualización", "Exibição", "डिस्प्ले सेटिंग्स", "Отображение"],
  "Photo de la semaine": ["Photo of the week", "Foto della settimana", "Foto der Woche", "本周照片", "Foto de la semana", "Foto da semana", "इस हफ़्ते की फ़ोटो", "Фото недели"],
  "Veille": ["Sleep", "Riposo", "Ruhezustand", "休眠", "Reposo", "Repouso", "स्लीप", "Сон"],
  "Trajets": ["Journeys", "Tragitti", "Wege", "行程", "Trayectos", "Trajetos", "यात्राएं", "Поездки"],
  "Agenda": ["Calendar", "Agenda", "Kalender", "日历", "Calendario", "Agenda", "कैलेंडर", "Календарь"],
  "Anniversaires": ["Birthdays", "Compleanni", "Geburtstage", "生日", "Cumpleaños", "Aniversários", "जन्मदिन", "Дни рождения"],
  "Messages": ["Messages", "Messaggi", "Nachrichten", "消息", "Mensajes", "Mensagens", "मैसेज", "Сообщения"],
  "Dessin": ["Drawing", "Disegno", "Zeichnung", "绘画", "Dibujo", "Desenho", "ड्रॉइंग", "Рисунок"],
  "Musique": ["Music", "Musica", "Musik", "音乐", "Música", "Música", "संगीत", "Музыка"],
  "Réveils": ["Alarms", "Sveglie", "Wecker", "闹钟", "Alarmas", "Alarmes", "अलार्म", "Будильники"],
  "Son": ["Sound", "Suono", "Ton", "声音", "Sonido", "Som", "साउंड", "Звук"],
  "Batterie": ["Battery", "Batteria", "Akku", "电池", "Batería", "Bateria", "बैटरी", "Батарея"],
  "Famille et partage": ["Family & sharing", "Famiglia e condivisione", "Familie & Teilen", "家人与共享", "Familia y compartir", "Família e compartilhamento", "परिवार और शेयरिंग", "Семья и доступ"],
  "Code PIN": ["PIN code", "Codice PIN", "PIN-Code", "PIN 码", "Código PIN", "Código PIN", "PIN कोड", "PIN-код"],
  "Au quotidien": ["Every day", "Ogni giorno", "Im Alltag", "日常", "Día a día", "No dia a dia", "हर दिन", "Каждый день"],
  "Réveil et son": ["Alarm & sound", "Sveglia e suono", "Wecker & Ton", "闹钟与声音", "Alarma y sonido", "Alarme e som", "अलार्म और साउंड", "Будильник и звук"],
  "L’objet": ["The device", "Il dispositivo", "Das Gerät", "设备", "El dispositivo", "O dispositivo", "डिस्प्ले", "Устройство"],
  "Sur l’écran": ["On the screen", "Sullo schermo", "Auf dem Bildschirm", "屏幕上", "En la pantalla", "Na tela", "डिस्प्ले पर", "На экране"],
  "Style": ["Style", "Stile", "Stil", "样式", "Estilo", "Estilo", "स्टाइल", "Стиль"],
  "Fond noir": ["Black background", "Sfondo nero", "Schwarzer Hintergrund", "黑色背景", "Fondo negro", "Fundo preto", "काला बैकग्राउंड", "Чёрный фон"],
  "Fond blanc": ["White background", "Sfondo bianco", "Weißer Hintergrund", "白色背景", "Fondo blanco", "Fundo branco", "सफ़ेद बैकग्राउंड", "Белый фон"],
  "Gare": ["Station", "Stazione", "Bahnhof", "火车站", "Estación", "Estação", "स्टेशन", "Вокзал"],
  "Choisir une gare": ["Choose a station", "Scegli una stazione", "Bahnhof wählen", "选择车站", "Elegir una estación", "Escolha uma estação", "स्टेशन चुनें", "Выберите вокзал"],
  "Mes lieux": ["My places", "I miei luoghi", "Meine Orte", "我的地点", "Mis lugares", "Meus lugares", "मेरी जगहें", "Мои места"],
  "Mes transports": ["My lines", "Le mie linee", "Meine Linien", "我的线路", "Mis líneas", "Minhas linhas", "मेरी लाइनें", "Мои линии"],
  "Domicile": ["Home", "Casa", "Zuhause", "家", "Casa", "Casa", "घर", "Дом"],
  "Travail": ["Work", "Lavoro", "Arbeit", "工作", "Trabajo", "Trabalho", "ऑफ़िस", "Работа"],
  "Modifier": ["Edit", "Modifica", "Ändern", "修改", "Editar", "Editar", "बदलाव करें", "Изменить"],
  "Ajouter": ["Add", "Aggiungi", "Hinzufügen", "添加", "Añadir", "Adicionar", "जोड़ें", "Добавить"],
  "Pas encore renseigné": ["Not set yet", "Non ancora impostato", "Noch nicht festgelegt", "尚未设置", "Aún sin definir", "Ainda não definido", "अभी सेट नहीं है", "Ещё не указано"],
  "+ Ajouter une ligne": ["+ Add a line", "+ Aggiungi una linea", "+ Linie hinzufügen", "+ 添加线路", "+ Añadir una línea", "+ Adicionar uma linha", "+ लाइन जोड़ें", "+ Добавить линию"],
  "Informations": ["Information", "Informazioni", "Informationen", "信息", "Información", "Informações", "जानकारी", "Информация"],
  "Temps de marche": ["Walking time", "Tempo a piedi", "Gehzeit", "步行时间", "Tiempo a pie", "Tempo a pé", "पैदल चलने का समय", "Время в пути пешком"],
  "Passages suivants": ["Next departures", "Prossime partenze", "Nächste Abfahrten", "后续班次", "Próximas salidas", "Próximas partidas", "अगले प्रस्थान", "Ближайшие отправления"],
  "Pluie annoncée": ["Rain forecast", "Pioggia prevista", "Regen angesagt", "降雨预报", "Lluvia prevista", "Chuva prevista", "बारिश का अनुमान", "Ожидается дождь"],
  "Heure et météo en bas": ["Time & weather at the bottom", "Ora e meteo in basso", "Uhrzeit & Wetter unten", "底部显示时间和天气", "Hora y clima abajo", "Hora e clima embaixo", "समय और मौसम नीचे", "Время и погода внизу"],
  "À côté": ["Beside", "Accanto", "Daneben", "旁边", "Al lado", "Ao lado", "बगल में", "Рядом"],
  "Annuler": ["Cancel", "Annulla", "Abbrechen", "取消", "Cancelar", "Cancelar", "रद्द करें", "Отмена"],
  "OK": ["OK", "OK", "OK", "好", "OK", "OK", "ठीक है", "OK"],
  "Enregistrer": ["Save", "Salva", "Speichern", "保存", "Guardar", "Salvar", "सेव करें", "Сохранить"],
  "Supprimer": ["Delete", "Elimina", "Löschen", "删除", "Eliminar", "Excluir", "मिटाएं", "Удалить"],
  "Retirer": ["Remove", "Rimuovi", "Entfernen", "移除", "Quitar", "Remover", "हटाएं", "Убрать"],
  "Fermer": ["Close", "Chiudi", "Schließen", "关闭", "Cerrar", "Fechar", "बंद करें", "Закрыть"],
  "Envoyer": ["Send", "Invia", "Senden", "发送", "Enviar", "Enviar", "भेजें", "Отправить"],
  "Commencer": ["Get started", "Inizia", "Los geht’s", "开始", "Empezar", "Começar", "शुरू करें", "Начать"],
  "Passer": ["Skip", "Salta", "Überspringen", "跳过", "Omitir", "Pular", "छोड़ें", "Пропустить"],
  "Suivant": ["Next", "Avanti", "Weiter", "下一步", "Siguiente", "Próximo", "आगे", "Далее"],
  "C’est parti": ["Let’s go", "Andiamo", "Los geht’s", "开始吧", "¡Vamos!", "Vamos lá", "चलिए शुरू करें", "Поехали"],
  "Oui": ["Yes", "Sì", "Ja", "是", "Sí", "Sim", "हां", "Да"],
  "Non": ["No", "No", "Nein", "否", "No", "Não", "नहीं", "Нет"],
  "Activé": ["On", "Attivo", "An", "已开启", "Activado", "Ativado", "चालू", "Вкл."],
  "Aucun": ["None", "Nessuno", "Keiner", "无", "Ninguno", "Nenhum", "कोई नहीं", "Нет"],
  "Créer un compte": ["Create account", "Crea account", "Konto erstellen", "创建账户", "Crear una cuenta", "Criar conta", "खाता बनाएं", "Создать аккаунт"],
  "Se connecter": ["Sign in", "Accedi", "Anmelden", "登录", "Iniciar sesión", "Entrar", "लॉग इन करें", "Войти"],
  "Se déconnecter": ["Sign out", "Esci", "Abmelden", "退出登录", "Cerrar sesión", "Sair", "लॉग आउट करें", "Выйти"],
  "Mot de passe oublié ?": ["Forgot password?", "Password dimenticata?", "Passwort vergessen?", "忘记密码？", "¿Olvidaste la contraseña?", "Esqueceu a senha?", "पासवर्ड भूल गए?", "Забыли пароль?"],
  "Créer mon compte": ["Create my account", "Crea il mio account", "Mein Konto erstellen", "创建我的账户", "Crear mi cuenta", "Criar minha conta", "मेरा खाता बनाएं", "Создать аккаунт"],
  "Me connecter": ["Sign me in", "Accedi", "Anmelden", "登录", "Iniciar sesión", "Entrar", "लॉग इन करें", "Войти"],
  "Recevoir un code": ["Get a code", "Ricevi un codice", "Code erhalten", "获取验证码", "Recibir un código", "Receber um código", "कोड पाएं", "Получить код"],
  "Changer le mot de passe": ["Change password", "Cambia password", "Passwort ändern", "修改密码", "Cambiar la contraseña", "Alterar senha", "पासवर्ड बदलें", "Изменить пароль"],
  "Déconnecter les autres appareils": ["Sign out other devices", "Disconnetti gli altri dispositivi", "Andere Geräte abmelden", "退出其他设备", "Cerrar sesión en otros dispositivos", "Sair dos outros aparelhos", "दूसरे डिवाइस से लॉग आउट करें", "Выйти на других устройствах"],
  "Supprimer le compte": ["Delete account", "Elimina account", "Konto löschen", "删除账户", "Eliminar la cuenta", "Excluir conta", "खाता मिटाएं", "Удалить аккаунт"],
  "Confirmez votre e-mail": ["Confirm your e-mail", "Conferma la tua e-mail", "E-Mail bestätigen", "确认您的邮箱", "Confirma tu correo", "Confirme seu e-mail", "अपने ईमेल की पुष्टि करें", "Подтвердите e-mail"],
  "Confirmer": ["Confirm", "Conferma", "Bestätigen", "确认", "Confirmar", "Confirmar", "पुष्टि करें", "Подтвердить"],
  "Renvoyer un code": ["Resend a code", "Invia di nuovo il codice", "Code erneut senden", "重新发送验证码", "Reenviar un código", "Reenviar código", "कोड दोबारा भेजें", "Отправить код ещё раз"],
  "Profil": ["Profile", "Profilo", "Profil", "个人资料", "Perfil", "Perfil", "प्रोफ़ाइल", "Профиль"],
  "Couleur": ["Color", "Colore", "Farbe", "颜色", "Color", "Cor", "रंग", "Цвет"],
  "Partagés avec moi": ["Shared with me", "Condivisi con me", "Mit mir geteilt", "与我共享", "Compartidos conmigo", "Compartilhados comigo", "मेरे साथ शेयर किए गए", "Доступные мне"],
  "Crédits": ["Credits", "Riconoscimenti", "Mitwirkende", "致谢", "Créditos", "Créditos", "क्रेडिट", "Благодарности"],
  "Nouveautés": ["What’s new", "Novità", "Neuigkeiten", "新功能", "Novedades", "Novidades", "नया क्या है", "Что нового"],
  "Revoir la présentation": ["Watch the intro again", "Rivedi la presentazione", "Einführung ansehen", "重新查看介绍", "Ver de nuevo la presentación", "Rever a apresentação", "परिचय फिर से देखें", "Посмотреть вступление снова"],
  "Comptes": ["Accounts", "Account", "Konten", "账户", "Cuentas", "Contas", "खाते", "Аккаунты"],
  "Ajouter un compte": ["Add an account", "Aggiungi un account", "Konto hinzufügen", "添加账户", "Añadir una cuenta", "Adicionar conta", "खाता जोड़ें", "Добавить аккаунт"],
  "Agendas affichés": ["Shown calendars", "Calendari mostrati", "Angezeigte Kalender", "显示的日历", "Calendarios mostrados", "Agendas exibidas", "दिखने वाले कैलेंडर", "Показываемые календари"],
  "Votre son": ["Your sound", "Il tuo suono", "Dein Ton", "您的声音", "Tu sonido", "Seu som", "आपका साउंड", "Ваш звук"],
  "Ajouter un son du téléphone": ["Add a sound from the phone", "Aggiungi un suono dal telefono", "Ton vom Telefon hinzufügen", "从手机添加声音", "Añadir un sonido del teléfono", "Adicionar um som do celular", "फ़ोन से साउंड जोड़ें", "Добавить звук с телефона"],
  "Réveil du téléphone": ["Phone alarm", "Sveglia del telefono", "Telefonwecker", "手机闹钟", "Alarma del teléfono", "Alarme do celular", "फ़ोन का अलार्म", "Будильник телефона"],
  "Suivre le réveil du téléphone": ["Follow the phone alarm", "Segui la sveglia del telefono", "Telefonwecker folgen", "跟随手机闹钟", "Seguir la alarma del teléfono", "Seguir o alarme do celular", "फ़ोन के अलार्म को फ़ॉलो करें", "Следовать будильнику телефона"],
  "Créer aussi sur le téléphone": ["Also create on the phone", "Crea anche sul telefono", "Auch auf dem Telefon anlegen", "同时在手机上创建", "Crear también en el teléfono", "Criar também no celular", "फ़ोन पर भी बनाएं", "Создать и на телефоне"],
  "Information": ["Information", "Informazione", "Information", "信息", "Información", "Informação", "जानकारी", "Информация"],
  "Trafic perturbé": ["Disrupted service", "Traffico perturbato", "Störung", "运营受阻", "Servicio con incidencias", "Serviço afetado", "सेवा में रुकावट", "Движение затруднено"],
  "Trafic très perturbé": ["Severe disruption", "Traffico molto perturbato", "Schwere Störung", "严重受阻", "Servicio con graves incidencias", "Serviço muito afetado", "सेवा में भारी रुकावट", "Движение сильно затруднено"],
  "Trafic interrompu": ["No service", "Traffico interrotto", "Verkehr unterbrochen", "运营中断", "Servicio interrumpido", "Serviço interrompido", "सेवा बंद", "Движение прервано"],
  "Sur mesure": ["Custom", "Personalizzato", "Individuell", "自定义", "A medida", "Personalizado", "कस्टम", "Свой"],
  "Modèles": ["Templates", "Modelli", "Vorlagen", "模板", "Plantillas", "Modelos", "टेम्पलेट", "Шаблоны"],
  "Disposition": ["Layout", "Disposizione", "Anordnung", "布局", "Disposición", "Layout", "लेआउट", "Расположение"],
  "Glissez une case pour la déplacer, tirez son coin pour l’agrandir, « − » pour la retirer.": ["Drag a tile to move it, pull its corner to resize it, “−” to remove it.", "Trascina un riquadro per spostarlo, tira l’angolo per ingrandirlo, «−» per toglierlo.", "Ziehen Sie eine Kachel zum Verschieben, ihre Ecke zum Vergrößern, „−“ zum Entfernen.", "拖动方块移动，拖动角落调整大小，点“−”移除。", "Arrastra una casilla para moverla, tira de su esquina para agrandarla y toca « − » para quitarla.", "Arraste um bloco para movê-lo, puxe o canto para redimensioná-lo e toque em “−” para removê-lo.", "टाइल को खिसकाने के लिए उसे खींचें, बड़ा करने के लिए उसका कोना खींचें, हटाने के लिए \"−\" दबाएं।", "Перетащите плитку, чтобы переместить её, потяните за угол, чтобы увеличить, «−» — чтобы убрать."],
  "En haut, ce qu’affiche votre écran au mur, à l’identique. Transport et Horloge règlent l’écran ; la roue crantée règle l’appli (compte, apparence, alertes).": ["At the top, exactly what your wall screen shows. Transit and Clock set up the screen; the gear sets up the app (account, appearance, alerts).", "In alto, esattamente ciò che mostra lo schermo a parete. Trasporti e Orologio regolano lo schermo; l’ingranaggio regola l’app (account, aspetto, avvisi).", "Oben genau das, was Ihr Wandbildschirm zeigt. Verkehr und Uhr stellen den Bildschirm ein; das Zahnrad die App (Konto, Darstellung, Hinweise).", "上方完整显示墙上屏幕的内容。“交通”和“时钟”用于设置屏幕；齿轮用于设置应用（账户、外观、提醒）。", "Arriba, exactamente lo que muestra tu pantalla de pared. Transporte y Reloj ajustan la pantalla; el engranaje ajusta la app (cuenta, apariencia, alertas).", "No topo, exatamente o que sua tela na parede mostra. Transporte e Relógio configuram a tela; a engrenagem configura o app (conta, aparência, alertas).", "सबसे ऊपर हूबहू वही दिखता है जो आपके दीवार वाले डिस्प्ले पर है। ट्रांज़िट और घड़ी से डिस्प्ले सेट करें; गियर आइकॉन से ऐप सेट करें (खाता, रंग-रूप, अलर्ट)।", "Вверху — точная копия того, что показывает экран на стене. «Транспорт» и «Часы» настраивают экран, а шестерёнка — приложение (аккаунт, оформление, оповещения)."],
  "Commencez par vos lieux : votre domicile (et votre travail), puis ajoutez les lignes que vous prenez. Touchez un lieu pour le changer.": ["Start with your places: home (and work), then add the lines you take. Tap a place to change it.", "Inizia dai tuoi luoghi: casa (e lavoro), poi aggiungi le linee che prendi. Tocca un luogo per cambiarlo.", "Beginnen Sie mit Ihren Orten: Zuhause (und Arbeit), dann fügen Sie Ihre Linien hinzu. Tippen Sie auf einen Ort, um ihn zu ändern.", "先设置地点：家（和公司），再添加常坐的线路。点按地点即可修改。", "Empieza por tus lugares: tu casa (y tu trabajo); luego añade las líneas que usas. Toca un lugar para cambiarlo.", "Comece pelos seus lugares: sua casa (e seu trabalho), depois adicione as linhas que você usa. Toque em um lugar para alterá-lo.", "अपनी जगहों से शुरू करें: अपना घर (और ऑफ़िस), फिर वे लाइनें जोड़ें जिनसे आप सफ़र करते हैं। किसी जगह को बदलने के लिए उस पर टैप करें।", "Начните с ваших мест: дом (и работа), затем добавьте линии, которыми пользуетесь. Нажмите на место, чтобы изменить его."],
  "Sur votre écran": ["On your screen", "Sul tuo schermo", "Auf Ihrem Bildschirm", "您的屏幕上", "En tu pantalla", "Na sua tela", "आपके डिस्प्ले पर", "На вашем экране"],
  "Sur votre téléphone": ["On your phone", "Sul tuo telefono", "Auf Ihrem Telefon", "您的手机上", "En tu teléfono", "No seu celular", "आपके फ़ोन पर", "На вашем телефоне"],
  "Gérer mes départs": ["Manage my departures", "Gestisci le mie partenze", "Meine Abfahrten verwalten", "管理我的出发", "Gestionar mis salidas", "Gerenciar minhas partidas", "मेरे प्रस्थान मैनेज करें", "Управлять моими отправлениями"],
  "autres lignes": ["other lines", "altre linee", "weitere Linien", "条其他线路", "otras líneas", "outras linhas", "अन्य लाइनें", "другие линии"],
  "autre ligne": ["other line", "altra linea", "weitere Linie", "条其他线路", "otra línea", "outra linha", "अन्य लाइन", "другая линия"],
  "ligne": ["line", "linea", "Linie", "线路", "línea", "linha", "लाइन", "линия"],
  "Domicile, travail, lignes": ["Home, work, lines", "Casa, lavoro, linee", "Zuhause, Arbeit, Linien", "家、公司、线路", "Casa, trabajo, líneas", "Casa, trabalho, linhas", "घर, ऑफ़िस, लाइनें", "Дом, работа, линии"],
  "Me prévenir": ["Remind me", "Avvisami", "Erinnern", "提醒我", "Avisarme", "Me avisar", "मुझे याद दिलाएं", "Напомнить мне"],
  "quand partir": ["when to leave", "quando partire", "wann losgehen", "何时出发", "cuándo salir", "quando sair", "कब निकलना है", "когда выходить"],
  "départ": ["departs", "partenza", "Abfahrt", "出发", "salida", "partida", "प्रस्थान", "отправление"],
  "à": ["at", "alle", "um", "于", "a", "a", "–", "в"],
  "Alertes trafic": ["Traffic alerts", "Avvisi traffico", "Verkehrsmeldungen", "交通提醒", "Alertas de tráfico", "Alertas do transporte", "सेवा अलर्ट", "Оповещения о движении"],
  "matin et veille": ["morning and evening", "mattina e sera prima", "morgens und am Vorabend", "早上和前一晚", "mañana y noche anterior", "manhã e véspera", "सुबह और पिछली शाम", "утром и накануне"],
  "Widgets": ["Widgets", "Widget", "Widgets", "小组件", "Widgets", "Widgets", "विजेट", "Виджеты"],
  "écran d’accueil": ["home screen", "schermata home", "Startbildschirm", "主屏幕", "pantalla de inicio", "tela inicial", "फ़ोन की होम स्क्रीन", "главный экран"],
  "liés au téléphone": ["linked to the phone", "collegate al telefono", "mit dem Telefon verbunden", "与手机同步", "vinculados al teléfono", "vinculados ao celular", "फ़ोन से जुड़े", "связаны с телефоном"],
  "Balayez vers la gauche pour l’horloge": ["Swipe left for the clock", "Scorri a sinistra per l’orologio", "Nach links wischen für die Uhr", "向左滑动查看时钟", "Desliza a la izquierda para ver el reloj", "Deslize para a esquerda para ver o relógio", "घड़ी के लिए बाईं ओर स्वाइप करें", "Проведите влево, чтобы открыть часы"],
  "Balayez vers la droite pour les départs": ["Swipe right for departures", "Scorri a destra per le partenze", "Nach rechts wischen für Abfahrten", "向右滑动查看出发", "Desliza a la derecha para ver las salidas", "Deslize para a direita para ver as partidas", "प्रस्थान के लिए दाईं ओर स्वाइप करें", "Проведите вправо, чтобы открыть отправления"],
  "Votre téléphone sonne à": ["Your phone rings at", "Il tuo telefono suona alle", "Ihr Telefon klingelt um", "您的手机闹钟时间", "Tu teléfono suena a las", "Seu celular toca às", "आपका फ़ोन इस समय बजेगा:", "Ваш телефон звонит в"],
  "L’objet peut sonner en même temps, et suivre vos changements.": ["The device can ring at the same time and follow your changes.", "Il dispositivo può suonare insieme e seguire le modifiche.", "Das Gerät kann gleichzeitig klingeln und Änderungen übernehmen.", "设备可以同时响铃，并跟随您的更改。", "El dispositivo puede sonar a la vez y seguir tus cambios.", "O dispositivo pode tocar ao mesmo tempo e acompanhar suas alterações.", "डिस्प्ले भी उसी समय बज सकता है और आपके बदलावों के हिसाब से अपडेट हो सकता है।", "Устройство может звонить одновременно с ним и следовать вашим изменениям."],
  "Style de l’écran": ["Screen style", "Stile dello schermo", "Bildschirmstil", "屏幕样式", "Estilo de la pantalla", "Estilo da tela", "डिस्प्ले स्टाइल", "Стиль экрана"],
  "Paris épuré": ["Paris clean", "Parigi essenziale", "Paris schlicht", "巴黎简洁", "París sencillo", "Paris simples", "पेरिस सादा", "Париж минимал"],
  "Tableau": ["Board", "Tabellone", "Tafel", "时刻表", "Panel", "Painel", "बोर्ड", "Табло"],
  "Londres": ["London", "Londra", "London", "伦敦", "Londres", "Londres", "लंदन", "Лондон"],
  "Transports à l’écran": ["Lines on screen", "Linee sullo schermo", "Linien auf dem Bildschirm", "屏幕显示线路数", "Líneas en pantalla", "Linhas na tela", "डिस्प्ले पर लाइनें", "Транспорт на экране"],
  "À droite des départs": ["Beside departures", "Accanto alle partenze", "Neben den Abfahrten", "出发信息右侧", "A la derecha de las salidas", "À direita das partidas", "प्रस्थान के दाईं ओर", "Справа от отправлений"],
  "Modifier les cases": ["Edit tiles", "Modifica riquadri", "Kacheln bearbeiten", "编辑方块", "Editar las casillas", "Editar blocos", "टाइलें बदलें", "Изменить плитки"],
  "Lieux et lignes": ["Places and lines", "Luoghi e linee", "Orte und Linien", "地点和线路", "Lugares y líneas", "Lugares e linhas", "जगहें और लाइनें", "Места и линии"],
  "Mes départs": ["My departures", "Le mie partenze", "Meine Abfahrten", "我的出发", "Mis salidas", "Minhas partidas", "मेरे प्रस्थान", "Мои отправления"],
  "Lignes affichées": ["Lines shown", "Linee mostrate", "Angezeigte Linien", "显示的线路", "Líneas mostradas", "Linhas exibidas", "दिखने वाली लाइनें", "Показываемые линии"],
  "Choisir mon domicile": ["Choose my home", "Scegli la mia casa", "Mein Zuhause wählen", "选择我的住址", "Elegir mi casa", "Escolher minha casa", "मेरा घर चुनें", "Выбрать мой дом"],
  "Reprendre ce réveil sur l’objet": ["Copy this alarm to the device", "Copia questa sveglia sul dispositivo", "Diesen Wecker aufs Gerät übernehmen", "将此闹钟复制到设备", "Copiar esta alarma en el dispositivo", "Copiar este alarme para o dispositivo", "यह अलार्म डिस्प्ले पर कॉपी करें", "Перенести этот будильник на устройство"],
  "Réveils du téléphone": ["Phone alarms", "Sveglie del telefono", "Telefonwecker", "手机闹钟", "Alarmas del teléfono", "Alarmes do celular", "फ़ोन के अलार्म", "Будильники телефона"],
  "Aussi sur le téléphone": ["Also on the phone", "Anche sul telefono", "Auch auf dem Telefon", "同时在手机上", "También en el teléfono", "Também no celular", "फ़ोन पर भी", "Также на телефоне"],
  "Grandes minutes, l’heure et la météo en bas": ["Big minutes, time and weather at the bottom", "Minuti grandi, ora e meteo in basso", "Große Minuten, Uhrzeit und Wetter unten", "大号分钟数，底部显示时间和天气", "Minutos grandes, la hora y el clima abajo", "Minutos grandes, hora e clima embaixo", "बड़े अंकों में मिनट, नीचे समय और मौसम", "Крупные минуты, время и погода внизу"],
  "Une ligne par départ, minutes en colonne": ["One row per departure, minutes in a column", "Una riga per partenza, minuti in colonna", "Eine Zeile pro Abfahrt, Minuten in einer Spalte", "每班一行，分钟数成列", "Una fila por salida, minutos en columna", "Uma linha por partida, minutos em coluna", "हर प्रस्थान की एक पंक्ति, मिनट एक कॉलम में", "Одна строка на отправление, минуты в столбце"],
  "Matrice lumineuse, fond noir ou blanc": ["Dot-matrix, black or white background", "Matrice luminosa, sfondo nero o bianco", "Punktmatrix, schwarzer oder weißer Hintergrund", "点阵屏，黑底或白底", "Matriz luminosa, fondo negro o blanco", "Matriz de LED, fundo preto ou branco", "डॉट-मैट्रिक्स, काला या सफ़ेद बैकग्राउंड", "Светодиодная матрица, чёрный или белый фон"],
  "Les trains au départ d’une grande gare": ["Trains leaving a main station", "I treni in partenza da una grande stazione", "Abfahrende Züge eines großen Bahnhofs", "大型火车站的出发列车", "Los trenes que salen de una gran estación", "Os trens que partem de uma grande estação", "किसी बड़े स्टेशन से छूटने वाली ट्रेनें", "Поезда, отправляющиеся с крупного вокзала"],
  "Vos cases, où vous voulez": ["Your tiles, wherever you want", "I tuoi riquadri, dove vuoi", "Ihre Kacheln, wo Sie wollen", "方块随心摆放", "Tus casillas, donde quieras", "Seus blocos, onde você quiser", "आपकी टाइलें, जहां आप चाहें", "Ваши плитки, где захотите"],
  // présentation
  "Bienvenue sur Quai d’heure": ["Welcome to Quai d’heure", "Benvenuto su Quai d’heure", "Willkommen bei Quai d’heure", "欢迎使用 Quai d’heure", "Te damos la bienvenida a Quai d’heure", "Boas-vindas ao Quai d’heure", "Quai d’heure में आपका स्वागत है", "Добро пожаловать в Quai d’heure"],
  "Un écran au mur qui vous montre l’essentiel d’un coup d’œil, et une appli pour tout régler.": ["A wall screen that shows what matters at a glance, and an app to set everything up.", "Uno schermo a parete che mostra l’essenziale a colpo d’occhio, e un’app per regolare tutto.", "Ein Wandbildschirm, der das Wichtigste auf einen Blick zeigt, und eine App für alle Einstellungen.", "一块挂在墙上的屏幕，一眼看到重要信息；一个应用负责所有设置。", "Una pantalla de pared que te muestra lo esencial de un vistazo, y una app para ajustarlo todo.", "Uma tela na parede que mostra o essencial num piscar de olhos, e um app para configurar tudo.", "दीवार पर एक डिस्प्ले जो एक नज़र में ज़रूरी चीज़ें दिखाता है, और सब कुछ सेट करने के लिए एक ऐप।", "Экран на стене, который показывает главное с одного взгляда, и приложение, чтобы всё настроить."],
  "L’objet : voir, sans rien toucher": ["The device: see, without touching", "Il dispositivo: guardare, senza toccare", "Das Gerät: sehen, ohne zu berühren", "设备：一看即知，无需触碰", "El dispositivo: ver sin tocar nada", "O dispositivo: ver, sem tocar em nada", "डिस्प्ले: बिना छुए, बस देखें", "Устройство: смотрите, ничего не трогая"],
  "L’appli : régler, être prévenu, partager": ["The app: set up, get alerts, share", "L’app: regolare, essere avvisati, condividere", "Die App: einstellen, informiert werden, teilen", "应用：设置、提醒、共享", "La app: ajustar, recibir avisos, compartir", "O app: configurar, ser avisado, compartilhar", "ऐप: सेट करें, अलर्ट पाएं, शेयर करें", "Приложение: настраивайте, получайте оповещения, делитесь"],
  "L’objet, au mur": ["The device, on the wall", "Il dispositivo, a parete", "Das Gerät, an der Wand", "墙上的设备", "El dispositivo, en la pared", "O dispositivo, na parede", "डिस्प्ले, दीवार पर", "Устройство на стене"],
  "Il se met à jour tout seul. Un regard avant de sortir suffit.": ["It updates by itself. One glance before leaving is enough.", "Si aggiorna da solo. Basta uno sguardo prima di uscire.", "Es aktualisiert sich selbst. Ein Blick vor dem Losgehen genügt.", "它会自动更新。出门前看一眼就够了。", "Se actualiza solo. Basta un vistazo antes de salir.", "Ele se atualiza sozinho. Basta uma olhada antes de sair.", "यह अपने-आप अपडेट होता है। निकलने से पहले बस एक नज़र काफ़ी है।", "Оно обновляется само. Достаточно взглянуть перед выходом."],
  "Vos prochains passages, en minutes": ["Your next departures, in minutes", "Le prossime partenze, in minuti", "Ihre nächsten Abfahrten, in Minuten", "下一班车，按分钟显示", "Tus próximas salidas, en minutos", "Suas próximas partidas, em minutos", "आपके अगले प्रस्थान, मिनटों में", "Ваши ближайшие отправления в минутах"],
  "L’heure, la météo, votre journée": ["Time, weather, your day", "Ora, meteo, la tua giornata", "Uhrzeit, Wetter, Ihr Tag", "时间、天气、您的一天", "La hora, el clima, tu día", "A hora, o clima, o seu dia", "समय, मौसम, आपका दिन", "Время, погода, ваш день"],
  "Le réveil, même sans Wi‑Fi": ["The alarm, even without Wi‑Fi", "La sveglia, anche senza Wi‑Fi", "Der Wecker, auch ohne WLAN", "闹钟，即使没有 Wi‑Fi", "La alarma, incluso sin Wi‑Fi", "O alarme, mesmo sem Wi‑Fi", "अलार्म, Wi‑Fi के बिना भी", "Будильник, даже без Wi‑Fi"],
  "L’appli, dans la poche": ["The app, in your pocket", "L’app, in tasca", "Die App, in der Tasche", "口袋里的应用", "La app, en el bolsillo", "O app, no bolso", "ऐप, आपकी जेब में", "Приложение в кармане"],
  "Tout ce qui demande un téléphone : le détail, les rappels, les réglages.": ["Everything that needs a phone: details, reminders, settings.", "Tutto ciò che richiede un telefono: dettagli, promemoria, impostazioni.", "Alles, was ein Telefon braucht: Details, Erinnerungen, Einstellungen.", "需要手机完成的一切：详情、提醒、设置。", "Todo lo que necesita un teléfono: los detalles, los recordatorios, los ajustes.", "Tudo o que precisa de um celular: os detalhes, os lembretes, as configurações.", "वह सब जिसके लिए फ़ोन चाहिए: पूरी जानकारी, रिमाइंडर, सेटिंग्स।", "Всё, для чего нужен телефон: подробности, напоминания, настройки."],
  "Les perturbations en entier": ["Full disruption details", "Le perturbazioni per intero", "Störungen im Detail", "完整的运营异常信息", "Las incidencias al completo", "As interrupções em detalhe", "रुकावटों की पूरी जानकारी", "Полная информация о сбоях"],
  "Agenda, anniversaires, rappels": ["Calendar, birthdays, reminders", "Agenda, compleanni, promemoria", "Kalender, Geburtstage, Erinnerungen", "日历、生日、提醒", "Calendario, cumpleaños, recordatorios", "Agenda, aniversários, lembretes", "कैलेंडर, जन्मदिन, रिमाइंडर", "Календарь, дни рождения, напоминания"],
  "Partager l’écran avec vos proches": ["Share the screen with your family", "Condividi lo schermo con i tuoi cari", "Den Bildschirm mit Ihren Liebsten teilen", "与家人共享屏幕", "Comparte la pantalla con tus seres queridos", "Compartilhe a tela com sua família", "अपने परिवार के साथ डिस्प्ले शेयर करें", "Делитесь экраном с близкими"],
  "Vos lieux et vos départs": ["Your places and departures", "I tuoi luoghi e partenze", "Ihre Orte und Abfahrten", "您的地点和出发", "Tus lugares y tus salidas", "Seus lugares e suas partidas", "आपकी जगहें और प्रस्थान", "Ваши места и отправления"],
  "Votre adresse, puis votre ligne et votre direction : trois étapes, et c’est prêt.": ["Your address, then your line and direction: three steps and you’re done.", "Il tuo indirizzo, poi linea e direzione: tre passi ed è pronto.", "Ihre Adresse, dann Linie und Richtung: drei Schritte, fertig.", "填写地址，再选线路和方向：三步完成。", "Tu dirección, luego tu línea y tu sentido: tres pasos y listo.", "Seu endereço, depois sua linha e sua direção: três passos e pronto.", "आपका पता, फिर आपकी लाइन और दिशा: बस तीन कदम, और सब तैयार।", "Ваш адрес, затем линия и направление: три шага — и готово."],
  "Domicile et travail, à changer quand vous voulez": ["Home and work, change them anytime", "Casa e lavoro, da cambiare quando vuoi", "Zuhause und Arbeit, jederzeit änderbar", "家和公司，随时可改", "Casa y trabajo, cámbialos cuando quieras", "Casa e trabalho, altere quando quiser", "घर और ऑफ़िस, जब चाहें बदलें", "Дом и работа — меняйте когда угодно"],
  "Jusqu’à 8 métros, RER, trams ou bus": ["Up to 8 metro, train, tram or bus lines", "Fino a 8 linee di metro, treno, tram o bus", "Bis zu 8 U-Bahn-, S-Bahn-, Tram- oder Buslinien", "最多 8 条地铁、快线、电车或公交线路", "Hasta 8 líneas de metro, RER, tranvía o autobús", "Até 8 linhas de metrô, RER, VLT ou ônibus", "8 तक मेट्रो, RER, ट्राम या बस लाइनें", "До 8 линий метро, RER, трамвая или автобуса"],
  "Le temps de marche est calculé pour vous": ["Walking time is worked out for you", "Il tempo a piedi è calcolato per te", "Die Gehzeit wird für Sie berechnet", "步行时间自动计算", "El tiempo a pie se calcula por ti", "O tempo a pé é calculado para você", "पैदल चलने का समय अपने-आप निकाला जाता है", "Время в пути пешком рассчитывается за вас"],
  "Faites-le vôtre": ["Make it yours", "Rendilo tuo", "Machen Sie es zu Ihrem", "打造专属于您的屏幕", "Hazla tuya", "Deixe com a sua cara", "इसे अपना बनाएं", "Сделайте его своим"],
  "Des styles d’afficheurs, des cases à glisser, des polices, une photo, un dessin, votre musique.": ["Board styles, tiles to drag, fonts, a photo, a drawing, your music.", "Stili di tabellone, riquadri da trascinare, caratteri, una foto, un disegno, la tua musica.", "Anzeigestile, verschiebbare Kacheln, Schriften, ein Foto, eine Zeichnung, Ihre Musik.", "多种显示样式、可拖动的方块、字体、照片、绘画、您的音乐。", "Estilos de panel, casillas para arrastrar, fuentes, una foto, un dibujo, tu música.", "Estilos de painel, blocos para arrastar, fontes, uma foto, um desenho, sua música.", "बोर्ड के स्टाइल, खिसकाने वाली टाइलें, फ़ॉन्ट, फ़ोटो, ड्रॉइंग, आपका संगीत।", "Стили табло, перетаскиваемые плитки, шрифты, фото, рисунок, ваша музыка."],
  "Glissez et agrandissez les cases": ["Drag and resize tiles", "Trascina e ingrandisci i riquadri", "Kacheln ziehen und vergrößern", "拖动并调整方块大小", "Arrastra y agranda las casillas", "Arraste e redimensione os blocos", "टाइलें खिसकाएं और बड़ी करें", "Перетаскивайте плитки и меняйте их размер"],
  "Polices et en-têtes au choix": ["Fonts and headers of your choice", "Caratteri e intestazioni a scelta", "Schriften und Überschriften nach Wahl", "自选字体与标题样式", "Fuentes y encabezados a tu gusto", "Fontes e cabeçalhos à sua escolha", "अपनी पसंद के फ़ॉन्ट और हेडर", "Шрифты и заголовки на выбор"],
  "Le morceau en cours, un instant": ["The song playing, for a moment", "Il brano in ascolto, per un attimo", "Der laufende Titel, kurz eingeblendet", "正在播放的歌曲，短暂显示", "La canción que suena, por un momento", "A música tocando, por um instante", "चल रहा गाना, कुछ पलों के लिए", "Играющий трек — на мгновение"],
};
const IDX: Record<Exclude<Lang, "fr">, number> = { en: 0, it: 1, de: 2, zh: 3, es: 4, pt: 5, hi: 6, ru: 7 };

function deviceLang(): Lang {
  try {
    const loc = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
    for (const l of ["en", "it", "de", "zh", "es", "pt", "hi", "ru"] as Lang[]) if (loc.startsWith(l)) return l;
  } catch {}
  return "fr";
}

let pref: LangPref = "auto";
let lang: Lang = "fr";
let ver = 0;
const subs = new Set<() => void>();
export function getLang() {
  return lang;
}
export function getLangPref() {
  return pref;
}
export function setLangPref(p: LangPref) {
  pref = p;
  lang = p === "auto" ? deviceLang() : p;
  ver++;
  subs.forEach((f) => f());
  storage.setItem("lang_pref", p).catch(() => undefined);
}
export async function loadLang() {
  const p = String((await storage.getItem("lang_pref", "auto")) || "auto") as LangPref;
  pref = p in LANG_LABEL ? p : "auto";
  lang = pref === "auto" ? deviceLang() : pref;
  ver++;
}
export function useLang() {
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => ver,
    () => ver,
  );
  return lang;
}

const own = Object.prototype.hasOwnProperty;
const row = (k: string) => (own.call(D, k) ? D[k] : own.call(EXTRA, k) ? EXTRA[k] : undefined);
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Gabarits compilés une fois, les plus précis d'abord
let compiled: { re: RegExp; out: string[] }[] | null = null;
function patterns() {
  if (!compiled)
    compiled = Object.entries(PATTERNS)
      .sort((a, b) => b[0].replace(/\{\d\}/g, "").length - a[0].replace(/\{\d\}/g, "").length)
      .map(([k, out]) => ({ re: new RegExp("^" + k.split(/(\{\d\})/).map((p) => (/^\{\d\}$/.test(p) ? "(.+?)" : esc(p))).join("") + "$"), out }));
  return compiled;
}
const cache = new Map<string, string>();
let cacheLang: Lang = "fr";

function translate(s: string, i: number, deep: boolean): string {
  const r = row(s);
  if (r) return r[i];
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  const core = m[2];
  if (!core) return s;
  if (core !== s) {
    const r2 = row(core);
    if (r2) return m[1] + r2[i] + m[3];
  }
  if (!deep) return s;
  // « Dans {0} min », « Version {0} »… : les valeurs sont gardées (et traduites si ce sont des mots connus)
  for (const p of patterns()) {
    const mm = p.re.exec(core);
    if (mm) return m[1] + p.out[i].replace(/\{(\d)\}/g, (_, n) => translate(mm[Number(n) + 1] ?? "", i, false)) + m[3];
  }
  // « · 8 novembre », « → Travail » : le signe reste, le reste se traduit
  const lead = /^([·→›•–—]\s*)([\s\S]+)$/.exec(core);
  if (lead) {
    const rest = translate(lead[2], i, true);
    if (rest !== lead[2]) return m[1] + lead[1] + rest + m[3];
  }
  // « Bleu · Inter », « Réglages › Écran », « Domicile → Travail » : chaque morceau
  for (const sep of [" · ", " › ", " → ", " — ", " – ", ", "]) {
    if (core.includes(sep)) {
      const parts = core.split(sep);
      const out = parts.map((x) => translate(x, i, true));
      if (out.some((x, k) => x !== parts[k])) return m[1] + out.join(sep) + m[3];
    }
  }
  return s;
}

// Format des dates et des heures dans la langue de l'appli (« mercredi 4 novembre », « Wednesday 4 November »…)
export function locale(): string {
  return { fr: "fr-FR", en: "en-GB", it: "it-IT", de: "de-DE", zh: "zh-CN", es: "es-ES", pt: "pt-BR", hi: "hi-IN", ru: "ru-RU" }[lang];
}

// Traduction d'un texte français (les autres valeurs passent telles quelles)
export function t<T>(s: T): T {
  if (lang === "fr" || typeof s !== "string" || !s) return s;
  if (cacheLang !== lang) {
    cache.clear();
    cacheLang = lang;
  }
  let out = cache.get(s);
  if (out === undefined) {
    out = translate(s, IDX[lang], true);
    if (cache.size > 4000) cache.clear();
    cache.set(s, out);
  }
  return out as T;
}
