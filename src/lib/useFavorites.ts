"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Favorite, FavoriteCard, FavoriteSource, SyncState } from "./favorites.ts";

/**
 * One shared copy of the saved models for every component on the page (hearts, header count,
 * Saved page). Removals are applied at once; saves wait for the 3MF download. Once per page load
 * the list is synced with the models liked or collected on MakerWorld.
 */

type FavoriteError = { id: number; title: string; message: string; code?: string };
type Store = { favorites: Favorite[] | null; sync: SyncState | null; syncing: boolean; pending: number[]; error: FavoriteError | null };

let store: Store = { favorites: null, sync: null, syncing: false, pending: [], error: null };
let loading: Promise<void> | null = null;
let synced = false;
const listeners = new Set<() => void>();
const EMPTY: Favorite[] = [];

function emit() {
  for (const l of listeners) l();
}

function set(patch: Partial<Store>) {
  store = { ...store, ...patch };
  emit();
}

const sourcesOf = (f: Favorite): FavoriteSource[] => (f.sources?.length ? f.sources : ["app"]);

/** Brings in MakerWorld likes; `force` skips the server's 2-minute pause between syncs. */
async function syncNow(force = false) {
  set({ syncing: true });
  try {
    const res = await fetch(`/api/favorites/sync${force ? "?force=1" : ""}`, { method: "POST" });
    if (res.ok) {
      const body = (await res.json()) as { favorites: Favorite[]; sync: SyncState };
      set({ favorites: body.favorites, sync: body.sync });
    }
  } catch {
    /* offline: keep the list as it is */
  } finally {
    set({ syncing: false });
  }
}

function load() {
  if (store.favorites || loading) return;
  loading = fetch("/api/favorites")
    .then((r) => (r.ok ? r.json() : []))
    .then((list: Favorite[]) => set({ favorites: list }))
    .catch(() => set({ favorites: [] }))
    .finally(() => {
      loading = null;
      if (!synced) {
        synced = true;
        void syncNow();
      }
    });
}

async function save(card: FavoriteCard) {
  set({ pending: [...store.pending, card.id], error: null });
  try {
    const res = await fetch("/api/favorites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card) });
    const body = (await res.json().catch(() => null)) as Favorite[] | { error?: string; code?: string | null } | null;
    const failure = body && !Array.isArray(body) ? body : null;
    if (!res.ok || !Array.isArray(body)) {
      set({
        error: {
          id: card.id,
          title: card.title,
          message: failure?.error ?? "The model could not be saved and downloaded.",
          code: failure?.code ?? undefined,
        },
      });
      return;
    }
    set({ favorites: body });
  } catch {
    set({
      error: {
        id: card.id,
        title: card.title,
        message: "The model could not be saved and downloaded. Check your connection and try again.",
      },
    });
  } finally {
    set({ pending: store.pending.filter((id) => id !== card.id) });
  }
}

/** Removes the app's save; a model liked or collected on MakerWorld stays until it is unliked there. */
async function remove(id: number) {
  const before = store.favorites ?? [];
  set({
    favorites: before.flatMap((f) => {
      if (f.id !== id) return [f];
      const rest = sourcesOf(f).filter((s) => s !== "app");
      return rest.length ? [{ ...f, sources: rest }] : [];
    }),
  });
  try {
    const res = await fetch(`/api/favorites/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error();
    set({ favorites: await res.json() });
  } catch {
    set({ favorites: before });
  }
}

export function useFavorites() {
  const s = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => store,
    () => store,
  );
  useEffect(load, []);
  const list = s.favorites ?? EMPTY;
  const find = (id: number) => list.find((f) => f.id === id);
  return {
    favorites: list,
    ready: s.favorites !== null,
    sync: s.sync,
    syncing: s.syncing,
    error: s.error,
    dismissError: () => set({ error: null }),
    isPending: (id: number) => s.pending.includes(id),
    syncNow: () => syncNow(true),
    isSaved: (id: number) => Boolean(find(id)),
    /** Where a saved model comes from; empty when it is not saved. */
    sourcesOf: (id: number) => {
      const f = find(id);
      return f ? sourcesOf(f) : [];
    },
    /** Downloads and saves in the app, or removes the app's save. */
    toggle: (card: FavoriteCard) => {
      if (store.pending.includes(card.id)) return;
      return find(card.id) && sourcesOf(find(card.id)!).includes("app") ? remove(card.id) : save(card);
    },
    remove,
  };
}
