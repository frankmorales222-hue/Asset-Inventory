// Keep keyboard focus inside an open panel and return it to the invoking control.
export function manageDialogs(root, layer) {
  let dialog, previous;
  const app = root.querySelector(".app");
  const controls = () => [...dialog.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
    .filter((el) => el.getClientRects().length);
  const observer = new MutationObserver(() => {
    const next = layer.querySelector('[role="dialog"]');
    if (next === dialog) return;
    if (next) {
      if (!dialog && !layer.contains(document.activeElement)) previous = document.activeElement;
      dialog = next;
      app.inert = true;
      dialog.tabIndex = -1;
      (controls()[0] || dialog).focus();
    } else {
      dialog = null;
      app.inert = false;
      if (previous?.isConnected) previous.focus();
    }
  });
  const onKey = (e) => {
    if (!dialog || e.key !== "Tab") return;
    const list = controls();
    if (!list.length) { e.preventDefault(); dialog.focus(); return; }
    const first = list[0], last = list.at(-1);
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  observer.observe(layer, { childList: true, subtree: true });
  document.addEventListener("keydown", onKey);
  return () => { observer.disconnect(); document.removeEventListener("keydown", onKey); app.inert = false; };
}
