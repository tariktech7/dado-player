//! D-pad / TV-remote focus engine for the hand-painted mobile UI.
//!
//! Every control in `src/ui/mobile/` is painted by hand with `ui.interact(...)`
//! / `allocate_exact_size`, so egui's built-in Tab/arrow-key focus never
//! applies. This module keeps one focus cursor per frame: `begin()` runs before
//! drawing, every actionable control registers itself through `clicked()`, and
//! `end()` closes the frame. egui draws on a single thread, so a thread-local
//! avoids threading `&mut` state through ~40 component calls.
//!
//! Two navigation models share that cursor:
//!
//! * **Linear** (phone): Up/Left = previous registered control, Down/Right =
//!   next. Works for vertical lists and row-major poster grids.
//! * **Spatial** (10-foot TV): Up/Down/Left/Right pick the geometrically
//!   nearest control in that direction, like Android's `FocusFinder`. This is
//!   what makes a left headers column plus horizontal card rails navigable
//!   without building an explicit 2-D grid model. The rects come from the
//!   *previous* frame, because `begin()` runs before any control exists.

use std::cell::RefCell;
use std::collections::HashMap;

use egui::{Rect, Response, Rounding, Stroke, Ui};

use super::tokens;
use crate::platform::RemoteKey;

/// Zones from here on are rows on top of each other. Each keeps its own place,
/// so a short row between two long ones is never skipped.
const ROW_ZONE: u16 = 1000;

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

#[derive(Default)]
struct State {
    before_dialog: Option<(usize, egui::Id)>,
    slider: Option<egui::Id>,
    adjust: i32,
    desired_id: Option<egui::Id>,
    queued_id: Option<egui::Id>,
    entry_pending: bool,
    current_zone: Option<u16>,
    zones: Vec<Option<u16>>,
    frame_zones: Vec<Option<u16>>,
    header: bool,
    frame_header: bool,
    /// Header control that Up reaches first, normally the selected tab.
    header_entry: Option<egui::Id>,
    ordered_zone: Option<u16>,
    frame_ordered_zone: Option<u16>,
    ids: Vec<egui::Id>,
    frame_ids: Vec<egui::Id>,
    zone_memory: HashMap<(u64, u16), egui::Id>,
    /// True after the first remote key; hides the ring for touch users.
    active: bool,
    /// Index of the focused control in registration order.
    idx: usize,
    /// Controls registered last frame (for clamping / navigation bounds).
    count: usize,
    /// Controls registered this frame.
    seen: usize,
    /// An Ok/Enter key is waiting to activate the focused control.
    pending_ok: bool,
    /// A direction key was pressed this frame (scroll the focus into view).
    moved: bool,
    /// Fingerprint of the current screen; resetting it restarts focus at 0.
    screen: u64,
    focus_rect: Option<Rect>,
    /// A scrim-covered modal is open, so controls registered before
    /// `begin_modal()` must stay OUT of the D-pad focus order.
    modal: bool,
    /// `begin_modal()` has run; registrations from here on belong to the modal.
    modal_started: bool,
    /// Was a modal open on the previous frame? Used to focus the safe button
    /// exactly once when a dialog appears, without resetting navigation on
    /// every subsequent frame.
    modal_last: bool,
    /// Set on the frame a modal opens; consumed by `begin_modal()`.
    reset_modal_focus: bool,
    /// Geometric neighbour search (TV) instead of registration-order stepping.
    spatial: bool,
    /// Rects registered last frame, indexed exactly like `count`/`idx`.
    rects: Vec<Rect>,
    /// Rects being registered this frame.
    frame_rects: Vec<Rect>,
    /// A caller (BACK, section jump) asked for a specific control.
    queued_idx: Option<usize>,
}

#[derive(Clone, Copy)]
enum Dir {
    Up,
    Down,
    Left,
    Right,
}

/// Start a frame.
///
/// `keys` are the drained remote keys, `screen` is a fingerprint of the current
/// screen, `pointer_used` reports a real touch/click this frame, `modal` says a
/// scrim-covered overlay is up, and `spatial` selects the 10-foot TV focus
/// model. A real pointer turns the remote focus off so a phone user never sees
/// a stray ring.
pub fn begin(keys: &[RemoteKey], screen: u64, pointer_used: bool, modal: bool, spatial: bool) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        if modal && !s.modal_last {
            s.before_dialog = s.ids.get(s.idx).copied().map(|id| (s.idx, id));
        }
        let restore = if !modal && s.modal_last {
            s.before_dialog.take()
        } else {
            None
        };
        s.adjust = 0;
        let identity_changed =
            screen != s.screen || modal != s.modal_last || s.queued_idx.is_some();
        s.spatial = spatial;
        s.entry_pending = screen != s.screen && !modal && restore.is_none();
        s.frame_rects.clear();
        s.frame_ids.clear();
        s.frame_zones.clear();
        s.frame_header = false;
        s.frame_ordered_zone = None;
        s.current_zone = None;
        if pointer_used {
            s.active = false;
            s.pending_ok = false;
            s.queued_id = None;
        }
        if screen != s.screen {
            s.screen = screen;
            s.idx = restore.map_or(0, |(idx, _)| idx);
            s.moved = true;
            // Do NOT zero `count`. It is the only upper bound available before
            // this frame's controls register; zeroing it used to clamp idx back
            // to 0 and swallow the FIRST direction key after every transition.
            // The new screen's real control count is unknown until `end()`, so
            // leave this frame unbounded and clamp there instead. Reusing the
            // OLD screen's count would still swallow the key when coming from
            // a screen with fewer controls.
            s.count = usize::MAX;
        }
        // Entering a modal resets focus onto its controls; leaving one restarts
        // on the underlying page. Both happen once, not on every frame, so
        // direction keys keep working while the dialog stays open.
        s.reset_modal_focus = modal && !s.modal_last;
        if !modal && s.modal_last {
            s.idx = restore.map_or(0, |(idx, _)| idx);
            s.moved = true;
        }
        s.modal_last = modal;
        s.modal = modal;
        s.modal_started = false;

        // A queued target comes from App::mobile_back() (before this call) or
        // from a section switch during the previous frame's draw. It wins over
        // the screen-change reset, so BACK lands on the header it came from.
        if let Some(i) = s.queued_idx.take() {
            s.idx = i;
            if !pointer_used {
                s.active = true;
            }
            s.moved = true;
        }

        // Snapshot: `find_next` needs an immutable slice while `s` is borrowed
        // mutably. At most a few dozen rects, so a clone per frame is cheap.
        for k in keys {
            match k {
                #[cfg(target_os = "android")]
                RemoteKey::Device(_) => {}
                RemoteKey::Left | RemoteKey::Right
                    if !identity_changed
                        && s.slider.is_some()
                        && s.slider == s.ids.get(s.idx).copied() =>
                {
                    s.active = true;
                    s.adjust += if *k == RemoteKey::Left { -1 } else { 1 };
                }
                RemoteKey::Up | RemoteKey::Down | RemoteKey::Left | RemoteKey::Right => {
                    let dir = match k {
                        RemoteKey::Up => Dir::Up,
                        RemoteKey::Down => Dir::Down,
                        RemoteKey::Left => Dir::Left,
                        _ => Dir::Right,
                    };
                    if spatial {
                        if let Some(next) = (!identity_changed)
                            .then(|| navigate(&s, s.idx, dir))
                            .flatten()
                        {
                            s.idx = next;
                            s.moved = true;
                        }
                        // Even with no neighbour (edge of a rail) the first key
                        // must reveal the ring; it just does not move it.
                        s.active = true;
                    } else {
                        // Linear next/prev navigation is deliberate on phones:
                        // it works for vertical lists and for row-major poster
                        // grids without a 2-D grid model.
                        match dir {
                            Dir::Up | Dir::Left => s.idx = s.idx.saturating_sub(1),
                            _ => s.idx += 1,
                        }
                        s.active = true;
                        s.moved = true;
                    }
                }
                RemoteKey::Ok | RemoteKey::PlayPause => {
                    s.pending_ok = true;
                    s.active = true;
                }
                RemoteKey::Recall
                | RemoteKey::Red
                | RemoteKey::Green
                | RemoteKey::Yellow
                | RemoteKey::Blue => {}
                RemoteKey::Back => {
                    // BACK is already handled by the Java -> nativeRequestBack()
                    // -> App::mobile_back() chain. Popping here would fire twice.
                    s.active = true;
                }
            }
        }
        s.idx = s.idx.min(s.count.saturating_sub(1));
        s.slider = None;
        s.desired_id = if let Some((_, id)) = restore {
            s.queued_id = None;
            Some(id)
        } else if s.reset_modal_focus {
            s.queued_id = None;
            None
        } else if let Some(id) = s.queued_id.take() {
            s.active = !pointer_used;
            Some(id)
        } else if spatial && !identity_changed {
            s.ids.get(s.idx).copied()
        } else {
            None
        };
        s.seen = 0;
        s.focus_rect = None;
    });
}

/// Set a semantic column for subsequent controls. Column memory uses stable widget IDs.
pub fn set_zone(zone: u16) {
    STATE.with(|cell| cell.borrow_mut().current_zone = Some(zone));
}
/// Subsequent controls stand side by side in row `row` of a page.
pub fn set_row(row: usize) {
    set_zone(ROW_ZONE.saturating_add(row.min(60_000) as u16));
}
/// Row of the focused control, see [`set_row`].
pub fn current_row() -> Option<usize> {
    current_zone()
        .filter(|zone| *zone >= ROW_ZONE)
        .map(|zone| usize::from(zone - ROW_ZONE))
}
pub fn set_header_entry(id: egui::Id) {
    STATE.with(|cell| cell.borrow_mut().header_entry = Some(id));
}
/// Left and right always enter the current column at this control.
pub fn set_zone_entry(id: egui::Id) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        if let Some(zone) = s.current_zone {
            let screen = s.screen;
            s.zone_memory.insert((screen, zone), id);
        }
    });
}
pub fn set_ordered_zone(zone: u16) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.current_zone = Some(zone);
        s.frame_ordered_zone = Some(zone);
    });
}

pub fn set_header_zone() {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.current_zone = Some(0);
        s.frame_header = true;
    });
}

pub fn prefer_entry(id: egui::Id) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        if s.entry_pending {
            s.entry_pending = false;
            s.idx = s.seen;
            s.desired_id = Some(id);
        }
    });
}

pub fn prefer_next_when_inactive() {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        if !s.active && !s.moved {
            s.idx = s.seen;
        }
    });
}

pub fn adopt_id(id: egui::Id) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        if let Some(index) = s.ids.iter().position(|candidate| *candidate == id) {
            s.idx = index;
        }
    });
}

pub fn current_zone() -> Option<u16> {
    STATE.with(|cell| {
        let s = cell.borrow();
        s.active
            .then(|| s.zones.get(s.idx).copied().flatten())
            .flatten()
    })
}
fn zoned_next(s: &State, rects: &[Rect], from: usize, dir: Dir) -> Option<usize> {
    let Some(zone) = s.zones.get(from).copied().flatten() else {
        return find_next(rects, from, dir);
    };
    let cur = *rects.get(from)?;
    let horizontal = matches!(dir, Dir::Left | Dir::Right);
    let local = |i| s.zones.get(i) == Some(&Some(zone));
    if zone >= ROW_ZONE {
        return if horizontal {
            find_next_where(rects, from, dir, local)
        } else {
            row_next(s, rects, zone, cur, dir)
        };
    }
    if zone == 0 && matches!(dir, Dir::Down) {
        if let Some(next) = row_next(s, rects, zone, cur, dir) {
            return Some(next);
        }
    }
    if !horizontal && s.ordered_zone == Some(zone) {
        return if matches!(dir, Dir::Up) {
            (0..from).rev().find(|i| local(*i)).or_else(|| {
                s.header
                    .then(|| s.zones.iter().position(|zone| *zone == Some(0)))
                    .flatten()
            })
        } else {
            (from + 1..rects.len()).find(|i| local(*i))
        };
    }
    if let Some(next) = find_next_where(rects, from, dir, local) {
        return Some(next);
    }
    if s.header {
        if matches!(dir, Dir::Up) && zone != 0 {
            return find_next_where(rects, from, dir, |i| s.zones.get(i) == Some(&Some(0)));
        }
        if matches!(dir, Dir::Down) && zone == 0 {
            if let Some(ordered) = s.ordered_zone {
                if let Some(first) = s.zones.iter().position(|zone| *zone == Some(ordered)) {
                    return Some(first);
                }
            }
            return find_next_where(rects, from, dir, |i| s.zones.get(i) != Some(&Some(0)));
        }
        if zone == 0 {
            return None;
        }
    }
    if !horizontal {
        return None;
    }
    let mut columns: Vec<_> = s
        .zones
        .iter()
        .flatten()
        .copied()
        .filter(|candidate| !s.header || *candidate != 0)
        .collect();
    columns.sort_unstable();
    columns.dedup();
    let index = columns.iter().position(|z| *z == zone)?;
    let next = match dir {
        Dir::Left => index.checked_sub(1)?,
        _ => index + 1,
    };
    let target = *columns.get(next)?;
    if let Some(id) = s.zone_memory.get(&(s.screen, target)) {
        if let Some(i) =
            s.ids.iter().enumerate().find_map(|(i, v)| {
                (*v == *id && s.zones.get(i) == Some(&Some(target))).then_some(i)
            })
        {
            return Some(i);
        }
    }
    rects
        .iter()
        .enumerate()
        .filter(|(i, _)| s.zones.get(*i) == Some(&Some(target)))
        .min_by(|(_, a), (_, b)| {
            (a.center().y - cur.center().y)
                .abs()
                .total_cmp(&(b.center().y - cur.center().y).abs())
        })
        .map(|(i, _)| i)
}

fn navigate(s: &State, from: usize, dir: Dir) -> Option<usize> {
    let target = zoned_next(s, &s.rects, from, dir);
    #[cfg(any(test, target_os = "android"))]
    if matches!(dir, Dir::Up | Dir::Down) && !connected(s) {
        // A clipped or irregular column can have a one-way edge. In that case
        // keep left/right geometric and give every row a way in and out.
        return match dir {
            Dir::Up => from.checked_sub(1),
            _ => (from + 1 < s.rects.len()).then_some(from + 1),
        };
    }
    target
}

#[cfg(any(test, target_os = "android"))]
fn connected(s: &State) -> bool {
    let n = s.rects.len();
    if n < 2 {
        return true;
    }
    // Bound the geometric check on very large virtual lists.
    if n > 96 {
        return false;
    }
    let mut reverse = vec![Vec::new(); n];
    let mut visited = vec![false; n];
    let mut stack = vec![0];
    while let Some(i) = stack.pop() {
        if std::mem::replace(&mut visited[i], true) {
            continue;
        }
        for dir in [Dir::Up, Dir::Down, Dir::Left, Dir::Right] {
            if let Some(j) = zoned_next(s, &s.rects, i, dir) {
                reverse[j].push(i);
                if !visited[j] {
                    stack.push(j);
                }
            }
        }
    }
    if visited.contains(&false) {
        return false;
    }
    stack.push(0);
    while let Some(i) = stack.pop() {
        if std::mem::replace(&mut visited[i], false) {
            stack.extend(reverse[i].iter().copied());
        }
    }
    !visited.contains(&true)
}

#[cfg(test)]
pub(crate) fn assert_reachable() {
    STATE.with(|cell| {
        let s = cell.borrow();
        assert!(s.count > 0);
        assert_eq!(s.ids.len(), s.count);
        let mut seen = vec![false; s.count];
        let mut stack = vec![s.idx];
        while let Some(i) = stack.pop() {
            if std::mem::replace(&mut seen[i], true) {
                continue;
            }
            for d in [Dir::Up, Dir::Down, Dir::Left, Dir::Right] {
                if let Some(j) = navigate(&s, i, d) {
                    stack.push(j);
                }
            }
        }
        assert!(!seen.contains(&false), "unreachable control");
    });
}

/// The row above or below, at the place it was left or else straight ahead.
fn row_next(s: &State, rects: &[Rect], zone: u16, cur: Rect, dir: Dir) -> Option<usize> {
    let rows = || s.zones.iter().flatten().copied().filter(|z| *z >= ROW_ZONE);
    let target = if matches!(dir, Dir::Down) {
        rows().filter(|z| *z > zone).min()?
    } else {
        match rows().filter(|z| *z < zone).max() {
            Some(target) => target,
            None if s.header => 0,
            None => return None,
        }
    };
    let inside = |i: &usize| s.zones.get(*i) == Some(&Some(target));
    let known = |id: &egui::Id| s.ids.iter().position(|v| v == id).filter(inside);
    let remembered = if target == 0 {
        s.header_entry.as_ref().and_then(known)
    } else {
        s.zone_memory.get(&(s.screen, target)).and_then(known)
    };
    remembered.or_else(|| {
        (0..rects.len()).filter(inside).min_by(|a, b| {
            let away = |i: usize| (rects[i].center().x - cur.center().x).abs();
            away(*a).total_cmp(&away(*b))
        })
    })
}

/// Find the best neighbour in `dir` from the currently focused rect.
///
/// Scoring mirrors Android's `FocusFinder` in spirit: a candidate must lie in
/// the requested direction, then the primary distance dominates, the
/// perpendicular offset is a secondary cost, and leaving the current "beam"
/// (no overlap on the other axis) is penalised heavily. Ties go to the earlier
/// registration, which keeps rails deterministic.
fn find_next(rects: &[Rect], from: usize, dir: Dir) -> Option<usize> {
    find_next_where(rects, from, dir, |_| true)
}

fn find_next_where(
    rects: &[Rect],
    from: usize,
    dir: Dir,
    includes: impl Fn(usize) -> bool,
) -> Option<usize> {
    let cur = *rects.get(from)?;
    let horizontal = matches!(dir, Dir::Left | Dir::Right);
    let c = cur.center();
    // Up and down always take the next row, also when nothing in it stands in
    // the same column. Only within that row the column decides. What still stands
    // beside the current control belongs to another column, not to the next row.
    let edges = |r: &Rect| match dir {
        Dir::Up => (-r.max.y, -r.min.y),
        _ => (r.min.y, r.max.y),
    };
    let ahead = |r: &Rect| {
        let away = match dir {
            Dir::Up => c.y - r.center().y,
            _ => r.center().y - c.y,
        };
        away > 1.0 && overlap_y(cur, *r) < cur.height().min(r.height()) * 0.25
    };
    let row_end = if horizontal {
        f32::INFINITY
    } else {
        rects
            .iter()
            .enumerate()
            .filter(|(i, r)| *i != from && includes(*i) && ahead(r))
            .map(|(_, r)| edges(r))
            .min_by(|a, b| a.0.total_cmp(&b.0))?
            .1
    };
    let mut best: Option<(f32, usize)> = None;
    for (i, r) in rects.iter().enumerate() {
        if i == from || !includes(i) {
            continue;
        }
        if !horizontal && (!ahead(r) || edges(r).0 >= row_end - 1.0) {
            continue;
        }
        let cc = r.center();
        let (major, minor, overlap) = match dir {
            Dir::Right => (cc.x - c.x, (cc.y - c.y).abs(), overlap_y(cur, *r)),
            Dir::Left => (c.x - cc.x, (cc.y - c.y).abs(), overlap_y(cur, *r)),
            Dir::Down => (cc.y - c.y, (cc.x - c.x).abs(), overlap_x(cur, *r)),
            Dir::Up => (c.y - cc.y, (cc.x - c.x).abs(), overlap_x(cur, *r)),
        };
        // 1 pt tolerance: controls in the same row/column can differ by a
        // fraction of a point after scroll offsets are applied.
        if major <= 1.0 || (horizontal && overlap < cur.height().min(r.height()) * 0.5) {
            continue;
        }
        let beam_penalty = if overlap > 0.0 { 0.0 } else { minor * 2.0 };
        // The next row wins over a wider control further down, whose centre may
        // happen to line up better.
        let offset = if horizontal || overlap <= 0.0 {
            1.2
        } else {
            0.3
        };
        let score = major + minor * offset + beam_penalty;
        if best.is_none_or(|(b, _)| score < b - 0.01) {
            best = Some((score, i));
        }
    }
    best.map(|(_, i)| i)
}

fn overlap_x(a: Rect, b: Rect) -> f32 {
    (a.max.x.min(b.max.x) - a.min.x.max(b.min.x)).max(0.0)
}
fn overlap_y(a: Rect, b: Rect) -> f32 {
    (a.max.y.min(b.max.y) - a.min.y.max(b.min.y)).max(0.0)
}

/// Mark the start of the topmost modal layer.
///
/// Everything registered before this call this frame is covered by the scrim:
/// it is silently dropped from the focus order (and cannot be remote-activated),
/// so the dialog's first control becomes index 0. `initial` picks which modal
/// control starts focused — pass 1 for a delete dialog whose safe "Abbrechen"
/// is the second control, so a half-asleep D-pad press cannot delete a profile.
/// The value is applied only on the frame the modal opens.
pub fn begin_modal(initial: usize) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.modal_started = true;
        s.current_zone = None;
        s.frame_header = false;
        s.frame_ordered_zone = None;
        if s.reset_modal_focus {
            s.idx = initial;
            s.desired_id = None;
            s.reset_modal_focus = false;
        }
    });
}

/// Register one actionable control and return whether it was activated.
///
/// Call this at the END of a component (or immediately after the `Response` is
/// obtained at the call site), so the focus ring is painted *after* the widget's
/// own painting. Activation is a real pointer click OR the remote Ok key on the
/// focused item; the pending key is consumed so exactly one item fires per press.
pub fn clicked(ui: &Ui, resp: &Response) -> bool {
    register_click(ui, resp, Some(ui.style().interact(resp).rounding), false)
}

/// A horizontal adjustment must not move focus into the next control.
pub(crate) fn slider(ui: &Ui, response: &Response) -> i32 {
    clicked(ui, response);
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        if state.frame_ids.get(state.idx) == Some(&response.id) {
            state.slider = Some(response.id);
            state.adjust
        } else {
            0
        }
    })
}

pub(crate) fn pointer_used(ctx: &egui::Context) -> bool {
    ctx.input(|i| {
        i.pointer.any_pressed()
            || i.pointer.any_down()
            || (cfg!(target_os = "android")
                && i.events.iter().any(|e| {
                    matches!(
                        e,
                        egui::Event::PointerMoved(_)
                            | egui::Event::Scroll(_)
                            | egui::Event::Touch { .. }
                    )
                }))
    })
}

pub(crate) fn clicked_in_list(ui: &Ui, resp: &Response, remote: bool) -> bool {
    if !remote {
        return resp.clicked();
    }
    register_click(ui, resp, Some(ui.style().interact(resp).rounding), true)
}

pub fn clicked_with_custom_ring(ui: &Ui, resp: &Response) -> bool {
    register_click(ui, resp, None, false)
}

pub fn clicked_with_rounding(ui: &Ui, resp: &Response, rounding: impl Into<Rounding>) -> bool {
    register_click(ui, resp, Some(rounding.into()), false)
}

pub fn paint_ring(ui: &Ui, rect: Rect, rounding: impl Into<Rounding>, width: f32) {
    let mut rounding = rounding.into();
    let inset = width / 2.0;
    rounding.nw = (rounding.nw - inset).max(0.0);
    rounding.ne = (rounding.ne - inset).max(0.0);
    rounding.sw = (rounding.sw - inset).max(0.0);
    rounding.se = (rounding.se - inset).max(0.0);
    ui.painter().rect_stroke(
        rect.shrink(inset),
        rounding,
        Stroke::new(width, tokens::focus_ring(ui)),
    );
}

fn register_click(ui: &Ui, resp: &Response, rounding: Option<Rounding>, list: bool) -> bool {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        // Covered by a modal scrim: drop it from the focus order entirely. It
        // must not take an index (or the dialog's controls would start at 20+),
        // must not paint a ring behind the dialog, and must not be activatable
        // by the remote. Returning false also suppresses a stray pointer click
        // on a disabled underlying control — this is what stops "Anmelden"
        // from submitting while the delete confirm is open.
        if s.modal && !s.modal_started {
            return false;
        }
        if !resp.enabled() {
            return false;
        }
        let i = s.seen;
        s.seen += 1;
        s.frame_rects.push(resp.rect);
        s.frame_ids.push(resp.id);
        let zone = s.current_zone;
        s.frame_zones.push(zone);
        let focused = s.active && s.desired_id.map(|id| id == resp.id).unwrap_or(i == s.idx);
        if focused {
            s.idx = i;
            if s.queued_id == Some(resp.id) {
                s.queued_id = None;
            }
        }

        let raw = resp.clicked();
        if (focused || raw) && s.spatial {
            if let Some(zone) = zone {
                let screen = s.screen;
                s.zone_memory.insert((screen, zone), resp.id);
            }
            if raw {
                s.idx = i;
            }
        }
        if focused {
            if let Some(rounding) = rounding {
                paint_ring(ui, resp.rect, rounding, tokens::SEL_RING);
            }
            s.focus_rect = Some(resp.rect);
            if s.moved {
                let clip = ui.clip_rect();
                if list && resp.rect.height() <= clip.height() * 0.5 {
                    ui.scroll_to_rect(
                        resp.rect.expand2(egui::vec2(0.0, clip.height() * 0.25)),
                        None,
                    );
                } else {
                    ui.scroll_to_rect(resp.rect, None);
                }
            }
        }

        let activated = raw || (focused && s.pending_ok);
        if focused && s.pending_ok {
            s.pending_ok = false;
        }
        activated
    })
}

/// Will the *next* `clicked()` registration be the focused one?
///
/// Lets a TV card scale its artwork up while focused without changing the
/// allocated hit rect. Must be called immediately before `clicked()`.
pub fn next_is_focused() -> bool {
    STATE.with(|cell| {
        let s = cell.borrow();
        if s.modal && !s.modal_started {
            return false;
        }
        s.active && s.seen == s.idx
    })
}

/// Close the frame: remember how many controls were registered and clear the
/// per-frame flags. `count` feeds next frame's clamping and navigation bounds.
pub fn end() {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.count = s.seen;
        clamp_to_seen(&mut s);
        s.seen = 0;
        s.moved = false;
        s.rects = std::mem::take(&mut s.frame_rects);
        s.ids = std::mem::take(&mut s.frame_ids);
        s.zones = std::mem::take(&mut s.frame_zones);
        s.header = s.frame_header;
        s.ordered_zone = s.frame_ordered_zone;
        s.current_zone = None;
        // Keep an unconsumed Ok press for ONE more frame if no control was
        // focused at all (e.g. the list shrank under the cursor). `idx` has just
        // been clamped to a real control, so the press activates something next
        // frame instead of silently dying. If a focused control did register,
        // it already consumed `pending_ok` inside `clicked()`.
        if s.focus_rect.is_some() || s.count == 0 || s.desired_id.is_some() {
            s.pending_ok = false;
        }
    });
}

/// Clamp the cursor against the count of controls that ACTUALLY registered.
/// Running this in `end()` rather than `begin()` is what lets a freshly opened
/// screen honour its first direction key: `begin()` only has the previous
/// frame's count to work with.
fn clamp_to_seen(s: &mut State) {
    if s.count > 0 {
        s.idx = s.idx.min(s.count - 1);
    } else {
        s.idx = 0;
    }
}

/// Drop a queued Ok/Enter press without activating anything.
///
/// Used while a login text field has focus: a remote/hardware `Enter` must
/// never reach the focus engine, because with the IME up the first registered
/// control is "Anmelden" — the key would submit a half-filled form instead of
/// finishing text entry. Called before `focus::begin()`.
pub fn clear_activation() {
    STATE.with(|cell| cell.borrow_mut().pending_ok = false);
}

/// Whether remote focus is currently active (a remote user is navigating).
pub fn active() -> bool {
    STATE.with(|cell| cell.borrow().active)
}

pub fn focused_id() -> Option<egui::Id> {
    STATE.with(|cell| {
        let s = cell.borrow();
        s.active
            .then(|| s.desired_id.or_else(|| s.ids.get(s.idx).copied()))
            .flatten()
    })
}

/// Index of the focused control in registration order, if focus is active.
///
/// The TV shell uses this to look up the hero metadata of the focused card, and
/// `App::mobile_back()` uses it to decide whether BACK should return from the
/// content area to the headers column.
pub fn index() -> Option<usize> {
    STATE.with(|cell| {
        let s = cell.borrow();
        s.active.then_some(s.idx)
    })
}

/// Ask `begin()` to place focus on control `i`.
///
/// Safe to call from `App::mobile_back()` (before `begin`) and from a UI
/// callback during `draw` (it then takes effect on the next frame).
pub fn request_id(id: egui::Id) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.active = true;
        s.desired_id = Some(id);
        s.queued_id = Some(id);
        s.pending_ok = false;
        s.moved = true;
    });
}

pub fn queue_id(id: egui::Id) {
    STATE.with(|cell| {
        let mut s = cell.borrow_mut();
        s.queued_idx = s.ids.iter().position(|candidate| *candidate == id);
    });
}

pub fn request_index(i: usize) {
    STATE.with(|cell| cell.borrow_mut().queued_idx = Some(i));
}

/// Rect of the focused control this frame, if any.
pub fn focus_rect() -> Option<Rect> {
    STATE.with(|cell| cell.borrow().focus_rect)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn modal_returns_to_opener_and_pointer_hides_ring() {
        let ctx = egui::Context::default();
        let frame = |keys: &[RemoteKey], modal, pointer| {
            begin(keys, if modal { 2 } else { 1 }, pointer, modal, true);
            let _ = ctx.run(Default::default(), |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    for n in 0..3 {
                        let r = ui.button(n.to_string());
                        assert!(!clicked(ui, &r));
                    }
                    if modal {
                        begin_modal(1);
                        for label in ["Remove", "Cancel"] {
                            let r = ui.button(label);
                            clicked(ui, &r);
                        }
                    }
                });
            });
            end();
            index()
        };
        frame(&[], false, true);
        frame(&[RemoteKey::Down], false, false);
        assert_eq!(frame(&[RemoteKey::Down], false, false), Some(2));
        assert_eq!(frame(&[], true, false), Some(1));
        assert_eq!(frame(&[], false, false), Some(2));
        assert_eq!(frame(&[], false, true), None);
    }
    fn rect(x: f32, y: f32) -> Rect {
        Rect::from_min_size(egui::pos2(x, y), egui::vec2(80.0, 30.0))
    }
    #[test]
    fn left_returns_to_remembered_category_instead_of_nearest_height() {
        let rects = vec![
            rect(0.0, 0.0),
            rect(100.0, 40.0),
            rect(100.0, 300.0),
            rect(300.0, 300.0),
        ];
        let ids: Vec<_> = (0..4).map(egui::Id::new).collect();
        let mut s = State {
            screen: 9,
            zones: vec![Some(0), Some(1), Some(1), Some(2)],
            ids: ids.clone(),
            ..Default::default()
        };
        s.zone_memory.insert((9, 1), ids[1]);
        s.zone_memory.insert((9, 2), ids[3]);
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Left), Some(1));
        assert_eq!(zoned_next(&s, &rects, 1, Dir::Right), Some(3));
        assert_eq!(zoned_next(&s, &rects, 1, Dir::Down), Some(2));
    }
    #[test]
    fn home_moves_from_play_to_favorites_and_rails_keep_their_horizontal_neighbor() {
        let rects = vec![
            rect(0.0, 0.0),
            rect(100.0, 100.0),
            rect(100.0, 200.0),
            rect(200.0, 200.0),
            rect(500.0, 0.0),
        ];
        let s = State {
            zones: vec![Some(0), Some(1), Some(1), Some(1), Some(2)],
            ..Default::default()
        };
        assert_eq!(zoned_next(&s, &rects, 1, Dir::Right), Some(4));
        assert_eq!(zoned_next(&s, &rects, 2, Dir::Right), Some(3));
    }
    #[test]
    fn classic_header_is_only_reached_vertically_and_rows_do_not_wrap() {
        let rects = [
            rect(0.0, 0.0),
            rect(400.0, 0.0),
            rect(0.0, 70.0),
            rect(100.0, 70.0),
            rect(20.0, 130.0),
            rect(120.0, 130.0),
        ];
        let s = State {
            header: true,
            zones: vec![Some(0), Some(0), Some(1), Some(1), Some(1), Some(1)],
            ..Default::default()
        };
        assert_eq!(zoned_next(&s, &rects, 2, Dir::Left), None);
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Right), None);
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Down), Some(5));
        assert_eq!(zoned_next(&s, &rects, 5, Dir::Left), Some(4));
        assert_eq!(zoned_next(&s, &rects, 2, Dir::Up), Some(0));
        assert_eq!(zoned_next(&s, &rects, 0, Dir::Down), Some(2));
    }

    #[test]
    fn a_short_row_is_not_skipped_for_the_same_column_further_down() {
        // Four filters, one match below them, then three full rows.
        let mut rects: Vec<_> = (0..4).map(|i| rect(i as f32 * 100.0, 0.0)).collect();
        rects.push(rect(0.0, 60.0));
        rects.extend((0..4).map(|i| rect(i as f32 * 100.0, 120.0)));
        for from in 0..4 {
            assert_eq!(find_next(&rects, from, Dir::Down), Some(4));
            assert_eq!(find_next(&rects, 5 + from, Dir::Up), Some(4));
        }
    }

    #[test]
    fn a_button_beside_the_row_in_the_next_column_is_not_the_way_down() {
        // The sign-in page: tabs above two fields, a second column stands a little lower.
        let rects = [
            Rect::from_min_max(egui::pos2(280.0, 136.0), egui::pos2(447.0, 175.0)),
            Rect::from_min_max(egui::pos2(112.0, 213.0), egui::pos2(362.0, 260.0)),
            Rect::from_min_max(egui::pos2(370.0, 213.0), egui::pos2(618.0, 260.0)),
            Rect::from_min_max(egui::pos2(634.0, 160.0), egui::pos2(811.0, 207.0)),
            Rect::from_min_max(egui::pos2(821.0, 212.0), egui::pos2(915.0, 260.0)),
        ];
        assert!(matches!(find_next(&rects, 0, Dir::Down), Some(1 | 2)));
        assert_eq!(find_next(&rects, 3, Dir::Down), Some(4));
    }

    #[test]
    fn stacked_rows_are_never_skipped_and_keep_their_place() {
        // Header, one wide button, a short row, a long row that starts far left.
        let rects = [
            rect(0.0, 0.0),
            rect(600.0, 0.0),
            rect(0.0, 100.0),
            rect(0.0, 200.0),
            rect(100.0, 200.0),
            rect(0.0, 300.0),
            rect(900.0, 300.0),
        ];
        let ids: Vec<_> = (0..7).map(egui::Id::new).collect();
        let row = |number| Some(ROW_ZONE + number);
        let mut s = State {
            screen: 4,
            header: true,
            header_entry: Some(ids[1]),
            zones: vec![Some(0), Some(0), row(0), row(1), row(1), row(2), row(2)],
            ids: ids.clone(),
            ..Default::default()
        };
        assert_eq!(zoned_next(&s, &rects, 6, Dir::Up), Some(4));
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Left), None);
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Down), Some(5));
        s.zone_memory.insert((4, ROW_ZONE + 2), ids[6]);
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Down), Some(6));
        assert_eq!(zoned_next(&s, &rects, 6, Dir::Down), None);
        // Up from the first row lands on the open tab, Down returns to it.
        assert_eq!(zoned_next(&s, &rects, 2, Dir::Up), Some(1));
        assert_eq!(zoned_next(&s, &rects, 1, Dir::Down), Some(2));
    }

    #[test]
    fn ordered_choices_are_reached_before_the_save_button() {
        let rects = [
            rect(0.0, 0.0),
            rect(160.0, 45.0),
            rect(285.0, 85.0),
            rect(0.0, 130.0),
        ];
        let s = State {
            ordered_zone: Some(1),
            zones: vec![Some(1); 4],
            ..Default::default()
        };
        assert_eq!(zoned_next(&s, &rects, 0, Dir::Down), Some(1));
        assert_eq!(zoned_next(&s, &rects, 1, Dir::Down), Some(2));
        assert_eq!(zoned_next(&s, &rects, 2, Dir::Down), Some(3));
        assert_eq!(zoned_next(&s, &rects, 3, Dir::Up), Some(2));
    }

    #[test]
    fn focus_survives_virtual_rows_changing_registration_order() {
        let wanted = egui::Id::new("wanted");
        let other = egui::Id::new("other");
        STATE.with(|cell| {
            *cell.borrow_mut() = State {
                screen: 99,
                active: true,
                spatial: true,
                idx: 1,
                count: 2,
                ids: vec![other, wanted],
                rects: vec![rect(0.0, 0.0), rect(100.0, 0.0)],
                zones: vec![Some(2), Some(2)],
                ..Default::default()
            }
        });
        begin(&[RemoteKey::Ok], 99, false, false, true);
        let ctx = egui::Context::default();
        let mut activated = None;
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                for id in [wanted, other] {
                    let r = ui.interact(rect(0.0, 0.0), id, egui::Sense::click());
                    if clicked(ui, &r) {
                        activated = Some(id);
                    }
                }
            });
        });
        assert_eq!(activated, Some(wanted));
        assert_eq!(index(), Some(0));
        end();
    }

    #[test]
    fn request_id_survives_next_begin_even_before_control_existed() {
        let other = egui::Id::new("first-control");
        let target = egui::Id::new("late-control");
        let ctx = egui::Context::default();
        // Frame 1 registers only `other`; caller requests `target` before frame 2.
        begin(&[], 77, false, false, true);
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                let r = ui.interact(rect(0.0, 0.0), other, egui::Sense::click());
                let _ = clicked(ui, &r);
            });
        });
        end();
        request_id(target);
        begin(&[RemoteKey::Ok], 77, false, false, true);
        let mut hit = None;
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                for (x, id) in [(0.0, other), (120.0, target)] {
                    let r = ui.interact(rect(x, 0.0), id, egui::Sense::click());
                    if clicked(ui, &r) {
                        hit = Some(id);
                    }
                }
            });
        });
        end();
        assert_eq!(hit, Some(target));
    }
}
