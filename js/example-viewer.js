// Earlier embeds either loaded this module directly or called start() after importing it.
export function start() {
  const url = new URL(location.href);
  const release = "d5ce3781c960";
  if (url.searchParams.get("v") !== release) {
    url.searchParams.set("v", release);
    location.replace(url);
    return;
  }
  const error = document.getElementById("viewer-error");
  document.getElementById("example-loading")?.setAttribute("hidden", "");
  error.textContent = "This preview could not update. Reopen the example from its reading page.";
  error.hidden = false;
}

if (document.querySelector('script[type="module"][src*="example-viewer.js"]')) start();
