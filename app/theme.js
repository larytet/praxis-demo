/* Colour theme before the first paint (spec UI-14): loaded in <head>, so the page never flashes in the wrong theme.
   Saved per browser in the app's state (localStorage). Light/dark: 'auto' follows the computer or browser, 'light' and 'dark'
   are an own choice. High contrast: 'auto' follows prefers-contrast: more or forced colours, 'on', 'off'. */
var RMTheme = (function () {
  var KEY = 'rm.app.state.v1', MODES = { light: 'light', paper: 'light', mint: 'light', sky: 'light', dark: 'dark', midnight: 'dark', graphite: 'dark', forest: 'dark' };
  var mq = function (q) { try { return window.matchMedia(q).matches; } catch (e) { return false; } };
  var T = {
    mode: function (id) { return MODES[id] || 'light'; },
    sysDark: function () { return mq('(prefers-color-scheme: dark)'); },
    sysHc: function () { return mq('(prefers-contrast: more)') || mq('(forced-colors: active)'); },
    // an old saved 'light' was only the default: it counts as not chosen
    migrate: function (S) {
      if (S.themePref !== 'auto' && S.themePref !== 'light' && S.themePref !== 'dark') {
        S.themePref = !MODES[S.theme] || S.theme === 'light' ? 'auto' : T.mode(S.theme);
        if (MODES[S.theme] && S.theme !== 'light') S[T.mode(S.theme) === 'dark' ? 'themeDark' : 'themeLight'] = S.theme;   // another stored theme is kept
      }
      if (S.contrast !== 'auto' && S.contrast !== 'on' && S.contrast !== 'off') S.contrast = 'auto';
      S.themeLight = MODES[S.themeLight] === 'light' ? S.themeLight : 'light';
      S.themeDark = MODES[S.themeDark] === 'dark' ? S.themeDark : 'dark';
      return S;
    },
    // the theme to show: the chosen light or dark theme, by the own choice or by the computer
    resolve: function (S) {
      var m = S.themePref === 'auto' ? (T.sysDark() ? 'dark' : 'light') : S.themePref;
      return m === 'dark' ? S.themeDark : S.themeLight;
    },
    hc: function (S) { return S.contrast === 'on' || (S.contrast === 'auto' && T.sysHc()); },
    paint: function (theme, hc) {
      var r = document.documentElement; r.dataset.theme = theme; r.dataset.mode = T.mode(theme);
      if (hc) r.setAttribute('data-hc', ''); else r.removeAttribute('data-hc');
    }
  };
  try {
    var raw = localStorage.getItem(KEY), S = raw ? JSON.parse(raw) : {};
    if (!S || typeof S !== 'object') S = {};
    T.migrate(S); T.paint(T.resolve(S), T.hc(S));
  } catch (e) { T.paint(T.sysDark() ? 'dark' : 'light', T.sysHc()); }
  return T;
})();
