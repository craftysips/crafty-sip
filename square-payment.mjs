import {fetchSquare} from './throttle.mjs';
export async function square(cfg,path,body,method=body?'POST':'GET') {
  const base=cfg.live?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
  const response=await fetchSquare(base+'/v2/'+path,{
    signal:AbortSignal.timeout(12000),method,redirect:'manual',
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

export async function verifyPayment(cfg,id,orderId,recovery) {
  const {order}=await square(cfg,'orders/'+orderId);
  if(order.reference_id!==id||order.location_id!==cfg.location||order.id!==orderId)return null;
  const pid=order.tenders?.[0]?.payment_id||order.tenders?.[0]?.id;
  if(!pid && recovery){
    if(order.state==='CANCELED')return {paid:false,closed:true};
    if(!['DRAFT','OPEN'].includes(order.state)||order.tenders?.length)return {paid:false};
    const {linkId,action,expired}=recovery;
    if(!linkId)return {paid:false,legacy:true};
    if(typeof linkId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(linkId))return null;
    const path='online-checkout/payment-links/'+linkId;
    const {payment_link:link}=await square(cfg,path);
    if(link?.id!==linkId||link.order_id!==orderId)return null;
    if(action==='cancel'){
      const removed=await square(cfg,path,undefined,'DELETE');
      if(removed.cancelled_order_id!==orderId)throw Error('Cancellation not confirmed');
      return {paid:false,closed:true};
    }
    const pickup=order.fulfillments?.[0]?.pickup_details;
    const scheduled=pickup?.schedule_type==='SCHEDULED';
    const deadline=scheduled?Date.parse(pickup.pickup_at)-600000:Date.parse(order.created_at)+600000;
    if(expired||!(Date.now()<deadline))return {paid:false,expired:true};
    const target=new URL(link.url);
    if(target.origin!==(cfg.live?'https://square.link':'https://sandbox.square.link')||target.username||target.password)return null;
    return {paid:false,resumable:true,...(action==='resume'?{url:target.href}:{})};
  }
  if(!pid||order.state==='CANCELED'||order.fulfillments?.some(f=>['CANCELED','FAILED'].includes(f.state)))return {paid:false};
  const {payment}=await square(cfg,'payments/'+encodeURIComponent(pid));
  const paid=payment.status==='COMPLETED'&&payment.order_id===orderId&&payment.location_id===cfg.location&&
    Number.isSafeInteger(order.total_money?.amount)&&payment.amount_money?.currency==='USD'&&payment.amount_money.amount===order.total_money.amount&&!payment.refunded_money?.amount;
  return paid?{paid:true,total:order.total_money.amount}:{paid:false};
}
