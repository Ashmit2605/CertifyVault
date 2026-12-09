import assert from "node:assert/strict";
import test from "node:test";
import { createSerializedTaskRunner } from "./serialized-task.js";

test("serialized tasks do not overlap and continue after a task fails", async () => {
  const run = createSerializedTaskRunner();
  const order: string[] = [];
  let activeTasks = 0;
  let maximumActiveTasks = 0;

  const first = run(async () => {
    activeTasks += 1;
    maximumActiveTasks = Math.max(maximumActiveTasks, activeTasks);
    order.push("first-start");
    await new Promise((resolve) => setTimeout(resolve, 5));
    order.push("first-end");
    activeTasks -= 1;
  });
  const failed = run(async () => {
    activeTasks += 1;
    maximumActiveTasks = Math.max(maximumActiveTasks, activeTasks);
    order.push("failed-start");
    activeTasks -= 1;
    throw new Error("expected task failure");
  });
  const last = run(async () => {
    activeTasks += 1;
    maximumActiveTasks = Math.max(maximumActiveTasks, activeTasks);
    order.push("last-start");
    activeTasks -= 1;
  });

  await assert.rejects(failed, /expected task failure/);
  await Promise.all([first, last]);
  assert.equal(maximumActiveTasks, 1);
  assert.deepEqual(order, [
    "first-start",
    "first-end",
    "failed-start",
    "last-start",
  ]);
});
