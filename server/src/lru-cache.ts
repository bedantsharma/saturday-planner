/**
 * Small in-memory LRU cache with a time-to-live.
 * A Map keeps insertion order, so the first key is always the least recently used:
 * every get() re-inserts the entry, and set() evicts from the front when full.
 * Lives in the server process, so it resets on restart (fine for a demo).
 */
export class LruCache<V> {
  private map = new Map<string, { value: V; expires: number }>();
  hits = 0;
  misses = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
  ) {}

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    this.map.delete(key);
    if (entry.expires < Date.now()) {
      this.misses++;
      return undefined;
    }
    this.map.set(key, entry); // mark as most recently used
    this.hits++;
    return entry.value;
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, { value, expires: Date.now() + this.ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value as string;
      this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }

  stats() {
    return { size: this.map.size, max: this.maxEntries, hits: this.hits, misses: this.misses };
  }
}

/** Normalise a search query so "Cafes  Gurugram" and "cafes gurugram" share an entry. */
export const searchKey = (query: string) => query.trim().toLowerCase().replace(/\s+/g, " ");

/** Search results: 200 queries, 6 hours. */
export const searchCache = new LruCache<{
  hits: { title: string; url: string; snippet: string }[];
  images: { url: string; description: string }[];
}>(200, 6 * 60 * 60 * 1000);
