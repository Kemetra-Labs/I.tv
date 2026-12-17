/*
 * Sports Center data (round 7), pure and Node-testable. Only what the guide says: programmes on
 * sports channels (provider categories the catalog marks 'sports') or programmes whose XMLTV <category>
 * or title names a sport from a bounded English / Arabic keyword list. No schedules, scores or event
 * data are invented or fetched (no external sports data: it needs licences and keys, and the TV
 * may be offline).
 * Matching runs on U.normalize text (lower case; Arabic alef forms, ta marbuta -> ha, alef maqsura -> ya).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  // Order matters: specific sports first ("Rugby World Cup", Arabic league names with "كرة السلة"), football with its
  // generic words (world cup, uefa...) last, and American football before football.
  var SPORTS = [
    ['usfootball', /\b(nfl|american football|super bowl|ncaa football)\b|كره القدم الامريكيه/],
    ['basketball', /\b(basketball|nba|wnba|euroleague)\b|كره السله/],
    ['tennis', /\b(tennis|atp|wta|wimbledon|roland garros)\b|(^| )(ال)?تنس( |$)/],
    ['motorsport', /\b(formula ?1|formula one|f1|moto ?gp|nascar|indycar|rally|grand prix|superbike|motorsports?)\b|فورمولا|سباق السيارات|(^| )(ال)?رالي(ات)?( |$)/],
    ['fight', /\b(boxing|ufc|mma|wwe|wrestling|kickboxing|fight night)\b|ملاكمه|مصارعه|فنون قتاليه/],
    ['cricket', /\b(cricket|ipl)\b|كريكيت/],
    ['golf', /\b(golf|pga)\b|جولف|غولف/],
    ['rugby', /\brugby\b|رجبي|الركبي/],
    ['hockey', /\b(ice hockey|hockey|nhl)\b|هوكي/],
    ['football', /\b(football|soccer|futbol|fussball|premier league|la ?liga|serie a|bundesliga|ligue 1|champions league|europa league|uefa|fifa|world cup)\b|كره القدم|كره قدم|دوري ابطال|كاس العالم/]
  ];
  // A generic sports word: trusted in a programme's <category> only (a title like "Alien vs Predator" is not sport).
  var GENERIC_CAT = /\b(sports?|sport event|athletics)\b|رياض/;
  // Chip order on screen.
  var IDS = ['football', 'basketball', 'tennis', 'motorsport', 'fight', 'usfootball', 'cricket', 'golf', 'rugby', 'hockey'];

  function sportOf(text) {
    var n = U.normalize(text);
    if (!n) return '';
    for (var i = 0; i < SPORTS.length; i++) if (SPORTS[i][1].test(n)) return SPORTS[i][0];
    return '';
  }
  // Words that name a sport in sports listings but also appear elsewhere ("Election Rally", "The F1 Visa",
  // "Grand Prix of Eurovision"): a title naming a sport only through them is weak evidence.
  var AMBIG = /\b(rally|grand prix|f1)\b|(^| )(ال)?رالي(ات)?(?= |$)/g;
  // What a programme's title says: sport id, '~id' (weak: only ambiguous words) or ''.
  function titleSport(title) {
    var s = sportOf(title);
    if (!s) return '';
    var rest = U.normalize(title).replace(AMBIG, ' ');
    for (var i = 0; i < SPORTS.length; i++) if (SPORTS[i][0] === s) return SPORTS[i][1].test(rest) ? s : '~' + s;
    return s;
  }
  /*
   * Sport id of a programme, 'other' for an unnamed sport, '' when it is not a sports programme.
   * A sport named in the programme's <category> wins; a generic sports category takes the title's sport or
   * 'other'. A programme whose <category> is something else (News, Music, Documentary) is a sports programme
   * only on a sports channel: its title words are not trusted on their own. Without a category the title
   * counts, except when only ambiguous words (rally, grand prix, f1) name the sport: then only on a sports channel.
   * The programme's own answer is computed once and kept on it (_sp: sport id, '~id' sport only on a sports
   * channel, '+' generic sports category, '-' none).
   */
  function classify(prog, onSportsChannel) {
    if (!prog) return '';
    var k = prog._sp;
    if (k == null) {
      var cat = U.normalize(prog.category), ts;
      if (!cat) k = titleSport(prog.title) || '-';
      else if ((k = sportOf(prog.category))) { /* named in the category */ }
      else if (GENERIC_CAT.test(cat)) { ts = titleSport(prog.title); k = ts ? ts.replace('~', '') : '+'; }
      else { ts = titleSport(prog.title); k = ts ? '~' + ts.replace('~', '') : '-'; }
      prog._sp = k;
    }
    if (k === '+') return 'other';
    if (k === '-') return onSportsChannel ? 'other' : '';
    if (k.charAt(0) === '~') return onSportsChannel ? k.substring(1) : '';
    return k;
  }

  /*
   * collect(channels, listOf, opts) -> {live: [...], upcoming: [...], counts: {sport: n}}
   *   channels  visible live channels [{ch, sports: bool}] (sports: the channel is in a sports category)
   *   listOf(ch) -> {key, list}: the guide key (channels sharing one guide feed are read once) and its programmes
   *   opts      {now, hours (default 24), sport (only this one), liveMax (40), upcomingMax (120)}
   * Entries: {ch, prog, sport}. Live: on now, sorted by start; upcoming: starting within `hours`, soonest first.
   * Collector does the same work in steps (step(n) reads up to n channels and returns true when done), so the
   * app can build it in idle slices; collect() runs it in one go.
   */
  function Collector(channels, listOf, opts) {
    opts = opts || {};
    this.channels = channels; this.listOf = listOf; this.opts = opts; this.i = 0;
    this.now = opts.now || Date.now(); this.until = this.now + (opts.hours || 24) * 3600000;
    this.live = []; this.up = []; this.counts = {}; this.seen = Object.create(null);
  }
  Collector.prototype.step = function (n) {
    var o = this.opts, channels = this.channels, end = Math.min(channels.length, this.i + (n || channels.length));
    for (; this.i < end; this.i++) {
      var c = channels[this.i], g = this.listOf(c.ch);
      if (!g || !g.key || this.seen[g.key]) continue;
      this.seen[g.key] = 1;
      var list = g.list || [];
      for (var j = 0; j < list.length; j++) {
        var p = list[j];
        if (p.stop <= this.now || p.start >= this.until) continue;
        var s = classify(p, c.sports);
        if (!s) continue;
        this.counts[s] = (this.counts[s] || 0) + 1;
        if (o.sport && s !== o.sport) continue;
        (p.start <= this.now ? this.live : this.up).push({ ch: c.ch, prog: p, sport: s });
      }
    }
    return this.i >= channels.length;
  };
  Collector.prototype.result = function () {
    var o = this.opts;
    var byStart = function (a, b) { return a.prog.start - b.prog.start || (a.ch.num || 1e9) - (b.ch.num || 1e9); };
    this.live.sort(byStart); this.up.sort(byStart);
    return { live: this.live.slice(0, o.liveMax || 40), upcoming: this.up.slice(0, o.upcomingMax || 120), counts: this.counts, now: this.now };
  };
  function collect(channels, listOf, opts) {
    var c = new Collector(channels, listOf, opts);
    c.step();
    return c.result();
  }
  // One sport's view of a full collection (made with no sport and no limits): no second pass over the guide.
  function only(data, sport, opts) {
    opts = opts || {};
    var f = function (e) { return !sport || e.sport === sport; };
    return { live: data.live.filter(f).slice(0, opts.liveMax || 40), upcoming: data.upcoming.filter(f).slice(0, opts.upcomingMax || 120), counts: data.counts, now: data.now };
  }

  // Splits upcoming entries by the TV's local day: [{day: 0 (today) | 1 (tomorrow) | 2, items}].
  // Day starts are local calendar midnights (from y / m / d), not "start + n x 24 h": a day is 23 or 25 hours long where
  // the clock changes, and 24-hour arithmetic put a programme just after midnight into the wrong day (lane I1).
  function byDay(entries, now) {
    var d = new Date(now), y = d.getFullYear(), m = d.getMonth(), n = d.getDate();
    var t1 = new Date(y, m, n + 1).getTime(), t2 = new Date(y, m, n + 2).getTime(), out = [], at = {};
    for (var i = 0; i < entries.length; i++) {
      var s = entries[i].prog.start, day = s < t1 ? 0 : s < t2 ? 1 : 2;
      if (at[day] == null) { at[day] = out.length; out.push({ day: day, items: [] }); }
      out[at[day]].items.push(entries[i]);
    }
    return out;
  }

  // Sport chips present in the counts, in the fixed order ('other' last), only those with programmes.
  function chips(counts) {
    var out = [];
    IDS.concat(['other']).forEach(function (id) { if (counts[id]) out.push({ sport: id, count: counts[id] }); });
    return out;
  }

  var api = { classify: classify, sportOf: sportOf, collect: collect, Collector: Collector, only: only, byDay: byDay, chips: chips, IDS: IDS };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.sports = api; }
})(this);
