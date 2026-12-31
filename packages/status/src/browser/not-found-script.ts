/**
 * Leads an address that an incident or a maintenance had at Instatus to the page it has here (F50, task 1907): `/<id>`,
 * `/incident/<id>` and `/maintenance/<id>` to `/incidents/<id>`. It runs on `404.html` only.
 *
 * @remarks
 * A page that never was at Instatus has mistyped addresses too, and a word can look like an id. So it goes only where there is
 * a page, and otherwise the reader stays with what `404.html` says.
 */
async function openMovedIncident(): Promise<void> {
  const { statusLive = '' } = document.documentElement.dataset;
  const marked = document.querySelector<HTMLElement>('[data-status-id-pattern]');
  // The page may live in a folder of its host.
  const folder = statusLive.slice(0, statusLive.lastIndexOf('/') + 1);
  const { pathname } = location;
  if (marked === null || !pathname.startsWith(folder)) {
    return;
  }
  const oldPath = new RegExp(
    `^(?:incident/|maintenance/)?(${marked.dataset.statusIdPattern ?? ''})$`,
  );
  const id = oldPath.exec(pathname.slice(folder.length))?.[1];
  if (id === undefined) {
    return;
  }
  const address = `${folder}incidents/${id}`;
  const { ok } = await fetch(address);
  if (ok) {
    location.replace(address);
  }
}

openMovedIncident().catch(() => {
  // Without an answer the reader stays here, where the links to the other pages are.
});
