// Instance unique du chargeur des modules créés avec Forge Builder (Forge Core, ADR-108).
import { createBuilderHost, discoverBuilderModules } from './builder-modules.ts';
import { localUserGate } from './control.ts';
import { appStorage } from './platform.ts';

export const builderHost = createBuilderHost({ modules: discoverBuilderModules(), storage: appStorage(), gate: localUserGate });
