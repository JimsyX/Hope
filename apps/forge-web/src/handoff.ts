import type { AnswerValue } from '@eco/core';

/**
 * Passage de relais entre la création rapide et le questionnaire complet :
 * « Toutes les questions » reprend ce que Forge a déjà compris, au lieu de repartir de zéro.
 * Rien n'est écrit sur le disque ; la valeur ne sert qu'une fois.
 */
let pending: Record<string, AnswerValue> | null = null;

export function handOff(answers: Record<string, AnswerValue>): void {
  pending = { ...answers };
}

/** Lit le relais sans l'effacer (un rendu peut être rejoué) ; {@link clearHandOff} l'efface ensuite. */
export function peekHandOff(): Record<string, AnswerValue> | undefined {
  return pending ? { ...pending } : undefined;
}

export function clearHandOff(): void {
  pending = null;
}
