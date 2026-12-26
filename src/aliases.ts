const TEAM_ALIAS_MAP: Readonly<Record<string, string>> = {
  // LaLiga / Spanish football
  barca: "Barcelona",
  fcb: "Barcelona",
  atleti: "Atletico Madrid",
  atletico: "Atletico Madrid",
  "atletico de madrid": "Atletico Madrid",
  madrid: "Real Madrid",
  real: "Real Madrid",
  betis: "Real Betis",
  athletic: "Athletic Club",
  bilbao: "Athletic Club",
  "athletic bilbao": "Athletic Club",
  "la real": "Real Sociedad",
  "real sociedad": "Real Sociedad",

  // Serie A
  inter: "Internazionale",
  "inter milan": "Internazionale",
  "internazionale milano": "Internazionale",
  juve: "Juventus",
  milan: "AC Milan",
  napoli: "SSC Napoli",

  // Bundesliga
  bayern: "Bayern",
  "bayern munich": "Bayern",
  "bayern munchen": "Bayern",
  bvb: "Borussia Dortmund",
  dortmund: "Borussia Dortmund",

  // Ligue 1
  psg: "Paris Saint-Germain",

  // Premier League
  "man utd": "Manchester United",
  "man united": "Manchester United",
  united: "Manchester United",
  "man city": "Manchester City",
  city: "Manchester City",
  spurs: "Tottenham",
  gunners: "Arsenal",
  blues: "Chelsea",

  // NBA
  lakers: "Los Angeles Lakers",
  celtics: "Boston Celtics",
  warriors: "Golden State Warriors",
};

/**
 * Normalizes a search string by stripping NFD diacritics, lowercasing,
 * collapsing internal whitespace, and trimming outer whitespace.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves a common team nickname or alias (after normalization) to a
 * canonical search term suitable for upstream sports APIs.
 */
export function resolveCanonicalTeamName(query: string): string | undefined {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return undefined;
  }
  return TEAM_ALIAS_MAP[normalized];
}

const CLUB_AFFIXES = new Set(["fc", "cf", "afc", "club", "de", "balompie"]);

function stripClubAffixes(normalizedName: string): string {
  const kept = normalizedName
    .split(" ")
    .filter((token) => !CLUB_AFFIXES.has(token));
  return kept.length > 0 ? kept.join(" ") : normalizedName;
}

/**
 * Builds a key for comparing full team names across providers, so that
 * "Real Betis Balompié" and "Real Betis" match but "Arsenal Women" and "Arsenal" do not.
 */
export function teamIdentityKey(name: string): string {
  const stripped = stripClubAffixes(normalizeSearchText(name));
  const canonical = resolveCanonicalTeamName(stripped);
  return canonical
    ? stripClubAffixes(normalizeSearchText(canonical))
    : stripped;
}

/**
 * Expands a team query into unique normalized candidate search terms
 * (the normalized original query plus any matching canonical alias).
 */
export function expandTeamSearchTerms(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return [];
  }

  const terms = new Set<string>([normalized]);
  const canonical = resolveCanonicalTeamName(normalized);
  if (canonical) {
    const normalizedCanonical = normalizeSearchText(canonical);
    if (normalizedCanonical) {
      terms.add(normalizedCanonical);
    }
  }

  return Array.from(terms);
}

/**
 * Checks whether a candidate team's name, shortName, or TLA matches
 * any expanded search term for the given query.
 */
export function matchesTeamQuery(
  candidate: { name?: string; shortName?: string; tla?: string },
  query: string,
): boolean {
  const terms = expandTeamSearchTerms(query);
  if (terms.length === 0) {
    return false;
  }

  const fields = [candidate.name, candidate.shortName, candidate.tla]
    .filter((value): value is string => Boolean(value))
    .map((value) => normalizeSearchText(value))
    .filter((value) => value.length > 0);

  return fields.some((field) => {
    if (terms.some((term) => field.includes(term))) {
      return true;
    }

    const fieldWords = new Set(field.split(/\s+/));
    return terms.some((term) => {
      const termTokens = term.split(/\s+/);
      return (
        termTokens.length > 1 &&
        termTokens.every((token) => fieldWords.has(token))
      );
    });
  });
}
