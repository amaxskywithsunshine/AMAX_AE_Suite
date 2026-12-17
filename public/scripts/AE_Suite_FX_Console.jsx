/* Standalone After Effects hotkey script: opens the AE Productivity Suite FX-Console (strict ES3). */
(function () {
  try {
    var plugPlugLoaded = typeof CSXSEvent !== 'undefined';
    if (!plugPlugLoaded) {
      try {
        new ExternalObject('lib:PlugPlugExternalObject');
        plugPlugLoaded = typeof CSXSEvent !== 'undefined';
      } catch (extErr) {
        plugPlugLoaded = false;
      }
    }
    if (plugPlugLoaded) {
      var evt = new CSXSEvent();
      evt.type = 'com.ae.productivity.suite.fxconsole.open';
      evt.data = '{}';
      evt.dispatch();
    }
  } catch (err) {
    // Graceful no-crash fallback if PlugPlugExternalObject is unavailable
  }
})();
