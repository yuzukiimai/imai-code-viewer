/** 左右に分けた差分（.gd-half）で、ドラッグで選べるのを押し始めた側だけにする（両側の文字が混ざらないように）。見た目は git.css の data-side */
export function pickSide(e: MouseEvent) {
  const half = (e.target as HTMLElement).closest(".gd-half");
  if (e.button === 0 && half) (e.currentTarget as HTMLElement).dataset.side = half.nextElementSibling ? "old" : "new";
}
