import { describeError, log } from './log';

export class HttpError extends Error {
  constructor(
    public status: number,
    public body: string,
    url: string,
  ) {
    super(`HTTP ${status} from ${url}${body ? `: ${body.slice(0, 300)}` : ''}`);
    this.name = 'HttpError';
  }
}

type AddressSpace = 'loopback' | 'local';

/** Which kind of private address a URL points at, if that is knowable from its host name. */
export function addressSpace(url: string): AddressSpace | undefined {
  let host: string;
  try {
    host = new URL(url, location.href).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return undefined;
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host))
    return 'loopback';
  if (
    /^(10\.|192\.168\.|169\.254\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    host.endsWith('.local') ||
    /^f[cd][0-9a-f]{2}:/i.test(host)
  )
    return 'local';
  return undefined;
}

export function connectionHints(url: string): string[] {
  const hints = [
    'Is the server running, and is the address and port correct? Try opening the URL in a browser tab.',
    `The server must allow this page's origin (${location.origin}) through CORS. Ollama: set OLLAMA_ORIGINS="${location.origin}". LM Studio: turn on "Enable CORS" in the server settings.`,
    'From another machine, the server must listen on the network, not only on 127.0.0.1 (Ollama: OLLAMA_HOST=0.0.0.0).',
  ];
  if (location.protocol === 'https:' && url.startsWith('http:')) {
    hints.push(
      addressSpace(url)
        ? 'This page is HTTPS and the server is HTTP. Chrome and Edge allow it only if you accept the "local network access" permission prompt (check Site settings if you blocked it). Firefox and Safari may block it as mixed content.'
        : 'This page is HTTPS and the server is HTTP on a public or unrecognised host name, so the browser blocks it (mixed content). Use an HTTPS URL, or a private IP address or .local name.',
    );
  }
  return hints;
}

/** fetch() that records the request, the outcome and any failure in the settings log. */
export async function request(
  url: string,
  init: RequestInit = {},
  opts: { label?: string; timeoutMs?: number; quiet?: boolean; privateBody?: boolean } = {},
): Promise<Response> {
  const method = init.method ?? 'GET';
  const label = opts.label ?? `${method} ${url}`;
  const shownUrl = opts.privateBody ? url.split('?')[0] : url;
  const started = performance.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = opts.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, opts.timeoutMs)
    : undefined;
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort);
  if (init.signal?.aborted) abort();

  const extra: { targetAddressSpace?: AddressSpace } = {};
  if (location.protocol === 'https:' && url.startsWith('http:')) {
    const space = addressSpace(url);
    if (space) extra.targetAddressSpace = space;
  }

  try {
    const res = await fetch(url, { ...init, ...extra, signal: controller.signal });
    const ms = Math.round(performance.now() - started);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      log(
        opts.quiet ? 'info' : 'error',
        `${label} → ${res.status} ${res.statusText} (${ms} ms)`,
        `${method} ${shownUrl}\n${opts.privateBody ? '(response body hidden: may contain chat text)' : body || '(empty body)'}`,
      );
      throw new HttpError(res.status, body, shownUrl);
    }
    log('info', `${label} → ${res.status} (${ms} ms)`, `${method} ${shownUrl}`);
    return res;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (init.signal?.aborted && !timedOut) throw e; // user pressed Stop
    const reason = timedOut ? `Timed out after ${opts.timeoutMs} ms` : 'Network request failed';
    log(
      opts.quiet ? 'info' : 'error',
      `${label}: ${reason}`,
      [
        `${method} ${shownUrl}`,
        `page origin: ${location.origin}`,
        describeError(e),
        '',
        'Things to check:',
        ...connectionHints(url).map((h) => `- ${h}`),
      ].join('\n'),
    );
    // The browser hides why a request failed (CORS, mixed content, offline all look alike), so list the usual causes.
    throw new Error(
      [`${reason}: ${shownUrl}`, '', 'Things to check:', ...connectionHints(url).map((h) => `- ${h}`)].join('\n'),
      { cause: e },
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Yields complete lines from a streaming response. */
export async function* readLines(res: Response): AsyncGenerator<string> {
  if (!res.body) throw new Error('The server returned no response body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) yield line.trim();
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer.trim();
  } finally {
    reader.cancel().catch(() => {});
  }
}
