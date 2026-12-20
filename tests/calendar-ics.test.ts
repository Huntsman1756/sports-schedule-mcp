import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchesTeamQuery,
  normalizeSearchText,
  resolveCanonicalTeamName,
} from "../src/aliases.js";
import {
  buildGoogleCalendarUrl,
  generateIcsCalendar,
} from "../src/calendar.js";
import type { IcsFeedConfig } from "../src/config.js";
import { IcsProviderAdapter, parseIcsEvents } from "../src/providers/ics.js";
import type { SourceAttribution, SportEvent } from "../src/types.js";

function icsResponse(
  body: string,
  init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
): Response {
  const status = init.status ?? 200;
  return new Response(body, {
    status,
    statusText: init.statusText ?? (status === 200 ? "OK" : "Error"),
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      ...(init.headers ?? {}),
    },
  });
}

describe("aliases", () => {
  it("normalizes search text by stripping diacritics, lowercasing, and collapsing whitespace", () => {
    assert.equal(normalizeSearchText("  Barça   CF \t"), "barca cf");
    assert.equal(
      normalizeSearchText("Club Atlético   de\nMadrid"),
      "club atletico de madrid",
    );
    assert.equal(normalizeSearchText("   "), "");
  });

  it("resolves canonical team names for common aliases", () => {
    assert.equal(resolveCanonicalTeamName("Barça"), "Barcelona");
    assert.equal(resolveCanonicalTeamName("Atleti"), "Atletico Madrid");
    assert.equal(resolveCanonicalTeamName("Inter"), "Internazionale");
    assert.equal(resolveCanonicalTeamName("PSG"), "Paris Saint-Germain");
    assert.equal(resolveCanonicalTeamName("Man Utd"), "Manchester United");
    assert.equal(resolveCanonicalTeamName("Unknown FC"), undefined);
    assert.equal(resolveCanonicalTeamName("   "), undefined);
  });

  it("matches 'Atleti' against Club Atlético de Madrid via alias expansion", () => {
    assert.equal(
      matchesTeamQuery({ name: "Club Atlético de Madrid" }, "Atleti"),
      true,
    );
    assert.equal(
      matchesTeamQuery({ name: "Real Madrid CF", shortName: "Real Madrid", tla: "RMA" }, "Atleti"),
      false,
    );
  });
});

describe("parseIcsEvents & IcsProviderAdapter", () => {
  const sampleFeed: IcsFeedConfig = {
    id: "madrid-cal",
    name: "Real Madrid Calendar",
    sport: "football",
    url: "https://example.com/calendar.ics",
    teamName: "Real Madrid",
  };

  it("parses folded lines, nested VALARM without clobbering SUMMARY, VALUE=DATE, UTC datetimes, and STATUS:CANCELLED", () => {
    const rawIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Example//Calendar//EN",
      "BEGIN:VEVENT",
      "UID:match-1@example.com",
      "SUMMARY:Real Madrid vs FC ",
      " Barcelona",
      "LOCATION:Santiago ",
      "\tBernabeu\\, Madrid",
      "DTSTART:20260426T190000Z",
      "DTEND:20260426T210000Z",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "SUMMARY:Alarm reminder should not clobber VEVENT summary",
      "TRIGGER:-PT30M",
      "END:VALARM",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:match-2@example.com",
      "SUMMARY:Real Madrid vs Atletico Madrid",
      "DTSTART;VALUE=DATE:20260510",
      "DTEND;VALUE=DATE:20260511",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:match-3@example.com",
      "SUMMARY:Real Madrid vs Sevilla",
      "DTSTART:20260517T180000Z",
      "STATUS:CANCELLED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const fetchedAt = "2026-04-01T12:00:00.000Z";
    const events = parseIcsEvents(rawIcs, sampleFeed, fetchedAt);

    assert.equal(events.length, 3);

    const [confirmed, provisional, cancelled] = events;

    assert.equal(confirmed.id, "ics:madrid-cal:match-1@example.com");
    assert.equal(confirmed.homeTeam.name, "Real Madrid");
    assert.equal(confirmed.awayTeam.name, "FC Barcelona");
    assert.equal(confirmed.venue, "Santiago Bernabeu, Madrid");
    assert.equal(confirmed.scheduleStatus, "confirmed");
    assert.equal(confirmed.startTimeUtc, "2026-04-26T19:00:00.000Z");
    assert.equal(confirmed.date, "2026-04-26");
    assert.equal(confirmed.matchPhase, "pre_match");

    assert.equal(provisional.id, "ics:madrid-cal:match-2@example.com");
    assert.equal(provisional.homeTeam.name, "Real Madrid");
    assert.equal(provisional.awayTeam.name, "Atletico Madrid");
    assert.equal(provisional.scheduleStatus, "provisional");
    assert.equal(provisional.startTimeUtc, null);
    assert.equal(provisional.date, "2026-05-10");
    assert.equal(provisional.matchPhase, "pre_match");

    assert.equal(cancelled.id, "ics:madrid-cal:match-3@example.com");
    assert.equal(cancelled.scheduleStatus, "cancelled");
    assert.equal(cancelled.matchPhase, "cancelled");
  });

  it("reports isConfigured() accurately and lists/searches configured feeds", async () => {
    const emptyAdapter = new IcsProviderAdapter();
    assert.equal(emptyAdapter.isConfigured(), false);

    const configuredAdapter = new IcsProviderAdapter({
      feeds: [
        sampleFeed,
        {
          id: "f1-cal",
          name: "Formula 1 Races",
          sport: "f1",
          url: "https://example.com/f1.ics",
        },
      ],
    });
    assert.equal(configuredAdapter.isConfigured(), true);

    const allComps = await configuredAdapter.listCompetitions();
    assert.equal(allComps.data.length, 2);
    assert.deepEqual(allComps.data[0], {
      id: "ics:madrid-cal",
      code: "MADRID-CAL",
      name: "Real Madrid Calendar",
      sport: "football",
      provider: "ics",
    });

    const f1Comps = await configuredAdapter.listCompetitions("f1");
    assert.equal(f1Comps.data.length, 1);
    assert.equal(f1Comps.data[0].id, "ics:f1-cal");

    const teamSearch = await configuredAdapter.searchTeams("Real Madrid", "football");
    assert.deepEqual(teamSearch.data, [
      {
        id: "ics:madrid-cal",
        name: "Real Madrid",
        sport: "football",
        provider: "ics",
      },
    ]);

    const emptySearch = await configuredAdapter.searchTeams("   ");
    assert.deepEqual(emptySearch.data, []);
  });

  it("supports getCompetitionSchedule and getEventDetails including UIDs containing colons", async () => {
    const requestedUrls: string[] = [];
    const feedIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:fixture:2026:42@example.com",
      "SUMMARY:Real Madrid vs Girona",
      "DTSTART:20260419T163000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:fixture:2026:43@example.com",
      "SUMMARY:Real Madrid vs Valencia",
      "DTSTART;VALUE=DATE:20260503",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const adapter = new IcsProviderAdapter({
      feeds: [sampleFeed],
      fetchFn: async (input) => {
        requestedUrls.push(typeof input === "string" ? input : input.toString());
        return icsResponse(feedIcs);
      },
    });

    const schedule = await adapter.getCompetitionSchedule("ics:madrid-cal", {
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    assert.equal(requestedUrls[0], "https://example.com/calendar.ics");
    assert.equal(schedule.data.length, 1);
    assert.ok(!JSON.stringify(schedule).includes(sampleFeed.url));
    assert.equal(
      schedule.data[0].id,
      "ics:madrid-cal:fixture:2026:42@example.com",
    );

    const details = await adapter.getEventDetails(
      "ics:madrid-cal:fixture:2026:42@example.com",
    );
    assert.ok(details.data);
    assert.equal(
      details.data.id,
      "ics:madrid-cal:fixture:2026:42@example.com",
    );
    assert.equal(details.data.awayTeam.name, "Girona");
    assert.equal(details.data.startTimeUtc, "2026-04-19T16:30:00.000Z");

    const missing = await adapter.getEventDetails(
      "ics:madrid-cal:nonexistent:uid",
    );
    assert.equal(missing.data, null);
  });

  it("keeps private subscription URLs out of error messages", async () => {
    const feed = { ...sampleFeed, url: "https://example.com/private.ics?token=sample" };
    for (const fetchFn of [
      async () => new Response(null, { status: 403 }),
      async () => { throw new Error(feed.url); },
    ]) {
      const adapter = new IcsProviderAdapter({ feeds: [feed], fetchFn });
      await assert.rejects(
        adapter.getCompetitionSchedule("ics:madrid-cal", {}),
        (error: Error) => error.message.startsWith("ICS feed request failed")
          && !error.message.includes("private.ics"),
      );
    }
  });

  it("rejects non-HTTP feed URLs such as file://", async () => {
    const unsafeFeed: IcsFeedConfig = {
      id: "unsafe",
      name: "Unsafe Local Feed",
      sport: "football",
      url: "file:///etc/passwd",
    };

    const adapter = new IcsProviderAdapter({
      feeds: [unsafeFeed],
      fetchFn: async () => {
        throw new Error("fetchFn should not be called for non-HTTP URLs");
      },
    });

    await assert.rejects(
      adapter.getCompetitionSchedule("ics:unsafe"),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /only http:\/\/ and https:\/\/ URLs are allowed/i);
        return true;
      },
    );
  });
});

describe("calendar export", () => {
  const source: SourceAttribution = {
    provider: "mock",
    attribution: "Mock Sports Data",
    fetchedAt: "2026-04-01T12:00:00.000Z",
  };

  const confirmedEvent: SportEvent = {
    id: "mock:101",
    sport: "football",
    competition: { id: "mock:PD", code: "PD", name: "LaLiga" },
    round: "Matchday 33",
    homeTeam: { id: "mock:86", name: "Real Madrid CF" },
    awayTeam: { id: "mock:81", name: "FC Barcelona" },
    startTimeUtc: "2026-04-26T19:00:00Z",
    date: "2026-04-26",
    scheduleStatus: "confirmed",
    scheduleStatusReason: "Exact kickoff date and time confirmed.",
    venue: "Santiago Bernabeu",
    broadcasts: [{ channel: "Movistar LaLiga" }],
    source,
  };

  const provisionalEvent: SportEvent = {
    id: "mock:102",
    sport: "football",
    competition: { id: "mock:PD", code: "PD", name: "LaLiga" },
    round: "Matchday 35",
    homeTeam: { id: "mock:86", name: "Real Madrid CF" },
    awayTeam: { id: "mock:78", name: "Atletico Madrid" },
    startTimeUtc: null,
    date: "2026-05-10",
    scheduleStatus: "provisional",
    scheduleStatusReason: "Kickoff time not yet confirmed.",
    source,
  };

  const undatedEvent: SportEvent = {
    id: "mock:103",
    sport: "football",
    competition: { id: "mock:PD", code: "PD", name: "LaLiga" },
    homeTeam: { id: "mock:86", name: "Real Madrid CF" },
    awayTeam: { id: "mock:559", name: "Sevilla FC" },
    startTimeUtc: null,
    date: null,
    scheduleStatus: "tbd",
    source,
  };

  it("generates RFC 5545 ICS for confirmed timed (+2h UTC DTEND) and provisional date-only events", () => {
    const ics = generateIcsCalendar(
      [confirmedEvent, provisionalEvent, undatedEvent],
      "Real Madrid Schedule",
    );

    assert.ok(ics.includes("BEGIN:VCALENDAR\r\n"));
    assert.ok(ics.includes("X-WR-CALNAME:Real Madrid Schedule\r\n"));
    assert.ok(ics.includes("END:VCALENDAR\r\n"));

    // Confirmed event: +2h UTC DTEND
    assert.ok(ics.includes("UID:mock:101@sports-schedule-mcp\r\n"));
    assert.ok(ics.includes("DTSTART:20260426T190000Z\r\n"));
    assert.ok(ics.includes("DTEND:20260426T210000Z\r\n"));
    assert.ok(ics.includes("SUMMARY:Real Madrid CF vs FC Barcelona\r\n"));
    assert.ok(ics.includes("LOCATION:Santiago Bernabeu\r\n"));
    assert.ok(ics.includes("STATUS:CONFIRMED\r\n"));

    // Provisional event: VALUE=DATE and [PROVISIONAL] prefix in SUMMARY
    assert.ok(ics.includes("UID:mock:102@sports-schedule-mcp\r\n"));
    assert.ok(ics.includes("DTSTART;VALUE=DATE:20260510\r\n"));
    assert.ok(ics.includes("DTEND;VALUE=DATE:20260511\r\n"));
    assert.ok(
      ics.includes(
        "SUMMARY:[PROVISIONAL] Real Madrid CF vs Atletico Madrid\r\n",
      ),
    );
    assert.ok(ics.includes("STATUS:TENTATIVE\r\n"));

    // Undated event skipped
    assert.equal(ics.includes("UID:mock:103@sports-schedule-mcp"), false);
  });

  it("builds Google Calendar URLs for confirmed, provisional all-day, and undated events", () => {
    const confirmedUrlStr = buildGoogleCalendarUrl(confirmedEvent);
    assert.ok(confirmedUrlStr);
    const confirmedUrl = new URL(confirmedUrlStr);
    assert.equal(confirmedUrl.origin, "https://calendar.google.com");
    assert.equal(confirmedUrl.pathname, "/calendar/render");
    assert.equal(confirmedUrl.searchParams.get("action"), "TEMPLATE");
    assert.equal(
      confirmedUrl.searchParams.get("text"),
      "Real Madrid CF vs FC Barcelona",
    );
    assert.equal(
      confirmedUrl.searchParams.get("dates"),
      "20260426T190000Z/20260426T210000Z",
    );
    assert.equal(
      confirmedUrl.searchParams.get("location"),
      "Santiago Bernabeu",
    );

    const provisionalUrlStr = buildGoogleCalendarUrl(provisionalEvent);
    assert.ok(provisionalUrlStr);
    const provisionalUrl = new URL(provisionalUrlStr);
    assert.equal(
      provisionalUrl.searchParams.get("text"),
      "[PROVISIONAL] Real Madrid CF vs Atletico Madrid",
    );
    assert.equal(
      provisionalUrl.searchParams.get("dates"),
      "20260510/20260511",
    );

    assert.equal(buildGoogleCalendarUrl(undatedEvent), null);
  });
});
