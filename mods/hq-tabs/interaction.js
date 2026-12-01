export function closeTabClick(cx, close) {
  cx.stop_propagation();
  close();
}
