import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function makePosters(browser) {
  const page = await browser.newPage();
  try {
    const images = await page.evaluate(() => Array.from({ length: 12 }, (_, index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 900;
      const ctx = canvas.getContext("2d");
      const gradient = ctx.createLinearGradient(0, 0, 600, 900);
      gradient.addColorStop(0, `hsl(${index * 30} 70% 55%)`);
      gradient.addColorStop(1, `hsl(${index * 30 + 90} 55% 18%)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 600, 900);
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = `hsla(${(i * 19 + index * 30) % 360} 70% 52% / .35)`;
        ctx.fillRect((i * 61) % 580, (i * 37) % 880, 60 + i % 80, 40 + i % 100);
      }
      ctx.fillStyle = "white";
      ctx.font = "bold 88px sans-serif";
      ctx.fillText(`DEMO ${index + 1}`, 54, 780);
      return canvas.toDataURL("image/jpeg", .85).split(",")[1];
    }));
    return images.map(image => Buffer.from(image, "base64"));
  } finally {
    await page.close();
  }
}

function scenarios(layout, view) {
  const run = (name, pane, focus, index, key, repeat = 1) => ({ name, pane, focus, index, key, repeat });
  if (view === "home" && layout === "classic") return [
    run("left-right", "main", ".classic-primary button", 0, "ArrowRight", 2),
    run("right-left", "main", ".classic-primary button", 2, "ArrowLeft", 2),
  ];
  if (view === "home") {
    const rail = ".home-primary .home-section:nth-of-type(6) .card-rail";
    const section = ".home-primary .home-section";
    return [
      run("down", "main", `${section}:nth-of-type(3) button`, 0, "ArrowDown"),
      run("up", "main", `${section}:nth-of-type(5) button`, 0, "ArrowUp"),
      run("right", rail, `${rail} button`, 5, "ArrowRight"),
      run("left", rail, `${rail} button`, 7, "ArrowLeft"),
      run("hold-down", "main", `${section}:nth-of-type(2) button`, 0, "ArrowDown", 5),
      run("hold-up", "main", `${section}:nth-of-type(7) button`, 0, "ArrowUp", 5),
      run("hold-right", rail, `${rail} button`, 5, "ArrowRight", 8),
      run("hold-left", rail, `${rail} button`, 8, "ArrowLeft", 8),
    ];
  }
  const pane = view === "live" ? ".channel-list" : ".catalog-title-list";
  return [run("hold-down", pane, `${pane} button`, view === "live" ? 9 : 8, "ArrowDown", 5)];
}

const rounded = value => Math.round(value * 10) / 10;
const percentile = (values, fraction) => rounded(values.slice().sort((a, b) => a - b)[
  Math.max(0, Math.ceil(values.length * fraction) - 1)] || 0);

async function trace(page, label) {
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", event => events.push(...event.value));
  const done = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,disabled-by-default-devtools.timeline,cc,blink.user_timing",
    transferMode: "ReportEvents",
  });
  return async count => {
    await cdp.send("Tracing.end");
    await done;
    await cdp.detach();
    const directory = process.env.DADO_MEASURE_TRACE_DIR;
    if (directory) {
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, `${label}.json`), JSON.stringify({ traceEvents: events }));
    }
    const starts = events.filter(event => event.name === "dado-scroll-start").map(event => event.ts);
    const ends = events.filter(event => event.name === "dado-scroll-end").map(event => event.ts);
    // Frames the compositor put on screen, also while the page itself is busy.
    const drawn = events.filter(event => event.name === "ProxyImpl::ScheduledActionDraw").map(event => event.ts).sort((a, b) => a - b);
    const presented = starts.map((start, index) => {
      const shown = drawn.filter(ts => ts >= start && ts <= ends[index]);
      const gaps = shown.slice(1).map((ts, i) => (ts - shown[i]) / 1000);
      return { frames: shown.length, longestGap: rounded(Math.max(0, ...gaps)),
        fps: rounded(gaps.length * 1000 / Math.max(1, gaps.reduce((sum, gap) => sum + gap, 0))) };
    });
    return Object.assign({ presented }, Object.fromEntries(["Layout", "Paint", "RasterTask", "Layerize", "Commit"].map(name => {
      const matching = events.filter(event => event.name === name && event.ph === "X" &&
        starts.some((start, index) => event.ts >= start && event.ts <= ends[index]));
      return [name, { perKey: rounded(matching.length / count),
        msPerKey: rounded(matching.reduce((sum, event) => sum + (event.dur || 0), 0) / count / 1000) }];
    })));
  };
}

export async function measureScrollView(page, layout, view) {
  const selected = process.env.DADO_MEASURE_SCROLL_RUNS?.split(",");
  const runs = scenarios(layout, view).filter(run => !selected || selected.includes(run.name));
  if (!runs.length) return { runs: [] };
  const recorded = [];
  const stop = process.env.DADO_MEASURE_TRACE_DIR && await trace(page, `${Date.now()}-${layout}-${view}`);
  let costs;
  try {
    for (const run of runs) {
      await page.locator(run.focus).nth(run.index).evaluate((target, run) => {
        target.focus({ preventScroll: true });
        const pane = target.closest(run.pane);
        const box = pane.getBoundingClientRect();
        const rect = target.getBoundingClientRect();
        if (pane.scrollHeight > pane.clientHeight) {
          const alignBottom = run.key === "ArrowDown";
          pane.scrollTop += alignBottom ? rect.bottom - box.bottom + 18 : rect.top - box.top - 18;
        }
        if (pane.scrollWidth > pane.clientWidth) {
          const alignRight = run.key === "ArrowRight";
          pane.scrollLeft += alignRight ? rect.right - box.right + 18 : rect.left - box.left - 18;
        }
      }, run, { timeout: 5000 });
      // Let focus positioning or the navigation-rail transition finish first.
      await page.waitForTimeout(300);
      await page.evaluate(paneSelector => {
        const pane = document.activeElement?.closest(paneSelector);
        const offsets = [], writes = [];
        let last = performance.now(), x = pane.scrollLeft, y = pane.scrollTop, moved = 0;
        const original = pane.scrollTo;
        pane.scrollTo = function ({left, top, behavior}) {
          if (left !== x || top !== y) writes.push(performance.now());
          return original.call(this, {left, top, behavior});
        };
        let pressed = 0, released = 0, lastKey = 0, keys = 0, raf, stillFrames = 0;
        const down = event => {
          if (!event.key.startsWith("Arrow")) return;
          lastKey = performance.now();
          if (!pressed) {
            pressed = lastKey;
            performance.mark("dado-scroll-start");
          }
          keys++;
        };
        const focus = () => { if (pressed && !released) moved++; };
        window.addEventListener("keydown", down, true);
        window.addEventListener("focusin", focus, true);
        const tick = time => {
          const nextX = pane.scrollLeft, nextY = pane.scrollTop;
          if (pressed && (nextX !== x || nextY !== y)) {
            offsets.push({ time, gap: time - last, jump: Math.max(Math.abs(nextX - x), Math.abs(nextY - y)) });
            stillFrames = 0;
          } else if (released) {
            stillFrames++;
          }
          x = nextX; y = nextY; last = time;
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        window.scrollRun = { release: () => { released = performance.now(); },
          done: () => released && stillFrames >= 2 && performance.now() -
            Math.max(released, offsets[offsets.length - 1]?.time || 0, writes[writes.length - 1] || 0) >= 145,
          result: () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("keydown", down, true);
            window.removeEventListener("focusin", focus, true);
            performance.mark("dado-scroll-end");
            delete pane.scrollTo;
            return { pressed, lastKey, offsets, keys, moved };
          } };
      }, run.pane);
      for (let i = 0; i < run.repeat; i++) {
        await page.keyboard.down(run.key);
        if (run.repeat > 1 && i < run.repeat - 1) await page.waitForTimeout(55);
      }
      await page.keyboard.up(run.key);
      await page.evaluate(() => window.scrollRun.release());
      await page.waitForFunction(() => window.scrollRun.done(), null, { timeout: 9000 });
      const data = await page.evaluate(() => window.scrollRun.result());
      const frames = data.offsets;
      const end = frames[frames.length - 1]?.time || data.lastKey;
      const gaps = frames.map(({ gap }) => gap);
      recorded.push({ name: run.name, keys: data.keys, moved: data.moved, frames: frames.length,
        total: rounded(Math.max(0, end - data.pressed)), tail: rounded(Math.max(0, end - data.lastKey)),
        medianGap: percentile(gaps, .5), p95Gap: percentile(gaps, .95),
        maxJump: Math.max(0, ...frames.map(frame => frame.jump)), frameGaps: gaps.map(rounded) });
    }
  } finally {
    if (stop) {
      costs = await stop(Math.max(1, recorded.reduce((sum, run) => sum + run.keys, 0)));
    }
  }
  return { runs: recorded, trace: costs };
}
