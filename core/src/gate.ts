/**
 * Porte d'autorisation : le cœur demande la permission avant toute action sensible,
 * sans savoir qui décide. Forge Control fournit l'implémentation réelle ;
 * le cœur reste ainsi indépendant de Control, de l'interface et de la plateforme.
 */

export interface GateRequest {
  /** Type de permission (ex. « deps.install », « fs.delete », « data.migrate »). */
  kind: string;
  /** Ce qui est touché (identifiant de module, de projet, chemin…). */
  target: string;
  /** Raison lisible par un humain, affichée dans la demande d'approbation. */
  reason: string;
  /** Détails utiles à la décision (versions, éléments concernés…). Jamais de secret. */
  details?: Record<string, unknown>;
  /**
   * L'action sera effectuée plus tard par le backend, qui consommera lui-même l'autorisation :
   * la porte renvoie alors un jeton à usage unique au lieu de l'utiliser tout de suite.
   */
  consumeLater?: boolean;
}

export interface Gate {
  /**
   * Se résout si l'action est autorisée (éventuellement après approbation), sinon rejette.
   * Peut renvoyer un jeton d'autorisation à usage unique, que le backend consommera
   * lui-même au moment d'agir (desktop : envoi vers une IA distante).
   */
  authorize(request: GateRequest): Promise<string | void>;
}

/** Refus d'une porte : l'action n'a pas eu lieu. */
export class GateRefusedError extends Error {
  constructor(
    message: string,
    readonly request: GateRequest,
    readonly reason: 'denied' | 'rejected' | 'expired' = 'denied',
  ) {
    super(message);
    this.name = 'GateRefusedError';
  }
}

/** Porte ouverte : tout est autorisé. Uniquement pour les tests et les usages sans Control. */
export const openGate: Gate = { authorize: async () => {} };
