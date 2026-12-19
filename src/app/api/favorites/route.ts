import { connection, NextResponse } from "next/server";
import { addFavorite, listFavorites, type FavoriteCard } from "@/lib/favorites.ts";
import { downloadFavorite } from "@/lib/favoriteDownload.ts";
import { errorResponse, readJson } from "@/lib/http.ts";

export async function GET() {
  await connection();
  return NextResponse.json(listFavorites());
}

/** Saves a model after downloading its selected print profile, or its default profile. */
export async function POST(req: Request) {
  const card = await readJson<FavoriteCard>(req);
  if (!card || !Number.isInteger(card.id) || card.id <= 0 || !card.title) {
    return NextResponse.json({ error: "Invalid model." }, { status: 400 });
  }
  if (card.instanceId !== undefined && (!Number.isInteger(card.instanceId) || card.instanceId <= 0)) {
    return NextResponse.json({ error: "Invalid print profile." }, { status: 400 });
  }
  try {
    const download = await downloadFavorite(card);
    return NextResponse.json(addFavorite({ ...card, instanceId: download.instanceId }, download));
  } catch (err) {
    return errorResponse(err);
  }
}
