// What the app knows: its status, every title on the server and in the clouds, and what is
// selected.
import {getFiles} from './api.js';
import {deal} from './scenes.js';

export const KINDS = {
  movie: {name: 'Movies', one: 'Movie', unit: 'file'},
  tv: {name: 'TV shows', one: 'TV show', unit: 'episode'},
  music: {name: 'Music', one: 'Music', unit: 'track'},
  books: {name: 'Audiobooks', one: 'Audiobook', unit: 'chapter'},
  other: {name: 'Other media', one: 'Other', unit: 'file'},
};

export const CLOUDS = {
  putio: 'Put.io',
  offcloud: 'Offcloud'
};

export const HERE = 'Local';  // the source of everything on this server or Mac
export const here = () => (store.status?.mac ? 'this Mac' : 'this Umbrel');

/**
 * Where downloads go, as it really is: "Everything is saved in Downloads", or one part per folder.
 */
export function savedWhere(status = store.status) {
  const {folder_groups: groups = [], root} = status;
  const place = folder => (folder ? `${root} / ${folder.replaceAll('/', ' / ')}` : root);
  if (groups.length <= 1) return `Everything is saved in ${place(groups[0]?.[1] || '')}`;
  const names = kinds => kinds.map(kind => KINDS[kind].name).join(' and ');
  return groups.map(([kinds, folder]) => `${names(kinds)} in ${place(folder)}`)
    .map(
      (text, i) =>
        (i ? text.replace(
               /^([MTO])(?=[a-z ])/,
               letter => (text.startsWith('TV') ? letter : letter.toLowerCase())
             )
           : text)
    )
    .join(', ');
}

export const store = {
  status: null,
  files: [],
  missing: {},
  version: 0,
  picked: new Set()
};

export async function reload() {
  const {files, version, missing} = await getFiles();
  Object.assign(store, {files, version, missing});
  deal(files);
  const known = new Set(files.map(file => file.key));
  store.picked.forEach(key => known.has(key) || store.picked.delete(key));
}

const sameFile =
  file => [file.source, file.name, file.size, file.kind, file.title, file.season, file.episode]
            .join('|');

/** One comparer for all: making a new one for every pair takes a second in a big library. */
export const byName = new Intl.Collator(undefined, {numeric: true}).compare;

/**
 * One entry for each movie, show or album in one place, with all its files. `together` makes one
 * of the disk and Put.io.
 */
export function entries(wanted, together = false) {
  const found = new Map();
  for (const file of store.files.filter(wanted)) {
    const id = [
      together ? '' : file.source, file.kind, file.title, file.kind === 'movie' ? file.year : ''
    ].join(':');
    if (!found.has(id))
      found.set(id, {
        id,
        kind: file.kind,
        title: file.title,
        year: file.year,
        source: file.source,
        size: 0,
        files: []
      });
    if (file.copy) continue;  // the same file twice in one cloud is shown once
    found.get(id).files.push(file);
    found.get(id).size += file.size;
  }
  return [...found.values()].filter(
                              entry => entry.files.length
  ).sort((a, b) => byName(a.title, b.title));
}

export const onServer = kind => entries(file => file.source === HERE && file.kind === kind);

/** The keys to delete for these files. A file that is in a cloud twice is deleted there twice. */
export function withCopies(files) {
  const wanted = new Set(files.map(sameFile));
  return store.files
    .filter(file => files.includes(file) || (file.copy && wanted.has(sameFile(file))))
    .map(file => file.key);
}

const sameEpisode = file =>
  (file.kind === 'tv' && (file.episode || file.extra)
     ? [file.title, file.season, file.episode, file.extra].join('/')
     : file.key);

/** How many different episodes or files these are. Two versions of one episode count once. */
export function videosIn(files) {
  const found = new Map(files.map(file => [sameEpisode(file), file.videos || 1]));
  return [...found.values()].reduce((sum, number) => sum + number, 0);
}

export const lines = file =>
  Number(file.name.match(/(2160|1080|720|480)p/i)?.[1]) || (/\b4k\b/i.test(file.name) ? 2160 : 0);

/**
 * What to download: one version of each episode, the sharpest, and nothing that is on the server
 * already.
 */
export function worthDownloading(files) {
  const best = new Map();
  for (const file of files.filter(each => each.ready)) {
    const other = best.get(sameEpisode(file));
    if (!other || lines(file) > lines(other)) best.set(sameEpisode(file), file);
  }
  const found = [...best.values()];
  const missing = found.filter(file => !file.have);
  return missing.length ? missing : found;
}
