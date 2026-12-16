/*
 * Cinema mode logic (no DOM): one shared state for the detail page and the player.
 *
 * The Red key toggles it. Red was the only colour key free in both places: on a detail page
 * Yellow is Favorite / watched and Blue is My List (Green searches, from app.js), and in a film
 * or episode Yellow and Blue keep those meanings while Green goes to a time. Live channels are
 * left out on purpose: there Red already flips to the last channel, so cinema never takes a
 * key away from live TV and never needs a second way out of it there.
 *
 * The state itself is a per-profile preference (library pref `cinemaMode`, off by default), so
 * turning it on in the player is remembered on the next detail page, film and restart, and
 * Settings > Display can turn it off without opening a title first.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var KEY = 'RED';
  // The player OSD hides sooner in cinema mode (the picture is the point), but the controls row
  // still gets twice the plain OSD time, as before, so choosing a control is never rushed.
  var OSD_MS = 5000, CINEMA_OSD_MS = 2500;

  // screen: 'detail' | 'player'; kind: the item kind on that screen. Only titles with artwork
  // or a picture to focus on: a movie / series page, and a film / episode playing. A live
  // channel (and anything unknown) is never eligible.
  function eligible(screen, kind) {
    if (screen === 'detail') return kind === 'movie' || kind === 'series';
    if (screen === 'player') return kind === 'movie' || kind === 'episode';
    return false;
  }

  // Whether cinema styling applies right now: the remembered preference, on an eligible
  // screen. Leaving for a live channel suspends it without forgetting the preference.
  function active(on, screen, kind) { return !!on && eligible(screen, kind); }

  function toggle(on) { return !on; }

  // How long the player OSD stays up: withButtons (the controls row has the focus) or plain.
  function osdMs(withButtons, cinemaOn) {
    return (cinemaOn ? CINEMA_OSD_MS : OSD_MS) * (withButtons ? 2 : 1);
  }

  // Add or remove the `cinema` class token, keeping every other class (hidden, is-movie, ...)
  // and never duplicating it. Screens rebuild their class strings in several places, so the
  // token is managed in one tested place.
  function className(base, on) {
    var parts = String(base || '').split(/\s+/), out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i] && parts[i] !== 'cinema') out.push(parts[i]);
    if (on) out.push('cinema');
    return out.join(' ');
  }

  var api = { KEY: KEY, OSD_MS: OSD_MS, CINEMA_OSD_MS: CINEMA_OSD_MS, eligible: eligible, active: active,
    toggle: toggle, osdMs: osdMs, className: className };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.cinema = api; }
})(this);
