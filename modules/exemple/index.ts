import type { BuilderModule } from "../contract.ts";

/** Compteur d’exemple : Un petit module créé avec Forge Builder : il compte ses utilisations et garde le total dans son propre stockage. */
export interface Api {
  /** Compte une utilisation et renvoie le total. */
  compter(): Promise<number>;
}

const module: BuilderModule<Api> = {
  setup(ctx) {
    ctx.log('prêt');
    return {
      async compter() {
        const total = Number((await ctx.storage.get('total')) ?? 0) + 1;
        await ctx.storage.set('total', total);
        ctx.emit('compte', { total });
        return total;
      },
    };
  },
};

export default module;
