// Connects the website to the shop's Google Sheet. Leave api empty for the browser preview.
// The /exec link is public by design: the script checks the admin password and customer PINs itself.
window.barrakConfig = {
  api: '',
  site: 'https://barrakdea.com/'
};
if (location.protocol === 'http:' && location.hostname === 'barrakdea.com') {
  location.replace(location.href.replace('http:', 'https:'));
}
