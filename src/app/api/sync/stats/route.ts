import { NextResponse } from "next/server";
import { getSyncStats } from "@/lib/sync-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const stats = await getSyncStats();
    return NextResponse.json(stats);
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sync stats failed" },
      { status: 500 }
    );
  }
}
