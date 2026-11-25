/**
 * Lightweight zero-dependency static server for local preview of 柴犬撫でシミュレーター.
 * Run: deno run --allow-net --allow-read serve.ts [port]
 */

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const port = Number(Deno.args[0] ?? 8080);

Deno.serve({ port, hostname: "127.0.0.1" }, async (req) => {
  const url = new URL(req.url);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  // Prevent directory traversal outside workspace root
  const normalized = pathname.replace(/\\/g, "/");
  if (normalized.includes("..")) {
    return new Response("Forbidden", { status: 403 });
  }

  const filePath = `.${normalized}`;
  try {
    const data = await Deno.readFile(filePath);
    const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
    return new Response(data, {
      status: 200,
      headers: {
        "content-type": MIME[ext] ?? "application/octet-stream",
        "cache-control": ext === ".webp" ? "public, max-age=3600" : "no-cache",
      },
    });
  } catch {
    return new Response("Not Found", { status: 404 });
  }
});
