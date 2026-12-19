// Spring displacement follows the grabbed bead, with weaker coupling farther along the strand.
const strand = document.querySelector('.necklace');
const line = strand.querySelector('polyline');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const hues = ['#a8dcf6','#f5daab','#fca2ac','#fbdf7b','#9cdbcd','#fff8ef'];
const letters = 'CRAFTY♥SIP';
const points = [];
for (let i = -7; i < 17; i++) {
  const label = letters[i] || '';
  const heart = label === '♥';
  const el = document.createElement(heart ? 'a' : 'span');
  el.className = heart ? 'bead heart' : 'bead';
  if (heart) {
    el.href = '#crafts';
    el.setAttribute('aria-label','Explore walk-in crafts');
    el.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="ruby" cx=".38" cy=".33" r=".65"><stop stop-color="#ff2647"/><stop offset=".6" stop-color="#c60020"/><stop offset=".86" stop-color="#f5233b"/><stop offset="1" stop-color="#930016"/></radialGradient></defs><path fill="url(#ruby)" d="M32 58C-22 23 9 -7 32 12C55 -7 86 23 32 58Z"/><ellipse rx="7" ry="3" cx="17" cy="14" fill="#fff9" transform="rotate(-27 17 14)"/></svg>';
    el.draggable = false;
  } else {
    el.textContent = label;
    el.setAttribute('aria-hidden','true');
  }
  const x = 300 + Math.max(0,Math.min(i,9))*65 + (i<0 ? i : Math.max(i-9,0))*43;
  const y = 120 + 47*Math.sin((x-180)/116) - 45*Math.exp(-(((x-685)/95)**2));
  const size = label ? 63 : 34+(i+7)%3*4;
  el.style.setProperty('--size',size/12+'%');
  el.style.setProperty('--hue',label?'#fffdf8':hues[(i+7)%6]);
  strand.append(el);
  points.push({x,y,el,offset:0,v:0});
}
let grip=null, frame=0, suppress=false;
function draw(){
  const coords=points.map(p=>[p.x,p.y+p.offset]);
  points.forEach(({el},i)=>{
    const [x,y]=coords[i], a=coords[i-1]||coords[i], b=coords[i+1]||coords[i];
    el.style.left=x/12+'%';
    el.style.top=y/2.6+'%';
    el.style.setProperty('--angle',Math.atan2(b[1]-a[1],b[0]-a[0])*.65+'rad');
  });
  line.setAttribute('points',coords.map(c=>c.join(',')).join(' '));
}
function step(){
  frame=0;
  let moving=false;
  points.forEach((p,i)=>{
    const target=grip ? grip.dy*Math.exp(-(((i-grip.index)/2.3)**2)) : 0;
    p.v=(p.v+(target-p.offset)*.22)*.7;
    p.offset+=p.v;
    if(reduced.matches || (Math.abs(p.v)<.05 && Math.abs(p.offset-target)<.1)){
      p.offset=target;p.v=0;
    } else moving=true;
  });
  draw();
  if(moving) frame=requestAnimationFrame(step);
}
function animate(){if(!frame)frame=requestAnimationFrame(step)}
strand.onpointerdown=e=>{
  const index=points.findIndex(p=>p.el.contains(e.target));
  if(index<0||grip||e.button!==0)return;
  suppress=false;
  grip={index,id:e.pointerId,start:e.clientY,x:e.clientX,dy:0};
  points[index].el.setPointerCapture(e.pointerId);
};
strand.onpointermove=e=>{
  if(!grip||e.pointerId!==grip.id)return;
  const pixels=e.clientY-grip.start;
  if(Math.hypot(e.clientX-grip.x,pixels)>5)suppress=true;
  grip.dy=Math.max(-72,Math.min(72,pixels*1200/strand.clientWidth));
  animate();
};
strand.onpointerup=strand.onpointercancel=strand.onlostpointercapture=e=>{
  if(grip?.id===e.pointerId){grip=null;animate()}
};
strand.onclick=e=>{if(suppress&&e.detail)e.preventDefault();suppress=false};
draw();
