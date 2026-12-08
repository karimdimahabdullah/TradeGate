// Which stored screenshots no journal week uses any more (removed from a week, or their week was purged).
// Used by the daily purge (functions/api/trades/index.ts) so screenshots don't fill the 500 MB free database forever.
//
// Deliberately cautious, because a wrong answer deletes a picture:
// - the weeks' RAW stored text is scanned for anything shaped like an id, so a week that fails to parse, or a future
//   field that holds pictures, still protects its screenshots;
// - with no weeks at all, nothing is deleted (an empty table is more likely an error than a real empty journal).
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function orphanImages(imageIds: string[], weekDocs: string[]): string[] {
  if (!weekDocs.length) return [];
  const used = new Set(weekDocs.flatMap((d) => (d.match(ID) ?? []).map((m) => m.toLowerCase())));
  return imageIds.filter((id) => !used.has(id.toLowerCase()));
}
