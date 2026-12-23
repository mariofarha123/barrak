// Site-styled dropdowns for every <select> on the page. The native select stays in place and keeps
// its value, events and form behavior; a button and a list drawn in the site style replace how it
// looks. The list always opens below its button, and long lists get a search box.
const barrakSelect = (() => {
  const valueProperty = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const indexProperty = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  const controls = new WeakMap();
  const coarse = window.matchMedia('(pointer: coarse)');
  const searchFrom = 12;
  const roomNeeded = 220;
  let count = 0;
  let current;

  const fold = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function make(tag, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    return element;
  }

  function scrollParent(element) {
    for (let node = element.parentElement; node; node = node.parentElement) {
      const { overflowY } = getComputedStyle(node);
      if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
    }
    return document.scrollingElement;
  }

  function enhance(select) {
    if (!(select instanceof HTMLSelectElement) || select.multiple || select.size > 1) return undefined;
    if (controls.has(select)) return controls.get(select);
    const id = select.id || (select.id = `barrak-select-${++count}`);
    const short = select.dataset.display === 'short';
    const wrapper = make('div', 'bk-select');
    const button = make('button', `${select.className} bk-select-button`.trim());
    const value = make('span', 'bk-select-value');
    const menu = make('div', 'bk-select-menu');
    const list = make('ul', 'bk-select-list');
    const empty = make('p', 'bk-select-empty');
    let searchBox;
    let search;
    let active = -1;
    let typed = '';
    let typedAt = 0;

    button.type = 'button';
    button.id = `${id}-button`;
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `${id}-list`);
    if (select.required) button.setAttribute('aria-required', 'true');
    if (select.hasAttribute('aria-describedby')) button.setAttribute('aria-describedby', select.getAttribute('aria-describedby'));
    button.append(value);
    list.id = `${id}-list`;
    list.tabIndex = -1;
    list.setAttribute('role', 'listbox');
    empty.textContent = 'No matches';
    empty.hidden = true;
    menu.hidden = true;
    menu.append(list, empty);

    const label = select.labels?.[0];
    if (label) {
      label.id ||= `${id}-label`;
      button.setAttribute('aria-labelledby', label.id);
      list.setAttribute('aria-labelledby', label.id);
      for (const each of select.labels) {
        each.addEventListener('click', event => {
          event.preventDefault();
          button.focus();
        });
      }
    } else if (select.hasAttribute('aria-label')) {
      button.setAttribute('aria-label', select.getAttribute('aria-label'));
      list.setAttribute('aria-label', select.getAttribute('aria-label'));
    }

    select.before(wrapper);
    wrapper.append(button, select, menu);
    select.classList.add('bk-select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const items = () => Array.from(list.children);
    const searchable = () => select.dataset.search !== 'off' && select.options.length > searchFrom;
    const enabled = item => item && item.getAttribute('aria-disabled') !== 'true';

    function sync() {
      const option = select.options[select.selectedIndex];
      value.textContent = option ? (short && option.dataset.short) || option.text : '';
      button.title = short && option ? option.text : '';
      button.classList.toggle('bk-select-placeholder', Boolean(select.required && (!option || option.value === '')));
      button.disabled = select.disabled;
      wrapper.hidden = select.hidden;
      if (!menu.hidden) {
        const index = items()[active]?.dataset.index;
        render();
        setActive(items().findIndex(item => item.dataset.index === index), false);
      }
    }

    function render() {
      const query = search && !searchBox.hidden ? fold(search.value.trim()) : '';
      const rows = [];
      Array.from(select.options).forEach((option, index) => {
        if (option.hidden || (query && !fold(option.text).includes(query))) return;
        const item = make('li', 'bk-select-option');
        item.id = `${id}-option-${index}`;
        item.dataset.index = index;
        item.setAttribute('role', 'option');
        const selected = index === select.selectedIndex;
        item.setAttribute('aria-selected', String(selected));
        if (option.disabled) item.setAttribute('aria-disabled', 'true');
        const text = make('span');
        text.textContent = option.text;
        item.append(text);
        if (selected) {
          const check = make('i', 'bi bi-check2');
          check.setAttribute('aria-hidden', 'true');
          item.append(check);
        }
        rows.push(item);
      });
      list.replaceChildren(...rows);
      empty.hidden = rows.length > 0;
      active = -1;
    }

    function reveal(item, center) {
      if (!item) return;
      if (center) {
        list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
        return;
      }
      const top = item.offsetTop;
      const bottom = top + item.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }

    function setActive(position, scroll = true) {
      const all = items();
      all[active]?.classList.remove('active');
      active = all[position] ? position : -1;
      const item = all[active];
      for (const owner of [button, search]) {
        if (!owner) continue;
        if (item) owner.setAttribute('aria-activedescendant', item.id);
        else owner.removeAttribute('aria-activedescendant');
      }
      if (!item) return;
      item.classList.add('active');
      if (scroll) reveal(item, false);
    }

    function nearestEnabled(position, direction) {
      const all = items();
      if (!all.length) return -1;
      const start = Math.max(0, Math.min(position, all.length - 1));
      for (const step of [direction, -direction]) {
        for (let index = start; index >= 0 && index < all.length; index += step) {
          if (enabled(all[index])) return index;
        }
      }
      return -1;
    }

    function step(amount) {
      const from = active < 0 ? (amount > 0 ? -1 : items().length) : active;
      setActive(nearestEnabled(from + amount, amount > 0 ? 1 : -1));
    }

    function place() {
      const box = button.getBoundingClientRect();
      const edge = 8;
      const width = Math.min(Math.max(box.width, short ? 264 : 0), window.innerWidth - edge * 2);
      menu.style.width = `${width}px`;
      menu.style.left = `${Math.max(edge, Math.min(box.left, window.innerWidth - width - edge))}px`;
      menu.style.top = `${box.bottom + 6}px`;
      const chrome = searchBox && !searchBox.hidden ? searchBox.offsetHeight + 6 : 0;
      const room = window.innerHeight - box.bottom - 6 - edge - 14 - chrome;
      list.style.maxHeight = `${Math.max(132, Math.min(320, room))}px`;
    }

    function onScroll(event) {
      if (!menu.contains(event.target)) place();
    }

    function outside(event) {
      if (!wrapper.contains(event.target)) close(false);
    }

    function open({ query = '' } = {}) {
      if (!menu.hidden || button.disabled) return;
      current?.close(false);
      current = control;
      if (searchable()) {
        if (!searchBox) {
          searchBox = make('div', 'bk-select-search');
          const icon = make('i', 'bi bi-search');
          icon.setAttribute('aria-hidden', 'true');
          search = make('input');
          search.type = 'search';
          search.autocomplete = 'off';
          search.spellcheck = false;
          search.setAttribute('aria-controls', list.id);
          search.setAttribute('aria-autocomplete', 'list');
          search.setAttribute('role', 'combobox');
          search.setAttribute('aria-expanded', 'true');
          searchBox.append(icon, search);
          menu.prepend(searchBox);
          search.addEventListener('keydown', keys);
          search.addEventListener('input', event => {
            event.stopPropagation();
            render();
            list.scrollTop = 0;
            setActive(nearestEnabled(0, 1), false);
          });
          search.addEventListener('change', event => event.stopPropagation());
        }
        search.placeholder = select.dataset.searchLabel || 'Search';
        search.setAttribute('aria-label', search.placeholder);
        search.value = query;
        searchBox.hidden = false;
      } else if (searchBox) searchBox.hidden = true;

      // The list only ever opens downward, so make room under the button first when the page can scroll.
      const below = window.innerHeight - button.getBoundingClientRect().bottom;
      if (below < roomNeeded) scrollParent(wrapper).scrollBy({ top: roomNeeded - below, behavior: 'instant' });

      render();
      menu.hidden = false;
      wrapper.classList.add('open');
      button.setAttribute('aria-expanded', 'true');
      place();
      const selected = items().findIndex(item => item.getAttribute('aria-selected') === 'true');
      setActive(selected >= 0 ? selected : nearestEnabled(0, 1), false);
      reveal(items()[active], true);
      if (search && !searchBox.hidden && (query || !coarse.matches)) search.focus();
      document.addEventListener('pointerdown', outside, true);
      window.addEventListener('resize', place);
      window.addEventListener('scroll', onScroll, true);
    }

    function close(focusButton) {
      if (menu.hidden) return;
      menu.hidden = true;
      wrapper.classList.remove('open');
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-activedescendant');
      if (current === control) current = undefined;
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      if (focusButton) button.focus({ preventScroll: true });
    }

    function choose(index, closeMenu = true) {
      const option = select.options[index];
      if (!option || option.disabled) return;
      const changed = select.selectedIndex !== index;
      indexProperty.set.call(select, index);
      sync();
      if (closeMenu) close(true);
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    function pick() {
      const item = items()[active];
      if (enabled(item)) choose(Number(item.dataset.index));
    }

    function typeAhead(key, isOpen) {
      const now = Date.now();
      typed = now - typedAt > 700 ? key : typed + key;
      typedAt = now;
      const text = fold(typed);
      const options = Array.from(select.options);
      const start = isOpen ? Number(items()[active]?.dataset.index ?? -1) : select.selectedIndex;
      const offset = typed.length > 1 ? 0 : 1;
      for (let step = 0; step < options.length; step += 1) {
        const index = (start + offset + step + options.length) % options.length;
        const option = options[index];
        if (option.disabled || option.hidden || !fold(option.text).startsWith(text)) continue;
        if (isOpen) setActive(items().findIndex(item => Number(item.dataset.index) === index));
        else choose(index, false);
        return;
      }
    }

    function keys(event) {
      const isOpen = !menu.hidden;
      const inSearch = event.currentTarget === search;
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
          event.preventDefault();
          if (!isOpen) open();
          else if (event.altKey) close(true);
          else step(event.key === 'ArrowDown' ? 1 : -1);
          return;
        case 'PageDown':
        case 'PageUp':
          if (!isOpen) return;
          event.preventDefault();
          step(event.key === 'PageDown' ? 8 : -8);
          return;
        case 'Home':
        case 'End':
          if (!isOpen || inSearch) return;
          event.preventDefault();
          setActive(event.key === 'Home' ? nearestEnabled(0, 1) : nearestEnabled(items().length - 1, -1));
          return;
        case 'Enter':
          event.preventDefault();
          if (isOpen) pick();
          else open();
          return;
        case ' ':
          if (inSearch) return;
          event.preventDefault();
          if (isOpen) pick();
          else open();
          return;
        case 'Escape':
          if (!isOpen) return;
          event.preventDefault();
          event.stopPropagation();
          close(true);
          return;
        case 'Tab':
          if (isOpen) close(false);
          return;
        default:
      }
      if (inSearch || event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      if (searchable()) {
        event.preventDefault();
        if (isOpen) {
          search.focus();
          search.value += event.key;
          search.dispatchEvent(new Event('input'));
        } else open({ query: event.key });
        return;
      }
      typeAhead(event.key, isOpen);
    }

    button.addEventListener('click', () => {
      if (menu.hidden) open();
      else close(true);
    });
    button.addEventListener('keydown', keys);
    button.addEventListener('keyup', event => { if (event.key === ' ') event.preventDefault(); });
    button.addEventListener('focus', sync);
    // Keep focus where it is while an option is pressed, so the list does not close before the click.
    menu.addEventListener('mousedown', event => {
      if (event.target !== search) event.preventDefault();
    });
    list.addEventListener('click', event => {
      const item = event.target.closest('.bk-select-option');
      if (enabled(item)) choose(Number(item.dataset.index));
    });
    list.addEventListener('mousemove', event => {
      const item = event.target.closest('.bk-select-option');
      const position = items().indexOf(item);
      if (position >= 0 && position !== active && enabled(item)) setActive(position, false);
    });
    wrapper.addEventListener('focusout', event => {
      if (!menu.hidden && event.relatedTarget && !wrapper.contains(event.relatedTarget)) close(false);
    });
    select.addEventListener('change', sync);
    select.form?.addEventListener('reset', () => setTimeout(sync));
    new MutationObserver(sync).observe(select, {
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'label', 'selected', 'value'],
      characterData: true,
      childList: true,
      subtree: true
    });
    // Code that sets the value directly does not fire events, so the shown value follows these setters too.
    for (const [name, property] of [['value', valueProperty], ['selectedIndex', indexProperty]]) {
      Object.defineProperty(select, name, {
        configurable: true,
        get() { return property.get.call(this); },
        set(next) {
          property.set.call(this, next);
          sync();
        }
      });
    }

    const control = { button, close, open, select, sync };
    controls.set(select, control);
    sync();
    return control;
  }

  function enhanceAll(root = document) {
    root.querySelectorAll('select').forEach(enhance);
  }

  function start() {
    enhanceAll();
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches('select')) enhance(node);
          else enhanceAll(node);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  return { enhance, enhanceAll };
})();
