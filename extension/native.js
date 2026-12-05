// Isolated content-script world. Read the native UI only after a channel action.
const nativeThreads = (() => {
  const visible = el => !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
    el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const searchSelector = 'input[role="searchbox"][aria-label="Search for Thread Name"]';
  function observedSearch(el) {
    if (!el?.matches('[role="dialog"]')) return null;
    const heading = [...el.querySelectorAll('h1')].some(h => visible(h) && h.innerText.trim() === 'Threads');
    const searches = [...el.querySelectorAll(searchSelector)].filter(visible);
    return heading && searches.length === 1 ? searches[0] : null;
  }
  function dialogs() {
    const named = '[role="dialog"][aria-label="Threads"]';
    const panels = [...document.querySelectorAll('[role="dialog"]')].filter(d => visible(d) && (d.matches(named) || observedSearch(d)));
    // Some builds show a popover instead of a named dialog. Recognize the
    // search header so a second read won't toggle it shut. Never extract rows
    // from a guessed ancestor of this header.
    for (const input of document.querySelectorAll('input[placeholder="Search for Thread Name"]')) {
      if (panels.some(p => p.contains(input)) || !visible(input)) continue;
      const header = input.parentElement;
      if ([...header.querySelectorAll('h1,h2,h3,[role="heading"]')].some(h => h.innerText === 'Threads') &&
          [...header.querySelectorAll('button,[role="button"]')].some(b => b.innerText === 'Create')) panels.push(input);
    }
    return panels;
  }
  function snapshot(dialog, report) {
    const [, , guild, channel] = location.pathname.split('/');
    const rows = new Map();
    const archivedLinks = dialog?.querySelectorAll('[aria-label="Archived threads" i] a[href], [data-archived="true"] a[href], a[href][data-archived="true"]') ?? [];
    const archived = new Set([...archivedLinks].map(link => link.origin + link.pathname));
    // A joined section is not an active section. Never inherit a section's
    // status across nested groups or treat links in row previews as row links.
    const lists = dialog?.querySelectorAll(':scope > section:is([aria-label="Active threads" i],[aria-label="Open threads" i])') ?? [];
    for (const list of lists) {
      for (const link of list.querySelectorAll(':scope > a[href]')) {
        if (archived.has(link.origin + link.pathname) || !visible(link) || link.origin !== location.origin || link.search || link.hash) continue;
        const match = /^\/channels\/(\d+)\/(\d+)$/.exec(link.pathname);
        const name = link.innerText.trim();
        if (!name || !match || match[1] !== guild || match[2] === channel || rows.has(match[2])) continue;
        rows.set(match[2], {name, href: location.origin + link.pathname});
      }
    }
    report(rows.size ? 'Partial: verified open links in the rendered channel list at last read.' :
      'Unknown: joined membership does not establish open status. No verified open links in this view.', [...rows.values()]);
  }
  const panelRoutes = new WeakMap();
  function read(report, signal) {
    const route = location.pathname;
    function scan(opened) {
      const panels = dialogs();
      if (panels.length === 1 && opened) panelRoutes.set(panels[0], route);
      if (panels.length === 1 && panelRoutes.get(panels[0]) !== route) {
        report('Unknown: close the existing Threads panel and read this channel again.');
        return;
      }
      const dialog = panels.length === 1 ? panels[0] : null;
      const search = observedSearch(dialog);
      if (search) scanThreadCards(dialog, search, report, signal);
      else snapshot(dialog, report);
    }
    if (dialogs().length) { scan(); return; }
    const buttons = [...document.querySelectorAll('div[role="button"][aria-label="Threads"][aria-expanded], :is(header, [role="toolbar"]) :is(button,[role="button"])[aria-label="Threads"]')]
      .filter(visible);
    if (buttons.length !== 1 || buttons[0].matches(':disabled,[aria-disabled="true"],[aria-expanded="true"]')) {
      report('Unknown: cannot identify the current channel’s Threads control.');
      return;
    }
    report('Opening Discord’s Threads panel…');
    function finish() { observer.disconnect(); clearTimeout(timeout); }
    const observer = new MutationObserver(() => {
      if (dialogs().length) { finish(); scan(true); }
    });
    const timeout = setTimeout(() => { finish(); scan(true); }, 2000);
    signal.addEventListener('abort', finish, {once: true});
    observer.observe(document.body, {subtree: true, childList: true, attributes: true});
    buttons[0].click();
  }
  return {read};
})();
