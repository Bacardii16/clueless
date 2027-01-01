// Colour Cards rules. The phones and the server run this same code.
// A card is a colour (r y g b, or w for wild) and a face: 0-9, S skip, R reverse, D draw two, W wild, F wild draw four.
const KC_COL="rygb";
function kcShuf(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function kcNew(n,stack,first){const d=[];for(const c of KC_COL){d.push(c+"0");for(const f of "123456789SRD")d.push(c+f,c+f)}for(let i=0;i<4;i++)d.push("wW","wF");kcShuf(d);
 const h=Array.from({length:n},()=>d.splice(0,7));let k=d.findIndex(c=>/\d/.test(c[1]));const top=d.splice(k,1)[0];
 return {h,d,p:[top],c:top[0],t:(first||0)%n,dir:1,pend:0,pk:"",drew:false,win:-1,open:-1,out:Array(n).fill(false),stack:!!stack,n:0,last:null}}
const kcTop=S=>S.p[S.p.length-1],kcOn=S=>S.out.reduce((a,o,i)=>(o?a:a.concat(i)),[]);
function kcStep(S,k){for(let z=0;z<k;z++)do{S.t=(S.t+S.dir+S.h.length)%S.h.length}while(S.out[S.t]);S.drew=false}
function kcTake(S,i,n){let g=0;for(let z=0;z<n;z++){if(!S.d.length){const t=S.p.pop();S.d=kcShuf(S.p);S.p=[t];if(!S.d.length)break}S.h[i].push(S.d.pop());g++}return g}
function kcCan(S,c){const T=kcTop(S);if(S.pend)return S.stack&&(c[1]==="F"||(c[1]==="D"&&S.pk==="D"));return c[0]==="w"||c[0]===S.c||c[1]===T[1]}
// Which of player i's cards can go down now.
const kcOk=(S,i,k)=>S.win<0&&S.t===i&&k>=0&&k<S.h[i].length&&(!S.drew||k===S.h[i].length-1)&&kcCan(S,S.h[i][k]);
function kcAct(S,i,k,e){S.n++;S.last=Object.assign({n:S.n,i,k},e)}
function kcPlay(S,i,k,col,said){if(!kcOk(S,i,k))return false;const c=S.h[i][k],two=kcOn(S).length===2;if(c[0]==="w"&&!KC_COL.includes(col||"x"))return false;S.h[i].splice(k,1);S.p.push(c);S.c=c[0]==="w"?col:c[0];S.open=-1;const e={c,col:S.c};
 if(!S.h[i].length){S.win=i;S.pend=0;kcAct(S,i,"play",e);return true}
 if(S.h[i].length===1){if(said)e.said=1;else S.open=i}
 let st=1;if(c[1]==="S")st=2;if(c[1]==="R"){S.dir*=-1;if(two)st=2}if(c[1]==="D"||c[1]==="F"){S.pend+=c[1]==="F"?4:2;S.pk=c[1]}
 kcStep(S,st);
 // Without stacking, the next player takes the cards straight away and misses the turn.
 if(S.pend&&!S.stack){e.hit=S.t;e.hn=kcTake(S,S.t,S.pend);S.pend=0;kcStep(S,1)}
 kcAct(S,i,"play",e);return true}
function kcDraw(S,i){if(S.win>=0||S.t!==i||S.drew)return false;S.open=-1;if(S.pend){const n=kcTake(S,i,S.pend);S.pend=0;kcStep(S,1);kcAct(S,i,"draw",{m:n,hit:i});return true}
 const g=kcTake(S,i,1);if(g&&kcCan(S,S.h[i][S.h[i].length-1]))S.drew=true;else kcStep(S,1);kcAct(S,i,"draw",{m:g});return true}
function kcPass(S,i){if(S.win>=0||S.t!==i||!S.drew)return false;kcStep(S,1);kcAct(S,i,"pass");return true}
function kcSay(S,i){if(S.open!==i)return false;S.open=-1;kcAct(S,i,"say");return true}
function kcCatch(S,i){const o=S.open;if(o<0||o===i||S.out[i]||S.win>=0)return false;kcTake(S,o,2);S.open=-1;kcAct(S,i,"catch",{o});return true}
function kcLeave(S,i){if(S.out[i]||S.win>=0)return;const me=S.t===i;if(me){if(S.pend)S.pend=0;if(kcOn(S).length>1)kcStep(S,1)}S.out[i]=true;if(S.open===i)S.open=-1;S.d=S.h[i].concat(S.d);S.h[i]=[];const o=kcOn(S);if(o.length===1)S.win=o[0];kcAct(S,i,"left")}
const kcPts=h=>h.reduce((a,c)=>a+(/\d/.test(c[1])?+c[1]:c[0]==="w"?50:20),0);
// A simple computer player.
function kcBot(S,i){const H=S.h[i],P=H.map((c,k)=>k).filter(k=>kcOk(S,i,k));if(!P.length)return S.drew?{k:"pass"}:{k:"draw"};const n={r:0,y:0,g:0,b:0};H.forEach(c=>{if(c[0]!=="w")n[c[0]]++});const nx=(()=>{let t=S.t;do{t=(t+S.dir+S.h.length)%S.h.length}while(S.out[t]);return S.h[t].length})();
 const v=k=>{const c=H[k];let s=c[0]==="w"?-3:n[c[0]]*.6+(/\d/.test(c[1])?+c[1]*.1:1.2);if(nx<=2&&"SRDF".includes(c[1]))s+=6;if(H.length<=3&&c[0]==="w")s+=3;return s};const k=P.sort((a,b)=>v(b)-v(a))[0],col=[...KC_COL].sort((a,b)=>n[b]-n[a])[0];return {k:"play",i:k,col,said:Math.random()<.85}}

export { kcNew, kcPlay, kcDraw, kcPass, kcSay, kcCatch, kcLeave, kcPts };
