import { describe, it, expect } from "vitest";
import { createLongMemoryProvider } from "../longmemory.js";

describe("LongMemory provider (optional)", () => {
  it("ingests and recalls through the official longmemory package", async () => {
    const provider = await createLongMemoryProvider({ user_id: "alice" });

    try {
      const ingested = await provider.ingest("I prefer TypeScript");
      expect(ingested.id).toMatch(/^node:/);

      const recalled = await provider.recall("What language?");
      expect(recalled.query).toBe("What language?");
      expect(recalled.matches.length).toBeGreaterThan(0);
      expect(recalled.matches[0].id).toMatch(/^node:/);
      expect(recalled.matches[0].text).toContain("TypeScript");
      expect(recalled.matches[0].score).toBeGreaterThan(0);
      expect(recalled.context).toContain("TypeScript");
    } finally {
      await provider.close();
    }
  });

  it("rejects empty input before calling LongMemory", async () => {
    const provider = await createLongMemoryProvider({ user_id: "alice" });

    try {
      await expect(provider.ingest("   ")).rejects.toThrow(/empty text/i);
      await expect(provider.recall("")).rejects.toThrow(/empty query/i);
    } finally {
      await provider.close();
    }
  });
});
