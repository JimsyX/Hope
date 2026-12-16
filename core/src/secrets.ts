// Détection et masquage des secrets : utilisé par le journal de Control,
// la validation des Blueprints et tout ce qui écrit des données hors de l'application.

const PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{35}/g, // Google
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g, // OpenAI, Anthropic…
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  // « clé = valeur » ; une référence « secret://… » n'est pas une valeur et n'est pas masquée.
  /\b(api[_-]?key|secret|token|password|mot[_ ]de[_ ]passe)(\s*[:=]\s*)("?)(?!\/\/)[^\s"',;]{4,}\3/gi,
];

export const MASK = '[masqué]';

export function redact(text: string): string {
  let out = text;
  for (const re of PATTERNS) {
    out = out.replace(re, (match, ...groups: unknown[]) => {
      // Pour « clé = valeur », on garde le nom et on masque la valeur.
      if (typeof groups[0] === 'string' && typeof groups[1] === 'string' && /[:=]/.test(groups[1])) {
        return `${groups[0]}${groups[1]}${MASK}`;
      }
      return /^(bearer|basic)\s/i.test(match) ? `${match.split(/\s+/)[0]} ${MASK}` : MASK;
    });
  }
  return out;
}

/** Vrai si le texte semble contenir un secret. */
export const containsSecret = (text: string): boolean => redact(text) !== text;
