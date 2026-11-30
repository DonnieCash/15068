// NK15068 live map: sends a visitor who opened /live/ on to the map at /live/hub/, keeping the ?query and the #link that came with it.
// (The page's refresh tag, inside noscript, does the same for a visitor with scripts off.)
location.replace('hub/' + location.search + location.hash);
