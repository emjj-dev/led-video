import { getDb, hasMongo } from "@/lib/mongodb";

export type NowPlaying = {
  videoId: string;
  name: string;
  index: number;
  total: number;
  updatedAt: string;
};

const DOC_ID = "tv";

type NowPlayingDoc = {
  _id: string;
  videoId: string;
  name: string;
  index: number;
  total: number;
  updatedAt: Date;
};

declare global {
  // eslint-disable-next-line no-var
  var _nowPlayingMemory: NowPlaying | undefined;
}

function fromDoc(doc: NowPlayingDoc): NowPlaying {
  return {
    videoId: doc.videoId,
    name: doc.name,
    index: doc.index,
    total: doc.total,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function getNowPlaying(): Promise<NowPlaying | null> {
  if (hasMongo()) {
    const db = await getDb();
    const doc = await db
      .collection<NowPlayingDoc>("now_playing")
      .findOne({ _id: DOC_ID });
    return doc ? fromDoc(doc) : null;
  }
  return global._nowPlayingMemory ?? null;
}

export async function setNowPlaying(input: {
  videoId: string;
  name: string;
  index: number;
  total: number;
}): Promise<NowPlaying> {
  const updatedAt = new Date();
  const value: NowPlaying = {
    videoId: String(input.videoId || ""),
    name: String(input.name || ""),
    index: Number(input.index) || 0,
    total: Number(input.total) || 0,
    updatedAt: updatedAt.toISOString(),
  };

  if (hasMongo()) {
    const db = await getDb();
    await db.collection<NowPlayingDoc>("now_playing").updateOne(
      { _id: DOC_ID },
      {
        $set: {
          videoId: value.videoId,
          name: value.name,
          index: value.index,
          total: value.total,
          updatedAt,
        },
      },
      { upsert: true },
    );
  } else {
    global._nowPlayingMemory = value;
  }

  return value;
}

/** Treat as stale if TV has not reported for this long. */
export function isNowPlayingFresh(updatedAt: string, maxAgeMs = 45_000) {
  const t = Date.parse(updatedAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t <= maxAgeMs;
}
