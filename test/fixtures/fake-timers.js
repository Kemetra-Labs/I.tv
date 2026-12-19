// Shared fake timers for the settle-machine tests (poster halo, expanding focus
// card, home artwork): set/clear like the controllers' injectable timers, plus
// run(ms) advancing the clock and firing everything due, in order.
function fakeTimers() {
  var now = 0, seq = 0, queue = [];
  return {
    set: function (fn, ms) { var id = ++seq; queue.push({ id: id, at: now + ms, fn: fn }); return id; },
    clear: function (id) { queue = queue.filter(function (q) { return q.id !== id; }); },
    run: function (ms) {
      var until = now + ms;
      for (;;) {
        queue.sort(function (a, b) { return a.at - b.at || a.id - b.id; });
        if (!queue.length || queue[0].at > until) break;
        var q = queue.shift(); now = q.at; q.fn();
      }
      now = until;
    }
  };
}
module.exports = fakeTimers;
