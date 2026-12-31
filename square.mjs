import {fetchSquare} from './throttle.mjs';
import {reserve,track} from './pickup.mjs';
export {PickupNumbers} from './pickup.mjs';
import {checkout} from "./checkout.mjs";
const reply = (status, data) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const fail = (status, error) => reply(status,{error});
const money = amount => ({amount,currency:'USD'});
const pick = (list, n) => {
  if (!Number.isInteger(n) || n<0 || n>=list.length) throw Error('option');
  return list[n];
};

function lines(html, items, testWater=false) {
  // Read only the deployed menu, excluding price-like text in descriptions.
  const catalog = new Map();
  for (const row of html.split('<div class="item').slice(1)) {
    const name = row.match(/<div class="name">([^<]+)/)?.[1].trim();
    const price = row.match(/<div class="price[^"]*">([\s\S]*?)<\/div>/)?.[1];
    if (name && price) catalog.set(name,Array.from(price.matchAll(/\$(\d+)\.(\d\d)/g),m=>Number(m[1]+m[2])));
  }
  if (testWater) catalog.set('Water',[1]);
  if (!Array.isArray(items) || !items.length || items.length>50) throw Error('cart');
  return items.map(({name,qty,size,ice,sugar,flavor,note})=>{
    const prices = catalog.get(name);
    if (!prices || !Number.isInteger(qty) || qty<1 || qty>99 ||
        typeof note!=='string' || note.length>140) throw Error('item');
    const price = pick(prices,size);
    const options = [];
    if (prices.length===2) {
      options.push(pick(['Regular','Large'],size),pick(['Regular ice','Less ice','No ice'],ice),
        pick(['100%','75%','50%','25%','0%'],sugar)+' sugar');
    } else if (ice!==0 || sugar!==0) throw Error('cake');
    options.push(pick(name==='Classic Latte'?['','Vanilla','Caramel','Hazelnut','Pistachio']:[''],flavor));
    const details = [...options,note.trim()].filter(Boolean).join(' · ');
    return {name,quantity:String(qty),base_price_money:money(price+(flavor?60:0)),...(details?{note:details}:{})};
  });
}


async function temporarySandboxTest(req,url,env){
  if(env.CHECKOUT_MODE!=='hosted-test' || url.hostname!=='crafty-sip-sandbox.craftysips2027.workers.dev' ||
    req.method!=='POST' || req.headers.get('origin')!==url.origin ||
    !['/api/checkout','/api/sandbox/pickup'].includes(url.pathname) ||
    Date.now()>1798759836000)return false;
  const input=req.headers.get('x-test-code')||'';
  if(!/^[a-f0-9]{64}$/.test(input))return false;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')==='e28869cc0660cc3a62edb476e8f5d70d10e31548bcc972e8f4005a63404ffaa2';
}

export default {
 async fetch(req,env) {
  const url = new URL(req.url);
  if(await temporarySandboxTest(req,url,env))env={...env,SANDBOX_TEST_CODE:req.headers.get('x-test-code')};
  if(url.pathname==='/api/pickup/status')return track(req,env);
  if (url.pathname.startsWith("/api/checkout")) return checkout(req,env,lines);
  if (url.pathname!=='/api/sandbox/pickup') return env.ASSETS.fetch(req);
  if (env.CHECKOUT_MODE==='live' || ['thecraftysip.com','www.thecraftysip.com'].includes(url.hostname)) return fail(404,'Not found.');
  if (req.method!=='POST' || req.headers.get('origin')!==url.origin ||
      req.headers.get('content-type')!=='application/json') return fail(403,'Invalid request.');
  const {SQUARE_SANDBOX_TOKEN:rawToken,SQUARE_SANDBOX_LOCATION_ID:rawLocation,SANDBOX_TEST_CODE:code}=env;
  const token=rawToken?.replace(/\s/g,'');
  const location_id=rawLocation?.trim();
  if (!token || !location_id || !code || code.length<12) return fail(503,'Square Sandbox is not configured yet.');
  if (req.headers.get('x-test-code')!==code) return fail(403,'Check the private test code.');
  if (!/^[\x21-\x7e]+$/.test(token)) return fail(503,'Check the Sandbox token for invalid characters.');
  if (Number(req.headers.get('content-length'))>32768) return fail(413,'Cart too large.');
  const body=await req.json().catch(()=>null);
  const {id,pickup,items,subtotal}=body||{};
  // Only synthetic inputs on Square's isolated Sandbox API.
  const scenario=body?.scenario;
  const source=scenario==='declined'?'cnon:card-nonce-declined':
    scenario==='cvv'?'cnon:card-nonce-rejected-cvv':
    scenario==='funds'?'cnon:gift-card-nonce-insufficient-funds':'cnon:card-nonce-ok';
  if (typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id) ||
      !(pickup==='ASAP' || (Number.isSafeInteger(pickup) && pickup>=Date.now()+600000 && pickup<=Date.now()+7*86400000)))
    return fail(400,'Select a pickup time within the next seven days.');
  let line_items;
  try {
    const asset=await env.ASSETS.fetch(new URL('/menu',url));
    if (!asset.ok) return fail(503,'Menu unavailable.');
    line_items=lines(await asset.text(),items,true);
  } catch { return fail(400,'Check your items and refresh the menu.'); }
  const total=line_items.reduce((s,i)=>s+i.quantity*i.base_price_money.amount,0);
  if (subtotal!==total) return fail(409,'Menu prices changed. Reload the menu.');
  let ticket;
  try {ticket=await reserve(env,location_id,id,pickup,line_items);}
  catch {return fail(503,'Could not reserve a pickup number. Please try again.');}
  let diagnostic='Square Sandbox';
  async function square(path,payload) {
    diagnostic='Square '+path+' request setup';
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    let res,data;
    try {
      const headers=new Headers({Authorization:'Bearer '+token,'Content-Type':'application/json','Square-Version':'2025-10-16'});
      const init={
        method:'POST',redirect:'manual',signal:controller.signal,
        headers,
        body:JSON.stringify(payload)
      };
      diagnostic='Square '+path+' connection failed';
      res=await fetchSquare('https://connect.squareupsandbox.com/v2/'+path,init);
      diagnostic='Square '+path+' HTTP '+res.status;
      data=await res.json();
    } catch (err) {
      diagnostic+=controller.signal.aborted?' (timeout)':err instanceof TypeError?' (request type)': ' (network or response)';
      throw err;
    } finally {clearTimeout(timer);}
    if (!res.ok) {
      const issue=data.errors?.[0];
      if (/^[A-Z_]{2,64}$/.test(issue?.code||'')) diagnostic+=' '+issue.code;
      if (/^[a-z0-9_.[\]-]{1,100}$/.test(issue?.field||'')) diagnostic+=' ('+issue.field+')';
      throw Error('Square request failed');
    }
    return data;
  }
  let orderId;
  try {
    const {order}=await square('orders',{idempotency_key:id,order:{
      location_id,line_items,reference_id:id,
      fulfillments:[{type:'PICKUP',state:'PROPOSED',pickup_details:{
        recipient:{display_name:'#'+ticket.number+' Crafty Sip Test'},prep_time_duration:'PT10M',
        ...(pickup==='ASAP'?{schedule_type:'ASAP'}:{schedule_type:'SCHEDULED',pickup_at:new Date(pickup).toISOString()})
      }}]
    }});
    orderId=order.id;
    if (!orderId || order.total_money?.amount!==total || order.total_money.currency!=='USD') throw Error('order');
    const {payment}=await square('payments',{idempotency_key:'pay-'+id,location_id,
      source_id:source,order_id:orderId,amount_money:money(total),autocomplete:true});
    if (payment?.status!=='COMPLETED' || payment.order_id!==orderId) throw Error('payment');
    return reply(200,{orderId,paid:true,ticket});
  } catch {
    return fail(502,(orderId?'Order '+orderId+'. ':'')+diagnostic+'. Check Sandbox Orders before retrying.');
  }
 }
};
