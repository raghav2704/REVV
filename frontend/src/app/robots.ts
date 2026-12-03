import type { MetadataRoute } from "next";

/* No indexing during the private beta (or whenever REVV_NOINDEX=1). */
export default function robots(): MetadataRoute.Robots {
  const hidden = Boolean(process.env.REVV_BETA_CODE) || process.env.REVV_NOINDEX === "1";
  return hidden
    ? { rules: { userAgent: "*", disallow: "/" } }
    : { rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/messages", "/offers", "/my-listings", "/seller-studio", "/watchlist", "/saved-searches"] } };
}
