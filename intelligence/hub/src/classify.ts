import { maxSensitivity, type Sensitivity } from '@eco/contracts';
import { containsSecret } from '@eco/core';
import type { AIPart } from './types.ts';

export interface Classification {
  level: Sensitivity;
  /** Pourquoi ce niveau : affiché à l'utilisateur, jamais le contenu lui-même. */
  reasons: string[];
}

const PERSONAL: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, 'adresse e-mail'],
  [/(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/, 'numéro de téléphone'],
  [/\+\d{1,3}[\s.-]?\d{2,4}(?:[\s.-]?\d{2,4}){2,4}\b/, 'numéro de téléphone'],
  [/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/, 'IBAN'],
  [/\b[12]\s?\d{2}\s?(?:0[1-9]|1[0-2])\s?(?:\d{2}|2[AB])\s?\d{3}\s?\d{3}(?:\s?\d{2})?\b/, 'numéro de sécurité sociale'],
];

/** Numéro de carte bancaire : 13 à 19 chiffres qui passent le contrôle de Luhn. */
function hasCardNumber(text: string): boolean {
  for (const m of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const digits = m[0].replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    if (digits.length >= 13 && sum % 10 === 0) return true;
  }
  return false;
}

/**
 * Sensibilité d'une demande : le maximum de tout ce qu'elle contient.
 * - un secret (clé API, mot de passe…) → « secret » : rien ne part ;
 * - une donnée personnelle (e-mail, téléphone, IBAN, carte, n° de sécurité sociale) → « confidential » ;
 * - sinon, la sensibilité déclarée de chaque morceau, jamais en dessous de celle du projet
 *   (`projectLevel`, réglée dans la politique de l'IA) : un morceau marqué « interne » d'un projet
 *   confidentiel est confidentiel. Seules les consignes génériques, marquées « public », gardent
 *   leur niveau. Un morceau sans niveau déclaré prend celui du projet.
 */
export function classify(parts: readonly AIPart[], projectLevel: Sensitivity = 'internal'): Classification {
  let level: Sensitivity = 'public';
  const reasons = new Set<string>();
  for (const part of parts) {
    const where = part.label ? ` (${part.label})` : '';
    const declared = part.sensitivity === 'public' ? 'public' : maxSensitivity(part.sensitivity ?? projectLevel, projectLevel);
    level = maxSensitivity(level, declared);
    if (part.sensitivity && part.sensitivity !== 'public' && part.sensitivity !== 'internal') reasons.add(`donnée marquée « ${part.sensitivity} »${where}`);
    else if (declared !== 'public' && declared !== 'internal') reasons.add(`données ${SENSITIVITY_LABELS[declared]} du projet${where}`);
    if (containsSecret(part.text)) {
      level = 'secret';
      reasons.add(`secret détecté${where}`);
      continue;
    }
    for (const [re, what] of PERSONAL) {
      if (re.test(part.text)) {
        level = maxSensitivity(level, 'confidential');
        reasons.add(`${what}${where}`);
      }
    }
    if (hasCardNumber(part.text)) {
      level = maxSensitivity(level, 'confidential');
      reasons.add(`numéro de carte bancaire${where}`);
    }
  }
  if (!reasons.size) reasons.add(level === 'public' ? 'données publiques' : 'données internes au projet');
  return { level, reasons: [...reasons] };
}

export const SENSITIVITY_LABELS: Record<Sensitivity, string> = {
  public: 'publiques',
  internal: 'internes',
  confidential: 'confidentielles',
  secret: 'secrètes',
};
