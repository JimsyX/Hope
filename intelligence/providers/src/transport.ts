import type { Sensitivity } from '@eco/contracts';

export interface HttpRequest {
  method: 'GET' | 'POST';
  /** Chemin relatif au moteur : « /api/chat », « /v1/models »… */
  path: string;
  body?: unknown;
  signal?: AbortSignal;
  /** Pour un backend qui revérifie (desktop) : autorisation à usage unique et sensibilité déclarée. */
  grant?: string;
  sensitivity?: Sensitivity;
}

export interface HttpResponse {
  status: number;
  text: string;
}

/**
 * Comment joindre un moteur. Web : `fetch` direct vers la machine locale.
 * Desktop : le backend Rust (adresses et chemins autorisés fixés côté Rust, clés jamais dans la page).
 */
export type HttpTransport = (request: HttpRequest) => Promise<HttpResponse>;

export class ProviderError extends Error {
  override name = 'ProviderError';
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Un moteur « local » doit vraiment être sur cette machine : sinon les données partiraient ailleurs. */
export function assertLoopback(baseUrl: string): URL {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ProviderError(`adresse non valable : ${baseUrl}`);
  if (!LOOPBACK.has(url.hostname)) throw new ProviderError(`un moteur local doit être sur cette machine (localhost), pas sur « ${url.hostname} »`);
  return url;
}

/** Transport `fetch` (navigateur, Node). Pour un moteur local, l'adresse doit être locale. */
export function fetchTransport(baseUrl: string, options: { local: boolean; fetch?: typeof fetch } = { local: true }): HttpTransport {
  const base = options.local ? assertLoopback(baseUrl) : new URL(baseUrl);
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  return async ({ method, path, body, signal }) => {
    const url = new URL(path.replace(/^\//, ''), base.href.endsWith('/') ? base.href : `${base.href}/`);
    const res = await doFetch(url, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  };
}

/** Appelle et lit une réponse JSON ; une erreur du moteur devient un message lisible. */
export async function callJson(transport: HttpTransport, request: HttpRequest): Promise<unknown> {
  let res: HttpResponse;
  try {
    res = await transport(request);
  } catch (e) {
    if (request.signal?.aborted) throw e;
    throw new ProviderError(`moteur injoignable (${e instanceof Error ? e.message : String(e)})`);
  }
  let data: unknown = null;
  try {
    data = res.text ? JSON.parse(res.text) : null;
  } catch {
    data = null;
  }
  if (res.status < 200 || res.status >= 300) {
    const detail = typeof data === 'object' && data && 'error' in data ? (data as { error: unknown }).error : res.text.slice(0, 200);
    const message = typeof detail === 'object' && detail && 'message' in detail ? String((detail as { message: unknown }).message) : String(detail);
    throw new ProviderError(`le moteur a répondu ${res.status} : ${message}`, res.status);
  }
  return data;
}

/** Disponible = répond correctement en peu de temps ; ne lève jamais d'erreur. */
export async function probe(transport: HttpTransport, path: string, signal?: AbortSignal, timeoutMs = 1500): Promise<boolean> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const res = await transport({ method: 'GET', path, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
