/**
 * @eco/blueprint — validation des Blueprints (docs/BLUEPRINT_SPEC.md).
 *   1. structure       validateStructure / validateBlueprint
 *   2. cohérence       validateConsistency / validateBlueprint
 *   3. code réel       checkCode (avec une sonde : nodeProbe, memoryProbe, Tauri…)
 */
export * from './validate.ts';
export * from './code.ts';
export * from './migrate.ts';
export { globToRegExp } from './glob.ts';
export { BLUEPRINT_FORMAT, BlueprintV1Schema, blueprintJsonSchema, type BlueprintV1 } from '@eco/contracts';
