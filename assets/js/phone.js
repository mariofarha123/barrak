const barrakPhone = (() => {
  const library = window.libphonenumber;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = (library?.getCountries() || []).map(code => ({
    code,
    label: `${names.of(code)} (+${library.getCountryCallingCode(code)})`
  })).sort((a, b) => a.label.localeCompare(b.label, 'en'));

  function field(container) {
    const country = container.querySelector('select');
    const input = container.querySelector('input');
    const prefix = container.querySelector('.phone-prefix');
    if (countries.length) {
      country.replaceChildren(...countries.map(({ code, label }) => new Option(label, code, code === 'LB', code === 'LB')));
    }

    function refresh() {
      prefix.textContent = `+${library?.getCountryCallingCode(country.value) || '961'}`;
      input.placeholder = country.value === 'LB' ? '71 234 567' : 'Local number';
    }

    function number() {
      if (!library) throw new Error('Phone validation could not load. Reload the page and try again.');
      const value = BARRAK.phoneText(input.value);
      const compact = value.replace(/[\s().-]/g, '');
      const text = compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
      const parsed = /^[+\d]+$/.test(text) && library.parsePhoneNumberFromString(text, {
        defaultCountry: country.value,
        extract: false
      });
      if (!parsed?.isValid() || !parsed.country) {
        throw new Error(`Enter a valid phone number for ${names.of(country.value)}.`);
      }
      if (parsed.country !== country.value) {
        throw new Error(`Choose ${names.of(parsed.country)} (+${parsed.countryCallingCode}) for this number.`);
      }
      return parsed.number;
    }

    country.addEventListener('change', refresh);
    refresh();
    return { country, input, number, refresh };
  }

  return { field };
})();
