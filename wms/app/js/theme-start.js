// Runs before the page is drawn (a plain script in the head, not a module), so a visitor who chose light does not see
// the dark theme for a moment. Premium dark is the default; main.js applies the same rule once the app loads.
(function () {
  var light = false;
  try { light = localStorage.getItem('wms.theme') === 'light'; } catch (e) { /* private mode: dark */ }
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
})();
