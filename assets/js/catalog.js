const barrakCatalog = (() => {
  const formatLbp = new Intl.NumberFormat('en', {
    style: 'currency', currency: 'LBP', currencyDisplay: 'code', maximumFractionDigits: 0
  });

  function customerCategory(entry, items) {
    return !entry.staffOnly && (!BARRAK.customCategory(entry.name) ||
      items.some(item => item.categoryId === entry.id && !item.hidden));
  }

  function showPrice(card, { price, currency, lbpPerUsd }, exchangeRate) {
    const labelUsd = card.querySelector('.item-price');
    card.querySelector('.item-prices').hidden = false;
    if (!BARRAK.hasPrice({ price, currency })) {
      labelUsd.textContent = 'Price unavailable';
      return;
    }
    labelUsd.textContent = new Intl.NumberFormat('en', {
      style: 'currency', currency, currencyDisplay: 'code'
    }).format(price);
    // Only the staff catalog has an LBP label; the customer menu shows USD alone.
    const label = card.querySelector('.item-price-lbp');
    if (!label) return;
    const rate = exchangeRate ?? lbpPerUsd;
    const equivalent = price * rate;
    label.hidden = !(currency === 'USD' && rate > 0 && Number.isFinite(equivalent));
    if (!label.hidden) {
      label.textContent = formatLbp.format(equivalent);
    }
  }

  // The chip row scrolls sideways without a visible scrollbar. Arrow buttons and an edge
  // fade appear only on a side with more chips to reach.
  function scroller(container) {
    const frame = document.createElement('div');
    frame.className = 'filter-scroller';
    container.before(frame);
    const arrow = (side, icon) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `filter-scroll filter-scroll-${side}`;
      button.tabIndex = -1;
      button.setAttribute('aria-hidden', 'true');
      button.innerHTML = `<i class="bi ${icon}"></i>`;
      button.hidden = true;
      return button;
    };
    const previous = arrow('start', 'bi-chevron-left');
    const next = arrow('end', 'bi-chevron-right');
    frame.append(previous, container, next);

    function update() {
      const end = container.scrollWidth - container.clientWidth;
      const atStart = container.scrollLeft <= 1;
      const atEnd = container.scrollLeft >= end - 1;
      previous.hidden = atStart;
      next.hidden = atEnd;
      frame.classList.toggle('fade-start', !atStart);
      frame.classList.toggle('fade-end', !atEnd);
    }

    function move(direction) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      container.scrollBy({ left: direction * container.clientWidth * 0.7, behavior: smooth ? 'smooth' : 'auto' });
    }

    previous.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    container.addEventListener('scroll', update, { passive: true });
    const sizes = new ResizeObserver(update);
    return () => {
      sizes.disconnect();
      sizes.observe(container);
      for (const chip of container.children) sizes.observe(chip);
      update();
    };
  }

  function filters(container, onChange) {
    let selected = '';
    const refreshScroller = scroller(container);

    function select(id) {
      selected = id;
      for (const button of container.querySelectorAll('button')) {
        const active = button.dataset.filter === id;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active);
      }
    }

    function fill(entries, allLabel = 'All') {
      const focused = container.contains(document.activeElement);
      container.replaceChildren(...[{ id: '', name: allLabel }, ...entries].map(({ id, name }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'nav-link';
        button.dataset.filter = id;
        button.textContent = name;
        button.addEventListener('click', () => {
          select(id);
          onChange(id);
        });
        return button;
      }));
      select(entries.some(entry => entry.id === selected) ? selected : '');
      if (focused) container.querySelector('.active')?.focus();
      refreshScroller();
    }

    return { fill, select, get value() { return selected; } };
  }

  // A row of stamp slots on a card. The newest stamp can slam down onto its empty slot.
  function stampSlots(progress, size = '', newest = false) {
    const row = document.createElement('span');
    row.className = `stamp-slots ${size}`.trim();
    row.style.setProperty('--stamp-columns', Math.min(progress.target, 10));
    row.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < progress.target; index += 1) {
      const slot = document.createElement('span');
      const filled = index < progress.stamps;
      const slam = filled && newest && index === progress.stamps - 1;
      slot.className = `stamp-slot${filled ? ' filled' : ''}${slam ? ' stamp-new' : ''}`;
      if (slam) slot.innerHTML = '<span class="stamp-mark"><i class="bi bi-cup-hot-fill"></i></span>';
      else if (filled) slot.innerHTML = '<i class="bi bi-cup-hot-fill"></i>';
      row.append(slot);
    }
    return row;
  }

  function photos(loadSource) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        loadPhoto(entry.target);
      }
    }, { rootMargin: '140px' });

    async function loadPhoto(frame) {
      const img = frame.querySelector('img');
      const placeholder = frame.querySelector('.photo-placeholder');
      const unavailable = () => {
        img.hidden = true;
        placeholder.querySelector('.placeholder-label').textContent = 'Photo unavailable';
      };
      try {
        const src = await loadSource(frame.dataset.photoReference);
        if (!frame.isConnected) return;
        img.addEventListener('load', () => {
          img.classList.add('is-loaded');
          placeholder.hidden = true;
          // The whole photo shows; a blurred copy fills the rest of the square frame.
          frame.style.setProperty('--photo-fill', `url("${src.replace(/"/g, '%22')}")`);
          frame.classList.add('has-photo');
        }, { once: true });
        img.addEventListener('error', unavailable, { once: true });
        img.hidden = false;
        img.src = src;
      } catch {
        unavailable();
      }
    }

    return observer;
  }

  return { customerCategory, filters, photos, showPrice, stampSlots };
})();
