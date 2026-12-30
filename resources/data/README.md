# World map

`world.json` holds the land outlines and the present borders from [Natural Earth](https://www.naturalearthdata.com/) (public domain), 1:50m, taken from the `world-atlas` package. Each line is a list of whole hundredths of a degree (longitude, latitude); after the first point, each one is the difference with the point before.

# History

`history.json` holds well-known dates by country, for the timeline: `["1914-07", "1918-11", {"en": …, "fr": …}]` (the end may be empty). `places` lists the names that recognise a country in the places of webtrees, in lower case. To add a country, add an entry; nothing else is needed.
