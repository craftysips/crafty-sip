import {fetchSquare} from './throttle.mjs';
import {reserve} from './pickup.mjs';
// Live checkout never uses test credentials or a simulated card.
const json=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const error=(status,message)=>json(status,{error:message});
const minute=60000;
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function openAt(hours,ms) {
  const p=Object.fromEntries(clock.formatToParts(ms).map(v=>[v.type,v.value]));
  const key=p.year+'-'+p.month+'-'+p.day;
  const range=hours[key]??hours[p.weekday];
  if(!Array.isArray(range)||range.length!==2||!range.every(n=>Number.isInteger(n)&&n>=0&&n<=1440))return false;
  const time=Number(p.hour)*60+Number(p.minute);
  return time>=range[0] && time<range[1];
}
function validSlot(hours,at) {
  return openAt(hours,at-10*minute)&&openAt(hours,at);
}
function config(env,url) {
  const live=env.CHECKOUT_MODE==='live' && ['thecraftysip.com','www.thecraftysip.com'].includes(url.hostname);
  const sandbox=env.CHECKOUT_MODE==='hosted-test' && url.hostname.endsWith('.workers.dev');
  if(!live&&!sandbox)return;
  const token=(live?env.SQUARE_PRODUCTION_TOKEN:env.SQUARE_SANDBOX_TOKEN)?.trim();
  const location=(live?env.SQUARE_PRODUCTION_LOCATION_ID:env.SQUARE_SANDBOX_LOCATION_ID)?.trim();
  if(!token||!location||(!live&&!(env.SANDBOX_TEST_CODE?.length>=12)))return;
  try {
    const hours=JSON.parse(env.PICKUP_HOURS_ET);
    const rates=JSON.parse(env.PICKUP_TAX_PERCENT);
    if(hours&&rates&&typeof hours==='object'&&typeof rates==='object')return {live,token,location,hours,rates};
  } catch {}
}
async function square(cfg,path,body) {
  const base=cfg.live?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
  const response=await fetchSquare(base+'/v2/'+path,{
    method:body?'POST':'GET',redirect:'manual',
    headers:{Authorization:'Bearer '+cfg.token,'Content-Type':'application/json','Square-Version':'2025-10-16'},
    body:body?JSON.stringify(body):undefined
  });
  if(!response.ok){
    const code=(await response.json().catch(()=>null))?.errors?.[0]?.code;
    const failure=Error('Square unavailable');
    if(typeof code==='string' && /^[A-Z_]{2,60}$/.test(code))failure.squareCode=code;
    throw failure;
  }
  return response.json();
}
export async function checkout(req,env,lines) {
  const url=new URL(req.url),cfg=config(env,url),now=Date.now();
  if(!cfg||url.protocol!=='https:')return error(503,'Online checkout is closed.');
  // A future live penny test requires an explicit, expiring store setting.
  const testWater=!cfg.live || now<Date.parse(env.TEST_WATER_UNTIL_UTC||'');
  if(url.pathname==='/api/checkout/options'&&req.method==='GET'){
    const slots=[];
    for(let at=Math.ceil((now+15*minute)/(15*minute))*15*minute;at<now+7*86400000;at+=15*minute)
      if(validSlot(cfg.hours,at))slots.push(at);
    return json(200,{live:cfg.live,testWater,asap:validSlot(cfg.hours,now+10*minute),slots});
  }
  if(req.method!=='POST'||req.headers.get('origin')!==url.origin||req.headers.get('content-type')!=='application/json')
    return error(403,'Invalid request.');
  if(Number(req.headers.get('content-length'))>32768)return error(413,'Cart too large.');
  const data=await req.json().catch(()=>null);
  if(!/^[0-9a-f-]{36}$/.test(data?.id||''))return error(400,'Invalid checkout.');
  const {id,pickup,items,name,subtotal,orderId}=data;
  try {
    if(url.pathname==='/api/checkout/status'){
      if(!/^[A-Za-z0-9_-]{8,100}$/.test(orderId||''))return error(400,'Invalid order.');
      const {order}=await square(cfg,'orders/'+orderId);
      if(order.reference_id!==id||order.location_id!==cfg.location||order.id!==orderId)return error(404,'Order unavailable.');
      const pid=order.tenders?.[0]?.payment_id||order.tenders?.[0]?.id;
      if(!pid||order.state==='CANCELED')return json(200,{paid:false});
      const {payment}=await square(cfg,'payments/'+encodeURIComponent(pid));
      const paid=payment.status==='COMPLETED'&&payment.order_id===orderId&&payment.location_id===cfg.location&&
        payment.amount_money?.currency==='USD'&&payment.amount_money.amount===order.total_money.amount&&!payment.refunded_money?.amount;
      return json(200,paid?{paid,total:order.total_money.amount}:{paid:false});
    }
    if(url.pathname!=='/api/checkout')return error(404,'Unknown request.');
    if(!cfg.live&&req.headers.get('x-test-code')!==env.SANDBOX_TEST_CODE)return error(403,'Check your test code.');
    if(typeof name!=='string'||!name.trim()||name.length>60||/[\x00-\x1f]/.test(name))return error(400,'Enter a pickup name.');
    const asap=pickup==='ASAP';
    if((!asap&&(!Number.isSafeInteger(pickup)||pickup%900000||pickup<now+10*minute||pickup>now+7*86400000))||
       !validSlot(cfg.hours,asap?now+10*minute:pickup))return error(400,'Choose another pickup time.');
    const menu=await env.ASSETS.fetch(new URL('/menu',url));
    let line_items;
    try {line_items=lines(await menu.text(),items,testWater);}catch{return error(400,'Review your cart.');}
    if(line_items.reduce((a,i)=>a+i.quantity*i.base_price_money.amount,0)!==subtotal)return error(409,'Reload menu to update prices.');
    const taxes=new Map();
    for(const item of line_items){
      const rate=cfg.rates[item.name]??cfg.rates.default;
      if(typeof rate!=='number'||!Number.isFinite(rate)||rate<0||rate>100)return error(503,'Tax settings unavailable.');
      if(rate===0)continue;
      const uid='tax-'+rate;
      taxes.set(uid,{uid,name:'Sales tax',scope:'LINE_ITEM',type:'ADDITIVE',percentage:String(rate)});
      item.applied_taxes=[{tax_uid:uid}];
    }
    const ticket=await reserve(env,cfg.location,id,pickup,line_items);
    const order={location_id:cfg.location,reference_id:id,line_items,taxes:[...taxes.values()],
      fulfillments:[{type:'PICKUP',state:'PROPOSED',pickup_details:{
        recipient:{display_name:'#'+ticket.number+' '+name.trim()},prep_time_duration:'PT10M',
        ...(asap?{schedule_type:'ASAP'}:{schedule_type:'SCHEDULED',pickup_at:new Date(pickup).toISOString()})
      }}]};
    const {payment_link:link}=await square(cfg,'online-checkout/payment-links',{
      idempotency_key:id,order,checkout_options:{redirect_url:url.origin+'/menu?checkout=return',allow_tipping:false}
    });
    const target=new URL(link.url);
    if(!link.order_id||target.protocol!=='https:'||target.hostname!==(cfg.live?'square.link':'sandbox.square.link'))throw Error('Invalid link');
    return json(200,{url:target.href,orderId:link.order_id,ticket});
  } catch(err){
    if(!cfg.live && err.squareCode)return error(502,'Square Sandbox: '+err.squareCode);
    return error(502,'Square could not confirm the request. Please check your order before trying again.');}
}
