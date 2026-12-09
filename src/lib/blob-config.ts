export type BlobAccess = "public" | "private";

/**
 * Must match the Blob store access mode chosen in Vercel (cannot change later).
 * Default: public — same as Vercel docs `put(..., { access: "public" })`
 * and required for LED/kiosk direct video URLs.
 */
export function getBlobAccess(): BlobAccess {
  return process.env.BLOB_ACCESS === "private" ? "private" : "public";
}

export function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}
