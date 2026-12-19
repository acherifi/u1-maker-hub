import type { FavoriteCard } from "./favorites.ts";
import { downloadInstance, getDesign, MakerWorldError, type InstanceDownload } from "./makerworld.ts";

export type FavoriteDownload = InstanceDownload & { instanceId: number };

export type FavoriteDownloadDependencies = {
  getDesign: (id: number) => Promise<{ defaultInstanceId: number; instances: { id: number; isDefault: boolean }[] }>;
  downloadInstance: (id: number) => Promise<InstanceDownload>;
};

const dependencies: FavoriteDownloadDependencies = { getDesign, downloadInstance };

export async function downloadFavorite(card: FavoriteCard, deps: FavoriteDownloadDependencies = dependencies): Promise<FavoriteDownload> {
  let instanceId = card.instanceId;
  if (instanceId === undefined) {
    const design = await deps.getDesign(card.id);
    const instance = design.instances.find((i) => i.id === design.defaultInstanceId) ?? design.instances.find((i) => i.isDefault) ?? design.instances[0];
    if (!instance) throw new MakerWorldError("This model has no print profile to download.", 422);
    instanceId = instance.id;
  }
  const download = await deps.downloadInstance(instanceId);
  return { ...download, instanceId };
}
