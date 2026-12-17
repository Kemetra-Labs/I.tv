/*
 * My teams & programmes (lane I1, "personal daily guide"), pure and Node-testable. Extends the existing guide
 * (js/core/xmltv.js, js/core/epgmap.js, js/core/sports.js); it adds no data source, no schedule and no network.
 *
 * What it does: the viewer types a few names (a team, a league, a programme). Each name is matched ONLY against
 * the titles (and descriptions) of programmes that are really in the loaded guide, on channels the caller says
 * can be played now, for one local calendar day (today or tomorrow). The result is a list of rows (now / next /
 * later, or tomorrow), one row per programme time and title however many duplicate channels or sources carry it.
 *
 * Matching rules (conservative, every one pinned by test/sports-guide.test.js):
 *  - Text is folded by the app's own normaliser (U.normalize: case, Latin accents, Arabic diacritics and letter
 *    variants) and, in Arabic, the leading article "al-" (and "wal-") is dropped from each word. A name matches
 *    only as WHOLE words, in order ("ali" is not inside "Alien"; the Arabic article never makes a prefix match).
 *  - Confidence: exact (your own text, whole words, in the title), alias (a different spelling of a curated name
 *    in the bounded table below, in the title), unknown (anything less sure). Unknown matches are listed apart
 *    ("not sure") and are never reminded, played or counted until the viewer confirms them.
 *  - Always unknown: a typed name of 3 characters or fewer that is not in the curated table ("Man", "Ali"), a name
 *    made only of general words ("news", "league"), a bare name that belongs to several clubs ("Al Ahly" / "Al Ahli",
 *    "Al Hilal", "United", "City", "Milan"), a match found only in the description, a curated club whose programme is
 *    not classified as that club's sport (an unnamed sport on a sports channel is not enough: "Chelsea Flower Show"),
 *    a curated one-word club name next to a word that names another club ("Barcelona SC", "Barcelona Ecuador", Arabic
 *    bare "Milan" in "Inter Milan"), or a competition whose title carries another country / confederation
 *    ("Russian Premier League" is not "Premier League"). The channel's own language or country is NOT used: Arabic
 *    channels carry foreign leagues.
 *  - Bounded work: each name keeps at most NAME_ROWS distinct programme rows, the build keeps at most HITS_MAX rows (the
 *    earliest ones; sure rows and unsure rows have their own share), no per-programme text is stored on the guide, and a
 *    build with no names, an unset clock or no guide reads nothing.
 *  - Corrections are the viewer's: "not this" hides a match, "yes, this" confirms an unknown one. Both are stored
 *    as short hashes of (name, programme title), bounded.
 *  - Nothing is invented: no fixtures, no scores, no team data beyond the spelling table. A guide that has ended
 *    or was never loaded is said so; no future availability is promised.
 *
 * Stored per profile (Library key 'sgteams'): {v: 1, e: [{n: name}], x: [hash], c: [hash]}. Names are what the viewer
 * typed (display text); everything else is derived on load. Cleaned on every load (hostile / wrong types dropped,
 * bounds enforced). ES5 only.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var SP = isNode ? require('./sports.js') : root.ITV.sports;

  var MAX_ENTRIES = 20, NAME_MAX = 40, X_MAX = 60, C_MAX = 40, ROWS_MAX = 60, MAYBE_MAX = 12, DESC_MAX = 400, CH_MAX = 4, MIN_CLOCK = 1577836800000;
  var ADULT = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i; // the app's adult-name rule (app.hidden)

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  // A short single-line display string: control and bidi-control characters become spaces, runs collapse, cut at max.
  function sane(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function hex8(v) { return typeof v === 'string' && /^[0-9a-f]{8}$/.test(v); }

  /* ---------------- text folding ---------------- */
  var ARABIC = /[\u0600-\u06ff]/;
  // Normalised text with the Arabic article dropped from each word ("al-" and "wal-", only when a real word is left).
  function canon(s) {
    var n = U.normalize(s);
    if (!n || !ARABIC.test(n)) return n;
    var w = n.split(' '), out = [], x;
    for (var i = 0; i < w.length; i++) {
      x = w[i];
      if (x.length >= 6 && x.indexOf('\u0648\u0627\u0644') === 0) x = x.slice(3);
      else if (x.length >= 4 && x.indexOf('\u0627\u0644') === 0) x = x.slice(2);
      out.push(x);
    }
    return out.join(' ');
  }
  function words(canonical) { return canonical ? canonical.split(' ') : []; }
  function hasPhrase(hay, phrase) { return !!phrase && hay.indexOf(' ' + phrase + ' ') >= 0; }

  /* ---------------- the bounded name table ----------------
   * Curated spellings of unambiguous teams and competitions, EN and AR. NOT a data feed: it lets "Man Utd" and
   * "مانشستر يونايتد" find each other and lets a name carry a sport. Bare names that belong to several clubs are
   * deliberately absent (see AMBIGUOUS). sport: the sports.js id the programme must be shown as; comp: a
   * competition (a title naming another country / confederation does not count). */
  var GROUPS = [
    { id: 'arsenal', sport: 'football', names: ['arsenal', 'arsenal fc', 'ارسنال', 'آرسنال'] },
    { id: 'chelsea', sport: 'football', names: ['chelsea', 'chelsea fc', 'تشيلسي', 'تشلسي'] },
    { id: 'liverpool', sport: 'football', names: ['liverpool', 'liverpool fc', 'ليفربول'] },
    { id: 'mancity', sport: 'football', names: ['manchester city', 'man city', 'مانشستر سيتي', 'مان سيتي'] },
    { id: 'manutd', sport: 'football', names: ['manchester united', 'man united', 'man utd', 'مانشستر يونايتد', 'مان يونايتد'] },
    { id: 'tottenham', sport: 'football', names: ['tottenham', 'tottenham hotspur', 'spurs', 'توتنهام'] },
    { id: 'realmadrid', sport: 'football', names: ['real madrid', 'ريال مدريد'] },
    { id: 'barcelona', sport: 'football', names: ['fc barcelona', 'barcelona', 'barca', 'برشلونة'] },
    { id: 'atletico', sport: 'football', names: ['atletico madrid', 'اتلتيكو مدريد'] },
    { id: 'bayern', sport: 'football', names: ['bayern munich', 'bayern', 'fc bayern', 'بايرن ميونخ', 'بايرن ميونيخ', 'بايرن'] },
    { id: 'dortmund', sport: 'football', names: ['borussia dortmund', 'dortmund', 'بوروسيا دورتموند', 'دورتموند'] },
    { id: 'juventus', sport: 'football', names: ['juventus', 'juve', 'يوفنتوس'] },
    { id: 'acmilan', sport: 'football', veto: ['inter', 'internazionale', 'انتر', 'إنتر'], names: ['ac milan', 'ميلان', 'ايه سي ميلان'] },
    { id: 'intermilan', sport: 'football', names: ['inter milan', 'internazionale', 'انتر ميلان'] },
    { id: 'psg', sport: 'football', names: ['paris saint germain', 'paris saint-germain', 'psg', 'باريس سان جيرمان'] },
    { id: 'zamalek', sport: 'football', names: ['zamalek', 'zamalek sc', 'الزمالك'] },
    { id: 'ahly-eg', sport: 'football', names: ['al ahly egypt', 'ahly egypt', 'al ahly cairo', 'الاهلي المصري', 'نادي الاهلي المصري'] },
    { id: 'hilal-sa', sport: 'football', names: ['al hilal saudi', 'al hilal riyadh', 'الهلال السعودي'] },
    { id: 'nassr-sa', sport: 'football', names: ['al nassr saudi', 'al nassr riyadh', 'النصر السعودي'] },
    { id: 'premier', sport: 'football', comp: true, names: ['premier league', 'english premier league', 'epl', 'barclays premier league', 'الدوري الانجليزي', 'الدوري الانجليزي الممتاز', 'الدوري الممتاز الانجليزي', 'البريميرليغ'] },
    { id: 'laliga', sport: 'football', comp: true, names: ['la liga', 'laliga', 'spanish la liga', 'الدوري الاسباني', 'لاليغا'] },
    { id: 'seriea', sport: 'football', comp: true, names: ['serie a', 'italian serie a', 'الدوري الايطالي'] },
    { id: 'bundesliga', sport: 'football', comp: true, names: ['bundesliga', 'german bundesliga', 'الدوري الالماني', 'بوندسليغا'] },
    { id: 'ligue1', sport: 'football', comp: true, names: ['ligue 1', 'ligue1', 'french ligue 1', 'الدوري الفرنسي'] },
    { id: 'ucl', sport: 'football', comp: true, names: ['champions league', 'uefa champions league', 'ucl', 'دوري ابطال اوروبا', 'دوري الابطال الاوروبي'] },
    { id: 'uel', sport: 'football', comp: true, names: ['europa league', 'uefa europa league', 'الدوري الاوروبي'] },
    { id: 'worldcup', sport: 'football', comp: true, names: ['world cup', 'fifa world cup', 'كاس العالم'] },
    { id: 'nba', sport: 'basketball', comp: true, names: ['nba', 'nba finals', 'ان بي ايه'] },
    { id: 'nfl', sport: 'usfootball', comp: true, names: ['nfl', 'super bowl'] },
    { id: 'f1', sport: 'motorsport', comp: true, names: ['formula 1', 'formula one', 'f1', 'فورمولا 1', 'فورمولا واحد'] },
    { id: 'wimbledon', sport: 'tennis', comp: true, names: ['wimbledon', 'ويمبلدون'] },
    { id: 'ufc', sport: 'fight', comp: true, names: ['ufc'] }
  ];
  var BY_NAME = Object.create(null), TOKENS_OF = Object.create(null);
  (function prepare() {
    for (var i = 0; i < GROUPS.length; i++) {
      var g = GROUPS[i], canons = [], toks = Object.create(null);
      for (var j = 0; j < g.names.length; j++) {
        var c = canon(g.names[j]);
        if (!c || canons.indexOf(c) >= 0) continue;
        canons.push(c); BY_NAME[c] = g;
        var ws = words(c);
        for (var k = 0; k < ws.length; k++) toks[ws[k]] = 1;
      }
      g.canons = canons; TOKENS_OF[g.id] = toks;
      g.vetoSet = Object.create(null);
      for (j = 0; g.veto && j < g.veto.length; j++) { var vc = canon(g.veto[j]); if (vc) g.vetoSet[vc] = 1; }
    }
  })();

  // Words that are not a name on their own. A name made only of them is "general".
  function wordSet(text) {
    var m = Object.create(null), w = text.split(' ');
    for (var i = 0; i < w.length; i++) { var c = canon(w[i]); if (c) m[c] = 1; }
    return m;
  }
  var GENERIC = wordSet('news sport sports live match game games show shows today tonight tomorrow movie movies film films final finals league cup football soccer basketball tennis ' +
   'the and vs v highlights goals report daily world premier super series season episode channel tv club team national championship tournament ' +
   '\u0627\u062e\u0628\u0627\u0631 \u0631\u064a\u0627\u0636\u0647 \u0645\u0628\u0627\u0634\u0631 \u0645\u0628\u0627\u0631\u0627\u0647 \u0643\u0631\u0647 \u0627\u0644\u0642\u062f\u0645 \u0627\u0644\u064a\u0648\u0645 \u0645\u0633\u0627\u0621 \u062f\u0648\u0631\u064a \u0643\u0627\u0633 \u0641\u064a\u0644\u0645 \u0645\u0633\u0644\u0633\u0644 \u0628\u0631\u0646\u0627\u0645\u062c \u0646\u0647\u0627\u0626\u064a \u0628\u0637\u0648\u0644\u0647 \u0642\u0646\u0627\u0647 \u0646\u0627\u062f\u064a \u0641\u0631\u064a\u0642');
  // Particles dropped before judging whether a bare name belongs to several clubs.
  var PARTICLE = { al: 1, el: 1, fc: 1, sc: 1, cf: 1, ac: 1, club: 1, nadi: 1, '\u0646\u0627\u062f\u064a': 1 };
  // Bare names shared by several clubs in several countries (or common words): never matched for sure.
  var AMBIGUOUS = wordSet('ahly ahli hilal nasr nassr ittihad itthad ittehad wahda wehda shabab wasl jazira united city real inter milan sporting athletic olympic racing dynamo union rovers wanderers town rangers national central ' +
   '\u0627\u0647\u0644\u064a \u0647\u0644\u0627\u0644 \u0646\u0635\u0631 \u0627\u062a\u062d\u0627\u062f \u0648\u062d\u062f\u0647 \u0634\u0628\u0627\u0628 \u0648\u0635\u0644 \u062c\u0632\u064a\u0631\u0647 \u0648\u0637\u0646\u064a');
  // Words that put a competition in another country or confederation: "Russian Premier League" is not "Premier League".
  var QUALIFIER = wordSet('russian ukrainian scottish welsh irish spanish italian german french dutch belgian turkish greek portuguese saudi egyptian emirati qatari kuwaiti jordanian moroccan algerian tunisian libyan sudanese iraqi syrian ' +
   'brazilian argentine mexican chinese japanese korean indian australian american english african asian arab arabian gulf caf afc concacaf conmebol ofc austrian swiss czech polish romanian bulgarian serbian croatian israeli ' +
   '\u0631\u0648\u0633\u064a \u0627\u0648\u0643\u0631\u0627\u0646\u064a \u0627\u0633\u0643\u062a\u0644\u0646\u062f\u064a \u062a\u0631\u0643\u064a \u064a\u0648\u0646\u0627\u0646\u064a \u0633\u0639\u0648\u062f\u064a \u0645\u0635\u0631\u064a \u0627\u0645\u0627\u0631\u0627\u062a\u064a \u0642\u0637\u0631\u064a \u0643\u0648\u064a\u062a\u064a \u0627\u0631\u062f\u0646\u064a \u0645\u063a\u0631\u0628\u064a \u062c\u0632\u0627\u0626\u0631\u064a \u062a\u0648\u0646\u0633\u064a \u0644\u064a\u0628\u064a \u0633\u0648\u062f\u0627\u0646\u064a \u0639\u0631\u0627\u0642\u064a \u0633\u0648\u0631\u064a ' +
   '\u0628\u0631\u0627\u0632\u064a\u0644\u064a \u0627\u0631\u062c\u0646\u062a\u064a\u0646\u064a \u0645\u0643\u0633\u064a\u0643\u064a \u0635\u064a\u0646\u064a \u064a\u0627\u0628\u0627\u0646\u064a \u0647\u0646\u062f\u064a \u0627\u0645\u0631\u064a\u0643\u064a \u0627\u0641\u0631\u064a\u0642\u064a \u0627\u0633\u064a\u0648\u064a \u0639\u0631\u0628\u064a \u062e\u0644\u064a\u062c\u064a \u0627\u0641\u0631\u064a\u0642\u064a\u0627 \u0627\u0633\u064a\u0627');
  // Words that, next to a curated ONE-WORD club name ("Barcelona", "Arsenal"), say it is another club of that name
  // ("Barcelona SC" of Ecuador, "Arsenal de Sarandi", "Sporting"...). A group's own words never count against it.
  var NEIGHBOUR = wordSet('sc ec cd ca ssc sporting sportivo deportivo ecuador ecuadorian guayaquil peru peruvian venezuela venezuelan colombia colombian uruguay uruguayan montevideo bolivia chilean ' +
   'tula sarandi argentina \u0627\u0643\u0648\u0627\u062f\u0648\u0631 \u0627\u0643\u0648\u0627\u062f\u0648\u0631\u064a \u0633\u0628\u0648\u0631\u062a\u0646\u062c \u0633\u0628\u0648\u0631\u062a\u064a\u0646\u063a');
  // A name that is a competition (the qualifier rule applies to it).
  var COMP_WORD = wordSet('league liga serie bundesliga ligue cup championship division \u062f\u0648\u0631\u064a \u0643\u0627\u0633 \u0628\u0637\u0648\u0644\u0647');

  /* ---------------- one name, classified ---------------- */
  // {phrase, group, weak}; weak: '' | 'short' | 'generic' | 'ambiguous'. null when nothing is left after folding.
  function classify(name) {
    var phrase = canon(sane(name, NAME_MAX));
    if (!phrase) return null;
    var g = own(BY_NAME, phrase) ? BY_NAME[phrase] : null, ws = words(phrase), weak = '', i;
    if (!g) {
      var flat = phrase.replace(/ /g, '');
      if (flat.length <= 3 || /^[0-9]+$/.test(flat)) weak = 'short';
      else {
        var core = [], all = true;
        for (i = 0; i < ws.length; i++) if (!own(PARTICLE, ws[i])) core.push(ws[i]);
        if (!core.length) core = ws;
        for (i = 0; i < core.length; i++) if (!own(GENERIC, core[i])) all = false;
        if (all) weak = 'generic';
        else if (core.length === 1 && own(AMBIGUOUS, core[0])) weak = 'ambiguous';
      }
    }
    var comp = !!(g && g.comp);
    for (i = 0; i < ws.length && !comp; i++) if (own(COMP_WORD, ws[i])) comp = true;
    return { phrase: phrase, group: g, weak: weak, comp: comp };
  }

  /* ---------------- stored preferences ---------------- */
  function empty() { return { v: 1, e: [], x: [], c: [] }; }
  function hashList(v, max, skip) {
    var out = [], seen = Object.create(null);
    if (!isArr(v)) return out;
    for (var i = 0; i < v.length; i++) {
      var h = v[i];
      if (!hex8(h) || seen[h] || (skip && skip[h])) continue;
      seen[h] = 1; out.push(h);
    }
    return out.slice(Math.max(0, out.length - max)); // the newest are kept
  }
  // Saved data is read back as it is: anything malformed is dropped and the bounds are enforced.
  function clean(d) {
    var out = empty();
    if (!isObj(d)) return out;
    var list = isArr(d.e) ? d.e : [], seen = Object.create(null), i;
    for (i = 0; i < list.length && out.e.length < MAX_ENTRIES; i++) {
      var raw = list[i], n = typeof raw === 'string' ? raw : isObj(raw) && typeof raw.n === 'string' ? raw.n : '';
      n = sane(n, NAME_MAX);
      var c = n ? classify(n) : null;
      if (!c || seen[c.phrase]) continue;
      seen[c.phrase] = 1; out.e.push({ n: n });
    }
    out.x = hashList(d.x, X_MAX);
    var skip = Object.create(null);
    for (i = 0; i < out.x.length; i++) skip[out.x[i]] = 1; // a hidden match is not also confirmed
    out.c = hashList(d.c, C_MAX, skip);
    return out;
  }
  function count(d) { return d && isArr(d.e) ? d.e.length : 0; }
  // add(data, name) -> {ok, reason: 'empty' | 'dup' | 'full', entry, weak}
  function add(d, name) {
    var n = sane(name, NAME_MAX), c = n ? classify(n) : null, i;
    if (!c) return { ok: false, reason: 'empty' };
    for (i = 0; i < d.e.length; i++) { var o = classify(d.e[i].n); if (o && o.phrase === c.phrase) return { ok: false, reason: 'dup' }; }
    if (d.e.length >= MAX_ENTRIES) return { ok: false, reason: 'full' };
    d.e.push({ n: n });
    return { ok: true, entry: d.e[d.e.length - 1], weak: c.weak };
  }
  function remove(d, i) {
    if (!(i >= 0 && i < d.e.length)) return null;
    return d.e.splice(i, 1)[0];
  }
  function pushKey(list, key, max) {
    var at = list.indexOf(key);
    if (at >= 0) list.splice(at, 1);
    list.push(key);
    while (list.length > max) list.shift();
  }
  // The viewer says a match is not what they follow (hidden) or that an unsure one is (confirmed). The latest wins.
  function dismiss(d, key) {
    if (!hex8(key)) return false;
    var at = d.c.indexOf(key);
    if (at >= 0) d.c.splice(at, 1);
    pushKey(d.x, key, X_MAX);
    return true;
  }
  function confirm(d, key) {
    if (!hex8(key)) return false;
    var at = d.x.indexOf(key);
    if (at >= 0) d.x.splice(at, 1);
    pushKey(d.c, key, C_MAX);
    return true;
  }
  function resetCorrections(d) { var n = d.x.length + d.c.length; d.x = []; d.c = []; return n; }
  function reset(d) { var n = d.e.length + d.x.length + d.c.length; d.e = []; d.x = []; d.c = []; return n; }
  // The names with what each one is: [{n, phrase, weak, known}].
  function entries(d) {
    var out = [], list = d && isArr(d.e) ? d.e : [];
    for (var i = 0; i < list.length && out.length < MAX_ENTRIES; i++) {
      var c = classify(list[i] && list[i].n);
      if (c) out.push({ n: sane(list[i].n, NAME_MAX), phrase: c.phrase, group: c.group, weak: c.weak, comp: c.comp, known: !!c.group });
    }
    return out;
  }

  /* ---------------- matching one programme ---------------- */
  // Folded title (and, on demand, description) of one programme. Nothing is kept on the programme: the guide holds
  // thousands of them for as long as the app runs, and the folded text is only needed while one is being matched.
  function folded(p) {
    var ct = canon(typeof p.title === 'string' ? p.title : '');
    return { t: ' ' + ct + ' ', title: ct, p: p, d: null };
  }
  function descOf(f) {
    if (f.d === null) {
      var d = typeof f.p.desc === 'string' ? f.p.desc.slice(0, DESC_MAX) : '', cd = d ? canon(d) : '';
      f.d = cd ? ' ' + cd + ' ' : '';
    }
    return f.d;
  }
  function correctionKey(entry, titleCanon) { return U.hash(entry.phrase + '|' + titleCanon); }
  function anyName(hay, g) { for (var i = 0; i < g.canons.length; i++) if (hasPhrase(hay, g.canons[i])) return g.canons[i]; return ''; }
  /*
   * A curated ONE-WORD club name ("barcelona", Arabic "milan") next to a word that names another club of that name
   * ("Barcelona SC", "Barcelona Ecuador", "Inter Milan"). Its own words never count; a competition is not a club.
   */
  function clash(f, g, found) {
    if (!g || g.comp || words(found).length !== 1) return false;
    var ws = words(f.title), mine = TOKENS_OF[g.id];
    for (var i = 0; i < ws.length; i++) {
      if (own(mine, ws[i])) continue;
      if (own(NEIGHBOUR, ws[i]) || own(g.vetoSet, ws[i])) return true;
    }
    return false;
  }
  // The first curated spelling of the group found in the title that is not a clash ({name: '', clash: true} when only clashes were found).
  function aliasIn(f, g) {
    var out = { name: '', clash: false };
    for (var i = 0; i < g.canons.length; i++) {
      if (!hasPhrase(f.t, g.canons[i])) continue;
      if (clash(f, g, g.canons[i])) { out.clash = true; continue; }
      out.name = g.canons[i]; return out;
    }
    return out;
  }
  function otherCountry(f, entry) {
    var ws = words(f.title), allowed = entry.group ? TOKENS_OF[entry.group.id] : null, mine = words(entry.phrase), i;
    for (i = 0; i < ws.length; i++) {
      if (!own(QUALIFIER, ws[i])) continue;
      if (allowed && own(allowed, ws[i])) continue;
      if (mine.indexOf(ws[i]) >= 0) continue;
      return true;
    }
    return false;
  }
  /*
   * -> null (no match) or {level: 'exact' | 'alias' | 'unknown', why}. why is '' except for unknown: ambiguous / short /
   * generic (the name), desc (named only in the description), sport / nosport (the programme is not shown as the name's
   * sport; for a curated CLUB only a programme classified as its sport counts, an unnamed sport on a sports channel does
   * not), country (the title names another country or confederation). f: the programme's folded text, when the caller
   * already has it.
   */
  function matchOne(entry, p, onSportsChannel, f) {
    f = f || folded(p);
    var g = entry.group, level = '', clashed = false;
    if (hasPhrase(f.t, entry.phrase)) {
      if (clash(f, g, entry.phrase)) clashed = true; else level = 'exact';
    }
    if (!level && g) {
      var a = aliasIn(f, g);
      if (a.name) level = 'alias'; else if (a.clash) clashed = true;
    }
    if (!level) {
      if (clashed) return { level: 'unknown', why: 'ambiguous' };
      var d = descOf(f);
      if (d && (hasPhrase(d, entry.phrase) || (g && anyName(d, g)))) return { level: 'unknown', why: entry.weak || 'desc' };
      return null;
    }
    if (entry.weak) return { level: 'unknown', why: entry.weak };
    if (g) {
      var s = SP.classify(p, onSportsChannel);
      if (g.comp ? (s !== g.sport && s !== 'other') : s !== g.sport) return { level: 'unknown', why: s && s !== 'other' ? 'sport' : 'nosport' };
    }
    if (entry.comp && otherCountry(f, entry)) return { level: 'unknown', why: 'country' };
    return { level: level, why: '' };
  }

  /* ---------------- the local day ---------------- */
  // Local calendar day boundaries from y / m / d (a day is 23 or 25 hours long where the clock changes).
  function dayBounds(now, day) {
    var d = new Date(now), y = d.getFullYear(), m = d.getMonth(), n = d.getDate() + (day === 1 ? 1 : 0);
    return { start: new Date(y, m, n).getTime(), end: new Date(y, m, n + 1).getTime() };
  }
  function clockOk(now) { return fin(now) && now >= MIN_CLOCK; }

  /* ---------------- building one day ----------------
   * Builder(o):
   *   o.entries   the prefs data ({e, x, c}) or an already classified list from entries()
   *   o.prefs     {x, c} corrections (read from o.entries when it is the stored object)
   *   o.channels  [{ch, sports}]: ONLY channels the caller says can be played now (visible, entitled, source alive)
   *   o.listOf(ch) -> {key, list}: the guide feed of a channel (channels sharing one feed are read once)
   *   o.now, o.day (0 today | 1 tomorrow)
   *   (when the guide runs out is the latest programme end over the feeds read, i.e. the channels playable now, not the whole guide)
   *   o.currentChannelId / o.currentSourceId / o.favorite(ch): which duplicate channel is listed first
   *   o.skip(p): true for a programme that must not be listed (adult-named while adult is hidden)
   * step(n) is one slice of work (about n channels, then n feeds' worth of programmes; a long feed is read over
   * several slices) and returns true when done, so the app can slice the work; result() is the day.
   *
   * Bounded: a (name, programme) pair is judged once; a programme row (start + folded title) is one record however
   * many names, channels or feeds hit it; a name keeps at most NAME_ROWS rows; at most HITS_MAX rows survive (the
   * earliest; sure and unsure rows have their own share) and the working set never passes HITS_PEAK.
   */
  var LEVEL_RANK = { exact: 3, confirmed: 3, alias: 2, unknown: 1 };
  var NAME_ROWS = 400, SURE_KEEP = 1500, MAYBE_KEEP = 500, HITS_MAX = SURE_KEEP + MAYBE_KEEP, HITS_PEAK = 2 * HITS_MAX, HIDDEN_MAX = HITS_MAX, WORK_UNIT = 48;
  function Builder(o) {
    o = o || {};
    this.o = o;
    this.now = o.now;
    this.day = o.day === 1 ? 1 : 0;
    this.ok = clockOk(o.now);
    var b = this.ok ? dayBounds(o.now, this.day) : { start: 0, end: 0 };
    this.bounds = b;
    this.from = this.day === 0 ? o.now : b.start;
    var src = o.entries && isObj(o.entries) && isArr(o.entries.e) ? o.entries : null;
    this.names = src ? entries(src) : (isArr(o.entries) ? o.entries : []);
    var ks = function (a) { var m = Object.create(null); for (var i = 0; isArr(a) && i < a.length; i++) if (hex8(a[i])) m[a[i]] = 1; return m; };
    this.x = ks(src ? src.x : o.prefs && o.prefs.x); this.c = ks(src ? src.c : o.prefs && o.prefs.c);
    this.channels = isArr(o.channels) ? o.channels : [];
    this.i = 0; this.j = 0; this.pj = 0; this.work = 0; this.feeds = Object.create(null); this.order = [];
    this.byRow = Object.create(null); this.list = []; this.pairs = Object.create(null); this.hiddenRows = Object.create(null); this.hiddenN = 0;
    this.np = []; this.full = []; this.end = 0; this.capped = false;
  }
  // Rows kept so far (never more than HITS_PEAK; HITS_MAX once result() has run).
  Builder.prototype.size = function () { return this.list.length; };
  function rowOrder(a, b) { return a.start - b.start || cmp(a.dk, b.dk); }
  // Keeps the earliest SURE_KEEP sure rows and MAYBE_KEEP unsure rows.
  Builder.prototype.compact = function () {
    var sure = [], maybe = [], i, r;
    for (i = 0; i < this.list.length; i++) (this.list[i].level === 'unknown' ? maybe : sure).push(this.list[i]);
    sure.sort(rowOrder); maybe.sort(rowOrder);
    for (i = SURE_KEEP; i < sure.length; i++) { delete this.byRow[sure[i].dk]; this.capped = true; }
    for (i = MAYBE_KEEP; i < maybe.length; i++) { delete this.byRow[maybe[i].dk]; this.capped = true; }
    this.list = sure.slice(0, SURE_KEEP).concat(maybe.slice(0, MAYBE_KEEP));
  };
  // Reads one feed from this.pj with this.work units left; true when the feed is finished (false: out of work, resume later).
  Builder.prototype.scan = function (feed) {
    var list = feed.list, from = this.from, to = this.bounds.end, day = this.day, skip = this.o.skip, names = this.names, nn = names.length, j = this.pj;
    for (; j < list.length; j++) {
      if (this.work <= 0) { this.pj = j; return false; }
      this.work--;
      var p = list[j];
      if (!p || !fin(p.start) || !fin(p.stop) || p.stop <= p.start) continue;
      if (p.stop > this.end) this.end = p.stop;
      // Today: anything on now or still to come before midnight. Tomorrow: what STARTS tomorrow.
      if (day === 0 ? (p.stop <= from || p.start >= to) : (p.start < from || p.start >= to)) continue;
      if (typeof p.title !== 'string' || !p.title) continue;
      if (skip && skip(p)) continue;
      this.work--;
      var f = null, dk = '';
      for (var k = 0; k < nn; k++) {
        if (this.full[k]) continue;
        if (!f) { f = folded(p); dk = p.start + '|' + f.title; }
        var m = matchOne(names[k], p, feed.sports, f);
        if (!m) continue;
        // A (name, programme) pair is judged once: its correction key, and whether the viewer hid it.
        var pk = k + '|' + dk, key = this.pairs[pk];
        if (key === undefined) {
          if ((this.np[k] || 0) >= NAME_ROWS) { this.full[k] = 1; this.capped = true; continue; }
          this.np[k] = (this.np[k] || 0) + 1;
          key = this.pairs[pk] = this.x[correctionKey(names[k], f.title)] ? '' : correctionKey(names[k], f.title);
          if (!key && !this.hiddenRows[dk] && this.hiddenN < HIDDEN_MAX) { this.hiddenRows[dk] = 1; this.hiddenN++; }
        }
        if (!key) continue;
        if (m.level === 'unknown' && this.c[key]) m = { level: 'confirmed', why: '' };
        this.addHit(feed, p, f, k, key, m, dk);
      }
    }
    this.pj = 0;
    return true;
  };
  Builder.prototype.addHit = function (feed, p, f, k, key, m, dk) {
    var r = this.byRow[dk], bit = 1 << k, created = false, q;
    if (!r) {
      r = this.byRow[dk] = { dk: dk, start: p.start, stop: p.stop, p: p, tkey: f.title, chans: [], fk: Object.create(null), by: [], keys: [], mask: 0, level: '', why: '' };
      this.list.push(r); created = true;
    }
    if (p.stop > r.stop) r.stop = p.stop;
    if (!r.fk[feed.key]) { r.fk[feed.key] = 1; for (q = 0; q < feed.chans.length; q++) r.chans.push(feed.chans[q]); }
    if (!(r.mask & bit)) {
      r.mask |= bit;
      if (r.by.length < 3) r.by.push(this.names[k].n);
      r.keys.push(key);
    }
    if ((LEVEL_RANK[m.level] || 0) > (LEVEL_RANK[r.level] || 0)) { r.level = m.level; r.why = m.why; }
    if (created && this.list.length > HITS_PEAK) this.compact();
  };
  // Phase 1 groups channels by guide feed (the feed's sports flag is true when ANY of its channels is in a sports category),
  // phase 2 reads each feed once. Nothing is read when no name is followed, the clock is unset or there is no guide.
  Builder.prototype.step = function (n) {
    var budget = n || 1e9, chans = this.channels;
    if (!this.names.length || !this.ok || this.o.guideEmpty) { this.i = chans.length; this.j = this.order.length; return true; }
    while (budget > 0 && this.i < chans.length) {
      var c = chans[this.i++], g = c && c.ch ? this.o.listOf(c.ch) : null;
      budget--;
      if (!g || !g.key) continue;
      var feed = this.feeds[g.key];
      if (!feed) { feed = this.feeds[g.key] = { key: g.key, list: isArr(g.list) ? g.list : [], chans: [], sports: false }; this.order.push(feed); }
      if (c.sports) feed.sports = true;
      if (feed.chans.indexOf(c.ch) < 0) feed.chans.push(c.ch);
    }
    if (this.i < chans.length) return false;
    this.work = budget * WORK_UNIT;
    while (this.work > 0 && this.j < this.order.length) {
      if (this.scan(this.order[this.j])) { this.j++; this.work--; }
    }
    return this.j >= this.order.length;
  };
  // Duplicate channels, most useful first: the channel playing, the source in use, a favorite, a numbered one, then by id.
  Builder.prototype.rank = function (chans) {
    var o = this.o, curC = o.currentChannelId || '', curS = o.currentSourceId || '', fav = typeof o.favorite === 'function' ? o.favorite : null;
    var score = function (c) {
      return (curC && c.id === curC ? 8 : 0) + (curS && c.sourceId === curS ? 4 : 0) + (fav && fav(c) ? 2 : 0) + (c.num > 0 ? 1 : 0);
    };
    return chans.slice().sort(function (a, b) {
      return score(b) - score(a) || ((a.num > 0 ? a.num : 1e9) - (b.num > 0 ? b.num : 1e9)) || cmp(String(a.id), String(b.id));
    });
  };
  Builder.prototype.result = function () {
    var b = this.bounds, now = this.now, end = this.end, out = { day: this.day, dayStart: b.start, dayEnd: b.end, from: this.from, now: now, names: this.names.length,
      rows: [], maybe: [], hidden: 0, state: 'ok', guideEnd: end, partial: false, capped: false };
    var i;
    if (!this.names.length) { out.state = 'noprefs'; out.guideEnd = 0; return out; }
    if (!this.ok) { out.state = 'noclock'; out.guideEnd = 0; return out; }
    if (this.o.guideEmpty) { out.state = 'noguide'; out.guideEnd = 0; return out; }
    if (!this.channels.length) { out.state = 'nochannels'; out.guideEnd = 0; return out; }
    if (out.guideEnd <= this.from) { out.state = 'stale'; return out; }
    out.partial = out.guideEnd < b.end;
    if (this.list.length > HITS_MAX) this.compact();
    out.capped = this.capped;
    // Hidden by the viewer: programme rows (not name / feed hits) that no other name brings back.
    for (var hk in this.hiddenRows) if (!this.byRow[hk]) out.hidden++;
    // One row per programme start and title, however many names, channels, feeds or sources carry it (done while scanning).
    var rows = [];
    for (i = 0; i < this.list.length; i++) {
      var h = this.list[i];
      rows.push({ dk: h.dk, id: U.hash(h.dk), title: sane(h.p.title, 120), start: h.start, stop: h.stop, desc: typeof h.p.desc === 'string' ? sane(h.p.desc, 300) : '',
        prog: h.p, chans: h.chans.slice(), by: h.by, keys: h.keys, level: h.level, why: h.why, tkey: h.tkey });
    }
    rows.sort(function (a, b2) { return a.start - b2.start || cmp(a.tkey, b2.tkey) || cmp(a.id, b2.id); });
    var nextSet = false;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      row.chans = this.rank(row.chans);
      row.ch = row.chans[0];
      row.more = Math.max(0, row.chans.length - CH_MAX);
      row.chans = row.chans.slice(0, CH_MAX);
      if (row.level === 'unknown') { if (out.maybe.length < MAYBE_MAX) out.maybe.push(row); continue; }
      if (out.rows.length >= ROWS_MAX) continue;
      // Today: on now / the first one still to come / later. Tomorrow: nothing is "now" or "next".
      row.state = this.day === 0 && row.start <= now ? 'now' : (this.day === 0 && !nextSet ? (nextSet = true, 'next') : 'later');
      out.rows.push(row);
    }
    for (i = 0; i < out.maybe.length; i++) out.maybe[i].state = 'maybe';
    if (!out.rows.length && !out.maybe.length) out.state = 'empty';
    return out;
  };
  function build(o) { var b = new Builder(o); b.step(); return b.result(); }

  /* ---------------- reminders ----------------
   * The existing reminder store is keyed by channel and start, so the same programme on two duplicate channels would
   * be two reminders. Here a programme is reminded once, whichever channel carries it. */
  function remindersOf(reminders, row) {
    var out = [];
    if (!isObj(reminders) || !row) return out;
    for (var k in reminders) {
      if (!own(reminders, k)) continue;
      var r = reminders[k];
      if (!isObj(r) || r.start !== row.start) continue;
      var onChan = false;
      for (var i = 0; i < row.chans.length; i++) if (row.chans[i] && row.chans[i].id === r.chId) onChan = true;
      if (onChan || (typeof r.title === 'string' && canon(r.title) === row.tkey)) out.push({ chId: r.chId, start: r.start });
    }
    return out;
  }
  // -> {action: 'remove', targets} | {action: 'add', ch} | {action: 'full'} | {action: 'none'}
  function planRemind(reminders, row, total, cap, now) {
    if (!row || row.level === 'unknown' || !(row.start > now) || !row.ch) return { action: 'none' };
    var have = remindersOf(reminders, row);
    if (have.length) return { action: 'remove', targets: have };
    if (total >= cap) return { action: 'full' };
    return { action: 'add', ch: row.ch };
  }

  var api = {
    MAX_ENTRIES: MAX_ENTRIES, NAME_MAX: NAME_MAX, X_MAX: X_MAX, C_MAX: C_MAX, ROWS_MAX: ROWS_MAX, MAYBE_MAX: MAYBE_MAX, CH_MAX: CH_MAX, MIN_CLOCK: MIN_CLOCK, NAME_ROWS: NAME_ROWS, HITS_MAX: HITS_MAX, HITS_PEAK: HITS_PEAK, WORK_UNIT: WORK_UNIT,
    canon: canon, classify: classify, empty: empty, clean: clean, count: count, add: add, remove: remove, dismiss: dismiss, confirm: confirm,
    resetCorrections: resetCorrections, reset: reset, entries: entries, matchOne: matchOne, correctionKey: correctionKey,
    dayBounds: dayBounds, clockOk: clockOk, Builder: Builder, build: build, remindersOf: remindersOf, planRemind: planRemind, isAdultName: function (s) { return ADULT.test(String(s || '')); }
  };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.sportsguide = api; }
})(this);
