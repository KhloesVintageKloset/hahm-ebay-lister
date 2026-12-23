import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // The original test suite was written for eBay US; HAHM 1.2 defaults to
    // eBay Canada in production, so pin the tests to US explicitly.
    env: { EBAY_MARKETPLACE_ID: "EBAY_US", EBAY_CATEGORY_TREE_ID: "0", EBAY_CURRENCY: "USD" },
  },
});
