import type { NextConfig } from "next";
const config: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: { "/setup": ["./supabase/setup.sql"] },
};
export default config;
