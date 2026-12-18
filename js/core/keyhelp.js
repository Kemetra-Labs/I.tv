/*
 * The one hint registry (no DOM): what every screen says the remote does there.
 *
 * Two readers share it, so they can never drift apart:
 *   - the hint bars at the foot of the screens (barHints: the short list each bar
 *     has always shown, in the same order with the same labels), and
 *   - the INFO panel, "What can I do here?" (panelHints: the fuller list, plus
 *     where you are and where Back goes, from title / back below).
 *
 * Entries are [key, labelKey] pairs; labels are i18n keys, resolved by the
 * reader, so this file stays language-free and testable in Node. Keys are the
 * logical remote keys of js/platform.js, lower-case as the hint bars spell them
 * ('ok', 'back', 'red', 'green', 'yellow', 'blue', 'info', 'guide', 'lr', 'ud',
 * 'ch', 'digits', 'arrows').
 *
 * info: what the INFO key does on that screen today. The panel never takes a
 * key away from a screen that already owns it:
 *   'panel'     INFO was unhandled there; the dispatcher (js/app.js) opens the panel.
 *   'programme' INFO opens the programme card (Live TV, guide); pressing INFO
 *               again while that card is open opens the panel instead, and with
 *               no programme to show the panel opens at once.
 *   'player'    INFO is the player's own (live: programme card, then INFO again
 *               for the panel; a film / episode: show / hide the OSD, whose hint
 *               bar is that screen's answer -- the panel is not wired there).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  // Rows screens (Home, My List, a collection, More like this): one bar for the
  // rows, one for the Home spotlight. Red only acts on two rows, so its bar
  // hint is shown conditionally by the screen; the panel says when.
  function rowsEntry(title, back) {
    return {
      title: title, back: back, info: 'panel',
      variants: {
        rows: {
          bar: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['green', 'hint.search'], ['red', 'hint.remove']],
          panel: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['green', 'help.searchAnywhere'], ['red', 'help.redRows'], ['info', 'help.title']]
        },
        hero: {
          bar: [['ok', 'player.hintChoose'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['green', 'hint.search']],
          panel: [['ok', 'player.hintChoose'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['green', 'help.searchAnywhere'], ['info', 'help.title']]
        }
      }
    };
  }

  // Movies / Series browse: Green searches inside the chosen category there,
  // not everywhere, so the panel label differs from the bar's short one.
  function browseEntry(title) {
    return {
      title: title, back: 'help.back.browse', info: 'panel',
      bar: [['ok', 'common.play'], ['green', 'hint.search'], ['red', 'browse.options'],
        ['yellow', 'hint.fav'], ['blue', 'hint.list']],
      panel: [['ok', 'common.play'], ['ud', 'help.lens'], ['green', 'help.searchCategory'], ['red', 'browse.options'],
        ['yellow', 'hint.fav'], ['blue', 'hint.list'], ['info', 'help.title']]
    };
  }

  var SCREENS = {
    rail: {
      title: 'help.screen.rail', back: 'help.back.rail', info: 'panel',
      panel: [['ud', 'help.move'], ['ok', 'help.openSection'], ['info', 'help.title']]
    },
    welcome: {
      title: 'help.screen.welcome', back: 'help.back.welcome', info: 'panel',
      panel: [['ok', 'player.hintChoose'], ['info', 'help.title']]
    },
    source: {
      title: 'help.screen.source', back: 'help.back.source', info: 'panel',
      panel: [['ok', 'help.openKeyboard'], ['info', 'help.title']]
    },
    home: rowsEntry('nav.home', 'help.back.home'),
    mylist: rowsEntry('nav.mylist', 'help.back.root'),
    collection: rowsEntry('help.screen.collection', 'help.back.root'),
    similar: rowsEntry('help.screen.similar', 'help.back.previous'),
    person: rowsEntry('help.screen.person', 'help.back.previous'),
    franchise: rowsEntry('help.screen.franchise', 'help.back.previous'),
    movies: browseEntry('nav.movies'),
    series: browseEntry('nav.series'),
    search: {
      title: 'search.title', back: 'help.back.search', info: 'panel',
      bar: [['ok', 'common.ok'], ['red', 'hint.delete'], ['back', '']],
      panel: [['ok', 'help.typeOrOpen'], ['red', 'help.deleteChar'], ['yellow', 'help.favResult'],
        ['blue', 'help.listResult'], ['info', 'help.title']]
    },
    detail: {
      title: 'help.screen.detail', back: 'help.back.previous', info: 'panel',
      variants: {
        fav: {
          bar: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['red', 'hint.cinema'], ['green', 'hint.search'], ['back', '']],
          panel: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'],
            ['red', 'hint.cinema'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
        },
        eps: {
          bar: [['ok', 'common.play'], ['yellow', 'hint.watched'], ['blue', 'hint.list'],
            ['red', 'hint.cinema'], ['green', 'hint.search'], ['back', '']],
          panel: [['ok', 'common.play'], ['yellow', 'hint.watched'], ['blue', 'hint.list'],
            ['red', 'hint.cinema'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
        }
      }
    },
    live: {
      title: 'nav.live', back: 'help.back.live', info: 'programme',
      bar: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['red', 'remind.set'], ['blue', 'hint.guide'], ['green', 'hint.search']],
      panel: [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.guide'],
        ['green', 'help.searchCategory'], ['red', 'help.remindNext'], ['digits', 'help.channelNumber'],
        ['info', 'help.infoProgramme']]
    },
    guide: {
      title: 'live.guide', back: 'help.back.guide', info: 'programme',
      bar: [['ok', 'common.play'], ['yellow', 'hint.now'], ['blue', 'common.close']],
      panel: [['ok', 'help.openProgramme'], ['yellow', 'hint.now'], ['blue', 'common.close'],
        ['ch', 'help.pageChannels'], ['green', 'help.searchAnywhere'], ['info', 'help.infoProgramme']]
    },
    player: {
      title: 'help.screen.player', back: 'help.back.player', info: 'player',
      variants: {
        buttons: {
          bar: [['ok', 'player.hintChoose'], ['back', 'player.hintHide']],
          panel: [['ok', 'player.hintChoose'], ['back', 'player.hintHide']]
        },
        live: {
          bar: [['ok', 'player.hintControls'], ['ud', 'player.hintZap'], ['blue', 'hint.guide'],
            ['yellow', 'hint.fav']],
          panel: [['ok', 'player.hintControls'], ['ud', 'player.hintZap'], ['blue', 'hint.guide'],
            ['yellow', 'hint.fav'], ['red', 'help.lastChannel'], ['digits', 'help.channelNumber'],
            ['info', 'help.infoProgramme']]
        },
        ep: {
          bar: [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'],
            ['red', 'hint.cinema'], ['ch', 'player.hintEpisode'], ['blue', 'player.episodes'],
            ['green', 'player.goto']],
          panel: [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'],
            ['red', 'hint.cinema'], ['ch', 'player.hintEpisode'], ['blue', 'player.episodes'],
            ['green', 'player.goto'], ['info', 'help.infoOsd']]
        },
        vod: {
          bar: [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'],
            ['red', 'hint.cinema'], ['green', 'player.goto']],
          panel: [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'],
            ['red', 'hint.cinema'], ['green', 'player.goto'], ['info', 'help.infoOsd']]
        }
      }
    },
    settings: {
      title: 'nav.settings', back: 'help.back.settings', info: 'panel',
      panel: [['ok', 'player.hintChoose'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
    },
    health: {
      title: 'health.title', back: 'help.back.health', info: 'panel',
      panel: [['ok', 'player.hintChoose'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
    },
    transfer: {
      title: 'xfer.title', back: 'help.back.settings', info: 'panel',
      panel: [['ud', 'help.scrollCode'], ['ok', 'player.hintChoose'], ['info', 'help.title']]
    },
    profiles: {
      title: 'profile.who', back: 'help.back.profiles', info: 'panel',
      bar: [['ok', 'profile.choose'], ['yellow', 'profile.edit'], ['back', '']],
      panel: [['ok', 'profile.choose'], ['yellow', 'profile.edit'], ['info', 'help.title']]
    },
    profileEdit: {
      title: 'profile.edit', back: 'help.back.profileEdit', info: 'panel',
      panel: [['ok', 'help.typeOrOpen'], ['red', 'help.deleteChar'], ['info', 'help.title']]
    },
    calibration: {
      title: 'set.calibration', back: 'help.back.calibration', info: 'panel',
      bar: [['ok', 'common.back'], ['green', 'hint.search'], ['info', 'help.title']],
      panel: [['ok', 'common.back'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
    },
    insights: {
      title: 'ins.title', back: 'help.back.insights', info: 'panel',
      bar: [['ok', 'player.hintChoose'], ['green', 'hint.search'], ['back', '']],
      panel: [['ud', 'help.move'], ['ok', 'player.hintChoose'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
    },
    sportsguide: {
      title: 'spg.title', back: 'help.back.sportsguide', info: 'panel',
      bar: [['ok', 'player.hintChoose'], ['green', 'hint.search'], ['back', '']],
      panel: [['ud', 'help.move'], ['ok', 'player.hintChoose'], ['green', 'help.searchAnywhere'], ['info', 'help.title']]
    }
  };

  function entry(name) { return SCREENS[name] || null; }
  function names() { return Object.keys(SCREENS); }
  function infoMode(name) { var e = entry(name); return e ? e.info : ''; }
  function titleKey(name) { var e = entry(name); return e ? e.title : ''; }
  function backKey(name) { var e = entry(name); return e ? e.back : ''; }

  // The variant a screen is in right now (rows / hero, fav / eps, the player's
  // modes); an unknown or missing variant falls back to the first one declared.
  function variantOf(name, variant) {
    var e = entry(name);
    if (!e) return null;
    if (!e.variants) return e;
    if (variant && e.variants[variant]) return e.variants[variant];
    for (var k in e.variants) if (e.variants.hasOwnProperty(k)) return e.variants[k];
    return e;
  }
  function copy(list) {
    return (list || []).map(function (x) { return [x[0], x[1]]; });
  }
  function barHints(name, variant) { var v = variantOf(name, variant); return copy(v && v.bar); }
  function panelHints(name, variant) { var v = variantOf(name, variant); return copy(v && v.panel); }

  var api = { SCREENS: SCREENS, entry: entry, names: names, infoMode: infoMode,
    titleKey: titleKey, backKey: backKey, barHints: barHints, panelHints: panelHints };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.keyhelp = api; }
})(this);
