import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { networkInterfaces } from "node:os";

// Sonner inserts its package stylesheet without a nonce. Authorize only that exact CSS.
const configRequire = createRequire(`${process.cwd()}/package.json`);
const sonnerSource = readFileSync(configRequire.resolve("sonner"), "utf8");
const insertedStyle = sonnerSource
  .split("\n")
  .find((line) => line.startsWith("__insertCSS("));
if (!insertedStyle)
  throw new Error("Verify Sonner's stylesheet integration before building.");
const sonnerCss: string = JSON.parse(
  insertedStyle.slice("__insertCSS(".length, -2),
);
const sonnerStyleHash = createHash("sha256").update(sonnerCss).digest("base64");
const developmentHosts = Object.values(networkInterfaces()).flatMap((addresses) =>
  (addresses || []).filter((address) => address.family === "IPv4" && !address.internal).map((address) => address.address),
);

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", ...new Set(developmentHosts)],
  distDir: process.env.ALMA_NEXT_DIST_DIR || ".next",
  env: { SONNER_CSP_STYLE_HASH: sonnerStyleHash },
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    agentFeedback: true,
    cpus: 4,
  },
  // Strict per-request script nonces require dynamic rendering; cached shells cannot reuse a nonce.
  cacheComponents: false,
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
