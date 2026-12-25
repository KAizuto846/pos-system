// POST /api/sync/push - Receive changes from a peer device
import { NextRequest, NextResponse } from "next/server";
import { applyChanges, type SyncLogEntry } from "@/lib/sync-engine";
import { isSyncAuthorized, readLimitedJson, syncAuthError, SyncRequestError } from "@/lib/sync-request";
import { resolveServerDeviceId } from "@/lib/sync-utils";

interface PushBody {
  changes?: unknown;
  deviceId?: unknown;
}

function isSyncChange(value: unknown): value is SyncLogEntry {
  if (!value || typeof value !== "object") return false;
  const change = value as Partial<SyncLogEntry>;
  return Number.isSafeInteger(change.id)
    && typeof change.deviceId === "string"
    && typeof change.operation === "string"
    && typeof change.entity === "string"
    && Number.isSafeInteger(change.entityId)
    && typeof change.data === "string"
    && (typeof change.timestamp === "string" || change.timestamp instanceof Date)
    && typeof change.synced === "boolean"
    && Number.isSafeInteger(change.syncVersion)
    && (change.eventId === undefined || change.eventId === null || typeof change.eventId === "string");
}

export async function POST(request: NextRequest) {
  try {
    if (!isSyncAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized", detail: syncAuthError(request) }, { status: 401 });
    }

    const body = await readLimitedJson(request, 1024 * 1024) as PushBody;
    const { changes, deviceId } = body;

    if (!changes || !Array.isArray(changes)) {
      return NextResponse.json({ error: "No changes provided" }, { status: 400 });
    }

    if (changes.length > 500) {
      return NextResponse.json({ error: "Maximum 500 changes per request" }, { status: 413 });
    }

    if (!changes.every(isSyncChange)) {
      return NextResponse.json({ error: "Invalid changes payload" }, { status: 400 });
    }

    if (typeof deviceId !== "string" || !deviceId) {
      return NextResponse.json({ error: "deviceId required" }, { status: 400 });
    }

    const myDeviceId = await resolveServerDeviceId();
    const result = await applyChanges(changes, myDeviceId);

    // ADR-0001 §2.7: ACK por identidad de evento. El emisor avanza su cursor
    // solo por los eventos aplicados/saltados; los fallidos se reintentan.
    return NextResponse.json({
      success: result.errors.length === 0,
      applied: result.applied,
      skipped: result.skipped,
      errors: result.errors.length,
      appliedEventIds: result.appliedEventIds,
      skippedEventIds: result.skippedEventIds,
      failed: result.errors.map((e) => ({ eventId: e.eventId, error: e.error })),
    });
  } catch (error) {
    const status = error instanceof SyncRequestError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sync push failed" },
      { status }
    );
  }
}
