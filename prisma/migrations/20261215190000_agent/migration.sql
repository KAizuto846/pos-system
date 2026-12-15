-- Agente de IA propio del POS (DISENO-MEJORAS-13 §5). Aditiva.
CREATE TABLE "agent_conversations" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'app',
  "phone_hash" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);
CREATE INDEX "agent_conversations_user_id_updated_at_idx" ON "agent_conversations"("user_id", "updated_at");

CREATE TABLE "agent_messages" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "conversation_id" INTEGER NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL DEFAULT '',
  "tool_name" TEXT NOT NULL DEFAULT '',
  "tool_args" TEXT NOT NULL DEFAULT '',
  "tool_result_summary" TEXT NOT NULL DEFAULT '',
  "tokens" INTEGER NOT NULL DEFAULT 0,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "agent_messages_conversation_id_created_at_idx" ON "agent_messages"("conversation_id", "created_at");
