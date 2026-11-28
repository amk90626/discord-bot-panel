(function () {
  'use strict';

  const DICT = {
    ar: {
      'app.title': 'لوحة بوتات ديسكورد',
      'login.hint': 'ادخل كلمة سر اللوحة عشان تكمل.',
      'login.password': 'كلمة السر',
      'login.submit': 'دخول',
      'brand.name': 'بوتاتي',
      'brand.sub': 'لوحة تحكم ديسكورد',
      'nav.siteAdmin': 'إدارة الموقع',
      'nav.siteVisits': 'زيارات الموقع',
      'nav.bots': 'قائمة بوتاتي',
      'nav.add': 'إضافة بوت',
      'nav.commands': 'إضافة أوامر للبوت',
      'nav.status': 'حالة البوت',
      'nav.devs': 'المطورين',
      'nav.about': 'حول الموقع',
      "nav.autoreplies": "الردود التلقائية",
      "theme.toLight": "☀ الوضع الفاتح",
      "theme.toDark": "🌙 الوضع الداكن",
      "logs.title": "سجل البوت",
      "logs.refresh": "تحديث",
      "logs.clear": "مسح السجل",
      "logs.hint": "آخر الأحداث والأخطاء. لو في مشكلة، صوّر الصفحة دي وابعتها.",
      "logs.empty": "مفيش أحداث لسه.",
      "logs.cleared": "اتمسح السجل",
      "ar.intro": "اكتب كلمة أو جملة والبوت يرد عليها تلقائي. تقدر تعمل أكتر من قاعدة، وأول قاعدة تطابق هي اللي بتشتغل.",
      "ar.addRule": "+ إضافة قاعدة",
      "ar.save": "حفظ",
      "ar.saved": "اتحفظت الردود التلقائية",
      "ar.rule": "قاعدة",
      "ar.delete": "حذف القاعدة",
      "ar.trigger": "لو الرسالة",
      "ar.triggerPh": "النص اللي البوت هيرد عليه",
      "ar.matchWhole": "كل الرسالة",
      "ar.matchWord": "كلمة جواها",
      "ar.match": "نوع المطابقة",
      "ar.replies": "الرد",
      "ar.replyPh": "اكتب الرد هنا",
      "ar.addReply": "+ رد تاني",
      "ar.removeReply": "حذف",
      "ar.how": "طريقة الرد",
      "ar.asReply": "رد على الرسالة (Reply)",
      "ar.plain": "رسالة عادية",
      "ar.mention": "المنشن",
      "ar.mentionOn": "منشن شغال",
      "ar.mentionOff": "منشن مقفول",
      "ar.multi": "لو في أكتر من رد",
      "ar.random": "رد عشوائي",
      "ar.all": "يرد بكل الردود",
      "ar.needIntent": "عشان الردود التلقائية تشتغل لازم تفعّل «Message Content Intent» من Discord Developer Portal ← Bot ← Privileged Gateway Intents، وبعدين أعد تشغيل البوت.",
      "ar.empty": "مفيش قواعد لسه. دوس «إضافة قاعدة».",
      'nav.staffOnly': 'للإدارة فقط',
      'nav.logout': 'خروج',
      'picker.label': 'البوت',
      'picker.none': 'مفيش بوتات',
      'stats.total': 'إجمالي البوتات',
      'stats.online': 'البوتات الأونلاين',
      'stats.offline': 'البوتات الأوفلاين',
      'stats.problem': 'بوتات فيها مشكلة',
      'stats.ticker': 'إجمالي البوتات {total}  •  أونلاين {online}  •  أوفلاين {offline}  •  فيها مشكلة {problem}',
      'bots.heading': 'البوتات المضافة',
      'bots.sub': 'أي بوت بتضيفه بيشتغل على السيرفر على طول، ويفضل شغال بعد ما تقفل الصفحة.',
      'bots.addBtn': '＋ إضافة بوت',
      'bots.addShort': 'إضافة بوت',
      'bots.emptyTitle': 'لسه مفيش بوتات',
      'bots.emptySub': 'ضيف أول بوت بالتوكن بتاعه، وهتلاقيه شغال في ثواني.',
      'bots.guilds': '{n} سيرفر',
      'bots.cmds': '{n} أمر',
      'bots.auto': 'تشغيل تلقائي',
      'bots.manual': 'تشغيل يدوي',
      'bots.manage': 'أوامر البوت',
      'bots.statusBtn': 'الحالة',
      'add.heading': 'إضافة بوت جديد',
      'add.sub': 'هات التوكن من Discord Developer Portal ← تطبيقك ← Bot ← Reset Token.',
      'add.token': 'توكن البوت',
      'add.btn': 'إضافة البوت',
      'add.busy': 'بيضيف ويشغّل…',
      'add.empty': 'اكتب توكن البوت الأول',
      'add.ok': 'البوت اتضاف وشغال ✅',
      'add.addedNotRunning': 'البوت اتضاف بس مش شغال',
      'add.hint': '<strong>ملحوظة:</strong> الأوامر بتشتغل كأوامر سلاش (/). لازم تدخل البوت السيرفر من لينك الدعوة اللي هتلاقيه في صفحة «إضافة أوامر للبوت».',
      'commands.noBot': 'ضيف بوت الأول من «إضافة بوت» عشان تضيف له أوامر.',
      'commands.noBotStatus': 'ضيف بوت الأول من «إضافة بوت» عشان تشوف حالته.',
      'commands.intro': 'اختار أمر من القوائم تحت وهيتضاف للبوت فعليًا كأمر سلاش (/). تقدر تشيله في أي وقت.',
      'commands.inviteLabel': 'لو الأوامر مش بتظهر في السيرفر، ادخل من اللينك ده وأضف البوت تاني (فيه صلاحية الأوامر):',
      'commands.enabledCount': '{n} أمر مفعّل',
      'commands.add': 'إضافة للبوت',
      'commands.remove': 'إزالة من البوت',
      'commands.added': 'الأمر {cmd} اتضاف للبوت',
      'commands.removed': 'الأمر {cmd} اتشال من البوت',
      'commands.enabled': 'مفعّل',
      'commands.params': 'الخيارات:',
      'commands.required': 'مطلوب',
      'commands.optional': 'اختياري',
      'commands.syncOk': 'اتسجّل في {n} سيرفر.',
      'commands.syncOffline': 'البوت مش شغال دلوقتي. الأمر محفوظ وهيتسجّل أول ما البوت يشتغل.',
      'commands.syncNoGuilds': 'البوت مش في أي سيرفر لسه. الأمر محفوظ وهيتسجّل لما تضيفه لسيرفر.',
      'commands.syncMissing': 'ما قدرتش أسجّل الأمر في {n} سيرفر: البوت اتضاف من غير صلاحية الأوامر. استخدم لينك الدعوة اللي فوق.',
      'commands.syncFail': 'فشل التسجيل في {n} سيرفر.',
      'status.onlineSince': 'أونلاين من',
      'status.uptime': 'مدة التشغيل',
      'status.ping': 'البينج',
      'status.guilds': 'السيرفرات',
      'status.tag': 'اسم البوت',
      'status.commands': 'الأوامر المفعّلة',
      'status.offline': 'البوت مش شغال دلوقتي',
      'status.agoPrefix': 'من ',
      'state.online': 'متصل',
      'state.stopped': 'متوقف',
      'state.starting': 'بيبدأ…',
      'state.error': 'مشكلة',
      'act.start': 'تشغيل',
      'act.stop': 'إيقاف',
      'act.restart': 'إعادة تشغيل',
      'act.delete': 'حذف',
      'act.showToken': 'إظهار التوكن',
      'act.hideToken': 'إخفاء التوكن',
      'act.copy': 'نسخ',
      'toast.started': 'البوت شغال',
      'toast.stopped': 'البوت اتوقف',
      'toast.restarted': 'البوت اتعمله إعادة تشغيل',
      'toast.deleted': 'البوت اتحذف',
      'toast.copied': 'اتنسخ',
      'confirm.delete': 'تحذف البوت «{name}» من اللوحة؟ البوت نفسه على ديسكورد مش هيتأثر.',
      'server.checking': 'بيتحقق…',
      'server.none': 'مفيش بوتات مضافة',
      'server.count': '{online} من {total} شغالين',
      'server.down': 'مش قادر أوصل للسيرفر',
      'devs.title': 'المطورين',
      'staff.gateTitle': 'للإدارة فقط',
      'staff.gateHint': 'اكتب كلمة سر الإدارة.',
      'staff.adminTitle': 'إدارة الموقع',
      'staff.adminHint': 'اكتب كلمة سر إدارة الموقع.',
      'staff.visitsTitle': 'زيارات الموقع',
      'staff.visitsHint': 'اكتب كلمة سر زيارات الموقع.',
      'staff.open': 'فتح',
      'staff.cancel': 'إلغاء',
      'staff.adminHeading': 'كل البوتات في الموقع',
      'staff.adminSub': 'تحكم كامل في كل بوت مضاف.',
      'staff.noBots': 'مفيش بوتات.',
      'staff.visitsHeading': 'زيارات الموقع',
      'staff.visitsTotal': 'إجمالي الزيارات المسجلة: {n} (بنعرض آخر {m})',
      'staff.refresh': 'تحديث',
      'staff.colNum': '#',
      'staff.colTime': 'وقت الدخول',
      'staff.colIp': 'العنوان (IP)',
      'staff.colDevice': 'الجهاز',
      'staff.noVisits': 'مفيش زيارات متسجلة لسه.',
      'staff.lock': 'قفل الإدارة',
      'staff.id': 'المعرّف',
      'staff.token': 'التوكن',
      'err.generic': 'حصل خطأ، جرّب تاني',
      'err.wrong_password': 'كلمة السر غلط',
      'err.not_configured': 'كلمة السر دي لسه ما اتحددتش على السيرفر.',
      'err.too_many': 'محاولات كتير، استنى دقيقة.',
      'err.forbidden': 'مش مسموح',
      'about.title': 'حول الموقع',
      'about.html': '<h3>حول الموقع</h3>' +
        '<p>ده موقع بسيط بيخليك تشغّل بوتات ديسكورد بتاعتك من المتصفح، من غير ما تكتب كود ولا تأجّر سيرفر. بتحط توكن البوت والموقع بيشغّله ويفضّله شغال 24 ساعة طول ما السيرفر شغال.</p>' +
        '<h4>الموقع بيعمل إيه؟</h4>' +
        '<ul>' +
        '<li>بيشغّل أي عدد من بوتات ديسكورد، ويفضلوا شغالين حتى لو قفلت الصفحة.</li>' +
        '<li>بيعرضلك حالة كل بوت: أونلاين، أوفلاين، أو فيه مشكلة، ومن إمتى شغال والبينج.</li>' +
        '<li>بيخليك تضيف أوامر جاهزة للبوت (زي /ban و /kick و /mute) بضغطة زر، وتتسجل فعليًا في ديسكورد.</li>' +
        '<li>بيحفظ توكنات البوتات مشفّرة على السيرفر.</li>' +
        '</ul>' +
        '<h4>طريقة التشغيل خطوة بخطوة</h4>' +
        '<ol>' +
        '<li>ادخل <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Discord Developer Portal</a> واعمل تطبيق جديد، وبعدين من تبويب <b>Bot</b> اضغط <b>Reset Token</b> وانسخ التوكن.</li>' +
        '<li>من «إضافة بوت» الصق التوكن واضغط «إضافة البوت». البوت هيشتغل ويظهر في «قائمة بوتاتي».</li>' +
        '<li>ادخل «إضافة أوامر للبوت»، وانسخ لينك الدعوة وافتحه عشان تضيف البوت لسيرفرك (لو مضاف بالفعل، ضيفه تاني من اللينك ده عشان صلاحية الأوامر).</li>' +
        '<li>من نفس الصفحة اختار الأوامر اللي عايزها واضغط «إضافة للبوت». هتظهر في ديسكورد لما تكتب / في السيرفر.</li>' +
        '<li>من «حالة البوت» تقدر تشوف البينج ومدة التشغيل، وتشغّل أو توقف أو تعيد تشغيل البوت.</li>' +
        '</ol>' +
        '<p class="muted small">ملحوظة: الأوامر الإدارية بتشتغل بس لو العضو اللي بيكتبها معاه الصلاحية، ولو رتبة البوت أعلى من رتبة العضو المستهدف.</p>'
    },
    en: {
      'app.title': 'Discord Bots Panel',
      'login.hint': 'Enter the panel password to continue.',
      'login.password': 'Password',
      'login.submit': 'Sign in',
      'brand.name': 'My Bots',
      'brand.sub': 'Discord control panel',
      'nav.siteAdmin': 'Site admin',
      'nav.siteVisits': 'Site visits',
      'nav.bots': 'My bots',
      'nav.add': 'Add a bot',
      'nav.commands': 'Add bot commands',
      'nav.status': 'Bot status',
      'nav.devs': 'Developers',
      'nav.about': 'About the site',
      "nav.autoreplies": "Auto replies",
      "theme.toLight": "☀ Light mode",
      "theme.toDark": "🌙 Dark mode",
      "logs.title": "Bot logs",
      "logs.refresh": "Refresh",
      "logs.clear": "Clear logs",
      "logs.hint": "Latest events and errors. If something is wrong, take a screenshot of this page and send it.",
      "logs.empty": "No events yet.",
      "logs.cleared": "Logs cleared",
      "ar.intro": "Write a word or sentence and the bot replies automatically. You can add several rules; the first matching rule runs.",
      "ar.addRule": "+ Add rule",
      "ar.save": "Save",
      "ar.saved": "Auto replies saved",
      "ar.rule": "Rule",
      "ar.delete": "Delete rule",
      "ar.trigger": "When the message is",
      "ar.triggerPh": "The text the bot will react to",
      "ar.matchWhole": "The whole message",
      "ar.matchWord": "Contains the word",
      "ar.match": "Match type",
      "ar.replies": "Reply",
      "ar.replyPh": "Write the reply here",
      "ar.addReply": "+ Another reply",
      "ar.removeReply": "Remove",
      "ar.how": "Reply style",
      "ar.asReply": "Reply to the message",
      "ar.plain": "Normal message",
      "ar.mention": "Mention",
      "ar.mentionOn": "Mention on",
      "ar.mentionOff": "Mention off",
      "ar.multi": "If there is more than one reply",
      "ar.random": "Random reply",
      "ar.all": "Send all of them",
      "ar.needIntent": "For auto replies to work, turn on \"Message Content Intent\" in the Discord Developer Portal > Bot > Privileged Gateway Intents, then restart the bot.",
      "ar.empty": "No rules yet. Press \"Add rule\".",
      'nav.staffOnly': 'Staff only',
      'nav.logout': 'Log out',
      'picker.label': 'Bot',
      'picker.none': 'No bots',
      'stats.total': 'Total bots',
      'stats.online': 'Online bots',
      'stats.offline': 'Offline bots',
      'stats.problem': 'Bots with problems',
      'stats.ticker': 'Total bots {total}  •  Online {online}  •  Offline {offline}  •  With problems {problem}',
      'bots.heading': 'Your bots',
      'bots.sub': 'Any bot you add starts running on the server right away and keeps running after you close the page.',
      'bots.addBtn': '＋ Add a bot',
      'bots.addShort': 'Add a bot',
      'bots.emptyTitle': 'No bots yet',
      'bots.emptySub': 'Add your first bot with its token and it will be running in seconds.',
      'bots.guilds': '{n} servers',
      'bots.cmds': '{n} commands',
      'bots.auto': 'Auto start',
      'bots.manual': 'Manual start',
      'bots.manage': 'Bot commands',
      'bots.statusBtn': 'Status',
      'add.heading': 'Add a new bot',
      'add.sub': 'Get the token from Discord Developer Portal → your app → Bot → Reset Token.',
      'add.token': 'Bot token',
      'add.btn': 'Add bot',
      'add.busy': 'Adding and starting…',
      'add.empty': 'Enter the bot token first',
      'add.ok': 'Bot added and running ✅',
      'add.addedNotRunning': 'Bot added but not running',
      'add.hint': '<strong>Note:</strong> commands work as slash commands (/). Invite the bot to your server with the invite link on the "Add bot commands" page.',
      'commands.noBot': 'Add a bot first from "Add a bot" so you can give it commands.',
      'commands.noBotStatus': 'Add a bot first from "Add a bot" to see its status.',
      'commands.intro': 'Pick a command below and it is really added to the bot as a slash command (/). You can remove it any time.',
      'commands.inviteLabel': 'If the commands do not show up in your server, open this link and add the bot again (it includes the commands permission):',
      'commands.enabledCount': '{n} commands enabled',
      'commands.add': 'Add to bot',
      'commands.remove': 'Remove from bot',
      'commands.added': 'Command {cmd} added to the bot',
      'commands.removed': 'Command {cmd} removed from the bot',
      'commands.enabled': 'Enabled',
      'commands.params': 'Options:',
      'commands.required': 'required',
      'commands.optional': 'optional',
      'commands.syncOk': 'Registered in {n} server(s).',
      'commands.syncOffline': 'The bot is not running now. The command is saved and will register as soon as the bot starts.',
      'commands.syncNoGuilds': 'The bot is not in any server yet. The command is saved and will register when you add it to one.',
      'commands.syncMissing': 'Could not register the command in {n} server(s): the bot was added without the commands permission. Use the invite link above.',
      'commands.syncFail': 'Registration failed in {n} server(s).',
      'status.onlineSince': 'Online since',
      'status.uptime': 'Uptime',
      'status.ping': 'Ping',
      'status.guilds': 'Servers',
      'status.tag': 'Bot name',
      'status.commands': 'Enabled commands',
      'status.offline': 'The bot is not running right now',
      'status.agoPrefix': '',
      'state.online': 'Online',
      'state.stopped': 'Stopped',
      'state.starting': 'Starting…',
      'state.error': 'Problem',
      'act.start': 'Start',
      'act.stop': 'Stop',
      'act.restart': 'Restart',
      'act.delete': 'Delete',
      'act.showToken': 'Show token',
      'act.hideToken': 'Hide token',
      'act.copy': 'Copy',
      'toast.started': 'Bot is running',
      'toast.stopped': 'Bot stopped',
      'toast.restarted': 'Bot restarted',
      'toast.deleted': 'Bot deleted',
      'toast.copied': 'Copied',
      'confirm.delete': 'Delete the bot "{name}" from the panel? The bot itself on Discord is not affected.',
      'server.checking': 'Checking…',
      'server.none': 'No bots added',
      'server.count': '{online} of {total} running',
      'server.down': 'Cannot reach the server',
      'devs.title': 'Developers',
      'staff.gateTitle': 'Staff only',
      'staff.gateHint': 'Enter the staff password.',
      'staff.adminTitle': 'Site admin',
      'staff.adminHint': 'Enter the site admin password.',
      'staff.visitsTitle': 'Site visits',
      'staff.visitsHint': 'Enter the site visits password.',
      'staff.open': 'Open',
      'staff.cancel': 'Cancel',
      'staff.adminHeading': 'All bots on the site',
      'staff.adminSub': 'Full control over every added bot.',
      'staff.noBots': 'No bots.',
      'staff.visitsHeading': 'Site visits',
      'staff.visitsTotal': 'Total recorded visits: {n} (showing the latest {m})',
      'staff.refresh': 'Refresh',
      'staff.colNum': '#',
      'staff.colTime': 'Visit time',
      'staff.colIp': 'Address (IP)',
      'staff.colDevice': 'Device',
      'staff.noVisits': 'No visits recorded yet.',
      'staff.lock': 'Lock admin',
      'staff.id': 'ID',
      'staff.token': 'Token',
      'err.generic': 'Something went wrong, try again',
      'err.wrong_password': 'Wrong password',
      'err.not_configured': 'This password has not been set on the server yet.',
      'err.too_many': 'Too many attempts, wait a minute.',
      'err.forbidden': 'Not allowed',
      'about.title': 'About the site',
      'about.html': '<h3>About the site</h3>' +
        '<p>A simple site that lets you run your Discord bots from the browser, with no code and no server to rent. You paste the bot token, and the site starts it and keeps it running 24/7 as long as the server is up.</p>' +
        '<h4>What does the site do?</h4>' +
        '<ul>' +
        '<li>Runs any number of Discord bots and keeps them running even after you close the page.</li>' +
        '<li>Shows each bot status: online, offline or with a problem, how long it has been up, and its ping.</li>' +
        '<li>Lets you add ready-made commands to a bot (like /ban, /kick, /mute) with one click, registered for real on Discord.</li>' +
        '<li>Stores bot tokens encrypted on the server.</li>' +
        '</ul>' +
        '<h4>How to use it, step by step</h4>' +
        '<ol>' +
        '<li>Open <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Discord Developer Portal</a>, create an application, then in the <b>Bot</b> tab press <b>Reset Token</b> and copy the token.</li>' +
        '<li>In "Add a bot" paste the token and press "Add bot". The bot starts and shows up in "My bots".</li>' +
        '<li>Open "Add bot commands", copy the invite link and open it to add the bot to your server (if it is already there, add it again with this link for the commands permission).</li>' +
        '<li>On the same page pick the commands you want and press "Add to bot". They appear in Discord when you type / in the server.</li>' +
        '<li>In "Bot status" you can see ping and uptime, and start, stop or restart the bot.</li>' +
        '</ol>' +
        '<p class="muted small">Note: admin commands only work if the member using them has the permission, and if the bot role is higher than the target member role.</p>'
    }
  };

  let lang = 'ar';
  try { lang = localStorage.getItem('bp_lang') === 'en' ? 'en' : 'ar'; } catch (e) { lang = 'ar'; }

  function t(key, params) {
    const table = DICT[lang] || DICT.ar;
    let text = table[key];
    if (text == null) text = DICT.ar[key];
    if (text == null) return key;
    if (params) Object.keys(params).forEach((k) => { text = text.split('{' + k + '}').join(String(params[k])); });
    return text;
  }

  function apply() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('app.title');
    document.querySelectorAll('[data-i18n]').forEach((node) => { node.textContent = t(node.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach((node) => { node.innerHTML = t(node.dataset.i18nHtml); });
    document.querySelectorAll('[data-lang-switch]').forEach((box) => {
      box.innerHTML = '<button type="button" data-lang="ar" class="' + (lang === 'ar' ? 'active' : '') + '">العربية</button>' +
        '<button type="button" data-lang="en" class="' + (lang === 'en' ? 'active' : '') + '">English</button>';
    });
  }

  function setLang(next) {
    lang = next === 'en' ? 'en' : 'ar';
    try { localStorage.setItem('bp_lang', lang); } catch (e) { /* ignore */ }
    apply();
    document.dispatchEvent(new CustomEvent('langchange'));
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-lang]');
    if (button) setLang(button.dataset.lang);
  });

  window.I18N = { t, apply, setLang, get lang() { return lang; } };
  document.addEventListener('DOMContentLoaded', apply);
})();
