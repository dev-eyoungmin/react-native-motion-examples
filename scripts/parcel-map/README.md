# The map in Parcel Replay

`src/examples/parcel-replay/mapData.ts` is generated from [Natural Earth](https://www.naturalearthdata.com) 1:10m
(public domain): land, lakes, urban areas, rivers, state lines and roads. The route is the shortest path on the road
graph: Reno, I-80 to Sacramento, I-80 to Oakland, the Bay Bridge, South San Francisco, US-101 to where the parcel is
now. Units are km on an equirectangular projection centred at 121.1°W 38.6°N; y grows southwards.

To build it again:

1. Put six Natural Earth 1:10m GeoJSON files at `<NE folder>/<name>/<name>.geojson`: `ne_10m_land`, `ne_10m_lakes`,
   `ne_10m_urban_areas`, `ne_10m_rivers_lake_centerlines`, `ne_10m_admin_1_states_provinces_lines`, `ne_10m_roads`.
2. Clip, simplify and route (the places are longitude, latitude):

   ```sh
   python3 -I scripts/parcel-map/build_map.py <NE folder> map.json '{"reno":[-119.745,39.535],"sac":[-121.53,38.595],"oak":[-122.285,37.805],"ssf":[-122.405,37.652],"now":[-122.404,37.742],"dest":[-122.426,37.751],"sf":[-122.419,37.775],"oakc":[-122.271,37.804],"sacc":[-121.494,38.582],"renoc":[-119.813,39.529],"tahoe":[-120.04,39.09],"stockton":[-121.29,37.957],"santarosa":[-122.714,38.44],"sanjose":[-121.886,37.338]}'
   ```

3. Write the TypeScript: `python3 -I scripts/parcel-map/to_ts.py map.json src/examples/parcel-replay/mapData.ts`.
