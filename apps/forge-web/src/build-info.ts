// Le commit à partir duquel CETTE application a été construite (Forge Core, 12e, ADR-110).
// Il sert à savoir si une amélioration fusionnée est « installée » : l'application la contient-elle ?
// Vide si inconnu (construction hors d'un dépôt Git, tests).
export const BUILD_COMMIT: string = typeof __FORGE_COMMIT__ === 'string' && /^[0-9a-f]{40}$/.test(__FORGE_COMMIT__) ? __FORGE_COMMIT__ : '';
