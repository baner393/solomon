# Solomon Douyin session adapter

This yt-dlp extractor plugin applies only to Solomon's Douyin calls. It reuses
upstream video/format parsing and the request-signing approach documented in
[yt-dlp PR #17826](https://github.com/yt-dlp/yt-dlp/pull/17826) (Unlicense).
The upstream PR was still open when integrated on 2026-11-25.

An existing authorized browser session supplies UIFID. The adapter does not
create synthetic login cookies or solve verification challenges. It checks the
returned video ID before accepting metadata to prevent ingesting another video.

The shared ingest wrapper passes this directory via --plugin-dirs for metadata,
media, and subtitle requests. Other platforms keep their original commands.
No global yt-dlp installation is patched or upgraded.
