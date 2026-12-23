import art from "./crestArt.json" with {type:"json"};

// Adapted monochrome motifs by the credited Game-icons.net artists (CC BY 3.0).
// Each club keeps its own drawing, heraldic field and colours across match days.
const palettes=["132941 f4b72d fff4d8","821628 ffdf92 fff5e0","005942 24b783 fcf2b4","1d287d 459bf2 ffffff",
  "31165c c69aff fff6db","141519 e74724 ffffec","691a41 ff9376 fcf4d9","004659 6ddccc fff8da",
  "123828 d8b447 ffffff","aa3512 f9bd21 fff6e3","142335 b4cfe3 ffffff","451314 c2323c ffe98d",
  "18215e d75065 ffeabe","282822 e8c435 ffffff","00315c 00a3ca e3fcfd","45231a df8538 fff1bb"];
import {fixtures} from "./decemberFixtures.js";

// Pair each crown with each foot once, scattering related designs across leagues.
function outline(n:number){
  const i=n%20,j=Math.floor(n/20);
  const crown=[
    "Q5 5 50 5T95 45","V8H95V45","L50 2 95 45","V22L50 3 95 22V45",
    "L15 6Q50 24 85 6L95 45","V16Q31 20 50 3Q69 20 95 16V45",
    "L24 5H76L95 45","V26L26 5H74L95 26V45",
    "Q50 -34 95 45","L9 10 27 16 50 3 73 16 91 10 95 45",
    "V17H21V5H79V17H95V45","V12Q50 -3 95 12V45",
    "L3 22Q22 28 25 8H75Q78 28 97 22L95 45",
    "V7L29 19 50 3 71 19 95 7V45","Q5 3 35 9L50 3 65 9Q95 3 95 45",
    "L18 24V6H82V24L95 45","V9H19V16H31V6H69V16H81V9H95V45",
    "L6 28 50 5 94 28 95 45","Q19 15 29 15Q50 -6 71 15Q81 15 95 45",
    "V21L15 6H85L95 21V45"
  ][i];
  const foot=[
    "Q95 82 50 98Q5 82 5 45","L50 97 5 45","V93H5V45",
    "Q95 96 50 96T5 45","L84 83 50 97 16 83 5 45",
    "V77Q50 112 5 77V45","V62L69 94H31L5 62V45",
    "Q86 97 50 89Q14 97 5 45","V81Q70 73 50 97Q30 73 5 81V45",
    "L78 94H22L5 45","V67L50 97 5 67V45","Q70 93 50 96Q30 93 5 45",
    "V85L75 94 50 86 25 94 5 85V45","L90 72Q63 79 50 97Q37 79 10 72L5 45",
    "Q95 75 74 75L50 96 26 75Q5 75 5 45","V58Q95 93 69 93H31Q5 93 5 58V45",
    "L91 91 50 79 9 91 5 45","L81 65V83L50 97 19 83V65 5 45",
    "V71L75 91H25L5 71V45","Q95 61 79 78L50 97 21 78Q5 61 5 45"
  ][j];
  return "M5 45"+crown+foot+"Z";
}

export function clubCrest(id:number){
  if(!Number.isInteger(id)||id<1||id>art.length)return "";
  const [name,author,path]=art[id-1]!;
  const match=fixtures[Math.floor((id-1)/2)]!;
  const club=(id%2?match.home:match.away).replaceAll("&","&amp;").replaceAll("<","&lt;");
  const n=((id-1)*137+61)%400;
  const shape=outline(n);
  const [base,accent,light]=palettes[(id*11+Math.floor(id/16))%palettes.length]!.split(" ").map(c=>"#"+c);
  const style=(n%20+Math.floor(n/20)*3)%10;
  const angle=(id*53)%180;
  const field=[
    "M0 0H50V100H0Z","M0 16H100V34H0ZM0 66H100V84H0Z","M0 0L100 100H0Z",
    "M15 0H30V100H15ZM70 0H85V100H70Z","M0 30 50 60 100 30V49L50 79 0 49Z",
    "M0 0H50V50H0ZM50 50H100V100H50Z","M0 0H100V25H0ZM0 75H100V100H0Z",
    "M0 65 65 0H95L0 95Z","M0 50H100V100H0Z","M32 0H68V100H32Z",
    "M0 0L50 40 100 0V100L50 60 0 100Z","M0 0H100L50 90Z"
  ][(Math.floor(n/20)+n*7)%12];
  const ribbon=style===1||style===6;
  const round=style===3||style===8;
  const inverse=style===2||style===7;
  const ink=inverse?base:light,bg=inverse?light:base;
  const size=[62,47,57,49,59,54,45,58,51,63][style]! * (n%20===2||Math.floor(n/20)===1 ? .82 : 1);
  const y=ribbon?40:Math.floor(n/20)===1?43:49;
  const stars=Array.from({length:1+id%3},(_,k)=>`<path transform="translate(${50+(k-id%3/2)*12} 19)" d="M0 -5 1 -1 5 -1 2 1 3 5 0 3 -3 5 -2 1 -5 -1 -1 -1Z"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <title>${club} - ${name} - ${author} - Game-icons.net - CC BY 3.0</title>
    <metadata>Illustration recoloured and framed for BestScore. https://game-icons.net/ https://creativecommons.org/licenses/by/3.0/</metadata>
    <defs><clipPath id="field"><path d="${shape}"/></clipPath></defs>
    <path d="${shape}" fill="${bg}" stroke="#101019" stroke-width="4" stroke-linejoin="round"/>
    <g clip-path="url(#field)">
    <path d="${field}" fill="${accent}" transform="rotate(${angle} 50 50) translate(-25 -25) scale(1.5)" opacity="${style===9?0:.8}"/>
    ${round?`<circle cx="50" cy="${y}" r="31" fill="${base}" stroke="${accent}" stroke-width="4"/>`:""}
    ${style===5?`<g fill="${light}" stroke="${base}" stroke-width=".6">${stars}</g>`:""}
    </g>
    <path d="${shape}" fill="none" stroke="${id%3?accent:ink}" stroke-width="${1.5+style*.18}" stroke-linejoin="round"/>
    ${style%3===0?"":`<path d="${shape}" transform="translate(5 5) scale(.9)" fill="none" stroke="${ink}" stroke-width="1.3" stroke-dasharray="${style===4?"2 3":"none"}"/>`}
    <g clip-path="url(#field)"><g transform="translate(${50-size/2} ${(style===5?54:y)-size/2}) scale(${size/512})">
    <path fill="${ink}" stroke="${bg}" stroke-width="20" stroke-linejoin="round" paint-order="stroke" d="${path}"/></g></g>
    ${ribbon?`<path fill="${accent}" stroke="${base}" stroke-width="2" d="M2 66H98L93 74 98 82H2L7 74Z"/>
    <rect x="9" y="67" width="82" height="14" fill="${base}"/>
    <text x="50" y="77" text-anchor="middle" textLength="74" lengthAdjust="spacingAndGlyphs" font-family="sans-serif" font-size="9" font-weight="900" fill="${light}">${club.toUpperCase()}</text>`:""}</svg>`;
}
