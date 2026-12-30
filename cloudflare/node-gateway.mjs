// Cloudflare edge gateway. Native PDF/OCR/Sharp/Canvas and PostgreSQL stay on Vercel Node.js.
// Never forward to a user-supplied origin or accept a Host override.
const NODE_ORIGIN = "https://leaflet-review-app.vercel.app";

export default {
  async fetch(request) {
    const incoming = new URL(request.url);
    const upstream = new URL(NODE_ORIGIN);
    if (incoming.hostname === upstream.hostname) {
      return new Response("Invalid edge gateway configuration", { status: 500 });
    }
    upstream.pathname = incoming.pathname;
    upstream.search = incoming.search;

    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("x-forwarded-host");
    headers.delete("x-forwarded-proto");
    headers.delete("x-forwarded-for");
    headers.delete("cf-connecting-ip");
    headers.delete("true-client-ip");
    headers.delete("x-real-ip");
    headers.delete("forwarded");

    // Keep cookies, authorization and request body intact for existing Next.js auth/CSRF.
    // Redirects are passed through rather than following them at the edge.
    const response = await fetch(new Request(upstream, {
      method: request.method,
      headers,
      body: request.body,
      duplex: "half",
      redirect: "manual",
    }));
    return response;
  },
};
