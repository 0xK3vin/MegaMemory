/**
 * Optional LongMemory provider.
 *
 * This adapter is deliberately lazy: `longmemory` is an optional dependency and
 * is only imported when `createLongMemoryProvider()` is called. The default
 * MegaMemory path never loads it.
 */

export interface LongMemoryOptions {
  store?: "sqlite";
  db_path?: string;
  tenant_id?: string;
  user_id?: string;
}

export interface LongMemoryIngestResult {
  id: string;
  raw: unknown;
}

export interface LongMemoryRecallMatch {
  id: string;
  text: string;
  score: number;
}

export interface LongMemoryRecallResult {
  query: string;
  matches: LongMemoryRecallMatch[];
  context: string;
  raw: unknown;
}

interface LongMemoryNode {
  id?: unknown;
  content?: {
    raw?: unknown;
    summary?: unknown;
  };
}

interface LongMemoryRecallItem {
  node?: LongMemoryNode;
  score?: unknown;
}

interface LongMemoryInstance {
  ingest(input: { user_id: string; text: string }): Promise<unknown>;
  recall(input: { text: string; mode: string }): Promise<unknown>;
  close(): Promise<void>;
}

interface LongMemoryModule {
  createMemory(options?: LongMemoryOptions): Promise<LongMemoryInstance>;
}

interface IngestResponse {
  node?: LongMemoryNode;
  nodes?: LongMemoryNode[];
}

interface RecallResponse {
  items?: LongMemoryRecallItem[];
  context?: { text?: unknown };
}

function asNodeId(node: LongMemoryNode | undefined): string | undefined {
  return typeof node?.id === "string" ? node.id : undefined;
}

function asText(node: LongMemoryNode | undefined): string {
  const raw = node?.content?.raw;
  if (typeof raw === "string") return raw;
  const summary = node?.content?.summary;
  return typeof summary === "string" ? summary : "";
}

export class LongMemoryProvider {
  private constructor(
    private readonly memory: LongMemoryInstance,
    private readonly defaultUserId: string
  ) {}

  static async create(
    options: LongMemoryOptions = {}
  ): Promise<LongMemoryProvider> {
    const { createMemory } = (await import(
      "longmemory"
    )) as unknown as LongMemoryModule;
    const memory = await createMemory(options);
    return new LongMemoryProvider(memory, options.user_id ?? "default");
  }

  async ingest(text: string, userId?: string): Promise<LongMemoryIngestResult> {
    if (!text || text.trim().length === 0) {
      throw new Error("Cannot ingest empty text.");
    }

    const raw = await this.memory.ingest({
      user_id: userId ?? this.defaultUserId,
      text,
    });
    const response = raw as IngestResponse;
    const id =
      asNodeId(response.node) ?? asNodeId(response.nodes?.[0]) ?? "";

    return { id, raw };
  }

  async recall(text: string, mode = "strict"): Promise<LongMemoryRecallResult> {
    if (!text || text.trim().length === 0) {
      throw new Error("Cannot recall with an empty query.");
    }

    const raw = await this.memory.recall({ text, mode });
    const response = raw as RecallResponse;
    const matches: LongMemoryRecallMatch[] = [];

    for (const item of response.items ?? []) {
      const id = asNodeId(item.node);
      if (!id) continue;
      matches.push({
        id,
        text: asText(item.node),
        score: typeof item.score === "number" ? item.score : 0,
      });
    }

    return {
      query: text,
      matches,
      context:
        typeof response.context?.text === "string"
          ? response.context.text
          : "",
      raw,
    };
  }

  async close(): Promise<void> {
    await this.memory.close();
  }
}

export async function createLongMemoryProvider(
  options: LongMemoryOptions = {}
): Promise<LongMemoryProvider> {
  return LongMemoryProvider.create(options);
}
