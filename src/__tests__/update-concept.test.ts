import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { KnowledgeDB } from "../db.js";
import { createConcept, updateConcept } from "../tools.js";
import { embed } from "../embeddings.js";
import fs from "fs";
import path from "path";
import os from "os";

vi.mock("../embeddings.js", () => ({
  embed: vi.fn(async () => {
    const embedding = new Float32Array([1, 0, 0]);
    return Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength);
  }),
  embeddingText: vi.fn((name: string, kind: string, summary: string) =>
    `${kind}: ${name} — ${summary}`
  ),
  findTopK: vi.fn(),
}));

let db: KnowledgeDB;
let tmpDir: string;

function insertTestNode(
  id: string,
  overrides: Partial<{
    name: string;
    kind: string;
    summary: string;
    parent_id: string | null;
  }> = {}
): void {
  db.insertNode({
    id,
    name: overrides.name ?? id,
    kind: overrides.kind ?? "feature",
    summary: overrides.summary ?? `Summary for ${id}`,
    parent_id: overrides.parent_id ?? null,
    created_by_task: null,
    embedding: null,
  });
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "megamemory-update-concept-test-"));
  db = new KnowledgeDB(path.join(tmpDir, "knowledge.db"));
  vi.mocked(embed).mockClear();
});

afterEach(() => {
  db.close();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (err) {
    // On Windows libsql may keep the database file handle after close().
    if ((err as NodeJS.ErrnoException).code !== "EBUSY") throw err;
  }
});

describe("updateConcept tool", () => {
  it("reparents a root concept under another concept", async () => {
    insertTestNode("new-root", { name: "New Root", kind: "module" });
    insertTestNode("old-root", { name: "Old Root", kind: "module" });

    await updateConcept(db, {
      id: "old-root",
      changes: { parent_id: "new-root" },
    });

    expect(db.getNode("old-root")!.parent_id).toBe("new-root");
    expect(db.getChildren("new-root").map((node) => node.id)).toContain("old-root");
    expect(db.getRootNodes().map((node) => node.id)).not.toContain("old-root");
  });

  it("sets parent_id to null to make the concept a root", async () => {
    insertTestNode("parent");
    insertTestNode("child", { parent_id: "parent" });

    await updateConcept(db, {
      id: "child",
      changes: { parent_id: null },
    });

    expect(db.getNode("child")!.parent_id).toBeNull();
    expect(db.getRootNodes().map((node) => node.id)).toContain("child");
  });

  it("treats empty string parent_id as omitted and keeps the current parent", async () => {
    insertTestNode("parent");
    insertTestNode("child", { parent_id: "parent" });

    await updateConcept(db, {
      id: "child",
      changes: { summary: "Updated summary", parent_id: "" },
    });

    const node = db.getNode("child")!;
    expect(node.summary).toBe("Updated summary");
    expect(node.parent_id).toBe("parent");
  });

  it("rejects a non-existent parent without changing the node", async () => {
    insertTestNode("old-root");

    await expect(
      updateConcept(db, {
        id: "old-root",
        changes: { parent_id: "missing-parent" },
      })
    ).rejects.toThrow('Parent concept "missing-parent" does not exist.');

    expect(db.getNode("old-root")!.parent_id).toBeNull();
  });

  it("rejects setting a concept as its own parent", async () => {
    insertTestNode("node-a");

    await expect(
      updateConcept(db, {
        id: "node-a",
        changes: { parent_id: "node-a" },
      })
    ).rejects.toThrow('Concept "node-a" cannot be its own parent.');

    expect(db.getNode("node-a")!.parent_id).toBeNull();
  });

  it("rejects reparenting under a descendant (cycle)", async () => {
    insertTestNode("root");
    insertTestNode("child", { parent_id: "root" });
    insertTestNode("grandchild", { parent_id: "child" });

    await expect(
      updateConcept(db, {
        id: "root",
        changes: { parent_id: "grandchild" },
      })
    ).rejects.toThrow(
      'Cannot set parent of "root" to "grandchild": it would create a cycle.'
    );

    expect(db.getNode("root")!.parent_id).toBeNull();
  });

  it("refreshes the stored embedding when only the kind changes", async () => {
    const { id } = await createConcept(db, {
      name: "Auth",
      kind: "feature",
      summary: "Validates tokens",
    });
    const updatedEmbedding = Buffer.from(new Float32Array([0, 1, 0]).buffer);
    vi.mocked(embed).mockResolvedValueOnce(updatedEmbedding);

    await updateConcept(db, { id, changes: { kind: "module" } });

    expect(embed).toHaveBeenLastCalledWith("module: Auth — Validates tokens");
    expect(db.getAllActiveNodesWithEmbeddings()).toMatchObject([
      { id, kind: "module", embedding: updatedEmbedding },
    ]);
  });

  it("does not regenerate embedding when only parent_id changes", async () => {
    insertTestNode("new-root");
    insertTestNode("old-root");

    await updateConcept(db, {
      id: "old-root",
      changes: { parent_id: "new-root" },
    });

    expect(embed).not.toHaveBeenCalled();
  });

  it("regenerates embedding when name changes together with parent_id", async () => {
    insertTestNode("new-root");
    insertTestNode("old-root", { name: "Old Root", summary: "Old summary" });

    await updateConcept(db, {
      id: "old-root",
      changes: { name: "Renamed Root", parent_id: "new-root" },
    });

    expect(embed).toHaveBeenCalledTimes(1);
    const node = db.getNode("old-root")!;
    expect(node.parent_id).toBe("new-root");
    expect(node.name).toBe("Renamed Root");
  });
});
