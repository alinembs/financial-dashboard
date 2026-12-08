import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";

describe("ambiente de testes", () => {
  it("roda vitest com IndexedDB falso", () => {
    expect(typeof indexedDB.open).toBe("function");
  });
});
