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

// What the focused terminal shows, as a key: `hc read` runs only when it changes,
// that is on another terminal or repo, a new turn, a new agent state or title.
export function readKey(terminal, repo, info) {
  return JSON.stringify([terminal, repo, info?.turn ?? null, info?.status?.state ?? null, info?.title ?? null]);
}
