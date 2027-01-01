// Carrom board: physics and rules. The same code runs on the phones and on the server, so both always agree.
// Only + - * / and square roots are used, because those give the exact same answer on every device.
const CM_B=740,CM_CR=18,CM_SR=23,CM_PK=27,CM_PR=25,CM_BASE=118,CM_X0=150,CM_X1=590,CM_VMAX=2700,CM_DT=1/240;
const CM_HEX=[[1,0],[.5,.8660254],[-.5,.8660254],[-1,0],[-.5,-.8660254],[.5,-.8660254]];
const cmR2=x=>Math.round(x*100)/100;
// k: 0 = white (player 0), 1 = black (player 1), 2 = the red queen.
function cmNew(each,start){const c=[],m=CM_B/2,g=CM_CR*2+.6,add=(k,x,y)=>c.push({k,x:cmR2(m+x),y:cmR2(m+y),i:0});add(2,0,0);
 CM_HEX.forEach((h,i)=>add(i%2,h[0]*g,h[1]*g));
 const ring=[];CM_HEX.forEach((h,i)=>{const n=CM_HEX[(i+1)%6];ring.push([h[0]*2*g,h[1]*2*g],[(h[0]+n[0])*g,(h[1]+n[1])*g])});
 if(each===9)ring.forEach((p,i)=>add(i%2,p[0],p[1]));else [0,3,6,9].forEach((j,i)=>add(i%2,ring[j][0],ring[j][1]));
 return {each:each===9?9:5,c,turn:start?1:0,q:-1,pend:-1,n:0,win:-1}}
const cmLeft=(S,k)=>{let n=0;for(const o of S.c)if(o.k===k&&!o.i)n++;return n};
const cmBaseY=t=>t?CM_BASE:CM_B-CM_BASE;
function cmFree(S,x,y,r){for(const o of S.c)if(!o.i){const dx=o.x-x,dy=o.y-y,d=CM_CR+r;if(dx*dx+dy*dy<d*d)return false}return true}
// The bodies for one shot. Body 0 is the striker.
function cmSim(S,x,vx,vy){const B=[{s:1,r:CM_SR,w:1/3,x,y:cmBaseY(S.turn),vx,vy,i:0}];S.c.forEach((o,j)=>{if(!o.i)B.push({j,k:o.k,r:CM_CR,w:1,x:o.x,y:o.y,vx:0,vy:0,i:0})});return {B,t:0,got:[],hit:0}}
// One step of 1/240 s. Returns false once everything has stopped.
function cmStep(M){const B=M.B,n=B.length;let mv=false;M.hit=0;M.wall=0;M.t++;
 for(let a=0;a<n;a++){const o=B[a];if(o.i)continue;const v=Math.sqrt(o.vx*o.vx+o.vy*o.vy);if(v>0){const nv=v-820*CM_DT;if(nv<=4){o.vx=0;o.vy=0}else{const f=nv/v;o.vx*=f;o.vy*=f;o.x+=o.vx*CM_DT;o.y+=o.vy*CM_DT;mv=true}}
  for(let p=0;p<4;p++){const dx=o.x-(p&1?CM_B-CM_PK:CM_PK),dy=o.y-(p&2?CM_B-CM_PK:CM_PK);if(dx*dx+dy*dy<CM_PR*CM_PR){o.i=1;o.p=p;M.got.push(a);break}}if(o.i)continue;
  const lo=o.r,hi=CM_B-o.r;if(o.x<lo){o.x=lo;if(o.vx<0){M.wall=Math.max(M.wall,-o.vx);o.vx*=-.82}}else if(o.x>hi){o.x=hi;if(o.vx>0){M.wall=Math.max(M.wall,o.vx);o.vx*=-.82}}
  if(o.y<lo){o.y=lo;if(o.vy<0){M.wall=Math.max(M.wall,-o.vy);o.vy*=-.82}}else if(o.y>hi){o.y=hi;if(o.vy>0){M.wall=Math.max(M.wall,o.vy);o.vy*=-.82}}}
 for(let a=0;a<n;a++){const o=B[a];if(o.i)continue;for(let b=a+1;b<n;b++){const u=B[b];if(u.i)continue;const dx=u.x-o.x,dy=u.y-o.y,R=o.r+u.r,d2=dx*dx+dy*dy;if(d2>=R*R)continue;
  const d=Math.sqrt(d2)||.01,nx=dx/d,ny=dy/d,W=o.w+u.w,ov=(R-d)/W;o.x-=nx*ov*o.w;o.y-=ny*ov*o.w;u.x+=nx*ov*u.w;u.y+=ny*ov*u.w;
  const r=(u.vx-o.vx)*nx+(u.vy-o.vy)*ny;if(r<0){const J=-1.9*r/W;o.vx-=J*o.w*nx;o.vy-=J*o.w*ny;u.vx+=J*u.w*nx;u.vy+=J*u.w*ny;M.hit=Math.max(M.hit,-r);mv=true}}}
 return mv&&M.t<240*14}
// Put a coin back as close to the middle as it fits.
function cmBack(S,o){const m=CM_B/2,g=CM_CR*2+1;let x=m,y=m;if(!cmFree(S,x,y,CM_CR)){find:for(let r=1;r<9;r++)for(let s=0;s<6;s++){const h=CM_HEX[s],e=CM_HEX[(s+2)%6];for(let t=0;t<r;t++){const px=m+(h[0]*r+e[0]*t)*g,py=m+(h[1]*r+e[1]*t)*g;if(cmFree(S,px,py,CM_CR)){x=px;y=py;break find}}}}o.x=cmR2(x);o.y=cmR2(y);o.i=0}
// Turn a finished shot into the next state. ev says what happened, for the messages on screen.
function cmSettle(S,M){const N={each:S.each,c:S.c.map(o=>({k:o.k,x:o.x,y:o.y,i:o.i})),turn:S.turn,q:S.q,pend:S.pend,n:S.n+1,win:-1},me=S.turn,ev={own:0,opp:0,queen:0,foul:0,cover:0,lost:0,back:0,again:0};
 M.B.forEach(b=>{if(b.s)return;const o=N.c[b.j];if(b.i)o.i=1;else{o.x=cmR2(b.x);o.y=cmR2(b.y)}});
 const got=M.got.map(a=>M.B[a]),Q=N.c[0];ev.own=got.filter(b=>b.k===me).length;ev.opp=got.filter(b=>b.k===1-me).length;ev.queen=got.some(b=>b.k===2)?1:0;ev.foul=got.some(b=>b.s)?1:0;
 const ret=k=>{const o=N.c.find(z=>z.k===k&&z.i);if(o){cmBack(N,o);ev.back++;return true}return false};
 if(ev.foul){for(let z=0;z<ev.own+1;z++)ret(me);if(ev.queen||N.pend===me){cmBack(N,Q);N.pend=-1;ev.lost=1}}
 else if(N.pend===me){if(ev.own){N.q=me;ev.cover=1}else{cmBack(N,Q);ev.lost=1}N.pend=-1}
 else if(ev.queen){if(ev.own){N.q=me;ev.cover=1}else N.pend=me}
 // Nobody can finish while the queen is still up for grabs: the last coin comes back.
 if(N.q<0){let blocked=false;for(const k of [me,1-me])if(!cmLeft(N,k)){ret(k);if(k===me)blocked=true;ev.early=1}if(blocked&&N.pend<0)ev.own=0}
 if(N.q>=0){if(!cmLeft(N,me))N.win=me;else if(!cmLeft(N,1-me))N.win=1-me}
 ev.again=!ev.foul&&(ev.own>0||(ev.queen&&N.pend===me))?1:0;if(N.win<0&&!ev.again)N.turn=1-me;
 return {S:N,ev}}
const cmOkShot=(S,x,vx,vy)=>[x,vx,vy].every(Number.isFinite)&&x>=CM_X0&&x<=CM_X1&&vx*vx+vy*vy<=CM_VMAX*CM_VMAX*1.02&&vx*vx+vy*vy>=3600&&cmFree(S,x,cmBaseY(S.turn),CM_SR);
function cmShoot(S,x,vx,vy){const M=cmSim(S,x,vx,vy);while(cmStep(M));return cmSettle(S,M)}

export { cmNew, cmOkShot, cmShoot };
