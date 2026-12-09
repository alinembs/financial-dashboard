import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { loadAppReminderData, loadSentLog, markReminderSent } from "./reminderStore";

describe("reminderStore", () => {
  it("poda entradas do histórico com mais de 60 dias ao gravar", async () => {
    await markReminderSent("invoice:a:2026-01-10", "2026-01-05");
    await markReminderSent("invoice:b:2026-03-10", "2026-03-05");
    await markReminderSent("invoice:c:2026-03-20", "2026-03-15");

    const log = await loadSentLog();
    expect(log).toEqual({
      "invoice:b:2026-03-10": "2026-03-05",
      "invoice:c:2026-03-20": "2026-03-15",
    });
  });

  it("não cria o banco do app quando ele ainda não existe", async () => {
    expect(await loadAppReminderData()).toBeNull();
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain("financial-dashboard");
  });
});
