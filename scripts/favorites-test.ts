import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "u1-favorites-"));
process.env.DATA_DIR = dataDir;
const originalFetch = globalThis.fetch;

const { LocalModelFileStorage } = await import("../src/lib/modelStorage.ts");
const { addFavorite, mergeMakerWorld } = await import("../src/lib/favorites.ts");
const { downloadFavorite } = await import("../src/lib/favoriteDownload.ts");
const { downloadInstance } = await import("../src/lib/makerworld.ts");
const { writeSettings } = await import("../src/lib/store.ts");

const card = {
  id: 1,
  title: "Test model",
  cover: "https://images.example/cover.jpg",
  creator: { name: "Creator", avatar: "" },
  downloads: 10,
  likes: 2,
  prints: 3,
  license: "CC",
};
const downloadedAt = "2026-01-02T03:04:05.000Z";
const resultFor = (id: number) => ({
  key: `${id}.3mf`,
  file: path.join(dataDir, "downloads", `${id}.3mf`),
  name: `${id}.3mf`,
  downloadedAt,
  cached: false,
});

try {
  const storage = new LocalModelFileStorage(path.join(dataDir, "downloads"));
  const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02]);
  const stored = await storage.put("42.3mf", bytes, { name: "Test model.3mf", downloadedAt });
  assert.equal(stored.key, "42.3mf");
  assert.deepEqual(fs.readFileSync(stored.file), bytes);
  assert.deepEqual(await storage.get("42.3mf"), stored);
  assert.equal(await storage.get("missing.3mf"), null);
  assert.deepEqual(fs.readdirSync(path.dirname(stored.file)).sort(), ["42.3mf", "42.3mf.json"]);
  await assert.rejects(() => storage.get("../outside.3mf"), /Invalid model storage key/);

  const favorites = addFavorite({ ...card, instanceId: 42 }, stored);
  assert.equal(favorites.length, 1);
  assert.equal(favorites[0].instanceId, 42);
  assert.equal(favorites[0].storageKey, "42.3mf");
  assert.equal(favorites[0].downloadedAt, downloadedAt);
  assert.equal("file" in favorites[0], false);

  const merged = mergeMakerWorld([{ ...card, title: "Updated title" }], []);
  assert.equal(merged[0].title, "Updated title");
  assert.equal(merged[0].storageKey, "42.3mf");
  assert.equal(merged[0].downloadedAt, downloadedAt);
  assert.deepEqual(merged[0].sources, ["app", "mw-like"]);

  let designCalls = 0;
  const selected = await downloadFavorite(
    { ...card, instanceId: 99 },
    {
      getDesign: async () => {
        designCalls += 1;
        throw new Error("The design should not be fetched for a selected profile.");
      },
      downloadInstance: async (id) => resultFor(id),
    },
  );
  assert.equal(designCalls, 0);
  assert.equal(selected.instanceId, 99);
  assert.equal(selected.key, "99.3mf");

  const defaultProfile = await downloadFavorite(card, {
    getDesign: async (id) => {
      assert.equal(id, card.id);
      return { defaultInstanceId: 8, instances: [{ id: 7, isDefault: false }, { id: 8, isDefault: true }] };
    },
    downloadInstance: async (id) => resultFor(id),
  });
  assert.equal(defaultProfile.instanceId, 8);

  const firstProfile = await downloadFavorite(card, {
    getDesign: async () => ({ defaultInstanceId: 0, instances: [{ id: 7, isDefault: false }, { id: 8, isDefault: false }] }),
    downloadInstance: async (id) => resultFor(id),
  });
  assert.equal(firstProfile.instanceId, 7);

  let unexpectedDownload = false;
  await assert.rejects(
    () =>
      downloadFavorite(card, {
        getDesign: async () => ({ defaultInstanceId: 0, instances: [] }),
        downloadInstance: async (id) => {
          unexpectedDownload = true;
          return resultFor(id);
        },
      }),
    /no print profile/,
  );
  assert.equal(unexpectedDownload, false);

  writeSettings({ bambuToken: "test-token" });
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push(url);
    const headers = new Headers(init?.headers);
    if (url.includes("/v1/design-service/instance/43/f3mf")) {
      assert.equal(headers.get("authorization"), "Bearer test-token");
      return Response.json({ name: "Downloaded model.3mf", url: "https://cdn.example/model-43" });
    }
    if (url === "https://cdn.example/model-43") {
      assert.equal(headers.has("authorization"), false);
      return new Response(new Uint8Array(bytes), { status: 200 });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const firstDownload = await downloadInstance(43);
  assert.equal(firstDownload.cached, false);
  assert.equal(firstDownload.name, "Downloaded model.3mf");
  assert.deepEqual(fs.readFileSync(firstDownload.file), bytes);
  const cachedDownload = await downloadInstance(43);
  assert.equal(cachedDownload.cached, true);
  assert.equal(cachedDownload.downloadedAt, firstDownload.downloadedAt);
  assert.equal(requests.length, 2);

  console.log("Favorite download and model storage ok");
} finally {
  globalThis.fetch = originalFetch;
  fs.rmSync(dataDir, { recursive: true, force: true });
}
