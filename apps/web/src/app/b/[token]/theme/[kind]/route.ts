import { loadPublicTheme } from "@/lib/brand/public-theme";

export const dynamic = "force-dynamic";

/** A document theme file of a confirmed company brand (issue #750). See lib/brand/public-theme.ts: the address is a capability and every failure is the same "not found". */
export async function GET(request: Request, ctx: { params: Promise<{ token: string; kind: string }> }) {
  const { token, kind } = await ctx.params;
  const version = new URL(request.url).searchParams.get("v") ?? "";
  const file = await loadPublicTheme(token, kind, version);
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!file) return notFound();
  return new Response(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `attachment; filename="${file.fileName.replace(/[^\w. -]/g, "_")}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "private, no-store",
    },
  });
}
