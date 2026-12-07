import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';

const directory = resolve('extension');
const token = 'synthetic-pairing-only';
const guildPage = 'https://discord.com/channels/123/456';
const fixture = '<!doctype html><title>Synthetic Discord route</title><main>Fixture server</main>';

async function browser(t, enabled) {
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(), headless: true,
    args: [ '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ...(enabled ? [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`] : ['--disable-extensions']) ],
  });
  t.after(() => ctx.close());
  ctx.setDefaultTimeout(5000);
  await ctx.route('https://discord.com/**', route => route.fulfill({ contentType: 'text/html', body: fixture }));
  return ctx;
}

async function pairPage(ctx) {
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', {timeout: 5000});
  assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), '0.3.4');
  const page = await ctx.newPage();
  await page.goto(new URL('pair.html', worker.url()).href);
  return page;
}

async function pair(page) {
  await page.getByLabel('Pairing bearer').fill(token);
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
  await page.getByText('Paired for this browser session.', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Pairing bearer').inputValue(), '');
}

async function nativeFixture(t, markup, opener = '<header role="toolbar"><div role="button" tabindex="0" aria-label="Threads">#</div></header>') {
  const ctx = await browser(t, true);
  const page = await ctx.newPage();
  await page.route(guildPage, route => route.fulfill({contentType: 'text/html', body: `<!doctype html>
    ${opener}
    <template>${markup}</template>
    <script>window.opens = 0; document.querySelector('[aria-label="Threads"]').onclick = () => {
      opens++; document.querySelector('[aria-label="Threads"]').setAttribute('aria-expanded', 'true'); setTimeout(() => document.body.append(document.querySelector('template').content.cloneNode(true)), 30);
    };</script>`}));
  await page.goto(guildPage);
  await page.getByRole('button', {name: 'Open threads', exact: true}).click();
  return {page, panel: page.getByRole('region', {name: 'Discord Web List All Threads', exact: true}),
    read: page.getByRole('button', {name: 'Read channel threads'})};
}

test('native read needs a gesture; joined and archived rows do not establish open status', async t => {
  const {page, panel, read} = await nativeFixture(t, `<div role="dialog" aria-label="Threads"><h2>Threads</h2>
    <input placeholder="Search for Thread Name"><button>Create</button>
    <section aria-label="37 joined threads"><a href="/channels/123/901">Joined row</a></section>
    <section aria-label="Archived threads"><a href="/channels/123/902">Past row</a></section></div>`);
  assert.equal(await page.evaluate(() => opens), 0);
  assert.equal(await panel.getByText(/pair in extension options/i).count(), 0);
  assert.ok(await read.count(), 'expected a bot-free channel action');
  await read.evaluate(el => el.click());
  assert.equal(await page.evaluate(() => opens), 0);
  await read.focus();
  await read.press('Enter');
  await page.getByRole('dialog', {name: 'Threads'}).waitFor();
  await panel.getByText(/Unknown:.*open status/i).waitFor();
  assert.equal(await panel.getByRole('link').count(), 0);
  await read.click();
  assert.equal(await page.evaluate(() => opens), 1, 'do not toggle an already open panel');
});

const explicitList = `<div role="dialog" aria-label="Threads"><section aria-label="Active threads">
  <a href="/channels/123/901">Plan &amp; review</a><a href="/channels/123/901">Duplicate</a>
  <a href="/channels/123/456">Current channel</a><a href="/channels/999/902">Other guild</a>
  <a href="https://elsewhere.invalid/channels/123/903">External</a><a href="/channels/123/456/904">Message</a>
  <a hidden href="/channels/123/905">Hidden</a><button>No link</button>
  <section aria-label="Archived threads"><a href="/channels/123/906">Archived</a></section>
</section><section aria-label="Joined threads"><a href="/channels/123/907">Joined</a></section></div>`;

test('explicit active list produces a partial snapshot of unique, visible thread links', async t => {
  const {page, panel, read} = await nativeFixture(t, explicitList);
  await read.click();
  await panel.getByText(/^Partial:/).waitFor();
  const links = panel.getByRole('link');
  assert.deepEqual(await links.allTextContents(), ['Plan & review']);
  await links.click();
  await page.waitForURL('https://discord.com/channels/123/901');
});

test('a same-server channel change discards the snapshot and cannot reuse a stale panel', async t => {
  const {page, panel, read} = await nativeFixture(t, explicitList);
  await read.click();
  await panel.getByRole('link', {name: 'Plan & review'}).waitFor();
  await page.evaluate(() => history.pushState(null, '', '/channels/123/999'));
  await panel.getByRole('link').waitFor({state: 'detached'});
  await read.click();
  await panel.getByText(/^Unknown:/).waitFor();
  assert.equal(await panel.getByRole('link').count(), 0);
  assert.equal(await page.evaluate(() => opens), 1);
  await page.evaluate(() => history.pushState(null, '', '/channels/123'));
  assert.equal(await read.isDisabled(), true);
});

test('the inspected search-and-create popover reports joined membership, not a count of open threads', async t => {
  const {page, panel, read} = await nativeFixture(t, `<div><div><h2>Threads</h2><input placeholder="Search for Thread Name"><button>Create</button></div>
    <h3>34 joined threads</h3><div role="button">Synthetic joined title</div></div>`);
  await read.click();
  await panel.getByText(/^Unknown:.*joined.*not.*open/i).waitFor();
  await read.click();
  assert.equal(await page.evaluate(() => opens), 1);
  assert.equal(await panel.getByRole('link').count(), 0);
});

test('conflicting archived evidence takes precedence over an active section label', async t => {
  const {panel, read} = await nativeFixture(t, `<div role="dialog" aria-label="Threads">
    <section aria-label="Active threads"><a href="/channels/123/901">Conflict</a>
    <a href="/channels/123/902" data-archived="true">Archived row</a></section>
    <section aria-label="Archived threads"><a href="/channels/123/901">Conflict</a></section></div>`);
  await read.click();
  await panel.getByText(/^Unknown:/).waitFor();
  assert.equal(await panel.getByRole('link').count(), 0);
});

// Reduced live DOM: the title is not an anchor. Menu placement/roles are
// modeled here; live evidence verified the action labels, not their HTML.
const card = (title, preview) => `<div role="button" tabindex="0"><div><h2><span>${title}</span></h2>
  <div>${preview}</div></div></div>`;
async function observed(t, body) {
  const ui = await nativeFixture(t, `<div role="dialog"><h1>Threads</h1><input role="searchbox"
    aria-label="Search for Thread Name" placeholder="Search for Thread Name"><button>Create</button>
    <div class="scroller"><div class="content">${body}</div></div></div>`,
    '<div role="button" aria-label="Threads" aria-expanded="false" tabindex="0">#</div>');
  await ui.page.evaluate(() => {
    window.probed = []; window.selected = [];
    window.labels = [['Close Thread'], ['Open Thread'], ['Close Thread'], [], ['Open Thread', 'Close Thread']];
    document.addEventListener('contextmenu', event => {
      const cards = [...document.querySelectorAll('[role="dialog"] div[role="button"][tabindex="0"]')];
      const i = cards.indexOf(event.target);
      if (i < 0) return;
      event.preventDefault();
      probed.push(event.target.querySelector('h2 > span').textContent);
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      Object.assign(menu.style, {position:'fixed', left: event.clientX+'px', top: event.clientY+'px'});
      for (const label of [...labels[i], 'Lock Thread', 'Leave Thread', 'Copy Link', 'Copy Thread ID']) {
        const item = document.createElement('div');
        item.setAttribute('role', 'menuitem'); item.textContent = label;
        item.onclick = () => selected.push(label); menu.append(item);
      }
      menu.onkeydown = e => { if (e.key === 'Escape') menu.remove(); };
      setTimeout(() => document.body.append(menu), 15);
    });
  });
  return ui;
}

test('observed button cards: a row menu confirms a title even without a link', async t => {
  const {page, panel, read} = await observed(t, `<div>34 joined threads</div>${card('Repeated',
    'Sender: <a role="link" href="/channels/123/999">preview</a> • 2m ago')}
    <div data-text-variant="body-xs/semibold">older threads</div>${card('Closed', 'Started by Example • Last active 8m ago')}
    ${card('Repeated', 'No recent messages')}${card('Uncertain', 'Close Thread')}${card('Contradiction', '')}`);
  await read.click();
  await panel.getByText(/^Partial:/).waitFor();
  assert.deepEqual(await panel.getByText('Repeated', {exact:true}).allTextContents(), ['Repeated','Repeated']);
  for (const title of ['Closed','Uncertain','Contradiction','preview']) assert.equal(await panel.getByText(title,{exact:true}).count(),0);
  assert.equal(await panel.getByRole('link').count(),0);
  assert.deepEqual(await page.evaluate(() => [probed,selected]), [['Repeated','Closed','Repeated','Uncertain','Contradiction'],[]]);
  assert.equal(await page.getByRole('menu').count(),0);
});

test('a portaled menu masks its card until Escape; only the same restored title counts', async t => {
  const {page, panel, read} = await observed(t, card('Stable', '') + card('Recycled', ''));
  await page.evaluate(() => {
    window.labels = [['Close Thread'], ['Close Thread']];
    document.addEventListener('contextmenu', e => {
      const list = e.target.closest('.content');
      list.setAttribute('aria-hidden', 'true');
      window.addEventListener('keydown', k => {
        if (k.key !== 'Escape') return;
        if (e.target === list.lastElementChild) {
          const title = e.target.querySelector('h2 > span');
          title.replaceWith(title.cloneNode(true)); // same text, different node
        }
        list.removeAttribute('aria-hidden');
      }, {capture:true, once:true});
    });
  });
  await read.click();
  await panel.getByText(/^(Partial|Unknown):/).waitFor();
  assert.deepEqual(await panel.getByText(/^(Stable|Recycled)$/).allTextContents(), ['Stable']);
  assert.deepEqual(await page.evaluate(() => [probed, selected]), [['Stable', 'Recycled'], []]);
  assert.equal(await page.getByRole('menu').count(), 0);
});

test('scan starts at the top and reaches the end of a growing recycled list beyond the old budget', async t => {
  const {page, panel, read} = await observed(t, Array(5).fill(card('placeholder','')).join(''));
  await page.addStyleTag({content: `.scroller{height:180px;overflow-y:auto}.content{height:2400px;position:relative}
    .content [role=button]{position:absolute;width:100%;height:60px}.content h2{margin:0}`});
  await page.evaluate(() => {
    window.labels = Array(5).fill(['Close Thread']);
    const mount = new MutationObserver(() => {
      const scroller = document.querySelector('.scroller');
      if (!scroller) return;
      mount.disconnect();
      let count = 40, scheduled = false;
      function render() {
        const first = Math.floor(scroller.scrollTop/60);
        [...scroller.querySelectorAll('[role="button"]')].forEach((row, i) => {
          row.hidden = first+i >= count;
          row.style.top = (first+i)*60+'px'; row.querySelector('span').textContent = 'Card '+(first+i);
        });
      }
      scroller.addEventListener('scroll', () => {
        if (scheduled || scroller.scrollTop + scroller.clientHeight < 2400) return;
        scheduled = true;
        setTimeout(() => { count += 4; scroller.firstElementChild.style.height = count*60+'px'; render(); }, 350);
      });
      scroller.scrollTop = 120; render(); scroller.onscroll = render;
    });
    mount.observe(document.body, {childList:true});
  });
  await read.click();
  await panel.getByText(/^Partial:/).waitFor({timeout:15000});
  const titles = await panel.getByText(/^Card \d+$/).allTextContents();
  assert.equal(titles[0], 'Card 0');
  assert.equal(titles.length, 44, 'include the final lazy page beyond both old limits');
  assert.deepEqual(titles, titles.map((_,i) => 'Card '+i));
  assert.deepEqual(await page.evaluate(() => [document.querySelector('.scroller').scrollTop, scrollY, selected]), [(44-3)*60,0,[]]);
});

async function measuredList(t, replaceTitles, keepHeight = false) {
  const {page, panel, read} = await observed(t, '<div class="spacer" style="height:8px"></div>' +
    Array.from({length: 16}, (_, i) => card('Row '+i, '')).join(''));
  await page.addStyleTag({content: `.scroller{height:270px;overflow:auto;overflow-anchor:none}
    .content [role=button]{height:48px}.content h2{margin:0}`});
  await page.evaluate(([replaceTitles, keepHeight]) => {
    window.labels = Array(16).fill(['Close Thread']);
    // Model a virtualizer measuring a leading spacer and compensating the offset
    // after the first programmatic scroll. The overlapping rows stay on screen.
    document.addEventListener('scroll', e => {
      const s = e.target;
      if (!s.matches?.('.scroller') || !s.scrollTop || !s.querySelector('.spacer')) return;
      s.querySelector('.spacer').remove();
      if (keepHeight) s.firstElementChild.style.paddingBottom = '8px';
      s.scrollTop -= 8;
      if (replaceTitles) for (const title of s.querySelectorAll('h2 > span')) title.replaceWith(title.cloneNode(true));
    }, true);
  }, [replaceTitles, keepHeight]);
  await read.click();
  await panel.getByText(/^Partial:/).waitFor();
  return {page, panel};
}

test('a measured height correction above the overlapping rows preserves the scan frontier', async t => {
  const {page, panel} = await measuredList(t, false);
  assert.deepEqual(await panel.getByText(/^Row \d+$/).allTextContents(), Array.from({length:16}, (_, i) => 'Row '+i));
  await panel.getByText(/Paused at the rendered bottom; end not verified/).waitFor();
  assert.deepEqual(await page.evaluate(() => [document.querySelector('.scroller').scrollTop, selected]), [16*48-270, []]);
});

test('redistributing measured height across the overlap can leave total height unchanged', async t => {
  const {panel} = await measuredList(t, false, true);
  assert.deepEqual(await panel.getByText(/^Row \d+$/).allTextContents(), Array.from({length:16}, (_,i) => 'Row '+i));
});

test('a matching scroll correction with replaced overlap titles still stops', async t => {
  const {page, panel} = await measuredList(t, true);
  await panel.getByText(/Stopped at list changed/).waitFor();
  assert.deepEqual(await panel.getByText(/^Row \d+$/).allTextContents(), ['Row 0','Row 1','Row 2','Row 3','Row 4']);
  assert.deepEqual(await page.evaluate(() => selected), []);
});

test('a competing context menu cannot confirm the pending card or be dismissed', async t => {
  const {page, panel, read} = await observed(t, card('Wrong owner', ''));
  await page.evaluate(() => {
    document.addEventListener('contextmenu', e => {
      if (!e.target.closest('[role="dialog"]')) return;
      document.body.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));
    }, {once:true});
  });
  await read.click();
  await panel.getByText(/^Unknown:/).waitFor();
  assert.equal(await panel.getByText('Wrong owner', {exact:true}).count(),0);
  await page.getByRole('menu').waitFor();
  assert.deepEqual(await page.evaluate(() => selected),[]);
});

test('Continue reads a late page from the bottom checkpoint without probing earlier rows again', async t => {
  const {page, panel, read} = await observed(t, Array.from({length:12}, (_,i) => card('R'+i,'')).join(''));
  await page.addStyleTag({content: `.scroller{height:180px;overflow:auto}.content [role=button]{height:60px}.content h2{margin:0}`});
  await page.evaluate(() => window.labels = Array(14).fill(['Close Thread']));
  await read.click();
  const more = panel.getByRole('button',{name:'Continue scan'});
  await more.waitFor();
  assert.equal(await panel.getByText(/^R\d+$/).count(),12);
  await page.locator('.content').evaluate((el, html) => el.insertAdjacentHTML('beforeend', html), card('R12','')+card('R13',''));
  // Native popovers dismiss on outside mouse input. A continuation is our
  // control, not an instruction to dismiss the exact list it must resume.
  await page.evaluate(() => {
    for (const type of ['mousedown', 'click']) document.addEventListener(type, e => {
      const d = document.querySelector('[role="dialog"]'); if (d && !d.contains(e.target)) d.remove();
    }, true);
  });
  await more.click();
  await panel.getByText('R13',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(() => [probed, selected]), [Array.from({length:14}, (_,i) => 'R'+i), []]);
});

test('an undismissable row menu keeps its confirmed title and stops before the next card', async t => {
  const {page, panel, read} = await observed(t, card('Confirmed', '') + card('Not inspected', ''));
  await page.evaluate(() => window.addEventListener('keydown', e => {
    if (e.key === 'Escape') e.stopImmediatePropagation();
  }, true));
  await read.click();
  await panel.getByText(/^Partial:.*Escape/).waitFor();
  await panel.getByText('Confirmed', {exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(() => [probed,selected]), [['Confirmed'],[]]);
});

test('the unpacked options page pairs and forgets a session-only bearer', async t => {
  const ctx = await browser(t, true);
  const page = await pairPage(ctx);
  await pair(page);
  assert.ok(await page.evaluate(async value => (await chrome.storage.session.get('bearer')).bearer === value, token));
  await page.getByRole('button', {name: 'Forget pairing'}).click();
  await page.getByText('Pairing removed.', {exact: true}).waitFor();
  assert.deepEqual(await page.evaluate(() => chrome.storage.session.get(null)), {});
});

test('server panel is extension-owned and shows grouped, navigable threads', async t => {
  const baseline = await browser(t, false);
  const control = await baseline.newPage();
  await control.goto(guildPage);
  assert.equal(await control.getByText('Open threads', {exact: true}).count(), 0);

  // Bind before pairing: never send even the fixture bearer to an existing service.
  const requests = [];
  let release;
  const gate = new Promise(done => { release = done; });
  const server = createServer(async (req, res) => {
    requests.push([req.method, req.url, req.headers.authorization === `Bearer ${token}`]);
    if (req.url === '/v1/guilds/777/threads') return res.writeHead(503).end('synthetic failure');
    if (req.url === '/v1/guilds/888/threads') return res.writeHead(200).end('{"threads":[]}');
    await gate;
    const threads = [['901', '<Plan>', '4', 'News'], ['902', 'Q&A', '5', 'Help'], ['903', 'Launch', '4', 'News']];
    res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({
      threads: threads.map(([id, name, parent_id, parent_name]) => ({id, name, parent_id, parent_name})),
    }));
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(8766, '127.0.0.1', ok));
  t.after(() => { release(); server.closeAllConnections(); return new Promise(done => server.close(done)); });
  const ctx = await browser(t, true);
  const page = await ctx.newPage();
  await page.goto(guildPage);
  await page.getByRole('button', {name: 'Open threads'}).click();
  const serverList = page.getByRole('button', {name: 'Server list (companion)'});
  await serverList.click();
  await page.getByText('Pair in extension options, then refresh.').waitFor();
  await pair(await pairPage(ctx));
  // Check in the actual content-script world, not just the page's main world.
  const cdp = await ctx.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', ({context}) => worlds.push(context));
  await cdp.send('Runtime.enable');
  const origin = `chrome-extension://${new URL(ctx.serviceWorkers()[0].url()).host}`;
  const world = worlds.find(w => w.origin === origin && w.auxData?.type === 'isolated');
  assert.ok(world?.auxData?.type === 'isolated', 'expected an extension content-script world');
  const probe = await cdp.send('Runtime.evaluate', {contextId: world.id, awaitPromise: true,
    expression: `(async () => { try { return !!(await chrome.storage.session.get('bearer')).bearer } catch { return false } })()`});
  assert.equal(probe.result.value, false);
  await cdp.detach();
  await serverList.click();
  await page.getByText('Loading threads…').waitFor();
  release();
  const news = page.getByRole('region', {name: 'News', exact: true});
  try { await news.waitFor(); } catch (err) {
    t.diagnostic(JSON.stringify({requests, panel: await page.locator('[aria-live]').textContent()}));
    throw err;
  }
  assert.deepEqual(await news.getByRole('link').allTextContents(), ['<Plan>', 'Launch']);
  assert.equal(await page.getByRole('region', {name: 'Help'}).getByRole('link').textContent(), 'Q&A');
  assert.deepEqual(requests, [['GET', '/v1/guilds/123/threads', true]]);
  await news.getByRole('link', {name: '<Plan>'}).click();
  await page.waitForURL('https://discord.com/channels/123/901');

  const toggle = page.getByRole('button', {name: 'Open threads'});
  const navigate = path => page.evaluate(path => history.pushState(null, '', path), path);
  await navigate('/channels/@me');
  await toggle.waitFor({state: 'detached'});
  await navigate('/channels/777/8');
  await toggle.click();
  await serverList.click();
  await page.getByText('Cannot load threads. Check the local companion and refresh.').waitFor();
  await navigate('/channels/888/9');
  await page.getByText('No open threads in this server.').waitFor();
  assert.deepEqual(requests.slice(1), [
    ['GET', '/v1/guilds/777/threads', true], ['GET', '/v1/guilds/888/threads', true],
  ]);
});
