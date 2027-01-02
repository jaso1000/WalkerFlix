package com.walkerflix.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient

// ---- Server: profiles and watch state (mirrors src/lib/profiles.ts and src/lib/watchState.ts) ----

@Serializable
data class Profile(
    val id: String,
    val name: String,
    val kids: String? = null,
    /** A kids profile that only gets what's on its My List: no search or browsing, and someone else adds to it. */
    val listOnly: Boolean = false,
    /** Sections a kids profile goes without (Edit profile). */
    val noSpin: Boolean = false,
    val noFranchises: Boolean = false,
    val pin: String? = null,
    val servicesFrom: String? = null,
    val color: Int? = null,
    val avatar: String? = null,
    val photo: String? = null,
) {
    /** Whose services (TMDB, InfiniDysk, indexers) this profile uses. */
    val servicesId get() = servicesFrom ?: id
    val onlyList get() = kids != null && listOnly
    /** With only a list there's nothing to browse, so that has no Franchises either. */
    fun goesWithout(section: String) = kids != null && when (section) { "spin" -> noSpin; "franchises" -> noFranchises || listOnly; else -> false }
}

val PROFILE_COLORS = listOf(0xFF5B8DEF, 0xFFE5A00D, 0xFFE0567A, 0xFF3DBE8B, 0xFF9B6CF0, 0xFFF0784A, 0xFF2FB5C9, 0xFFC2C94A)

@Serializable
data class ListItem(
    val tmdbId: Int,
    val type: String,
    val title: String,
    val poster: String? = null,
    val year: String? = null,
    val addedAt: Long = 0,
)

@Serializable
data class Progress(
    val tmdbId: Int,
    val type: String,
    val title: String,
    val poster: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val episodeTitle: String? = null,
    val position: Double = 0.0,
    val duration: Double = 0.0,
    val updatedAt: Long = 0,
    val watched: Boolean = false,
    val imdbId: String? = null,
    val tvdbId: Int? = null,
    val year: Int? = null,
    val runtimeMinutes: Int? = null,
    /** The release being watched, so Resume picks up the same file. */
    val release: Release? = null,
) {
    val key get() = progressKey(type, tmdbId, season, episode)
}

fun progressKey(type: String, tmdbId: Int, season: Int? = null, episode: Int? = null) =
    if (type == "tv" && season != null && episode != null) "tv:$tmdbId:$season:$episode" else "$type:$tmdbId"

@Serializable
data class WatchState(
    val list: List<ListItem> = emptyList(), val progress: Map<String, Progress> = emptyMap(),
    /** What a grown-up has hidden from this kids profile, as "tv:1". The server leaves them out of the rest already. */
    val hidden: Set<String> = emptySet(),
    /** What a grown-up let it have although it's rated above its level, the same way. */
    val allowed: Set<String> = emptySet(),
)

/** A kids profile and what's hidden from it. */
@Serializable
data class KidHidden(val id: String, val name: String, val kids: String? = null, val titles: List<ListItem> = emptyList()) {
    fun has(i: ListItem) = titles.any { it.type == i.type && it.tmdbId == i.tmdbId }
}

@Serializable
data class LoginResult(val username: String, val sessionId: String? = null)

/** A sign-in waiting to be approved on a phone. `page` is what the QR code opens. */
@Serializable
data class LinkStart(val code: String, val secret: String, val expiresIn: Int = 600, val page: String = "")

@Serializable
data class LinkResult(val state: String = "", val username: String = "", val sessionId: String? = null)

// ---- TMDB (through the server's /api/proxy/:profile/tmdb) ----

@Serializable
data class TmdbItem(
    val id: Int,
    val title: String? = null,
    val name: String? = null,
    @SerialName("media_type") val mediaType: String? = null,
    @SerialName("poster_path") val posterPath: String? = null,
    @SerialName("backdrop_path") val backdropPath: String? = null,
    @SerialName("profile_path") val profilePath: String? = null,
    @SerialName("release_date") val releaseDate: String? = null,
    @SerialName("first_air_date") val firstAirDate: String? = null,
    @SerialName("vote_average") val voteAverage: Double? = null,
    val popularity: Double? = null,
    val overview: String? = null,
    @SerialName("genre_ids") val genreIds: List<Int> = emptyList(),
    @SerialName("original_language") val originalLanguage: String? = null,
    /** People only, in search. */
    @SerialName("known_for") val knownFor: List<TmdbItem> = emptyList(),
) {
    val label get() = title ?: name ?: ""
    val date get() = releaseDate ?: firstAirDate
    fun typeOr(fallback: String) = mediaType ?: if (title != null) "movie" else if (name != null) "tv" else fallback
}

@Serializable
data class TmdbPage(val results: List<TmdbItem> = emptyList(), @SerialName("total_pages") val totalPages: Int = 1)

/** One page of a list, and how many there are. */
data class Paged(val items: List<TmdbItem>, val totalPages: Int)

@Serializable
data class Genre(val id: Int, val name: String)

@Serializable
data class SeasonSummary(
    @SerialName("season_number") val number: Int,
    @SerialName("episode_count") val episodeCount: Int = 0,
    val name: String? = null,
    @SerialName("air_date") val airDate: String? = null,
)

@Serializable
data class EpisodeRef(
    @SerialName("season_number") val season: Int,
    @SerialName("episode_number") val episode: Int,
    @SerialName("air_date") val airDate: String? = null,
    val name: String? = null,
)

@Serializable
data class ExternalIds(@SerialName("imdb_id") val imdbId: String? = null, @SerialName("tvdb_id") val tvdbId: Int? = null)

@Serializable
data class Detail(
    val id: Int,
    val title: String? = null,
    val name: String? = null,
    val overview: String? = null,
    @SerialName("poster_path") val posterPath: String? = null,
    @SerialName("backdrop_path") val backdropPath: String? = null,
    @SerialName("release_date") val releaseDate: String? = null,
    @SerialName("first_air_date") val firstAirDate: String? = null,
    @SerialName("vote_average") val voteAverage: Double? = null,
    val runtime: Int? = null,
    @SerialName("episode_run_time") val episodeRunTime: List<Int> = emptyList(),
    val genres: List<Genre> = emptyList(),
    val seasons: List<SeasonSummary> = emptyList(),
    @SerialName("number_of_seasons") val numberOfSeasons: Int? = null,
    /** In US dollars; 0 when nobody has said. */
    val budget: Long = 0, val revenue: Long = 0,
    @SerialName("imdb_id") val imdbId: String? = null,
    @SerialName("external_ids") val externalIds: ExternalIds? = null,
    @SerialName("last_episode_to_air") val lastEpisode: EpisodeRef? = null,
    @SerialName("next_episode_to_air") val nextEpisode: EpisodeRef? = null,
    val images: Images? = null,
    val status: String? = null,
    @SerialName("original_language") val originalLanguage: String? = null,
    @SerialName("production_companies") val companies: List<Genre> = emptyList(),
    @SerialName("production_countries") val countries: List<Country> = emptyList(),
    val networks: List<Genre> = emptyList(),
    @SerialName("last_air_date") val lastAirDate: String? = null,
    @SerialName("release_dates") val releaseDates: ReleaseDates? = null,
    /** The set of films it's part of: Franchises.collection has the rest. */
    @SerialName("belongs_to_collection") val collection: Genre? = null,
    @SerialName("content_ratings") val contentRatings: ContentRatings? = null,
    val credits: Credits? = null,
    @SerialName("aggregate_credits") val aggregateCredits: Credits? = null,
    val keywords: Keywords? = null,
    @SerialName("watch/providers") val watchProviders: WatchProviders? = null,
) {
    val label get() = title ?: name ?: ""
    val year get() = (releaseDate ?: firstAirDate)?.take(4)
}

@Serializable
data class Images(val logos: List<ImageRef> = emptyList(), val posters: List<ImageRef> = emptyList(), val profiles: List<ImageRef> = emptyList(), val backdrops: List<ImageRef> = emptyList())

@Serializable
data class ImageRef(@SerialName("file_path") val path: String, @SerialName("iso_639_1") val lang: String? = null)

@Serializable
data class Episode(
    val id: Int,
    val name: String = "",
    val overview: String? = null,
    @SerialName("episode_number") val episode: Int,
    @SerialName("season_number") val season: Int,
    @SerialName("still_path") val stillPath: String? = null,
    @SerialName("air_date") val airDate: String? = null,
    val runtime: Int? = null,
    @SerialName("vote_average") val voteAverage: Double? = null,
    val crew: List<Credit> = emptyList(),
    @SerialName("guest_stars") val guests: List<Credit> = emptyList(),
)

@Serializable
data class SeasonDetail(val episodes: List<Episode> = emptyList())

@Serializable
data class Country(@SerialName("iso_3166_1") val code: String = "", val name: String = "")

@Serializable
data class ReleaseDate(val type: Int = 0, @SerialName("release_date") val date: String = "", @SerialName("certification") val certificate: String? = null)

/** Shows: one content rating a country. */
@Serializable
data class CountryRating(@SerialName("iso_3166_1") val country: String, val rating: String? = null)

@Serializable
data class ContentRatings(val results: List<CountryRating> = emptyList())

@Serializable
data class CountryDates(@SerialName("iso_3166_1") val country: String, @SerialName("release_dates") val dates: List<ReleaseDate> = emptyList())

@Serializable
data class ReleaseDates(val results: List<CountryDates> = emptyList())

@Serializable
data class Role(val character: String? = null, val job: String? = null)

/** A cast or crew member; TV's aggregate credits put the parts in `roles`/`jobs`. */
@Serializable
data class Credit(
    val id: Int,
    val name: String = "",
    @SerialName("profile_path") val profilePath: String? = null,
    val character: String? = null,
    val job: String? = null,
    val roles: List<Role> = emptyList(),
    val jobs: List<Role> = emptyList(),
) {
    val part get() = character ?: roles.firstOrNull()?.character
    val allJobs get() = listOfNotNull(job) + jobs.mapNotNull { it.job }
}

@Serializable
data class Credits(val cast: List<Credit> = emptyList(), val crew: List<Credit> = emptyList())

/** Movies list keywords under `keywords`, shows under `results`. */
@Serializable
data class Keywords(val keywords: List<Genre> = emptyList(), val results: List<Genre> = emptyList())

@Serializable
data class Provider(
    @SerialName("provider_id") val id: Int,
    @SerialName("provider_name") val name: String = "",
    @SerialName("logo_path") val logoPath: String? = null,
)

@Serializable
data class RegionProviders(val flatrate: List<Provider> = emptyList(), val free: List<Provider> = emptyList(), val ads: List<Provider> = emptyList())

@Serializable
data class WatchProviders(val results: Map<String, RegionProviders> = emptyMap())

@Serializable
data class Person(
    val id: Int,
    val name: String = "",
    val biography: String? = null,
    @SerialName("profile_path") val profilePath: String? = null,
    @SerialName("known_for_department") val department: String? = null,
)

@Serializable
data class PersonCredit(
    val id: Int,
    @SerialName("media_type") val mediaType: String = "movie",
    val title: String? = null,
    val name: String? = null,
    val character: String? = null,
    val job: String? = null,
    /** For a job: "Directing", "Production"... */
    val department: String? = null,
    /** Place in a film's cast list. */
    val order: Int? = null,
    /** How much of a show they're in. */
    @SerialName("episode_count") val episodeCount: Int? = null,
    @SerialName("vote_count") val voteCount: Int? = null,
    @SerialName("poster_path") val posterPath: String? = null,
    @SerialName("release_date") val releaseDate: String? = null,
    @SerialName("first_air_date") val firstAirDate: String? = null,
    @SerialName("vote_average") val voteAverage: Double? = null,
    val popularity: Double? = null,
    @SerialName("genre_ids") val genreIds: List<Int> = emptyList(),
)

/** Something you can pick in a filter: a genre, person, keyword, studio, language, region... */
data class Named(val id: Int, val name: String, val code: String = "", val image: String? = null)

// ---- Play (server/src/services/playFlow.ts) ----

@Serializable
data class Release(
    val service: String,
    val indexerName: String = "",
    val title: String,
    val size: Long = 0,
    val link: String,
    val guid: String = "",
    val pubDate: Long? = null,
    val grabs: Int? = null,
    /** Picked to suit mobile data: not carried on with once it's back on Wi-Fi. */
    val small: Boolean? = null,
)

/** Tried before and didn't work. `at` is when, in milliseconds. */
@Serializable
data class FailedRelease(val reason: String = "", val at: Long = 0)

/** One search result ranked for this device; `tags` like "2160p", "Remux", "DV", "TrueHD Atmos". */
@Serializable
data class RankedRelease(val release: Release, val failed: FailedRelease? = null, val problems: List<String> = emptyList(), val notes: List<String> = emptyList(), val mbps: Double? = null, val tags: List<String> = emptyList())

@Serializable
data class ReleasesResult(val releases: List<RankedRelease> = emptyList(), val errors: List<String> = emptyList())

@Serializable
data class StreamReady(val url: String, val fileName: String = "", val size: Long = 0, val path: String = "", val release: Release? = null, /** The download on this device it is. */ @Transient val local: Download? = null, /** Above what this account may play: the server converts it to fit. */ val convert: Boolean = false)

@Serializable
data class PlayJob(val step: String = "searching", val attempt: Int = 1, val total: Int? = null, val title: String? = null, val stream: StreamReady? = null, val error: String? = null, val done: Boolean = false)

@Serializable
data class JobId(val id: String)
