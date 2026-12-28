// A page with nothing on it yet is one large hologram: lines of foil over the whole page, with a
// scene in them that moves and answers the mouse. The screen draws everything itself, thirty times
// a second and only while somebody looks. The Apple TV has the same scenes: tv/drawings.py takes
// them from here.
const HEAD = `precision highp float;
uniform vec2 size, mouse, words; uniform float t, born, fade, night, call, near;
  uniform sampler2D signs; uniform vec3 foil[6];
const float PI = 3.14159265;
float high;
float hash(float n){return fract(sin(n*127.1)*43758.5453);}
float hash2(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
float inside(float d){return smoothstep(1.6,-1.6,d);}
float rim(float d){return exp(-d*d/16.);}
float sign_(vec2 p,float n){if(abs(p.x)>.5||abs(p.y)>.5)return 0.;
  return texture2D(signs,vec2((n+.5+p.x*.96)/16.,.5+p.y*.96)).r;}
vec3 col(float x){x=fract(x)*6.;float f=fract(x);f=f*f*(3.-2.*f);int i=int(floor(x));vec3 a,b;
  for(int k=0;k<6;k++){if(k==i)a=foil[k];if(k==i+1||(i==5&&k==0))b=foil[k];}return mix(a,b,f);}
`;
// Every scene gives the light in x and the relief in y. All places are those of a screen of 1920
// wide.
const SCENES = {
  // the film is about to begin, and one seat is waiting for you
  home: `
vec2 scene(vec2 s){vec2 c=vec2(1445.,high*.385),q=s-c;float d=box(q,vec2(368.,220.),20.),flick=.93
  +.07*sin(t*7.)*sin(t*3.1);
float e=.34*exp(-max(d,0.)/190.)*(.8+.2*sin(atan(q.y,q.x)*22.+t*.5))*flick,h=0.;
float on=inside(d),a=fract(atan(q.x,-q.y)/(2.*PI)+1.),sweep=fract(t*.8),r=length(q);
float turn_=smoothstep(0.,.3,sweep),pic=mix(mix(.86,.5,turn_),.86,step(a,sweep))+.25
  *exp(-abs(a-sweep)*90.)*smoothstep(0.,.05,sweep)*smoothstep(1.,.95,sweep);
pic*=1.-.75*rim(r-178.)-.75*rim(r-158.)-.5*rim(q.x)-.5*rim(q.y);
float count=floor(t*.8);pic*=1.-.92*mix(sign_(q/250.,mod(count+4.,5.)),sign_(q/250.,mod(count,5.)),
  smoothstep(0.,.2,sweep));
e=mix(e,pic*flick*(1.+.3*call),on);h=on*.4*(1.-r/450.)+rim(d)*.6;e+=rim(d)*.4;
for(int i=0;i<3;i++){float n=float(i),w=176.+n*34.,y=high-196.+n*78.,x=s.x+w*.5*mod(n,2.)+n*37.,
  id=floor(x/w),mid=(id+.5)*w-w*.5*mod(n,2.)-n*37.;
 float lit=exp(-abs(mid-1445.)/620.),yours=(1.-smoothstep(w*.42,w*.6,abs(mouse.x-mid)))
   *(1.-smoothstep(60.,110.,abs(mouse.y-y-44.)))*near;
 if(i==1&&abs(mid-1445.)<w*.5)yours=max(yours,.62+.38*sin(t*2.)+call);
 vec2 p=vec2(s.x-mid,s.y-y-110.-3.*sin(t*.9+id*1.7+n)+16.*yours);
   float b=box(p,vec2(w*.43,118.),46.),f=inside(b);
 e=mix(e,.07+.05*sin(p.x*.32)*f+.5*yours,f)+rim(b)*(.12+.62*lit)*smoothstep(40.,-110.,p.y);
   h=mix(h,-.3+.5*yours+(1.-abs(p.x)/w)*.6,f);}
return vec2(e,h);}`,
  // it pops all over the page, and jumps out of your way
  movie: `
float corn(vec2 p,float n){float m=0.;for(int k=0;k<4;k++){float a=float(k)*1.57+n,r=k==3?0.:.44;
  vec2 q=p-vec2(cos(a*1.33),sin(a*1.33))*r;m=max(m,sqrt(max(0.,.36-dot(q,q)))*1.66);}return m;}
vec2 scene(vec2 s){float e=0.,h=0.,top=high-350.;vec2 c=vec2(1400.,top);
e+=.2*exp(-length((s-c)*vec2(1.,.8))/330.);
for(int i=0;i<12;i++){float n=float(i),r=n/12.,T=7.2,f=fract(t/T+r),k0=floor(t/T+r)*12.-n,
  x=mix(-1240.,430.,fract(k0*.618+.2));
  // one after the other, and the next one always flies somewhere else, so they do not stick
  // together
 vec2 p=vec2(1400.+(r-.5)*230.+x*f,top+20.-(430.+140.*fract(k0*.414+.5))*4.*f*(1.-f)+620.*f*f);
 vec2 away=p-mouse;p+=normalize(away+.01)*150.*exp(-dot(away,away)/26000.)*near;
 float z=30.+28.*hash(n+31.),m=corn(turn(f*7.*(r-.4)+n)*(s-p)/z,n)*smoothstep(0.,.06,f)
   *smoothstep(1.,.9,f);
 if(m>0.){e=mix(e,.2+.62*m*m,min(1.,m*5.));h=mix(h,m*1.4-.3,min(1.,m*5.));}}
for(int i=0;i<13;i++){float n=float(i),x=(n-6.)*35.;vec2 p=vec2(1400.+x,top-16.*hash(n)-26.*(1.-x
  *x/52000.)-9.*abs(sin(t*(2.+hash(n)*2.)+n))*(1.+call));
  float m=corn((s-p)/(44.+14.*hash(n+2.)),n*1.7);if(m>0.){e=mix(e,.22+.6*m*m,min(1.,m*5.));
  h=mix(h,m*1.3-.3,min(1.,m*5.));}}
vec2 q=s-c;float k=clamp(q.y/360.,0.,1.),w=mix(236.,170.,k),d=max(abs(q.x)-w,-q.y),f=inside(d),
  u=q.x/w;
float strip=smoothstep(-.12,.12,sin(u*PI*4.5+PI*.5)),round=sqrt(max(0.,1.-u*u));
e=mix(e,(.1+.56*strip)*(.45+.55*round),f)+rim(d)*.3*step(-6.,q.y);h=mix(h,round*1.2-.4,f);
return vec2(e,h);}`,
  // a wall of sets. The ones you pass switch on
  tv: `
vec2 scene(vec2 s){vec2 cell=vec2(330.,282.);float row=floor((s.y-100.)/cell.y);
  vec2 g=vec2(s.x+165.*mod(row,2.)+14.*sin(t*.16+row*2.),s.y-100.),id=floor(g/cell),q=g-(id+.5)
  *cell-vec2(0.,26.);
vec2 mid=(id+.5)*cell-vec2(165.*mod(row,2.),-126.);float n=hash2(id+4.),nearby=near
  *exp(-dot(mid-mouse,mid-mouse)/52000.);
float on=clamp(smoothstep(.15,.5,sin(t*.42+n*31.))+nearby*1.6+call,0.,1.);
  q=turn(.05*sin(t*3.5+n*9.)*nearby)*q;
vec2 rim_=abs(g/cell-id-.5)*2.;float soft=smoothstep(1.,.74,rim_.x)*smoothstep(1.,.74,rim_.y);
float d=box(q,vec2(132.,86.),28.),e=(.05*exp(-max(d,0.)/60.)+on*.18*exp(-max(d,0.)/46.))*soft,
  f=inside(d),h=f*.3;
float ant=min(seg(q,vec2(-8.,-86.),vec2(-54.-8.*sin(t*2.+n*6.),-132.)),seg(q,vec2(8.,-86.),vec2(62.,
  -126.-6.*sin(t*1.7+n*8.))));e+=(.34+.3*on)*inside(ant-3.)+.05*exp(-ant/9.);
e+=.26*inside(min(seg(q,vec2(-72.,86.),vec2(-84.,104.)),seg(q,vec2(72.,86.),vec2(84.,104.)))-4.);
e=mix(e,.17+.05*sin(q.y*.7),f)+rim(d)*.32;vec2 v=q+vec2(24.,0.);
  float b=box(v,vec2(88.,66.),30.),g2=inside(b);
float kind=floor(hash2(id+9.)*4.),pic;
if(kind<.5)pic=.15+.8*hash2(floor(v/3.5)+floor(t*7.));
else if(kind<1.5)pic=.22+.72*fract(floor((v.x+88.)/25.)*.39)+.12*sin(v.y*.1-t*5.);
else if(kind<2.5){float r=length(v);pic=.3+.5*smoothstep(-.2,.2,sin(r*.2-t*3.));}
else{vec2 e1=vec2(abs(v.x)-34.,v.y+10.);vec2 to=normalize(mouse-mid+.01)*11.*max(near,.0)+vec2(6.
  *sin(t*.6+n*7.),0.)*(1.-near);float eye=length(e1),lid=step(abs(e1.y),25.*(1.-pow(abs(sin(t*.45+n
  *5.)),60.)));vec2 pq=vec2(v.x-sign(v.x)*34.,v.y+10.)-to;
  pic=.26+.62*inside(eye-24.)*lid-.7*inside(length(pq)-10.)*lid+.5*inside(abs(length(v-vec2(0.,
  14.))-24.)-3.)*step(20.,v.y);}
float roll=fract(t*.23+n);pic*=.9+.3*exp(-pow((v.y+66.)/132.-roll,2.)*90.);
  pic*=1.-.5*dot(v/110.,v/110.);
e=mix(e,mix(.05,pic,on),g2);h=mix(h,.9*(1.-dot(v/100.,v/100.)),g2);
e=mix(e,.5+.3*on,inside(min(length(q-vec2(98.,-38.)),length(q-vec2(98.,2.)))-12.));
  e+=.35*inside(box(q-vec2(98.,42.),vec2(15.,14.),2.))*step(0.,sin(q.y*.9));
return vec2(e*.92,h)*step(0.,row);}`,
  // the light looks for somebody. Your mouse steers it
  live: `
vec2 scene(vec2 s){float sea=high-215.;vec2 L=vec2(1440.,high*.27),q=s-L;float e=0.,h=0.;
float auto_=PI+.62*sin(t*.33)-.1,aim=atan(mouse.y-L.y,mouse.x-L.x),da=mod(aim-auto_+PI,2.*PI)-PI,
  A=auto_+da*near;A+=call*.0;
float a=atan(q.y,q.x),r=length(q),d1=mod(a-A+PI,2.*PI)-PI,d2=mod(a-A,2.*PI)-PI;
float beam=exp(-d1*d1/.0105)*(1.+.5*call)+.55*exp(-d2*d2/.014);
  beam*=(.95/(1.+r/1500.))*(.86+.14*sin(r*.02-t*3.+a*30.));
vec2 g=floor(s/64.),o=vec2(hash2(g),hash2(g+7.))*44.+10.;
  float star=step(.62,hash2(g+3.))*exp(-dot(s-g*64.-o,s-g*64.-o)/5.)*(.35+.65*pow(.5+.5*sin(t*1.3
  +hash2(g)*40.),3.));
float air=step(s.y,sea);e=air*(beam*.8+star*(.7+beam*2.)+.22*exp(-r/120.));h=beam*.7;
if(s.y>sea){float k=(s.y-sea)/215.,wave=sin(s.y*mix(.42,.13,k)+sin(s.x*.0062+t*.7)*2.1+sin(s.x
  *.0021-t*.4)*3.);
 float glint=exp(-abs(s.x-L.x-14.*sin(s.y*.2+t*2.))/(40.+130.*k));
   vec2 hit=L+vec2(cos(A),sin(A))*1000.;float path=exp(-pow((s.x-mix(L.x,hit.x,.35+.65*k))/(170.
   +160.*k),2.));
 e=.09+(.2+.5*glint+.32*path)*pow(.5+.5*wave,3.);h=wave*.8;}
vec2 b=s-vec2(560.+40.*sin(t*.12),sea+34.+6.*sin(t*.9));b=turn(.07*sin(t*.8))*b;
float hull=max(box(b,vec2(74.,17.),4.),b.x*.35+b.y*.5-30.),sail=max(max(b.x-(b.y+150.)*.42,-b.x+4.),
  b.y+26.),jib=max(max(-b.x-(b.y+128.)*.34,b.x+4.),b.y+26.);
e=mix(e,.62,inside(hull));e=mix(e,.5+.12*sin(b.y*.2),inside(min(sail,jib))*step(-150.,b.y));
  e+=.8*exp(-length(b-vec2(0.,-162.))/9.)*(.5+.5*sin(t*4.));
float k=clamp((s.y-L.y-34.)/(sea-L.y),0.,1.2),w=mix(38.,76.,k),tower=max(abs(q.x)-w,max(L.y+34.-s.y,
  s.y-sea-30.)),f=inside(tower),u=q.x/w;
e=mix(e,(.12+.56*step(.5,fract(k*3.2)))*(.4+.6*sqrt(max(0.,1.-u*u))),f)+rim(tower)*.22;
  h=mix(h,1.-u*u,f);
float room=box(q,vec2(30.,30.),4.),dome=max(length(q-vec2(0.,-28.))-40.,q.y+28.),rail=box(q-vec2(0.,
  34.),vec2(54.,5.),2.);
e=mix(e,1.05,inside(room));e=mix(e,.42,inside(min(dome,rail)));
float rock=length((s-vec2(1440.,sea+56.))*vec2(.42,1.))-74.-7.*sin(s.x*.07);
  e=mix(e,.16+.1*sin(s.x*.05+s.y*.11),inside(rock));
return vec2(e,h);}`,
  // it turns already. Somebody only has to put the needle down
  music: `
vec2 scene(vec2 s){vec2 c=vec2(1370.,high*.68);vec2 q=s-c;
  float r=length(q),a=atan(q.y,q.x),R=610.,down=call,spin=t*.9+mouse.x*.0022*near;
float ring=.5+.5*sin(r*.052-t*1.7);float e=(.05+.17*pow(ring,4.)*(1.+down))*exp(-(r-R)/900.),h=ring
  *.7;
float d=r-R,f=inside(d);float groove=.5+.5*sin(r*.62+1.4*sin(a*3.+spin*3.)*(.3+down)),
  gap=smoothstep(.0,.05,abs(fract(r/98.)-.5));
float light=pow(abs(cos(a-.75+.1*sin(t*.5))),26.)+.55*pow(abs(cos(a+.62-.08*sin(t*.4))),44.);
float disc=(.09+.12*groove+light*(.42+.25*groove))*mix(.5,1.,gap);e=mix(e,disc,f)+rim(d)*.4;
  h=mix(h,groove*.7-.2+light*.5,f);
float lab=inside(r-196.);vec2 z=turn(-spin)*q;float strip=floor((z.y+196.)/98.);
  e=mix(e,.32+.17*mod(strip,2.)+.12*strip*.5,lab)+rim(r-196.)*.35;h=mix(h,.5-strip*.3,lab);
e=mix(e,.86,inside(abs(length(z-vec2(0.,0.))-46.)-3.)*lab);e=mix(e,.02,inside(r-13.));
vec2 P=vec2(1800.,high*.22);float A=2.02+.05*sin(t*.7)*(1.-down)+.07*down,l=690.;
  vec2 hd=P+vec2(cos(A),sin(A))*l,to=normalize(hd-P);
float sh=seg(s-vec2(16.,22.)*(1.-.7*down),P,hd)-9.;e*=1.-.55*inside(sh);
float arm=seg(s,P,hd)-7.;e=mix(e,.8,inside(arm));vec2 w=s-hd;
  w=vec2(dot(w,to),dot(w,vec2(-to.y,to.x)));float head=box(w,vec2(46.,20.),7.);
  e=mix(e,.92,inside(head));h=mix(h,1.,inside(min(arm,head)));
float piv=length(s-P);e=mix(e,.36+.3*step(.5,fract(piv/22.)),inside(piv-58.));
  e+=(.25+.75*(.5+.5*sin(t*3.)))*exp(-length(w-vec2(40.,0.))/20.);
return vec2(e,h);}`,
  // she has read everything, and now she looks at you
  books: `
vec2 scene(vec2 s){float cy=high*.545;if(words.x>1130.)cy=max(cy,words.y+256.);
  float foot=high-230.;vec2 c=vec2(1420.,foot+(cy-foot)*.86),q=(s-c)/.86;float e=0.,h=0.;
vec2 M=s-vec2(1700.,high*.24);float mr=length(M);e=.7*inside(mr-104.)*(.8+.2*sin(M.x*.05)*sin(M.y
  *.04))+.2*exp(-max(mr-104.,0.)/90.)*(.7+.3*sin(mr*.16-t));
vec2 g=floor(s/84.),o=vec2(hash2(g),hash2(g+7.))*60.+12.;
  e+=step(.66,hash2(g+3.))*exp(-dot(s-g*84.-o,s-g*84.-o)/5.)*(.2+.6*pow(.5+.5*sin(t*1.1+hash2(g)
  *40.),3.));
q.x+=5.*sin(t*.5);float breathe=1.+.012*sin(t*1.4);
float body=(length(q/vec2(286.*breathe,372.))-1.)*286.,up=q.y+430.,ears=max(abs(abs(q.x)-235.+up
  *.37)-up*.33,q.y+200.);
float mixed=clamp(.5+.5*(ears-body)/44.,0.,1.);body=mix(ears,body,mixed)-44.*mixed*(1.-mixed);
  float f=inside(body);vec2 k=q/vec2(44.,34.);k.x+=.5*mod(floor(k.y),2.);
  vec2 kk=fract(k)-vec2(.5,.1);float plume=smoothstep(.56,.42,length(kk*vec2(1.,.62)));
e=mix(e,.1+.2*plume*smoothstep(-40.,120.,q.y)+.08*sin(q.y*.13+sin(q.x*.03)*2.),f)+rim(body)*.42;
  h=mix(h,plume*.5+.2,f);
vec2 look=clamp((mouse-c-vec2(0.,-120.))/vec2(700.,420.),-1.,1.)*near+vec2(.75*sin(t*.31),.45*sin(t
  *.23))*(1.-near);
float wink=pow(abs(sin(t*.37)),90.),lid=1.-wink;
for(int i=0;i<2;i++){float g1=i==0?-1.:1.;vec2 p=q-vec2(118.*g1,-128.);
  float r=length(p),eye=inside(r-108.),ray=.5+.5*sin(atan(p.y,p.x)*26.);
 e=mix(e,.34+.24*ray*smoothstep(60.,104.,r),eye)+rim(r-108.)*.3;h=mix(h,.8-r/130.,eye);
 float open=inside(abs(p.y)-74.*lid-1.);float ball=inside(r-74.)*open;e=mix(e,.95,ball);
   vec2 u=p-look*vec2(30.,24.);float ur=length(u),pu=38.+6.*sin(t*.8)+10.*call;
   e=mix(e,.05,inside(ur-pu)*open);e=mix(e,1.,inside(length(u-vec2(13.,-15.))-10.)*open);
   e+=.5*exp(-abs(p.y)/3.)*step(r,74.)*wink;}
float beak=max(abs(q.x)*1.5+q.y+52.-46.,-(q.y+112.));e=mix(e,.72,inside(beak));
vec2 b=s-vec2(1420.+5.*sin(t*.5),high-150.+4.*sin(t*1.1));
  float side=abs(b.x)/330.,yb=b.y+34.*sin(side*PI)*(1.-side*.4)-side*20.,page=max(abs(b.x)-330.,
  abs(yb)-96.),pg=inside(page);
float text=step(.42,fract(yb/19.))*step(.08,side)*step(side,.9)*step(hash2(vec2(floor(b.x/26.),
  floor(yb/19.))),.82);e=mix(e,.74-.26*text-.3*exp(-abs(b.x)/22.),pg)+rim(page)*.4;
  h=mix(h,sin(side*PI)*.9,pg);
// the letters rise from the two corners of the book, one behind the other: on the right to the
// moon, on the left into the night. They never touch each other, the owl or the words
for(int i=0;i<8;i++){float n=float(i),g2=i<4?1.:-1.,k0=mod(n,4.),run=t/22.+k0/4.+(i<4?0.:.125),
  f1=fract(run),bend=f1*f1;
 vec2 p=g2>0.?vec2(1756.+34.*bend+9.*sin(f1*7.+t*.3),mix(high-268.,high*.24+168.,
   f1)):vec2(1086.-250.*bend+9.*sin(f1*7.+t*.27),mix(high-268.,max(high*.24+168.,words.y+130.),f1));
 vec2 w=p-mouse;p+=normalize(w+.01)*26.*exp(-dot(w,w)/22000.)*near;float z=54.+18.*f1;
 float m=sign_(turn(sin(t*.4+n*2.)*.2)*(s-p)/z,(i<4?5.+mod(floor(run)*4.-k0,6.):11.+mod((floor(run)
   *4.-k0)*2.,5.)))*smoothstep(0.,.14,f1)*smoothstep(1.,.80,f1);e=mix(e,.86,m);h=mix(h,.8,m);}
return vec2(e,h);}`,
  // the ball is on, the floor is empty
  playlist: `
vec2 scene(vec2 s){float R=226.;vec2 c=vec2(1400.,high*.36+8.*sin(t*.4)),q=s-c;
  float r=length(q),e=0.,h=0.,floor_=high-250.,beat=pow(.5+.5*sin(t*2.2),4.);
float a=atan(q.y,q.x),lr=log(max(r,1.)/60.);vec2 u=vec2(a*22./(2.*PI)+t*.42,lr*4.2-.3*sin(t*.2)),
  id=floor(u);id.x=mod(id.x,22.);vec2 v=fract(u)-.5;v.x+=.18*sin(id.y*2.3);
float spot=exp(-dot(v*vec2(1.2,1.),v*vec2(1.2,1.))*17.)*(.35+.65*pow(.5+.5*sin(t*.9+hash2(id)*30.),
  2.));e=spot*.72*(.8+.4*call+.3*beat)+.16*exp(-max(r-R,0.)/150.);h=spot;
if(s.y>floor_){float z=170./(s.y-floor_+26.);vec2 p=vec2((s.x-1400.)*z/150.,z*3.2+.0*t),
  pid=floor(p),pf=fract(p);float tile=smoothstep(0.,.05,pf.x)*smoothstep(1.,.95,pf.x)*smoothstep(0.,
  .07,pf.y)*smoothstep(1.,.93,pf.y);
 float now_=t*.7,lit=mix(step(.52,hash2(pid+floor(now_)*3.7)),step(.52,hash2(pid+floor(now_+1.)
   *3.7)),smoothstep(.35,1.,fract(now_))),foot=near*exp(-pow((s.x-mouse.x)/120.,
   2.)-pow((s.y-mouse.y)/60.,2.));e=mix(e,(.08+.5*lit*(.7+.5*beat)+.7*foot+.2*call)*tile,.82);
   h=lit*tile;}
e+=.45*inside(abs(s.x-c.x)-2.5)*step(s.y,c.y-R);
if(r<R+2.){vec2 n=q/R;float z=sqrt(max(0.,1.-dot(n,n))),lat=asin(clamp(n.y,-1.,1.)),lon=atan(n.x,z)
  +t*.35+mouse.x*.0012*near,rows=13.;float row=floor((lat/PI+.5)*rows),per=max(3.,floor(26.*cos((row
  +.5)/rows*PI-PI*.5)));vec2 g=vec2(lon/(2.*PI)*per,(lat/PI+.5)*rows),gi=vec2(mod(floor(g.x),per),
  row),gf=fract(g);
 float tile=smoothstep(0.,.1,gf.x)*smoothstep(1.,.9,gf.x)*smoothstep(0.,.1,gf.y)*smoothstep(1.,.9,
   gf.y),shine=pow(.5+.5*sin(t*1.7+hash2(gi)*50.),5.);
 e=mix(e,(.14+.34*max(0.,dot(vec3(n,z),normalize(vec3(-.5,-.6,.7))))+.62*shine)*mix(.35,1.,tile),
   inside(r-R));h=mix(h,z*1.5+shine*.6-.6,inside(r-R));}
return vec2(e,h);}`,
};
const TAIL = `
void main(){vec2 px=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  float k=max(size.x/1920.,size.y/1300.);vec2 s=px/k;s.x+=1920.-size.x/k;high=size.y/k;
vec2 to=s-mouse;float far=length(to),wave=sin(far*.045-t*4.2)*exp(-far/170.)*near;
vec2 got=scene(s+to/max(far,1.)*wave*4.);float e=clamp(got.x,0.,1.15),h=clamp(got.y,-1.,1.5);
float silk=sin(s.x*.0034+t*.31+sin(s.y*.0052-t*.23)*1.7)*.5+sin((s.x+s.y)*.0021-t*.19)*.5;
float gap=max(4.6,3.2/k),p=(s.y+h*7.+silk*9.+wave*5.)/gap,d=(p-floor(p+.5))*2.,line=exp(-d*d*3.2);
vec3 c=col(s.x/1150.+s.y/1300.+h*.13+silk*.14+t*.022+wave*.08+(mouse.x-960.)*near/5200.);
float band=(s.x+s.y*.55-mod(t*210.,3900.)+500.)/170.,shine=exp(-band*band);
float ground=.075+.06*silk*silk+.05*wave+.10*shine;
float much=ground+e*mix(.60,.66,night)*(1.+.28*shine);
float quiet=(1.-smoothstep(words.x-40.,words.x+300.,s.x))*(1.-smoothstep(words.y-30.,words.y+170.,
  s.y));much*=1.-.84*quiet;much*=mix(.42,1.,smoothstep(70.,190.,s.y));
much*=(.74+.32*line)*fade*born;much=clamp(much,0.,.82);
if(night<.5)c=mix(c,c*.74,smoothstep(.2,.9,e));
float g=hash2(gl_FragCoord.xy)-.5;much=max(0.,much+g*.006);gl_FragColor=vec4(c*much,much);}`;
const FOIL = {
  day:
    [[42, 140, 128], [140, 142, 84], [214, 146, 48], [214, 104, 54], [188, 78, 72], [126, 88, 124]],
  night: [
    [74, 190, 174], [172, 206, 164], [252, 208, 128], [252, 156, 88], [232, 112, 92],
    [158, 126, 156]
  ]
};
const SIGNS = [...'54321', ...'aBcdEghkMRs'];

const known = {}, still = matchMedia('(prefers-reduced-motion:reduce)');
let gl, canvas, quiet, now = null, next = null, text = null, words = [900, 460], running = false,
                       born = 0, fade = 1, clock = 0, last = 0, mouse = [960, 540],
                       aim = [960, 540, -1e9], near = 0, call = 0, called = 0;

function program(name) {
  if (known[name]) return known[name];
  const made = gl.createProgram(), at = {};
  for (const [type, code] of [
         [gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'],
         [gl.FRAGMENT_SHADER, HEAD + SCENES[name] + TAIL]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.bindAttribLocation(made, 0, 'a');
  gl.linkProgram(made);
  for (const each of
         ['size', 'mouse', 'words', 't', 'born', 'fade', 'night', 'call', 'near', 'signs', 'foil'])
    at[each] = gl.getUniformLocation(made, each);
  return (known[name] = {made, at});
}

/**
 * From a place in the window to one on a screen of 1920 wide. The scene stays on the right when
 * the window is narrow.
 */
function placed(x, y) {
  const k = Math.max(innerWidth / 1920, innerHeight / 1300);
  return [x / k + 1920 - innerWidth / k, y / k];
}

function paint(time) {
  if (!now && !next) {  // nothing to show, so nothing to do
    running = false;
    return gl.clear(gl.COLOR_BUFFER_BIT);
  }
  requestAnimationFrame(paint);
  if (time - last < 30 || document.hidden || quiet()) return;
  const step = Math.min(.05, (time - last) / 1000), soft = seconds => 1 - Math.exp(-step / seconds);
  last = time;
  if (next !== now) {
    fade = now ? Math.max(0, fade - step / .2) : 0;
    if (!fade) [now, born, fade] = [next, still.matches ? 1 : 0, 1];
  } else
    born = Math.min(1, born + step / .6);
  // calm, and only a little livelier when somebody comes near the button
  if (!still.matches) clock += step * (.6 + .15 * call);
  near += ((time - aim[2] < 5000 ? 1 : 0) - near) * soft(1.1);
  mouse = mouse.map((each, i) => each + (aim[i] - each) * soft(.5));
  call += (called - call) * soft(called ? .7 : 1.2);
  if (text?.isConnected)
    words = placed(text.getBoundingClientRect().right, text.getBoundingClientRect().bottom);
  const sharp = Math.min(1.5, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * sharp),
        h = Math.round(canvas.clientHeight * sharp);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, {width: w, height: h});
  gl.viewport(0, 0, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (!now) return;
  const {made, at} = program(now), night = document.documentElement.classList.contains('night');
  gl.useProgram(made);
  gl.uniform2f(at.size, w, h);
  gl.uniform2f(at.mouse, ...mouse);
  gl.uniform2f(at.words, ...words);
  gl.uniform3fv(at.foil, FOIL[night ? 'night' : 'day'].flat().map(each => each / 255));
  for (const [name, value] of Object.entries({
         t: clock,
         born: born * born * (3 - 2 * born),
         fade: fade * fade,
         night: night ? 1 : 0,
         call,
         near
       }))
    gl.uniform1f(at[name], value);
  gl.uniform1i(at.signs, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/**
 * This empty page comes alive, or none does. `words` is the element with the words: behind it
 * stays quiet.
 */
export function awake(name, element) {
  next = gl && SCENES[name] ? name : null;
  text = element || text;
  called = 0;
  if (next && !running) running = true, requestAnimationFrame(paint);
}

/** Somebody is about to press the button, and the whole scene notices. */
export const beckon = on => (called = on ? 1 : 0);

function setUp() {
  for (const name of Object.keys(known)) delete known[name];
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const sheet = Object.assign(document.createElement('canvas'), {width: 2048, height: 128}),
        pen = sheet.getContext('2d');
  Object.assign(pen, {
    font: '800 116px -apple-system, system-ui, sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    fillStyle: '#fff'
  });
  SIGNS.forEach((each, i) => pen.fillText(each, i * 128 + 64, 68));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  for (const [name, value] of [
         [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
         [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]])
    gl.texParameteri(gl.TEXTURE_2D, name, value);
}

/** `rest` says when nobody looks: a film runs, or the wheel turns. */
export function startAlive(element, rest) {
  canvas = element;
  quiet = rest;
  gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false});
  if (!gl) return;
  setUp();
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', setUp);
  for (const kind of ['pointermove', 'pointerdown'])
    addEventListener(
      kind, event => (aim = [...placed(event.clientX, event.clientY), performance.now()]),
      {passive: true}
    );
}
