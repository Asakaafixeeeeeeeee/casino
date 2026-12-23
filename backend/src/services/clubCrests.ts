// Original heraldic artwork for the 400 exhibition sides. No initials or external assets.
const emblems=[
  "M50 76 43 60 30 55 14 31 38 41 48 53 43 32 53 24 63 32 54 35 54 51 64 40 86 31 71 55 56 60Z",
  "M28 62 36 38 49 24 48 34 68 27 62 38 76 54 68 61 56 54 47 76 36 71 46 49Z",
  "M25 30 42 40 50 35 58 40 75 30 69 55 50 76 31 55ZM36 48 45 55 45 49ZM64 48 55 55 55 49Z",
  "M27 62 22 36 39 48 50 26 61 48 78 36 73 62ZM29 67H71V73H29Z",
  "M47 28H53V40H69V46H53V65Q66 63 67 53L80 52 73 66 70 63Q63 72 50 76 37 72 30 63L27 66 20 52 33 53Q34 63 47 65V46H31V40H47Z",
  "M26 70V35H34V42H40V35H46V48H54V35H60V42H66V35H74V70H57V60Q50 48 43 60V70Z",
  "M50 22 59 41 80 44 64 58 68 78 50 68 32 78 36 58 20 44 41 41Z",
  "M44 76Q18 63 39 39L40 52 53 21 61 44 68 38Q81 65 56 76L53 55Z",
  "M50 23 59 38 54 56 68 36 79 44 74 60 66 52 57 61H66V67H56L50 79 44 67H34V61H43L34 52 26 60 21 44 32 36 46 56 41 38Z",
  "M20 64 41 30 51 47 60 33 81 64ZM35 49 41 45 47 49 41 38ZM24 69H76V73H24Z"
];
const colors=["751427","082863","0a5346","24153f","171d28","8c3211","064665","60204e","143d23","173588"];
const trims=["ffe6a1","ffffff","ffcf48","a6efff"];
export function clubCrest(id:number){
  if(!Number.isInteger(id)||id<1||id>400)return "";
  const n=((id-1)*137)%400;
  const ink="#"+colors[Math.floor(n/10)%10],gold="#"+trims[Math.floor(n/100)];
  const outline=["M7 13Q50 0 93 13V48Q93 78 50 98 7 78 7 48Z","M50 3A47 47 0 1 0 50.01 3Z","M50 2 94 20 86 70 50 98 14 70 6 20Z","M10 7H90V55Q90 90 50 97 10 90 10 55Z"][id%4];
  const leaves=Array.from({length:7},(_,i)=>'<path transform="rotate('+((i-3)*13)+' 50 50)" d="M9 54Q5 45 13 42L13 50 19 45Q19 53 9 54Z"/>').join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><path id="edge" d="${outline}"/><clipPath id="clip"><use href="#edge"/></clipPath></defs>
    <use href="#edge" fill="${ink}" stroke="#14141a" stroke-width="3"/>
    <g clip-path="url(#clip)" transform="rotate(${[0,45,90,-45][Math.floor(n/100)]} 50 50)" opacity=".18" fill="${gold}">
      <path d="M15 0H27V100H15ZM44 0H56V100H44ZM73 0H85V100H73Z"/></g>
    <use href="#edge" fill="none" stroke="${gold}" stroke-width="2"/>
    <g fill="${gold}">${leaves}<g transform="translate(100) scale(-1 1)">${leaves}</g>
    <circle cx="50" cy="50" r="31" fill="${ink}" stroke="${gold}" stroke-width="2"/>
    <path fill-rule="evenodd" transform="translate(10 10) scale(.8)" d="${emblems[n%10]}"/>
    <path d="M50 7 52 12 58 12 53 15 55 20 50 17 45 20 47 15 42 12 48 12Z"/>
    <path d="M40 83Q50 88 60 83L50 93Z"/></g></svg>`;
}
