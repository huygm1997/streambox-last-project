const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Busboy = require("busboy");

let PORT = Number(process.env.PORT) || 3000;
const HOST = String(process.env.HOST || "0.0.0.0");
const ROOT_DIR = __dirname;
const STORAGE_ROOT = process.env.STREAMBOX_STORAGE_DIR ? path.resolve(process.env.STREAMBOX_STORAGE_DIR) : ROOT_DIR;
const DATA_DIR = process.env.STREAMBOX_DATA_DIR ? path.resolve(process.env.STREAMBOX_DATA_DIR) : path.join(STORAGE_ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "database.json");
const DB_SEED_FILE = path.join(ROOT_DIR, "data", "database.seed.json");
const UPLOAD_VIDEO_DIR = process.env.STREAMBOX_UPLOAD_DIR ? path.resolve(process.env.STREAMBOX_UPLOAD_DIR) : path.join(STORAGE_ROOT, "assets", "uploads", "videos");
const TOKEN_SECRET = process.env.STREAMBOX_SECRET || "streambox-dev-secret-change-me";
const TOKEN_EXPIRE_SECONDS = 7 * 24 * 60 * 60;

const MIME_TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".vtt": "text/vtt; charset=utf-8",
	".mp4": "video/mp4",
	".m3u8": "application/vnd.apple.mpegurl",
	".ts": "video/mp2t",
	".webm": "video/webm",
	".mkv": "video/x-matroska",
	".mov": "video/quicktime",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".svg": "image/svg+xml",
	".ico": "image/x-icon"
};

function ensureUploadDirs() {
	if (!fs.existsSync(UPLOAD_VIDEO_DIR)) {
		fs.mkdirSync(UPLOAD_VIDEO_DIR, { recursive: true });
	}
}

function sanitizeFilename(input) {
	return String(input || "")
		.replace(/[^a-z0-9._-]+/gi, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 120);
}

function isAllowedVideoExt(ext) {
	const e = String(ext || "").toLowerCase();
	return e === ".mp4" || e === ".webm" || e === ".mkv" || e === ".mov";
}

const DEFAULT_SAMPLE_SUBTITLES = {
	vi: "/assets/subtitles/sample-vi.vtt",
	en: "/assets/subtitles/sample-en.vtt"
};

const SAMPLE_VIDEO_LIBRARY = {
	BigBuckBunny: {
		title: "Big Buck Bunny",
		year: 2008,
		rating: 8.1,
		country: "NL",
		genres: ["Animation", "Comedy", "Fantasy"],
		type: "Movie",
		contentLabel: "Open Movie",
		description: "Open-source animated short film produced by the Blender Institute.",
		poster: "https://upload.wikimedia.org/wikipedia/commons/c/c5/Big_buck_bunny_poster_big.jpg",
		backdrop: "https://upload.wikimedia.org/wikipedia/commons/c/c5/Big_buck_bunny_poster_big.jpg",
		episodeName: "Full movie",
		duration: "9m 56s",
		url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
	},
	ElephantsDream: {
		title: "Elephants Dream",
		year: 2006,
		rating: 7.6,
		country: "NL",
		genres: ["Animation", "Sci-Fi", "Fantasy"],
		type: "Movie",
		contentLabel: "Open Movie",
		description: "The first Blender Open Movie, an experimental animated sci-fi short.",
		poster: "https://upload.wikimedia.org/wikipedia/commons/0/0c/ElephantsDreamPoster.jpg",
		backdrop: "https://upload.wikimedia.org/wikipedia/commons/0/0c/ElephantsDreamPoster.jpg",
		episodeName: "Full movie",
		duration: "10m 53s",
		url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4"
	},
	TearsOfSteel: {
		title: "Tears of Steel",
		year: 2012,
		rating: 7.8,
		country: "NL",
		genres: ["Sci-Fi", "Short Film", "Action"],
		type: "Movie",
		contentLabel: "Open Movie",
		description: "Open-source live-action and VFX short film made by the Blender Institute.",
		poster: "https://upload.wikimedia.org/wikipedia/commons/7/70/Tos-poster.png",
		backdrop: "https://upload.wikimedia.org/wikipedia/commons/7/70/Tos-poster.png",
		episodeName: "Full movie",
		duration: "12m 14s",
		url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4"
	},
	Sintel: {
		title: "Sintel",
		year: 2010,
		rating: 7.9,
		country: "NL",
		genres: ["Animation", "Fantasy", "Adventure"],
		type: "Movie",
		contentLabel: "Open Movie",
		description: "Blender Open Movie about Sintel and her journey to find a dragon.",
		poster: "https://upload.wikimedia.org/wikipedia/commons/8/8f/Sintel_poster.jpg",
		backdrop: "https://upload.wikimedia.org/wikipedia/commons/8/8f/Sintel_poster.jpg",
		episodeName: "Full movie",
		duration: "14m 48s",
		url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4"
	}
};

function getSampleVideoKey(url) {
	const value = String(url || "");
	const match = value.match(/\/([^/?#]+)\.(mp4|webm|m3u8)(?:[?#].*)?$/i);
	if (!match) return null;
	const key = match[1];
	return SAMPLE_VIDEO_LIBRARY[key] ? key : null;
}

function buildSampleMovie(key, episodeOverride = {}) {
	const meta = SAMPLE_VIDEO_LIBRARY[key];
	if (!meta) {
		return null;
	}

	return {
		id: `sample_${key.toLowerCase()}`,
		title: meta.title,
		year: meta.year,
		rating: meta.rating,
		country: meta.country,
		genres: [...meta.genres],
		type: meta.type,
		contentLabel: meta.contentLabel,
		description: meta.description,
		poster: meta.poster,
		backdrop: meta.backdrop,
		episodes: [
			{
				id: `ep_${key.toLowerCase()}`,
				name: meta.episodeName,
				duration: String(episodeOverride.duration || meta.duration),
				url: String(episodeOverride.url || meta.url),
				subtitles: {
					vi: String(episodeOverride.subtitles?.vi || DEFAULT_SAMPLE_SUBTITLES.vi),
					en: String(episodeOverride.subtitles?.en || DEFAULT_SAMPLE_SUBTITLES.en)
				}
			}
		]
	};
}

function makeSeedMovies() {
	return Object.keys(SAMPLE_VIDEO_LIBRARY).map((key) => buildSampleMovie(key));
}

function migrateLegacySampleCatalog(db) {
	if (!db || !Array.isArray(db.movies)) {
		return { db, changed: false };
	}

	const sampleMovies = new Map();
	const movieIdMap = new Map();
	const episodeIdMap = new Map();
	const keptMovies = [];
	let changed = false;

	for (const movie of db.movies) {
		const episodes = Array.isArray(movie.episodes) ? movie.episodes : [];
		if (!episodes.length) {
			keptMovies.push(movie);
			continue;
		}

		const sampleEpisodes = episodes
			.map((episode) => ({ episode, key: getSampleVideoKey(episode.url) }))
			.filter((entry) => entry.key);

		if (sampleEpisodes.length !== episodes.length) {
			keptMovies.push(movie);
			continue;
		}

		changed = true;
		for (const { episode, key } of sampleEpisodes) {
			let sampleMovie = sampleMovies.get(key);
			if (!sampleMovie) {
				sampleMovie = buildSampleMovie(key, episode);
				sampleMovies.set(key, sampleMovie);
			}

			movieIdMap.set(movie.id, sampleMovie.id);
			episodeIdMap.set(episode.id, {
				movieId: sampleMovie.id,
				episodeId: sampleMovie.episodes[0].id,
				episodeName: sampleMovie.episodes[0].name
			});
		}
	}

	if (!changed) {
		return { db, changed: false };
	}

	db.movies = [...sampleMovies.values(), ...keptMovies];

	Object.values(db.userData || {}).forEach((userData) => {
		userData.favorites = [...new Set((userData.favorites || []).map((movieId) => movieIdMap.get(movieId) || movieId))];
		userData.watchlist = [...new Set((userData.watchlist || []).map((movieId) => movieIdMap.get(movieId) || movieId))];

		const nextProgress = {};
		Object.entries(userData.progress || {}).forEach(([episodeId, info]) => {
			const mapped = episodeIdMap.get(episodeId);
			if (!mapped) {
				nextProgress[episodeId] = info;
				return;
			}

			const previous = nextProgress[mapped.episodeId];
			const candidate = {
				...info,
				movieId: mapped.movieId,
				episodeName: mapped.episodeName
			};
			if (!previous || Number(candidate.updatedAt || 0) >= Number(previous.updatedAt || 0)) {
				nextProgress[mapped.episodeId] = candidate;
			}
		});
		userData.progress = nextProgress;
	});

	db.banners = (db.banners || []).map((banner) => {
		if (banner.id === "b_1" || banner.title === "Premium Week") {
			return {
				...banner,
				title: "Demo Library",
				subtitle: "Sample clips for player and subtitle testing"
			};
		}
		return banner;
	});

	db.schedules = (db.schedules || []).map((schedule) => {
		if (schedule.id === "s_1" || /Neon District/i.test(String(schedule.title || ""))) {
			return {
				...schedule,
				title: "Sample clip showcase",
				channel: schedule.channel || "Demo Channel"
			};
		}
		return schedule;
	});

	return { db, changed: true };
}

function normalizeSamplePresentation(db) {
	if (!db || !Array.isArray(db.movies)) {
		return false;
	}

	let changed = false;
	for (const movie of db.movies) {
		if (!movie || !String(movie.id || "").startsWith("sample_")) {
			continue;
		}

		const firstEpisode = Array.isArray(movie.episodes) ? movie.episodes[0] : null;
		const key = getSampleVideoKey(firstEpisode?.url);
		if (!key) {
			continue;
		}

		const meta = SAMPLE_VIDEO_LIBRARY[key];
		const nextGenres = [...meta.genres];
		const currentGenres = Array.isArray(movie.genres) ? movie.genres : [];
		if (
			movie.title !== meta.title ||
			movie.year !== meta.year ||
			Number(movie.rating) !== Number(meta.rating) ||
			movie.country !== meta.country ||
			movie.type !== meta.type ||
			movie.contentLabel !== meta.contentLabel ||
			movie.description !== meta.description ||
			movie.poster !== meta.poster ||
			movie.backdrop !== meta.backdrop ||
			JSON.stringify(currentGenres) !== JSON.stringify(nextGenres)
		) {
			movie.title = meta.title;
			movie.year = meta.year;
			movie.rating = meta.rating;
			movie.country = meta.country;
			movie.genres = nextGenres;
			movie.type = meta.type;
			movie.contentLabel = meta.contentLabel;
			movie.description = meta.description;
			movie.poster = meta.poster;
			movie.backdrop = meta.backdrop;
			changed = true;
		}

		if (firstEpisode && firstEpisode.name !== meta.episodeName) {
			firstEpisode.name = meta.episodeName;
			changed = true;
		}
	}

	return changed;
}

// Ensure the 4 seed movies are present; never removes user-added movies.
function ensureSeedMoviesPresent(db) {
	if (!db || !Array.isArray(db.movies)) {
		return false;
	}

	const existingIds = new Set(db.movies.map((m) => m.id));
	const seeds = makeSeedMovies();
	let changed = false;

	// Prepend any missing seed movies so they always appear in the list
	const toAdd = seeds.filter((seed) => !existingIds.has(seed.id));
	if (toAdd.length > 0) {
		db.movies = [...toAdd, ...db.movies];
		changed = true;
	}

	return changed;
}

function normalizeVieonSourceKey(url) {
	const raw = String(url || "").trim();
	if (!raw) return "";
	try {
		const parsed = new URL(raw);
		const host = parsed.hostname.toLowerCase();
		if (!/(^|\.)vieon\.vn$/.test(host)) {
			return parsed.origin + parsed.pathname.replace(/\/+$/, "");
		}
		const slug = (parsed.pathname.split("/").pop() || "")
			.replace(/\.html?$/i, "")
			.replace(/--eps.*$/i, "")
			.replace(/-tap-\d+$/i, "")
			.trim();
		if (!slug) return "https://vieon.vn";
		return "https://vieon.vn/" + slug.toLowerCase() + ".html";
	} catch {
		return raw;
	}
}

function isGenericVieonTitle(title) {
	const t = String(title || "").trim().toLowerCase();
	return !t || t === "vieon" || t === "vieon logo" || t === "logo";
}

function isGenericVieonDescription(value) {
	const v = String(value || "").toLowerCase();
	return !v || /xem phim hot nhất/i.test(v);
}

function pickFirstUrl(value) {
	const raw = String(value || "").trim();
	if (!raw) return "";
	const parts = raw
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean);
	if (parts.length <= 1) return raw;
	for (const part of parts) {
		if (/^https?:\/\//i.test(part) && !isPlaceholderImage(part)) return part;
	}
	return parts[0] || raw;
}

function looksLikeVieonMovie(movie, sourceRaw) {
	if (!movie) return false;
	if (movie.contentLabel === "VieON") return true;
	const combined =
		String(sourceRaw || "") +
		"\n" +
		String(movie.sourceKey || "") +
		"\n" +
		String(movie.sourceUrl || "") +
		"\n" +
		String(movie.poster || "") +
		"\n" +
		String(movie.backdrop || "") +
		"\n" +
		String(movie.description || "") +
		"\n" +
		String(movie.title || "");
	return /vieon\.vn/i.test(combined) || /\bvieon\b/i.test(combined);
}

function hasAnyEpisodeUrl(movie) {
	return Array.isArray(movie?.episodes) && movie.episodes.some((ep) => String(ep?.url || "").trim());
}

function mergeVieonEpisodes(baseEpisodes, incomingEpisodes, fallbackPoster) {
	const merged = [];
	const byKey = new Map();
	const push = (ep) => {
		if (!ep) return;
		const no = Number(ep.episodeNo || 0) || 0;
		const url = String(ep.url || "").trim();
		const key = no > 0 ? "no:" + no : (url ? "url:" + url.toLowerCase() : "name:" + String(ep.name || "").toLowerCase());
		if (!byKey.has(key)) {
			const item = {
				id: ep.id,
				name: ep.name || (no > 0 ? "Tập " + no : "Tập"),
				duration: ep.duration || "",
				url,
				isExternal: ep.isExternal,
				poster: ep.poster || fallbackPoster || "",
				description: ep.description || "",
				episodeNo: no,
				subtitles: ep.subtitles || { vi: DEFAULT_SAMPLE_SUBTITLES.vi, en: DEFAULT_SAMPLE_SUBTITLES.en }
			};
			merged.push(item);
			byKey.set(key, item);
			return;
		}
		const cur = byKey.get(key);
		if (!cur.url && url) cur.url = url;
		if ((!cur.poster || isPlaceholderImage(cur.poster)) && ep.poster) cur.poster = ep.poster;
		if ((!cur.description || cur.description.length < 40) && ep.description) cur.description = ep.description;
		if ((!cur.name || /^t(?:ập|ap)$/i.test(cur.name)) && ep.name) cur.name = ep.name;
		if (!cur.id && ep.id) cur.id = ep.id;
	};
	(baseEpisodes || []).forEach(push);
	(incomingEpisodes || []).forEach(push);
	merged.sort((a, b) => {
		const na = Number(a.episodeNo || 0) || 9999;
		const nb = Number(b.episodeNo || 0) || 9999;
		if (na !== nb) return na - nb;
		return String(a.name || "").localeCompare(String(b.name || ""), "vi");
	});
	return merged;
}

function normalizeVieonCatalog(db) {
	if (!db || !Array.isArray(db.movies)) return false;
	let changed = false;
	const idMap = new Map();
	const removedIds = new Set();
	const keep = [];
	const grouped = new Map();

	for (const movie of db.movies) {
		// Cleanup: some scrapers stored multiple candidate images joined with commas.
		const nextPoster = pickFirstUrl(movie.poster);
		if (nextPoster !== String(movie.poster || "")) {
			movie.poster = nextPoster;
			changed = true;
		}
		const nextBackdrop = pickFirstUrl(movie.backdrop);
		if (nextBackdrop !== String(movie.backdrop || "")) {
			movie.backdrop = nextBackdrop;
			changed = true;
		}

		const sourceRaw = movie.sourceKey || movie.sourceUrl || movie.sourceInputUrl || movie.episodes?.find((ep) => String(ep?.url || "").trim())?.url || "";
		const isVieon = looksLikeVieonMovie(movie, sourceRaw);
		if (!isVieon) {
			keep.push(movie);
			continue;
		}

		// Drop legacy/invalid VieON rows that have no usable episode URLs.
		if (!hasAnyEpisodeUrl(movie)) {
			removedIds.add(movie.id);
			changed = true;
			continue;
		}

		const sourceKey = normalizeVieonSourceKey(sourceRaw);

		movie.contentLabel = "VieON";
		movie.sourceKey = sourceKey || normalizeVieonSourceKey(movie.sourceUrl || "") || normalizeVieonSourceKey(movie.sourceInputUrl || "");
		movie.sourceUrl = movie.sourceKey || movie.sourceUrl || "";
		movie.poster = !isPlaceholderImage(movie.poster) ? movie.poster : "";
		movie.backdrop = !isPlaceholderImage(movie.backdrop) ? movie.backdrop : movie.poster;
		const looksLikeEpisodeUrl = /tap[-_\s]?\d+|episode[-_\s]?\d+/i.test(String(sourceRaw || ""));
		const describedAsMovie = /\bphim\s*l[ẻe]\b/i.test(String(movie.description || ""));
		if (describedAsMovie && movie.type !== "Movie") {
			movie.type = "Movie";
			changed = true;
		}
		if (looksLikeEpisodeUrl && movie.type === "Movie") {
			movie.type = "Series";
			changed = true;
		}
		if (!looksLikeEpisodeUrl && (movie.type === "Series" || !movie.type)) {
			// VieON URLs without explicit episode number are usually movie/entry pages.
			movie.type = "Movie";
			changed = true;
		}
		const movieEntryKey = normalizeVieonSourceKey(movie.sourceInputUrl || movie.sourceKey || movie.sourceUrl || "");

		const cleanedEpisodes = (movie.episodes || [])
			.filter((ep) => String(ep?.url || "").trim())
			.filter((ep) => {
				const url = String(ep?.url || "");
				const no = Number(ep?.episodeNo || 0) || 0;
				const name = String(ep?.name || "").trim();
				if (/\.(m3u8|mp4|webm)(?:[?#].*)?$/i.test(url)) return true;
				if (movie.type === "Movie") {
					const normalizedUrl = normalizeVieonSourceKey(url);
					if (movieEntryKey && normalizedUrl && normalizedUrl === movieEntryKey) return true;
					if (/full\s*movie|phim\s*le|phim\s*full/i.test(name)) return true;
					return false;
				}
				if (no > 0) return true;
				if (/\b(t(?:ập|ap)|episode)\b\s*\d+/i.test(name)) return true;
				if (/full\s*movie|phim\s*le|phim\s*full/i.test(name)) return true;
				return false;
			});
		movie.episodes = mergeVieonEpisodes([], cleanedEpisodes, movie.poster);
		if (movie.type === "Movie") {
			// Ensure exactly one fallback item exists for movies.
			const direct = movie.episodes.find((ep) => /\.(m3u8|mp4|webm)(?:[?#].*)?$/i.test(String(ep?.url || "")));
			const entryUrl = movie.sourceInputUrl || movie.sourceKey || movie.sourceUrl || "";
			movie.episodes = direct
				? [direct]
				: [{
					id: movie.episodes[0]?.id || id("ep"),
					name: "Full movie",
					duration: "",
					url: entryUrl,
					isExternal: true,
					poster: movie.poster || "",
					description: "",
					episodeNo: 1,
					subtitles: movie.episodes[0]?.subtitles || { vi: DEFAULT_SAMPLE_SUBTITLES.vi, en: DEFAULT_SAMPLE_SUBTITLES.en }
				}];
			changed = true;
		}
		movie.totalEpisodes = Number(movie.totalEpisodes || 0) || movie.episodes.length;
		if (movie.type === "Movie" && movie.totalEpisodes > 1) {
			movie.totalEpisodes = 1;
			changed = true;
		}

		if (isGenericVieonTitle(movie.title)) {
			const inferred = inferTitleFromVieonUrl(movie.sourceKey || movie.sourceUrl || "");
			if (inferred) {
				movie.title = inferred;
				changed = true;
			}
		}

		const key = movie.sourceKey || ("title:" + String(movie.title || "").trim().toLowerCase());
		if (!grouped.has(key)) {
			grouped.set(key, movie);
			keep.push(movie);
			continue;
		}

		const base = grouped.get(key);
		idMap.set(movie.id, base.id);
		base.episodes = mergeVieonEpisodes(base.episodes || [], movie.episodes || [], base.poster || movie.poster);
		base.totalEpisodes = Math.max(Number(base.totalEpisodes || 0), Number(movie.totalEpisodes || 0), base.episodes.length);
		if (isGenericVieonTitle(base.title) && !isGenericVieonTitle(movie.title)) base.title = movie.title;
		if ((!base.poster || isPlaceholderImage(base.poster)) && movie.poster) base.poster = movie.poster;
		if ((!base.backdrop || isPlaceholderImage(base.backdrop)) && movie.backdrop) base.backdrop = movie.backdrop;
		if (isGenericVieonDescription(base.description) && !isGenericVieonDescription(movie.description)) base.description = movie.description;
		if ((!base.casts || !base.casts.length) && Array.isArray(movie.casts)) base.casts = movie.casts;
		if ((!base.directors || !base.directors.length) && Array.isArray(movie.directors)) base.directors = movie.directors;
		changed = true;
	}

	if (idMap.size > 0 || removedIds.size > 0) {
		Object.values(db.userData || {}).forEach((ud) => {
			ud.favorites = [...new Set((ud.favorites || []).map((x) => idMap.get(x) || x))].filter((x) => !removedIds.has(x));
			ud.watchlist = [...new Set((ud.watchlist || []).map((x) => idMap.get(x) || x))].filter((x) => !removedIds.has(x));
			const nextProgress = {};
			for (const [epId, info] of Object.entries(ud.progress || {})) {
				const mappedMovieId = idMap.get(info.movieId) || info.movieId;
				if (removedIds.has(mappedMovieId)) continue;
				if (!keep.some((m) => m.id === mappedMovieId)) continue;
				nextProgress[epId] = { ...info, movieId: mappedMovieId };
			}
			ud.progress = nextProgress;
		});
	}

	if (keep.length !== db.movies.length || changed) {
		db.movies = keep;
		return true;
	}

	return false;
}

function toBase64Url(input) {
	return Buffer.from(input)
		.toString("base64")
		.replace(/=/g, "")
		.replace(/\+/g, "-")
		.replace(/\//g, "_");
}

function fromBase64Url(input) {
	const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
	const padding = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
	return Buffer.from(base64 + padding, "base64").toString("utf8");
}

function signTokenPart(part) {
	return crypto
		.createHmac("sha256", TOKEN_SECRET)
		.update(part)
		.digest("base64")
		.replace(/=/g, "")
		.replace(/\+/g, "-")
		.replace(/\//g, "_");
}

function createToken(payload) {
	const exp = Math.floor(Date.now() / 1000) + TOKEN_EXPIRE_SECONDS;
	const part = toBase64Url(JSON.stringify({ ...payload, exp }));
	const signature = signTokenPart(part);
	return `${part}.${signature}`;
}

function verifyToken(token) {
	if (!token || typeof token !== "string" || !token.includes(".")) {
		return null;
	}

	const [part, signature] = token.split(".");
	if (!part || !signature || signTokenPart(part) !== signature) {
		return null;
	}

	try {
		const payload = JSON.parse(fromBase64Url(part));
		if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
			return null;
		}
		return payload;
	} catch {
		return null;
	}
}

function hashPassword(password, salt) {
	return crypto.pbkdf2Sync(password, salt, 310000, 32, "sha256").toString("hex");
}

function createPasswordRecord(password) {
	const salt = crypto.randomBytes(16).toString("hex");
	const passwordHash = hashPassword(password, salt);
	return { salt, passwordHash };
}

function passwordMatches(password, user) {
	const incoming = hashPassword(password, user.salt);
	const left = Buffer.from(incoming, "hex");
	const right = Buffer.from(user.passwordHash, "hex");
	if (left.length !== right.length) return false;
	return crypto.timingSafeEqual(left, right);
}

function id(prefix) {
	if (crypto.randomUUID) {
		return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
	}
	return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function safeResolve(urlPath) {
	const normalized = path.normalize(urlPath).replace(/^([.][.][/\\])+/, "");
	const uploadPrefix = path.normalize(path.join("assets", "uploads", "videos") + path.sep);
	if (normalized === path.normalize(path.join("assets", "uploads", "videos")) || normalized.startsWith(uploadPrefix)) {
		const relativeUploadPath = normalized.slice(uploadPrefix.length);
		return relativeUploadPath ? path.join(UPLOAD_VIDEO_DIR, relativeUploadPath) : UPLOAD_VIDEO_DIR;
	}
	return path.join(ROOT_DIR, normalized);
}

function parseJsonBody(req) {
	return new Promise((resolve, reject) => {
		let body = "";
		req.on("data", (chunk) => {
			body += chunk;
			if (body.length > 1024 * 1024) {
				req.destroy();
				reject(new Error("Payload too large"));
			}
		});
		req.on("end", () => {
			if (!body) {
				resolve({});
				return;
			}
			try {
				resolve(JSON.parse(body));
			} catch {
				reject(new Error("Invalid JSON"));
			}
		});
		req.on("error", reject);
	});
}

function sendJson(res, statusCode, payload) {
	res.writeHead(statusCode, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-cache"
	});
	res.end(JSON.stringify(payload));
}

function sendFile(filePath, req, res) {
	fs.stat(filePath, (err, stat) => {
		if (err || !stat.isFile()) {
			sendJson(res, err && err.code === "ENOENT" ? 404 : 500, {
				error: err && err.code === "ENOENT" ? "Not found" : "Internal server error"
			});
			return;
		}

		const ext = path.extname(filePath).toLowerCase();
		const contentType = MIME_TYPES[ext] || "application/octet-stream";
		const isVideo = [".mp4", ".webm", ".m3u8", ".ts"].includes(ext);
		const isUpload = filePath.includes(path.join("assets", "uploads"));
		const cacheControl = ext === ".html" || isVideo || isUpload ? "no-cache" : "public, max-age=86400";

		// Support HTTP Range requests for MP4/WebM so <video> can seek.
		const range = req && req.headers ? req.headers.range : null;
		if (range && (ext === ".mp4" || ext === ".webm")) {
			const m = String(range).match(/bytes=(\d+)-(\d*)/);
			if (!m) {
				res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
				res.end();
				return;
			}
			const start = Number(m[1]);
			const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
			if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
				res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
				res.end();
				return;
			}
			const chunkSize = end - start + 1;
			res.writeHead(206, {
				"Content-Type": contentType,
				"Content-Length": chunkSize,
				"Content-Range": `bytes ${start}-${end}/${stat.size}`,
				"Accept-Ranges": "bytes",
				"Cache-Control": cacheControl
			});
			fs.createReadStream(filePath, { start, end }).pipe(res);
			return;
		}

		res.writeHead(200, {
			"Content-Type": contentType,
			"Content-Length": stat.size,
			...(isVideo ? { "Accept-Ranges": "bytes" } : {}),
			"Cache-Control": cacheControl
		});
		fs.createReadStream(filePath).pipe(res);
	});
}

function ensureDir(dirPath) {
	if (!fs.existsSync(dirPath)) {
		fs.mkdirSync(dirPath, { recursive: true });
	}
}

function streamRequestToFile(req, destPath, maxBytes) {
	return new Promise((resolve, reject) => {
		let bytes = 0;
		let finished = false;
		const tmpPath = destPath + ".part";
		ensureDir(path.dirname(destPath));
		const out = fs.createWriteStream(tmpPath);

		const fail = (err) => {
			if (finished) return;
			finished = true;
			try { out.destroy(); } catch {}
			try { req.destroy(); } catch {}
			try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
			reject(err);
		};

		req.on("data", (chunk) => {
			bytes += chunk.length;
			if (maxBytes && bytes > maxBytes) {
				fail(new Error("File too large"));
				return;
			}
		});
		req.on("error", fail);
		out.on("error", fail);
		out.on("finish", () => {
			if (finished) return;
			finished = true;
			try {
				fs.renameSync(tmpPath, destPath);
			} catch (err) {
				fail(err);
				return;
			}
			resolve({ bytes });
		});

		req.pipe(out);
	});
}

// ── URL SCRAPER ────────────────────────────────────────────────────────────────

function fetchRemoteHtml(rawUrl, maxRedirects) {
	if (maxRedirects === undefined) maxRedirects = 5;
	return new Promise(function (resolve, reject) {
		if (maxRedirects <= 0) { reject(new Error("Too many redirects")); return; }
		let parsedUrl;
		try { parsedUrl = new URL(rawUrl); } catch { reject(new Error("URL khong hop le")); return; }
		const mod = parsedUrl.protocol === "https:" ? https : http;
		const options = {
			hostname: parsedUrl.hostname,
			port: parsedUrl.port || (parsedUrl.protocol === "https:" ? 443 : 80),
			path: parsedUrl.pathname + parsedUrl.search,
			method: "GET",
			timeout: 22000,
			headers: {
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
				"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
				"Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
				"Accept-Encoding": "identity",
				"Cache-Control": "no-cache",
				"Referer": "https://vieon.vn/"
			}
		};
		const req = mod.request(options, function (res) {
			if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
				const next = new URL(res.headers.location, rawUrl).href;
				res.resume();
				fetchRemoteHtml(next, maxRedirects - 1).then(resolve).catch(reject);
				return;
			}
			const chunks = [];
			res.on("data", function (c) { chunks.push(c); });
			res.on("end", function () { resolve(Buffer.concat(chunks).toString("utf8")); });
			res.on("error", reject);
		});
		req.on("error", reject);
		req.on("timeout", function () { req.destroy(); reject(new Error("Request timeout (22s)")); });
		req.end();
	});
}

function extractMeta(html, prop) {
	const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const r1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + esc + '["\'][^>]+content=["\']([^"\']+)["\']', "i");
	const r2 = new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + esc + '["\']', "i");
	const m = html.match(r1) || html.match(r2);
	return m ? m[1].trim() : null;
}

function htmlTitle(html) {
	const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
	return m ? m[1].replace(/\s*[|\-–—].*$/, "").trim() : null;
}

function deepGet(obj, keys, depth) {
	depth = depth || 0;
	if (depth > 12 || !obj || typeof obj !== "object") return undefined;
	if (Array.isArray(obj)) {
		for (const item of obj) { const r = deepGet(item, keys, depth + 1); if (r !== undefined) return r; }
		return undefined;
	}
	for (const k of keys) { if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k]; }
	for (const v of Object.values(obj)) { const r = deepGet(v, keys, depth + 1); if (r !== undefined) return r; }
	return undefined;
}

function findEpisodeArray(obj, depth) {
	depth = depth || 0;
	if (depth > 12 || !obj || typeof obj !== "object") return null;
	if (Array.isArray(obj)) {
		if (obj.length > 0 && typeof obj[0] === "object" &&
			(obj[0].title || obj[0].name || obj[0].episodeTitle || obj[0].displayName || obj[0].epTitle)) {
			return obj;
		}
		for (const item of obj) { const r = findEpisodeArray(item, depth + 1); if (r) return r; }
		return null;
	}
	for (const k of ["episodes", "episodeList", "epList", "items", "list", "contents", "children"]) {
		if (Array.isArray(obj[k]) && obj[k].length > 0) {
			const r = findEpisodeArray(obj[k], depth + 1);
			if (r) return r;
		}
	}
	for (const v of Object.values(obj)) { if (v && typeof v === "object") { const r = findEpisodeArray(v, depth + 1); if (r) return r; } }
	return null;
}

function parseEpisodeArray(arr) {
	return arr.map(function (ep, i) {
		const name = String(ep.title || ep.name || ep.displayName || ep.episodeTitle || ep.epTitle || ("Tập " + (i + 1)));
		const dur = Number(ep.duration || ep.length || ep.durationInSeconds || 0);
		const url = String(ep.streamUrl || ep.videoUrl || ep.url || ep.hls || ep.hlsUrl || ep.m3u8 || ep.mp4 || ep.sourceUrl || "");
		const poster = String(ep.poster || ep.thumbnail || ep.image || ep.coverImage || ep.horizontalThumbnail || ep.verticalThumbnail || "");
		const description = String(ep.description || ep.shortDescription || ep.synopsis || "");
		const episodeNo = Number(ep.episodeNo || ep.episodeNumber || ep.episode || i + 1) || i + 1;
		return {
			name,
			duration: dur > 0 ? Math.floor(dur / 60) + "m" : "",
			url,
			poster,
			description,
			episodeNo
		};
	});
}

function toAbsoluteUrl(baseUrl, value) {
	const raw = String(value || "").trim();
	if (!raw) return "";
	if (raw.startsWith("//")) return "https:" + raw;
	try {
		return new URL(raw, baseUrl).href;
	} catch {
		return raw;
	}
}

function decodeHtmlEntities(input) {
	return String(input || "")
		.replace(/&amp;/g, "&")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/\s+/g, " ")
		.trim();
}

function extractVieonEpisodeHints(html, sourceUrl) {
	const hints = [];
	const seen = new Set();
	const host = (() => {
		try {
			return new URL(sourceUrl).hostname;
		} catch {
			return "";
		}
	})();

	const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
	let match;
	while ((match = anchorRegex.exec(html)) !== null) {
		const hrefRaw = match[1];
		const href = toAbsoluteUrl(sourceUrl, hrefRaw);
		if (!href) continue;
		if (host && !href.includes(host)) continue;
		// Only accept real episode URLs that carry an episode number.
		// Avoid capturing unrelated recommendation links (sports/news/etc.) that can appear on VieON pages.
		if (!/tap[-_\s]?\d+|episode[-_\s]?\d+/i.test(href)) continue;

		const tagStart = match.index;
		const snippet = html.slice(tagStart, Math.min(html.length, tagStart + 700));
		const nameAttr = snippet.match(/(?:title|aria-label|data-title)=["']([^"']+)["']/i);
		const numMatch = href.match(/tap[-_\s]?(\d+)/i) || href.match(/episode[-_\s]?(\d+)/i);
		const episodeNo = numMatch ? Number(numMatch[1]) : null;
		if (!episodeNo || episodeNo <= 0) continue;
		const imageMatch = snippet.match(/(?:data-src|data-image|src|poster)=["']([^"']+)["']/i);

		const key = href.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);

		hints.push({
			url: href,
			name: decodeHtmlEntities(nameAttr ? nameAttr[1] : (episodeNo ? "Tập " + episodeNo : "")),
			episodeNo: episodeNo || 0,
			poster: toAbsoluteUrl(sourceUrl, imageMatch ? imageMatch[1] : "")
		});
	}

	return hints.sort((a, b) => (a.episodeNo || 9999) - (b.episodeNo || 9999));
}

function isPlaceholderImage(value) {
	const v = String(value || "").toLowerCase();
	if (!v) return true;
	if (v.startsWith("data:image/gif")) return true;
	if (v.includes("/logo.svg") || v.includes("/logo.png")) return true;
	return false;
}

function cleanVieonTitle(value) {
	return String(value || "")
		.replace(/\s*[|\-–—]\s*VieON.*$/i, "")
		.replace(/\s*\|\s*Xem phim.*$/i, "")
		.trim();
}

function inferTitleFromVieonUrl(sourceUrl) {
	try {
		const u = new URL(sourceUrl);
		const raw = (u.pathname.split("/").pop() || "")
			.replace(/\.html?$/i, "")
			.replace(/--eps.*$/i, "")
			.replace(/-tap-\d+$/i, "")
			.replace(/-+/g, " ")
			.trim();
		if (!raw) return "";
		return raw
			.split(" ")
			.map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
			.join(" ");
	} catch {
		return "";
	}
}

async function enrichVieonFromEpisodePages(sourceUrl, episodes, fallbackMovie) {
	const nextEpisodes = Array.isArray(episodes) ? [...episodes] : [];
	let movieTitle = cleanVieonTitle(fallbackMovie.title || "");
	let movieDesc = String(fallbackMovie.description || "");
	let moviePoster = String(fallbackMovie.poster || "");

	const candidates = nextEpisodes
		.filter((ep) => ep && ep.url)
		.slice(0, 6);

	for (let i = 0; i < candidates.length; i++) {
		const ep = candidates[i];
		try {
			const epHtml = await fetchRemoteHtml(ep.url);
			const epTitle = cleanVieonTitle(extractMeta(epHtml, "og:title") || htmlTitle(epHtml) || "");
			const epDesc = String(extractMeta(epHtml, "og:description") || "").trim();
			const epImage = toAbsoluteUrl(sourceUrl, extractMeta(epHtml, "og:image") || "");

			if (epImage && !isPlaceholderImage(epImage)) {
				ep.poster = ep.poster && !isPlaceholderImage(ep.poster) ? ep.poster : epImage;
				if (isPlaceholderImage(moviePoster)) moviePoster = epImage;
			}
			if (!ep.description && epDesc) ep.description = epDesc;
			if ((!movieDesc || /xem phim hot nhất/i.test(movieDesc)) && epDesc) movieDesc = epDesc;

			if (epTitle) {
				const parsed = epTitle.match(/^(.*?)(?:\s*[|\-–—]\s*)?(?:T(?:ập|ap)\s*\d+)?$/i);
				if (!movieTitle || /^vieon$/i.test(movieTitle)) movieTitle = (parsed && parsed[1] ? parsed[1] : epTitle).trim();
				if (!ep.name || !/^t(?:ập|ap)\s*\d+$/i.test(ep.name)) {
					const epNo = Number(ep.episodeNo || i + 1) || i + 1;
					ep.name = "Tập " + epNo;
				}
			}
		} catch {
			// ignore each episode fetch error
		}
	}

	return {
		title: movieTitle,
		description: movieDesc,
		poster: moviePoster,
		episodes: nextEpisodes
	};
}

function mergeEpisodeHints(episodes, hints, sourceUrl, defaultPoster) {
	if (!Array.isArray(episodes) || !episodes.length) {
		if (!Array.isArray(hints) || !hints.length) {
			return [{ name: "Tập 1", duration: "", url: sourceUrl, poster: defaultPoster || "", description: "", episodeNo: 1 }];
		}
		return hints.map((h, i) => ({
			name: h.name || ("Tập " + (h.episodeNo || i + 1)),
			duration: "",
			url: h.url || sourceUrl,
			poster: h.poster || defaultPoster || "",
			description: "",
			episodeNo: h.episodeNo || i + 1
		}));
	}

	const byNo = new Map(hints.map((h) => [Number(h.episodeNo || 0), h]));
	return episodes.map((ep, i) => {
		const no = Number(ep.episodeNo || i + 1) || i + 1;
		const hint = byNo.get(no) || null;
		const hintName = hint && /(?:t(?:ập|ap)\s*\d+|episode\s*\d+)/i.test(String(hint.name || "")) ? hint.name : "";
		return {
			...ep,
			name: ep.name || hintName || ("Tập " + no),
			url: ep.url || (hint && hint.url) || sourceUrl,
			poster: ep.poster || (hint && hint.poster) || defaultPoster || "",
			episodeNo: no
		};
	});
}

async function scrapeMovieUrl(sourceUrl) {
	const html = await fetchRemoteHtml(sourceUrl);

	let title = null, description = null, poster = null, backdrop = null;
	let year = new Date().getFullYear(), rating = 7.0, country = "JP";
	let genres = [], type = "Series", episodes = [];
	let ageRating = "", quality = "", totalViews = "";
	let casts = [], directors = [];
	let totalEpisodes = 0;

	// 1 ── __NEXT_DATA__ (Next.js SSR – richest source)
	const ndMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]+?)<\/script>/);
	if (ndMatch) {
		try {
			const nd = JSON.parse(ndMatch[1]);
			const pp = (nd.props && nd.props.pageProps) || {};

			const movieObj =
				pp.movieDetail || pp.contentDetail || pp.movie || pp.content || pp.detail ||
				(pp.data && (pp.data.movie || pp.data.content || pp.data.detail || pp.data)) ||
				(pp.initialData && (pp.initialData.movie || pp.initialData.content || pp.initialData)) ||
				(pp.initialState && (pp.initialState.movie || pp.initialState.content || pp.initialState));

			if (movieObj && typeof movieObj === "object" && !Array.isArray(movieObj)) {
				title       = deepGet(movieObj, ["title","name","displayName","originName","viTitle","vnTitle"]);
				description = deepGet(movieObj, ["description","shortDescription","synopsis","overview","plot","summary"]);
				poster      = deepGet(movieObj, ["poster","verticalThumbnail","thumbnail","coverImage","posterUrl","imageUrl","image","verticalImage"]);
				backdrop    = deepGet(movieObj, ["backdrop","horizontalThumbnail","cover","coverImageUrl","backdropUrl","banner","bannerImage","horizontalThumb","horizontalImage"]);
				year        = deepGet(movieObj, ["year","releaseYear","productionYear","publishYear"]);
				rating      = deepGet(movieObj, ["rating","imdbRating","score","tmdbRating"]);
				country     = deepGet(movieObj, ["country","origin","nationality","countryCode","region"]);

				const rawGenres = deepGet(movieObj, ["genres","genreList","categories","categoryList","tags"]);
				if (Array.isArray(rawGenres)) {
					genres = rawGenres.map(function (g) { return typeof g === "string" ? g : (g.name || g.title || g.displayName || ""); }).filter(Boolean);
				}

				ageRating = String(deepGet(movieObj, ["ageRating", "maturityRating", "ratingLabel", "contentRating", "limitAge"]) || "");
				quality = String(deepGet(movieObj, ["quality", "videoQuality", "resolution", "streamQuality", "displayQuality"]) || "");
				totalViews = String(deepGet(movieObj, ["viewCount", "views", "totalViews", "playCount", "watchCount"]) || "");

				const castRaw = deepGet(movieObj, ["casts", "cast", "actors", "performers", "stars"]);
				if (Array.isArray(castRaw)) {
					casts = castRaw.map(function (x) { return typeof x === "string" ? x : (x.name || x.title || x.displayName || ""); }).filter(Boolean);
				}
				const directorsRaw = deepGet(movieObj, ["directors", "director", "filmmakers"]);
				if (Array.isArray(directorsRaw)) {
					directors = directorsRaw.map(function (x) { return typeof x === "string" ? x : (x.name || x.title || x.displayName || ""); }).filter(Boolean);
				} else if (typeof directorsRaw === "string") {
					directors = [directorsRaw].filter(Boolean);
				}

				const totalEp = Number(deepGet(movieObj, ["totalEpisode","episodeCount","totalEpisodes","totalEp","numEpisodes"]));
				if (totalEp > 0) totalEpisodes = totalEp;
				if (totalEp > 1) type = "Series";

				const epArr = findEpisodeArray(movieObj);
				if (epArr && epArr.length > 0) episodes = parseEpisodeArray(epArr);
			}

			if (!episodes.length) {
				const found = findEpisodeArray(nd);
				if (found && found.length > 0) episodes = parseEpisodeArray(found);
			}
		} catch { /* ignore parse errors */ }
	}

	// 2 ── JSON-LD structured data
	const ldBlocks = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]+?)<\/script>/g) || [];
	for (const block of ldBlocks) {
		try {
			const ld = JSON.parse(block.replace(/<\/?script[^>]*>/gi, ""));
			title       = title       || ld.name       || ld.headline;
			description = description || ld.description;
			poster      = poster      || (ld.image && (ld.image.url || ld.image)) || ld.thumbnailUrl;
			year        = year        || (ld.dateCreated && new Date(ld.dateCreated).getFullYear());
			if (!episodes.length) {
				const ldEps = ld.episode || (Array.isArray(ld.containsSeason) && ld.containsSeason[0] && ld.containsSeason[0].episode);
				if (Array.isArray(ldEps) && ldEps.length > 0) {
					episodes = ldEps.map(function (ep, i) { return { name: ep.name || ("Tập " + (i + 1)), duration: "", url: ep.url || "" }; });
				}
			}
		} catch { /* ignore */ }
	}

	// 3 ── Fallback: og: meta tags + <title>
	title       = title       || extractMeta(html, "og:title")       || extractMeta(html, "title") || htmlTitle(html) || "Unknown Title";
	description = description || extractMeta(html, "og:description") || extractMeta(html, "description") || "";
	poster      = poster      || extractMeta(html, "og:image")       || "";
	backdrop    = backdrop    || extractMeta(html, "og:image:secure_url") || poster;

	if (poster   && String(poster).startsWith("//"))   poster   = "https:" + poster;
	if (backdrop && String(backdrop).startsWith("//")) backdrop = "https:" + backdrop;
	if (!backdrop) backdrop = poster;

	const sourceHost = (() => {
		try {
			return new URL(sourceUrl).hostname.toLowerCase();
		} catch {
			return "";
		}
	})();
	const isVieon = /(^|\.)vieon\.vn$/.test(sourceHost);
	const vieonHints = isVieon ? extractVieonEpisodeHints(html, sourceUrl) : [];

	if (!episodes.length) episodes = [{ name: "Tập 1", duration: "", url: sourceUrl }];
	episodes = mergeEpisodeHints(episodes, vieonHints, sourceUrl, poster);
	episodes = episodes.map(function (ep, i) {
		const epPoster = ep.poster && String(ep.poster).startsWith("//") ? "https:" + ep.poster : ep.poster;
		return {
			...ep,
			poster: String(epPoster || poster || "").trim(),
			description: String(ep.description || "").trim(),
			episodeNo: Number(ep.episodeNo || i + 1) || i + 1,
			url: toAbsoluteUrl(sourceUrl, ep.url || sourceUrl)
		};
	});

	if (isVieon) {
		const inferred = inferTitleFromVieonUrl(sourceUrl);
		if (!title || /^vieon$/i.test(String(title).trim())) {
			title = inferred || title;
		}
		if (isPlaceholderImage(poster) || isPlaceholderImage(backdrop) || !description || /xem phim hot nhất/i.test(description)) {
			const enriched = await enrichVieonFromEpisodePages(sourceUrl, episodes, { title, description, poster });
			episodes = enriched.episodes;
			title = enriched.title || title;
			description = enriched.description || description;
			if (!isPlaceholderImage(enriched.poster)) {
				poster = enriched.poster;
				backdrop = isPlaceholderImage(backdrop) ? enriched.poster : backdrop;
			}
		}
	}

	if (isVieon) {
		const looksLikeEpisodeUrl = /tap[-_\s]?\d+|episode[-_\s]?\d+/i.test(String(sourceUrl || ""));
		const likelyMovie = !looksLikeEpisodeUrl && episodes.length <= 1 && (totalEpisodes <= 1 || totalEpisodes === 0);
		if (likelyMovie) {
			type = "Movie";
			if (!episodes.length) {
				episodes = [{ name: "Full movie", duration: "", url: sourceUrl, poster, description: "", episodeNo: 1 }];
			} else if (episodes.length === 1) {
				episodes[0] = {
					...episodes[0],
					name: episodes[0].name && String(episodes[0].name).trim() ? episodes[0].name : "Full movie",
					episodeNo: 1,
					url: episodes[0].url || sourceUrl
				};
			}
		} else if (episodes.length > 1) {
			type = "Series";
			quality = quality || "Full HD";
		}
	}

	if (!totalEpisodes && description) {
		const m = String(description).match(/(\d+)\s*t(?:ập|ap)/i);
		if (m) totalEpisodes = Number(m[1]) || 0;
	}
	if (!totalEpisodes) totalEpisodes = episodes.length;

	return {
		title:       String(title       || "Untitled").trim(),
		description: String(description || "").trim(),
		poster:      String(poster      || "").trim(),
		backdrop:    String(backdrop    || "").trim(),
		year:        Number(year)        || new Date().getFullYear(),
		rating:      Math.min(10, Math.max(0, Number(rating) || 7.0)),
		country:     String(country || "JP").trim().toUpperCase().slice(0, 2),
		genres:      genres.length ? genres : ["Anime"],
		type:        episodes.length > 1 ? "Series" : type,
		ageRating:   ageRating || "T13",
		quality:     quality || "Full HD",
		totalViews:  totalViews || "",
		casts,
		directors,
		totalEpisodes,
		episodes
	};
}

// ── END SCRAPER ────────────────────────────────────────────────────────────────

function defaultDatabase() {
	const adminPassword = createPasswordRecord("admin123");
	const demoPassword = createPasswordRecord("demo123");

	return {
		users: [
			{
				id: "u_admin",
				name: "Admin",
				email: "admin@streambox.local",
				role: "admin",
				salt: adminPassword.salt,
				passwordHash: adminPassword.passwordHash,
				createdAt: Date.now()
			},
			{
				id: "u_demo",
				name: "Demo User",
				email: "demo@streambox.local",
				role: "user",
				salt: demoPassword.salt,
				passwordHash: demoPassword.passwordHash,
				createdAt: Date.now()
			}
		],
		movies: makeSeedMovies(),
		banners: [
			{
				id: "b_1",
				title: "Demo Library",
				subtitle: "Sample clips for player and subtitle testing",
				image: "https://images.unsplash.com/photo-1460881680858-30d872d5b530?auto=format&fit=crop&w=1600&q=70",
				active: true
			}
		],
		schedules: [
			{
				id: "s_1",
				title: "Sample clip showcase",
				startsAt: "2026-03-25T19:30:00+07:00",
				channel: "Demo Channel"
			}
		],
		userData: {
			u_admin: { favorites: [], watchlist: [], progress: {} },
			u_demo: { favorites: [], watchlist: [], progress: {} }
		}
	};
}

function ensureDatabase() {
	ensureUploadDirs();
	if (!fs.existsSync(DATA_DIR)) {
		fs.mkdirSync(DATA_DIR, { recursive: true });
	}
	if (!fs.existsSync(DB_FILE)) {
		let initialDb = defaultDatabase();
		if (fs.existsSync(DB_SEED_FILE)) {
			try {
				initialDb = JSON.parse(fs.readFileSync(DB_SEED_FILE, "utf8"));
			} catch {
				initialDb = defaultDatabase();
			}
		}
		fs.writeFileSync(DB_FILE, JSON.stringify(initialDb, null, 2), "utf8");
	}
}

function readDb() {
	ensureDatabase();
	const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
	const migrated = migrateLegacySampleCatalog(db);
	const normalized = normalizeSamplePresentation(migrated.db);
	const seeded = ensureSeedMoviesPresent(migrated.db);
	const vieonNormalized = normalizeVieonCatalog(migrated.db);
	if (migrated.changed || normalized || seeded || vieonNormalized) {
		writeDb(migrated.db);
	}
	return migrated.db;
}

function writeDb(nextDb) {
	fs.writeFileSync(DB_FILE, JSON.stringify(nextDb, null, 2), "utf8");
}

function sanitizeUser(user) {
	return {
		id: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
		createdAt: user.createdAt
	};
}

function getBearerToken(req) {
	const auth = req.headers.authorization || "";
	if (!auth.startsWith("Bearer ")) return null;
	return auth.slice("Bearer ".length).trim();
}

function getUserFromRequest(req, db) {
	const token = getBearerToken(req);
	const payload = verifyToken(token);
	if (!payload || !payload.uid) return null;
	return db.users.find((user) => user.id === payload.uid) || null;
}

function getOrCreateUserData(db, userId) {
	if (!db.userData[userId]) {
		db.userData[userId] = { favorites: [], watchlist: [], progress: {} };
	}
	return db.userData[userId];
}

function scoreTrending(movie) {
	const freshness = Math.max(0, 2027 - Number(movie.year || 2020));
	return Number(movie.rating || 0) * 10 + (8 - freshness) + (movie.type === "Series" ? 2 : 0);
}

function filterMovies(movies, query) {
	const q = String(query.q || "").trim().toLowerCase();
	const genre = String(query.genre || "All");
	const country = String(query.country || "All");
	const year = String(query.year || "All");
	const sort = String(query.sort || "trending");

	let list = movies.filter((movie) => {
		const matchQuery =
			!q ||
			[movie.title, movie.description, movie.country, (movie.genres || []).join(" ")]
				.join(" ")
				.toLowerCase()
				.includes(q);
		const matchGenre = genre === "All" || (movie.genres || []).includes(genre);
		const matchCountry = country === "All" || movie.country === country;
		const matchYear = year === "All" || String(movie.year) === year;
		return matchQuery && matchGenre && matchCountry && matchYear;
	});

	if (sort === "rating") {
		list = list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
	} else if (sort === "newest") {
		list = list.sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
	} else {
		list = list.sort((a, b) => scoreTrending(b) - scoreTrending(a));
	}

	return list;
}

function normalizeGenreList(input) {
	const out = [];
	const pushToken = (value) => {
		const tokens = String(value || "")
			.split(/[,;|]/)
			.map((x) => x.trim())
			.filter(Boolean);
		out.push(...tokens);
	};

	if (Array.isArray(input)) {
		input.forEach((x) => pushToken(x));
	} else if (input !== undefined && input !== null) {
		pushToken(input);
	}

	return [...new Set(out)].filter(Boolean);
}

function routeNotFound(res) {
	sendJson(res, 404, { error: "Route not found" });
}

async function handleApi(req, res, parsedUrl) {
	const pathname = parsedUrl.pathname || "/";
	const method = req.method || "GET";
	const db = readDb();

	if (pathname === "/api/health" || pathname === "/health") {
		sendJson(res, 200, { status: "ok" });
		return;
	}

	if (pathname === "/api/bootstrap" && method === "GET") {
		const movies = filterMovies(db.movies, {});
		sendJson(res, 200, {
			movies,
			banners: db.banners.filter((x) => x.active !== false),
			schedules: db.schedules,
			genres: ["All", ...new Set(db.movies.flatMap((m) => m.genres || []))],
			countries: ["All", ...new Set(db.movies.map((m) => m.country))],
			years: ["All", ...new Set(db.movies.map((m) => m.year).sort((a, b) => b - a))]
		});
		return;
	}

	if (pathname === "/api/catalog" && method === "GET") {
		sendJson(res, 200, { items: filterMovies(db.movies, parsedUrl.query || {}) });
		return;
	}

	if (pathname.startsWith("/api/movies/") && method === "GET") {
		const movieId = pathname.split("/").pop();
		const movie = db.movies.find((item) => item.id === movieId);
		if (!movie) {
			sendJson(res, 404, { error: "Movie not found" });
			return;
		}
		sendJson(res, 200, movie);
		return;
	}

	if (pathname === "/api/banners" && method === "GET") {
		sendJson(res, 200, db.banners.filter((x) => x.active !== false));
		return;
	}

	if (pathname === "/api/schedules" && method === "GET") {
		sendJson(res, 200, db.schedules);
		return;
	}

	if (pathname === "/api/auth/register" && method === "POST") {
		let body;
		try {
			body = await parseJsonBody(req);
		} catch (error) {
			sendJson(res, 400, { error: error.message });
			return;
		}

		const name = String(body.name || "").trim();
		const email = String(body.email || "").trim().toLowerCase();
		const password = String(body.password || "");

		if (!name || !email || password.length < 6) {
			sendJson(res, 400, { error: "Invalid register payload" });
			return;
		}

		if (db.users.some((u) => u.email === email)) {
			sendJson(res, 409, { error: "Email already used" });
			return;
		}

		const passwordRecord = createPasswordRecord(password);
		const user = {
			id: id("u"),
			name,
			email,
			role: "user",
			salt: passwordRecord.salt,
			passwordHash: passwordRecord.passwordHash,
			createdAt: Date.now()
		};

		db.users.push(user);
		getOrCreateUserData(db, user.id);
		writeDb(db);

		const token = createToken({ uid: user.id, role: user.role });
		sendJson(res, 201, { token, user: sanitizeUser(user) });
		return;
	}

	if (pathname === "/api/auth/login" && method === "POST") {
		let body;
		try {
			body = await parseJsonBody(req);
		} catch (error) {
			sendJson(res, 400, { error: error.message });
			return;
		}

		const email = String(body.email || "").trim().toLowerCase();
		const password = String(body.password || "");
		const user = db.users.find((item) => item.email === email);

		if (!user || !passwordMatches(password, user)) {
			sendJson(res, 401, { error: "Invalid credentials" });
			return;
		}

		const token = createToken({ uid: user.id, role: user.role });
		sendJson(res, 200, { token, user: sanitizeUser(user) });
		return;
	}

	if (pathname === "/api/auth/me" && method === "GET") {
		const user = getUserFromRequest(req, db);
		if (!user) {
			sendJson(res, 401, { error: "Unauthorized" });
			return;
		}
		sendJson(res, 200, { user: sanitizeUser(user) });
		return;
	}

	if (pathname.startsWith("/api/user/")) {
		const user = getUserFromRequest(req, db);
		if (!user) {
			sendJson(res, 401, { error: "Unauthorized" });
			return;
		}

		const userData = getOrCreateUserData(db, user.id);

		if (pathname === "/api/user/favorites" && method === "GET") {
			const movies = db.movies.filter((movie) => userData.favorites.includes(movie.id));
			sendJson(res, 200, { ids: userData.favorites, items: movies });
			return;
		}

		if (pathname === "/api/user/watchlist" && method === "GET") {
			const movies = db.movies.filter((movie) => userData.watchlist.includes(movie.id));
			sendJson(res, 200, { ids: userData.watchlist, items: movies });
			return;
		}

		if (pathname === "/api/user/favorites/toggle" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const movieId = String(body.movieId || "");
			if (!db.movies.some((movie) => movie.id === movieId)) {
				sendJson(res, 404, { error: "Movie not found" });
				return;
			}

			if (userData.favorites.includes(movieId)) {
				userData.favorites = userData.favorites.filter((x) => x !== movieId);
			} else {
				userData.favorites.push(movieId);
			}
			writeDb(db);
			sendJson(res, 200, { ids: userData.favorites });
			return;
		}

		if (pathname === "/api/user/watchlist/toggle" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const movieId = String(body.movieId || "");
			if (!db.movies.some((movie) => movie.id === movieId)) {
				sendJson(res, 404, { error: "Movie not found" });
				return;
			}

			if (userData.watchlist.includes(movieId)) {
				userData.watchlist = userData.watchlist.filter((x) => x !== movieId);
			} else {
				userData.watchlist.push(movieId);
			}
			writeDb(db);
			sendJson(res, 200, { ids: userData.watchlist });
			return;
		}

		if (pathname === "/api/user/progress" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const movieId = String(body.movieId || "");
			const episodeId = String(body.episodeId || "");
			const episodeName = String(body.episodeName || "Episode");
			const seconds = Number(body.seconds || 0);
			const duration = Number(body.duration || 0);
			const percent = duration > 0 ? Math.round((seconds / duration) * 100) : 0;

			if (!movieId || !episodeId || !Number.isFinite(seconds)) {
				sendJson(res, 400, { error: "Invalid progress payload" });
				return;
			}

			userData.progress[episodeId] = {
				movieId,
				episodeName,
				seconds: Math.max(0, Math.floor(seconds)),
				duration: Math.max(0, Math.floor(duration)),
				percent: Math.max(0, Math.min(100, percent)),
				updatedAt: Date.now()
			};

			writeDb(db);
			sendJson(res, 200, { ok: true });
			return;
		}

		if (pathname === "/api/user/continue" && method === "GET") {
			const entries = Object.entries(userData.progress)
				.map(([episodeId, info]) => ({ episodeId, ...info }))
				.filter((entry) => entry.percent > 1 && entry.percent < 100)
				.sort((a, b) => b.updatedAt - a.updatedAt)
				.slice(0, 12);
			sendJson(res, 200, entries);
			return;
		}
	}

	if (pathname.startsWith("/api/admin/")) {
		const user = getUserFromRequest(req, db);
		if (!user || user.role !== "admin") {
			sendJson(res, 403, { error: "Admin only" });
			return;
		}

		if (pathname === "/api/admin/upload-video" && (method === "PUT" || method === "POST")) {
			const movieId = String(parsedUrl.searchParams.get("movieId") || "").trim();
			const episodeId = String(parsedUrl.searchParams.get("episodeId") || "").trim();
			const mode = String(parsedUrl.searchParams.get("mode") || "episode").trim();
			const rawName = String(req.headers["x-filename"] || "video.mp4");
			const safeName = decodeURIComponent(rawName)
				.replace(/[^a-z0-9._-]+/gi, "_")
				.slice(0, 120) || "video.mp4";
			const ext = (path.extname(safeName) || ".mp4").toLowerCase();
			if (!movieId) {
				sendJson(res, 400, { error: "movieId is required" });
				return;
			}
			if (ext !== ".mp4" && ext !== ".webm") {
				sendJson(res, 400, { error: "Only .mp4 or .webm uploads are supported" });
				return;
			}
			const movie = db.movies.find((m) => m.id === movieId);
			if (!movie) {
				sendJson(res, 404, { error: "Movie not found" });
				return;
			}
			if (mode === "episode" && episodeId && !Array.isArray(movie.episodes)) {
				movie.episodes = [];
			}

			const uploadsDir = path.join(ROOT_DIR, "assets", "uploads", "videos", movieId);
			ensureDir(uploadsDir);
			const targetKey = mode === "movie" ? "movie" : (episodeId || "movie");
			const fileName = `${targetKey}${ext}`;
			const absPath = path.join(uploadsDir, fileName);
			const publicUrl = `/assets/uploads/videos/${encodeURIComponent(movieId)}/${encodeURIComponent(fileName)}`;
			const maxBytes = 5 * 1024 * 1024 * 1024; // 5GB

			try {
				await streamRequestToFile(req, absPath, maxBytes);
			} catch (error) {
				sendJson(res, 413, { error: error.message || "Upload failed" });
				return;
			}

			const treatAsMovie = mode === "movie" || String(movie.type || "").toLowerCase() === "movie" || /\bphim\s*l[ẻe]\b/i.test(String(movie.description || ""));
			if (treatAsMovie) {
				movie.type = "Movie";
				movie.totalEpisodes = 1;
				movie.episodes = [
					{
						id: (movie.episodes && movie.episodes[0] && movie.episodes[0].id) ? movie.episodes[0].id : id("ep"),
						name: "Full movie",
						duration: (movie.episodes && movie.episodes[0] && movie.episodes[0].duration) ? movie.episodes[0].duration : "",
						url: publicUrl,
						isExternal: false,
						poster: movie.poster || "",
						description: (movie.episodes && movie.episodes[0] && movie.episodes[0].description) ? movie.episodes[0].description : "",
						episodeNo: 1,
						subtitles: (movie.episodes && movie.episodes[0] && movie.episodes[0].subtitles) ? movie.episodes[0].subtitles : { vi: DEFAULT_SAMPLE_SUBTITLES.vi, en: DEFAULT_SAMPLE_SUBTITLES.en }
					}
				];
			} else {
				if (!episodeId) {
					sendJson(res, 400, { error: "episodeId is required for series uploads" });
					return;
				}
				const ep = (movie.episodes || []).find((x) => x.id === episodeId);
				if (!ep) {
					sendJson(res, 404, { error: "Episode not found" });
					return;
				}
				ep.url = publicUrl;
				ep.isExternal = false;
			}

			writeDb(db);
			sendJson(res, 200, { ok: true, movieId, episodeId: episodeId || null, url: publicUrl });
			return;
		}

		if (pathname === "/api/admin/movies" && method === "GET") {
			sendJson(res, 200, db.movies);
			return;
		}

		if (pathname === "/api/admin/movies" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const posterUrl = String(body.poster || "").trim();
			const backdropUrl = String(body.backdrop || "").trim();
			if (!posterUrl || !backdropUrl) {
				sendJson(res, 400, {
					error: "Please provide real poster and backdrop URLs that match the movie title."
				});
				return;
			}

			const movie = {
				id: id("m"),
				title: String(body.title || "Untitled"),
				year: Number(body.year || new Date().getFullYear()),
				rating: Number(body.rating || 7.0),
				country: String(body.country || "US"),
				genres: Array.isArray(body.genres)
					? body.genres
					: String(body.genres || "Drama")
							.split(",")
							.map((x) => x.trim())
							.filter(Boolean),
				type: String(body.type || "Movie"),
				description: String(body.description || "No description"),
				poster: posterUrl,
				backdrop: backdropUrl,
				episodes: []
			};

			db.movies.push(movie);
			writeDb(db);
			sendJson(res, 201, movie);
			return;
		}

		if (pathname.startsWith("/api/admin/movies/") && method === "PUT") {
			const movieId = pathname.split("/").pop();
			const movie = db.movies.find((item) => item.id === movieId);
			if (!movie) {
				sendJson(res, 404, { error: "Movie not found" });
				return;
			}

			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			movie.title = String(body.title || movie.title);
			movie.year = Number(body.year || movie.year);
			movie.rating = Number(body.rating || movie.rating);
			movie.country = String(body.country || movie.country);
			movie.type = String(body.type || movie.type);
			movie.description = String(body.description || movie.description);
			if (body.poster !== undefined) {
				movie.poster = String(body.poster || movie.poster);
			}
			if (body.backdrop !== undefined) {
				movie.backdrop = String(body.backdrop || movie.backdrop);
			}
			if (body.genres) {
				movie.genres = Array.isArray(body.genres)
					? body.genres
					: String(body.genres)
							.split(",")
							.map((x) => x.trim())
							.filter(Boolean);
			}

			writeDb(db);
			sendJson(res, 200, movie);
			return;
		}

		if (pathname.startsWith("/api/admin/movies/") && method === "DELETE") {
			const movieId = pathname.split("/").pop();
			db.movies = db.movies.filter((item) => item.id !== movieId);
			Object.keys(db.userData).forEach((userId) => {
				const userData = db.userData[userId];
				userData.favorites = userData.favorites.filter((x) => x !== movieId);
				userData.watchlist = userData.watchlist.filter((x) => x !== movieId);
				Object.keys(userData.progress).forEach((episodeId) => {
					if (userData.progress[episodeId].movieId === movieId) {
						delete userData.progress[episodeId];
					}
				});
			});
			writeDb(db);
			sendJson(res, 200, { ok: true });
			return;
		}

		const addEpisodeMatch = pathname.match(/^\/api\/admin\/movies\/([^/]+)\/episodes$/);
		if (addEpisodeMatch && method === "POST") {
			const movieId = addEpisodeMatch[1];
			const movie = db.movies.find((item) => item.id === movieId);
			if (!movie) {
				sendJson(res, 404, { error: "Movie not found" });
				return;
			}

			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const videoUrl = String(body.url || "").trim();
			if (!videoUrl) {
				sendJson(res, 400, {
					error: "Video URL is required. The old default sample video fallback has been removed."
				});
				return;
			}

			const episode = {
				id: id("ep"),
				name: String(body.name || `Episode ${movie.episodes.length + 1}`),
				duration: String(body.duration || "45m"),
				url: videoUrl,
				subtitles: {
					vi: String(body.subtitleVi || ""),
					en: String(body.subtitleEn || "")
				}
			};

			movie.episodes.push(episode);
			writeDb(db);
			sendJson(res, 201, episode);
			return;
		}

		if (pathname === "/api/admin/banners" && method === "GET") {
			sendJson(res, 200, db.banners);
			return;
		}

		if (pathname === "/api/admin/banners" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const banner = {
				id: id("b"),
				title: String(body.title || "Banner"),
				subtitle: String(body.subtitle || ""),
				image: String(body.image || ""),
				active: body.active !== false
			};

			db.banners.push(banner);
			writeDb(db);
			sendJson(res, 201, banner);
			return;
		}

		if (pathname.startsWith("/api/admin/banners/") && method === "DELETE") {
			const bannerId = pathname.split("/").pop();
			db.banners = db.banners.filter((item) => item.id !== bannerId);
			writeDb(db);
			sendJson(res, 200, { ok: true });
			return;
		}

		if (pathname === "/api/admin/schedules" && method === "GET") {
			sendJson(res, 200, db.schedules);
			return;
		}

		if (pathname === "/api/admin/schedules" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const schedule = {
				id: id("s"),
				title: String(body.title || "New schedule"),
				startsAt: String(body.startsAt || new Date(Date.now() + 3600 * 1000).toISOString()),
				channel: String(body.channel || "StreamBox Live")
			};

			db.schedules.push(schedule);
			writeDb(db);
			sendJson(res, 201, schedule);
			return;
		}

		if (pathname.startsWith("/api/admin/schedules/") && method === "DELETE") {
			const scheduleId = pathname.split("/").pop();
			db.schedules = db.schedules.filter((item) => item.id !== scheduleId);
			writeDb(db);
			sendJson(res, 200, { ok: true });
			return;
		}

		if (pathname === "/api/admin/normalize" && method === "POST") {
			const before = Array.isArray(db.movies) ? db.movies.length : 0;
			const changed = normalizeVieonCatalog(db);
			const after = Array.isArray(db.movies) ? db.movies.length : 0;
			if (changed) {
				writeDb(db);
			}
			sendJson(res, 200, { ok: true, changed, before, after });
			return;
		}

		if (pathname === "/api/admin/import" && method === "POST") {
			let body;
			try {
				body = await parseJsonBody(req);
			} catch (error) {
				sendJson(res, 400, { error: error.message });
				return;
			}

			const importUrl = String(body.url || "").trim();
			if (!importUrl.startsWith("http")) {
				sendJson(res, 400, { error: "Vui long nhap URL hop le (bat dau bang http/https)" });
				return;
			}
			const sourceKey = normalizeVieonSourceKey(importUrl);

			let scraped;
			try {
				scraped = await scrapeMovieUrl(importUrl);
			} catch (err) {
				sendJson(res, 502, { error: "Khong the lay du lieu: " + err.message });
				return;
			}

			const overrideGenres = normalizeGenreList(body.genres);
			const scrapedGenres = normalizeGenreList(scraped && scraped.genres);
			const finalGenres = overrideGenres.length ? overrideGenres : (scrapedGenres.length ? scrapedGenres : ["Khac"]);

			const existingMovie = db.movies.find((m) => {
				const currentKey = normalizeVieonSourceKey(m.sourceKey || m.sourceUrl || "");
				return (
					(currentKey && currentKey === sourceKey) ||
					String(m.sourceUrl || "") === importUrl ||
					(String(m.title || "").trim().toLowerCase() === String(scraped.title || "").trim().toLowerCase() && m.contentLabel === "VieON")
				);
			});
			const previousEpisodes = Array.isArray(existingMovie?.episodes) ? existingMovie.episodes : [];

			const movie = {
				id: existingMovie ? existingMovie.id : id("m"),
				title: scraped.title,
				year: scraped.year,
				rating: scraped.rating,
				country: scraped.country,
				genres: finalGenres,
				type: scraped.type,
				contentLabel: "VieON",
				ageRating: scraped.ageRating,
				quality: scraped.quality,
				totalViews: scraped.totalViews,
				totalEpisodes: Number(scraped.totalEpisodes || 0) || 0,
				casts: Array.isArray(scraped.casts) ? scraped.casts : [],
				directors: Array.isArray(scraped.directors) ? scraped.directors : [],
				sourceKey,
				sourceUrl: sourceKey,
				sourceInputUrl: importUrl,
				description: scraped.description,
				poster: scraped.poster,
				backdrop: scraped.backdrop,
				episodes: scraped.episodes.map((ep) => {
					const matched = previousEpisodes.find((oldEp) =>
						(Number(oldEp.episodeNo || 0) > 0 && Number(oldEp.episodeNo || 0) === Number(ep.episodeNo || 0)) ||
						(String(oldEp.url || "").trim() && String(oldEp.url || "").trim() === String(ep.url || "").trim())
					);
					return {
						id: matched?.id || id("ep"),
					name: ep.name,
					duration: ep.duration || "",
					url: ep.url || "",
					isExternal: !/\.(m3u8|mp4|webm)(?:[?#].*)?$/i.test(String(ep.url || "")),
					poster: ep.poster || scraped.poster,
					description: ep.description || "",
					episodeNo: Number(ep.episodeNo || 0) || 0,
					subtitles: matched?.subtitles || { vi: DEFAULT_SAMPLE_SUBTITLES.vi, en: DEFAULT_SAMPLE_SUBTITLES.en }
					};
				})
			};

			if (existingMovie) {
				const idx = db.movies.findIndex((m) => m.id === existingMovie.id);
				db.movies[idx] = movie;
			} else {
				db.movies.push(movie);
			}
			writeDb(db);
			sendJson(res, existingMovie ? 200 : 201, { movie, episodesFound: scraped.episodes.length, updated: !!existingMovie });
			return;
		}
	}

	routeNotFound(res);
}

const server = http.createServer(async (req, res) => {
	try {
		const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
		const pathname = parsedUrl.pathname || "/";

		if (pathname.startsWith("/api/") || pathname === "/health") {
			await handleApi(req, res, parsedUrl);
			return;
		}

		let filePath = pathname === "/" ? path.join(ROOT_DIR, "index.html") : safeResolve(pathname);
		if (!filePath.startsWith(ROOT_DIR)) {
			sendJson(res, 403, { error: "Forbidden" });
			return;
		}

		if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
			filePath = path.join(filePath, "index.html");
		}

		sendFile(filePath, req, res);
	} catch (error) {
		sendJson(res, 500, { error: "Unexpected server error", detail: error.message });
	}
});

ensureDatabase();

function startListening({ startPort = PORT, maxRetries = 15 } = {}) {
	let currentPort = Number(startPort) || 3000;
	let retries = 0;
	let started = false;

	const logStarted = () => {
		if (started) return;
		started = true;
		console.log(`StreamBox running at http://localhost:${PORT}`);
		console.log("Demo admin: admin@streambox.local / admin123");
		console.log("Demo user: demo@streambox.local / demo123");
	};

	const attemptListen = () => {
		PORT = currentPort;
		server.listen(PORT, HOST, logStarted);
	};

	server.on("error", (err) => {
		const code = err && err.code;
		if (code === "EADDRINUSE" && retries < maxRetries) {
			console.log(`Port ${PORT} is in use. Retrying on ${PORT + 1}...`);
			retries += 1;
			currentPort += 1;
			setTimeout(attemptListen, 150);
			return;
		}
		console.error("Failed to start server:", err);
		process.exitCode = 1;
	});

	attemptListen();
}

startListening();
