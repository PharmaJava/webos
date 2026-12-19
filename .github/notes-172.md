**Stremio Claude 1.7.2: "the best for this TV" no longer picks a torrent this TV can't keep up with.**

- A torrent's speed was guessed from the seeds its listing shows (0.8 Mb/s a seed, no limit), so a 4K episode of 11 GB with 84 "seeds" looked good for 69 Mb/s and was picked, then crawled ("Slow source"): the count is the indexer's, often stale, and the TV was really connected to 4 peers. Now each seed counts 0.5 Mb/s, never over 30 Mb/s until the app has seen a torrent play here, and it learns what torrents really give on your TV and line while you watch: never more than that is promised again, and the heavier files are marked *Too heavy for your internet speed*.

Install with the Homebrew Channel (`https://pharmajava.github.io/webos/apps.json`) or from FreeTV's Store.
