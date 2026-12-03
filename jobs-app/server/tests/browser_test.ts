import { fixture } from "./helpers.ts";
import { browser } from "./browser.ts";
import * as scenarios from "./browser_scenarios.js";
import * as extended from "./extended_scenarios.js";

const cases = [
  ["add, filtered edit, delete, undo, reload, theme", scenarios.workflows],
  ["checkbox dates, completed filter, deadline statuses", scenarios.datesAndFilters],
  ["reject impossible dates", scenarios.invalidDate],
  ["CSV round trip and deduplication", scenarios.csvRoundTrip],
  ["edits made during a delayed save survive", scenarios.delayedSave],
  ["delayed poll cannot overwrite a newer local edit", scenarios.delayedPoll],
  ["failed save preserves pending work and retries", scenarios.failedSaveRetry],
  ["choose shared conflict value", scenarios.prepareConflict, scenarios.resolveShared],
  ["choose local conflict value", scenarios.prepareConflict, scenarios.resolveMine],
  ["review and combine comment conflict", scenarios.resolveComment],
  ["accept shared deletion", scenarios.acceptSharedDeletion],
  ["keep local deletion", scenarios.keepLocalDeletion],
  ["render imported content as text", scenarios.escapedContent],
  ["unresolved conflict survives saving another field", scenarios.prepareConflict, scenarios.conflictSurvivesOtherSave],
  ["restore locally edited row after shared deletion", scenarios.retainLocalRow],
  ["keep shared row after local deletion", scenarios.retainSharedRow],
  ["add form rejects blank work number and invalid dates", scenarios.validateAddForm],
  ["duplicate a row with Ctrl+D", scenarios.duplicateRow],
  ["mixed-format date sorting, blanks last, deletion after sorting", scenarios.sorting],
  ["edited row keeps its place until the pointer leaves the table", scenarios.heldRowOrder],
  ["combined filters and exact status counters", extended.filtersAndCounters],
  ["calendar navigation, leap day, today and cancel", extended.calendarControls],
  ["keyboard editing, formatting, multiline text and cancel", extended.keyboardAndCancel],
  ["t, t+5 and t-5 date shortcuts in cells and the add form", extended.relativeDates],
  ["menus, preferences and column resize", extended.menusAndPreferences],
  ["retry after server saved but response was lost", extended.lostResponse],
  ["resolve multiple conflicts independently", extended.multipleConflicts],
  ["saving when browser storage quota is exceeded", extended.storageUnavailable],
  ["poll arriving during cell editing", extended.editingDuringPoll],
  ["CSV reordered columns, legacy encoding and empty file", extended.csvCompatibility],
  ["header sorting and filtering 1000 rows", extended.headerSortingAndScale],
] as const;

for (const [name, ...steps] of cases) {
  Deno.test(`browser: ${name}`, async () => {
    const f = await fixture();
    let b;
    try {
      b = await browser();
      await b.open(f.url);
      await b.run(scenarios.setup);
      for (const step of steps) await b.run(step);
    } finally { if (b) await b.close(); await f.close(); }
  });
}

Deno.test("browser: reload of offline edits preserves conflict baseline", async () => {
  const f = await fixture();
  let b;
  try {
    b = await browser();
    await b.open(f.url);
    await b.run(scenarios.setup);
    await b.run(scenarios.prepareRecovery);
    await b.open(f.url);
    await b.run(scenarios.setup);
    await b.run(scenarios.recoveredConflict);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: preferences survive a real reload", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(extended.menusAndPreferences);
    await b.open(f.url); await b.run(scenarios.setup); await b.run(extended.preferencesRestored);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: reconnect after failed initial load", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser();
    await b.beforeLoad(`window.startupOffline = true; const originalFetch = window.fetch.bind(window); window.fetch = (...args) => window.startupOffline && args[0] === '/api/data' ? Promise.reject(new Error('Simulated startup offline')) : originalFetch(...args);`);
    await b.open(f.url, false); await b.run(scenarios.setup); await b.run(extended.startupRetry);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: automatically recover after initial data lock failure", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser();
    await b.beforeLoad(`window.startupOffline = true; const originalFetch = window.fetch.bind(window); window.fetch = (...args) => window.startupOffline && args[0] === '/api/data' ? Promise.resolve(new Response('Internal Server Error', { status: 500 })) : originalFetch(...args);`);
    await b.open(f.url, false); await b.run(scenarios.setup);
    await b.run(extended.startupAutomaticRecovery);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: an open conflict does not freeze the row another user deleted", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.prepareConflict);
    await b.run(extended.conflictDoesNotFreezePolling);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: restoring a row deleted elsewhere takes one click", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.prepareConflict);
    await b.run(extended.restoreDeletedRowOnce);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: keeping my value after a newer remote change saves it", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.prepareConflict);
    await b.run(extended.keepMineAfterRemoteChangedAgain);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: deleting a row the other user changed takes one click", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(extended.keepLocalDeletionOnce);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: a row conflict keeps the columns my row does not carry", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(extended.prepareJobConflict);
    await b.open(f.url); await b.run(scenarios.setup);
    await b.run(extended.resolveJobConflictOnce);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: a conflicted row is marked and the marker opens the popup", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.prepareConflict);
    await b.run(extended.conflictMarkerOpensPopup);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: a failed save retries by itself", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(extended.automaticSaveRetry);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: an unreadable shared file explains the empty table", async () => {
  const f = await fixture(); let b;
  try {
    b = await browser();
    await b.beforeLoad(`window.startupOffline = true; const originalFetch = window.fetch.bind(window); window.fetch = (...args) => window.startupOffline && args[0] === '/api/data' ? Promise.resolve(new Response(JSON.stringify({ error: 'shared data file is unavailable', dataFile: 'K:/Projektid/jobs_data.json', detail: 'Timed out waiting for shared data lock' }), { status: 503, headers: { 'Content-Type': 'application/json' } })) : originalFetch(...args);`);
    await b.open(f.url, false); await b.run(scenarios.setup);
    await b.run(extended.startupUnavailablePanel);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: unresolved conflict survives reload", async () => {
  const f = await fixture();
  let b;
  try {
    b = await browser();
    await b.open(f.url);
    await b.run(scenarios.setup);
    await b.run(scenarios.prepareConflict);
    await b.open(f.url);
    await b.run(scenarios.setup);
    await b.run(scenarios.conflictSurvivesReload);
  } finally { if (b) await b.close(); await f.close(); }
});

Deno.test("browser: personal sorting survives save and reload", async () => {
  const col = "EE vajaduse kuupäev (koostamiseks valmis kujul)";
  const f = await fixture([
    { _id: "a", "Töö Nr": "A", [col]: "2026-10-20" },
    { _id: "b", "Töö Nr": "B", [col]: "2026-10-10" },
    { _id: "c", "Töö Nr": "C", [col]: "" },
  ]);
  let b;
  try {
    b = await browser(); await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.personalSorting0);
    await b.open(f.url); await b.run(scenarios.setup);
    await b.run(scenarios.personalSorting1);
  } finally { if (b) await b.close(); await f.close(); }
});
