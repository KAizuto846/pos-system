// POST /api/sync/ack - Mark local changes as acknowledged by a peer
import { NextRequest, NextResponse } from "next/server";
import { markSynced, markSyncedByEventIds } from "@/lib/sync-engine";
import { isSyncAuthorized, readLimitedJson, syncAuthError, SyncRequestError } from "@/lib/sync-request";

interface AckBody {
  ids?: unknown;
  eventIds?: unknown;
  deviceId?: unknown;
}

export async function POST(request: NextRequest) {
  try {
    if (!isSyncAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized", detail: syncAuthError(request) }, { status: 401 });
    }

    const body = await readLimitedJson(request, 256 * 1024) as AckBody;

    if (typeof body.deviceId !== "string" || !body.deviceId) {
      return NextResponse.json({ error: "deviceId required" }, { status: 400 });
    }

    // ADR-0001 §2.7: ACK por eventId (preferido).
    if (Array.isArray(body.eventIds)) {
      if (body.eventIds.length > 5000) {
        return NextResponse.json({ error: "eventIds must be an array (max 5000)" }, { status: 400 });
      }
      const eventIds = body.eventIds.filter((id): id is string => typeof id === "string" && id.length > 0);
      const marked = await markSyncedByEventIds(eventIds);
      return NextResponse.json({ success: true, marked });
    }

    // Compatibilidad con clientes <= 0.9.74 (ACK por id local de sync_log).
    if (!Array.isArray(body.ids) || body.ids.length > 5000) {
      return NextResponse.json({ error: "ids or eventIds must be an array (max 5000)" }, { status: 400 });
    }

    const ids = body.ids.filter((id): id is number => Number.isSafeInteger(id));
    if (ids.length === 0) {
      return NextResponse.json({ success: true, marked: 0 });
    }

    await markSynced(ids);

    return NextResponse.json({ success: true, marked: ids.length });
  } catch (error) {
    const status = error instanceof SyncRequestError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sync ack failed" },
      { status }
    );
  }
}
