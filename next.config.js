/** @type {import('next').NextConfig} */
module.exports = {
  async rewrites() {
    return [{
      source: "/:page(discover|play|more|search|characters|detail|me|store|my-list|for-you)/:rest*",
      destination: "/",
    }];
  },
  allowedDevOrigins: ["10.0.0.49"],
};
