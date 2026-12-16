// What the panel keeps on disk. Pure (fs is passed in), so node can test it.
// A private repository's issues never reach the disk: only public ones are cached.

export const cacheName = (repo) => `repo-${repo.replace("/", "__")}.json`;

// GitHub owners are letters, digits and dashes, so the first "__" ends the owner.
export function repoOfCache(name) {
  const m = /^repo-([A-Za-z\d-]+)__([\w.-]+)\.json$/.exec(name);
  return m ? `${m[1]}/${m[2]}` : null;
}

// `isPublic`: true writes the store; false keeps it in memory only and removes an
// old file of it; null (gh couldn't tell) writes nothing and removes nothing.
export async function persist(fs, folder, repo, store, isPublic) {
  const path = `${folder}/${cacheName(repo)}`;
  if (isPublic === true) {
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path, JSON.stringify(store));
  } else if (isPublic === false) await fs.unlink(path).catch(() => null);
}

// On start: removes the cache files of repositories that are private
// (`isPublic(repo)` resolves false). Returns the repos removed.
export async function forgetPrivate(fs, folder, isPublic) {
  const removed = [];
  for (const name of await fs.readdir(folder).catch(() => [])) {
    const repo = repoOfCache(name);
    if (repo && await isPublic(repo) === false) {
      await fs.unlink(`${folder}/${name}`).catch(() => null);
      removed.push(repo);
    }
  }
  return removed;
}

// Removes every file in a folder (the images of private repositories, kept for one run only).
export async function empty(fs, folder) {
  for (const name of await fs.readdir(folder).catch(() => [])) await fs.unlink(`${folder}/${name}`).catch(() => null);
}

// Images of a repository known to be public are kept in images/; any other goes to
// PRIVATE_IMAGES, which the panel empties on every start (kept for one run only).
export const PUBLIC_IMAGES = "data/hq-issues/images";
export const PRIVATE_IMAGES = "data/hq-issues/private-images";
export const pictureDir = (isPublic) => (isPublic === true ? PUBLIC_IMAGES : PRIVATE_IMAGES);

// Empties a folder once, then leaves a stamp in it so later starts keep its files.
// Used for images/, which before private images got their own folder held every repo's.
export async function emptyOnce(fs, folder, stamp = ".private-split") {
  if (await fs.exists(`${folder}/${stamp}`)) return false;
  await empty(fs, folder);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(`${folder}/${stamp}`, "");
  return true;
}

// What the focused terminal shows, as a key: `hc read` runs only when it changes,
// that is on another terminal or repo, a new turn, a new agent state or title.
export function readKey(terminal, repo, info) {
  return JSON.stringify([terminal, repo, info?.turn ?? null, info?.status?.state ?? null, info?.title ?? null]);
}

// A read is due when the key changed, or the last one is older than STALE_MS: an agent can stay
// in one turn, working, for many minutes while it prints issue numbers.
export const STALE_MS = 30000;
export const needsRead = (key, last, now) => !last || key !== last.key || now - last.at >= STALE_MS;
