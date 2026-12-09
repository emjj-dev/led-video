export type BlobAccess = "public" | "private";

/** Must match the Blob store access mode chosen in Vercel (cannot change later). */
export function getBlobAccess(): BlobAccess {
  return process.env.BLOB_ACCESS === "public" ? "public" : "private";
}

export function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}
