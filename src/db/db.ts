import Dexie, { type EntityTable, type Table } from "dexie";
import type { z } from "zod";
import type { Card, Conversation, LearnerError, Placement, readSchema, Review, Sentence, Session, Usage, UserText, Word } from "@/core/types";

export type CacheRow = { key: string; value: unknown; at: number };

export class AppDb extends Dexie {
  words!: EntityTable<Word, "id">;
  sentences!: EntityTable<Sentence, "id">;
  cards!: EntityTable<Card, "id">;
  reviews!: EntityTable<Review, "id">;
  sessions!: EntityTable<Session, "id">;
  texts!: EntityTable<UserText, "id">;
  reads!: Table<z.infer<typeof readSchema>, string>;
  conversations!: EntityTable<Conversation, "id">;
  errors!: EntityTable<LearnerError, "id">;
  placements!: EntityTable<Placement, "id">;
  aiCache!: EntityTable<CacheRow, "key">;
  usage!: EntityTable<Usage, "id">;
  settings!: Table<{ key: string; value: unknown }, string>;

  constructor(name = "satzweise") {
    super(name);
    this.version(1).stores({
      words: "id, rank, status, source",
      sentences: "id, source",
      cards: "id, due, createdAt",
      reviews: "++id, cardId, at",
      sessions: "id, day",
      texts: "id, at",
      reads: "textId",
      conversations: "++id, at",
      errors: "++id, due, at",
      placements: "++id, at",
      aiCache: "key, at",
      usage: "++id, at, sessionId",
      settings: "key",
    });
  }
}
export const db = new AppDb();
