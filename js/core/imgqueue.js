/*
 * Image loading priority queue (UX council recommendation 6). A rows screen used to start
 * every rendered card's artwork at once (up to ~70 downloads in creation order), so the
 * focused poster's decode waited behind off-screen cards. Now artwork loads through one
 * queue with a concurrency cap and three tiers:
 *   0  focused / visible      1  next (just past the edge)      2  off-screen window
 * Waiting jobs can be re-tiered as focus moves (promotion), and cancelled when their card
 * leaves the virtualized window (the existing release path), so a held arrow key never
 * leaves a trail of downloads nobody will see. Running jobs are never preempted: a started
 * decode finishes or is cancelled by its owner, it is not restarted.
 *
 * No DOM here: a job is start(done) and may return a cancel function. js/ui/dom.js owns
 * the Image elements; this module only decides what runs when, which the tests pin.
 *
 * The oversize guard lives here too: provider artwork is raw (cover_big and friends can
 * be far larger than the slot they are shown in). TMDB URLs are pre-sized by util.artUrl;
 * for other hosts there is no resize service to ask, so a picture whose decoded size is
 * absurd for its slot is refused (placeholder stays) and remembered by the caller, so it
 * is decoded at most once per session instead of on every card. The caps are set far
 * above any legitimate poster or backdrop, so real artwork is never refused.
 */
(function (root) {
  'use strict';

  var MAX_CONCURRENT = 6;        // decodes in flight; a modern TV could do more, the oldest supported one is the floor
  var FOCUSED = 0, NEXT = 1, OFFSCREEN = 2;
  // Decoded-pixel caps by slot. A 2000x3000 poster (6 MP) and a 3840x2160 backdrop
  // (8.3 MP) pass easily; a 6000x9000 cover_big (54 MP, ~216 MB decoded) does not.
  var SLOT_MAX_PX = 12000000, SLOT_MAX_EDGE = 6144;          // cards, thumbs, logos, detail poster
  var BACKDROP_MAX_PX = 36000000, BACKDROP_MAX_EDGE = 8192;  // hero / detail backdrop (8K still passes)

  function tooBig(w, h, maxPx, maxEdge) {
    w = +w || 0; h = +h || 0;
    if (!w || !h) return false; // unknown size is not proof of excess; the load itself decides
    return w * h > maxPx || Math.max(w, h) > maxEdge;
  }

  function Queue(opts) {
    opts = opts || {};
    this.max = Math.max(1, opts.max || MAX_CONCURRENT);
    this.waiting = [];   // handles not yet started, in enqueue order
    this.running = 0;
    this.seq = 0;
    this._pumping = false;
  }

  // enqueue(priority, start) -> handle {setPriority(p), cancel(), state}
  // start(done) begins the work; done() frees the slot (call it exactly once, extra
  // calls are ignored). start may return a cancel function for a running job.
  Queue.prototype.enqueue = function (priority, start) {
    var q = this;
    var job = {
      priority: priority == null ? NEXT : priority,
      seq: ++this.seq,
      state: 'waiting',   // waiting -> running -> done | cancelled
      _cancel: null,
      setPriority: function (p) {
        if (job.state !== 'waiting' || p == null || p === job.priority) return false;
        job.priority = p;
        return true;
      },
      cancel: function () {
        if (job.state === 'waiting') {
          var i = q.waiting.indexOf(job);
          if (i >= 0) q.waiting.splice(i, 1);
          job.state = 'cancelled';
          return true;
        }
        if (job.state === 'running') {
          job.state = 'cancelled';
          q.running--;
          var c = job._cancel; job._cancel = null;
          if (c) { try { c(); } catch (e) { /* a broken cancel must not stall the queue */ } }
          q._pump();
          return true;
        }
        return false;
      }
    };
    job._start = start;
    this.waiting.push(job);
    this._pump();
    return job;
  };

  Queue.prototype._next = function () {
    var best = null;
    for (var i = 0; i < this.waiting.length; i++) {
      var j = this.waiting[i];
      if (!best || j.priority < best.priority || (j.priority === best.priority && j.seq < best.seq)) best = j;
    }
    return best;
  };

  // Iterative, not recursive: a job that finishes synchronously (browser cache) frees its
  // slot inside start(), and the loop simply picks the next one.
  Queue.prototype._pump = function () {
    if (this._pumping) return;
    this._pumping = true;
    try {
      while (this.running < this.max) {
        var job = this._next();
        if (!job) break;
        this.waiting.splice(this.waiting.indexOf(job), 1);
        this._run(job);
      }
    } finally { this._pumping = false; }
  };

  // One job's run, in its own scope: the done closure must not share loop variables.
  Queue.prototype._run = function (job) {
    var self = this, settled = false;
    job.state = 'running';
    this.running++;
    var done = function () {
      if (settled) return;
      settled = true;
      if (job.state === 'running') { job.state = 'done'; self.running--; }
      job._cancel = null;
      self._pump();
    };
    try {
      var c = job._start(done);
      if (job.state === 'running' && typeof c === 'function') job._cancel = c;
    } catch (e) { done(); }
  };

  Queue.prototype.counts = function () { return { running: this.running, waiting: this.waiting.length }; };

  var api = {
    MAX_CONCURRENT: MAX_CONCURRENT, FOCUSED: FOCUSED, NEXT: NEXT, OFFSCREEN: OFFSCREEN,
    SLOT_MAX_PX: SLOT_MAX_PX, SLOT_MAX_EDGE: SLOT_MAX_EDGE,
    BACKDROP_MAX_PX: BACKDROP_MAX_PX, BACKDROP_MAX_EDGE: BACKDROP_MAX_EDGE,
    tooBig: tooBig, Queue: Queue
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.imgqueue = api; }
})(this);
