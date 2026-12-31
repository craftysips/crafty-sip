// Only retry explicit rate limits. POST callers reuse the exact serialized body
// and idempotency key, even if the caller later retries the entire checkout.
export async function fetchSquare(url,init,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  const deadline=Date.now()+10500;
  for(let retry=0;;retry++){
    const response=await fetch(url,init);
    if(response.status!==429 || retry>=5)return response;
    const hint=response.headers.get('Retry-After');
    const floor=hint ? (Number.isFinite(Number(hint))?Number(hint)*1000:Date.parse(hint)-Date.now()) : 0;
    const backoff=Math.min(3000,500*2**retry);
    const delay=Math.max(floor||0,backoff)+Math.floor(Math.random()*backoff);
    if(Date.now()+delay>deadline)return response;
    await response.body?.cancel();
    await wait(delay);
  }
}
