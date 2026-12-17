import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { env } from './env.js';

let replSet = null;

/**
 * Connects Mongoose to MONGODB_URI or starts an in-memory replica set in dev/test mode.
 * @param {{ uri?: string }} [options]
 * @returns {Promise<{ uri: string, isInMemory: boolean }>}
 */
export async function connectDatabase(options = {}) {
  const targetUri = options.uri ?? env.mongodbUri;

  if (mongoose.connection.readyState === 1) {
    return {
      uri: mongoose.connection.client?.s?.url || targetUri,
      isInMemory: Boolean(replSet),
    };
  }

  if (targetUri) {
    await mongoose.connect(targetUri);
    return { uri: targetUri, isInMemory: false };
  }

  replSet = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
    },
  });

  const uri = replSet.getUri('goldenhour');
  await mongoose.connect(uri);
  return { uri, isInMemory: true };
}

/**
 * Disconnects Mongoose and stops any running in-memory replica set.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}
