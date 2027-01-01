// Bowling score sheet. Rolls in order, `n` frames. The last frame gets its bonus balls like a real tenth frame.
function bwSheet(R,n){const F=[];let i=0;for(let f=0;f<n;f++){const fr={r:[],s:null,done:false};F.push(fr);const a=R[i],b=R[i+1],c=R[i+2];if(f<n-1){if(a==null)continue;if(a===10){fr.r=[10];fr.done=true;if(b!=null&&c!=null)fr.s=10+b+c;i++}else{fr.r=b==null?[a]:[a,b];if(b!=null){fr.done=true;if(a+b===10){if(c!=null)fr.s=10+c}else fr.s=a+b;i+=2}else i+=2}}
  else{fr.r=[a,b,c].filter(x=>x!=null);if(a!=null&&b!=null&&(a===10||a+b===10?c!=null:true)){fr.done=true;fr.r=a===10||a+b===10?[a,b,c]:[a,b];fr.s=fr.r.reduce((x,y)=>x+y,0)}}}
 let t=0;F.forEach(x=>{if(x.s!=null){t+=x.s;x.t=t}});return {F,total:t,done:F[n-1].done}}
// Pins still standing before the next ball, and which frame it belongs to.
function bwNext(R,n){const S=bwSheet(R,n);let f=S.F.findIndex(x=>!x.done);if(f<0)return null;const r=S.F[f].r;if(f<n-1)return {f,ball:r.length,left:r.length?10-r[0]:10};if(!r.length)return {f,ball:0,left:10};if(r.length===1)return {f,ball:1,left:r[0]===10?10:10-r[0]};return {f,ball:2,left:r[0]===10&&r[1]!==10?10-r[1]:10}}
// Gully Cricket innings: each ball is its runs, or -1 for a wicket.
function gcSheet(B,ov,wk,target){let r=0,w=0;for(const b of B){if(b<0)w++;else r+=b}return {r,w,b:B.length,done:B.length>=ov*6||w>=wk||(target!=null&&r>=target)}}

export { bwSheet, gcSheet };
