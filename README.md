# KITONGA ODDS

To run the front-end demo, extract the ZIP, open a terminal in the `kitonga-odds` folder, and run:

```sh
python -m http.server 8000 --directory dist
```

Then open http://localhost:8000. The autoplay pitch uses WebGL. The fixtures, odds, and checkout use sample data.

- `dist/index.html` contains the pages and demo checkout.
- `dist/touchline.css` contains the layout and styles.
- `dist/football-game.js` and `dist/football-player.js` contain the 3D pitch and player.
- `dist/vendor/` and `dist/models/` contain the rendering library, player mesh, and licenses.
- `scripts/build-player.py` regenerates the mesh using the source cited in the script.
- `.openai/hosting.json` identifies the original private Sites deployment. Local preview runs from `dist/`.

## Admin panel

Open `/admin.html` and sign in. Run the site with `python scripts/server.py` (not `http.server`) so admin changes are saved on the server and shown to every visitor.

The admin password is fixed in `scripts/server.py` (stored as a hash) and cannot be changed from the panel.

On Render, set these in **Environment**:

- `AI_API_KEY` - AI key for match analysis (kept on the server).
- `DATA_DIR` - where admin data is saved (`/var/data`). On the free plan this is wiped on each deploy; add a persistent disk (see `render.yaml`) to keep it.
