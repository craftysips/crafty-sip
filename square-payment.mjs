import {fetchSquare} from './throttle.mjs';
export async function square(cfg,path,body) {
  const base=cfg.live?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
  const response=await fetchSquare(base+'/v2/'+path,{
    signal:AbortSignal.timeout(12000),method:body?'POST':'GET',redirect:'manual',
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

export async function verifyPayment(cfg,id,orderId) {
  const {order}=await square(cfg,'orders/'+orderId);
  if(order.reference_id!==id||order.location_id!==cfg.location||order.id!==orderId)return null;
  const pid=order.tenders?.[0]?.payment_id||order.tenders?.[0]?.id;
  if(!pid||order.state==='CANCELED'||order.fulfillments?.some(f=>['CANCELED','FAILED'].includes(f.state)))return {paid:false};
  const {payment}=await square(cfg,'payments/'+encodeURIComponent(pid));
  const paid=payment.status==='COMPLETED'&&payment.order_id===orderId&&payment.location_id===cfg.location&&
    Number.isSafeInteger(order.total_money?.amount)&&payment.amount_money?.currency==='USD'&&payment.amount_money.amount===order.total_money.amount&&!payment.refunded_money?.amount;
  return paid?{paid:true,total:order.total_money.amount}:{paid:false};
}
