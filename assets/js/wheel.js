// Draws the Barrak prize wheel as SVG and spins it to a slice chosen by the server.
const barrakWheel = (() => {
  const svgNS = 'http://www.w3.org/2000/svg';
  const prizeColors = ['#9c2f35', '#44584e', '#742229', '#6a7b73'];
  const noPrizeColor = '#f6eada';
  // After a spin the other slices fade to pale tints; their names then turn this dark ink to stay readable.
  const fadedInk = { '#9c2f35': '#742229', '#44584e': '#44584e', '#742229': '#742229', '#6a7b73': '#44584e', [noPrizeColor]: '#742229' };
  const rim = 47;
  const hub = 12;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function element(name, attributes = {}) {
    const node = document.createElementNS(svgNS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  function point(radius, angle) {
    const radians = angle * Math.PI / 180;
    return [50 + radius * Math.cos(radians), 50 + radius * Math.sin(radians)];
  }

  function slicePath(start, end) {
    const [x1, y1] = point(rim, start);
    const [x2, y2] = point(rim, end);
    const large = end - start > 180 ? 1 : 0;
    return `M50 50 L${x1} ${y1} A${rim} ${rim} 0 ${large} 1 ${x2} ${y2} Z`;
  }

  // A name's width in em, letter by letter (Montserrat bold): capitals, digits, signs and m/w are wider.
  function textWidth(line) {
    let width = 0;
    for (const char of line) width += char === ' ' ? 0.28 : /[mw]/.test(char) ? 0.85 : /[a-z]/.test(char) ? 0.6 : 0.74;
    return width;
  }

  // A name split onto two lines at the space nearest the middle, or null for a single word.
  function twoLines(label) {
    if (!label.includes(' ')) return null;
    const middle = label.length / 2;
    let split = -1;
    for (let index = 0; index < label.length; index += 1) {
      if (label[index] === ' ' && (split < 0 || Math.abs(index - middle) < Math.abs(split - middle))) split = index;
    }
    return [label.slice(0, split), label.slice(split + 1)];
  }

  // Prize slices take turns through the brand colours; "no prize" slices are cream.
  function fills(slices) {
    let prizeIndex = 0;
    return slices.map(slice => slice.win ? prizeColors[prizeIndex++ % prizeColors.length] : noPrizeColor);
  }

  function normalize(degrees) {
    return ((degrees % 360) + 360) % 360;
  }

  function create(container, slices) {
    const count = slices.length;
    const step = 360 / count;
    // Every slice uses one text size so the wheel reads evenly. Each name gets the largest size it can
    // (on one line or two), the smallest of those is used for all, and a name wraps only when it must.
    const width = 2 * Math.PI * 31 / count;
    const fit = lines => Math.min(5.2, 26.5 / Math.max(...lines.map(textWidth)), width / (lines.length * 1.3));
    const size = Math.min(...slices.map(slice => {
      const split = twoLines(slice.label);
      return Math.max(fit([slice.label]), split ? fit(split) : 0);
    }));
    const svg = element('svg', { viewBox: '-3 -5 106 108', class: 'prize-wheel', role: 'img' });
    svg.setAttribute('aria-label', `Prize wheel: ${slices.map(slice => slice.label).join(', ')}`);
    const rotor = element('g', { class: 'prize-wheel-rotor' });
    const colors = fills(slices);
    const groups = slices.map((slice, index) => {
      const center = -90 + index * step;
      const fill = colors[index];
      const group = element('g', { class: 'prize-wheel-slice' });
      group.dataset.sliceId = slice.id;
      group.append(element('path', {
        d: count === 1 ? `M50 ${50 - rim} A${rim} ${rim} 0 1 1 49.99 ${50 - rim} Z` : slicePath(center - step / 2, center + step / 2),
        fill, stroke: '#fffefa', 'stroke-width': '0.5', 'stroke-linejoin': 'round'
      }));
      const lines = fit([slice.label]) >= size ? [slice.label] : twoLines(slice.label);
      const text = element('text', {
        transform: `rotate(${center} 50 50)`,
        x: 50 + rim - 7.5, y: 50, 'text-anchor': 'end', 'dominant-baseline': 'central',
        'font-size': size.toFixed(2), 'font-weight': '700', 'font-family': 'Montserrat, system-ui, sans-serif',
        fill: slice.win ? '#fffefa' : '#742229'
      });
      text.style.setProperty('--faded-ink', fadedInk[fill]);
      lines.forEach((line, row) => {
        const span = element('tspan', { x: 50 + rim - 7.5, dy: row ? (size * 1.15).toFixed(2) : (-(lines.length - 1) * size * 0.575).toFixed(2) });
        span.textContent = line;
        text.append(span);
      });
      group.append(text);
      rotor.append(group);
      return group;
    });
    svg.append(
      element('circle', { cx: 50, cy: 50, r: rim, fill: '#fffefa' }),
      rotor,
      element('circle', { cx: 50, cy: 50, r: rim + 1.5, fill: 'none', stroke: '#742229', 'stroke-width': '3' }),
      element('circle', { cx: 50, cy: 50, r: hub, fill: '#fffefa', stroke: '#742229', 'stroke-width': '1.4' }),
      element('circle', { cx: 50, cy: 50, r: hub - 3.6, fill: '#f6eada' })
    );
    const pointer = element('g', { class: 'prize-wheel-pointer' });
    // A pin: round head above the rim, tip pointing into the winning slice.
    pointer.append(
      element('path', {
        d: 'M50 8.6 L46.19 2.98 A4.6 4.6 0 1 1 53.81 2.98 Z', fill: '#742229', stroke: '#fffefa', 'stroke-width': '1', 'stroke-linejoin': 'round'
      }),
      element('circle', { cx: 50, cy: 0.4, r: 1.6, fill: '#fffefa' })
    );
    svg.append(pointer);
    container.replaceChildren(svg);

    let rotation = 0;
    let running = false;
    let turning = false;
    let speed = 0;
    const cruise = 560;
    let highlighted = '';

    function turn(degrees) {
      rotor.setAttribute('transform', `rotate(${degrees} 50 50)`);
    }

    function restingAngle(index) {
      return normalize(-index * step);
    }

    function highlight(sliceId) {
      highlighted = sliceId;
      groups.forEach(group => group.classList.toggle('is-winner', group.dataset.sliceId === sliceId));
    }

    // Shows a slice under the pointer without spinning.
    function show(sliceId) {
      if (sliceId && sliceId === highlighted) return;
      const index = Math.max(0, slices.findIndex(slice => slice.id === sliceId));
      rotation = restingAngle(index);
      turn(rotation);
      highlight(sliceId);
    }

    // Turns steadily while the server picks the result, so the wheel answers the tap at once.
    function start() {
      if (running || turning || reducedMotion.matches) return;
      highlight('');
      let last;
      function frame(time) {
        if (!turning) return;
        const elapsed = Math.min(time - (last ?? time), 50);
        last = time;
        speed = Math.min(cruise, speed + cruise * elapsed / 350);
        rotation = normalize(rotation + speed * elapsed / 1000);
        turn(rotation);
        flick(rotation);
        window.requestAnimationFrame(frame);
      }
      speed = 0;
      turning = true;
      window.requestAnimationFrame(frame);
    }

    function stop() {
      turning = false;
      pointer.setAttribute('transform', '');
    }

    // The pointer flicks as each divider passes under it.
    function flick(angle) {
      const phase = normalize(angle + step / 2) % step;
      const kick = -14 * Math.max(0, 1 - phase / Math.min(6, step / 3));
      pointer.setAttribute('transform', `rotate(${kick.toFixed(2)} 50 0.4)`);
    }

    function spinTo(sliceId) {
      const index = slices.findIndex(slice => slice.id === sliceId);
      if (index < 0 || running) {
        stop();
        return Promise.resolve();
      }
      const moving = turning && speed > 0;
      stop();
      highlight('');
      const start = rotation;
      const offset = (Math.random() - 0.5) * step * 0.5;
      const distance = 360 * (moving ? 1 : 6) + normalize(restingAngle(index) + offset - start);
      rotation = normalize(start + distance);
      if (reducedMotion.matches) {
        turn(rotation);
        highlight(sliceId);
        return Promise.resolve();
      }
      running = true;
      // From a moving start the slow-down begins at the current speed; the curve starts at four times its average.
      const windup = moving ? 0 : 200;
      const duration = moving ? 4000 * distance / speed : 4600;
      const back = moving ? 0 : 8;
      return new Promise(resolve => {
        let began;
        function frame(time) {
          began ??= time;
          const elapsed = time - began;
          const pull = back * (1 - Math.cos((windup ? Math.min(elapsed / windup, 1) : 0) * Math.PI)) / 2;
          const progress = Math.min(Math.max(elapsed - windup, 0) / duration, 1);
          const eased = 1 - (1 - progress) ** 4;
          const settle = progress > 0.86 ? Math.sin((progress - 0.86) / 0.14 * Math.PI) * 1.6 : 0;
          const angle = start - pull + (distance + back) * eased + settle;
          turn(angle);
          if (progress < 1) {
            flick(angle);
            window.requestAnimationFrame(frame);
            return;
          }
          turn(rotation);
          pointer.setAttribute('transform', '');
          running = false;
          highlight(sliceId);
          resolve();
        }
        window.requestAnimationFrame(frame);
      });
    }

    return { svg, show, start, stop, spinTo, highlight, get spinning() { return running; } };
  }

  return { create, fills };
})();
