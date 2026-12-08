import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function useDesktopUiState(t, cwd) {
  const directory = join(cwd, "desktop-user-data");
  mkdirSync(directory);
  const previous = process.env.PI_DESKTOP_USER_DATA;
  process.env.PI_DESKTOP_USER_DATA = directory;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_DESKTOP_USER_DATA;
    else process.env.PI_DESKTOP_USER_DATA = previous;
  });
  return join(directory, "ui-state.json");
}
