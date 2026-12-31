import {DatabaseSync} from 'node:sqlite';
import {PickupNumbers,fulfillmentStatus,businessDay} from './pickup.mjs';
function counter(){
  const db=new DatabaseSync(':memory:');
  const sql={exec:(query,...args)=>db.prepare(query).all(...args)};
  const obj=new PickupNumbers({storage:{sql,transactionSync(fn){
    db.exec('BEGIN');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }}});
  return {idFromName:id=>id,get:()=>({fetch:(url,options)=>obj.fetch(new Request(url,options))})};
}
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import app from './square.mjs';
const html=readFileSync(new URL('./menu.html',import.meta.url),'utf8');
const env={PICKUP_NUMBERS:counter(),SQUARE_SANDBOX_TOKEN:'fake',SQUARE_SANDBOX_LOCATION_ID:'loc',SANDBOX_TEST_CODE:'example-only',
  ASSETS:{fetch:async()=>new Response(html)}};
const origin='https://test.example';
const item={name:'Strawberry Matcha Latte',size:1,ice:0,sugar:2,flavor:0,qty:2,note:''};
const cart={id:crypto.randomUUID(),pickup:Date.now()+3600000,items:[item],subtotal:1650};
const submit=(changes={},config=env,code='example-only')=>app.fetch(new Request(origin+'/api/sandbox/pickup',{
  method:'POST',headers:{origin,'content-type':'application/json','x-test-code':code},
  body:JSON.stringify({...cart,...changes})}),config);
test('Reject invalid configuration, access, pickup, options and pricing before requesting Square',async t=>{
  const spy=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  assert.equal((await submit({},{})).status,503);
  assert.equal((await submit({},env,'wrong')).status,403);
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
  const result=await (await submit()).json();assert.equal(result.orderId,'test');assert.ok(result.paid);assert.equal(result.ticket.number,101);
  assert.deepEqual(calls.slice(0,2),calls.slice(2));
  assert.equal(calls[0].url,'https://connect.squareupsandbox.com/v2/orders');
  assert.equal(calls[1].url,'https://connect.squareupsandbox.com/v2/payments');
  const order=calls[0].body.order;
  assert.equal(order.fulfillments[0].pickup_details.pickup_at,new Date(cart.pickup).toISOString());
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
  assert.equal(results[0].number,101);
  assert.equal(results[59].number,160);
  assert.equal(results[0].day,'2098-12-31');
  assert.equal((await call('next',t+1000)).number,101);
  assert.deepEqual((await call('0',t)),results[0]);
  assert.equal((await call('next2',t+1000)).number,102);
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
  assert.match(sent.fulfillments[0].pickup_details.recipient.display_name,/^#101 /);
  assert.match(sent.line_items[0].note,/^#101 /);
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
