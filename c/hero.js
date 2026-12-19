const slides = [
  ['studio.webp', 'Making a bracelet over matcha and strawberry cake'],
  ['cafe.webp', 'Iced latte on a tufted daisy coaster'],
  ['pair.webp', 'Fresh matcha and passion fruit cake']
];
let slide = 0;
function moveSlide(direction) {
  slide = (slide + slides.length + direction) % slides.length;
  const [src, description] = slides[slide];
  const photo = document.querySelector('.carousel img');
  photo.src = src;
  photo.alt = description;
  document.querySelector('.counter').textContent = (slide+1)+' / '+slides.length;
}
document.querySelector('.prev').onclick = () => moveSlide(-1);
document.querySelector('.next').onclick = () => moveSlide(1);
