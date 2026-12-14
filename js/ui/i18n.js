/* English and Arabic strings. t('key', {n: 3}) replaces {n}. Missing Arabic keys fall back to English. */
(function (root) {
  'use strict';
  var S = {
    en: {
      'nav.home': 'Home', 'nav.live': 'Live TV', 'nav.movies': 'Movies', 'nav.series': 'Series', 'nav.search': 'Search',
      'nav.mylist': 'My List', 'nav.settings': 'Settings', 'nav.sports': 'Sports', 'nav.kids': 'Kids',
      'topic.sports': 'Sports', 'topic.kids': 'Kids', 'topic.news': 'News', 'topic.music': 'Music', 'topic.docs': 'Documentaries',
      'row.continue': 'Continue Watching', 'row.recentLive': 'Recently Watched Channels', 'row.favorites': 'My Favorites',
      'row.watchlist': 'My Watchlist', 'row.recentMovies': 'Recently Added Movies', 'row.recentSeries': 'Recently Updated Series',
      'row.movies': 'Movies', 'row.series': 'TV Series', 'row.live': 'Live Television', 'row.suggest': 'Suggested for You',
      'row.because': 'Because you watch {g}', 'row.history': 'Watch History', 'row.all': 'All',
      'common.play': 'Play', 'common.resume': 'Resume', 'common.restart': 'Start Over', 'common.addList': 'My List',
      'common.inList': 'In My List', 'common.favorite': 'Favorite', 'common.unfavorite': 'Favorited', 'common.back': 'Back',
      'common.cancel': 'Cancel', 'common.ok': 'OK', 'common.retry': 'Try Again', 'common.remove': 'Remove', 'common.save': 'Save',
      'common.yes': 'Yes', 'common.no': 'No', 'common.on': 'On', 'common.off': 'Off', 'common.loading': 'Loading…',
      'common.markWatched': 'Mark Watched', 'common.markUnwatched': 'Mark Unwatched', 'common.minLeft': '{n} min left',
      'common.items': '{n} titles', 'common.channels': '{n} channels', 'common.sort': 'Sort: {s}',
      'sort.default': 'Provider order', 'sort.title': 'A–Z', 'sort.added': 'Recently added', 'sort.rating': 'Rating', 'sort.year': 'Year',
      'detail.season': 'Season {n}', 'detail.episode': 'Episode {n}', 'detail.epShort': 'S{s} E{e}', 'detail.noEpisodes': 'This series has no episodes from your provider.',
      'detail.unavailable': 'This title is no longer in your playlist.', 'detail.loadingInfo': 'Loading details…',
      'live.categories': 'Categories', 'live.all': 'All Channels', 'live.favorites': 'Favorites', 'live.recent': 'Recent',
      'live.now': 'Now', 'live.next': 'Next', 'live.noGuide': 'No guide information', 'live.guide': 'TV Guide',
      'live.previewOff': 'Press OK to watch', 'live.catchup': 'Catch-up: {n} days', 'live.noChannels': 'No channels in this category.',
      'live.watchFromStart': 'Watch from start', 'live.noFavorites': 'No favorite channels yet. Press the yellow button on a channel to add it.',
      'search.title': 'Search', 'search.hint': 'Type to search channels, movies and series', 'search.none': 'Nothing matches "{q}".',
      'search.space': 'Space', 'search.del': 'Delete', 'search.clear': 'Clear', 'search.lang': 'ع / EN',
      'mylist.empty': 'Your list is empty. Add movies, series and channels with "My List" or the yellow button.',
      'player.live': 'LIVE', 'player.connecting': 'Connecting…', 'player.buffering': 'Buffering…', 'player.reconnecting': 'Reconnecting ({n}/{m})…',
      'player.audio': 'Audio', 'player.subtitles': 'Subtitles', 'player.aspect': 'Picture', 'player.next': 'Next Episode',
      'player.noTracks': 'Not available for this stream', 'player.subsOff': 'Off', 'player.upNext': 'Up next in {n}s',
      'player.playNow': 'Play Now', 'player.channelNotFound': 'No channel {n}', 'player.paused': 'Paused',
      'aspect.contain': 'Fit', 'aspect.cover': 'Zoom', 'aspect.fill': 'Stretch',
      'err.network': 'The stream could not be reached. Check your internet connection or try again later.',
      'err.timeout': 'The stream is taking too long to start. The provider may be busy or offline.',
      'err.unsupported': 'This TV cannot play this stream. It may use a format or codec the TV does not support, or the link may have expired.',
      'err.unavailable': 'This stream is not available.', 'err.init': 'The player could not start.',
      'err.offline': 'You appear to be offline.',
      'src.invalid_url': 'Enter a full link starting with http:// or https://', 'src.invalid_server': 'Enter the server address, for example http://provider.com:8080',
      'src.missing_credentials': 'Enter both the username and the password.', 'src.invalid_epg': 'The guide link must start with http:// or https://',
      'src.auth_failed': 'The provider rejected the username or password.', 'src.account_expired': 'This provider account has expired.',
      'src.account_banned': 'This provider account is disabled.', 'src.account_disabled': 'This provider account is disabled.',
      'src.forbidden': 'The provider refused access (403). Check the link or your subscription.', 'src.not_found': 'The link was not found (404).',
      'src.timeout': 'The provider did not answer in time.', 'src.network': 'Could not connect. Check the address and your internet connection.',
      'src.http': 'The provider returned an error.', 'src.bad_json': 'The server did not answer like an Xtream Codes server.',
      'src.empty_playlist': 'The link worked, but contains no channels.', 'src.too_large': 'The playlist is too large for this TV.',
      'src.bad_url': 'This link is not valid.', 'src.ok': 'Connected', 'src.okChannels': 'Connected: {n} entries found',
      'src.insecure': 'This connection is not encrypted (http). Your provider details travel in plain text.',
      'src.cached': 'Offline: showing the copy saved on {d}', 'src.partial': 'Not offered by this provider: {k}',
      'setup.welcome': 'Welcome to I.tv', 'setup.intro': 'Add your IPTV subscription to get started. I.tv only plays content you are entitled to.',
      'setup.addM3u': 'Add a playlist link (M3U)', 'setup.addXtream': 'Add an Xtream Codes account', 'setup.demo': 'Try demo streams',
      'setup.language': 'Language', 'setup.loading': 'Loading your channels…', 'setup.loadingStep': 'Loading {s}: {k}…',
      'form.titleM3u': 'Playlist link', 'form.titleXtream': 'Xtream Codes account', 'form.name': 'Name (optional)',
      'form.url': 'Playlist URL (.m3u / .m3u8)', 'form.server': 'Server (http://host:port)', 'form.user': 'Username', 'form.pass': 'Password',
      'form.epg': 'TV guide URL (XMLTV, optional)', 'form.liveFormat': 'Live format', 'form.test': 'Test connection', 'form.saveLoad': 'Save and load',
      'form.testing': 'Testing…', 'form.storageNote': 'Saved only on this TV, in the app\'s local storage. It is not encrypted.',
      'set.sources': 'Sources', 'set.playback': 'Playback', 'set.language': 'Language', 'set.categories': 'Categories', 'set.personal': 'Personal data',
      'set.about': 'About', 'set.addSource': 'Add source', 'set.refreshAll': 'Refresh all now', 'set.edit': 'Edit', 'set.refresh': 'Refresh',
      'set.lastRefresh': 'Updated {d}', 'set.never': 'Never updated', 'set.autoNext': 'Play next episode automatically',
      'set.preview': 'Live preview in channel list', 'set.audioLang': 'Preferred audio language', 'set.subLang': 'Preferred subtitles',
      'set.aspect': 'Picture format', 'set.refreshEvery': 'Refresh catalog every', 'set.hours': '{n} hours', 'set.manualOnly': 'Manual only',
      'set.hideAdult': 'Hide adult categories', 'set.clearHistory': 'Clear watch history', 'set.export': 'Show settings backup code',
      'set.import': 'Restore settings from code', 'set.reset': 'Reset I.tv', 'set.resetConfirm': 'Remove all sources, lists and settings from this TV?',
      'set.removeConfirm': 'Remove the source "{n}"?', 'set.historyConfirm': 'Clear your watch history and Continue Watching?',
      'set.hiddenHint': 'Hidden categories disappear from browsing and search.', 'set.hidden': 'Hidden', 'set.visible': 'Shown',
      'set.platform': 'Platform', 'set.version': 'Version', 'set.items': 'Catalog', 'set.guide': 'TV guide', 'set.guideNone': 'No guide loaded',
      'set.guideCount': '{n} channels with guide data', 'set.privacy': 'I.tv has no accounts, no analytics and no cloud. Everything stays on this TV.',
      'set.langAuto': 'Same as TV', 'set.exportHint': 'Preferences and hidden categories only. Sources and passwords are never exported.',
      'set.importPrompt': 'Paste a backup code', 'set.importOk': 'Settings restored', 'set.importBad': 'That code is not a valid I.tv backup.',
      'exit.confirm': 'Exit I.tv?', 'toast.favAdded': 'Added to favorites', 'toast.favRemoved': 'Removed from favorites',
      'toast.listAdded': 'Added to My List', 'toast.listRemoved': 'Removed from My List', 'toast.loaded': '{n} titles loaded',
      'toast.refreshing': 'Refreshing your sources…', 'toast.cwRemoved': 'Removed from Continue Watching',
      'hint.ok': 'OK', 'hint.back': 'Back', 'hint.fav': 'Favorite', 'hint.list': 'My List', 'hint.guide': 'Guide', 'hint.search': 'Search',
      'hint.options': 'Options', 'hint.sort': 'Sort', 'hint.remove': 'Remove', 'hint.hide': 'Hide category',
      'empty.noSource': 'No content yet. Add a source in Settings.', 'empty.row': 'Nothing here yet.',
      'kind.live': 'Channel', 'kind.movie': 'Movie', 'kind.series': 'Series', 'kind.episode': 'Episode'
    },
    ar: {
      'nav.home': 'الرئيسية', 'nav.live': 'البث المباشر', 'nav.movies': 'الأفلام', 'nav.series': 'المسلسلات', 'nav.search': 'بحث',
      'nav.mylist': 'قائمتي', 'nav.settings': 'الإعدادات', 'nav.sports': 'رياضة', 'nav.kids': 'أطفال',
      'topic.sports': 'رياضة', 'topic.kids': 'أطفال', 'topic.news': 'أخبار', 'topic.music': 'موسيقى', 'topic.docs': 'وثائقيات',
      'row.continue': 'متابعة المشاهدة', 'row.recentLive': 'القنوات التي شاهدتها مؤخرًا', 'row.favorites': 'المفضلة',
      'row.watchlist': 'قائمة المشاهدة', 'row.recentMovies': 'أفلام أضيفت مؤخرًا', 'row.recentSeries': 'مسلسلات حُدّثت مؤخرًا',
      'row.movies': 'أفلام', 'row.series': 'مسلسلات', 'row.live': 'قنوات مباشرة', 'row.suggest': 'مقترحات لك',
      'row.because': 'لأنك تشاهد {g}', 'row.history': 'سجل المشاهدة', 'row.all': 'الكل',
      'common.play': 'تشغيل', 'common.resume': 'استئناف', 'common.restart': 'من البداية', 'common.addList': 'قائمتي',
      'common.inList': 'في قائمتي', 'common.favorite': 'مفضلة', 'common.unfavorite': 'في المفضلة', 'common.back': 'رجوع',
      'common.cancel': 'إلغاء', 'common.ok': 'موافق', 'common.retry': 'إعادة المحاولة', 'common.remove': 'إزالة', 'common.save': 'حفظ',
      'common.yes': 'نعم', 'common.no': 'لا', 'common.on': 'تشغيل', 'common.off': 'إيقاف', 'common.loading': 'جارٍ التحميل…',
      'common.markWatched': 'تمت المشاهدة', 'common.markUnwatched': 'لم تتم المشاهدة', 'common.minLeft': 'متبقٍ {n} دقيقة',
      'common.items': '{n} عنوان', 'common.channels': '{n} قناة', 'common.sort': 'الترتيب: {s}',
      'sort.default': 'ترتيب المزوّد', 'sort.title': 'أبجدي', 'sort.added': 'الأحدث إضافة', 'sort.rating': 'التقييم', 'sort.year': 'السنة',
      'detail.season': 'الموسم {n}', 'detail.episode': 'الحلقة {n}', 'detail.epShort': 'م{s} ح{e}', 'detail.noEpisodes': 'لا توجد حلقات لهذا المسلسل لدى المزوّد.',
      'detail.unavailable': 'هذا العنوان لم يعد موجودًا في قائمتك.', 'detail.loadingInfo': 'جارٍ تحميل التفاصيل…',
      'live.categories': 'الفئات', 'live.all': 'كل القنوات', 'live.favorites': 'المفضلة', 'live.recent': 'الأخيرة',
      'live.now': 'الآن', 'live.next': 'التالي', 'live.noGuide': 'لا يتوفر دليل برامج', 'live.guide': 'دليل البرامج',
      'live.previewOff': 'اضغط موافق للمشاهدة', 'live.catchup': 'إعادة المشاهدة: {n} أيام', 'live.noChannels': 'لا توجد قنوات في هذه الفئة.',
      'live.watchFromStart': 'شاهد من البداية', 'live.noFavorites': 'لا توجد قنوات مفضلة بعد. اضغط الزر الأصفر على قناة لإضافتها.',
      'search.title': 'بحث', 'search.hint': 'اكتب للبحث في القنوات والأفلام والمسلسلات', 'search.none': 'لا توجد نتائج لـ "{q}".',
      'search.space': 'مسافة', 'search.del': 'حذف', 'search.clear': 'مسح', 'search.lang': 'ع / EN',
      'mylist.empty': 'قائمتك فارغة. أضف أفلامًا ومسلسلات وقنوات عبر "قائمتي" أو الزر الأصفر.',
      'player.live': 'مباشر', 'player.connecting': 'جارٍ الاتصال…', 'player.buffering': 'جارٍ التحميل…', 'player.reconnecting': 'إعادة الاتصال ({n}/{m})…',
      'player.audio': 'الصوت', 'player.subtitles': 'الترجمة', 'player.aspect': 'الصورة', 'player.next': 'الحلقة التالية',
      'player.noTracks': 'غير متاح لهذا البث', 'player.subsOff': 'إيقاف', 'player.upNext': 'التالي خلال {n} ث',
      'player.playNow': 'شغّل الآن', 'player.channelNotFound': 'لا توجد قناة رقم {n}', 'player.paused': 'متوقف مؤقتًا',
      'aspect.contain': 'ملاءمة', 'aspect.cover': 'تكبير', 'aspect.fill': 'تمديد',
      'err.network': 'تعذّر الوصول إلى البث. تحقق من اتصال الإنترنت أو حاول لاحقًا.',
      'err.timeout': 'يستغرق بدء البث وقتًا طويلًا. قد يكون المزوّد مشغولًا أو متوقفًا.',
      'err.unsupported': 'لا يستطيع هذا التلفاز تشغيل هذا البث. قد يستخدم صيغة أو ترميزًا غير مدعوم، أو قد يكون الرابط منتهي الصلاحية.',
      'err.unavailable': 'هذا البث غير متاح.', 'err.init': 'تعذّر تشغيل المشغّل.', 'err.offline': 'يبدو أنك غير متصل بالإنترنت.',
      'src.invalid_url': 'أدخل رابطًا كاملًا يبدأ بـ http:// أو https://', 'src.invalid_server': 'أدخل عنوان الخادم، مثل http://provider.com:8080',
      'src.missing_credentials': 'أدخل اسم المستخدم وكلمة المرور.', 'src.invalid_epg': 'يجب أن يبدأ رابط الدليل بـ http:// أو https://',
      'src.auth_failed': 'رفض المزوّد اسم المستخدم أو كلمة المرور.', 'src.account_expired': 'انتهت صلاحية حساب المزوّد.',
      'src.account_banned': 'حساب المزوّد معطّل.', 'src.account_disabled': 'حساب المزوّد معطّل.',
      'src.forbidden': 'رفض المزوّد الوصول (403). تحقق من الرابط أو الاشتراك.', 'src.not_found': 'الرابط غير موجود (404).',
      'src.timeout': 'لم يستجب المزوّد في الوقت المحدد.', 'src.network': 'تعذّر الاتصال. تحقق من العنوان واتصال الإنترنت.',
      'src.http': 'أعاد المزوّد خطأ.', 'src.bad_json': 'الخادم لا يستجيب كخادم Xtream Codes.',
      'src.empty_playlist': 'الرابط يعمل لكنه لا يحتوي على قنوات.', 'src.too_large': 'القائمة كبيرة جدًا على هذا التلفاز.',
      'src.bad_url': 'هذا الرابط غير صالح.', 'src.ok': 'تم الاتصال', 'src.okChannels': 'تم الاتصال: {n} عنصر',
      'src.insecure': 'هذا الاتصال غير مشفّر (http). تنتقل بيانات المزوّد كنص واضح.',
      'src.cached': 'غير متصل: تُعرض النسخة المحفوظة في {d}', 'src.partial': 'غير متوفر لدى هذا المزوّد: {k}',
      'setup.welcome': 'أهلًا بك في I.tv', 'setup.intro': 'أضف اشتراك IPTV للبدء. يشغّل I.tv المحتوى المصرّح لك بمشاهدته فقط.',
      'setup.addM3u': 'إضافة رابط قائمة (M3U)', 'setup.addXtream': 'إضافة حساب Xtream Codes', 'setup.demo': 'تجربة بث تجريبي',
      'setup.language': 'اللغة', 'setup.loading': 'جارٍ تحميل قنواتك…', 'setup.loadingStep': 'تحميل {s}: {k}…',
      'form.titleM3u': 'رابط القائمة', 'form.titleXtream': 'حساب Xtream Codes', 'form.name': 'الاسم (اختياري)',
      'form.url': 'رابط القائمة (.m3u / .m3u8)', 'form.server': 'الخادم (http://host:port)', 'form.user': 'اسم المستخدم', 'form.pass': 'كلمة المرور',
      'form.epg': 'رابط دليل البرامج (XMLTV، اختياري)', 'form.liveFormat': 'صيغة البث المباشر', 'form.test': 'اختبار الاتصال', 'form.saveLoad': 'حفظ وتحميل',
      'form.testing': 'جارٍ الاختبار…', 'form.storageNote': 'تُحفظ على هذا التلفاز فقط في التخزين المحلي للتطبيق، وهي غير مشفّرة.',
      'set.sources': 'المصادر', 'set.playback': 'التشغيل', 'set.language': 'اللغة', 'set.categories': 'الفئات', 'set.personal': 'البيانات الشخصية',
      'set.about': 'حول', 'set.addSource': 'إضافة مصدر', 'set.refreshAll': 'تحديث الكل الآن', 'set.edit': 'تعديل', 'set.refresh': 'تحديث',
      'set.lastRefresh': 'آخر تحديث {d}', 'set.never': 'لم يُحدّث بعد', 'set.autoNext': 'تشغيل الحلقة التالية تلقائيًا',
      'set.preview': 'معاينة مباشرة في قائمة القنوات', 'set.audioLang': 'لغة الصوت المفضلة', 'set.subLang': 'الترجمة المفضلة',
      'set.aspect': 'شكل الصورة', 'set.refreshEvery': 'تحديث المحتوى كل', 'set.hours': '{n} ساعة', 'set.manualOnly': 'يدويًا فقط',
      'set.hideAdult': 'إخفاء فئات البالغين', 'set.clearHistory': 'مسح سجل المشاهدة', 'set.export': 'عرض رمز النسخ الاحتياطي',
      'set.import': 'استعادة الإعدادات من رمز', 'set.reset': 'إعادة ضبط I.tv', 'set.resetConfirm': 'حذف كل المصادر والقوائم والإعدادات من هذا التلفاز؟',
      'set.removeConfirm': 'حذف المصدر "{n}"؟', 'set.historyConfirm': 'مسح سجل المشاهدة ومتابعة المشاهدة؟',
      'set.hiddenHint': 'الفئات المخفية لا تظهر في التصفح والبحث.', 'set.hidden': 'مخفية', 'set.visible': 'ظاهرة',
      'set.platform': 'المنصة', 'set.version': 'الإصدار', 'set.items': 'المحتوى', 'set.guide': 'دليل البرامج', 'set.guideNone': 'لا يوجد دليل',
      'set.guideCount': '{n} قناة لها دليل', 'set.privacy': 'لا حسابات ولا تحليلات ولا سحابة. كل شيء يبقى على هذا التلفاز.',
      'set.langAuto': 'مثل التلفاز', 'set.exportHint': 'التفضيلات والفئات المخفية فقط. لا تُصدَّر المصادر أو كلمات المرور أبدًا.',
      'set.importPrompt': 'الصق رمز النسخة الاحتياطية', 'set.importOk': 'تمت استعادة الإعدادات', 'set.importBad': 'هذا الرمز ليس نسخة احتياطية صالحة.',
      'exit.confirm': 'الخروج من I.tv؟', 'toast.favAdded': 'أضيفت إلى المفضلة', 'toast.favRemoved': 'أزيلت من المفضلة',
      'toast.listAdded': 'أضيف إلى قائمتي', 'toast.listRemoved': 'أزيل من قائمتي', 'toast.loaded': 'تم تحميل {n} عنوان',
      'toast.refreshing': 'جارٍ تحديث المصادر…', 'toast.cwRemoved': 'أزيل من متابعة المشاهدة',
      'hint.ok': 'موافق', 'hint.back': 'رجوع', 'hint.fav': 'مفضلة', 'hint.list': 'قائمتي', 'hint.guide': 'الدليل', 'hint.search': 'بحث',
      'hint.options': 'خيارات', 'hint.sort': 'ترتيب', 'hint.remove': 'إزالة', 'hint.hide': 'إخفاء الفئة',
      'empty.noSource': 'لا يوجد محتوى بعد. أضف مصدرًا من الإعدادات.', 'empty.row': 'لا شيء هنا بعد.',
      'kind.live': 'قناة', 'kind.movie': 'فيلم', 'kind.series': 'مسلسل', 'kind.episode': 'حلقة'
    }
  };

  var lang = 'en';
  function t(key, vars) {
    var s = (S[lang] && S[lang][key]) || S.en[key] || key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars.hasOwnProperty(k) ? vars[k] : m; });
    return s;
  }
  function setLang(l) {
    lang = S[l] ? l : 'en';
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    }
    return lang;
  }
  function detect() {
    var n = (root.navigator && (root.navigator.language || root.navigator.userLanguage)) || 'en';
    return /^ar/i.test(n) ? 'ar' : 'en';
  }
  function rtl() { return lang === 'ar'; }
  function current() { return lang; }

  var api = { t: t, setLang: setLang, detect: detect, rtl: rtl, current: current, strings: S };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.i18n = api; }
})(this);
