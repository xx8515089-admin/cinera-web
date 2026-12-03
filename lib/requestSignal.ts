// Some mobile browsers support AbortController but lack the static signal helpers.
export function requestSignal(timeoutMs: number, parent?: AbortSignal): AbortSignal {
  if (parent?.aborted) return parent;
  if (typeof AbortSignal.timeout === "function" && (!parent || typeof AbortSignal.any === "function")) {
    const deadline = AbortSignal.timeout(timeoutMs);
    return parent ? AbortSignal.any([parent, deadline]) : deadline;
  }

  const controller = new AbortController();
  const cancel = () => {
    clearTimeout(timer);
    controller.abort(parent?.reason);
  };
  const timer = setTimeout(() => {
    parent?.removeEventListener("abort", cancel);
    controller.abort(new DOMException("Request timed out.", "TimeoutError"));
  }, timeoutMs);
  parent?.addEventListener("abort", cancel, {once: true});
  return controller.signal;
}
