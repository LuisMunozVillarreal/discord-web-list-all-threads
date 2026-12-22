import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';

const extension = resolve('extension');
const route = 'https://discord.com/channels/123/456';
const channel = (id, name) => `<li id="row${id}"><div><a aria-expanded="true" data-list-item-id="channels___${id}" href="/channels/123/${id}">${name}</a></div></li>`;
const html = `<!doctype html><input id="draft"><button aria-label="Threads">#</button>
<nav><ul id="channels">${channel('456','General')}${channel('457','Help')}</ul></nav>
<script>
const list = document.querySelector('#channels');
const native = document.createElement('a'); native.href='/channels/123/901';native.textContent='Native';
document.querySelector('#row456').append(native);
const record=(id,parent,name,archived=false)=>({id,parent_id:parent,guild_id:'123',type:11,name,threadMetadata:{archived}});
const records = {456:[record('901','456','Native'),record('902','456','Same'),record('903','456','Same'),record('904','456','Archived',true),record('905','456','Denied'),record('906','457','Misfiled'),{...record('907','456','Foreign'),guild_id:'999'}, {...record('908','456','Unknown'),threadMetadata:{}}, {...record('909','456','Not a thread'),type:0}],457:[record('910','457','<Help>')]};
class Channels {
  getAllThreadsForParent(p){return records[p]||[]}
  getChannel(id){return ['456','457'].includes(id)?{id,type:0,guild_id:'123'}:Object.values(records).flat().find(c=>c.id===id)}
}
class Permission {static displayName='PermissionStore'; can(bit,c){return bit===1024n && c.id!=='905';}}
const stores=[new Channels(),new Permission()];
function bind(){for(const link of list.querySelectorAll('a[data-list-item-id]')) link.__reactFiber$fixture={stateNode:link,return:{memoizedState:{memoizedState:{current:{stores,getStateFromStores(){throw Error('selector must never run')}}}},return:{stateNode:list}}};}bind();
const actions=[]; for(const k of ['click','contextmenu','keydown','scroll'])document.addEventListener(k,()=>actions.push(k),true);
document.querySelector('#draft').focus();
</script>`;

async function fixture(t, enabled=true) {
  const ctx = await chromium.launchPersistentContext('', {headless:true,
    executablePath:process.env.CHROMIUM_PATH || chromium.executablePath(),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',...(enabled ? [`--disable-extensions-except=${extension}`,`--load-extension=${extension}`] : ['--disable-extensions'])]});
  t.after(()=>ctx.close());
  ctx.setDefaultTimeout(4000);
  const requests=[];
  await ctx.route('**/*',req=>{requests.push(req.request().url());return req.fulfill({contentType:'text/html',body:req.request().url()===route?html:'<!doctype html>Thread destination'});});
  const page=await ctx.newPage();
  await page.goto(route);
  return {ctx,page,requests};
}

test('installed extension adds navigable missing threads to the right parent without input',async t=>{
  const {ctx,page,requests}=await fixture(t);
  const general=page.locator('#row456'), help=page.locator('#row457');
  await help.getByRole('link',{name:'<Help>',exact:true}).waitFor();
  assert.deepEqual(await general.getByRole('link').allTextContents(),['General','Native','Same','Same']);
  assert.deepEqual(await general.locator('a').evaluateAll(nodes=>nodes.map(n=>n.pathname)),['456','901','902','903'].map(id=>`/channels/123/${id}`));
  assert.equal(await page.getByRole('button',{name:'Open threads'}).count(),0);
  assert.equal(await page.getByRole('region',{name:'Discord Web List All Threads'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>[native.isConnected && native.parentNode===row456,document.activeElement.id,actions,location.href]),[true,'draft',[],route]);
  assert.deepEqual(requests,[route]);
  await help.getByRole('link',{name:'<Help>',exact:true}).click();
  await page.waitForURL('https://discord.com/channels/123/910');
  const manager=await ctx.newPage();
  await manager.goto('chrome://extensions/');
  const card=manager.locator('extensions-item').filter({hasText:'Discord Web List All Threads'});
  assert.equal(await card.evaluate(el=>el.data.version),'0.4.9');
});

test('right-click uses the native thread menu for the clicked ID without navigating', async t => {
  const {page}=await fixture(t);
  await page.evaluate(()=>{
    // Model Discord's lazy menu entry points, including the thread-specific chunk list.
    const loaded=[];
    function ThreadMenu({channel}) {
      const menu=document.createElement('div'); menu.role='menu'; menu.textContent=channel.id;
      document.body.append(menu);
    }
    function open(event,renderLazy) {
      event.preventDefault(); event.stopPropagation();
      renderLazy().then(render=>render({}));
    }
    const runtime=id=>({442433:{L3:open},477900:{jsx:(type,props)=>type(props)},
      949488:loaded.join() === '12,34' ? {default:ThreadMenu} : null})[id];
    runtime.e=async id=>loaded.push(id);
    runtime.m={442433:()=>{},477900:()=>{},910839:function(e,t,n){switch(e.type){case t.PRIVATE_THREAD:return open(e,async()=>{
      const menu=await Promise.all([n.e(12),n.e(34)]).then(n.bind(n,949488));return menu;
    });}},949488:()=>({navId:'thread-context'})};
    window.webpackChunkdiscord_app=[];
    webpackChunkdiscord_app.push=function(entry){Array.prototype.push.call(this,entry);entry[2](runtime);};
    native.oncontextmenu=event=>open(event,async()=>()=>ThreadMenu({channel:records[456][0]}));
  });
  for(const id of ['901','903']) {
    await page.locator(`a[href="/channels/123/${id}"]`).click({button:'right'});
    const menu=page.getByRole('menu'); await menu.waitFor();
    assert.equal(await menu.textContent(),id);
    await menu.evaluate(el=>el.remove());
  }
  assert.equal(page.url(),route);
  assert.equal(await page.evaluate(()=>webpackChunkdiscord_app.length),0);
  assert.equal(await page.evaluate(()=>{
    records[456][1].threadMetadata.archived=true;
    return document.querySelector('a[href$="/902"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  }),true);
  assert.equal(await page.getByRole('menu').count(),0);
});

test('the whole added row opens thread actions instead of the channel-list menu', async t => {
  const {page}=await fixture(t);
  await page.evaluate(()=>{
    const show=text=>{const m=document.createElement('div'); m.role='menu';m.textContent=text;document.body.append(m);};
    list.addEventListener('contextmenu',ev=>{ev.preventDefault();show('Hide Muted Channels');});
    const open=async(ev,lazy)=>{
      ev.preventDefault();ev.stopPropagation();
      const nav=list.closest('nav'), target=ev.target;
      const links=[...list.querySelectorAll('.dwlat-thread')];
      nav.setAttribute('aria-hidden','true');
      list.setAttribute('aria-hidden','true');
      // The client masks the sidebar before the lazy menu exists. A detached
      // target cannot anchor the menu when its code finishes loading.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.keptRows=links.every(a=>a.isConnected);
      if (target.isConnected) (await lazy())({});
    };
    const runtime=id=>({442433:{L3:open},477900:{jsx:(fn,props)=>fn(props)},
      949488:{default:({channel})=>show('Mark As Read / Close Thread '+channel.id)}})[id];
    // The sidebar has its own lazy import even if the quick switcher has changed.
    const wrap=document.createElement('div');native.replaceWith(wrap);wrap.append(native);
    wrap.__reactProps$fixture={onContextMenu:e=>open(e,async()=>{
      const menu=await Promise.all([runtime.e(12),runtime.e(34)]).then(runtime.bind(runtime,949488));
      return props=>menu.default({...props,channel:records[456][0]});
    })};
    native.dataset.listItemId='channels___901';
    // A co-installed extension may wrap chunk factories without changing
    // the module they export. The wrapper source has no thread-context ID.
    const wrapFactory=factory=>function(module,exports,require){return factory.call(this,module,exports,require);};
    runtime.m={};runtime.e=async id=>{
      if(id===34)runtime.m[949488]=wrapFactory(()=>({navId:'thread-context'}));
    };
    window.webpackChunkdiscord_app=[];
    // Discord chains multiple runtimes. Only the app owns the menu;
    // later loaders have JSX but cannot resolve the menu dispatcher.
    window.wrongCalls=0;
    function secondary(){window.wrongCalls++;throw Error('missing module');}
    secondary.m={477900:()=>{}};secondary.e=async()=>{};
    runtime.m[442433]=runtime.m[477900]=()=>{};
    webpackChunkdiscord_app.push=function(entry){
      Array.prototype.push.call(this,entry);
      for (const load of [runtime,secondary,secondary]) entry[2](load);
    };
  });
  const row=page.locator('.dwlat-row').filter({has:page.locator('a[href$="/903"]')});
  for (const position of [{x:4,y:6},{x:55,y:6}]) {
    await page.evaluate(()=>{delete window.keptRows;});
    await row.click({button:'right',position});
    await page.waitForFunction(()=>window.keptRows!==undefined);
    assert.equal(await page.evaluate(()=>window.keptRows),true,'rows detached while waiting for Discord');
    const menu=page.getByRole('menu');await menu.waitFor();
    assert.deepEqual(await menu.allTextContents(),['Mark As Read / Close Thread 903']);
    await menu.evaluate(m=>{m.remove();list.removeAttribute('aria-hidden');list.closest('nav').removeAttribute('aria-hidden');});
  }
  assert.equal(await page.evaluate(()=>window.wrongCalls),0);
  assert.equal(page.url(),route);
});

test('right-click menu keeps the same thread rows while permissions and archives still reconcile', async t => {
  const {page}=await fixture(t);
  await page.evaluate(()=>{
    const host=document.createElement('li');
    host.innerHTML='<ul role="group"><li><button data-list-item-id="channels___901">Native</button></li></ul>';
    native.remove(); row456.after(host);
    const button=host.querySelector('button');
    button.addEventListener('contextmenu',event=>{
      if (event.defaultPrevented) return;
      event.preventDefault(); // The client owns opening and dismissing this menu.
      const menu=document.createElement('div'); menu.setAttribute('role','menu'); menu.tabIndex=-1;
      menu.textContent='Thread options'; document.body.append(menu); menu.focus();
      list.closest('nav').setAttribute('aria-hidden','true');
      menu.onkeydown=e=>{
        if (e.key==='Escape') {list.closest('nav').removeAttribute('aria-hidden'); menu.remove(); button.focus();}
      };
    });
  });
  const group=page.locator('#row456 + li > ul');
  await group.locator('.dwlat-thread').first().waitFor();
  await page.evaluate(()=>{window.originalLinks=[...list.querySelectorAll('.dwlat-thread')];});
  await group.getByRole('button').click({button:'right'});
  const menu=page.getByRole('menu'); await menu.waitFor();
  // Wait for an actual cache refresh, not just the frame in which the menu opened.
  await page.evaluate(()=>{records[457][0].name='Updated';});
  await page.waitForFunction(()=>originalLinks.some(a=>!a.isConnected || a.textContent==='Updated'));
  assert.equal(await page.evaluate(()=>originalLinks.every(a=>a.isConnected)),true,'opening the menu detached a thread link');
  await page.evaluate(()=>{
    const can=stores[1].can.bind(stores[1]);
    stores[1].can=(bit,c)=>c.id!=='902' && can(bit,c);
    records[456][2].threadMetadata.archived=true;
  });
  await group.locator('.dwlat-thread').first().waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>[document.activeElement.getAttribute('role'),originalLinks.filter(a=>a.isConnected).map(a=>a.textContent)]),['menu',['Updated']]);
  await page.keyboard.press('Escape'); await menu.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.listItemId),'channels___901');
  await page.evaluate(()=>{records[457][0].name='After dismissal';});
  await page.getByRole('link',{name:'After dismissal'}).waitFor();
  assert.equal(await page.evaluate(()=>originalLinks.includes(row457.querySelector('.dwlat-thread'))),true);
  assert.equal(await group.locator('.dwlat-thread').count(),0);
});

test('reconciles cache-only updates, native takeovers, recycled parents and route changes', async t => {
  const {page} = await fixture(t);
  const row = page.locator('#row456');
  await row.getByRole('link',{name:'Same'}).first().waitFor();
  await page.evaluate(()=>{
    records[456][1].name='Renamed';
    records[456][2].threadMetadata.archived=true;
  });
  await row.getByRole('link',{name:'Renamed'}).waitFor();
  assert.equal(await row.getByRole('link',{name:'Same'}).count(),0);
  await page.evaluate(()=>{
    const a=document.createElement('a'); a.id='takeover'; a.href='/channels/123/902'; a.textContent='Discord row';
    row456.append(a);
  });
  await row.getByRole('link',{name:'Renamed'}).waitFor({state:'detached'});
  assert.equal(await row.locator('a[href$="/902"]').count(),1);
  await page.locator('#takeover').evaluate(a=>a.remove());
  await row.getByRole('link',{name:'Renamed'}).waitFor();
  await page.evaluate(()=>{
    const link=row456.querySelector('a');link.href='/channels/123/458';link.dataset.listItemId='channels___458';
  });
  await row.getByRole('link',{name:'Renamed'}).waitFor({state:'detached'});
  await page.evaluate(()=>history.pushState(null,'','/channels/777/888'));
  await page.getByRole('link',{name:'<Help>'}).waitFor({state:'detached'});
  await page.evaluate(()=>history.pushState(null,'','/channels/123/457'));
  await page.getByRole('link',{name:'<Help>'}).waitFor();
  await page.evaluate(()=>{stores.length=0});
  await page.getByRole('link',{name:'<Help>'}).waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>[native.isConnected,actions]),[true,[]]);
});

test('subtracts native button IDs from permission-checked cache records', async t => {
  const {page}=await fixture(t);
  await page.evaluate(()=>{
    // An exact native item ID takes precedence, even without an href.
    records[457].push(record('911','457','Only in channel cache'));
    const button=document.createElement('div'); button.setAttribute('role','button');
    button.dataset.listItemId='channels___910'; button.textContent='Native button';row457.append(button);
  });
  await page.getByRole('link',{name:'Only in channel cache'}).waitFor();
  assert.deepEqual(await page.locator('#row457 a').allTextContents(),['Help','Only in channel cache']);
  assert.deepEqual(await page.locator('#row456 a').allTextContents(),['General','Native','Same','Same']);
});

test('places missing links after the native buttons in the verified sibling group',async t=>{
  const {page}=await fixture(t);
  await page.evaluate(()=>{
    const host=document.createElement('li');host.innerHTML='<ul role="group"><div></div><li role="listitem"><div role="button" data-list-item-id="channels___901">Native</div></li></ul>';
    native.remove();row456.after(host);
    row456.querySelector('a').removeAttribute('aria-expanded');
  });
  const group=page.locator('#row456 + li > ul[role="group"]');
  await group.getByRole('link',{name:'Same'}).first().waitFor();
  assert.deepEqual(await group.locator(':scope > li').allTextContents(),['Native','Same','Same']);
  assert.equal(await page.locator('#row456 .dwlat-thread').count(),0);
  await group.getByRole('button').evaluate(b=>b.dataset.listItemId='channels___910');
  await group.getByRole('link').first().waitFor({state:'detached'});
});

test('added rows use the native neutral shell, connectors and own selected state', async t => {
  const {page}=await fixture(t);
  await page.addStyleTag({content:`.containerDefault_FIX{position:relative;list-style:none}.spine_FIX{position:absolute;left:18px}
    .wrapper_FIX.typeThread_FIX{margin:0 8px 0 32px;padding:1px 0}.link_FIX{display:block;padding:4px 8px;border-radius:8px}
    .linkTop_FIX{display:flex}.name_FIX{font:500 14px/24px sans-serif;color:#999}.overflow_FIX{overflow:hidden;text-overflow:ellipsis}
    .wrapper_FIX:hover .link_FIX{background:rgb(11,22,33)}.wrapper_FIX:active .link_FIX{background:rgb(44,55,66)}
    .wrapper_FIX.modeSelected_FIX .link_FIX{background:rgb(77,88,99)}`});
  await page.evaluate(()=>{
    const host=document.createElement('li'); const spine=inv=>'<svg aria-hidden="true" class="spine_FIX'+(inv?' invertedSpine_FIX':'')+'" width="10" height="19" viewBox="0 0 10 19"><path fill="currentColor" d="M0 0H2V19H0Z"/></svg>';
    host.innerHTML='<ul role="group"><div class="spineBorder_FIX"></div><li class="containerDefault_FIX" role="listitem">'+spine(false)+spine(true)+
      '<div class="iconVisibility_FIX wrapper_FIX typeThread_FIX modeUnreadImportant_FIX"><div class="unread_FIX"></div><div class="link_FIX" role="button" data-list-item-id="channels___901"><div class="linkTop_FIX"><div class="body-sm/medium_FIX name_FIX"><div class="overflow_FIX">Native</div><span hidden>Do not copy</span></div><div class="children_FIX"><button>Action</button><span class="badge">7</span></div></div></div></div></li></ul>';
    native.remove();row456.after(host);
  });
  const group=page.locator('#row456 + li > ul'), nativeLink=group.locator('[data-list-item-id]');
  const added=group.getByRole('link',{name:'Same'}).first(); await added.waitFor();
  assert.equal(await group.locator('.dwlat-row > .wrapper_FIX.typeThread_FIX > a.link_FIX > .linkTop_FIX > .name_FIX > .overflow_FIX').count(),2);
  assert.equal(await group.locator('.dwlat-row :is(.unread_FIX,.modeUnreadImportant_FIX,button,.badge,[data-list-item-id],[id])').count(),0);
  assert.equal(await group.locator('.dwlat-row').first().locator(':scope > svg').count(),2);
  assert.equal(await group.locator('.dwlat-row').last().locator(':scope > svg:visible').count(),1);
  const geometry=a=>a.evaluate(e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e.querySelector('.overflow_FIX'));return [b.x,b.width,b.height,s.font,s.color]});
  assert.deepEqual(await geometry(added),await geometry(nativeLink));
  const bg=a=>a.evaluate(e=>getComputedStyle(e).backgroundColor);
  for(const a of [nativeLink,added]){
    await a.hover();assert.equal(await bg(a),'rgb(11, 22, 33)');await page.mouse.down();
    try { assert.equal(await bg(a),'rgb(44, 55, 66)'); } finally {await page.mouse.move(0,0);await page.mouse.up();}
  }
  await page.evaluate(()=>history.pushState(null,'','/channels/123/902'));
  await added.locator('xpath=..').locator('.link_FIX[aria-current="page"]').waitFor();
  assert.equal(await bg(added),'rgb(77, 88, 99)');
  await group.getByRole('link',{name:'Same'}).last().click();await page.waitForURL('https://discord.com/channels/123/903');
});

test('click and Enter route through the client without replacing the document', async t => {
  const {page,requests}=await fixture(t);
  await page.evaluate(()=>{
    window.originalDocument=document;
    const content=document.createElement('main');content.textContent='Current channel';document.body.append(content);
    const listeners=new Set();
    const router={location:{pathname:location.pathname},createHref:l=>l.pathname,
      listen(fn){listeners.add(fn)},push(path){history.pushState(null,'',path);this.location={pathname:path};for(const fn of listeners)fn(path)}};
    router.listen(path=>{content.textContent={'/channels/123/902':'Messages in first thread','/channels/123/910':'Messages in help thread'}[path]});
    const provider={memoizedProps:{value:{history:router,location:router.location}}};
    for(const a of list.querySelectorAll('a[data-list-item-id]'))a.__reactFiber$fixture.return.return.return=provider;
  });
  const origin=await page.evaluate(()=>performance.timeOrigin);
  const first=page.locator('a.dwlat-thread[href="/channels/123/902"]');
  for (const options of [{modifiers:['Control']},{button:'middle'},{target:'_blank'}]) {
    if (options.target) await first.evaluate(a=>a.target='_blank');
    const [tab]=await Promise.all([page.context().waitForEvent('page'),first.click(options.target?{}:options)]);
    const session=await page.context().newCDPSession(tab);
    const {entries,currentIndex}=await session.send('Page.getNavigationHistory');
    assert.equal(entries[currentIndex].url,'https://discord.com/channels/123/902');
    await session.detach();await tab.close();
    assert.equal(page.url(),route);assert.equal(await page.locator('main').textContent(),'Current channel');
  }
  await first.evaluate(a=>a.removeAttribute('target'));
  const priorRequests=[...requests];
  await first.click();
  await page.waitForURL('**/channels/123/902');
  assert.equal(await page.evaluate(()=>document===window.originalDocument),true,'click replaced the document');
  assert.equal(await page.locator('main').textContent(),'Messages in first thread');
  const second=page.getByRole('link',{name:'<Help>'});await second.focus();await second.press('Enter');
  await page.waitForURL('**/channels/123/910');
  assert.equal(await page.locator('main').textContent(),'Messages in help thread');
  assert.equal(await page.evaluate(()=>document===window.originalDocument),true);
  assert.equal(await page.evaluate(()=>performance.timeOrigin),origin);
  assert.deepEqual(requests,priorRequests);
});

test('without the extension the fixture has only native channels and thread rows', async t => {
  const {page}=await fixture(t,false);
  assert.deepEqual(await page.getByRole('link').allTextContents(),['General','Native','Help']);
});
