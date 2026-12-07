// MAIN world: read the same in-memory stores Discord uses for its thread list.
// No extension API, module loader, dispatcher, network or cross-world bridge.
(() => {
  const owned = new Map(); // thread ID -> our link and its disposable wrapper
  const item = '[data-list-item-id^="channels___"]';
  const decimal = value => typeof value === 'string' && /^\d{1,20}$/.test(value);
  const itemId = el => el.getAttribute('data-list-item-id')?.match(/^channels___(\d{1,20})$/)?.[1];
  const visible = el => el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
    getComputedStyle(el).visibility === 'visible';
  const view = 1024n; // VIEW_CHANNEL

  function sidebarStores(anchors) {
    let channels, permissions;
    const seen = new Set();
    for (const a of anchors) {
      const key = Object.keys(a).find(k => k.startsWith('__reactFiber$'));
      for (let f = a[key], depth = 0; f && depth++ < 40 && !seen.has(f); f = f.return) {
        seen.add(f);
        for (let h = f.memoizedState, n = 0; h && n++ < 80; h = h.next) {
          const stores = h.memoizedState?.current?.stores;
          if (!Array.isArray(stores)) continue;
          for (const s of stores) {
            if (typeof s?.getAllThreadsForParent === 'function' && typeof s.getChannel === 'function') channels = s;
            if (s?.constructor?.displayName === 'PermissionStore' && typeof s.can === 'function') permissions = s;
          }
          if (channels && permissions) return {channels, permissions};
        }
      }
    }
  }

  function target(a, parent, guild, channels) {
    const row = a.closest('li');
    if (!row || !visible(a) || a.closest('[aria-expanded="false"]')) return;
    const next = row.nextElementSibling;
    const group = next?.matches('li') && next.querySelector(':scope > ul[role="group"]');
    if (!group) return a.matches('[aria-expanded="true"]') ? row : null;
    if (!visible(group)) return;
    // The spine is decorative. Require positive ownership evidence for every
    // native child; adjacency alone does not establish the group's parent.
    const children = [...group.querySelectorAll(':scope > li:not(.dwlat-row)')];
    if (children.length && children.every(li => {
      const controls = li.querySelectorAll(item);
      const c = controls.length === 1 && channels.getChannel(itemId(controls[0]));
      return c && c.guild_id === guild && c.parent_id === parent && [10,11,12].includes(c.type);
    })) return group;
  }

  function missing(root, guild) {
    const result = new Map(), native = new Set(), parents = new Map();
    const anchors = root.querySelectorAll(`a[href]${item}`);
    for (const a of anchors) {
      const parent = itemId(a);
      if (!parent || a.getAttribute('href') !== `/channels/${guild}/${parent}`) continue;
      parents.set(parent, parents.has(parent) ? null : a);
    }
    for (const el of root.querySelectorAll(item)) native.add(itemId(el));
    for (const a of root.querySelectorAll('a[href]')) {
      const thread = a.origin === location.origin && /^\/channels\/(\d+)\/(\d+)\/?$/.exec(a.pathname);
      if (thread && thread[1] === guild && owned.get(thread[2])?.a !== a) native.add(thread[2]);
    }
    const stores = sidebarStores(anchors);
    if (!stores) return result;
    const {channels, permissions} = stores;
    for (const [parent,a] of parents) {
      if (!a) continue;
      const channel = channels.getChannel(parent);
      if (channel?.guild_id !== guild || permissions.can(view,channel) !== true) continue;
      const host = target(a,parent,guild,channels);
      if (!host) continue;
      for (const c of channels.getAllThreadsForParent(parent)) {
        if (!decimal(c?.id) || native.has(c.id) || c.parent_id !== parent || c.guild_id !== guild ||
            ![10,11,12].includes(c.type) || c.threadMetadata?.archived !== false ||
            typeof c.name !== 'string' || !c.name.trim() || channels.getChannel(c.id) !== c ||
            permissions.can(view,c) !== true) continue;
        result.set(c.id,{host, name:c.name});
      }
    }
    return result;
  }

  function update(root, guild) {
    let desired;
    try { desired = root && missing(root,guild); } catch { /* unsupported client build: clear our rows */ }
    for (const [key,{node,a}] of owned) {
      if (node.isConnected && node.contains(a) && desired?.get(key)?.host === node.parentNode) continue;
      node.remove(); owned.delete(key);
    }
    for (const [key,{host,name}] of desired || []) {
      let entry = owned.get(key);
      if (!entry) {
        const a = document.createElement('a');
        a.className = 'dwlat-thread';
        a.href = `/channels/${guild}/${key}`;
        let node = a;
        if (host.tagName === 'UL') {
          node = document.createElement('li'); node.className = 'dwlat-row'; node.append(a);
        }
        entry = {a,node}; owned.set(key,entry); host.append(node);
      }
      if (entry.a.textContent !== name) entry.a.textContent = name;
    }
  }
  let observed, frame;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); });
  };
  const observer = new MutationObserver(schedule);
  function refresh() {
    const guild = /^\/channels\/(\d+)(?:\/|$)/.exec(location.pathname)?.[1];
    const root = guild && document.querySelector('nav #channels');
    if (root !== observed) {
      observer.disconnect();
      observed = root;
      if (root) observer.observe(root,{subtree:true,childList:true,attributes:true,
        attributeFilter:['href','data-list-item-id','hidden','inert','aria-hidden','aria-expanded']});
    }
    update(root,guild);
  }
  // A cache-only change need not produce a React DOM mutation. Periodically
  // re-read while visible; this also handles a sidebar mounted after startup.
  setInterval(() => { if (!document.hidden) schedule(); }, 1000);
  window.navigation?.addEventListener('currententrychange',schedule);
  document.addEventListener('visibilitychange',schedule);
  refresh();
})();
