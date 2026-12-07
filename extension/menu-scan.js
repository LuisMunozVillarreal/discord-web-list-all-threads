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
    let interrupted = false, expectedEvent, control, activate, wake, pauseRequested = false;
    const inputs = new AbortController();
    const interrupt = event => {
      if (control && event.composedPath().includes(control) && (event.type === 'pointerdown' ||
          (event.type === 'keydown' && ['Enter',' '].includes(event.key)))) return;
      if (event !== expectedEvent && (event.isTrusted || event.type === 'contextmenu')) { interrupted = true; wake?.(); }
    };
    // An outside click could dismiss the native dialog before we resume.
    // Isolate only primary input on our own current Pause/Continue button.
    for (const type of ['pointerdown','pointerup','mousedown','mouseup','click']) {
      window.addEventListener(type, event => {
        if (!event.isTrusted || event.button !== 0 || !control || !event.composedPath().includes(control)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (type === 'click') activate();
      }, {capture:true, signal:inputs.signal});
    }
    for (const type of ['contextmenu', 'pointerdown', 'keydown', 'wheel', 'input']) {
      window.addEventListener(type, interrupt, {capture:true, passive:true, signal:inputs.signal});
    }
    function dispatch(row, event) {
      expectedEvent = event;
      try { row.dispatchEvent(event); } finally { expectedEvent = null; }
    }
    const valid = () => !interrupted && !signal.aborted && location.pathname === pathname && shown(dialog) && dialog.contains(search) && !search.value;
    const cards = () => [...dialog.querySelectorAll(cardSelector)].filter(el => shown(el) && titleOf(el));
    const rows = [], counts = {open:0, closed:0, unknown:0};
    const summary = () => `${counts.open} open, ${counts.closed} closed, ${counts.unknown} unknown`;
    const started = performance.now();
    let reason = 'no identifiable rows';
    const detail = () => `${summary()}; ${new Set(rows.map(row => row.name)).size} distinct open titles`;
    const elapsed = () => `${((performance.now()-started)/1000).toFixed(1)} s`;
    const checkpoint = async (why, row) => {
      const title = row && titleOf(row), name = title?.innerText, y = row && centerY(row);
      if (!title || !valid() || scroller.scrollTop !== top || menus().length) return false;
      await new Promise(resolve => {
        wake = resolve;
        signal.addEventListener('abort', wake, {once:true});
        control = report(`Partial: ${detail()}. Paused at ${why}; end not verified. Elapsed ${elapsed()}.`, rows,
          {label:'Continue scan'});
        activate = wake;
      });
      signal.removeEventListener('abort', wake); wake = control = null;
      pauseRequested = false;
      return valid() && !menus().length && scroller.scrollTop === top && innerScroller(row, dialog) === scroller &&
        titleOf(row) === title && title.innerText === name && centerY(row) === y;
    };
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
      windows: while (first && valid()) {
        // Allow scroll handlers to remount/recycle the virtualized window.
        if (scroller) { await pause(); await pause(); }
        if (!valid()) { reason = 'list changed'; break; }
        if (scroller && scroller.scrollTop !== top) {
          // A virtualizer can measure content above the viewport and compensate
          // the offset after our scroll. Require a contiguous, anchored window.
          const actual = scroller.scrollTop, shift = actual - top;
          if (!overlap || actual <= overlap.from || Math.abs(shift) >= frontier - top ||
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
        let advanced = false;
        for (const row of deck) {
          const box = row.getBoundingClientRect();
          const center = top + box.top + box.height / 2 - y0;
          // Partition overlap by viewport coordinates, never by title or recycled DOM identity.
          if (center < Math.max(top, frontier) || center >= bottom) continue;
          advanced = true;
          if (scroller && scroller.scrollTop !== top) { reason = 'list moved'; break windows; }
          const result = await probe(row, valid, dispatch);
          if (!result) { reason = 'menu not verified'; break windows; }
          counts[result.state]++;
          if (result.state === 'open') rows.push({name:result.name});
          if (result.stop) { reason = 'a menu left open (press Escape)'; break windows; }
        }
        if (!valid()) { reason = 'interrupted'; break; }
        if (!scroller) { reason = 'rendered boundary'; break; }
        control = report(`Reading channel threads: ${summary()}.`, [], {label:'Pause scan'});
        activate = () => { pauseRequested = true; };
        if (pauseRequested && !await checkpoint('your request', deck.findLast(row => {
          const y = centerY(row)-y0; return y >= 0 && y < scroller.clientHeight;
        }))) { reason = 'checkpoint changed'; break; }
        while (bottom >= scroller.scrollHeight) {
          // Give native pagination time to attach more rows. A quiet rendered
          // bottom is evidence about this view, not Discord's entire history.
          const tail = deck.at(-1), title = tail && titleOf(tail), name = title?.innerText;
          const height = scroller.scrollHeight, limit = performance.now() + 1500;
          do {
            await pause();
            if (!valid() || scroller.scrollTop !== top) { reason = 'list changed'; break windows; }
            if (scroller.scrollHeight > height) break;
            if (scroller.scrollHeight !== height || !title || titleOf(tail) !== title || title.innerText !== name ||
                cards().at(-1) !== tail) { reason = 'list changed'; break windows; }
          } while (performance.now() < limit);
          if (bottom >= scroller.scrollHeight) {
            const why = [...dialog.querySelectorAll('[aria-busy="true"],[role="progressbar"]')].some(shown)
              ? 'loading without progress' : 'the rendered bottom';
            if (!await checkpoint(why, tail)) { reason = 'checkpoint changed'; break windows; }
            // Recheck for a late append without reprocessing this window.
          }
        }
        if (!advanced && bottom < scroller.scrollHeight) { reason = 'no new rows'; break; }
        frontier = bottom;
        const next = Math.min(scroller.scrollHeight - scroller.clientHeight, top + Math.max(1, Math.floor(scroller.clientHeight * .75)));
        if (next <= top) { reason = 'no scroll progress'; break; }
        // Keep a witness in the part of this window the next one shares.
        const row = deck.findLast(row => {
          const center = top + centerY(row) - y0;
          return center >= next && center < bottom;
        });
        const title = row && titleOf(row);
        overlap = title && {row, title, name: title.innerText.trim(), from: top,
          expectedY: centerY(row) - (next - top)};
        top = next;
        scroller.scrollTop = top;
      }
    } finally {
      inputs.abort();
      if (scroller && valid() && scroller.scrollTop === top) scroller.scrollTop = original;
    }
    if (!signal.aborted && location.pathname === pathname) {
      const prefix = counts.open || counts.closed ? 'Partial' : 'Unknown';
      report(`${prefix}: ${detail()}. Stopped at ${reason}; this is not a channel total. Elapsed ${elapsed()}.`, rows);
    }
  };
})();
