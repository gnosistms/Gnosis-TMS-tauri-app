import test from "node:test";
import assert from "node:assert/strict";

import {
  createEditorOperationQueue,
  resetEditorOperationQueue,
} from "./editor-operation-queue.js";
import {
  enqueueRepoWrite,
  flushRepoWriteQueue,
  resetRepoWriteQueue,
} from "./repo-write-queue.js";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

test.afterEach(async () => {
  await flushRepoWriteQueue().catch(() => {});
  resetEditorOperationQueue();
  resetRepoWriteQueue();
});

test("queued editor operations with the same coalesce key run only the latest command", async () => {
  const queue = createEditorOperationQueue();
  const releaseBlocker = deferred();
  const events = [];
  const optimisticValues = [];
  const repoScope = "7:project-1:repo-one";

  const blocker = enqueueRepoWrite({
    scope: repoScope,
    kind: "blocker",
    run: async () => {
      events.push("blocker:start");
      await releaseBlocker.promise;
      events.push("blocker:end");
    },
  });
  await delay(0);

  const first = queue.requestOperation({
    operationId: "marker-1",
    repoScope,
    rowScope: "row-1",
    coalesceKey: "row-1:please-check",
    kind: "marker",
    value: { pleaseCheck: true },
  }, {
    applyOptimistic: (operation) => optimisticValues.push(operation.value.pleaseCheck),
    run: async (operation) => {
      events.push(`run:${operation.value.pleaseCheck}`);
    },
  });

  const second = queue.requestOperation({
    operationId: "marker-2",
    repoScope,
    rowScope: "row-1",
    coalesceKey: "row-1:please-check",
    kind: "marker",
    value: { pleaseCheck: false },
  }, {
    applyOptimistic: (operation, previous) => {
      assert.equal(previous.value.pleaseCheck, true);
      optimisticValues.push(operation.value.pleaseCheck);
    },
    run: async (operation) => {
      events.push(`run:${operation.value.pleaseCheck}`);
    },
  });

  assert.equal(queue.getOperation("marker-1").status, "cancelled");
  assert.equal(queue.getOperation("marker-1").value, null);
  assert.deepEqual(optimisticValues, [true, false]);

  releaseBlocker.resolve();
  await Promise.all([blocker, first.promise, second.promise]);

  assert.deepEqual(events, ["blocker:start", "blocker:end", "run:false"]);
  assert.equal(queue.getOperation("marker-2").status, "succeeded");
});

test("running stale editor operation success does not reconcile over a newer intent", async () => {
  const queue = createEditorOperationQueue();
  const repoScope = "7:project-1:repo-one";
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const successes = [];
  const staleSuccesses = [];
  const runs = [];

  const first = queue.requestOperation({
    operationId: "marker-1",
    repoScope,
    coalesceKey: "row-1:reviewed",
    kind: "marker",
    value: { reviewed: true },
  }, {
    run: async (operation) => {
      runs.push(`run:${operation.value.reviewed}`);
      firstStarted.resolve();
      await releaseFirst.promise;
      return operation.value.reviewed;
    },
    onSuccess: (_result, operation) => successes.push(operation.operationId),
    onStaleSuccess: (_result, operation) => staleSuccesses.push(operation.operationId),
  });

  await firstStarted.promise;

  const second = queue.requestOperation({
    operationId: "marker-2",
    repoScope,
    coalesceKey: "row-1:reviewed",
    kind: "marker",
    value: { reviewed: false },
  }, {
    run: async (operation) => {
      runs.push(`run:${operation.value.reviewed}`);
      return operation.value.reviewed;
    },
    onSuccess: (_result, operation) => successes.push(operation.operationId),
    onStaleSuccess: (_result, operation) => staleSuccesses.push(operation.operationId),
  });

  assert.equal(queue.getOperation("marker-1").stale, true);
  assert.equal(queue.getOperation("marker-1").supersededBy, "marker-2");

  releaseFirst.resolve();
  await Promise.all([first.promise, second.promise]);

  assert.deepEqual(runs, ["run:true", "run:false"]);
  assert.deepEqual(staleSuccesses, ["marker-1"]);
  assert.deepEqual(successes, ["marker-2"]);
});

test("editor operation permission denial prevents the Tauri command callback", async () => {
  const queue = createEditorOperationQueue();
  let commandRan = false;

  const operation = queue.requestOperation({
    operationId: "row-text-1",
    repoScope: "7:project-1:repo-one",
    rowScope: "row-1",
    kind: "rowText",
    value: { text: "updated" },
  }, {
    checkPermission: () => ({ allowed: false, message: "Cannot save changes now." }),
    run: async () => {
      commandRan = true;
    },
  });

  await assert.rejects(operation.promise, /Cannot save changes now/);

  assert.equal(commandRan, false);
  assert.equal(queue.getOperation("row-text-1").status, "failed");
  assert.equal(queue.getOperation("row-text-1").error, "Cannot save changes now.");
});

test("editor operation publishes invalidation keys after latest success", async () => {
  const invalidations = [];
  const queue = createEditorOperationQueue({
    publishInvalidation: (invalidation) => invalidations.push(invalidation),
  });

  const operation = queue.requestOperation({
    operationId: "row-text-1",
    repoScope: "7:project-1:repo-one",
    rowScope: "row-1",
    kind: "rowText",
    value: { text: "updated" },
    invalidationKeys: ["chapter:project-1:chapter-1"],
  }, {
    run: async () => ({ ok: true }),
  });

  await operation.promise;

  assert.equal(queue.getOperation("row-text-1").status, "succeeded");
  assert.deepEqual(invalidations, [
    {
      keys: ["chapter:project-1:chapter-1"],
      repoScope: "7:project-1:repo-one",
      operationId: "row-text-1",
      sourceScreen: "editor",
      metadata: null,
    },
  ]);
});

test("editor queue snapshot reports active operations by repo scope", async () => {
  const queue = createEditorOperationQueue();
  const releaseWrite = deferred();
  const operation = queue.requestOperation({
    operationId: "row-text-1",
    repoScope: "7:project-1:repo-one",
    rowScope: "row-1",
    kind: "rowText",
    value: { text: "updated" },
  }, {
    run: async () => {
      await releaseWrite.promise;
    },
  });

  await delay(0);

  assert.equal(queue.getSnapshot({ repoScope: "7:project-1:repo-one" }).runningCount, 1);
  assert.equal(queue.anyActive((item) => item.repoScope === "7:project-1:repo-one"), true);

  releaseWrite.resolve();
  await operation.promise;

  assert.equal(queue.getSnapshot({ repoScope: "7:project-1:repo-one" }).activeCount, 0);
});

test("waitForIdle resolves after matching editor operations finish", async () => {
  const queue = createEditorOperationQueue();
  const releaseMatchingWrite = deferred();
  const matchingOperation = queue.requestOperation({
    operationId: "row-text-1",
    repoScope: "7:project-1:repo-one",
    rowScope: "row-1",
    kind: "rowText",
    value: { text: "updated" },
    metadata: { chapterId: "chapter-1" },
  }, {
    run: async () => {
      await releaseMatchingWrite.promise;
    },
  });

  await delay(0);

  let resolved = false;
  const wait = queue.waitForIdle((operation) =>
    operation.repoScope === "7:project-1:repo-one"
    && operation.metadata?.chapterId === "chapter-1",
  ).then(() => {
    resolved = true;
  });
  await delay(0);

  assert.equal(resolved, false);

  releaseMatchingWrite.resolve();
  await matchingOperation.promise;
  await wait;

  assert.equal(resolved, true);
});

test("waitForIdle ignores non-matching active editor operations", async () => {
  const queue = createEditorOperationQueue();
  const releaseOtherWrite = deferred();
  const otherOperation = queue.requestOperation({
    operationId: "row-text-2",
    repoScope: "7:project-1:repo-one",
    rowScope: "row-2",
    kind: "rowText",
    value: { text: "other" },
    metadata: { chapterId: "chapter-2" },
  }, {
    run: async () => {
      await releaseOtherWrite.promise;
    },
  });

  await delay(0);
  await queue.waitForIdle((operation) =>
    operation.repoScope === "7:project-1:repo-one"
    && operation.metadata?.chapterId === "chapter-1",
  );

  assert.equal(queue.anyActive((operation) => operation.operationId === "row-text-2"), true);

  releaseOtherWrite.resolve();
  await otherOperation.promise;
});

test("ordinary saves and idle checks do not copy unrelated editor operations", async (t) => {
  const queue = createEditorOperationQueue();
  await queue.requestOperation({
    repoScope: "project",
    value: { unrelated: true },
  }, { run: async () => {} }).promise;
  const release = deferred();
  const started = deferred();
  const held = queue.requestOperation({
    repoScope: "other",
    value: { unrelated: true },
  }, {
    run: () => {
      started.resolve();
      return release.promise;
    },
  });
  await started.promise;
  assert.equal(queue.anyActive((operation) => operation.value?.unrelated), true);
  const copies = t.mock.method(globalThis, "structuredClone");
  const save = () => queue.requestOperation({
    repoScope: "project",
    kind: "marker",
    value: { reviewed: true },
  }, { run: async () => {} }).promise;
  let idle;
  try {
    await save();
    await queue.waitForIdle((operation) => operation.repoScope === "project");
    idle = queue.waitForIdle();
    await save();
    assert.equal(queue.anyActive(), true);
    assert.equal(queue.activeCount(), 1);
    assert.equal(copies.mock.calls.some(({ arguments: [value] }) => value?.unrelated), false);
  } finally {
    release.resolve();
    await Promise.all([held.promise, idle]);
  }
});

test("completed uploads release their payloads and idle waits skip the diagnostic history", async (t) => {
  const queue = createEditorOperationQueue();
  const upload = { input: { dataBase64: "a".repeat(1024) } };
  const write = queue.requestOperation({
    repoScope: "other",
    kind: "imageUpload",
    value: upload,
    metadata: { chapterId: "previous" },
  }, {
    run: ({ value }) => value.input.dataBase64.length,
    onSuccess: (_result, operation) => assert.deepEqual(operation.value, upload),
  });
  assert.equal(await write.promise, 1024);
  const record = queue.getOperation(write.operationId);
  assert.equal(record.value, null);
  assert.equal(record.status, "succeeded");
  assert.equal(record.metadata.chapterId, "previous");

  const copies = t.mock.method(globalThis, "structuredClone");
  await queue.waitForIdle((op) => op.metadata?.chapterId === "current");
  assert.equal(copies.mock.callCount(), 0);
});

test("a long session keeps pending saves and only recent completed operations", async () => {
  const queue = createEditorOperationQueue();
  const release = deferred();
  const held = queue.requestOperation({ repoScope: "other" }, { run: () => release.promise });
  const queued = queue.requestOperation({ repoScope: "other" }, { run: async () => "saved" });
  try {
    for (let i = 0; i < 4000; i += 1) {
      await queue.requestOperation({
        repoScope: "project",
        operationId: `edit-${i}`,
        coalesceKey: `row-${i}`,
        kind: i % 2 ? "marker" : "rowText",
        value: { row: i },
      }, { run: async () => {} }).promise;
      // Fail early if full-history copying and unbounded retention return together.
      if (i === 100) assert.equal(queue.getOperation("edit-0"), null);
    }
    const snapshot = queue.getSnapshot();
    assert.equal(snapshot.runningCount, 1);
    assert.equal(snapshot.queuedCount, 1);
    assert.equal(snapshot.operations.length, 32 + snapshot.activeCount);
    assert.equal(queue.getOperation("edit-3999").status, "succeeded");
    assert.equal(queue.operationIsActive(held.operationId), true);
    assert.equal(queue.operationIsActive(queued.operationId), true);
  } finally {
    release.resolve();
    await held.promise;
    assert.equal(await queued.promise, "saved");
  }
  assert.equal(queue.anyActive(), false);
  assert.equal(queue.getSnapshot().operations.length, 32);
});

test("evicting cancelled writes never runs them or loses the latest edit", async () => {
  const queue = createEditorOperationQueue();
  const release = deferred();
  const intent = { repoScope: "project", coalesceKey: "row-text" };
  const stale = queue.requestOperation(intent, { run: () => release.promise });
  const writes = [];
  const ran = [];
  const cancelled = [];
  try {
    for (let i = 0; i < 50; i += 1) {
      writes.push(queue.requestOperation({ ...intent, value: i }, {
        run: ({ value }) => ran.push(value),
        onCancel: ({ value }) => cancelled.push(value),
      }));
    }
    assert.equal(queue.getOperation(writes[0].operationId), null);
    assert.equal(queue.activeCount(), 2);
    assert.equal(cancelled.length, 49);
  } finally {
    release.reject(new Error("superseded"));
    assert.deepEqual(await stale.promise, { staleError: true });
    await Promise.all(writes.map((write) => write.promise));
  }
  assert.deepEqual(ran, [49]);
  assert.equal(queue.getOperation(writes.at(-1).operationId).status, "succeeded");
  assert.equal(queue.activeCount(), 0);
});

test("subscribers see save failures and idle waits resolve after the error is recorded", async () => {
  const queue = createEditorOperationQueue();
  const states = [];
  const unsubscribe = queue.subscribe((snapshot) => states.push(snapshot.operations.at(-1)?.status));
  const write = queue.requestOperation({ repoScope: "project", value: { text: "draft" } }, {
    run: async () => { throw new Error("save failed"); },
  });
  const idle = queue.waitForIdle();
  await assert.rejects(write.promise, /save failed/);
  await idle;
  const snapshot = queue.getSnapshot();
  assert.equal(snapshot.activeCount, 0);
  assert.equal(snapshot.operations[0].error, "save failed");
  assert.equal(snapshot.operations[0].value, null);
  unsubscribe();
  queue.reset();
  assert.deepEqual(states, ["queued", "running", "failed"]);
});
