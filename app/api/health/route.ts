export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    status: "ok",
    service: "twiggy-genie",
    version: "0.1.0",
    timestamp: new Date().toISOString(),
  });
}
