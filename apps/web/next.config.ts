import path from "node:path";
import type { NextConfig } from "next";
import "./env";

const securityHeaders = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
    reactStrictMode: true,
    poweredByHeader: false,
    // Pin the root so a stray lockfile in a parent directory cannot change it.
    turbopack: { root: path.resolve(__dirname) },
    images: {
        remotePatterns: [{ protocol: "https", hostname: "media.formula1.com" }],
    },
    async headers() {
        return [{ source: "/(.*)", headers: securityHeaders }];
    },
};

export default nextConfig;
