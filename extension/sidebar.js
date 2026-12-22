// MAIN world: read the same in-memory stores Discord uses for its thread list.
// Only an explicit context-menu request loads Discord's native thread menu.
(() => {
  const owned = new Map(); // thread ID -> our link and its disposable wrapper
  const item = '[data-list-item-id^="channels___"]';
  const decimal = value => typeof value === 'string' && /^\d{1,20}$/.test(value);
  const itemId = el => el.getAttribute('data-list-item-id')?.match(/^channels___(\d{1,20})$/)?.[1];
  const ariaHidden = '[aria-hidden="true"]';
  const visible = (el, menuMask = null) => el.getClientRects().length && !el.closest('[hidden],[inert]') &&
    el.closest(ariaHidden) === menuMask &&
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

  function target(a, parent, guild, channels, menuMask) {
    const row = a.closest('li');
    if (!row || !visible(a,menuMask) || a.closest('[aria-expanded="false"]')) return;
    const next = row.nextElementSibling;
    const group = next?.matches('li') && next.querySelector(':scope > ul[role="group"]');
    if (!group) return a.matches('[aria-expanded="true"]') ? row : null;
    if (!visible(group,menuMask)) return;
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
    // Discord masks the whole sidebar while loading the menu, before any
    // role="menu" exists. Only ignore that shared accessibility mask;
    // hidden descendants and collapsed or inaccessible channels still fail.
    const menuMask = root.closest(ariaHidden);
    for (const [parent,a] of parents) {
      if (!a) continue;
      const channel = channels.getChannel(parent);
      if (channel?.guild_id !== guild || permissions.can(view,channel) !== true) continue;
      const host = target(a,parent,guild,channels,menuMask);
      if (!host) continue;
      for (const c of channels.getAllThreadsForParent(parent)) {
        if (!decimal(c?.id) || native.has(c.id) || c.parent_id !== parent || c.guild_id !== guild ||
            ![10,11,12].includes(c.type) || c.threadMetadata?.archived !== false ||
            typeof c.name !== 'string' || !c.name.trim() || channels.getChannel(c.id) !== c ||
            permissions.can(view,c) !== true) continue;
        result.set(c.id,{host, name:c.name, channel:c});
      }
    }
    return result;
  }

  // Read only the known presentation slots; never clone a React node, an
  // accessibility ID, a state class, a badge, a handler or arbitrary SVG.
  const part = (el, stem) => [...el?.classList || []].find(c => c.startsWith(`${stem}_`)) || '';
  function presentation(row) {
    const control = row.querySelector(item), wrap = control?.parentElement;
    const top = control?.firstElementChild, name = top?.firstElementChild;
    const skin = {row:part(row,'containerDefault'), wrap:part(wrap,'wrapper'),
      type:part(wrap,'typeThread'), link:part(control,'link'), top:part(top,'linkTop'),
      name:part(name,'name'), font:part(name,'body-sm/medium'), text:part(name?.firstElementChild,'overflow')};
    if (wrap?.parentElement !== row || Object.values(skin).some(c => !c)) return;
    const svg = row.querySelector(':scope > svg');
    const paths = svg && [...svg.children].map(p => p.localName === 'path' && p.getAttribute('d'));
    if (!part(svg,'spine') || svg.getAttribute('viewBox') !== '0 0 10 19' || !paths.length ||
        !paths.every(d => typeof d === 'string' && d.length <= 1024 && /^[\d.eE, mlhvcsqtaz+\-]+$/i.test(d))) return;
    return {...skin, spine:part(svg,'spine'), paths};
  }

  function connector(skin, inverted) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.classList.add(skin.spine);
    if (inverted) svg.classList.add(skin.spine.replace(/^spine_/, 'invertedSpine_'), 'dwlat-return');
    for (const [k,v] of Object.entries({width:10,height:19,viewBox:'0 0 10 19',fill:'none','aria-hidden':'true'})) svg.setAttribute(k,v);
    for (const d of skin.paths) {
      const path = document.createElementNS(ns,'path'); path.setAttribute('d',d); path.setAttribute('fill','currentColor'); svg.append(path);
    }
    return svg;
  }

  // React Router's mounted history notifies Discord's route subscribers. A
  // window.history.pushState here would change the URL but not the chat pane.
  function openInClient(event, href) {
    const link = event.currentTarget;
    const target = link.getAttribute('target') ?? document.querySelector('base[target]')?.target;
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        (target && target.toLowerCase() !== '_self') || link.hasAttribute('download') || link.href !== location.origin + href) return;
    const anchor = link.closest('nav #channels')?.querySelector(`a[href]${item}`);
    if (!anchor) return;
    const key = Object.keys(anchor).find(k => k.startsWith('__reactFiber$'));
    for (let f = anchor[key], n = 0; f && n++ < 160; f = f.return) {
      const router = f.memoizedProps?.value?.history;
      if (router?.location?.pathname !== location.pathname || typeof router.listen !== 'function' ||
          typeof router.createHref !== 'function' || typeof router.push !== 'function') continue;
      router.push(href);
      event.preventDefault();
      return;
    }
    // Unknown client layout: retain the real anchor rather than fake a route.
  }

  // Discord's sidebar callback closes over another thread's ID. Use its
  // lazy menu and JSX entry points directly, never that bound callback.
  let runtime;
  function menuChunks(root) {
    const pattern = /Promise\.all\(\[((?:[\w$]+\.e\(\d+\),?)+)\]\)\.then\([\w$]+\.bind\([\w$]+,949488\)\)/;
    // Read the import list, not the bound thread. The handler typically
    // lives on the wrapper rather than the element with the channel ID.
    for (const control of root.querySelectorAll(item)) {
      for (const el of [control,control.parentElement]) {
        const key = Object.keys(el).find(k => k.startsWith('__reactProps$'));
        const chunks = el[key]?.onContextMenu?.toString().match(pattern)?.[1];
        if (chunks) return chunks;
      }
    }
    // No mounted thread: the quick switcher imports the same menu.
    return runtime.m?.[910839]?.toString().match(pattern)?.[1];
  }

  function threadMenu(root) {
    if (!runtime) {
      const queue = window.webpackChunkdiscord_app;
      if (!Array.isArray(queue) || queue.push === Array.prototype.push) return;
      // Several Discord bundles share this queue. Later callbacks can be
      // auxiliary runtimes with JSX but no context-menu dispatcher.
      const probe = [[Symbol()], {}, load => {
        if (!runtime && load.m?.[442433] && load.m[477900]) runtime = load;
      }];
      try { queue.push(probe); } finally { if (queue.at(-1) === probe) queue.pop(); }
    }
    if (!runtime?.m) return;
    const loaded = runtime.m[949488]?.toString().includes('thread-context');
    const chunks = typeof runtime.e === 'function' && menuChunks(root);
    if (!loaded && !chunks) return;
    const open = runtime(442433).L3, jsx = runtime(477900).jsx;
    if (typeof open !== 'function' || typeof jsx !== 'function') return;
    return (event,channel) => open(event,async () => {
      if (chunks) await Promise.all(chunks.match(/\d+(?=\))/g).map(id => runtime.e(Number(id))));
      // A verified Discord import already identifies the thread menu.
      // Other extensions can wrap its factory, hiding the original source.
      if (typeof runtime.m[949488] !== 'function') return () => null;
      const Menu = runtime(949488)?.default;
      if (!Menu) return () => null;
      return props => jsx(Menu,{...props,channel});
    });
  }

  function openThreadMenu(event, href) {
    const node = event.currentTarget, [, ,guild,id] = href.split('/');
    const link = owned.get(id)?.a;
    if (!link || owned.get(id).node !== node || !node.contains(link)) return;
    const root = link.closest('nav #channels');
    if (event.defaultPrevented || !root || link.href !== location.origin + href ||
        location.pathname.split('/')[2] !== guild) return;
    try {
      const record = missing(root,guild).get(id);
      if (!record || record.host !== node.parentNode) return;
      // Never let Discord mistake a thread click for empty sidebar space.
      event.stopPropagation();
      threadMenu(root)?.(event,record.channel);
    } catch { /* Unsupported client: leave the browser menu alone. */ }
  }

  function createEntry(host, href, skin, signature) {
    const a = document.createElement('a'); a.className = 'dwlat-thread'; a.href = href;
    a.addEventListener('click',event => openInClient(event,href));
    const node = document.createElement(host.tagName === 'UL' ? 'li' : 'div'); node.className = 'dwlat-row';
    node.addEventListener('contextmenu',event => openThreadMenu(event,href),true);
    if (!skin) {
      a.classList.add('dwlat-fallback'); node.append(a);
      return {a,node,label:a,signature};
    }
    const div = (...classes) => {const el=document.createElement('div'); el.classList.add(...classes); return el;};
    node.classList.add(skin.row);
    const wrapper = div(skin.wrap,skin.type), top = div(skin.top), name = div(skin.name,skin.font), label = div(skin.text);
    name.dataset.textVariant = 'body-sm/medium'; a.classList.add(skin.link);
    name.append(label); top.append(name); a.append(top); wrapper.append(a);
    node.append(connector(skin,false),connector(skin,true),wrapper);
    return {a,node,label,wrapper,selectedClass:skin.wrap.replace(/^wrapper_/, 'modeSelected_'),signature};
  }

  function update(root, guild) {
    let desired;
    try { desired = root && missing(root,guild); } catch { /* unsupported client build: clear our rows */ }
    for (const [key,{node,a}] of owned) {
      if (node.isConnected && node.contains(a) && desired?.get(key)?.host === node.parentNode) continue;
      node.remove(); owned.delete(key);
    }
    const skins = new Map();
    let sidebarSkin;
    for (const [key,{host,name}] of desired || []) {
      if (!skins.has(host)) {
        const rows = host.querySelectorAll(':scope > li:not(.dwlat-row)');
        let skin = [...rows].map(presentation).find(Boolean);
        if (!skin) {
          sidebarSkin ??= [...root.querySelectorAll('ul[role="group"] > li:not(.dwlat-row)')].map(presentation).find(Boolean) || null;
          skin = sidebarSkin;
        }
        skins.set(host,{skin,signature:JSON.stringify(skin)});
      }
      const {skin,signature} = skins.get(host), href = `/channels/${guild}/${key}`;
      let entry = owned.get(key);
      if (!entry || entry.signature !== signature) {
        entry?.node.remove(); entry = createEntry(host,href,skin,signature);
        owned.set(key,entry); host.append(entry.node);
      }
      if (entry.label.textContent !== name) entry.label.textContent = name;
      const selected = location.pathname === href;
      entry.wrapper?.classList.toggle(entry.selectedClass,selected);
      if (selected) entry.a.setAttribute('aria-current','page'); else entry.a.removeAttribute('aria-current');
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
