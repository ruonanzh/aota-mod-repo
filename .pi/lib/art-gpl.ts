// Adapted from the GIMP palette reader and writer in probably-stolen-mod-repo.
const HEADER = "GIMP Palette";

export function readGpl(text: string): string[] {
  const lines = text.split(/\r?\n/).map(line => line.trim());
  const header = lines.findIndex(line => line !== "");
  if (lines[header] !== HEADER) throw new Error("INVALID_PALETTE: Expected the GIMP Palette header.");
  const colors: string[] = [];
  for (const [index, line] of lines.entries()) {
    if (index <= header || !line || line.startsWith("#") || /^(name|columns):/i.test(line)) continue;
    const row = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/.exec(line);
    const channels = row?.slice(1).map(Number);
    if (!channels || channels.some(channel => channel > 255)) {
      throw new Error(`INVALID_PALETTE: Invalid GIMP palette color on line ${index + 1}.`);
    }
    colors.push("#" + Buffer.from(channels).toString("hex"));
  }
  return colors;
}

export function writeGpl(colors: readonly string[]): string {
  const lines = [HEADER, "Name: Champion Portrait", "Columns: 0", "#"];
  for (const color of colors) {
    const channels = [...Buffer.from(color.slice(1), "hex")];
    lines.push(channels.map(channel => String(channel).padStart(3)).join(" "));
  }
  return lines.join("\n") + "\n";
}
