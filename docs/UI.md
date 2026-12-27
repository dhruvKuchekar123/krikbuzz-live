# Live match interface

The scoreboard keeps the score, overs, rates and active players together. The asterisk marks the striker. Strike rate uses runs per 100 balls faced. Economy uses runs conceded per six legal deliveries. A dash means the denominator is zero. Only legal deliveries consume empty slots in the over.

The interface uses native React tables with separate headings for batting and bowling. The existing WebSocket, replay and offline data paths supply every number. DM Sans and Barlow Condensed are bundled locally so the service worker can cache them.

## Design references

- [Astryx](https://github.com/meta/astryx) for table layout and component guidance.
- [Hallmark](https://github.com/Nutlope/hallmark) for the redesign review.
- [21st](https://github.com/21st-dev/magic-mcp) for a local design audit.
- [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) for typography and spacing.
- [Hairline](https://github.com/lucasmarkes/hairline) was evaluated. The scoreboard intentionally uses no illustration.

The design tools are optional. To repeat the reviews locally, run the following from the repository root.

```sh
npm exec --package=@astryxdesign/cli@0.7.36 -- astryx component Table
npm exec --package=@21st-dev/cli@2.0.8 -- 21st check client/main.jsx client/style.css
```
