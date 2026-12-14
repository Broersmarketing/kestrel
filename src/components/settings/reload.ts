/** Reloads the page. A separate module so tests can replace it. */
export function reloadApp(): void {
  window.location.reload();
}
