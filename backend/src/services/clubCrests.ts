import art from "./crestArt.json" with {type:"json"};

// Adapted monochrome motifs by the credited Game-icons.net artists (CC BY 3.0).
// Each club keeps its own drawing, heraldic field and colours across match days.
const shapes=[
  "M8 8H92V42Q92 80 50 97Q8 80 8 42Z",
  "M50 3A47 47 0 1 0 50.01 3Z",
  "M50 3 94 21 86 70 50 97 14 70 6 21Z",
  "M50 2 98 50 50 98 2 50Z",
  "M27 4H73L96 28V72L73 96H27L4 72V28Z",
  "M5 12Q50 -6 95 12L89 79 50 97 11 79Z",
  "M11 4H89V84Q50 110 11 84Z",
  "M50 3Q94 3 94 50T50 97Q6 97 6 50T50 3Z",
  "M50 4 63 13 86 10 93 37 82 79 50 96 18 79 7 37 14 10 37 13Z",
  "M5 25 50 3 95 25V75L50 97 5 75Z"
];
const palettes=["132941 f4b72d fff4d8","821628 ffdf92 fff5e0","005942 24b783 fcf2b4","1d287d 459bf2 ffffff",
  "31165c c69aff fff6db","141519 e74724 ffffec","691a41 ff9376 fcf4d9","004659 6ddccc fff8da",
  "123828 d8b447 ffffff","aa3512 f9bd21 fff6e3","142335 b4cfe3 ffffff","451314 c2323c ffe98d",
  "18215e d75065 ffeabe","282822 e8c435 ffffff","00315c 00a3ca e3fcfd","45231a df8538 fff1bb"];
export function clubCrest(id:number){
  if(!Number.isInteger(id)||id<1||id>art.length)return "";
  const [name,author,path]=art[id-1]!;
  const index=(id*7+Math.floor(id/10))%shapes.length;
  const [base,accent,light]=palettes[(id*11+Math.floor(id/16))%palettes.length]!.split(" ").map(c=>"#"+c);
  const field=[
    "M0 0H50V100H0Z","M0 20H100V32H0ZM0 68H100V80H0Z","M0 0L100 100H0Z",
    "M18 0H33V100H18ZM67 0H82V100H67Z","M0 30 50 60 100 30V49L50 79 0 49Z",
    "M0 0H50V50H0ZM50 50H100V100H50Z","M0 0H100V25H0ZM0 75H100V100H0Z",
    "M0 65 65 0H95L0 95Z"
  ][Math.floor(id/5)%8];
  const scale=index===3?0.106:index===0||index===6?0.126:0.139;
  const size=512*scale;
  const y=index===0?44:50;
  const trim=id%3===0?light:accent;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <title>${name} · ${author} · Game-icons.net · CC BY 3.0</title>
    <metadata>Illustration recoloured and framed for BestScore. https://game-icons.net/ https://creativecommons.org/licenses/by/3.0/</metadata>
    <defs><clipPath id="field"><path d="${shapes[index]}"/></clipPath></defs>
    <path d="${shapes[index]}" fill="${base}" stroke="#080911" stroke-width="4"/>
    <path d="${field}" clip-path="url(#field)" fill="${accent}" opacity=".74"/>
    <path d="${shapes[index]}" fill="none" stroke="${trim}" stroke-width="2.8"/>
    <path d="${shapes[index]}" transform="translate(4 4) scale(.92)" fill="none" stroke="${light}" stroke-width="1.4" opacity=".88"/>
    <g transform="translate(${50-size/2} ${y-size/2}) scale(${scale})">
    <path fill="${light}" stroke="${base}" stroke-width="17" stroke-linejoin="round" paint-order="stroke" d="${path}"/></g></svg>`;
}
