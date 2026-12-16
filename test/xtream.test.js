var assert = require('assert');
var XT = require('../js/core/xtream.js');
var test = require('node:test');

test('xtream', function () {
  var src = { id: 'sA', server: 'http://prov.example:8080/', user: 'demo user', pass: 'p&ss', liveFormat: 'ts' };

  assert.strictEqual(XT.apiUrl(src, 'get_live_streams'), 'http://prov.example:8080/player_api.php?username=demo%20user&password=p%26ss&action=get_live_streams');
  assert.strictEqual(XT.streamUrl(src, 'live', '5'), 'http://prov.example:8080/live/demo%20user/p%26ss/5.ts');
  assert.strictEqual(XT.streamUrl(src, 'movie', '9', 'mkv'), 'http://prov.example:8080/movie/demo%20user/p%26ss/9.mkv');
  assert.strictEqual(XT.streamUrl(src, 'episode', '3', '../../x'), 'http://prov.example:8080/series/demo%20user/p%26ss/3.mp4');

  // Catch-up URL uses the provider's wall-clock time
  var at = Date.UTC(2024, 6, 1, 18, 30); // 18:30 UTC = 20:30 in Cairo (UTC+3 in July 2024)
  var wall = XT.serverWall(at, 'Africa/Cairo');
  assert.strictEqual(wall.getUTCHours(), 21);
  assert.strictEqual(XT.serverWall(at, 'Not/AZone').getUTCHours(), 18);
  assert.strictEqual(XT.timeshiftUrl(src, '5', XT.serverWall(at, 'UTC'), 60), 'http://prov.example:8080/timeshift/demo%20user/p%26ss/60/2024-07-01:18-30/5.ts');

  // Auth normalization
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 0 } }).error, 'auth_failed');
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: 'Expired' } }).error, 'account_expired');
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: 'Active', exp_date: '1000' } }).error, 'account_expired');
  var ok = XT.normalizeAuth({ user_info: { auth: '1', status: 'Active', exp_date: null, max_connections: '2', allowed_output_formats: ['m3u8', 'ts'] }, server_info: { timezone: 'Europe/London' } });
  assert.strictEqual(ok.ok, true); assert.strictEqual(ok.info.maxConnections, 2);
  assert.strictEqual(XT.normalizeAuth('<html>').ok, false);

  var cats = XT.catMap([{ category_id: '3', category_name: 'Sports' }, null, { foo: 1 }]);
  var live = XT.normalizeLive(src, { stream_id: 101, name: 'Sport 1', category_id: '3', stream_icon: 'javascript:x', epg_channel_id: 'sp1', tv_archive: 1, tv_archive_duration: '7', added: '1700000000' }, cats, 0);
  assert.strictEqual(live.id, 'sA:l:101');
  assert(live.id.indexOf('demo') < 0, 'id must not contain credentials');
  assert.strictEqual(live.group, 'Sports');
  assert.strictEqual(live.logo, '');
  assert.strictEqual(live.catchupDays, 7);
  assert.strictEqual(live.added, 1700000000000);
  assert.strictEqual(XT.normalizeLive(src, { name: 'no id' }, cats, 0), null);

  var vod = XT.normalizeVod(src, { stream_id: '7', name: 'Film', category_id: '99', rating_5based: 4, container_extension: 'mkv' }, cats);
  assert.strictEqual(vod.group, 'Uncategorized'); assert.strictEqual(vod.rating, 8); assert.strictEqual(vod.ext, 'mkv');

  // Series info: provider seasons as object map, episodes unordered -> sorted; nothing invented
  var info = XT.normalizeSeriesInfo(src, 44, {
    seasons: [{ season_number: 2, name: 'Season Two' }],
    info: { plot: 'P' },
    episodes: { '2': [{ id: '22', episode_num: 2, title: 'B' }, { id: '21', episode_num: 1, title: 'A', container_extension: 'mkv' }], '1': [{ id: '11', episode_num: 1, title: 'X' }, { title: 'no id' }] }
  });
  assert.deepStrictEqual(info.seasons.map(function (s) { return s.season; }), [1, 2]);
  assert.deepStrictEqual(info.seasons[1].episodes.map(function (e) { return e.title; }), ['A', 'B']);
  assert.strictEqual(info.seasons[1].name, 'Season Two');
  assert.strictEqual(info.seasons[0].episodes.length, 1);
  assert.strictEqual(info.seasons[1].episodes[0].seriesId, 'sA:s:44');
  assert.strictEqual(XT.normalizeSeriesInfo(src, 1, null).seasons.length, 0);

  // Short EPG: base64 UTF-8 titles
  var b64 = Buffer.from('نشرة الأخبار', 'utf8').toString('base64');
  var epg = XT.normalizeShortEpg({ epg_listings: [{ title: b64, description: '', start_timestamp: '200', stop_timestamp: '300' }, { title: 'x', start_timestamp: '100', stop_timestamp: '200' }, { title: 'bad' }] });
  assert.strictEqual(epg.length, 2); assert.strictEqual(epg[1].title, 'نشرة الأخبار'); assert.strictEqual(epg[0].start, 100000);

  // Full catalog flow with a fake provider that lacks series support
  var calls = [];
  function fakeGet(url, cb) {
    calls.push(url);
    var a = (url.match(/action=(\w+)/) || [])[1];
    setTimeout(function () {
      if (!a) return cb(null, { user_info: { auth: 1, status: 'Active' }, server_info: {} });
      if (a === 'get_live_categories') return cb(null, [{ category_id: 1, category_name: 'News' }]);
      if (a === 'get_live_streams') return cb(null, [{ stream_id: 1, name: 'N1', category_id: 1 }]);
      if (a === 'get_vod_categories') return cb(null, []);
      if (a === 'get_vod_streams') return cb(null, { '0': { stream_id: 5, name: 'Film' } }); // object instead of array
      return cb(new Error('http 404'));
    }, 1);
  }
  return new Promise(function (resolve, reject) {
    var early = [];
    XT.loadCatalog(src, fakeGet, function (err, res) {
      try {
        assert.ifError(err);
        assert.strictEqual(res.items.length, 2);
        assert.deepStrictEqual(res.items.map(function (x) { return x.kind; }), ['live', 'movie']); // order kept
        // Progressive stages: channels first, then channels + movies, each a cumulative copy.
        assert.deepStrictEqual(early.map(function (x) { return x.kind; }), ['live', 'movie']);
        assert.deepStrictEqual(early[0].items.map(function (x) { return x.kind; }), ['live']);
        assert.deepStrictEqual(early[1].items.map(function (x) { return x.kind; }), ['live', 'movie']);
        assert.deepStrictEqual(res.unsupported, ['series']);
        XT.loadCatalog(src, function (u, cb) { cb(null, { user_info: { auth: 0 } }); }, function (e2) {
          try { assert.strictEqual(e2.code, 'auth_failed'); console.log('xtream tests passed'); resolve(); } catch (x) { reject(x); }
        });
      } catch (e) { reject(e); }
    }, null, function (items, kind) { early.push({ kind: kind, items: items }); });
  });
});
