(() => {
  const currentGuild = () => /^\/channels\/(\d+)(?:\/|$)/.exec(location.pathname)?.[1];
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const host = element('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = element('style', `
    :host { all:initial; position:fixed; right:1rem; bottom:1rem; z-index:2147483646;
      font:14px/1.45 system-ui; color:#f1f2f5; color-scheme:dark }
    button { font:inherit; color:inherit; border:1px solid #626778; border-radius:6px;
      padding:.4rem .8rem; background:#282a34; cursor:pointer }
    section.panel { margin-bottom:.5rem; width:min(20rem,85vw); max-height:65vh; overflow:auto;
      box-sizing:border-box; padding:1rem; border:1px solid #626778; border-radius:8px; background:#202127 }
    button.toggle { display:block; margin-left:auto } h2 { margin:0 0 .5rem } h3 { margin:.75rem 0 .2rem }
    a { color:#a9c7ff; display:block; padding:.2rem 0 } h3,a { overflow-wrap:anywhere }
  `);
  const toggle = element('button', 'Open threads');
  toggle.className = 'toggle';
  toggle.setAttribute('aria-controls', 'threads-panel');
  const panel = element('section');
  panel.id = 'threads-panel';
  panel.className = 'panel';
  panel.setAttribute('aria-label', 'Discord Web List All Threads');
  const channelRead = element('button', 'Read channel threads');
  const refresh = element('button', 'Server list (companion)');
  const results = element('div');
  results.setAttribute('aria-live', 'polite');
  panel.append(element('h2', 'Discord Web List All Threads'), channelRead, refresh, results);
  root.append(style, panel, toggle);
  panel.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');

  const errors = {
    pair: 'Pair in extension options, then refresh.',
    auth: 'Pairing rejected. Pair again in extension options.',
    invalid: 'The companion returned invalid thread data.',
    unavailable: 'Cannot load threads. Check the local companion and refresh.',
  };
  let guild;
  let path;
  const channelRoute = () => /^\/channels\/\d+\/\d+\/?$/.test(location.pathname);
  let serverMode = false;
  let nativeRead;
  let sequence = 0;
  async function load() {
    const ticket = ++sequence;
    const requestedGuild = guild;
    results.textContent = 'Loading threads…';
    let reply;
    try { reply = await chrome.runtime.sendMessage({type: 'list', guild}); } catch { /* worker unavailable */ }
    if (ticket !== sequence || currentGuild() !== requestedGuild) return;
    if (!reply?.threads) {
      results.textContent = errors[reply?.error] || errors.unavailable;
      return;
    }
    const groups = new Map();
    for (const thread of reply.threads) {
      if (!groups.has(thread.parent_id)) {
        const section = element('section');
        section.setAttribute('aria-label', thread.parent_name);
        section.append(element('h3', thread.parent_name));
        groups.set(thread.parent_id, section);
      }
      const link = element('a', thread.name);
      link.href = `https://discord.com/channels/${requestedGuild}/${thread.id}`;
      groups.get(thread.parent_id).append(link);
    }
    results.replaceChildren(...groups.values());
    if (!groups.size) results.textContent = 'No open threads in this server.';
  }
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    serverMode = false;
    nativeRead?.abort();
    ++sequence;
    results.replaceChildren();
  });
  channelRead.addEventListener('click', event => {
    if (!event.isTrusted || panel.hidden || !channelRoute()) return;
    ++sequence;
    serverMode = false;
    nativeRead?.abort();
    nativeRead = new AbortController();
    nativeThreads.read((status, rows = [], action) => {
      results.replaceChildren(element('p', status), ...rows.map(row => {
        if (!row.href) return element('div', row.name);
        const link = element('a', row.name);
        link.href = row.href;
        return link;
      }));
      if (action) {
        const button = element('button', action.label);
        results.prepend(button);
        return button;
      }
    }, nativeRead.signal);
  });
  refresh.addEventListener('click', () => {
    nativeRead?.abort();
    serverMode = true;
    load();
  });
  function syncRoute() {
    if (path === location.pathname) return;
    path = location.pathname;
    nativeRead?.abort();
    channelRead.disabled = !channelRoute();
    const next = currentGuild();
    if (next === guild && serverMode) return;
    guild = next;
    ++sequence;
    results.replaceChildren();
    if (!guild) {
      host.remove();
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      return;
    }
    if (!host.isConnected) document.documentElement.append(host);
    if (serverMode && !panel.hidden) load();
  }
  navigation.addEventListener('currententrychange', syncRoute);
  window.addEventListener('pageshow', syncRoute);
  syncRoute();
})();
