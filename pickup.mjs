import {fetchSquare} from './throttle.mjs';
// Only the Workers binding can call this class. One counter ledger per Square location.
const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'
});
export const businessDay=ms=>eastern.format(ms);

export class PickupNumbers {
  constructor(ctx) {
    this.storage=ctx.storage;
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS tickets (
      request_id TEXT PRIMARY KEY, day TEXT NOT NULL, number INTEGER NOT NULL,
      tracking TEXT UNIQUE NOT NULL, pickup_ms INTEGER NOT NULL, UNIQUE(day,number)
    )`);
  }
  async fetch(req) {
    const {id,at,tracking}=await req.json();
    const sql=this.storage.sql;
    if(tracking) {
      const match=[...sql.exec('SELECT request_id FROM tickets WHERE tracking=?',tracking)][0];
      return Response.json(match||null);
    }
    const ticket=this.storage.transactionSync(()=>{
      sql.exec('DELETE FROM tickets WHERE day < ?',businessDay(Date.now()-30*86400000));
      const prior=[...sql.exec('SELECT day,number,tracking,pickup_ms FROM tickets WHERE request_id=?',id)][0];
      if(prior)return prior;
      const day=businessDay(at);
      const [{number}]=[...sql.exec('SELECT COALESCE(MAX(number),100)+1 AS number FROM tickets WHERE day=?',day)];
      const secret=crypto.randomUUID();
      sql.exec('INSERT INTO tickets VALUES(?,?,?,?,?)',id,day,number,secret,at);
      return {number,day,tracking:secret,pickup_ms:at};
    });
    return Response.json(ticket);
  }
}

async function ledger(env,location,body) {
  const ns=env.PICKUP_NUMBERS;
  const res=await ns.get(ns.idFromName(location)).fetch('https://ledger.internal/',{
    method:'POST',body:JSON.stringify(body)
  });
  if(!res.ok)throw Error('Counter unavailable');
  return res.json();
}

export async function reserve(env,location,id,pickup,lines) {
  const at=pickup==='ASAP'?Date.now()+600000:pickup;
  const ticket=await ledger(env,location,{id,at});
  if(ticket.day!==businessDay(at)||ticket.pickup_ms<Date.now()-3600000)
    throw Error('Expired pickup request');
  const tag='#'+ticket.number;
  // Keep the number on the item even if hosted checkout changes the pickup name.
  for(const item of lines)item.note=[tag,item.note].filter(Boolean).join(' · ');
  return {number:ticket.number,tracking:ticket.tracking,pickupAt:ticket.pickup_ms};
}

export function fulfillmentStatus(order) {
  const pickup=order.fulfillments?.find(f=>f.type==='PICKUP');
  if(order.state==='CANCELED')return 'canceled';
  switch(pickup?.state){
    case 'PROPOSED':return 'received';
    case 'RESERVED':return 'preparing';
    case 'PREPARED':return 'ready';
    case 'COMPLETED':return 'completed';
    case 'CANCELED':return 'canceled';
    case 'FAILED':return 'failed';
    default:return null;
  }
}

export async function track(req,env) {
  const url=new URL(req.url);
  const send=(status,data={})=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
  if(req.method!=='POST'||req.headers.get('origin')!==url.origin||
    req.headers.get('content-type')!=='application/json'||Number(req.headers.get('content-length'))>1024)
    return send(403);
  const {tracking,orderId}=await req.json().catch(()=>null)||{};
  if(typeof tracking!=='string'||!/^[a-f0-9-]{36}$/.test(tracking)||
    typeof orderId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(orderId))return send(400);
  const live=['thecraftysip.com','www.thecraftysip.com'].includes(url.hostname);
  if(live&&env.CHECKOUT_MODE!=='live')return send(403);
  const location=(live?env.SQUARE_PRODUCTION_LOCATION_ID:env.SQUARE_SANDBOX_LOCATION_ID)?.trim();
  const token=(live?env.SQUARE_PRODUCTION_TOKEN:env.SQUARE_SANDBOX_TOKEN)?.replace(/\s/g,'');
  if(!location||!token)return send(503);
  try {
    const record=await ledger(env,location,{tracking});
    if(!record)return send(404);
    const base=live?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
    const res=await fetchSquare(base+'/v2/orders/'+orderId,{
      redirect:'manual',headers:{Authorization:'Bearer '+token,'Square-Version':'2025-10-16'}
    });
    if(!res.ok)return send(502);
    const {order}=await res.json();
    if(order?.id!==orderId||order.location_id!==location||order.reference_id!==record.request_id)return send(404);
    const status=fulfillmentStatus(order);
    return status?send(200,{status}):send(502);
  } catch {return send(503);}
}
