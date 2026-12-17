import type { NextConfig } from "next";

/** Backend Python (FastAPI). Khi không đặt BACKEND_URL, Next proxy sang cổng 8000 cùng máy. */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Một cổng duy nhất cho cả UI lẫn API → chạy sau tunnel/reverse-proxy chỉ cần mở 1 địa chỉ (HTTPS cho camera).
  async rewrites() {
    return ["api", "snapshots", "alerts", "branding"].map((p) => ({
      source: `/${p}/:path*`,
      destination: `${BACKEND_URL}/${p}/:path*`,
    }));
  },
};

export default nextConfig;
