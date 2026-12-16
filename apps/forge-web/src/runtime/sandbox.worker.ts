/**
 * Worker dédié du Runtime (une exécution = un worker, détruit ensuite). Il ne contient que le
 * moteur isolé : aucun accès au stockage, aux clés ou à la page de Forge.
 */
import '@eco/runtime/worker';
