/* Standalone After Effects hotkey script: centers selected layers to composition (strict ES3). */
(function () {
  try {
    if (
      typeof $ !== 'undefined' &&
      $ &&
      $.global &&
      typeof $.global.fastLayer_alignLayersGrid === 'function'
    ) {
      $.global.fastLayer_alignLayersGrid('comp', 'mc');
    }
  } catch (err) {
    // Graceful no-crash fallback if panel JSX has not yet been evaluated
  }
})();
