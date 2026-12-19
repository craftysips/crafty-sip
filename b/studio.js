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
const table=Number(new URLSearchParams(location.search).get('table'));
const validTable=Number.isInteger(table)&&table>=1&&table<=11;
for(let i=1;i<=11;i++) $('#table').add(new Option(i,i,false,i===table));
const menu=[
 ['Latte','Hot / Iced',5.5],['Milk Tea','Classic / Brown sugar',6],
 ['Fruit Sparkling Water','Seasonal fruit',5.5],['Basque Cheesecake','Baked in house',6.5],
 ['Cake Roll','Rotating flavors',6],['Mochi','Soft & chewy',4.5],['Pressed Sandwich','Made to order',9.5]
];
const quantities=menu.map(()=>0);
const total=()=>money(menu.reduce((sum,item,i)=>sum+item[2]*quantities[i],0));
$('#items').innerHTML=menu.map(([name,info,price],i)=>`<div class="row"><div><b>${name}</b><i>${info.includes('/')?`<select aria-label="${name} option">${info.split(' / ').map(v=>'<option>'+v+'</option>').join('')}</select>`:info}</i></div>${money(price)}<div><button aria-label="Remove ${name}" data-item="${i}" data-change="-1">−</button><output>0</output><button aria-label="Add ${name}" data-item="${i}" data-change="1">+</button></div></div>`).join('');
$('#items').onclick=e=>{
 if(!e.target.matches('button'))return;
 const {item,change}=e.target.dataset;
 quantities[item]=Math.max(0,quantities[item]+Number(change));
 e.target.parentElement.querySelector('output').textContent=quantities[item];
 $('#review').textContent='Review order · '+total();
};
$('#review').onclick=()=>{
 const lines=menu.map(([name,,price],i)=>{
 const option=$('#items').children[i].querySelector('select')?.value;
 return quantities[i]? quantities[i]+' × '+name+(option?' ('+option+')':'')+'   '+money(price*quantities[i]):'';
 }).filter(Boolean);
 showReview('Table '+$('#table').value,lines.length?lines.join('\n')+'\n\nSubtotal '+total():'Add an item to start your order.');
};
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
 const page=['shop','menu','tufting'].includes(key)?key:'home';
 document.querySelectorAll('main,body>section').forEach(el=>el.hidden=el.id!==page);
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+key));
 if(key==='crafts'||key==='visit')$('#'+key).scrollIntoView();
 else window.scrollTo(0,0);
}
window.onhashchange=route;
route();
