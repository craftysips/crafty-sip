import './tests/pickup-email.mjs';
import {DatabaseSync} from 'node:sqlite';
import {PickupNumbers,fulfillmentStatus,businessDay} from './pickup.mjs';
function counter(seed){
  const db=new DatabaseSync(':memory:');
  const sql={exec:(query,...args)=>db.prepare(query).all(...args)};
  const obj=new PickupNumbers({storage:{sql,transactionSync(fn){
    db.exec('BEGIN');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }}});
  seed?.(db);
  return {idFromName:id=>id,get:()=>({fetch:(url,options)=>obj.fetch(new Request(url,options))})};
}
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import app from './square.mjs';
const html=readFileSync(new URL('./menu.html',import.meta.url),'utf8');
const env={PICKUP_NUMBERS:counter(),SQUARE_SANDBOX_TOKEN:'fake',SQUARE_SANDBOX_LOCATION_ID:'loc',TEST_SUBMISSIONS:{limit:async()=>({success:true})},
  ASSETS:{fetch:async()=>new Response(html)}};
const origin='https://crafty-sip-sandbox.craftysips2027.workers.dev';
const item={name:'Strawberry Matcha Latte',size:1,ice:0,sugar:2,flavor:0,qty:2,note:''};
const cart={name:'  小林  ',id:crypto.randomUUID(),pickup:Date.now()+3600000,items:[item],subtotal:1650};
const submit=(changes={},config=env)=>app.fetch(new Request(origin+'/api/sandbox/pickup',{
  method:'POST',headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({...cart,...changes})}),config);
test('Reject invalid configuration, access, pickup, options and pricing before requesting Square',async t=>{
  const spy=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  assert.equal((await submit({},{})).status,503);
  assert.equal((await submit({},{...env,TEST_SUBMISSIONS:{limit:async()=>({success:false})}})).status,429);
  for (const bad of [{pickup:Date.now()},{items:[]},{items:[{...item,flavor:2}]},{items:[{...item,qty:-1}]}])
    assert.equal((await submit(bad)).status,400);
  assert.equal((await submit({subtotal:1})).status,409);
  assert.equal(spy.mock.callCount(),0);
});
test('Scheduled order, payment failure and idempotent retry',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const body=JSON.parse(init.body);
    calls.push({url,body});
    if (url.endsWith('/orders')) return Response.json({order:{id:'test',total_money:{amount:1650,currency:'USD'}}});
    if (calls.length===2) return Response.json({errors:[]},{status:400});
    return Response.json({payment:{status:'COMPLETED',order_id:'test'}});
  });
  assert.equal((await submit()).status,502);
  const result=await (await submit()).json();assert.equal(result.orderId,'test');assert.ok(result.paid);assert.equal(result.ticket.number,1);
  assert.deepEqual(calls.slice(0,2),calls.slice(2));
  assert.equal(calls[0].url,'https://connect.squareupsandbox.com/v2/orders');
  assert.equal(calls[1].url,'https://connect.squareupsandbox.com/v2/payments');
  const order=calls[0].body.order;
  assert.equal(order.fulfillments[0].pickup_details.pickup_at,new Date(cart.pickup).toISOString());
  assert.equal(order.fulfillments[0].pickup_details.recipient.display_name,'#001 小林');
  assert.equal(order.line_items[0].name,'Pickup #001 · Strawberry Matcha Latte');
  assert.match(order.line_items[0].note,/^.*\d+:\d\d .*[ED]ST/);
  assert.match(order.line_items[0].note,/Name: 小林 · Large/);
  assert.equal(order.line_items[0].receiptOptions,undefined);
  assert.equal(order.line_items[0].base_price_money.amount,825);
  assert.match(order.line_items[0].note,/50%/);
  assert.equal(calls[1].body.order_id,'test');
  assert.equal(calls[1].body.source_id,'cnon:card-nonce-ok');
});
test('ASAP lets Square calculate the pickup time from ten minutes of prep',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push(JSON.parse(init.body));
    return Response.json(url.endsWith('/orders')?
      {order:{id:'now',total_money:{amount:1650,currency:'USD'}}}:
      {payment:{status:'COMPLETED',order_id:'now'}});
  });
  assert.equal((await submit({pickup:'ASAP',id:crypto.randomUUID()})).status,200);
  const details=calls[0].order.fulfillments[0].pickup_details;
  assert.equal(details.schedule_type,'ASAP');
  assert.equal(details.prep_time_duration,'PT10M');
  assert.ok(!('pickup_at' in details));
  assert.equal((await submit({pickup:'later'})).status,400);
});
const live='https://thecraftysip.com';
const shop={...env,CHECKOUT_MODE:'live',SQUARE_PRODUCTION_TOKEN:'fake-live',SQUARE_PRODUCTION_LOCATION_ID:'shop',
  PICKUP_TAX_PERCENT:JSON.stringify({default:5}),
  PICKUP_HOURS_ET:JSON.stringify(Object.fromEntries('Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(day=>[day,[0,1440]])))};
const req=(path,data,config=shop,host=live)=>app.fetch(new Request(host+'/api/checkout'+path,data?{
  method:'POST',headers:{origin:host,'content-type':'application/json'},body:JSON.stringify(data)}:{}),config);
test('Closed by default, deny production from preview, enforce times and prices',async t=>{
  const spy=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  assert.equal((await req('/options',null,env)).status,503);
  assert.equal((await req('/options',null,shop,origin)).status,503);
  assert.equal((await req('/options',null,{...shop,PICKUP_TAX_PERCENT:undefined})).status,503);
  const order={...cart,name:'Test',pickup:'ASAP'};
  assert.equal((await req('',order,{...shop,PICKUP_HOURS_ET:'{}'})).status,400);
  assert.equal((await req('',{...order,subtotal:1})).status,409);
  assert.equal(spy.mock.callCount(),0);
});
test('Hosted checkout uses validated items, correct host, pickup, taxes and verified payment',async t=>{
  const orderId='testOrder123';
  let paid=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.ok(url.startsWith('https://connect.squareup.com/v2/'));
    assert.equal(opts.headers.Authorization,'Bearer fake-live');
    if(opts.method==='POST'){
      const {order,checkout_options}=JSON.parse(opts.body);
      assert.equal(order.location_id,'shop');
      assert.equal(order.taxes[0].percentage,'5');
      assert.equal(order.fulfillments[0].pickup_details.schedule_type,'SCHEDULED');
      assert.equal(checkout_options.redirect_url,live+'/menu?checkout=return');
      return Response.json({payment_link:{order_id:orderId,url:'https://square.link/u/test'}});
    }
    if(url.endsWith('orders/'+orderId))return Response.json({order:{id:orderId,location_id:'shop',
      reference_id:cart.id,tenders:[{payment_id:'p1'}],total_money:{amount:1733}}});
    return Response.json({payment:{status:paid?'COMPLETED':'PENDING',order_id:orderId,
      location_id:'shop',amount_money:{amount:1733,currency:'USD'}}});
  });
  const pickup=(await (await req('/options')).json()).slots[0];
  assert.equal((await (await req('',{...cart,name:'Test',pickup})).json()).orderId,orderId);
  const status=async()=> (await req('/status',{id:cart.id,orderId})).json();
  assert.equal((await status()).paid,false);
  paid=true;
  assert.deepEqual(await status(),{paid:true,total:1733});
  assert.equal((await req('/status',{id:crypto.randomUUID(),orderId})).status,404);
});

test('One sequence per ET pickup date including concurrent orders and retries',async()=>{
  const instance=counter().get();
  const call=(id,at)=>instance.fetch('https://test.local/',{method:'POST',body:JSON.stringify({id,at})}).then(r=>r.json());
  const t=Date.parse('2099-01-01T04:59:59Z');
  const results=await Promise.all(Array.from({length:60},(_,i)=>call(i.toString(),t)));
  assert.equal(new Set(results.map(row=>row.number)).size,60);
  assert.equal(results[0].number,1);
  assert.equal(results[59].number,60);
  assert.equal(results[0].day,'2098-12-31');
  assert.equal((await call('next',t+1000)).number,1);
  assert.deepEqual((await call('0',t)),results[0]);
  assert.equal((await call('next2',t+1000)).number,2);
  assert.equal(businessDay(Date.parse('2026-07-01T03:59:59Z')),'2026-06-30');
  assert.equal(businessDay(Date.parse('2026-07-01T04:00:00Z')),'2026-07-01');
});
test('Only matched receipts can see fulfillment status, no customer data returned',async t=>{
  const config={...env,PICKUP_NUMBERS:counter()};
  const orderId='realisticOrder123';
  let phase='PROPOSED';
  const spy=t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(init.method==='POST')return Response.json(url.endsWith('/orders')?
      {order:{id:orderId,total_money:{amount:1650,currency:'USD'}}}:
      {payment:{status:'COMPLETED',order_id:orderId}});
    return Response.json({order:{id:url.split('/').pop(),reference_id:url.endsWith(orderId)?cart.id:'other',
      location_id:'loc',fulfillments:[{type:'PICKUP',state:phase,recipient:{display_name:'private'}}]}});
  });
  const {ticket}=await (await submit({},config)).json();
  const sent=JSON.parse(spy.mock.calls[0].arguments[1].body).order;
  assert.match(sent.fulfillments[0].pickup_details.recipient.display_name,/^#001 /);
  assert.match(sent.line_items[0].name,/^Pickup #001 · /);
  const get=(tracking,oid=orderId)=>app.fetch(new Request(origin+'/api/pickup/status',{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({tracking,orderId:oid})}),config);
  assert.equal((await get(crypto.randomUUID())).status,404);
  assert.equal((await get(ticket.tracking,'otherOrder123')).status,404);
  for(const [key,status] of Object.entries({PROPOSED:'received',RESERVED:'preparing',PREPARED:'ready',
    COMPLETED:'completed',CANCELED:'canceled',FAILED:'failed'})){
    phase=key;
    assert.deepEqual(await (await get(ticket.tracking)).json(),{status});
  }
  assert.equal(fulfillmentStatus({state:'OPEN'}),null);
});

const worker='https://crafty-sip-sandbox.craftysips2027.workers.dev';
const testShop=()=>({...env,PICKUP_NUMBERS:counter(),CHECKOUT_MODE:'hosted-test',
  PICKUP_HOURS_ET:shop.PICKUP_HOURS_ET,PICKUP_TAX_PERCENT:'{"default":0}'});
const water={...item,name:'Water',qty:1,size:0,sugar:0};
const waterCart=()=>({id:crypto.randomUUID(),pickup:'ASAP',items:[water],name:'Test',subtotal:1});
const hostedRequest=(config,data)=>app.fetch(new Request(worker+'/api/checkout',{
  method:'POST',headers:{origin:worker,'content-type':'application/json'},body:JSON.stringify(data)
}),config);
test('Both Square paths require a pickup name before contacting Square',async t=>{
  const cfg=testShop();
  const spy=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  for(const name of [undefined,null,42,'  ','\u200b','a\nb','x'.repeat(61)]){
    const data={...waterCart(),name};
    assert.equal((await hostedRequest(cfg,data)).status,400);
    assert.equal((await submit(data,cfg)).status,400);
  }
  assert.equal(spy.mock.callCount(),0);
});
test('Water at one cent is available in Sandbox only and rate limited',async t=>{
  const cfg=testShop(),data=waterCart();
  const spy=t.mock.method(globalThis,'fetch',async()=>Response.json({
    payment_link:{order_id:'waterOrder',url:'https://sandbox.square.link/u/test'}}));
  assert.equal((await req('',data)).status,400);
  assert.equal((await hostedRequest({...cfg,TEST_SUBMISSIONS:{limit:async()=>({success:false})}},data)).status,429);
  assert.equal((await hostedRequest(cfg,{...data,subtotal:0})).status,409);
  assert.equal(spy.mock.callCount(),0);
  assert.equal((await hostedRequest(cfg,data)).status,200);
  const body=JSON.parse(spy.mock.calls[0].arguments[1].body);
  assert.equal(body.order.line_items[0].name,'Pickup #001 · Water');
  assert.match(body.order.line_items[0].note,/^ASAP · Name: Test$/);
  assert.match(body.order.fulfillments[0].pickup_details.recipient.display_name,/^#\d+ Test$/);
  assert.equal(body.order.line_items[0].base_price_money.amount,1);
  assert.equal(body.checkout_options.redirect_url,worker+'/menu?checkout=return');
  assert.equal(body.order.taxes.length,0);
});
test('20 parallel sandbox orders stay paired with their own payment, ticket and tracking key',async t=>{
  const cfg=testShop(),ids=new Map(),pays=new Set();
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/orders')){
      const ref=body.order.reference_id;
      ids.set(ref,body.order.line_items[0].name);
      await new Promise(resolve=>setImmediate(resolve));
      return Response.json({order:{id:ref,total_money:{amount:1,currency:'USD'}}});
    }
    pays.add(body.order_id);
    return Response.json({payment:{status:'COMPLETED',order_id:body.order_id}});
  });
  const batch=Array.from({length:20},waterCart);
  const results=await Promise.all(batch.map(data=>submit(data,cfg).then(r=>r.json())));
  assert.equal(ids.size,20);
  assert.equal(pays.size,20);
  assert.equal(new Set(results.map(o=>o.ticket.number)).size,20);
  assert.equal(new Set(results.map(o=>o.ticket.tracking)).size,20);
  results.forEach((o,i)=>{
    assert.equal(o.orderId,batch[i].id);
    assert.ok(o.paid && pays.has(o.orderId));
    assert.equal(ids.get(o.orderId),'Pickup #'+String(o.ticket.number).padStart(3,'0')+' · Water');
  });
});
test('20 parallel hosted checkout submissions repeated twice reuse the same keys and tickets per cart',async t=>{
  const cfg=testShop(),batch=Array.from({length:20},waterCart),keys=new Map();
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const {idempotency_key:key,order}=JSON.parse(init.body);
    assert.equal(key,order.reference_id);
    if(keys.has(key))assert.deepEqual(keys.get(key),order);
    keys.set(key,order);
    return Response.json({payment_link:{order_id:key,url:'https://sandbox.square.link/u/'+key}});
  });
  const results=await Promise.all([...batch,...batch].map(data=>hostedRequest(cfg,data).then(r=>r.json())));
  assert.equal(keys.size,20);
  assert.equal(new Set(results.map(o=>o.ticket.number)).size,20);
  batch.forEach((data,i)=>{
    assert.equal(results[i].orderId,data.id);
    assert.deepEqual(results[i],results[i+20]);
  });
});
test('Timeout, rate limit, wrong link host, then retry with the original key',async t=>{
  const cfg=testShop(),data=waterCart(),keys=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    keys.push(JSON.parse(init.body).idempotency_key);
    if(keys.length===1)throw new DOMException('timeout','TimeoutError');
    if(keys.length===2)return new Response(null,{status:429,headers:{'Retry-After':'60'}});
    return Response.json({payment_link:{order_id:'testWater',url:keys.length===3?'https://square.link/u/test':'https://sandbox.square.link/u/test'}});
  });
  for(const status of [502,502,502,200])assert.equal((await hostedRequest(cfg,data)).status,status);
  assert.deepEqual(keys,[data.id,data.id,data.id,data.id]);
});
test('Declined, failed, canceled, pending, refunded and mismatched payments never produce paid receipts',async t=>{
  const cfg=testShop(),id=crypto.randomUUID(),orderId='testOrder456';
  const base={status:'COMPLETED',order_id:orderId,location_id:'loc',amount_money:{amount:1,currency:'USD'}};
  let payment;
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('orders/'+orderId)?
    {order:{id:orderId,reference_id:id,location_id:'loc',tenders:[{payment_id:'test'}],total_money:base.amount_money}}:{payment}));
  for(const patch of [{status:'FAILED'},{status:'CANCELED'},{status:'PENDING'},{status:'APPROVED'},
      {refunded_money:{amount:1}},{order_id:'different'},{location_id:'different'},
      {amount_money:{amount:2,currency:'USD'}},{amount_money:{amount:1,currency:'CAD'}}]){
    payment={...base,...patch};
    assert.deepEqual(await (await req('/status',{id,orderId},cfg,worker)).json(),{paid:false});
  }
});
test('Reject late ASAP pickup and closed holiday in Eastern time',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-31T23:55:00-05:00'));
  const cfg={...testShop(),PICKUP_HOURS_ET:'{"Thu":[600,1440],"Fri":[600,1440],"2027-01-01":[]}'};
  const opts=await (await req('/options',null,cfg,worker)).json();
  assert.equal(opts.asap,false);
  assert.ok(opts.slots.every(at=>businessDay(at)!=='2027-01-01'));
  assert.equal((await hostedRequest(cfg,waterCart())).status,400);
  assert.equal((await hostedRequest(cfg,{...waterCart(),pickup:Date.parse('2027-01-01T12:00:00-05:00')})).status,400);
});

test('Sandbox provider rejections never return a successful order or ticket',async t=>{
  const cfg=testShop();
  let failure;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const data=JSON.parse(init.body);
    if (url.endsWith('/orders'))return Response.json({order:{id:'declinedTest',total_money:{amount:1,currency:'USD'}}});
    const errors={
      'cnon:card-nonce-declined':'CARD_DECLINED',
      'cnon:card-nonce-rejected-cvv':'CVV_FAILURE',
      'cnon:gift-card-nonce-insufficient-funds':'INSUFFICIENT_FUNDS'
    };
    failure=errors[data.source_id];
    return Response.json({errors:[{code:failure}]},{status:400});
  });
  for(const [scenario,expected] of Object.entries({declined:'CARD_DECLINED',cvv:'CVV_FAILURE',funds:'INSUFFICIENT_FUNDS'})){
    const res=await submit({...waterCart(),scenario},cfg);
    const data=await res.json();
    assert.equal(res.status,502);
    assert.equal(failure,expected);
    assert.ok(data.error.includes(expected));
    assert.ok(!data.paid && !data.ticket);
  }
});

import {fetchSquare} from './throttle.mjs';
test('Retry 429 with backoff, same POST body and key, and stop on declines or long wait',async t=>{
  const init={method:'POST',body:JSON.stringify({idempotency_key:crypto.randomUUID()})};
  const waits=[],codes=[429,429,200,400,429];
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.body,init.body);
    const status=codes.shift();
    return new Response('{}',{status,headers:{'Retry-After':codes.length?'1':'60'}});
  });
  const send=()=>fetchSquare('https://connect.squareupsandbox.com/v2/orders',init,ms=>waits.push(ms));
  assert.equal((await send()).status,200);
  assert.equal(waits.length,2);
  assert.ok(waits.every(x=>x>=1000));
  assert.equal((await send()).status,400);
  assert.equal((await send()).status,429);
  assert.equal(mock.mock.callCount(),5);
});
test('Live test water is opt-in and expires on both menu and server',async t=>{
  const enabled={...shop,TEST_WATER_UNTIL_UTC:new Date(Date.now()+60000).toISOString()};
  const expired={...shop,TEST_WATER_UNTIL_UTC:new Date(Date.now()-60000).toISOString()};
  t.mock.method(globalThis,'fetch',async()=>Response.json({payment_link:{order_id:'testWater',url:'https://square.link/u/test'}}));
  for(const [cfg,allowed] of [[shop,false],[expired,false],[enabled,true]]){
    assert.equal((await (await req('/options',null,cfg)).json()).testWater,allowed);
    assert.equal((await req('',waterCart(),cfg)).status,allowed?200:400);
  }
});

test('Both anonymous Sandbox entry points are restricted to the designated host and fail closed without a limiter',async t=>{
  const spy=t.mock.method(globalThis,'fetch',()=>{throw Error('must not contact Square')});
  const cfg=testShop();
  for (const path of ['/api/sandbox/pickup','/api/checkout']) {
    for(const [host,environment,status] of [
      [live,cfg,404],['https://other.workers.dev',cfg,404],[worker,{...cfg,TEST_SUBMISSIONS:undefined},503]
    ]) {
      const request=new Request(host+path,{method:'POST',headers:{origin:host,'content-type':'application/json'},body:JSON.stringify(waterCart())});
      assert.equal((await app.fetch(request,environment)).status,status);
    }
  }
  assert.equal(spy.mock.callCount(),0);
});

test('Water stays available after the old cutoff with correct tax, hours and cart limits',async t=>{
  const vars=JSON.parse(readFileSync(new URL('./wrangler.checkout.jsonc',import.meta.url))).vars;
  const now=Date.parse('2027-01-05T13:00:00Z');
  t.mock.method(Date,'now',()=>now);
  const cfg={...shop,...vars,PICKUP_NUMBERS:counter(),WATER_SUBMISSIONS:{limit:async()=>({success:true})}};
  const send=body=>app.fetch(new Request(live+'/api/checkout'+(body?'':'/options'),{
    method:body?'POST':'GET',headers:{origin:live,'content-type':'application/json'},body:JSON.stringify(body)
  }),cfg);
  const opts=await (await send()).json();
  assert.equal(opts.waterOnly,true);
  assert.equal(opts.testWater,true);
  assert.equal(opts.asap,false);
  assert.equal(new Date(opts.slots[0]).getUTCHours(),16);
  assert.equal(new Date(opts.slots[0]).getUTCMinutes(),15);
  assert.equal(opts.live,true);
  const order={...waterCart(),pickup:opts.slots[0]};
  const spy=t.mock.method(globalThis,'fetch',async()=>Response.json({payment_link:{order_id:'waterTest',url:'https://square.link/u/mock'}}));
  for(const change of [{items:[water,item]},{items:[item]},{items:[{...water,qty:2}]},{subtotal:2},{pickup:'ASAP'},{pickup:opts.slots[0]+345*60000}])
    assert.equal((await send({...order,...change})).status,400);
  assert.equal(spy.mock.callCount(),0);
  assert.equal((await send(order)).status,200);
  const payload=JSON.parse(spy.mock.calls[0].arguments[1].body);
  assert.equal(payload.order.line_items[0].base_price_money.amount,1);
  assert.deepEqual(payload.order.taxes,[]);
  cfg.WATER_SUBMISSIONS.limit=async()=>({success:false});
  assert.equal((await send(order)).status,429);
  cfg.WATER_AVAILABLE='false';
  assert.equal((await (await send()).json()).demo,true);
  assert.equal((await send(order)).status,403);
  assert.equal(spy.mock.callCount(),1);
});
test('Preserve existing #101, start at #001 and skip any reserved numbers',async()=>{
  const at=Date.parse('2099-05-01T18:00:00Z');
  const obj=counter(db=>db.prepare('INSERT INTO tickets VALUES(?,?,?,?,?)').run('prior',businessDay(at),101,'old',at)).get();
  const reserve=id=>obj.fetch('https://test.local/',{method:'POST',body:JSON.stringify({id,at})}).then(r=>r.json());
  for(let n=1;n<=100;n++)assert.equal((await reserve('req'+n)).number,n);
  assert.equal((await reserve('prior')).number,101);
  assert.equal((await reserve('after')).number,102);
});

test('Recover only the original unpaid link, refuse mismatches and verify cancellation',async t=>{
  const id=crypto.randomUUID(),orderId='pendingOrder',linkId='originalLink';
  const order={id:orderId,state:'DRAFT',reference_id:id,location_id:'shop',created_at:new Date().toISOString()};
  const link={id:linkId,order_id:orderId,url:'https://square.link/u/demo'};
  let deletes=0,paid=false,fail=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(opts.method==='DELETE'){
      deletes++;
      return Response.json({cancelled_order_id:fail?'other':orderId});
    }
    assert.equal(opts.method,'GET');
    if(url.endsWith('orders/'+orderId))return Response.json({order});
    if(url.endsWith('payments/p1'))return Response.json({payment:{order_id:orderId,location_id:'shop',status:paid?'COMPLETED':'PENDING',amount_money:{amount:1,currency:'USD'}}});
    assert.ok(url.endsWith('payment-links/'+linkId));
    return Response.json({payment_link:link});
  });
  const send=async(action,changes={})=>req('/status',{id,orderId,linkId,action,...changes});
  assert.equal((await (await send('check')).json()).url,undefined);
  assert.equal((await (await send('resume')).json()).url,link.url);
  assert.equal((await send('cancel',{id:crypto.randomUUID()})).status,404);
  link.order_id='other';
  assert.equal((await send('cancel')).status,404);
  link.order_id=orderId;
  link.url='https://example.com/';
  assert.equal((await send('resume')).status,404);
  link.url='https://square.link/u/demo';
  order.created_at=new Date(0).toISOString();
  assert.equal((await (await send('resume')).json()).expired,true);
  order.tenders=[{payment_id:'p1'}];order.total_money={amount:1};
  assert.deepEqual(await (await send('cancel')).json(),{paid:false});
  paid=true;
  for(const action of ['resume','cancel'])assert.deepEqual(await (await send(action)).json(),{paid:true,total:1});
  assert.equal(deletes,0);
  delete order.tenders;
  fail=true;
  assert.equal((await send('cancel')).status,502);
  fail=false;
  assert.equal((await (await send('cancel')).json()).closed,true);
  assert.equal(deletes,2);
});

test('Square receipt highlights the pickup number once in the first item title',async t=>{
  const cfg={...shop,PICKUP_NUMBERS:counter(),TEST_WATER_UNTIL_UTC:new Date(Date.now()+60000).toISOString()};
  const spy=t.mock.method(globalThis,'fetch',async()=>Response.json({payment_link:{order_id:'mixedTest',url:'https://square.link/u/mock'}}));
  const response=await req('',{...waterCart(),items:[water,item],subtotal:1651},cfg);
  assert.equal(response.status,200);
  const {order}=JSON.parse(spy.mock.calls[0].arguments[1].body);
  assert.deepEqual(order.line_items.map(i=>i.name),['Pickup #001 · Water',item.name]);
  assert.equal(order.line_items[0].note,'ASAP · Name: Test');
  assert.match(order.line_items[1].note,/^Pickup #001 · ASAP · Large/);
});
