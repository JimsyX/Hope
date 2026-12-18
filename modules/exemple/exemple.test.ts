import { describe, expect, it } from 'vitest';
import { testContext } from "../contract.ts";
import module from './index.ts';

describe("Compteur d’exemple", () => {
  it('compte et garde le total dans son propre stockage', async () => {
    const ctx = testContext("builder.exemple");
    const api = await module.setup(ctx);
    expect(await api.compter()).toBe(1);
    expect(await api.compter()).toBe(2);
    expect(ctx.events).toEqual([
      { event: "builder.exemple:compte", payload: { total: 1 } },
      { event: "builder.exemple:compte", payload: { total: 2 } },
    ]);
  });
});
