The CCN section's app files: its manifest and icons, so CCN can be added to a home screen as an app.
`ccn/` is built fresh from the CCN repo on each publish; the workflow copies these into it and
`scripts/add-app.js` links them from every CCN page. The icon is CCN's own (`CCN-icon.png` in the CCN repo) on black.
