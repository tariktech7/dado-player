import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { GoogleTile } from "./google-tv";
import type { TileState } from "./multiview-samsung";
import type { Item } from "./types";
import policy from "../../../shared/product-policy.json" with { type: "json" };

/** A Multiview window played by the app itself, with the sound decoders of Live TV. */
export function GoogleTvTile({ item, audible, visible, expanded, timeout, userAgent, loading, unavailable, onState }: {
  item: Item; audible: boolean; visible: boolean; expanded: boolean; timeout: number; userAgent: string;
  loading: string; unavailable: string; onState?: (state: TileState | null) => void;
}) {
  const surface = useRef<HTMLSpanElement>(null);
  const tile = useRef<GoogleTile | null>(null);
  const options = useRef({ audible, visible, expanded });
  options.current = { audible, visible, expanded };
  const [state, setState] = useState<TileState>("loading");
  const report = useRef(onState);
  report.current = onState;
  useEffect(() => { report.current?.(state); }, [state]);
  useEffect(() => () => report.current?.(null), []);

  const place = () => {
    const picture = surface.current?.parentElement;
    if (!picture) return;
    const { visible, expanded } = options.current;
    // The video lies over the page, so dialogs need it out of the way.
    tile.current?.place(picture, expanded, !visible || !!document.querySelector(".scrim, .multiview-notice"));
  };

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let retry: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let playedAt = 0;
    let playing = false;
    let pendingOpen = false;
    const failed = () => {
      clearTimeout(timer);
      if (!active || !tile.current) return;
      tile.current.close();
      tile.current = null;
      if (playedAt && Date.now() - playedAt >= 30_000) attempts = 0;
      if (attempts >= 2) { setState("failed"); return; }
      setState("loading");
      pendingOpen = true;
      const delay = 400 * attempts++;
      if (!document.hidden) retry = setTimeout(open, delay);
    };
    const waiting = () => {
      playing = false;
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(failed, playedAt ? policy.tvLiveBufferingMs : timeout * 1000);
    };
    const open = () => {
      clearTimeout(retry);
      if (!active) return;
      pendingOpen = document.hidden;
      if (pendingOpen) return;
      playedAt = 0;
      tile.current = new GoogleTile(item.url, userAgent, options.current.audible, event => {
        if (event === "buffer") waiting();
        else if (event === "playing") {
          clearTimeout(timer);
          playing = true;
          playedAt ||= Date.now();
          setState("ready");
        } else failed();
      });
      waiting();
      place();
    };
    // The app pauses the windows in the background, nothing can time out there.
    const visibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
        clearTimeout(retry);
      } else if (pendingOpen) open();
      else if (tile.current && !playing) waiting();
    };
    document.addEventListener("visibilitychange", visibility);
    const geometry = setInterval(() => { if (!document.hidden) place(); }, 200);
    open();
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(retry);
      clearInterval(geometry);
      document.removeEventListener("visibilitychange", visibility);
      tile.current?.close();
      tile.current = null;
    };
  }, [item.url, timeout, userAgent]);

  useLayoutEffect(() => { tile.current?.audio(audible); }, [audible]);
  useLayoutEffect(() => {
    place();
    if (!expanded) return;
    document.documentElement.classList.add("google-tv-full-tile");
    return () => document.documentElement.classList.remove("google-tv-full-tile");
  }, [visible, expanded]);

  return <>
    <span ref={surface} data-mv-native aria-hidden="true" />
    {state !== "ready" && <span class="multiview-video-status" data-mv-unavailable={state === "failed" ? "" : undefined}>
      {state === "loading" ? loading : unavailable}
    </span>}
  </>;
}
