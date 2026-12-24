/**
 * 境目のドラッグ。HTML のプレビュー（iframe）の上を通ると、マウスの動きも離したことも枠が受け取ってしまい、
 * こちらに届かない。つかんだ境目が、離すまで全部を受け取るようにする（画面の側でも、その間は枠に渡さない。layout.css）
 */
export function startDrag(e: PointerEvent, axis: "x" | "y", onMove: (e: PointerEvent) => void, onEnd?: () => void) {
  e.preventDefault();
  if (e.button !== 0) return;
  const bar = e.currentTarget as HTMLElement;
  const cls = axis === "x" ? "resizing" : "resizing-y";
  const move = (m: PointerEvent) => (m.buttons === 0 ? end() : onMove(m));
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    bar.removeEventListener("pointermove", move);
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) bar.removeEventListener(t, end);
    document.body.classList.remove(cls);
    onEnd?.();
  };
  bar.setPointerCapture(e.pointerId);
  bar.addEventListener("pointermove", move);
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) bar.addEventListener(t, end);
  document.body.classList.add(cls);
}
