(() => {
  const root = new URL('../../', document.currentScript.src);
  const current = new URL(location.href);
  if (!current.pathname.startsWith(root.pathname)) return;
  let category;
  try {
    category = decodeURIComponent(current.pathname.slice(root.pathname.length)).replace(/\/$/, '');
  } catch {
    return;
  }
  if (!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(category)) return;
  root.search = current.search;
  root.hash = current.hash;
  root.searchParams.set('category-path', category);
  location.replace(root.href);
})();
