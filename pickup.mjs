import {fetchSquare} from './throttle.mjs';
import {verifyPayment} from './square-payment.mjs';
import {emailEnabled,sendPickup} from './pickup-email.mjs';
// Only the Workers binding can call this class. One counter ledger per Square location.
const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'
});
export const businessDay=ms=>eastern.format(ms);

export class PickupNumbers {
  constructor(ctx,env) {
    this.env=env;
    this.storage=ctx.storage;
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS tickets (
      request_id TEXT PRIMARY KEY, day TEXT NOT NULL, number INTEGER NOT NULL,
      tracking TEXT UNIQUE NOT NULL, pickup_ms INTEGER NOT NULL, UNIQUE(day,number)
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS pickup_mail (
      request_id TEXT PRIMARY KEY REFERENCES tickets(request_id) ON DELETE CASCADE,
      email TEXT, items TEXT, order_id TEXT, origin TEXT, live INTEGER, location TEXT,
      receipt TEXT UNIQUE, next_ms INTEGER, expires_ms INTEGER, attempts INTEGER DEFAULT 0
    )`);
    ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS pickup_due ON pickup_mail(next_ms)');
  }

  async wake(at) {
    const previous=await this.storage.getAlarm();
    if(previous===null||previous>at)await this.storage.setAlarm(at);
  }

  // Recheck independently of the browser. Retry only within the provider's deduplication window.
  async alarm() {
    const sql=this.storage.sql, now=Date.now();
    const jobs=[...sql.exec(`SELECT m.*,t.number,t.pickup_ms FROM pickup_mail m
      JOIN tickets t USING(request_id) WHERE next_ms<=? ORDER BY next_ms LIMIT 4`,now)];
    for(const job of jobs){
      const id=job.request_id;
      let done=false;
      if(job.order_id && Date.now()<job.expires_ms && emailEnabled(this.env)){
        const live=this.env.CHECKOUT_MODE==='live';
        const location=(live?this.env.SQUARE_PRODUCTION_LOCATION_ID:this.env.SQUARE_SANDBOX_LOCATION_ID)?.trim();
        const token=(live?this.env.SQUARE_PRODUCTION_TOKEN:this.env.SQUARE_SANDBOX_TOKEN)?.trim();
        try {
          if(live===Boolean(job.live)&&location===job.location&&token){
            const result=await verifyPayment({live,location,token},id,job.order_id);
            if(result?.paid){
              // Persist the same private link before the network call, even on ambiguous timeouts.
              if(!job.receipt){
                job.receipt=crypto.randomUUID();
                sql.exec('UPDATE pickup_mail SET receipt=? WHERE request_id=?',job.receipt,id);
              }
              await sendPickup(this.env,job,result.total);
              done=true;
            }
          }
        } catch { /* Keep addresses, tokens and provider responses out of logs. */ }
      }
      if(done||Date.now()>=job.expires_ms||!job.order_id||!emailEnabled(this.env)){
        sql.exec('UPDATE pickup_mail SET email=NULL,items=NULL,next_ms=NULL WHERE request_id=?',id);
        if(!done)console.warn('Pickup email expired or disabled');
      }else{
        const delay=[20,30,60,120,300,600,900][Math.min(job.attempts,6)];
        sql.exec('UPDATE pickup_mail SET attempts=attempts+1,next_ms=? WHERE request_id=?',
          Math.min(job.expires_ms,Date.now()+delay*1000),id);
      }
    }
    const [{next}]=[...sql.exec('SELECT MIN(next_ms) AS next FROM pickup_mail')];
    if(next!==null)await this.wake(Math.max(Date.now()+1000,next));
  }

  async fetch(req) {
    const {id,at,tracking,email,items,action,orderId,origin,live,location,receipt}=await req.json();
    const sql=this.storage.sql;
    if(action==='scheduleEmail'){
      const next=Date.now()+15000;
      sql.exec(`UPDATE pickup_mail SET order_id=?,origin=?,live=?,location=?,next_ms=?
        WHERE request_id=? AND order_id IS NULL AND email IS NOT NULL`,orderId,origin,Number(live),location,next,id);
      await this.wake(next);
      return Response.json(true);
    }
    if(receipt){
      const match=[...sql.exec(`SELECT request_id,order_id,number,pickup_ms FROM pickup_mail
        JOIN tickets USING(request_id) WHERE receipt=? AND pickup_ms>=?`,receipt,Date.now()-30*86400000)][0];
      return Response.json(match||null);
    }
    if(tracking) {
      const match=[...sql.exec('SELECT request_id FROM tickets WHERE tracking=?',tracking)][0];
      return Response.json(match||null);
    }
    const ticket=this.storage.transactionSync(()=>{
      sql.exec('DELETE FROM tickets WHERE day < ?',businessDay(Date.now()-30*86400000));
      const prior=[...sql.exec('SELECT day,number,tracking,pickup_ms FROM tickets WHERE request_id=?',id)][0];
      if(prior){
        const intent=[...sql.exec('SELECT email FROM pickup_mail WHERE request_id=?',id)][0];
        if((intent||email)&&intent?.email!==email)return null;
        return prior;
      }
      const day=businessDay(at);
      // Existing reservations can start at 101. Fill the low range, then skip taken numbers.
      const [{number}]=[...sql.exec(`SELECT MIN(n) AS number FROM (
        SELECT 1 AS n UNION ALL SELECT number+1 FROM tickets WHERE day=?
      ) candidates WHERE NOT EXISTS (
        SELECT 1 FROM tickets WHERE day=? AND number=candidates.n
      )`,day,day)];
      const secret=crypto.randomUUID();
      sql.exec('INSERT INTO tickets VALUES(?,?,?,?,?)',id,day,number,secret,at);
      if(email){
        const expiry=Date.now()+2*3600000;
        sql.exec('INSERT INTO pickup_mail(request_id,email,items,next_ms,expires_ms) VALUES(?,?,?,?,?)',id,email,JSON.stringify(items),expiry,expiry);
      }
      return {number,day,tracking:secret,pickup_ms:at};
    });
    // Also clean up abandoned attempts where Square never supplied a payment link.
    if(ticket&&email)await this.wake(Date.now()+2*3600000);
    return Response.json(ticket);
  }
}

export async function ledger(env,location,body) {
  const ns=env.PICKUP_NUMBERS;
  const res=await ns.get(ns.idFromName(location)).fetch('https://ledger.internal/',{
    method:'POST',body:JSON.stringify(body)
  });
  if(!res.ok)throw Error('Counter unavailable');
  return res.json();
}

export const validPickupName=value=>typeof value==='string' && value.length<=60 &&
  /[\p{L}\p{N}]/u.test(value) && !/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(value);
const receiptTime=new Intl.DateTimeFormat('en-US',{
  timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
});
export async function reserve(env,location,id,pickup,lines,email,pickupName='') {
  const at=pickup==='ASAP'?Date.now()+600000:pickup;
  // Use server-validated menu names and quantities only, never customer notes.
  const recipientName=pickupName.trim();
  const items=email?lines.map((item,i)=>[i===0 && recipientName && 'Pickup name · '+recipientName,
    item.name+' × '+item.quantity,item.receiptOptions].filter(Boolean).join('\n')):undefined;
  for(const item of lines)delete item.receiptOptions;
  const ticket=await ledger(env,location,{id,at,email,items});
  if(!ticket)return null;
  if(ticket.day!==businessDay(at)||ticket.pickup_ms<Date.now()-3600000)
    throw Error('Expired pickup request');
  const label='Pickup #'+String(ticket.number).padStart(3,'0');
  const time=pickup==='ASAP'?'ASAP':receiptTime.format(ticket.pickup_ms);
  // Square's native receipt emphasizes the item name. Label only the first
  // ad hoc line, after pricing and tax lookup, keeping other lines compact.
  for(const [index,item] of lines.entries()){
    if(index===0)item.name=label+' · '+item.name;
    const nickname=index===0 && recipientName ? 'Name: '+recipientName : '';
    item.note=[index===0?time:label+' · '+time,nickname,item.note].filter(Boolean).join(' · ');
  }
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
  const {tracking,receipt,orderId:requestedId}=await req.json().catch(()=>null)||{};
  if(receipt!==undefined){
    if(typeof receipt!=='string'||!/^[a-f0-9-]{36}$/.test(receipt))return send(400);
  }else if(typeof tracking!=='string'||!/^[a-f0-9-]{36}$/.test(tracking)||
    typeof requestedId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(requestedId))return send(400);
  const live=['thecraftysip.com','www.thecraftysip.com'].includes(url.hostname);
  if(live&&!['live','water-only'].includes(env.CHECKOUT_MODE))return send(403);
  const location=(live?env.SQUARE_PRODUCTION_LOCATION_ID:env.SQUARE_SANDBOX_LOCATION_ID)?.trim();
  const token=(live?env.SQUARE_PRODUCTION_TOKEN:env.SQUARE_SANDBOX_TOKEN)?.replace(/\s/g,'');
  if(!location||!token)return send(503);
  try {
    const record=await ledger(env,location,receipt?{receipt}:{tracking});
    if(!record)return send(404);
    const orderId=receipt?record.order_id:requestedId;
    const base=live?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
    const res=await fetchSquare(base+'/v2/orders/'+orderId,{
      redirect:'manual',headers:{Authorization:'Bearer '+token,'Square-Version':'2025-10-16'}
    });
    if(!res.ok)return send(502);
    const {order}=await res.json();
    if(order?.id!==orderId||order.location_id!==location||order.reference_id!==record.request_id)return send(404);
    const status=fulfillmentStatus(order);
    if(!status)return send(502);
    return send(200,receipt?{status,number:record.number,pickupAt:record.pickup_ms}:{status});
  } catch {return send(503);}
}
