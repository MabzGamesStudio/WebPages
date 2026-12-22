/** Diagnostics go to the browser console (developer tools). Message text and API keys are never logged. */
export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const cause = e.cause ? `\ncause: ${describeError(e.cause)}` : '';
  return `${e.name}: ${e.message}${cause}${e.stack ? `\n${e.stack}` : ''}`;
}

export function log(level: 'info' | 'warn' | 'error', message: string, detail?: unknown) {
  const out = level === 'info' ? console.info : level === 'warn' ? console.warn : console.error;
  if (detail === undefined) out(`[localAi] ${message}`);
  else out(`[localAi] ${message}`, detail instanceof Error ? describeError(detail) : detail);
}

export function captureGlobalErrors() {
  window.addEventListener('error', (e) => log('error', `Uncaught error: ${e.message}`, e.error));
  window.addEventListener('unhandledrejection', (e) => log('error', 'Unhandled promise rejection', describeError(e.reason)));
}
