// Connects the website to the shop's Google Sheet. Leave api empty for the browser preview.
// The /exec link is public by design: the script checks the admin password and customer PINs itself.
window.barrakConfig = {
  api: 'https://script.google.com/macros/s/AKfycbzcs4mNXjjZhzX1W7vmjUg-YSBqrm5jIoELpubphhjWnwRGCCwUMjHf526Hbr-o4ndG/exec',
  site: 'https://barrakdea.com/'
};
if (location.protocol === 'http:' && location.hostname === 'barrakdea.com') {
  location.replace(location.href.replace('http:', 'https:'));
}
