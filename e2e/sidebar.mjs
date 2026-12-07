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
  assert.equal(await card.evaluate(el=>el.data.version),'0.4.1');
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

test('without the extension the fixture has only native channels and thread rows', async t => {
  const {page}=await fixture(t,false);
  assert.deepEqual(await page.getByRole('link').allTextContents(),['General','Native','Help']);
});
