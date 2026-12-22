const barrakCatalog = (() => {
  const formatLbp = new Intl.NumberFormat('en', {
    style: 'currency', currency: 'LBP', currencyDisplay: 'code', maximumFractionDigits: 0
  });

  function showPrice(card, { price, currency, lbpPerUsd }, exchangeRate) {
    if (!Number.isFinite(price) || price < 0 || !/^[A-Z]{3}$/.test(currency)) return;
    card.querySelector('.item-price').textContent = new Intl.NumberFormat('en', {
      style: 'currency', currency, currencyDisplay: 'code'
    }).format(price);
    card.querySelector('.item-prices').hidden = false;
    const rate = exchangeRate ?? lbpPerUsd;
    const equivalent = price * rate;
    const label = card.querySelector('.item-price-lbp');
    label.hidden = !(currency === 'USD' && rate > 0 && Number.isFinite(equivalent));
    if (!label.hidden) {
      label.textContent = formatLbp.format(equivalent);
    }
  }

  function filters(container, onChange) {
    let selected = '';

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
    }

    return { fill, select, get value() { return selected; } };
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

  return { filters, photos, showPrice };
})();
