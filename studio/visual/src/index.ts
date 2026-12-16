/**
 * @eco/visual-studio — le Visual Studio, sans interface.
 *   graph.ts   Blueprint → graphe (vue, rien d'autre)
 *   edits.ts   modification visuelle → nouveau Blueprint (pure, vérifiée)
 *   layout.ts  disposition automatique et déterministe (une bande par couche)
 *   draft.ts   application au brouillon partagé avec le Code Studio, annulation, validateur
 */
export * from './graph.ts';
export * from './edits.ts';
export * from './layout.ts';
export * from './draft.ts';
