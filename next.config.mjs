/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["sharp"],
  // The local stand-in store (.data/) is for development only and must not be bundled into a deploy.
  outputFileTracingExcludes: { "*": [".data/**"] },
};
export default nextConfig;
