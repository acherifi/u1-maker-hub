import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DOWNLOAD_DIR } from "./store.ts";

export type StoredModelFile = {
  key: string;
  file: string;
  name: string;
  downloadedAt: string;
};

export type ModelFileMetadata = Pick<StoredModelFile, "name" | "downloadedAt">;

export interface ModelFileStorage {
  get(key: string): Promise<StoredModelFile | null>;
  put(key: string, data: Buffer, metadata: ModelFileMetadata): Promise<StoredModelFile>;
}

export class LocalModelFileStorage implements ModelFileStorage {
  private root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private fileFor(key: string): string {
    const file = path.resolve(this.root, key);
    const relative = path.relative(this.root, file);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("Invalid model storage key.");
    }
    return file;
  }

  async get(key: string): Promise<StoredModelFile | null> {
    const file = this.fileFor(key);
    const metaFile = `${file}.json`;
    if (!fs.existsSync(file) || !fs.existsSync(metaFile)) return null;
    try {
      const metadata = JSON.parse(fs.readFileSync(metaFile, "utf8")) as Partial<ModelFileMetadata>;
      if (typeof metadata.name !== "string" || typeof metadata.downloadedAt !== "string") return null;
      return { key, file, name: metadata.name, downloadedAt: metadata.downloadedAt };
    } catch {
      return null;
    }
  }

  async put(key: string, data: Buffer, metadata: ModelFileMetadata): Promise<StoredModelFile> {
    const file = this.fileFor(key);
    const metaFile = `${file}.json`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const id = crypto.randomUUID();
    const dataTmp = `${file}.${id}.tmp`;
    const metaTmp = `${metaFile}.${id}.tmp`;
    try {
      fs.writeFileSync(dataTmp, data);
      fs.renameSync(dataTmp, file);
      fs.writeFileSync(metaTmp, JSON.stringify(metadata));
      fs.renameSync(metaTmp, metaFile);
    } catch (err) {
      fs.rmSync(dataTmp, { force: true });
      fs.rmSync(metaTmp, { force: true });
      throw err;
    }
    return { key, file, ...metadata };
  }
}

export const modelFileStorage: ModelFileStorage = new LocalModelFileStorage(DOWNLOAD_DIR);
