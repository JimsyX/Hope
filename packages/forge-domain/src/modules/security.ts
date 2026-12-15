import type { ModuleDefinition } from '@eco/core';
import { hasTag } from '../blueprint.ts';
import { MANIFESTS } from '../manifests.ts';
import type { Project } from '../types.ts';

export type Severity = 'critique' | 'élevé' | 'moyen' | 'info';

export interface Finding {
  severity: Severity;
  title: string;
  detail: string;
  fix: string;
}

export interface SecretMatch {
  kind: string;
  excerpt: string;
}

export interface ForgeSecurityAPI {
  audit(project: Project): Finding[];
  /** Détecte les secrets (clés d'API, mots de passe…) glissés par erreur dans un contenu. */
  scanSecrets(text: string): SecretMatch[];
  /** Neutralise le HTML d'un texte saisi par un utilisateur. */
  escapeHtml(text: string): string;
}

const SECRET_PATTERNS: [string, RegExp][] = [
  ['Clé privée', /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/g],
  ['Clé AWS', /\bAKIA[0-9A-Z]{16}\b/g],
  ['Clé Google', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Clé Stripe secrète', /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g],
  ['Jeton GitHub', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g],
  ['Clé Anthropic', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g],
  ['Clé d’API (sk-)', /\bsk-(?!ant-)[A-Za-z0-9_-]{32,}\b/g],
  ['Jeton JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ['Mot de passe', /\b(?:password|mot[ _-]?de[ _-]?passe|passwd|pwd)\b\s*[:=]\s*["']?[^\s"',}]{4,}/gi],
];

export function scanSecrets(text: string): SecretMatch[] {
  const out: SecretMatch[] = [];
  for (const [kind, re] of SECRET_PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const s = m[0];
      out.push({ kind, excerpt: s.length > 8 ? `${s.slice(0, 4)}…${s.slice(-2)}` : '…' });
    }
  }
  return out;
}

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => HTML[c] ?? c);

export function audit(project: Project): Finding[] {
  const bp = project.blueprint;
  const t = (tag: string) => hasTag(bp, tag);
  const findings: Finding[] = [];

  for (const s of scanSecrets(JSON.stringify({ answers: bp.answers, content: project.content }))) {
    findings.push({
      severity: 'critique',
      title: `${s.kind} trouvé dans le projet`,
      detail: `Extrait masqué : ${s.excerpt}. Un secret publié peut être utilisé par n’importe qui.`,
      fix: 'Retirez-le du projet et révoquez-le ; Forge Network stockera les secrets dans un coffre séparé.',
    });
  }
  if (t('personal-data') && !project.content.privacyPolicy) {
    findings.push({ severity: 'élevé', title: 'Politique de confidentialité manquante', detail: 'Le projet collecte des données personnelles.', fix: 'Générer la politique et le recueil du consentement avant publication.' });
  }
  if (t('auth')) {
    findings.push({ severity: 'moyen', title: 'Comptes utilisateurs', detail: 'Les identifiants sont une cible privilégiée.', fix: 'Privilégier les passkeys (WebAuthn), limiter les tentatives de connexion.' });
  }
  if (t('payments')) {
    findings.push({ severity: 'moyen', title: 'Paiements', detail: 'Les données bancaires ne doivent jamais transiter par le projet.', fix: 'Utiliser la page de paiement hébergée du prestataire.' });
  }
  if (t('realtime-net')) {
    findings.push({ severity: 'moyen', title: 'Messages réseau', detail: 'Un client peut envoyer des messages trafiqués.', fix: 'Le serveur valide chaque action (jamais de confiance aveugle au client).' });
  }
  if (t('goal:commercial')) {
    const copyleft = bp.technologies.filter((x) => /GPL/.test(x.item.license));
    if (copyleft.length) {
      findings.push({ severity: 'info', title: 'Licences à vérifier', detail: `${copyleft.map((x) => `${x.item.name} (${x.item.license})`).join(', ')}.`, fix: 'Forge utilisera ces briques sous forme de bibliothèques séparées, conformément à leur licence.' });
    }
  }
  const external = bp.technologies.filter((x) => x.item.external);
  if (external.length) {
    findings.push({ severity: 'info', title: 'Services tiers', detail: external.map((x) => x.item.name).join(', '), fix: 'Lire leurs conditions et protéger les clés d’accès.' });
  }
  const order: Severity[] = ['critique', 'élevé', 'moyen', 'info'];
  return findings.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
}

const definition: ModuleDefinition<ForgeSecurityAPI> = {
  manifest: MANIFESTS.security,
  setup: () => ({ audit, scanSecrets, escapeHtml }),
};

export default definition;
