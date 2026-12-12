import type { NextConfig } from "next";
const config: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: { "/setup": ["./supabase/migrations/**"], "/settings": ["./supabase/migrations/**"], "/api/jobs/migrate": ["./supabase/migrations/**"] },
};
export default config;
