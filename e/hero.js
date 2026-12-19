const palette = [
 ['Butter yellow','#ffcd63','none'],
 ['Oat milk','#f8e2c4','saturate(.2) brightness(1.09)'],
 ['Sage green','#9f9f6a','hue-rotate(47deg) saturate(.62)']
];
const colors = document.querySelector('.choices');
for(const [name,hex,filter] of palette){
  const button = document.createElement('button');
  button.setAttribute('aria-label',name);
  button.title=name;
  button.setAttribute('aria-pressed',String(filter==='none'));
  button.style.setProperty('--wool',hex);
  button.onclick=()=>{
    for(const option of colors.children)option.setAttribute('aria-pressed',String(option===button));
    document.querySelector('.table').style.setProperty('--dye',filter);
    document.querySelector('#color').textContent=name;
  };
  colors.append(button);
}
