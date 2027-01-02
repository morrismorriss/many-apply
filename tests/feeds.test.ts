import { describe, expect, it } from "vitest";

describe("feeds", () => {
  it("parses RSS with CDATA, entities and categories", async () => {
    const { parseFeed, matchesFilter, itemToGrant } = await import("../src/lib/feeds");
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>NYC Playwrights</title>
      <item><title>Call for Plays &amp; Monologues</title><link>https://example.org/a</link><guid isPermaLink="false">tag:1</guid>
      <pubDate>Mon, 02 Nov 2026 10:00:00 +0000</pubDate><category>Theater</category>
      <description><![CDATA[<p>Deadline: December 15, 2026. Prize of $1,000.</p><p>No fee.</p>]]></description></item>
      <item><title>Broadband</title><link>https://example.org/b</link><category><![CDATA[Infrastructure]]></category></item>
    </channel></rss>`;
    const { title, items } = parseFeed(xml, "x");
    expect(title).toBe("NYC Playwrights");
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: "tag:1", title: "Call for Plays & Monologues", link: "https://example.org/a", categories: ["Theater"] });
    expect(items[0].date).toBe("2026-11-02T10:00:00.000Z");
    expect(items[0].summary).toBe("Deadline: December 15, 2026. Prize of $1,000.\nNo fee.");
    expect(matchesFilter(items[0], "arts, theater")).toBe(true);
    expect(matchesFilter(items[1], "arts, theater")).toBe(false);
    expect(matchesFilter(items[1], "")).toBe(true);
    // "art" must not match "start"
    expect(matchesFilter({ ...items[1], title: "Start-up grants" }, "art")).toBe(false);
    const g = itemToGrant(items[0], "NYC Playwrights");
    expect(g.url).toBe("https://example.org/a");
    expect(g.max_award).toBe(1000);
    expect(g.eligibility).toContain("From NYC Playwrights.");
  });

  it("parses Atom and keeps the alternate link", async () => {
    const { parseFeed } = await import("../src/lib/feeds");
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Blog</title>
      <entry><id>urn:1</id><title type="html">Residency &lt;b&gt;open&lt;/b&gt;</title>
      <link rel="replies" href="https://example.org/1#comments"/><link rel="alternate" type="text/html" href="https://example.org/1"/>
      <published>2026-10-01T00:00:00Z</published><summary>Four weeks.</summary></entry></feed>`;
    const { items } = parseFeed(xml, "b");
    expect(items[0]).toMatchObject({ id: "urn:1", title: "Residency open", link: "https://example.org/1", summary: "Four weeks." });
    expect(parseFeed("<html>not a feed</html>", "z").items).toEqual([]);
  });

  it("gives old settings the default feeds and keeps the user's choices", async () => {
    const { mergeFeeds, DEFAULT_FEEDS } = await import("../src/lib/feeds");
    expect(mergeFeeds(undefined).map((f) => f.id)).toEqual(DEFAULT_FEEDS.map((f) => f.id));
    const mine = mergeFeeds([{ id: "artdeadline", name: "AD", url: "https://x/feed", enabled: false, match: "" }, { id: "own", name: "Mine", url: "https://y/rss", enabled: true, match: "" }]);
    expect(mine.find((f) => f.id === "artdeadline")?.enabled).toBe(false);
    expect(mine.map((f) => f.id)).toEqual(["artdeadline", "own", "nycplaywrights"]);
  });

  it("drops the retired Grants.gov feed from saved settings", async () => {
    const { mergeFeeds } = await import("../src/lib/feeds");
    const saved = [{ id: "grants-gov", name: "Grants.gov", url: "https://www.grants.gov/rss/GG_NewOppByCategory.xml", enabled: true, match: "arts", builtin: true }];
    expect(mergeFeeds(saved).map((f) => f.id)).not.toContain("grants-gov");
  });
});

describe("feed items drop off when stale", () => {
  it("drops old items and ones whose dates have all passed", async () => {
    const { isStaleFeedItem } = await import("../src/lib/feeds");
    const today = new Date("2026-11-23T12:00:00Z");
    const item = (date: string, summary: string) => ({ id: "x", feedId: "f", title: "Call", link: "", date, summary, categories: [] });
    expect(isStaleFeedItem(item("2026-11-20T00:00:00Z", "Deadline January 15, 2027."), today)).toBe(false);
    expect(isStaleFeedItem(item("2026-11-20T00:00:00Z", "Rolling, no deadline."), today)).toBe(false);
    expect(isStaleFeedItem(item("2026-08-01T00:00:00Z", "Deadline January 15, 2027."), today)).toBe(true); // over 60 days old
    expect(isStaleFeedItem(item("2026-11-01T00:00:00Z", "Applications were due November 10, 2026."), today)).toBe(true); // deadline passed
    expect(isStaleFeedItem(item("", "No date at all."), today)).toBe(false);
  });
});
