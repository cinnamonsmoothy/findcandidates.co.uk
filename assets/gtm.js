// Loads the site's Google Tag Manager containers.
// Kept in a file rather than an inline snippet so the server's script-src 'self'
// policy does not need 'unsafe-inline'. Edit the IDs below to add or remove a container.
(function () {
  var containers = ['GTM-MZCVSFP4', 'GTM-TZDLQKVQ'];
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
  containers.forEach(function (id) {
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=' + id;
    document.head.appendChild(script);
  });
})();
