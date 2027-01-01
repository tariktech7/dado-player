import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { scrollFocused } from "./platform";
import shellAppearance from "../../../shared/shell-appearance.json" with { type: "json" };
import type { Item, Settings } from "./types";
import { t } from "./i18n";

/** Windowed channel list: renders around the focus and scrolls before it reaches the edge. */
export function VirtualChannels({
  items,
  row,
  epg,
  density,
  returnIndex = -1,
  leaveTop = false,
  empty = t("Keine passenden Sender.", "No matching channels."),
}: {
  items: Item[];
  row: (i: Item) => ComponentChildren;
  /** Loads the programme of visible rows, which then need room for a second line. */
  epg?: (i: Item) => Promise<void>;
  density: Settings["density"];
  returnIndex?: number;
  /** Up on the first row moves on to the controls above the list. */
  leaveTop?: boolean;
  empty?: string;
}) {
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const pendingFocus = useRef<number | null>(null);
  const [top, setTop] = useState(0),
    ref = useRef<HTMLDivElement>(null),
    height = (epg ? shellAppearance.channelRowHeight : 56) * (density === "compact" ? 1 : 1.25);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
    setTop(0);
  }, [items]);
  useLayoutEffect(() => {
    if (returnIndex < 0 || !ref.current) return;
    const nextTop = Math.max(0, returnIndex * height - ref.current.clientHeight / 2);
    ref.current.scrollTop = nextTop;
    pendingFocus.current = returnIndex;
    setTop(ref.current.scrollTop);
    setFocusIndex(returnIndex);
  }, [returnIndex, height]);
  const visibleStart = Math.max(0, Math.floor(top / height) - 5);
  const start = focusIndex === null ? visibleStart : Math.max(0, Math.min(visibleStart, focusIndex-2), focusIndex-32),
    end = Math.min(items.length, Math.max(start + 24, (focusIndex ?? start) + 3));
  // Most focus steps keep the same window, so keep its rows as well.
  const rows = useMemo(() => items.slice(start, end).map((item, index) => (
    <div key={item.id} data-list-index={start + index} style={{ height }}>
      {row(item)}
    </div>
  )), [items, start, end, height, row]);
  useLayoutEffect(() => {
    if (pendingFocus.current === null) return;
    const target = ref.current?.querySelector<HTMLElement>(`[data-list-index="${pendingFocus.current}"] button`);
    if (target) { pendingFocus.current=null; target.focus({preventScroll:true}); scrollFocused(target); }
  }, [focusIndex, start, returnIndex]);
  useEffect(() => {
    if (!epg) return;
    let cancelled = false;
    // Only once the list rests: programmes that arrive while it moves cost a TV
    // more than half of its frames.
    const timer = setTimeout(async () => {
      for (const item of items.slice(start, Math.min(end, start + 16))) {
        if (cancelled) return;
        await epg(item);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [items, start]);
  return (
    <div
      class="channel-list"
      data-empty={!items.length ? "" : undefined}
      ref={ref}
      onFocus={(e) => { const index=(e.target as HTMLElement).closest('[data-list-index]')?.getAttribute('data-list-index'); if(index!==null && index!==undefined)setFocusIndex(Number(index)); }}
      onBlur={(e) => { if(!e.currentTarget.contains(e.relatedTarget as Node))setFocusIndex(null); }}
      onKeyDown={(e) => {
        if(document.querySelector('.fullscreen,.modal'))return;
        if(e.key!=="ArrowUp" && e.key!=="ArrowDown")return;
        const index=Number((e.target as HTMLElement).closest('[data-list-index]')?.getAttribute('data-list-index'));
        if(!Number.isFinite(index))return;
        if(leaveTop && e.key==='ArrowUp' && (pendingFocus.current??index)===0)return;
        e.preventDefault();e.stopPropagation();
        const next=Math.max(0,Math.min(items.length-1,(pendingFocus.current??index)+(e.key==='ArrowDown'?1:-1)));
        pendingFocus.current=next;setFocusIndex(next);
        const target=ref.current?.querySelector<HTMLElement>(`[data-list-index="${next}"] button`);
        if(target){pendingFocus.current=null;target.focus({preventScroll:true});scrollFocused(target);}
      }}
      onScroll={(e) => { const next = Math.floor(e.currentTarget.scrollTop / height) * height; setTop(old => old === next ? old : next); }}
      style={{ "--row-height": `${height}px` }}
    >
      {!items.length ? (
        <p class="empty-view">{empty}</p>
      ) : (
        <>
          <div style={{ height: start * height }} />
          {rows}
          <div style={{ height: (items.length - end) * height }} />
        </>
      )}
    </div>
  );
}
