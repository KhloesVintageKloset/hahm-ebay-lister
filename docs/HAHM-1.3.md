# HAHM 1.3: security update

- Updates Next.js to 15.5.31 and other packages to versions that fix known
  security problems. No major version changes.
- No change to how HAHM works, apart from the version number shown on screen.
- One notice is left: the copy of zod inside `inngest` (background batch jobs
  for the original AI Listing Writer, off unless `CLOUD_BATCH_ENABLED` is set).
  There is no compatible fix yet.
- With npm 10, `npm audit fix` can crash on this project. Use
  `npx npm@11 audit fix` instead.
