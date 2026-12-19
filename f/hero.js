const pouch=document.querySelector('.pouch');
const options=document.querySelector('.choices');
['Cherries','Daisy','Blue bow','Bunny'].forEach((name,i)=>{
  const button=document.createElement('button');
  const patch=document.createElement('span');
  const position=(i%2)*100+'% '+Math.floor(i/2)*100+'%';
  for(const node of [button,patch])node.style.setProperty('--pos',position);
  button.setAttribute('aria-label',name);
  button.title=name;
  button.setAttribute('aria-pressed','true');
  button.onclick=()=>{
    patch.hidden=!patch.hidden;
    button.setAttribute('aria-pressed',String(!patch.hidden));
  };
  pouch.append(patch);
  options.append(button);
});
