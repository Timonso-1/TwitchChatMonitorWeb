import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Verhindert, dass Next.js die Workspace-Root über dem Projekt wählt
  // (z. B. wegen einer package-lock.json im Benutzerverzeichnis).
  outputFileTracingRoot: projectRoot,
  reactStrictMode: true,
  serverExternalPackages: ["@node-rs/argon2", "mysql2"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Ohne Skript-Beschraenkung: Next.js braucht fuer Inline-Skripte Nonces, die
          // hier nicht gesetzt werden. Diese Teile der CSP sind ohne Nebenwirkung.
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
