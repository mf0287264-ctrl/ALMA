import type { Page, Request } from "@playwright/test";

/** WebKit emits native network-cancellation diagnostics as pageerror events.
 * Ignore only URLs whose requests were aborted while their document was leaving;
 * uncaught JavaScript errors and failures in the current document still fail. */
export function watchPageErrors(page: Page): () => string[] {
  const errors: { error: Error; navigating: boolean }[] = [];
  const cancelled = new Set<string>();
  const documents = new WeakMap<Request, number>();
  let document = 0, navigating = false;
  page.on("request", (request) => {
    documents.set(request, document);
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigating = true;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame() && navigating) { document++; navigating = false; }
  });
  page.on("requestfailed", (request) => {
    if (!request.isNavigationRequest() && /cancelled|canceled|ERR_ABORTED|AbortError/i.test(request.failure()?.errorText || "") && (navigating || (documents.get(request) ?? document) < document)) cancelled.add(request.url());
  });
  page.on("pageerror", (error) => errors.push({ error, navigating }));
  return () => errors.filter(({ error, navigating: leavingDocument }) => {
    const protocol = error.name.match(/^(?:EventSource|XMLHttpRequest|Fetch API) cannot load (https?)$/)?.[1];
    if (!protocol || !error.message.endsWith(" due to access control checks.")) return true;
    if (leavingDocument) return false;
    try {
      const url = new URL(`${protocol}:${error.message.replace(/ due to access control checks\.$/, "")}`);
      return !cancelled.has(url.href);
    } catch { return true; }
  }).map(({ error }) => error.message);
}
