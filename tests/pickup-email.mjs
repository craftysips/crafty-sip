import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import app from '../square.mjs';
import {PickupNumbers} from '../pickup.mjs';
import {recipient} from '../pickup-email.mjs';

const sandboxHost='https://crafty-sip-sandbox.craftysips2027.workers.dev';
const menu=readFileSync(new URL('../menu.html',import.meta.url),'utf8');
const email='guest+coffee@example.org';
function setup(t,sandbox=false){
  const origin=sandbox?sandboxHost:'https://thecraftysip.com';
  let now=Date.now(), wake=null;
  t.mock.method(Date,'now',()=>now);
  const db=new DatabaseSync(':memory:');
  const sql={exec:(q,...values)=>db.prepare(q).all(...values)};
  const storage={sql,transactionSync:fn=>fn(),getAlarm:async()=>wake,setAlarm:async at=>{wake=at;}};
  const env={CHECKOUT_MODE:'live',PICKUP_EMAIL:'on',RESEND_API_KEY:'fake-key',
    SQUARE_PRODUCTION_TOKEN:'fake-live',SQUARE_PRODUCTION_LOCATION_ID:'shop',
    ASSETS:{fetch:async()=>new Response(menu)},PICKUP_TAX_PERCENT:'{"default":5}',
    PICKUP_HOURS_ET:JSON.stringify(Object.fromEntries('Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(day=>[day,[0,1440]])))};
  if(sandbox){
    env.CHECKOUT_MODE='hosted-test';
    env.SQUARE_SANDBOX_TOKEN='fake-test';
    env.SQUARE_SANDBOX_LOCATION_ID='shop';
    env.TEST_SUBMISSIONS={limit:async()=>({success:true})};
    delete env.SQUARE_PRODUCTION_TOKEN;
    delete env.SQUARE_PRODUCTION_LOCATION_ID;
  }
  const obj=new PickupNumbers({storage},env);
  env.PICKUP_NUMBERS={idFromName:id=>id,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})};
  const id=crypto.randomUUID(),orderId='order1234';
  const order={id:orderId,reference_id:id,location_id:'shop',total_money:{amount:1733,currency:'USD'},
    fulfillments:[{type:'PICKUP',state:'RESERVED'}],tenders:[{payment_id:'p1'}]};
  const payment={status:'COMPLETED',order_id:orderId,location_id:'shop',amount_money:{amount:1733,currency:'USD'}};
  const sent=[],links=[];
  const mock={env,order,payment,sent,links,fail:false,
    row:()=>sql.exec('SELECT * FROM pickup_mail')[0],
    async tick(delta){
      assert.ok(wake!==null);
      now=delta?now+delta:wake;
      wake=null;
      await obj.alarm();
    },
    advance:delta=>{now+=delta;},
    scheduled:()=>wake,
    options:()=>app.fetch(new Request(origin+'/api/checkout/options'),env).then(r=>r.json()),
    submit:(address=email)=>post('/api/checkout',{id,name:'Test',email:address,pickup:'ASAP',subtotal:1650,
      items:[{name:'Strawberry Matcha Latte',size:1,ice:0,sugar:2,flavor:0,qty:2,note:''}]}),
    track:receipt=>post('/api/pickup/status',{receipt})
  };
  function post(path,body){
    return app.fetch(new Request(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},
      body:JSON.stringify(body)}),env);
  }
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url==='https://api.resend.com/emails'){
      sent.push({body:JSON.parse(init.body),key:init.headers['Idempotency-Key']});
      if(mock.fail)throw Error('Timeout');
      return Response.json({id:'accepted'});
    }
    if(sandbox&&!url.startsWith('https://connect.squareupsandbox.com/'))throw Error('Unexpected live request');
    if(url.endsWith('/payment-links')){
      links.push(init.body);
      return Response.json({payment_link:{url:sandbox?'https://sandbox.square.link/u/test':'https://square.link/u/test',order_id:orderId}});
    }
    if(url.endsWith('/orders/'+orderId))return Response.json({order});
    if(url.endsWith('/payments/p1'))return Response.json({payment});
    throw Error('Unexpected fetch');
  });
  return mock;
}

test('Feature off without key, no address required, sandbox restricts recipients',async t=>{
  const m=setup(t);
  assert.equal((await m.options()).pickupEmail,true);
  const sandbox={...m.env,CHECKOUT_MODE:'hosted-test'};
  assert.equal(recipient(email,sandbox),null);
  assert.equal(recipient('delivered@resend.dev',sandbox),'delivered@resend.dev');
  for(const bad of [32,[],null,'a@b','a@.com','a@x.com,b@x.org','a@x.org\nbcc:other@example.org'])
    assert.equal((await m.submit(bad)).status,400);
  delete m.env.RESEND_API_KEY;
  assert.equal((await m.options()).pickupEmail,false);
  assert.equal((await m.submit()).status,400);
  assert.equal((await m.submit('')).status,200);
  assert.equal(m.scheduled(),null);
  assert.equal(m.row(),undefined);
});

test('No browser return required, concurrent retry, private link and live status, no recipient reassignment',async t=>{
  const m=setup(t);
  const [first,second]=await Promise.all([m.submit(),m.submit()]);
  assert.equal(first.status,200);
  const {ticket}=await first.json();
  assert.deepEqual((await second.json()).ticket,ticket);
  assert.equal((await m.submit('other@example.org')).status,409);
  assert.ok(m.links.every(link=>!link.includes(email)));
  assert.equal(m.sent.length,0);
  m.payment.status='PENDING';
  await m.tick();
  assert.equal(m.sent.length,0);
  m.payment.status='COMPLETED';
  await m.tick();
  assert.equal(m.sent.length,1);
  assert.equal(m.row().email,null);
  assert.equal(m.scheduled(),null);
  const {body}=m.sent[0];
  assert.deepEqual(body.to,[email]);
  assert.match(body.subject,/#001/);
  assert.match(body.html,/Strawberry Matcha Latte × 2/);
  assert.match(body.html,/Large · Regular Ice · 50% Sugar/);
  assert.match(body.html,/THE CRAFTY SIP/);
  assert.match(body.html,/Pickup #001/);
  assert.match(body.text,/\$17\.33/);
  const token=body.text.match(/https:\/\/thecraftysip.com\/menu#pickup=([0-9a-f-]{36})/)[1];
  assert.ok(body.html.includes('#pickup='+token));
  assert.equal((await m.track(ticket.tracking)).status,404);
  assert.equal((await m.track(crypto.randomUUID())).status,404);
  assert.equal((await m.track('101')).status,400);
  m.order.fulfillments[0].state='PREPARED';
  assert.deepEqual(await (await m.track(token)).json(),{number:1,pickupAt:ticket.pickupAt,status:'ready'});
  m.order.reference_id=crypto.randomUUID();
  assert.equal((await m.track(token)).status,404);
  m.advance(31*86400000);
  assert.equal((await m.track(token)).status,404);
  assert.equal(m.sent.length,1);
});

test('Wrong shop, refunded, mismatched amount, canceled and abandoned orders never email',async t=>{
  const m=setup(t);
  await m.submit();
  for(const patch of [{location_id:'other'},{refunded_money:{amount:1}},
    {amount_money:{currency:'USD',amount:1}},{order_id:'different'}]){
    const original={...m.payment};
    Object.assign(m.payment,patch);
    await m.tick();
    for(const key of Object.keys(patch))m.payment[key]=original[key];
  }
  m.order.state='CANCELED';
  await m.tick();
  await m.tick(3*3600000);
  assert.equal(m.row().email,null);
  assert.equal(m.scheduled(),null);
  assert.equal(m.sent.length,0);
});

test('Ambiguous email timeout retries the same body and idempotency key, then stops',async t=>{
  const m=setup(t);
  await m.submit();
  m.fail=true;
  await m.tick();
  m.fail=false;
  await m.tick();
  assert.equal(m.sent.length,2);
  assert.deepEqual(m.sent[0],m.sent[1]);
  assert.ok(m.sent[0].key);
  assert.equal(m.row().email,null);
  assert.equal(m.scheduled(),null);
});

test('Hosted Sandbox checkout only accepts the Resend test inbox and keeps links on its host',async t=>{
  const m=setup(t,true);
  const options=await m.options();
  assert.equal(options.live,false);
  assert.equal(options.pickupEmail,true);
  assert.equal((await m.submit(email)).status,400);
  assert.equal(m.links.length,0);
  assert.equal((await m.submit('delivered@resend.dev')).status,200);
  await m.tick();
  assert.equal(m.sent.length,1);
  const {body}=m.sent[0];
  assert.deepEqual(body.to,['delivered@resend.dev']);
  assert.ok(body.text.includes(sandboxHost+'/menu?checkout=test#pickup='+m.row().receipt));
  assert.equal((await m.track(m.row().receipt)).status,200);
});

test('Turning off pickup email before the next check stops delivery and clears the address',async t=>{
  const m=setup(t);
  assert.equal((await m.submit()).status,200);
  m.env.PICKUP_EMAIL='off';
  await m.tick();
  assert.equal(m.sent.length,0);
  assert.equal(m.row().email,null);
  assert.equal(m.row().items,null);
  assert.equal(m.scheduled(),null);
});

test('Default shop build stays static and the separate checkout config starts with no live credentials',()=>{
  const config=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
  const shop=config('wrangler.jsonc'), checkout=config('wrangler.checkout.jsonc');
  assert.equal(shop.main,undefined);
  assert.equal(checkout.main,'square.mjs');
  assert.equal(checkout.vars.CHECKOUT_MODE,'water-only');
  assert.equal(checkout.vars.PICKUP_EMAIL,'off');
  assert.equal(checkout.vars.SQUARE_PRODUCTION_TOKEN,undefined);
  assert.equal(checkout.assets.binding,'ASSETS');
  assert.equal(checkout.durable_objects.bindings[0].name,'PICKUP_NUMBERS');
  assert.equal(checkout.vars?.RESEND_API_KEY,undefined);
  assert.equal(config('sandbox/wrangler.jsonc').vars.CHECKOUT_MODE,'hosted-test');
});
