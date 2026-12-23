// The sign of Reelhaul: four stripes swing around a sun, and the sun is a film reel. It moves while a film gets ready.
import {make} from './dom.js';
import {drawing} from './scenes.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const BAND=['#3f8f84','#cf4d30','#ee8a3b','#f7c65d']
/** The corner of the sign is 230 of 1024, its border 88 and the corner of the ribbon 142: the golden ratio. Both ends of the ribbon are cut along that border. */
const SIGN = `<svg class="sign" viewBox="0 0 1024 1024" aria-hidden="true"><defs><radialGradient id="rg" cx=".5" cy=".4" r=".8"><stop stop-color="#5a3022"/><stop offset="1" stop-color="#25150f"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#rg)"/><clipPath id="rk"><rect x="88" y="88" width="848" height="848" rx="142"/></clipPath><g clip-path="url(#rk)"><path d="M117.0 1100V447.0A330 330 0 0 1 777.0 447.0A110 110 0 0 0 887.0 557.0H1100" fill="none" stroke="#3f8f84" stroke-width="59" stroke-linecap="butt" stroke-linejoin="round"/><path d="M175.0 1100V447.0A272 272 0 0 1 719.0 447.0A168 168 0 0 0 887.0 615.0H1100" fill="none" stroke="#cf4d30" stroke-width="59" stroke-linecap="butt" stroke-linejoin="round"/><path d="M233.0 1100V447.0A214 214 0 0 1 661.0 447.0A226 226 0 0 0 887.0 673.0H1100" fill="none" stroke="#ee8a3b" stroke-width="59" stroke-linecap="butt" stroke-linejoin="round"/><path d="M291.0 1100V447.0A156 156 0 0 1 603.0 447.0A284 284 0 0 0 887.0 731.0H1100" fill="none" stroke="#f7c65d" stroke-width="59" stroke-linecap="butt" stroke-linejoin="round"/></g><g transform="translate(447.0 447.0) scale(1.13)"><circle r="100" fill="#fdefcb"/><path fill="#33190f" d="M-22.06 -76.90A80 80 0 0 1 22.06 -76.90A7 7 0 0 1 26.64 -67.61L19.28 -48.88A7 7 0 0 1 11.08 -44.65A46 46 0 0 0 -11.08 -44.65A7 7 0 0 1 -19.28 -48.88L-26.64 -67.61A7 7 0 0 1 -22.06 -76.90zM55.57 -57.55A80 80 0 0 1 77.63 -19.35A7 7 0 0 1 71.87 -10.73L51.97 -7.75A7 7 0 0 1 44.20 -12.73A46 46 0 0 0 33.13 -31.92A7 7 0 0 1 32.69 -41.13L45.23 -56.88A7 7 0 0 1 55.57 -57.55zM77.63 19.35A80 80 0 0 1 55.57 57.55A7 7 0 0 1 45.23 56.88L32.69 41.13A7 7 0 0 1 33.13 31.92A46 46 0 0 0 44.20 12.73A7 7 0 0 1 51.97 7.75L71.87 10.73A7 7 0 0 1 77.63 19.35zM22.06 76.90A80 80 0 0 1 -22.06 76.90A7 7 0 0 1 -26.64 67.61L-19.28 48.88A7 7 0 0 1 -11.08 44.65A46 46 0 0 0 11.08 44.65A7 7 0 0 1 19.28 48.88L26.64 67.61A7 7 0 0 1 22.06 76.90zM-55.57 57.55A80 80 0 0 1 -77.63 19.35A7 7 0 0 1 -71.87 10.73L-51.97 7.75A7 7 0 0 1 -44.20 12.73A46 46 0 0 0 -33.13 31.92A7 7 0 0 1 -32.69 41.13L-45.23 56.88A7 7 0 0 1 -55.57 57.55zM-77.63 -19.35A80 80 0 0 1 -55.57 -57.55A7 7 0 0 1 -45.23 -56.88L-32.69 -41.13A7 7 0 0 1 -33.13 -31.92A46 46 0 0 0 -44.20 -12.73A7 7 0 0 1 -51.97 -7.75L-71.87 -10.73A7 7 0 0 1 -77.63 -19.35z"/><path fill="#33190f" d="M13 0A13 13 0 1 1 -13 0A13 13 0 1 1 13 0z"/><path stroke="#33190f" stroke-width="8" stroke-linecap="round" d="M0 0L0.00 21.00M0 0L-18.19 -10.50M0 0L18.19 -10.50"/></g></svg>`;
/** The same sign for a small place: thicker stripes, and nothing so fine that it turns into dust. */
const SMALL_SIGN = `<svg class="sign" viewBox="0 0 1024 1024" aria-hidden="true"><defs><radialGradient id="rs" cx=".5" cy=".4" r=".8"><stop stop-color="#5a3022"/><stop offset="1" stop-color="#25150f"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#rs)"/><clipPath id="rm"><rect x="54" y="54" width="916" height="916" rx="176"/></clipPath><g clip-path="url(#rm)"><path d="M82.0 1100V428.0A346 346 0 0 1 774.0 428.0A110 110 0 0 0 884.0 538.0H1100" fill="none" stroke="#3f8f84" stroke-width="57" stroke-linecap="butt" stroke-linejoin="round"/><path d="M138.0 1100V428.0A290 290 0 0 1 718.0 428.0A166 166 0 0 0 884.0 594.0H1100" fill="none" stroke="#cf4d30" stroke-width="57" stroke-linecap="butt" stroke-linejoin="round"/><path d="M194.0 1100V428.0A234 234 0 0 1 662.0 428.0A222 222 0 0 0 884.0 650.0H1100" fill="none" stroke="#ee8a3b" stroke-width="57" stroke-linecap="butt" stroke-linejoin="round"/><path d="M250.0 1100V428.0A178 178 0 0 1 606.0 428.0A278 278 0 0 0 884.0 706.0H1100" fill="none" stroke="#f7c65d" stroke-width="57" stroke-linecap="butt" stroke-linejoin="round"/></g><circle cx="428.0" cy="428.0" r="141.0" fill="#fdefcb"/><circle cx="428.0" cy="428.0" r="47.940000000000005" fill="#33190f"/></svg>`;
export const mark = (small = false) => drawing(small ? SMALL_SIGN : SIGN);
const FULL={W:192,H:108,cx:96,cy:45,out:33.5,wide:5.9,turn:44.7,end:0},SMALL={W:106,H:92,cx:42,cy:42,out:33.7,wide:5.92,turn:44.9,end:11}
/** A real reel of 8 mm film, 100 from its middle to its edge: six rounded windows, and a hole with three notches. */
const REEL={windows:'M-22.06 -76.90A80 80 0 0 1 22.06 -76.90A7 7 0 0 1 26.64 -67.61L19.28 -48.88A7 7 0 0 1 11.08 -44.65A46 46 0 0 0 -11.08 -44.65A7 7 0 0 1 -19.28 -48.88L-26.64 -67.61A7 7 0 0 1 -22.06 -76.90zM55.57 -57.55A80 80 0 0 1 77.63 -19.35A7 7 0 0 1 71.87 -10.73L51.97 -7.75A7 7 0 0 1 44.20 -12.73A46 46 0 0 0 33.13 -31.92A7 7 0 0 1 32.69 -41.13L45.23 -56.88A7 7 0 0 1 55.57 -57.55zM77.63 19.35A80 80 0 0 1 55.57 57.55A7 7 0 0 1 45.23 56.88L32.69 41.13A7 7 0 0 1 33.13 31.92A46 46 0 0 0 44.20 12.73A7 7 0 0 1 51.97 7.75L71.87 10.73A7 7 0 0 1 77.63 19.35zM22.06 76.90A80 80 0 0 1 -22.06 76.90A7 7 0 0 1 -26.64 67.61L-19.28 48.88A7 7 0 0 1 -11.08 44.65A46 46 0 0 0 11.08 44.65A7 7 0 0 1 19.28 48.88L26.64 67.61A7 7 0 0 1 22.06 76.90zM-55.57 57.55A80 80 0 0 1 -77.63 19.35A7 7 0 0 1 -71.87 10.73L-51.97 7.75A7 7 0 0 1 -44.20 12.73A46 46 0 0 0 -33.13 31.92A7 7 0 0 1 -32.69 41.13L-45.23 56.88A7 7 0 0 1 -55.57 57.55zM-77.63 -19.35A80 80 0 0 1 -55.57 -57.55A7 7 0 0 1 -45.23 -56.88L-32.69 -41.13A7 7 0 0 1 -33.13 -31.92A46 46 0 0 0 -44.20 -12.73A7 7 0 0 1 -51.97 -7.75L-71.87 -10.73A7 7 0 0 1 -77.63 -19.35z',hub:'M13 0A13 13 0 1 1 -13 0A13 13 0 1 1 13 0z',notches:'M0 0L0.00 21.00M0 0L-18.19 -10.50M0 0L18.19 -10.50'}
const soft=x=>{x=Math.max(0,Math.min(1,x));return x*x*x*(x*(6*x-15)+10)}
/** One clock moves it all: every stripe chases the one before, and they pull the reel along. */
function loom(canvas,G,mode){const c=canvas.getContext('2d'),box=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);canvas.width=box.width*dpr;canvas.height=box.height*dpr
const z=G.end?canvas.width/G.W:Math.max(canvas.width/192,Math.min(canvas.height/108,canvas.width/82));if(!G.end)G={...G,W:canvas.width/z,H:canvas.height/z,cx:canvas.width/z/2,cy:canvas.height/z*.417}  // any window: the stripes stay whole, and the ground reaches every edge
const {cx,cy,out,wide,turn}=G,reel=(out-wide*3.5)*.866,full=!G.end,bottom=full?G.H+6:cy+out+G.end*1.1,right=full?G.W+6:cx+turn+G.end
const bands=BAND.map((color,i)=>{const q=out-i*wide,k=turn-q,up=bottom-cy,over=Math.PI*q,down=Math.PI*k/2,L=up+over+down+right-cx-turn;
// exactly the piece from a to h, drawn as true lines and circles: a dashed line leaves a small step where a curve becomes straight
const line=(a,h)=>{const part=(from,long)=>[Math.max(a-from,0),Math.min(h-from,long)];c.beginPath();let [m,n]=part(0,up);if(n>m){c.moveTo(cx-q,bottom-m);c.lineTo(cx-q,bottom-n)}[m,n]=part(up,over);if(n>m)c.arc(cx,cy,q,Math.PI+m/q,Math.PI+n/q);[m,n]=part(up+over,down);if(n>m)c.arc(cx+turn,cy,k,Math.PI-m/k,Math.PI-n/k,true);[m,n]=part(up+over+down,L);if(n>m){c.lineTo(cx+turn+m,cy+k);c.lineTo(Math.min(cx+turn+n,right),cy+k)}c.stroke()}
return {color,line,L}})
const ground=c.createRadialGradient(cx,cy,0,cx,cy,G.W*.62);ground.addColorStop(0,'#5a3022');ground.addColorStop(1,'#25150f')
const floor=document.createElement('canvas');if(full){floor.width=canvas.width/8;floor.height=canvas.height/8;const f=floor.getContext('2d');f.setTransform(z/8,0,0,z/8,0,0);f.fillStyle=ground;f.fillRect(0,0,G.W,G.H)}
const shape=Object.fromEntries(Object.entries(REEL).map(([name,d])=>[name,new Path2D(d)]))
const P=2.9,D=.6,HOLD=.6,t0=performance.now();let over=0,live=true,done=()=>{}
const frame=now=>{if(!live||!canvas.isConnected)return;const t=(now-t0)/1000,gone=over?(now-over)/1000:-1,x=full?soft((gone-.12)/1.25):0,S=Math.exp(Math.log(125)*x)
c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);if(full)c.drawImage(floor,0,0,canvas.width,canvas.height);c.setTransform(z,0,0,z,0,0)
c.translate(cx,cy);c.scale(S,S);c.translate(-cx,-cy);c.lineWidth=wide*1.03;c.lineCap=c.lineJoin='round'
bands.forEach((b,i)=>{const seg=(h,a)=>{if(over)a=Math.max(a,b.L*soft((gone-i*.045)/.7));if(h-a<.05)return;c.strokeStyle=b.color;b.line(a,h)}
if(mode==='brand')seg(b.L*soft((t-i*.1)/1.35),0)
else{const u=t/P-i*.038;for(let k=Math.max(0,Math.floor(u)-1);k<=Math.floor(u);k++){if(over&&k*P>(over-t0)/1000)continue;seg(b.L*soft((u-k)/D),b.L*soft((u-k-HOLD)/D))}}})
const turnOf=mode==='brand'?soft(t/2.4)*1.25+t*.05:t/P-.1*Math.sin(t/P*Math.PI*2),pop=mode==='brand'?soft(t/.9):soft(t/.6),R=reel*pop
const inReel=draw=>{c.save();c.translate(cx,cy);c.rotate(turnOf*Math.PI*2);c.scale(Math.max(R,.001)/100,Math.max(R,.001)/100);c.lineJoin=c.lineCap='round';draw();c.restore()},hole=()=>{c.fill(shape.hub);c.lineWidth=8;c.stroke(shape.notches)}
inReel(()=>{c.fillStyle='#fdefcb';c.beginPath();c.arc(0,0,100,0,7);c.fill();c.fillStyle=c.strokeStyle='#33190f';c.fill(shape.windows);hole()})
if(full&&x>0){c.globalAlpha=Math.min(1,x*8);c.globalCompositeOperation='destination-out';inReel(hole);c.globalCompositeOperation='source-over';c.globalAlpha=1}  // the film is behind the hole of the reel
if(x>=1){live=false;return done()}requestAnimationFrame(frame)}
requestAnimationFrame(frame)
return {end:f=>{if(over)return;done=f;over=performance.now()}}}

const WAIT = ['Threading the film', 'Warming up the sofa', 'Hiding the good snacks', 'Asking the neighbours to hush', 'Almost. Do not blink'], STUCK = ['Hold my popcorn', 'The film needs a breath', 'Do not touch the remote'];
const LEAST = 1700;  // long enough to see the stripes swing around once
let turn = Math.floor(Math.random() * WAIT.length);

/** The stripes over a film that opens. `seen` comes true when they had their moment; `end` opens them onto the film. */
export function curtain(box) {
  const words = make('p', '', make('span', '', WAIT[turn++ % WAIT.length])), canvas = make('canvas'), shade = make('div', 'curtain', canvas, words);
  box.append(shade);
  let over = false, skip = () => {};
  const film = calm() ? null : loom(canvas, FULL, 'load');
  const talk = setInterval(() => {
    const old = words.lastChild;
    old.className = 'out';
    setTimeout(() => old.remove(), 600);
    words.append(make('span', '', WAIT[turn++ % WAIT.length]));
  }, 2600);
  const seen = new Promise(done => {
    skip = done;
    setTimeout(done, film ? LEAST : 300);
  });
  const end = () => {
    if (over) return;
    over = true;
    clearInterval(talk);
    skip();
    shade.classList.add('open');
    if (film) film.end(() => shade.remove());
    setTimeout(() => shade.remove(), film ? 2500 : 300);  // also when this page rests in the background and nothing is drawn
  };
  return {seen, end};
}

/** A film that has to stop for a moment: the small stripes, after a short while, instead of a bare circle. */
export function whileStuck(box) {
  let wait = null, soon = 0;
  const look = () => {
    const stuck = box.classList.contains('waiting') && !box.querySelector('.curtain, .player-ask');
    if (stuck && !wait && !soon) {
      soon = setTimeout(() => {
        soon = 0;
        if (!box.isConnected || !box.classList.contains('waiting') || box.querySelector('.curtain')) return;
        const canvas = make('canvas');
        wait = make('div', 'stuck', canvas, make('p', '', STUCK[turn++ % STUCK.length]));
        box.append(wait);
        if (!calm()) loom(canvas, SMALL, 'load');
      }, 500);
    } else if (!stuck) {
      clearTimeout(soon);
      soon = 0;
      const old = wait;
      wait = null;
      old?.classList.add('bye');
      setTimeout(() => old?.remove(), 500);
    }
  };
  new MutationObserver(look).observe(box, {attributes: true, attributeFilter: ['class']});
}
