/** @type {import("next").NextConfig} */
const nextConfig = {
  // The launchpad uses pump.fun's SDK, which checks its inputs with instanceof against its own copies
  // of web3.js / spl-token / bn.js. Loading these natively (not bundled) keeps one shared copy of each.
  serverExternalPackages: ["@pump-fun/pump-sdk", "@solana/web3.js", "@solana/spl-token", "bn.js", "@coral-xyz/anchor"],
};
export default nextConfig;
