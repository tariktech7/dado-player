// One clock per moving pane. Retarget the running motion instead of restarting
// Chromium's slow-start smooth-scroll animation on every remote repeat.
type Plan = {left: number; top: number; frame: number; at: number; x: number; y: number; fx: number; fy: number};
const plans = new WeakMap<HTMLElement, Plan>();

// The home page holds too much for a TV to lay out, layerize and commit once per
// animation frame: that ran at about 2 fps. Its panes jump to the destination once,
// and the compositor alone slides the already painted track there from the old spot.
type Glide = {track: HTMLElement; animation: Animation; extraWidth: number; extraHeight: number};
const glides = new WeakMap<HTMLElement, Glide>();
const glideMs = 260;
/** How far a pane's content is still drawn away from its scroll position. */
export function glideOffset(el: HTMLElement) {
  const glide = glides.get(el);
  const matrix = glide && /^matrix(3d)?\((.+)\)$/.exec(getComputedStyle(glide.track).transform);
  if (!matrix) return {left: 0, top: 0};
  // Samsung writes these numbers in the language of the TV: "matrix(1, 0, 0, 1, 3,89, 0)".
  const values = matrix[2].split(/,\s+/).map((value) => value.replace(",", ".")), at = matrix[1] ? 12 : 4;
  return {left: Number(values[at]) || 0, top: Number(values[at + 1]) || 0};
}
function stopGlide(el: HTMLElement) {
  const glide = glides.get(el);
  glides.delete(el);
  glide?.animation.cancel();
}
function glideTo(el: HTMLElement, track: HTMLElement, left: number, top: number, extraWidth: number, extraHeight: number) {
  const fromLeft = el.scrollLeft, fromTop = el.scrollTop;
  if (Math.abs(fromLeft - left) < .5 && Math.abs(fromTop - top) < .5) return;
  const offset = glideOffset(el);
  stopGlide(el);
  el.scrollTo({left, top, behavior: "auto"});
  // Never start further away than one screen: nothing is painted out there.
  const limit = (value: number, size: number) => Math.round(Math.max(-size, Math.min(size, value)));
  const x = limit(left - fromLeft + offset.left, el.clientWidth);
  const y = limit(top - fromTop + offset.top, el.clientHeight);
  if (!x && !y) return;
  const animation = track.animate(
    [{transform: `translate3d(${x}px, ${y}px, 0)`}, {transform: "translate3d(0, 0, 0)"}],
    {duration: glideMs, easing: "cubic-bezier(.25,.46,.45,.94)"},
  );
  glides.set(el, {track, animation, extraWidth, extraHeight});
  animation.onfinish = () => { if (glides.get(el)?.animation === animation) glides.delete(el); };
}
export function scrollDestination(el: HTMLElement) {
  const plan = plans.get(el);
  return plan || {left:el.scrollLeft, top:el.scrollTop};
}
export function moveScroll(el: HTMLElement, left: number, top: number, requestedAt = performance.now()) {
  // A sliding track also shifts the scrollable area. Its own box does not move,
  // and still follows a rail that mounts more cards on the way.
  const glide = glides.get(el);
  const width = glide ? glide.track.offsetWidth + glide.extraWidth : el.scrollWidth;
  const height = glide ? glide.track.offsetHeight + glide.extraHeight : el.scrollHeight;
  left = Math.max(0, Math.min(left, width - el.clientWidth));
  top = Math.max(0, Math.min(top, height - el.clientHeight));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cancelScroll(el);el.scrollTo({left,top,behavior:'auto'});return;
  }
  const track = el.firstElementChild as HTMLElement | null;
  if (track && typeof track.animate === "function" &&
      (track.classList.contains("home-dashboard") || track.classList.contains("home-rail-track"))) {
    glideTo(el, track, left, top, width - track.offsetWidth, height - track.offsetHeight);
    return;
  }
  const old = plans.get(el);
  if (old) {
    old.left = left;
    old.top = top;
    return;
  }
  if(Math.abs(el.scrollLeft-left)<0.5 && Math.abs(el.scrollTop-top)<0.5)return;
  const posters = el.classList?.contains("catalog-title-list") ?? false;
  const at = performance.now();
  const delayed = at - requestedAt > 34;
  const x = el.scrollLeft, y = el.scrollTop;
  const plan: Plan = {left, top, frame: 0, at: delayed ? requestedAt : at, x, y, fx: x, fy: y};
  plans.set(el,plan);
  const tick=(now:number)=>{
    if(!el.isConnected){cancelScroll(el);return;}
    // Wheel/touch/native restoration owns the pane as soon as it interrupts us.
    if(Math.abs(el.scrollLeft-plan.x)>1.5 || Math.abs(el.scrollTop-plan.y)>1.5){cancelScroll(el);return;}
    const elapsed = Math.max(0, now - plan.at);
    plan.at = now;
    const fraction = 1 - Math.exp(-elapsed / (posters ? 18 : 32));
    // Retain fractional offsets on TV engines that round scroll coordinates.
    const x = plan.fx += (plan.left - plan.fx) * fraction, y = plan.fy += (plan.top - plan.fy) * fraction;
    const done = Math.max(Math.abs(plan.left - x), Math.abs(plan.top - y)) < .5;
    const left = done ? plan.left : posters ? Math.round(x) : x;
    const top = done ? plan.top : posters ? Math.round(y) : y;
    if (!posters || left !== plan.x || top !== plan.y) {
      el.scrollTo({left, top, behavior: "auto"});
      // The next frame already checks whether scrolling was interrupted or
      // clamped. Use the requested integral offsets without a readback here.
      plan.x = posters ? left : el.scrollLeft;
      plan.y = posters ? top : el.scrollTop;
    }
    if(done){plans.delete(el);return;}
    plan.frame=requestAnimationFrame(tick);
  };
  // Focus positioning itself runs in a frame. If that frame was late,
  // show the first step here instead of waiting for another frame.
  if (delayed) tick(at);
  else plan.frame=requestAnimationFrame(tick);
}
export function cancelScroll(el:HTMLElement) {
  stopGlide(el);
  const old=plans.get(el);if(old)cancelAnimationFrame(old.frame);
  plans.delete(el);
}
