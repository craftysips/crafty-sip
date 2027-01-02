(async () => {
  if (!document.documentElement.classList.contains('sage')) return;
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls || '';
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (text, cls, action, label) => {
    const b = el('button',cls,text);
    b.type = 'button';
    b.onclick = action;
    if (label) b.setAttribute('aria-label',label);
    return b;
  };
  const row = (left,right) => {
    const r = el('div','row');
    r.append(left,right);
    return r;
  };
  const money = cents => '$' + (cents / 100).toFixed(2);
  const amount = n => el('strong','amount',money(n));
  const products = [...document.querySelectorAll('.item')].map(node => ({
    node, name:node.querySelector('.name').firstChild.textContent.trim(),
    prices:[...node.querySelector('.price').textContent.matchAll(/\$(\d+)\.(\d\d)/g)].map(m=>Number(m[1]+m[2]))
  }));
  const sizes = ['Regular','Large'];
  const flavors = ['Plain','Vanilla','Caramel','Hazelnut','Pistachio'];
  const ice = ['Regular Ice','Less Ice','No Ice'];
  const sugar = ['100%','75%','50%','25%','0%'];
  const cost = item => products[item.id].prices[item.size] + (item.flavor ? 60 : 0);
  const sum = items => items.reduce((total,i)=>total + cost(i)*i.qty,0);
  const details = i => [
    ...(products[i.id].prices.length > 1 ? [sizes[i.size],ice[i.ice],sugar[i.sugar]+' Sugar'] : []),
    i.flavor ? flavors[i.flavor] : '',i.note
  ].filter(Boolean).join(' · ');
  const sandbox = !['thecraftysip.com','www.thecraftysip.com'].includes(location.hostname) && new URLSearchParams(location.search).get('sandbox')==='1';
  let hosted=null,demoMenu=false;
  const entry=location.hash.match(/^#water=([a-f0-9]{48})$/);
  const returning=new URLSearchParams(location.search).get('checkout')==='return';
  if(entry)history.replaceState(null,'',location.pathname+location.search);
  if(!sandbox && (['thecraftysip.com','www.thecraftysip.com'].includes(location.hostname)||new URLSearchParams(location.search).has('checkout'))){
    try {
      const response=await fetch('/api/checkout/options',{signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const options=await response.json();
        if(options.demo){

          if(returning && JSON.parse(localStorage.getItem('crafty-sip.checkout.water'))?.checkout)
            hosted={live:true,waterOnly:true,slots:[],asap:false};
        }else if(options.waterOnly && new URLSearchParams(location.search).get('checkout')==='demo'){
          demoMenu=true;
        }else hosted=options;
      }
    }catch{}
  }
  // Append after the normal products to preserve existing local cart indices.
  const waterOnly=hosted?.waterOnly;
  if(entry&&!waterOnly) $('.brand-header').after(el('p','notice','Payment test unavailable. Demo only.'));
  if(demoMenu || waterOnly && hosted.testWater){
    const switcher=el('p','notice',demoMenu?'Demo menu · No payment. ':'Only Water is available for real payment. ');
    const link=el('a','order-link',demoMenu?'Buy Water · $0.01':'Try other items in demo');
    const destination=new URL(location.href);
    destination.hash='';
    if(demoMenu)destination.searchParams.delete('checkout');
    else destination.searchParams.set('checkout','demo');
    link.href=destination.href;
    switcher.append(link);
    $('.brand-header').after(switcher);
  }
  if (sandbox || hosted?.testWater) {
    const node=el('div','item test-water');
    const name=el('div','name','Water');
    name.append(el('span','cn',waterOnly?'水 · Real payment':'水 · Test only'));
    node.append(name,el('div','price one',money(1)));
    $('.brand-header').after(node);
    products.push({node,name:'Water',prices:[1]});
  }
  let busy=false;
  const key = waterOnly?'crafty-sip.checkout.water':hosted ? 'crafty-sip.checkout.'+(hosted.live?'live':'test') : sandbox ? 'crafty-sip.square.test.v1' : 'crafty-sip.sage.demo.v1';
  let state = {cart:[],orders:[]};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved?.cart) && Array.isArray(saved?.orders)) state = saved;
  } catch {}
  // A test item may have expired since the customer last loaded this cart.
  state.cart=state.cart.filter(item=>products[item.id] && (!item.testWater || products[item.id].name==='Water'));
  if(waterOnly)state.cart=state.cart.filter(i=>i.testWater&&i.qty===1).slice(0,1);
  let cart = state.cart;
  const table = new URLSearchParams(location.search).get('table');
  let service = !hosted && !sandbox && /^(?:[1-9]|10|11)$/.test(table) ? 'Table '+table : 'Pickup';
  const dialog = el('dialog','order');
  const info = el('div','order-info');
  $('.brand-header').after(info);
  const bar = button('','cart-bar',viewCart);
  bar.setAttribute('aria-live','polite');
  document.body.append(dialog,bar);
  dialog.onclick = event => { if (!busy && event.target === dialog) dialog.close(); };
  dialog.oncancel = event=>{if (busy) event.preventDefault();};
  let stopTracking=()=>{};
  dialog.onclose=()=>{if(!dialog.open)stopTracking();};
  function open(title) {
    stopTracking();
    const panel = el('div','panel');
    const heading = el('h2','',title);
    heading.id = 'order-title';
    const top = el('div','top');
    top.append(heading,button('×','close',()=>dialog.close(),'Close'));
    panel.append(top);
    dialog.replaceChildren(panel);
    dialog.setAttribute('aria-labelledby',heading.id);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    top.lastChild.focus({preventScroll:true});
    return panel;
  }
  let temporary = false;
  function save() {
    try {localStorage.setItem(key,JSON.stringify(state));temporary=false;}
    catch {temporary=true;}
    refresh();
  }
  function refresh() {
    const n = cart.reduce((a,i)=>a+i.qty,0);
    bar.hidden = !n;
    bar.replaceChildren(el('span','','View cart ('+n+')'),amount(sum(cart)));
    info.replaceChildren(el('span','',waterOnly?'Live test · Water only':hosted?.live?'Order for pickup':hosted?'Square Sandbox · Hosted checkout':sandbox?'Square Sandbox · Pickup':service+' · Demo only'),button('Cart ('+n+')','order-link',viewCart));
    if (hosted && state.checkout) info.append(button('Check payment','order-link',checkPayment));
    if (state.orders.length) info.append(button('My orders','order-link',historyView));
    if (temporary) info.append('Storage unavailable. This tab only.');
  }
  function counter(item,change) {
    const group = el('div','counter');
    function update(delta) {
      item.qty += delta;
      render();
      change();
    }
    const minus = button('−','',()=>update(-1),'Decrease quantity');
    const plus = button('+','',()=>update(1),'Increase quantity');
    const value = el('strong');
    function render(){
      value.textContent = item.qty;
      minus.disabled = item.qty<=1;
      plus.disabled = waterOnly || item.qty>=99;
    }
    render();
    group.append(minus,value,plus);
    return group;
  }
  function customize(id,index=-1) {
    if(waterOnly && index===-1 && cart.length)return viewCart();
    const product = products[id];
    const edit = index !== -1;
    const item = edit ? {...cart[index]} : {id,size:0,ice:0,sugar:0,flavor:0,qty:1,note:''};
    if(product.name==='Water')item.testWater=true;
    const panel = open(product.name);
    const total = amount(cost(item)*item.qty);
    const recalc = () => total.textContent = money(cost(item)*item.qty);
    function choices(label,field,options) {
      const set = el('fieldset');
      const list = el('div','choices');
      set.append(el('legend','',label),list);
      options.forEach((text,i)=>{
        const option = el('label');
        const input = el('input');
        input.type = 'radio';
        input.name = field;
        input.checked = item[field]===i;
        input.onchange = ()=>{item[field]=i;recalc();};
        option.append(input,el('span','',text));
        list.append(option);
      });
      panel.append(set);
    }
    if (product.prices.length>1) {
      choices('Size','size',product.prices.map((p,i)=>sizes[i]+' '+money(p)));
      if (product.name==='Classic Latte') choices('Flavor (+$0.60)','flavor',flavors);
      choices('Sweetness','sugar',sugar);
      choices('Ice','ice',ice);
    }
    const note = el('textarea');
    note.rows = 2;
    note.maxLength = 140;
    note.value = item.note;
    note.id = 'item-note';
    const label = el('label','label','Special requests (optional)');
    label.htmlFor = note.id;
    const add = button(edit?'Save changes':'Add to cart','primary',()=>{
      item.note = note.value.trim();
      const same = cart.find((other,j)=>j!==index && other.qty+item.qty<=99 &&
        ['id','size','ice','sugar','flavor','note'].every(k=>other[k]===item[k]));
      if (same) {
        same.qty+=item.qty;
        if (edit) cart.splice(index,1);
      } else if (edit) cart[index]=item;
      else cart.push(item);
      save();
      if (edit) viewCart(); else dialog.close();
    });
    add.append(total);
    if(waterOnly)panel.append(el('p','notice','One plain water for pickup. This is a real $0.01 payment.'));
    else panel.append(label,note);
    panel.append(row(el('strong','','Quantity'),counter(item,recalc)),add);
    if (edit) panel.append(button('Back to cart','order-link',viewCart));
  }
  function summary(panel,items) {
    items.forEach(i=>{
      const line = el('div','line');
      line.append(row(el('strong','',i.name+' × '+i.qty),amount(i.total)));
      if (i.options) line.append(el('p','secondary',i.options));
      panel.append(line);
    });
    panel.append(row(el('strong','','Subtotal'),amount(items.reduce((a,i)=>a+i.total,0))));
  }
  function viewCart() {
    const panel = open('Your cart');
    if (!cart.length) {
      panel.append(el('p','','Your cart is empty.'),button('Browse menu','primary solo',()=>dialog.close()));
      return;
    }
    const subtotal = amount(sum(cart));
    cart.forEach((item,index)=>{
      const line = el('div','line');
      const price = amount(cost(item)*item.qty);
      line.append(row(el('strong','',products[item.id].name),price));
      if (details(item)) line.append(el('p','secondary',details(item)));
      const tools = el('div','tools');
      tools.append(button('Edit','order-link',()=>customize(item.id,index)),
        button('Remove','order-link',()=>{cart.splice(index,1);save();viewCart();}));
      const step = counter(item,()=>{
        price.textContent = money(cost(item)*item.qty);
        subtotal.textContent = money(sum(cart));
        save();
      });
      line.append(row(step,tools));
      panel.append(line);
    });
    const select = el('select');
    select.id = 'service';
    const label = el('label','label','Pickup or table');
    label.htmlFor = select.id;
    ['Pickup',...Array.from({length:11},(_,i)=>'Table '+(i+1))].forEach(s=>select.add(new Option(s,s,false,s===service)));
    select.onchange = ()=>{service=select.value;refresh();};
    if (!sandbox && !hosted) panel.append(label,select);
    panel.append(row(el('strong','','Subtotal'),subtotal),
      button('Review order','primary solo',review),button('Keep browsing','order-link',()=>dialog.close()));
  }
  async function checkPayment(action='check') {
    if(typeof action!=='string')action='check';
    const pending=state.checkout;
    if(!pending||busy)return;
    const panel=open('Check payment');
    const title=panel.querySelector('h2');
    summary(panel,pending.order.items);
    panel.append(el('p','secondary',pending.order.date));
    const status=el('p','notice',action==='cancel'?'Canceling unpaid checkout…':'Checking with Square…');
    status.setAttribute('role','status');
    panel.append(status);
    const close=panel.querySelector('.close');
    const reset=()=>{delete state.checkout;delete state.pending;save();viewCart();};
    const again=()=>checkPayment();
    close.disabled=busy=true;
    try {
      const response=await fetch('/api/checkout/status',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:pending.id,orderId:pending.orderId,linkId:pending.linkId,action}),signal:AbortSignal.timeout(27000)});
      const data=await response.json();
      if(!response.ok)throw Error();
      if(state.checkout!==pending)return;
      if(data.paid){
        const order={...pending.order,id:pending.orderId,total:data.total};
        state.orders=[order,...state.orders.filter(o=>o.id!==order.id)].slice(0,10);
        if(JSON.stringify(cart)===pending.cart)cart.length=0;
        delete state.checkout;
        delete state.pending;
        save();
        receipt(order);
        return;
      }
      if(data.closed){
        if(action==='cancel')return reset();
        title.textContent='Checkout closed';
        status.textContent='This order was canceled. Return to your cart to start again.';
        panel.append(button('Back to cart','primary solo',reset));
        return;
      }
      if(data.resumable && action==='resume'){
        const target=new URL(data.url);
        if(target.origin!==(hosted.live?'https://square.link':'https://sandbox.square.link'))throw Error();
        status.textContent='Opening your original Square checkout…';
        location.assign(target.href);
        return;
      }
      title.textContent=data.expired?'Checkout expired':'Payment pending';
      if(data.resumable||data.expired){
        status.textContent=data.expired?'Cancel this checkout and choose a new pickup time.':
          'No payment confirmed. If you already paid, check the status before trying again.';
        if(data.resumable)panel.append(button('Continue payment','primary solo',()=>checkPayment('resume')));
        panel.append(button('Check payment status','order-link',again),
          button('Cancel order','order-link',()=>{
            const confirm=open('Cancel unpaid order?');
            confirm.append(el('p','notice','This will close the Square payment link. Your items will stay in your cart.'),
              button('Yes, cancel order','primary solo',()=>checkPayment('cancel')),
              button('Go back','order-link',again));
          }));
        return;
      }
      if(data.legacy){
        status.textContent='This older checkout cannot be reopened here. Check your Square receipt first.';
        panel.append(button('Check payment status','primary solo',again),button('I did not pay. Start over','order-link',reset));
        return;
      }
      status.textContent='Payment is unresolved. Do not pay again. Check your Square receipt or contact the café.';
    } catch {
      status.textContent='Unable to verify payment. Check again before paying.';
    } finally {close.disabled=busy=false;}
    panel.append(el('p','secondary','Order '+pending.orderId),button('Check payment status','primary solo',again));
  }
  function pickupNameField() {
    const name=el('input');
    name.className='pickup-name';
    name.id='pickup-name';
    name.maxLength=60;
    name.autocomplete='given-name';
    name.required=true;
    name.placeholder='First name or nickname';
    name.addEventListener('input',()=>name.setCustomValidity(''));
    const label=el('label','label','Pickup name (required) · Shown on receipt');
    label.htmlFor=name.id;
    const validate=()=>{
      name.setCustomValidity(/[\p{L}\p{N}]/u.test(name.value)?'':'Enter a name for pickup.');
      return name.reportValidity();
    };
    return {label,name,validate};
  }
  function hostedReview(panel,items,controls) {
    const {timing,estimate,later,radios,time,format,back}=controls;
    const {label,name,validate}=pickupNameField();
    const email=el('input','pickup-name');
    email.type='email';
    email.id='pickup-email';
    email.maxLength=254;
    email.autocomplete=hosted.live?'email':'off';
    email.setAttribute('aria-describedby','pickup-email-help');
    const emailLabel=el('label','label','Email address (optional)');
    emailLabel.htmlFor=email.id;
    const help=el('p','secondary',hosted.live?'Get your pickup number and a link to track this order.':
      'Test delivery only. Use delivered@resend.dev or leave blank.');
    help.id='pickup-email-help';
    const status=el('p','notice',waterOnly?'Real payment · $0.01 for one water to go. Daily 11 AM–5 PM ET.':hosted.live?'Review taxes and your final total on Square.':'Sandbox only. Use a fictional name and test card.');
    status.setAttribute('role','status');
    const send=button(hosted.live?'Continue to Square':'Test Square checkout','primary solo',async()=>{
      if(!validate())return;
      if(hosted.pickupEmail&&!email.reportValidity())return;
      const pickup=radios[0].checked?'ASAP':Number(time.value);
      const payload={pickup,subtotal:sum(cart),name:name.value.trim(),items:cart.map(i=>({...i,name:products[i.id].name}))};
      const address=hosted.pickupEmail?email.value.trim():'';
      const locked=[send,back,name,email,time,...radios,panel.querySelector('.close')];
      const previous=locked.map(n=>n.disabled);
      busy=true;
      locked.forEach(n=>n.disabled=true);
      status.textContent='Opening Square…';
      try {
        // Derive a retry key without storing the address in browser order history.
        if(address)payload.email=address;
        const signature=address?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
          new TextEncoder().encode(JSON.stringify(payload))))).join('-'):JSON.stringify(payload);
        if(state.pending?.signature!==signature)state.pending={signature,id:crypto.randomUUID(),pickup};
        save();
        if(temporary){status.textContent='Enable site storage to continue to Square.';return;}
        const id=state.pending.id;
        const response=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,id}),signal:AbortSignal.timeout(20000)});
        const data=await response.json();
        if(!response.ok){status.textContent=data.error||'Checkout unavailable.';return;}
        const target=new URL(data.url);
        if(target.origin!==(hosted.live?'https://square.link':'https://sandbox.square.link'))throw Error();
        state.checkout={id,orderId:data.orderId,linkId:data.linkId,cart:JSON.stringify(cart),
          order:{items,pickupName:payload.name,ticket:data.ticket,date:pickup==='ASAP'?'ASAP pickup':'Pickup '+format.format(pickup),service:hosted.live?'Pickup':'Sandbox'}};
        save();
        if(temporary)throw Error();
        location.assign(target.href);
      } catch {status.textContent='Could not open Square. Check your connection.';}
      finally {busy=false;locked.forEach((n,i)=>n.disabled=previous[i]);}
    });
    if(!hosted.asap){
      radios[0].disabled=true;
      radios[1].checked=true;
      radios[1].onchange();
      estimate.textContent='ASAP is unavailable.';
    }
    if(!hosted.slots.length)radios[1].disabled=true;
    panel.append(timing,estimate,later,label,name);
    if(hosted.pickupEmail)panel.append(emailLabel,email,help);
    if(!hosted.asap&&!hosted.slots.length){send.disabled=true;status.textContent='No pickup times available.';}
    panel.append(status,send,back);
  }
  function sandboxReview(panel,items) {
    const time = el('select');
    time.id = 'pickup-slot';
    const label = el('label','label','Pickup time · Mason, Ohio (ET)');
    label.htmlFor = time.id;
    const format = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',
      weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
    const step = 15*60000;
    const first = Math.ceil((Date.now()+step)/step)*step;
    if(hosted)for(const slot of hosted.slots)time.add(new Option(format.format(slot),String(slot)));
    else for(let slot=first;slot<Date.now()+7*86400000;slot+=step)
      time.add(new Option(format.format(slot),String(slot)));
    const timing=el('fieldset'), choices=el('div','choices');
    timing.append(el('legend','','Pickup time'),choices);
    const later=el('div');
    later.append(label,time);
    const estimate=el('p','secondary','Ready in about 10 minutes');
    const radios=['ASAP','Schedule for later'].map((title,i)=>{
      const option=el('label'),radio=el('input');
      radio.type='radio';
      radio.name='pickup-mode';
      radio.checked=i===0;
      radio.onchange=()=>{later.hidden=i===0;estimate.hidden=i!==0;};
      option.append(radio,el('span','',title));
      choices.append(option);
      return radio;
    });
    later.hidden=true;
    const status = el('p','notice','Test only. No real charge or café pickup. Use fictional notes.');
    status.setAttribute('role','status');
    const back = button('Back to cart','order-link',viewCart);
    if(hosted)return hostedReview(panel,items,{timing,estimate,later,radios,time,format,back});
    const {label:nameLabel,name,validate}=pickupNameField();
    const send = button('Place Square test order','primary solo',async()=>{
      if(!validate())return;
      const payload = {name:name.value.trim(),pickup:radios[0].checked?'ASAP':Number(time.value),subtotal:sum(cart),
        items:cart.map(i=>({...i,name:products[i.id].name}))};
      const signature=JSON.stringify(payload);
      if (state.pending?.signature!==signature) {
        state.pending={signature,id:crypto.randomUUID(),pickup:payload.pickup};
        save();
      }
      busy=true;
      const controls=[send,back,name,time,...radios,panel.querySelector('.close')];
      controls.forEach(n=>n.disabled=true);
      status.textContent='Sending test order to Square…';
      try {
        const response=await fetch('/api/sandbox/pickup',{method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...payload,id:state.pending.id}),signal:AbortSignal.timeout(30000)});
        const data=await response.json();
        if (!response.ok || !data.paid || !data.orderId) {
          status.textContent=data.error || 'Test failed. Check Sandbox Orders.';
          return;
        }
        const order={id:data.orderId,pickupName:payload.name,ticket:data.ticket,date:payload.pickup==='ASAP'?'ASAP pickup · About 10 minutes':'Pickup '+format.format(payload.pickup),service:'Sandbox',items};
        state.orders=[order,...state.orders].slice(0,10);
        delete state.pending;
        cart.length=0;
        save();
        receipt(order);
      } catch {
        status.textContent='No confirmation. Check Sandbox Orders before retrying.';
      } finally {
        busy=false;
        controls.forEach(n=>n.disabled=false);
      }
    });
    if (state.pending && [...time.options].some(o=>o.value===String(state.pending.pickup))) {
      time.value=String(state.pending.pickup);
      radios[1].checked=true;
      radios[1].onchange();
    }
    panel.append(timing,estimate,later,nameLabel,name,status,send,back);
  }
  function review() {
    if(hosted && state.checkout)return checkPayment();
    const panel = open('Review order');
    const items = cart.map(i=>({name:products[i.id].name,qty:i.qty,options:details(i),total:cost(i)*i.qty}));
    panel.append(el('strong','',service));
    summary(panel,items);
    if (hosted || sandbox) return sandboxReview(panel,items);
    const {label,name,validate}=pickupNameField();
    panel.append(label,name,el('p','notice','Demo only. The café won’t receive this order. No payment will be taken.'),
      button('Place demo order','primary solo',event=>{
        if (!cart.length || !validate()) return;
        event.currentTarget.disabled = true;
        const order = {id:'CS-'+Date.now().toString(36).slice(-6).toUpperCase(),date:new Date().toLocaleString('en-US'),service,items};
        state.orders = [order,...state.orders].slice(0,10);
        cart.length = 0;
        save();
        receipt(order);
      }),button('Back to cart','order-link',viewCart));
  }
  const statusNames = {
    received:'Order received', preparing:'Preparing', ready:'Ready for pickup',
    completed:'Completed', canceled:'Canceled', failed:'Pickup issue'
  };
  const pickupTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',
    weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  const when=order=>order.ticket?'Pickup Time · '+pickupTime.format(order.ticket.pickupAt):order.date;
  async function pickupStatus(body) {
    const res=await fetch('/api/pickup/status',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    if(res.status===404)return null;
    const data=await res.json();
    if(!res.ok||!Object.hasOwn(statusNames,data.status))throw Error();
    return data;
  }
  async function emailTicket(token) {
    const panel=open('Track my order');
    const message=el('p','notice','Checking your pickup number…');
    message.setAttribute('role','status');
    panel.append(message);
    try {
      const data=await pickupStatus({receipt:token});
      if(!dialog.open||!panel.isConnected)return;
      if(!data)message.textContent='This tracking link is invalid or expired.';
      else {
        message.remove();
        showTicket(panel,{ticket:{number:data.number,pickupAt:data.pickupAt},receipt:token,
          service:location.hostname.endsWith('.workers.dev')?'Sandbox':'Pickup',status:data.status});
      }
    }catch{
      message.textContent='Could not load this order. Check your connection and try again.';
      panel.append(button('Try again','order-link',()=>emailTicket(token)));
    }
    panel.append(button('Back to menu','primary solo',()=>dialog.close()));
  }
  function showTicket(panel,order){
    const ticket=order.ticket;
    const box=el('section','pickup-ticket');
    const step=el('strong','pickup-status',statusNames[order.status]||'Order received');
    step.setAttribute('role','status');
    const hint=el('p','secondary');
    const update=el('p','secondary','Checking status…');
    const check=button('Refresh','order-link',()=>poll(true));
    const sync=el('div','pickup-sync');
    sync.append(update,check);
    box.append(el('strong','','THE CRAFTY SIP'),el('p','','Pickup'),el('strong','pickup-no','#'+String(ticket.number).padStart(3,'0')),
      step,el('p','pickup-when',when(order)),hint,sync);
    if(order.pickupName)box.insertBefore(el('strong','pickup-when',order.pickupName),step);
    panel.append(box);
    if(order.service==='Sandbox')panel.append(el('p','notice','Square Sandbox · Test only. No charge or pickup.'));
    let timer,active=true,loading=false;
    const terminal=()=>['completed','canceled','failed'].includes(order.status);
    function paint(){
      step.textContent=statusNames[order.status]||'Order received';
      box.dataset.stage=order.status||'received';
      hint.textContent=order.status==='completed'?'Thanks for stopping by!':
        order.status==='canceled'?'This order was canceled.':
        order.status==='failed'?'Please contact the café.':
        order.service==='Sandbox'?'Test pickup number':'Show this number at the counter.';
    }
    function schedule(){
      clearTimeout(timer);
      if(active&&!document.hidden&&!terminal())timer=setTimeout(()=>poll(false),15000);
    }
    async function poll(manual){
      if(!active||loading||document.hidden||(!manual&&terminal()))return;
      loading=check.disabled=true;
      clearTimeout(timer);
      try {
        const data=await pickupStatus(order.receipt?{receipt:order.receipt}:{tracking:ticket.tracking,orderId:order.id});
        if(!active)return;
        if(!data){update.textContent='Tracking unavailable';stop();check.hidden=true;return;}
        if(order.status!==data.status){
          order.status=data.status;
          // Update just this receipt, leaving newer cart edits in other tabs intact.
          if(!order.receipt)try {
            const latest=JSON.parse(localStorage.getItem(key));
            const match=latest.orders.find(o=>o.id===order.id);
            if(match){match.status=order.status;localStorage.setItem(key,JSON.stringify(latest));}
          } catch {}
        }
        paint();
        update.textContent='Updated '+new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
      }catch {update.textContent='Could not refresh status';}
      finally{loading=check.disabled=false;schedule();}
    }
    function resume(){if(document.hidden)clearTimeout(timer);else poll(false);}
    function stop(){active=false;clearTimeout(timer);document.removeEventListener('visibilitychange',resume);}
    stopTracking=stop;
    document.addEventListener('visibilitychange',resume);
    paint();
    if(terminal())update.textContent='Last known status';
    if(order.receipt){update.textContent='Up to date';schedule();}
    else poll(true);
  }
  function receipt(order) {
    const panel = open(hosted?.live?'Payment received':sandbox||hosted?'Square test order':'Demo order');
    if(order.ticket)showTicket(panel,order);
    else panel.append(el('strong','',order.id+' · '+order.service),el('p','secondary',order.date),
      el('p','notice',hosted?.live?'Paid '+money(order.total)+' via Square.':sandbox||hosted?'Test payment completed. No real charge or pickup.':(temporary?'Available in this tab only.':'Saved on this device only.')+' The café has not received this order.'));
    summary(panel,order.items);
    if(order.ticket && order.total!=null)panel.append(row(el('strong','','Total Paid'),amount(order.total)));
    panel.append(button('Back to menu','primary solo',()=>dialog.close()),button('My orders','order-link',historyView));
  }
  function historyView(){
    const panel = open('My orders');
    panel.append(el('p','secondary','Last 10 orders on this device.'));
    state.orders.forEach(order=>{
      const line = el('div','line');
      line.append(button(order.ticket?'Pickup #'+String(order.ticket.number).padStart(3,'0'):order.id+' · '+order.service,'order-link',()=>receipt(order)),el('p','secondary',when(order)));
      panel.append(line);
    });
  }
  products.forEach(({node,name},id)=>{if(!waterOnly||name==='Water')node.append(button('+','add-item',()=>customize(id),'Add '+name));});
  refresh();
  // Fragments stay out of request URLs and referrers. No account or prior browser state needed.
  function openEmailLink(){
    if(!location.hash.startsWith('#pickup='))return false;
    const token=location.hash.slice(8);
    history.replaceState(null,'',location.pathname+location.search);
    emailTicket(token);
    return true;
  }
  if(!openEmailLink()&&hosted&&state.checkout)await checkPayment();
  addEventListener('hashchange',openEmailLink);
  addEventListener('pageshow',e=>{if(hosted&&e.persisted)location.reload();});
})();
