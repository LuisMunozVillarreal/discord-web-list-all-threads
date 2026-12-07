// The sampled popover has button cards, not navigable thread anchors.
const scanThreadCards = (() => {
  const cardSelector = 'div[role="button"][tabindex="0"]';
  const menus = () => [...document.querySelectorAll('[role="menu"]')].filter(shown);
  const pause = () => new Promise(resolve => setTimeout(resolve, 24));
  function shown(el) {
    return el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[hidden],[inert],[aria-hidden="true"]');
  }
  async function waitFor(check, valid) {
    const end = performance.now() + 500;
    do {
      if (!valid()) return null;
      const value = check();
      if (value) return value;
      await pause();
    } while (performance.now() < end);
    return null;
  }
  function titleOf(row) {
    const titles = [...row.querySelectorAll('h2 > span')].filter(el => shown(el) && el.closest(cardSelector) === row);
    return titles.length === 1 ? titles[0] : null;
  }
  async function probe(row, valid, dispatch) {
    if (!valid() || menus().length) return null;
    const title = titleOf(row);
    const name = title?.innerText.trim();
    if (!name) return {state: 'unknown'};
    const box = row.getBoundingClientRect();
    const x = Math.floor(box.left + box.width / 2), y = Math.floor(box.top + box.height / 2);
    if (!row.contains(document.elementFromPoint(x, y))) return {state: 'unknown'};
    const event = new MouseEvent('contextmenu', {view: window, bubbles:true, cancelable:true, button:2, clientX:x, clientY:y});
    dispatch(row, event); // target the card itself, never a link in its message preview
    const candidates = await waitFor(() => menus().length && menus(), valid);
    if (!event.defaultPrevented || candidates?.length !== 1) return null;
    const [menu] = candidates;
    const rect = menu.getBoundingClientRect();
    // Portaled menu: require a new, unique popup at this card's dispatch point.
    // A pre-existing, unrelated or ambiguous menu is neither read nor dismissed.
    if (x < rect.left-16 || x > rect.right+16 || y < rect.top-16 || y > rect.bottom+16) return null;
    const labels = [...menu.querySelectorAll('[role="menuitem"]')].filter(el => shown(el) && el.closest('[role="menu"]') === menu)
      .map(el => (el.getAttribute('aria-label') || el.innerText).trim());
    const close = labels.includes('Close Thread'), open = labels.includes('Open Thread');
    const sameTitle = () => titleOf(row) === title && title.innerText.trim() === name;
    let stable = sameTitle();
    // Discord aria-hides the underlying list while its portaled menu has focus.
    // Keep the original node; never recover by matching a replacement's text.
    const masked = !stable && title.closest('[aria-hidden="true"]') && title.isConnected &&
      title.closest(cardSelector) === row && title.innerText.trim() === name;
    menu.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', keyCode:27, bubbles:true, cancelable:true}));
    const dismissed = await waitFor(() => !menus().length, valid);
    if (masked && dismissed && valid()) stable = sameTitle();
    return {name, stop: !dismissed, state: stable && close !== open ? (close ? 'open' : 'closed') : 'unknown'};
  }
  function innerScroller(row, dialog) {
    for (let p = row.parentElement; p && p !== dialog; p = p.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }
  return async function scan(dialog, search, report, signal) {
    const pathname = location.pathname;
    let interrupted = false, expectedEvent;
    const inputs = new AbortController();
    const interrupt = event => {
      if (event !== expectedEvent && (event.isTrusted || event.type === 'contextmenu')) interrupted = true;
    };
    for (const type of ['contextmenu', 'pointerdown', 'keydown', 'wheel', 'input']) {
      window.addEventListener(type, interrupt, {capture:true, passive:true, signal:inputs.signal});
    }
    function dispatch(row, event) {
      expectedEvent = event;
      try { row.dispatchEvent(event); } finally { expectedEvent = null; }
    }
    const valid = () => !interrupted && !signal.aborted && location.pathname === pathname && shown(dialog) && !search.value;
    const cards = () => [...dialog.querySelectorAll(cardSelector)].filter(el => shown(el) && titleOf(el));
    const rows = [], states = [];
    const end = performance.now() + 8000;
    let reason = 'rendered boundary';
    const first = await waitFor(() => cards()[0], valid);
    const scroller = first && innerScroller(first, dialog);
    const original = scroller?.scrollTop;
    let top = 0, frontier = -Infinity, overlap;
    const centerY = row => {
      const box = row.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    try {
      if (scroller && valid() && !menus().length) scroller.scrollTop = 0;
      windows: for (let win = 0; first && valid(); win++) {
        // Allow scroll handlers to remount/recycle the virtualized window.
        if (scroller) { await pause(); await pause(); }
        if (!valid()) { reason = 'list changed'; break; }
        if (scroller && scroller.scrollTop !== top) {
          // A virtualizer can measure content above the viewport and compensate
          // the offset after our scroll. Require a contiguous, anchored window.
          const actual = scroller.scrollTop, shift = actual - top;
          if (!overlap || actual <= overlap.from || Math.abs(shift) >= frontier - top ||
              scroller.scrollHeight - overlap.height !== shift ||
              innerScroller(overlap.row, dialog) !== scroller || titleOf(overlap.row) !== overlap.title ||
              overlap.title.innerText.trim() !== overlap.name ||
              centerY(overlap.row) !== overlap.expectedY) { reason = 'list changed'; break; }
          frontier += shift;
          top = actual;
        }
        const deck = cards();
        if (scroller && deck.some(row => innerScroller(row, dialog) !== scroller)) { reason = 'ambiguous scroller'; break; }
        const y0 = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
        const bottom = scroller ? top + scroller.clientHeight : innerHeight;
        for (const row of deck) {
          const box = row.getBoundingClientRect();
          const center = top + box.top + box.height / 2 - y0;
          // Partition overlap by viewport coordinates, never by title or recycled DOM identity.
          if (center < Math.max(top, frontier) || center >= bottom) continue;
          if (states.length >= 24 || performance.now() >= end) { reason = 'scan budget'; break windows; }
          if (scroller && scroller.scrollTop !== top) { reason = 'list moved'; break windows; }
          const result = await probe(row, valid, dispatch);
          if (!result) { reason = 'menu not verified'; break windows; }
          states.push(result.state);
          if (result.state === 'open') rows.push({name:result.name});
          if (result.stop) { reason = 'a menu left open (press Escape)'; break windows; }
        }
        if (!scroller || bottom >= scroller.scrollHeight || !valid()) break;
        if (win >= 5) { reason = 'viewport budget'; break; }
        frontier = bottom;
        const next = Math.min(scroller.scrollHeight - scroller.clientHeight, top + Math.max(1, Math.floor(scroller.clientHeight * .75)));
        if (next <= top) break;
        // Keep a witness in the part of this window the next one shares.
        const row = deck.findLast(row => {
          const center = top + centerY(row) - y0;
          return center >= next && center < bottom;
        });
        const title = row && titleOf(row);
        overlap = title && {row, title, name: title.innerText.trim(), from: top,
          height: scroller.scrollHeight, expectedY: centerY(row) - (next - top)};
        top = next;
        scroller.scrollTop = top;
      }
    } finally {
      inputs.abort();
      if (scroller && valid() && scroller.scrollTop === top) scroller.scrollTop = original;
    }
    if (!signal.aborted && location.pathname === pathname) report(states.some(s => s !== 'unknown') ?
      `Partial: confirmed open titles at last read. Stopped at ${reason}; this is not a channel total.` :
      'Unknown: no unambiguous open or closed action could be verified.', rows);
  };
})();
