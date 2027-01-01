import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cancelScroll,glideOffset,moveScroll,scrollDestination} from '../src/scroll-motion';

function clock(hz:number,integer=false,reduced=false) {
  let now=performance.now(),id=0;
  const frames=new Map<number,FrameRequestCallback>();
  Object.assign(globalThis,{
    requestAnimationFrame:(fn:FrameRequestCallback)=>{frames.set(++id,fn);return id;},
    cancelAnimationFrame:(n:number)=>frames.delete(n),
    matchMedia:()=>({matches:reduced}),
  });
  const pane={isConnected:true,scrollLeft:0,scrollTop:0,scrollWidth:4000,scrollHeight:20000,clientWidth:800,clientHeight:800,
    scrollTo({left,top}:{left:number;top:number}){this.scrollLeft=integer?Math.round(left):left;this.scrollTop=integer?Math.round(top):top;},
  };
  return {pane:pane as unknown as HTMLElement,frames,get time(){return now;},
    step(ms=1000/hz){now+=ms;const batch=[...frames.values()];frames.clear();batch.forEach(fn=>fn(now));},
  };
}

test('scroll follows elapsed time at 60/120/144 Hz and terminates even with integer offsets',()=>{
  for(const hz of [60,120,144]) {
    const c=clock(hz,true);moveScroll(c.pane,1500,2000);
    for(let i=0;i<Math.ceil(hz*.12);i++)c.step();
    assert.ok(c.pane.scrollTop>1900 && c.pane.scrollTop<2000);
    for(let i=0;i<hz;i++)c.step();
    assert.equal(c.pane.scrollTop,2000);assert.equal(c.frames.size,0);
    moveScroll(c.pane,0,0);for(let i=0;i<hz;i++)c.step();
    assert.equal(c.pane.scrollLeft,0);assert.equal(c.pane.scrollTop,0);assert.equal(c.frames.size,0);
  }
});
test('remote repeats retarget a single running clock, including reversal',()=>{
  const c=clock(120);moveScroll(c.pane,0,600);c.step();
  const before=c.pane.scrollTop;
  moveScroll(c.pane,0,1200);moveScroll(c.pane,0,1800);
  assert.equal(c.frames.size,1);assert.equal(scrollDestination(c.pane).top,1800);
  c.step();assert.ok(c.pane.scrollTop>before);
  moveScroll(c.pane,0,0);for(let i=0;i<120;i++)c.step();
  assert.equal(c.pane.scrollTop,0);assert.equal(c.frames.size,0);
});
function home(c:ReturnType<typeof clock>,kind:string) {
  const slides:{from:string;cancelled:boolean;onfinish?:()=>void}[]=[];
  const track={drawn:'none',offsetWidth:3900,offsetHeight:19900,classList:{contains:(name:string)=>name===kind},
    animate(frames:Keyframe[]){
      const slide={from:String(frames[0].transform),cancelled:false,cancel(){slide.cancelled=true;}};
      slides.push(slide);return slide;
    }};
  Object.defineProperty(c.pane,'firstElementChild',{value:track});
  Object.assign(globalThis,{getComputedStyle:(el:typeof track)=>({transform:el.drawn})});
  return {track,slides};
}
test('home panes scroll once per key and leave the motion to the compositor',()=>{
  const c=clock(60);const {track,slides}=home(c,'home-dashboard');
  moveScroll(c.pane,0,330);
  assert.equal(c.pane.scrollTop,330);assert.equal(c.frames.size,0);
  assert.equal(slides[0].from,'translate3d(0px, 330px, 0)');
  // A repeat continues from the spot that is on screen, without a jump.
  track.drawn='matrix(1, 0, 0, 1, 0, 130)';
  assert.deepEqual(glideOffset(c.pane),{left:0,top:130});
  // Samsung TVs set to German write a decimal comma. Read as a separator it threw the row down.
  track.drawn='matrix(1, 0, 0, 1, 3,89407, 0)';
  assert.deepEqual(glideOffset(c.pane),{left:3.89407,top:0});
  track.drawn='matrix(1, 0, 0, 1, 0, 130)';
  moveScroll(c.pane,0,660);
  assert.equal(slides[0].cancelled,true);
  assert.equal(slides[1].from,'translate3d(0px, 460px, 0)');
  track.drawn='matrix(1, 0, 0, 1, 0, 200)';
  moveScroll(c.pane,0,330);
  assert.equal(slides[2].from,'translate3d(0px, -130px, 0)');
  slides[2].onfinish!();
  assert.deepEqual(glideOffset(c.pane),{left:0,top:0});
});
test('a sliding home track cannot stretch the scroll range or start off screen',()=>{
  const c=clock(60);const {track,slides}=home(c,'home-rail-track');
  moveScroll(c.pane,3000,0);
  assert.equal(slides[0].from,'translate3d(800px, 0px, 0)');
  Object.assign(c.pane,{scrollWidth:4800});
  moveScroll(c.pane,9000,0);
  assert.equal(c.pane.scrollLeft,3200);
  // More cards were mounted during the slide.
  track.offsetWidth=4900;
  moveScroll(c.pane,9000,0);
  assert.equal(c.pane.scrollLeft,4200);
});
test('a cancelled home slide leaves nothing behind',()=>{
  const c=clock(60);const {track,slides}=home(c,'home-dashboard');
  moveScroll(c.pane,0,500);track.drawn='matrix(1, 0, 0, 1, 0, 90)';
  cancelScroll(c.pane);
  assert.equal(slides[0].cancelled,true);
  assert.deepEqual(glideOffset(c.pane),{left:0,top:0});
});
test('direct user scrolling interrupts an old remote animation',()=>{
  const c=clock(60);moveScroll(c.pane,0,2000);c.step();
  c.pane.scrollTop=9000;c.step();
  assert.equal(c.pane.scrollTop,9000);assert.equal(c.frames.size,0);
  assert.equal(scrollDestination(c.pane).top,9000);
});
test('reduced motion scrolls immediately without starting an animation',()=>{
  const c=clock(60,false,true);moveScroll(c.pane,0,500);
  assert.equal(c.pane.scrollTop,500);assert.equal(c.frames.size,0);
});
