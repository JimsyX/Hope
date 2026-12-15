// Règles du relais IA de Hope : code pur, sans réseau, donc testable.
// La clé API ne quitte jamais le serveur ; le navigateur n'envoie que la requête.

export const RELAY_PATH = '/api/hope/generate';
export const MAX_BODY_BYTES = 256 * 1024;
export const ALLOWED_MODELS: readonly string[] = ['gemini-3-flash-preview'];

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export interface RelayRequest {
  model: string;
  contents: unknown;
  config?: Record<string, unknown>;
}

export type Verdict = { ok: true } | { ok: false; status: number; error: string };

/** Qui a le droit d'appeler le relais : la machine locale, depuis la même origine. */
export function checkCaller(input: {
  remoteAddress: string | undefined;
  origin: string | undefined;
  host: string | undefined;
  allowRemote: boolean;
}): Verdict {
  if (!input.allowRemote && !LOOPBACK.has(input.remoteAddress ?? '')) {
    return { ok: false, status: 403, error: 'relais réservé à la machine locale' };
  }
  // Un autre site ouvert dans le navigateur ne doit pas pouvoir utiliser la clé.
  if (input.origin) {
    let originHost: string;
    try {
      originHost = new URL(input.origin).host;
    } catch {
      return { ok: false, status: 403, error: 'origine invalide' };
    }
    if (originHost !== input.host) return { ok: false, status: 403, error: 'origine refusée' };
  }
  return { ok: true };
}

/** Valide le contenu de la requête ; refuse tout ce qui n'est pas attendu. */
export function parseRelayRequest(raw: string): { ok: true; value: RelayRequest } | { ok: false; status: number; error: string } {
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return { ok: false, status: 413, error: 'requête trop grande' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: 'JSON invalide' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, status: 400, error: 'objet attendu' };
  const { model, contents, config } = data as Record<string, unknown>;
  if (typeof model !== 'string' || !ALLOWED_MODELS.includes(model)) {
    return { ok: false, status: 400, error: 'modèle non autorisé' };
  }
  if (contents === undefined) return { ok: false, status: 400, error: 'contents manquant' };
  if (config !== undefined && (typeof config !== 'object' || config === null || Array.isArray(config))) {
    return { ok: false, status: 400, error: 'config invalide' };
  }
  // Seules les options utilisées par Hope passent : pas d'outils, pas d'URL arbitraire.
  const allowed = ['systemInstruction', 'responseMimeType', 'responseSchema', 'temperature'];
  const cleanConfig: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((config ?? {}) as Record<string, unknown>)) {
    if (!allowed.includes(k)) return { ok: false, status: 400, error: `option non autorisée : ${k}` };
    cleanConfig[k] = v;
  }
  return { ok: true, value: { model, contents, config: cleanConfig } };
}
