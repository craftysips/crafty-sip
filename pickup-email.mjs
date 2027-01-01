// One optional transactional email per hosted checkout. Never send test orders to real inboxes.
export function emailEnabled(env) {
  return env.PICKUP_EMAIL==='on' && Boolean(env.RESEND_API_KEY?.trim()) &&
    ['live','hosted-test'].includes(env.CHECKOUT_MODE);
}

export function recipient(value,env) {
  if(value===undefined || value==='')return '';
  if(!emailEnabled(env)||typeof value!=='string'||value.length>254||/[\s,;<>]/.test(value))return null;
  if(env.CHECKOUT_MODE!=='live')return value==='delivered@resend.dev'?value:null;
  const [local,domain,...more]=value.split('@');
  if(!domain||more.length||local.length>64||!/^[-a-z0-9_+%']+(?:\.[-a-z0-9_+%']+)*$/i.test(local))return null;
  const parts=domain.split('.');
  if(parts.length<2||!parts.every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p)))return null;
  return value;
}

const time=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',
  month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export async function sendPickup(env,job,total) {
  const live=env.CHECKOUT_MODE==='live';
  if(!recipient(job.email,env)||live!==Boolean(job.live))throw Error('Email disabled');
  const url=live?'https://thecraftysip.com/menu#pickup='+job.receipt:
    job.origin+'/menu?checkout=test#pickup='+job.receipt;
  const number='#'+String(job.number).padStart(3,'0'), when=time.format(job.pickup_ms);
  const paid='$'+(total/100).toFixed(2);
  const title=(live?'':'[Sandbox] ')+'THE CRAFTY SIP · Pickup '+number;
  const items=JSON.parse(job.items);
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const text=[title,'Pickup Time · '+when,items.join('\n'),'Total Paid · '+paid,'Track my order: '+url,
    'Show your number at the counter. Keep this link private.'].join('\n\n');
  const html=`<div style="background:#faf8f1;padding:24px 12px;font-family:Arial,sans-serif;color:#234a34;text-align:center">
    <div style="max-width:440px;margin:auto;background:white;border-radius:20px;padding:28px 12px">
      <strong style="letter-spacing:3px">THE CRAFTY SIP</strong>

      <div style="font:700 34px Georgia,serif;margin-top:18px">Pickup ${number}</div>
      <p>Pickup Time · <strong>${when}</strong></p>
      <p>${items.map(s=>escape(s).replaceAll('\n','<br>')).join('<br><br>')}</p><p><strong>Total Paid · ${paid}</strong></p>
      <p style="margin:30px 0"><a href="${url}" style="background:#234a34;color:white;padding:14px 24px;border-radius:28px;text-decoration:none">Track my order</a></p>
      <p>Show your number at the counter.</p>
      <small>Anyone with this link can see your pickup status. Keep it private.</small>
    </div></div>`;
  const res=await fetch('https://api.resend.com/emails',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY.trim(),'Content-Type':'application/json',
      'Idempotency-Key':'pickup/'+job.receipt},
    body:JSON.stringify({from:'Crafty Sip <orders@thecraftysip.com>',to:[job.email],subject:title,text,html})
  });
  if(!res.ok||!(await res.json()).id)throw Error('Email not accepted');
}
