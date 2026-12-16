/* Visual calibration (Settings > Display): one screen that draws the declared
 * visual system (js/core/calibration.js) so a minute on the real panel measures
 * overscan (safe-area frames), Arabic clipping (the type ladder and a fully
 * vocalised paragraph), panel black (the near-black ramp) and backdrop
 * sharpness (fine lines and small text over a gradient). Existing classes and
 * the declared palette / type scale only; the .cal-* rules in css/app.css are
 * layout, in the same values. Nothing here is stored and no key is taken:
 * Back returns to Settings, Green still searches, INFO explains the screen. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, t = ITV.i18n.t;
  var CAL = ITV.calibration;

  ITV.screens = ITV.screens || {};
  ITV.screens.calibration = function (app) {
    var el = D.h('div', 'scr scr-calibration');

    // Safe-area frames over everything: panel edge, then the overscan frames.
    // Each frame is labelled at its top-end corner, inside the frame, so a
    // cropped label says that frame is already outside the visible picture.
    CAL.FRAMES.forEach(function (pct) {
      var inset = CAL.frameInset(pct);
      var frame = D.h('div', 'cal-frame' + (pct ? '' : ' cal-frame-edge'));
      frame.style.left = inset.x + 'px'; frame.style.right = inset.x + 'px';
      frame.style.top = inset.y + 'px'; frame.style.bottom = inset.y + 'px';
      frame.appendChild(D.h('span', 'cal-frame-label',
        pct ? t('cal.framePct', { n: pct }) : t('cal.frameEdge')));
      el.appendChild(frame);
    });

    var head = D.h('div', 'cal-head');
    head.appendChild(D.h('div', 'browse-title', t('set.calibration')));
    head.appendChild(D.h('div', 'browse-sub', t('cal.intro')));
    el.appendChild(head);

    var left = D.h('div', 'cal-col cal-col-start');
    var right = D.h('div', 'cal-col cal-col-end');
    el.appendChild(left); el.appendChild(right);

    function section(col, titleKey) {
      var box = D.h('div', 'cal-section');
      box.appendChild(D.h('div', 'cal-section-title', t(titleKey)));
      col.appendChild(box);
      return box;
    }

    /* Type ladder: every declared size, Arabic and English on the same line,
       so clipping of hamzas / diacritics shows at the size it would happen. */
    var typeBox = section(left, 'cal.type');
    CAL.TYPE_SCALE.forEach(function (step) {
      var line = D.h('div', 'cal-type-line');
      var size = D.h('span', 'cal-type-size', String(step.px));
      size.setAttribute('dir', 'ltr');
      line.appendChild(size);
      var sample = D.h('span', 'cal-type-sample', 'نص عربي · ' + t('cal.sample'));
      sample.style.fontSize = step.px + 'px';
      line.appendChild(sample);
      line.appendChild(D.h('span', 'cal-type-role', t(step.role)));
      typeBox.appendChild(line);
    });

    /* Fully vocalised Arabic (always right-to-left, whatever the UI language)
       and an English pangram with digits, at body size. */
    var arBox = section(left, 'cal.sample');
    var ar = D.h('div', 'cal-para', t('cal.arabicText'));
    ar.setAttribute('dir', 'rtl'); ar.setAttribute('lang', 'ar');
    arBox.appendChild(ar);
    var en = D.h('div', 'cal-para', t('cal.englishText'));
    en.setAttribute('dir', 'ltr'); en.setAttribute('lang', 'en');
    arBox.appendChild(en);

    /* The focus treatment itself: a focused button (the real way back, so the
       ring is the app's own) beside a focused list row. */
    var focusBox = section(left, 'cal.focus');
    var focusRow = D.h('div', 'cal-focus-row');
    var btnEl = D.h('div', 'cal-focus-btn');
    focusRow.appendChild(btnEl);
    var rowSample = D.h('div', 'set-row vrow focused cal-row-sample');
    rowSample.appendChild(D.h('span', 'set-label', t('cal.focus')));
    focusRow.appendChild(rowSample);
    focusBox.appendChild(focusRow);
    focusBox.appendChild(D.h('div', 'cal-note', t('cal.focusNote')));
    var buttons = new UI.Buttons(btnEl);
    function buildButtons() {
      buttons.set([{ label: t('common.back'), primary: true, action: function () { app.back(); } }], true);
      buttons.setFocused(true);
    }

    /* Semantic palette: one swatch per meaning, name and hex beside it. */
    var palBox = section(right, 'cal.palette');
    var grid = D.h('div', 'cal-palette');
    CAL.PALETTE.forEach(function (c) {
      var cell = D.h('div', 'cal-swatch');
      var chip = D.h('span', 'cal-chip');
      chip.style.backgroundColor = c.hex;
      cell.appendChild(chip);
      cell.appendChild(D.h('span', 'cal-swatch-name', t(c.name)));
      var hex = D.h('span', 'cal-swatch-hex', c.hex);
      hex.setAttribute('dir', 'ltr');
      cell.appendChild(hex);
      grid.appendChild(cell);
    });
    palBox.appendChild(grid);

    /* Panel black: near-black steps that should stay just distinguishable. */
    var blackBox = section(right, 'cal.black');
    var ramp = D.h('div', 'cal-ramp');
    CAL.BLACK_RAMP.forEach(function (hex) {
      var step = D.h('span', 'cal-ramp-step');
      step.style.backgroundColor = hex;
      ramp.appendChild(step);
    });
    blackBox.appendChild(ramp);
    blackBox.appendChild(D.h('div', 'cal-note', t('cal.blackNote')));

    /* Backdrop sharpness: a gradient with fine lines and caption-size text
       over it, the way a title sits over its backdrop. */
    var sharpBox = section(right, 'cal.sharp');
    var sharp = D.h('div', 'cal-sharp');
    sharp.appendChild(D.h('div', 'cal-sharp-text', t('cal.sharpNote')));
    sharpBox.appendChild(sharp);

    el.appendChild(D.hintsFor('calibration'));

    return {
      el: el,
      enter: function () { buildButtons(); },
      focus: function () { buttons.setFocused(true); },
      blur: function () { buttons.setFocused(false); },
      key: function (k) {
        if (buttons.key(k)) return true;
        return k === 'LEFT' || k === 'RIGHT' || k === 'UP' || k === 'DOWN';
      },
      click: function (tg) { return buttons.click(tg); }
    };
  };
})(this);
