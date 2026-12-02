const { createHash } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");

// The iframe loads its scripts and stylesheet with relative URLs. Version the
// whole directory so a cached script cannot be paired with a newer player.
const storyDir = path.join(__dirname, "public", "story");
const storyHash = createHash("sha256");
for (const name of readdirSync(storyDir).sort()) {
  storyHash.update(name).update("\0").update(readFileSync(path.join(storyDir, name)));
}
const storyBase = "/story/" + storyHash.digest("hex").slice(0, 16);

/** @type {import('next').NextConfig} */
module.exports = {
  env: { STORY_PLAYER_ENTRY: storyBase + "/index.html" },
  async rewrites() {
    return [{
      source: storyBase + "/:asset",
      destination: "/story/:asset",
    }, {
      source: "/:page(discover|play|more|search|characters|detail|me|store|my-list|for-you)/:rest*",
      destination: "/",
    }];
  },
  allowedDevOrigins: ["10.0.0.49"],
};
