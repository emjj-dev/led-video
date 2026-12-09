import { MongoClient, type Db } from "mongodb";

function cleanEnv(value: string | undefined) {
  if (!value) return undefined;
  return value.trim().replace(/^["']|["']$/g, "");
}

const uri = cleanEnv(process.env.MONGODB_URI);
const dbName = cleanEnv(process.env.MONGODB_DB) || "led-video";

declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

export function hasMongo() {
  return Boolean(uri);
}

export async function getDb(): Promise<Db> {
  if (!uri) {
    throw new Error("MONGODB_URI тохируулаагүй байна");
  }

  if (!global._mongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 15_000,
      connectTimeoutMS: 15_000,
    });
    global._mongoClientPromise = client.connect().catch((error) => {
      global._mongoClientPromise = undefined;
      throw error;
    });
  }

  const client = await global._mongoClientPromise;
  return client.db(dbName);
}
