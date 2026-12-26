import { expect, test, vi } from "vitest";
import { dispatchTo, stateOf } from "./editor/core";
import { addDoc, closeDoc, loadSession, save, saveAs, saveSession } from "./files";
import * as platform from "./platform";
import { get, patchDoc } from "./store";

vi.mock("./platform", () => ({
  desktop: false,
  startupFiles: async () => [],
  storeLoad: async () => null,
  storeSave: vi.fn(),
  writeFile: vi.fn(),
  pickSavePath: vi.fn(),
}));

test("a clean file saves cursor metadata without turning the document into a string", async () => {
  await loadSession();
  const id = await addDoc("notes.txt", "sample", "Plain text");
  patchDoc(id, { path: "notes.txt", dirty: false });
  const flatten = vi.spyOn(stateOf(id)!.doc, "toString");
  await saveSession();
  expect(flatten).not.toHaveBeenCalled();
  const json = vi.mocked(platform.storeSave).mock.calls.find(([key]) => key === "session")![1];
  expect(JSON.parse(json).docs).toEqual([expect.objectContaining({ path: "notes.txt", cursor: 0 })]);
  expect(JSON.parse(json).docs[0]).not.toHaveProperty("text");
  flatten.mockRestore();
});

test("typing while a save is pending leaves the newer text dirty and recoverable", async () => {
  const id = await addDoc("draft.txt", "first", "Plain text");
  patchDoc(id, { path: "draft.txt", dirty: true });
  let finish!: (mtime: number) => void;
  vi.mocked(platform.writeFile).mockReturnValueOnce(new Promise<number>((resolve) => { finish = resolve; }));
  const pending = save(id);
  dispatchTo(id, { changes: { from: 5, insert: " edit" } });
  expect(await closeDoc(id)).toBe(false);
  expect(await save(id)).toBe(false);
  finish(1);
  expect(await pending).toBe(false);
  expect(get().docs.find(d => d.id === id)?.dirty).toBe(true);
  vi.mocked(platform.storeSave).mockClear();
  await saveSession();
  const json = vi.mocked(platform.storeSave).mock.calls.find(([key]) => key === "session")![1];
  expect(JSON.parse(json).docs).toContainEqual(expect.objectContaining({ text: "first edit" }));
  vi.mocked(platform.writeFile).mockResolvedValueOnce(2);
  expect(await save(id)).toBe(true);
  expect(get().docs.find(d => d.id === id)?.dirty).toBe(false);
});

test("Save As protects a file open in another tab even with different case and slashes", async () => {
  const original = await addDoc("work.txt", "unsaved", "Plain text");
  patchDoc(original, { path: "D:\\notes\\work.txt", dirty: true });
  const id = await addDoc("copy.txt", "replacement", "Plain text");
  vi.mocked(platform.pickSavePath).mockResolvedValueOnce("d:/NOTES/Work.txt");
  vi.mocked(platform.writeFile).mockClear();
  expect(await saveAs(id)).toBe(false);
  expect(platform.writeFile).not.toHaveBeenCalled();
  expect(stateOf(original)!.doc.toString()).toBe("unsaved");
});
