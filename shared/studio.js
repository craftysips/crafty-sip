const $ = s => document.querySelector(s);
const money = n => '$' + n.toFixed(2);
const projects = [
 ['Perler Beads','Build a pixel design. We’ll iron it for you.','$16/hr · materials included'],
 ['Fabric Patches','Pick a pouch, tote or keychain. We’ll press your patches in place.','From $15'],
 ['Bead Bracelets','Mix colors and letters on a string. Pay by the bead.','Typically $18–28'],
 ['Piggy Bank Painting','Paint your own bank and take it home once it dries.','Ask in studio']
];
$('#projects').innerHTML=projects.map(([name,info,price],i)=>`<article><div class="pic" style="--pos:${i%2*100}% ${i>1?100:0}%"></div><h3>${name}</h3><p>${info}</p><b>${price}</b></article>`).join('');
const gifts=[['Stickers','3–6'],['Notebooks','8–15'],['Squishies','6–12'],['Candles','15–25'],['Jewelry','12–30'],['Hair Accessories','5–10']];
$('#retail').innerHTML=gifts.map(([name,price])=>`<div class="row"><h3>${name}</h3> $${price}</div>`).join('');

function showReview(title,details){
 $('dialog h2').textContent=title;
 $('dialog div').textContent=details;
 $('dialog').showModal();
}
// Keep existing table QR codes working as menu deep links.
const tableNumber = Number(new URLSearchParams(location.search).get('table'));
const validTable = Number.isInteger(tableNumber) && tableNumber >= 1 && tableNumber <= 11;
const sizes={Small:65,Medium:85,Large:110};
function choices(name,values,selected){
 $('#'+name+'s').innerHTML=values.map(v=>`<label><input type="radio" name="${name}" value="${v}" ${v===selected?'checked':''}>${v}${sizes[v]?' · $'+sizes[v]:''}</label>`).join('');
}
choices('size',Object.keys(sizes),'Medium');
choices('time',['10:00 AM','12:00 PM','2:00 PM','4:00 PM','6:00 PM'],'2:00 PM');
const form=$('form');
function priceBooking(){
 const amount=money(sizes[form.elements.size.value]*$('#guests').value);
 $('#booking').textContent='Review booking · '+amount;
 return amount;
}
const localNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',dateStyle:'short',timeStyle:'short'}).format(new Date());
$('#date').min=localNow().slice(0,10);
form.onchange=priceBooking;
priceBooking();
form.onsubmit=e=>{
 e.preventDefault();
 const time=form.elements.time.value;
 const hour=parseInt(time)%12+(time.includes('PM')?12:0);
 if($('#date').value+' '+String(hour).padStart(2,'0')+':00'<=localNow())return showReview('Choose a later time','This start time has passed in Mason.');
 showReview('Tufting session',form.elements.size.value+' · '+$('#guests').value+' guest(s)\n'+$('#date').value+' at '+time+' ET\n\nTotal '+priceBooking());
};
function toggleNav(open){
 $('nav').classList.toggle('open',open);
 $('#toggle').setAttribute('aria-expanded',String(open));
 $('#toggle').textContent=open?'×':'☰';
}
$('#toggle').onclick=()=>toggleNav(!$('nav').classList.contains('open'));
$('header').addEventListener('click',e=>{if(e.target.closest('a'))toggleNav(false)});
function route(){
 const key=location.hash.slice(1)||(validTable?'menu':'home');
 if (key === 'menu') {
   const variant = location.pathname.split('/').filter(Boolean).findLast(part => ['b','c','d'].includes(part)) || 'b';
   location.replace('../menu.html?from=' + variant + (variant === 'b' && validTable ? '&table=' + tableNumber : ''));
   return;
 }
 const page=['shop','tufting'].includes(key)?key:'home';
 document.querySelectorAll('main,body>section').forEach(el=>el.hidden=el.id!==page);
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+key));
 if(key==='crafts'||key==='visit')$('#'+key).scrollIntoView();
 else window.scrollTo(0,0);
}
window.onhashchange=route;
route();
